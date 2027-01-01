// Offline macOS smoke test. No displayed window, network login or real profile.
// clang -fobjc-arc -fblocks -framework WebKit -framework AppKit -framework ImageIO desktop/src/BookTransfer.m desktop/src/Covers.m tests/webkit.m -o target/webkit-test
#import "transfer-fixture.h"
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>

static void check(BOOL ok, NSString *label) {
    if (!ok) { NSLog(@"FAIL %@",label); exit(1); }
}
static void waitUntil(BOOL (^condition)(void)) {
    NSDate *end = [NSDate dateWithTimeIntervalSinceNow:8];
    while (!condition() && end.timeIntervalSinceNow > 0)
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.02]];
    check(condition(), @"WebKit timeout");
}
static NSDictionary *decode(const char *data) {
    return [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:data length:strlen(data)]
        options:0 error:nil];
}

// A synthetic delegate callback cannot exercise the WebKit download proxy.
// Serve one loopback redirect. The app must reject it without breaking the
// existing MessageChannel used by the UI in a different web view.
static void checkReaderAfterRedirect(WKWebViewConfiguration *config) {
    WKWebView *reader = [[WKWebView alloc] initWithFrame:NSMakeRect(0,0,800,600)];
    [reader loadHTMLString:@"<script>const pipe = new MessageChannel();"
        "pipe.port1.onmessage = e => document.title = e.data;"
        "pipe.port2.postMessage('before')</script>" baseURL:nil];
    waitUntil(^BOOL{ return [reader.title isEqual:@"before"]; });

    int fd = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in local = { .sin_len=sizeof(local), .sin_family=AF_INET,
        .sin_addr.s_addr=htonl(INADDR_LOOPBACK) };
    socklen_t size = sizeof(local);
    check(fd >= 0 && bind(fd, (struct sockaddr *)&local, size) == 0 &&
          getsockname(fd, (struct sockaddr *)&local, &size) == 0 && listen(fd, 1) == 0,
          @"Create redirect fixture");
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0), ^{
        int peer = accept(fd, NULL, NULL);
        close(fd);
        char request[4096];
        const char response[] = "HTTP/1.1 302 Found\r\nLocation: /other\r\n"
            "Connection: close\r\nContent-Length: 8\r\n\r\nredirect";
        check(peer >= 0 && read(peer, request, sizeof(request)) > 0 &&
              write(peer, response, sizeof(response)-1) == sizeof(response)-1, @"Send redirect");
        close(peer);
    });
    NSString *url = [NSString stringWithFormat:@"http://127.0.0.1:%d/dl/test",ntohs(local.sin_port)];
    __block NSDictionary *result = nil;
    LumenSite *job = [LumenSite new];
    job.reply = ^(const char *data){ result = decode(data); };
    job.web = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:config];
    [job.web startDownloadUsingRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:url]]
        completionHandler:^(WKDownload *file) {
            job.transfer = file;
            file.delegate = job;
        }];
    waitUntil(^BOOL{ return result != nil; });
    check([result[@"error"] isEqual:@"下载跳转无效"], @"Reject loopback redirect");
    // A late destination message can arrive after the delegate has returned.
    [reader evaluateJavaScript:@"setTimeout(() => pipe.port2.postMessage('after'), 250)"
        completionHandler:nil];
    waitUntil(^BOOL{ return [reader.title isEqual:@"after"]; });
}

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
        NSWindow *win = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,1024,720)
            styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
        NSString *script = [NSString stringWithContentsOfFile:@"desktop/src/catalog.js"
            encoding:NSUTF8StringEncoding error:nil];
        check(script.length>100,@"Run from repository root");
        NSURL *site = [NSURL URLWithString:@"https://catalog.example.org/"];
        host = site.host;
        session = profile(site, YES);
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        config.websiteDataStore = session;
        check(!session.persistent, @"Isolated profile");
        checkReaderAfterRedirect(config);
        check(!sameSite([NSURL URLWithString:@"http://catalog.example.org/"]) &&
              !sameSite([NSURL URLWithString:@"https://other.example.org/"]), @"Foreign redirects");
        __block NSDictionary *result = nil;
        Reply reply = ^(const char *data){ result = decode(data); };
        login = [LumenSite new];
        login.target = site;
        login.web = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:config];
        login.script = [script stringByAppendingString:@"\nlumenCatalog('account')"];
        login.reply = reply;
        login.returnOnLogin = YES;
        [login showIn:win];
        [win.contentView layoutSubtreeIfNeeded];
        check(login.web.window == win && login.panel.superview == win.contentView,@"Same window");
        NSStackView *bar = (NSStackView *)login.panel.subviews.firstObject;
        for (NSView *view in bar.arrangedSubviews) {
            if (![view isKindOfClass:NSButton.class]) continue;
            NSPoint center = NSMakePoint(NSMidX(view.bounds),NSMidY(view.bounds));
            NSView *hit = [win.contentView hitTest:[view convertPoint:center toView:win.contentView.superview]];
            check(hit == view || [hit isDescendantOf:view], @"Toolbar hit testing");
        }
        login.web.navigationDelegate = login;
        [login.web loadHTMLString:@"<a data-action='login'>Log In</a>" baseURL:site];
        waitUntil(^BOOL{ return [status isEqual:@"guest"]; });
        check(!result,@"Opening the site does not mark it signed in");
        [login.web loadHTMLString:
            @"<header><span class='navigation-notifications'>2</span><i class='avatar-icon'>A</i></header>"
              "<div hidden><a href='/logout'>Log Out</a></div>" baseURL:site];
        waitUntil(^BOOL{ return result != nil; });
        check(!login && [result[@"status"] isEqual:@"signed"], @"Return after login");

        result = nil;
        search = [LumenSite new];
        search.target = [NSURL URLWithString:@"https://catalog.example.org/s/test"];
        search.web = [[WKWebView alloc] initWithFrame:NSMakeRect(0,0,900,680) configuration:config];
        search.web.navigationDelegate = search;
        search.reply = reply;
        search.script = [script stringByAppendingString:@"\nlumenCatalog('search')"];
        [search.web loadHTMLString:
            @"<z-bookcard href='/book/abC1234Xyz/sea?q=drop' extension='epub' language='中文'>"
             "<img data-src='https://covers.cdn-zlib.sk/covers100/aa/01.jpg'>"
             "<span slot='title'>海港</span><span slot='author'>甲</span></z-bookcard>"
             "<z-bookcard href='https://other.example.org/book/9' title='Remote'></z-bookcard>"
             "<z-bookcard href='/book/9' title='夜航' extension='txt'>"
             "<img data-src='https://another.example.org/covers100/aa/02.jpg'></z-bookcard>"
            baseURL:search.target];
        waitUntil(^BOOL{ return result != nil; });
        check([result[@"items"] count]==2 && [result[@"items"][0][@"name"] isEqual:@"海港"] &&
            [result[@"items"][0][@"url"] isEqual:@"/book/abC1234Xyz/sea"] &&
            [result[@"items"][0][@"author"] isEqual:@"甲"], @"Mixed catalog and query stripping");

        check([result[@"items"][0][@"has_cover"] boolValue] && !result[@"items"][0][@"cover"] &&
              !result[@"items"][1][@"has_cover"], @"Only allowlisted covers, no remote URL in response");
        NSArray *rejected = [covers registerItems:@[
            @{@"url":@"/book/1", @"cover":@"https://cdn-zlib.sk.example.org/covers100/a.jpg"},
            @{@"url":@"/book/2", @"cover":@"https://cdn.cdn-zlib.sk/covers100/a.jpg?private=1"},
            @{@"url":@"/book/3", @"cover":@"https://catalog.example.org/other/a.png"},
            @{@"url":@"/book/4", @"cover":@"https://cdn.cdn-zlib.sk/covers100/a.svg"},
            @{@"url":@"/book/5", @"cover":@"http://cdn.cdn-zlib.sk/covers100/a.png"}] site:site];
        for (NSDictionary *item in rejected) check(!item[@"has_cover"],@"Reject invalid cover URL");

        // Verify the real adapter against a local fixture. Never follow a download.
        LumenSite *book = [LumenSite new];
        book.target = [NSURL URLWithString:@"https://catalog.example.org/book/abc456XYZ1/sea"];
        book.web = [[WKWebView alloc] initWithFrame:NSMakeRect(0,0,900,680) configuration:config];
        [book.web loadHTMLString:
            @"<a href='/dl/unrelated1'>other</a>"
              "<div class='book-actions-buttons'>"
              "<a href='https://other.example.org/dl/foreign123' class='dlButton'>external</a>"
              "<a href='/dl/otherCODE2?format=epub' class='dlButton addDownloadedBook'>download</a></div>"
            baseURL:book.target];
        waitUntil(^BOOL{ return book.web.URL && !book.web.loading; });
        result = nil;
        [book.web evaluateJavaScript:[script stringByAppendingString:@"\nlumenCatalog('download')"]
            inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id value, NSError *error){
            result = value;
        }];
        waitUntil(^BOOL{ return result != nil; });
        NSURL *file=[NSURL URLWithString:result[@"link"]];
        check([file.path isEqual:@"/dl/otherCODE2"] && [file.query isEqual:@"format=epub"] &&
            [book validDownload:file primary:[result[@"primary"] boolValue]], @"Opaque download code");
        check(![book validDownload:file primary:NO] &&
            ![book validDownload:[NSURL URLWithString:@"https://other.example.org/dl/otherCODE2"] primary:YES] &&
            ![book validDownload:[NSURL URLWithString:@"https://catalog.example.org/dl/wrong1234/extra"] primary:YES] &&
            [book validDownload:[NSURL URLWithString:@"https://catalog.example.org/dl/abc456XYZ1/file"] primary:NO],
            @"Unrelated, cross-site and legacy download paths");

        NSString *folder = [NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString];
        check([NSFileManager.defaultManager createDirectoryAtPath:folder withIntermediateDirectories:NO
            attributes:nil error:nil], @"Private test folder");
        NSString *sample = NSProcessInfo.processInfo.environment[@"TEST_EPUB"];
        NSArray *routes = @[@"file", @"html", @"short", @"huge", @"expired", @"loop", @"sized", @"chunked"];
        if (sample) routes = [routes arrayByAddingObject:@"fixture.epub"];
        for (NSString *route in routes) {
            result = nil;
            download = [LumenSite new];
            NSMutableArray *samples = [NSMutableArray array];
            download.reportProgress = YES;
            download.reply = ^(const char *data) {
                NSDictionary *event = decode(data);
                if (event[@"phase"]) {
                    check([event[@"phase"] isEqual:@"downloading"] && event.count == 3, @"Counters only");
                    [samples addObject:event];
                } else reply(data);
            };
            if ([route isEqual:@"loop"]) download.redirects = LumenMaxRedirects;
            NSString *path = [folder stringByAppendingPathComponent:route];
            download.destination = path;
            redirectFixture(download, file,
                [NSString stringWithFormat:@"https://cdl.ncdn.ec/%@?id=a%%2Fb%%3D&part=2",route]);
            waitUntil(^BOOL{ return result != nil; });
            if ([route isEqual:@"sized"] || [route isEqual:@"chunked"]) {
                NSNumber *total = [route isEqual:@"sized"] ?
                    @131072 : @0;
                check([samples containsObject:@{@"phase":@"downloading", @"received":@65536, @"total":total}]
                    && result[@"mime"], @"Stream byte count with and without a total");
            } else if ([route isEqual:@"file"]) {
                check([result[@"mime"] isEqual:@"text/plain"] && result.count == 1 &&
                    [[NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil]
                        isEqual:@"海边的一座灯塔。"], @"Anonymous redirected download");
            } else if ([route isEqual:@"fixture.epub"]) {
                check([result[@"mime"] isEqual:@"application/epub+zip"] &&
                    [NSFileManager.defaultManager contentsEqualAtPath:sample andPath:path], @"EPUB bytes");
            } else check(result[@"error"] && !result[@"mime"], route);
            check(!download, @"Completed transfer released");
        }
        [NSFileManager.defaultManager removeItemAtPath:folder error:nil];
        for (NSString *bad in @[@"http://cdl.ncdn.ec/a", @"https://cdl.ncdn.ec.other.org/a",
              @"https://cdn-zlib.sk.example.org/a", @"https://other.org/a", @"https://127.0.0.1/a",
              @"https://notncdn.ec/a", @"https://x@cdl.ncdn.ec/a", @"https://cdl.ncdn.ec:8080/a",
              @"https://cdl.ncdn.ec/a#file", @"file:///tmp/book"]) {
            check(![LumenBookTransfer fileRequest:[NSURL URLWithString:bad]], @"Reject untrusted host or scheme");
        }
        NSURL *cdn = [NSURL URLWithString:@"https://cdl.ncdn.ec/x"];
        LumenBookTransfer *hop = [LumenBookTransfer new];
        NSHTTPURLResponse *next = [[NSHTTPURLResponse alloc] initWithURL:cdn statusCode:307
            HTTPVersion:@"HTTP/1.1" headerFields:nil];
        NSMutableURLRequest *moved = [NSMutableURLRequest requestWithURL:cdn];
        [moved setValue:@"secret" forHTTPHeaderField:@"Cookie"];
        NSURLSession *offline = [NSURLSession sessionWithConfiguration:FixtureTransfer.configuration];
        NSURLSessionDataTask *suspended = [offline dataTaskWithRequest:moved];
        [hop URLSession:offline task:suspended willPerformHTTPRedirection:next newRequest:moved completionHandler:^(NSURLRequest *r){
            check(r && ![r valueForHTTPHeaderField:@"Cookie"], @"Rebuild the request on subsequent hops");
        }];
        [hop URLSession:offline task:suspended willPerformHTTPRedirection:next newRequest:[NSURLRequest requestWithURL:site]
            completionHandler:^(NSURLRequest *r){ check(!r, @"Do not reenter the catalog session"); }];
        [offline invalidateAndCancel];

        result = nil;
        lumen_site_request(win,"{\"home\":\"https://catalog.example.org\",\"url\":\"https://catalog.example.org/\","
            "\"ephemeral\":true,\"action\":\"logout\"}",reply);
        waitUntil(^BOOL{ return result != nil; });
        check([result[@"status"] isEqual:@"guest"], @"Logout");
        lumen_account_close();
        check(!session && !login && !search, @"Release session");
        NSLog(@"PASS inline account, avatar, catalog, covers, download routes, isolated cross-site transfers, byte progress and logout");
    }
}

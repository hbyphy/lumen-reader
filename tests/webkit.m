// Offline macOS smoke test. No displayed window, network login or real profile.
// clang -fobjc-arc -fblocks -framework WebKit -framework AppKit tests/webkit.m -o target/webkit-test
#import "../desktop/src/ZLibrary.m"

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
        [login.web loadHTMLString:@"<a href='/logout'>Log Out</a>" baseURL:site];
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
             "<span slot='title'>海港</span><span slot='author'>甲</span></z-bookcard>"
             "<z-bookcard href='https://other.example.org/book/9' title='Remote'></z-bookcard>"
             "<z-bookcard href='/book/9' title='夜航' extension='txt'></z-bookcard>"
            baseURL:search.target];
        waitUntil(^BOOL{ return result != nil; });
        check([result[@"items"] count]==2 && [result[@"items"][0][@"name"] isEqual:@"海港"] &&
            [result[@"items"][0][@"url"] isEqual:@"/book/abC1234Xyz/sea"] &&
            [result[@"items"][0][@"author"] isEqual:@"甲"], @"Mixed catalog and query stripping");

        result = nil;
        lumen_site_request(win,"{\"home\":\"https://catalog.example.org\",\"url\":\"https://catalog.example.org/\","
            "\"ephemeral\":true,\"action\":\"logout\"}",reply);
        waitUntil(^BOOL{ return result != nil; });
        check([result[@"status"] isEqual:@"guest"], @"Logout");
        lumen_account_close();
        check(!session && !login && !search, @"Release session");
        NSLog(@"PASS inline account, status, catalog and logout");
    }
}

// Only the account view is visible, as a child of the existing content view.
// Plain WebKit views have no Tauri scripts, message handlers or file access.
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import "Covers.h"
#import "BookTransfer.h"

static BOOL existingProfile;

static WKWebsiteDataStore *profile(NSURL *home, BOOL ephemeral) {
    existingProfile = NO;
    if (@available(macOS 14.0, *)) {
        if (!ephemeral) {
            // A dedicated, random profile per configured domain. The defaults
            // entry contains only its identifier. It never enters a backup.
            NSString *key = [@"LumenAccountProfile." stringByAppendingString:home.host.lowercaseString];
            NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
            NSString *saved = [defaults stringForKey:key];
            NSUUID *identifier = saved ? [[NSUUID alloc] initWithUUIDString:saved] : nil;
            existingProfile = identifier != nil;
            if (!identifier) {
                identifier = NSUUID.UUID;
                [defaults setObject:identifier.UUIDString forKey:key];
            }
            return [WKWebsiteDataStore dataStoreForIdentifier:identifier];
        }
    }
    return WKWebsiteDataStore.nonPersistentDataStore;
}

static BOOL secure(NSURL *url) {
    NSString *host = url.host.lowercaseString;
    return [url.scheme.lowercaseString isEqualToString:@"https"] && !url.user && !url.password
        && (!url.port || url.port.intValue == 443) && [host containsString:@"."]
        && ![host hasSuffix:@".local"] && ![host hasSuffix:@".localhost"]
        && ![host hasSuffix:@"."] && ![host containsString:@":"]
        && [host rangeOfCharacterFromSet:NSCharacterSet.letterCharacterSet].location != NSNotFound;
}

typedef void (^Reply)(const char *);
static void respond(Reply reply, NSDictionary *value) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
    NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    reply((json ?: @"{}").UTF8String);
}

@interface LumenSite : NSObject <WKNavigationDelegate, WKDownloadDelegate>
@property(nonatomic, copy) Reply reply;
@property(nonatomic, strong) WKWebView *web;
@property(nonatomic, strong) NSURL *target;
@property(nonatomic, copy) NSString *script;
@property(nonatomic, strong) NSView *panel;
@property(nonatomic, strong) NSTextField *location;
@property(nonatomic, strong) WKDownload *transfer;
@property(nonatomic, strong) NSURLSession *fileSession;
@property(nonatomic) NSUInteger redirects;
@property(nonatomic) BOOL reportProgress;
@property(nonatomic, strong) NSProgress *bytes;
@property(nonatomic, copy) NSString *destination;
@property(nonatomic, copy) NSString *mime;
@property(nonatomic) NSUInteger generation;
@property(nonatomic) BOOL downloading;
@property(nonatomic) BOOL returnOnLogin;
@property(nonatomic) BOOL loginRequested;
@end

static WKWebsiteDataStore *session;
static NSString *host, *status;
static LumenSite *login, *search, *download, *verification;
static LumenCovers *covers;
static BOOL clearing;

static BOOL sameSite(NSURL *url) {
    return secure(url) && [host isEqual:url.host.lowercaseString];
}

// Last observation is a display hint only, never an authorization check.
static NSString *statusKey(void) {
    return [@"LumenAccountSeen." stringByAppendingString:host];
}

static void observe(NSString *value) {
    if (![value isEqual:@"signed"] && ![value isEqual:@"guest"]) return;
    status = value;
    if (session.persistent) {
        [NSUserDefaults.standardUserDefaults setBool:[value isEqual:@"signed"] forKey:statusKey()];
    }
}

static NSDictionary *state(void) {
    return @{@"status": status ?: @"unknown", @"persistent": @(session.persistent)};
}

@implementation LumenSite
- (void)finish:(NSDictionary *)value {
    if (!self.reply) return;
    Reply reply = self.reply;
    self.reply = nil;
    self.web.navigationDelegate = nil;
    [self.web stopLoading];
    [self.fileSession invalidateAndCancel];
    self.fileSession = nil;
    self.transfer.delegate = nil;
    if (self.transfer) [self.transfer cancel:nil];
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [self.panel removeFromSuperview];
    if (self == login) login = nil;
    if (self == search) search = nil;
    if (self == download) download = nil;
    if (self == verification) verification = nil;
    respond(reply, value);
}

- (void)fail:(NSString *)message {
    if (self.panel) {
        self.location.stringValue = [NSString stringWithFormat:@"%@   ·   %@", host, message];
    } else {
        [self finish:@{@"error":message}];
    }
}

- (void)done:(id)sender {
    // A click on Done can precede the next account poll.
    if ([sender isKindOfClass:NSNotification.class] || !sameSite(self.web.URL)) {
        [self finish:state()];
        return;
    }
    NSUInteger generation = self.generation;
    [self.web evaluateJavaScript:self.script inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
        completionHandler:^(id info, NSError *error) {
        if (self == login && generation == self.generation && sameSite(self.web.URL) &&
            !error && [info isKindOfClass:NSDictionary.class]) observe(info[@"status"]);
        [self finish:state()];
    }];
    __weak LumenSite *weak = self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC),dispatch_get_main_queue(),^{
        [weak finish:state()];
    });
}
- (void)refresh:(id)sender {
    if (sameSite(self.web.URL)) [self.web reload];
    else [self.web loadRequest:[NSURLRequest requestWithURL:self.target]];
}
- (void)showIn:(NSWindow *)window {
    NSView *root = window.contentView;
    NSView *panel = [[NSView alloc] initWithFrame:root.bounds];
    self.panel = panel;
    panel.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    panel.wantsLayer = YES;
    panel.layer.backgroundColor = NSColor.windowBackgroundColor.CGColor;
    self.location = [NSTextField labelWithString:self.target.absoluteString];
    self.location.lineBreakMode = NSLineBreakByTruncatingMiddle;
    self.location.alignment = NSTextAlignmentCenter;
    [self.location setContentHuggingPriority:100 forOrientation:NSLayoutConstraintOrientationHorizontal];
    [self.location setContentCompressionResistancePriority:100 forOrientation:NSLayoutConstraintOrientationHorizontal];
    NSButton *back = [NSButton buttonWithTitle:@"返回书源管理" target:self action:@selector(done:)];
    back.keyEquivalent = @"\033";
    NSStackView *bar = [NSStackView stackViewWithViews:@[
        back,
        self.location,
        [NSButton buttonWithTitle:@"刷新" target:self action:@selector(refresh:)],
        [NSButton buttonWithTitle:@"完成" target:self action:@selector(done:)]
    ]];
    bar.orientation = NSUserInterfaceLayoutOrientationHorizontal;
    bar.spacing = 12;
    [root addSubview:panel positioned:NSWindowAbove relativeTo:nil];
    [panel addSubview:bar];
    [panel addSubview:self.web];
    bar.translatesAutoresizingMaskIntoConstraints = NO;
    self.web.translatesAutoresizingMaskIntoConstraints = NO;
    [NSLayoutConstraint activateConstraints:@[
        [bar.leadingAnchor constraintEqualToAnchor:panel.leadingAnchor constant:92],
        [bar.trailingAnchor constraintEqualToAnchor:panel.trailingAnchor constant:-16],
        [bar.topAnchor constraintEqualToAnchor:panel.topAnchor constant:12],
        [self.web.leadingAnchor constraintEqualToAnchor:panel.leadingAnchor],
        [self.web.trailingAnchor constraintEqualToAnchor:panel.trailingAnchor],
        [self.web.topAnchor constraintEqualToAnchor:bar.bottomAnchor constant:12],
        [self.web.bottomAnchor constraintEqualToAnchor:panel.bottomAnchor]
    ]];
    [window makeFirstResponder:self.web];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(done:)
        name:NSWindowWillCloseNotification object:window];
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url = action.request.URL;
    if (action.targetFrame && !action.targetFrame.mainFrame) {
        decision(secure(url) || [url.absoluteString isEqual:@"about:blank"] ?
            WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
        return;
    }
    if (!sameSite(url) || action.shouldPerformDownload) {
        decision(WKNavigationActionPolicyCancel);
        [self fail:@"只支持当前站点内的页面"];
        return;
    }
    if (!action.targetFrame) {
        decision(WKNavigationActionPolicyCancel);
        if (self.panel && [action.request.HTTPMethod isEqual:@"GET"]) [web loadRequest:action.request];
        return;
    }
    decision(WKNavigationActionPolicyAllow);
}

- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)navigation {
    self.generation++;
    if (self.panel) self.location.stringValue = self.target.absoluteString;
}

- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) [self fail:@"站点连接失败，请检查网址或网络"];
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)nav withError:(NSError *)error {
    [self webView:web didFailProvisionalNavigation:nav withError:error];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    [self fail:@"站点加载中断，请重试"];
}

- (BOOL)validDownload:(NSURL *)url primary:(BOOL)primary {
    if (!sameSite(url) || url.fragment || url.absoluteString.length > 4096 ||
        self.target.pathComponents.count < 3) return NO;
    NSString *path = [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].percentEncodedPath;
    NSString *expected = [@"/dl/" stringByAppendingString:self.target.pathComponents[2]];
    if ([path hasPrefix:[expected stringByAppendingString:@"/"]] || [path isEqual:expected]) return YES;
    // Only the primary control on the verified edition page may supply a
    // distinct short download code. Never infer a URL from the edition ID.
    return primary && [path rangeOfString:@"^/dl/[A-Za-z0-9_-]{8,64}/?$"
        options:NSRegularExpressionSearch].location != NSNotFound;
}

- (void)downloadFile:(NSURL *)url primary:(BOOL)primary {
    if (![self validDownload:url primary:primary]) {
        [self fail:@"未找到与此版本匹配的站内下载链接"];
        return;
    }
    self.downloading = YES;
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    [request setValue:self.target.absoluteString forHTTPHeaderField:@"Referer"];
    [self.web startDownloadUsingRequest:request completionHandler:^(WKDownload *file) {
        if (!self.reply) { [file cancel:nil]; return; }
        self.transfer = file;
        file.delegate = self;
    }];
}

- (BOOL)expectedPage {
    NSURL *url = self.web.URL;
    if (!sameSite(url)) return NO;
    if (self.panel || self == verification) return YES;
    if (self == search) return [url.path hasPrefix:@"/s/"];
    return [url.path hasPrefix:@"/book/"] && url.pathComponents.count >= 3 &&
        [url.pathComponents[2] isEqual:self.target.pathComponents[2]];
}

- (void)inspect:(NSUInteger)attempt {
    if (!self.reply || self.downloading) return;
    if (![self expectedPage]) {
        [self fail:@"站点发生跳转，请在书源管理中登录或验证"];
        return;
    }
    NSUInteger generation = self.generation;
    [self.web evaluateJavaScript:self.script inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
        completionHandler:^(id value, NSError *error) {
        if (!self.reply || generation != self.generation || ![self expectedPage]) return;
        NSDictionary *info = !error && [value isKindOfClass:NSDictionary.class] ? value : @{};
        NSString *observed = info[@"status"];
        // A late background response must not overwrite an interactive login.
        if (!login || self == login) observe(observed);
        if (self == verification) {
            if ([observed isEqual:@"signed"] || [observed isEqual:@"guest"]) {
                [self finish:state()];
                return;
            }
            if (attempt >= 10) {
                [self fail:@"暂时无法确认登录状态，请查看站点页面"];
                return;
            }
        } else if (self.panel) {
            if ([observed isEqual:@"guest"]) {
                self.returnOnLogin = YES;
                // A user explicitly requested login. Activate only the site's own
                // login control once, never submit forms or inspect input fields.
                if (!self.loginRequested && !self.web.loading && [self.web.URL.path isEqual:@"/"]) {
                    self.loginRequested = YES;
                    [self.web evaluateJavaScript:
                        @"document.querySelector('a[data-action=login].user-data__sign-title, a[data-action=login]')?.click()"
                        inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:nil];
                }
            }
            if ([observed isEqual:@"signed"] && self.returnOnLogin) {
                [self finish:state()];
                return;
            }
            self.location.stringValue = [observed isEqual:@"signed"] ?
                [NSString stringWithFormat:@"%@   ·   已登录",host] : self.target.absoluteString;
        } else if (self == search && info[@"items"]) {
            NSMutableDictionary *reply = [state() mutableCopy];
            if (!covers) covers = [LumenCovers new];
            reply[@"items"] = [covers registerItems:info[@"items"] site:self.target];
            [self finish:reply];
            return;
        } else if (self == download && info[@"link"]) {
            [self downloadFile:[NSURL URLWithString:info[@"link"]] primary:[info[@"primary"] boolValue]];
            return;
        } else if (attempt >= 6 && (!self.web.loading || attempt >= 28)) {
            if (self == search) [self fail:@"未能识别结果，请检查站点或在书源管理中完成验证"];
            else if ([info[@"challenge"] boolValue]) [self fail:@"站点要求验证，请在书源管理中打开账号页面"];
            else if ([info[@"needsLogin"] boolValue]) [self fail:@"站点要求登录，请在书源管理中登录后重试"];
            else [self fail:@"此版本的详情页未提供可识别的站内下载入口"];
            return;
        }
        __weak LumenSite *weak = self;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, self.panel ? NSEC_PER_SEC : NSEC_PER_SEC/2),
            dispatch_get_main_queue(), ^{
            if (generation == weak.generation) [weak inspect:attempt+1];
        });
    }];
}
- (void)webView:(WKWebView *)web didCommitNavigation:(WKNavigation *)nav {
    // Book cards can be ready well before third-party assets finish loading.
    [self inspect:0];
}

// Sample the transfer independently of WebKit's network callbacks. Only two
// counters cross IPC, never the signed URL, headers or the book contents.
- (void)sampleBytes:(long long)last total:(long long)previous {
    if (!self.reply || !self.reportProgress || !self.bytes) return;
    long long received = MAX(0, self.bytes.completedUnitCount);
    long long total = MAX(0, self.bytes.totalUnitCount);
    if (received != last || total != previous)
        respond(self.reply, @{@"phase":@"downloading", @"received":@(received), @"total":@(total)});
    __weak LumenSite *weak = self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 160 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        [weak sampleBytes:received total:total];
    });
}

- (void)download:(WKDownload *)file willPerformHTTPRedirection:(NSHTTPURLResponse *)response
        newRequest:(NSURLRequest *)request decisionHandler:(void (^)(WKDownloadRedirectPolicy))decide {
    if (!self.reply || file != self.transfer) {
        [file cancel:nil];
        decide(WKDownloadRedirectPolicyCancel);
        return;
    }
    NSString *failure = nil;
    if (!sameSite(response.URL) || !LumenIsRedirect(response) || ![request.HTTPMethod isEqual:@"GET"])
        failure = @"下载跳转无效";
    else if (++self.redirects > LumenMaxRedirects) failure = @"下载跳转次数过多";
    else if (sameSite(request.URL)) {
        NSString *path = request.URL.path.lowercaseString;
        if ([path hasPrefix:@"/login"] || [path hasPrefix:@"/signin"])
            failure = @"站点要求登录，请在书源管理中登录后重试";
        else { decide(WKDownloadRedirectPolicyAllow); return; }
    }

    // Stop the authenticated request before the first off-site hop. Ignore
    // any subsequent cancellation callbacks from this WKDownload.
    NSURLRequest *next = [LumenBookTransfer fileRequest:request.URL];
    file.delegate = nil;
    self.transfer = nil;
    // Cancel the task *before* resolving the redirect. A policy rejection
    // alone can remove WebKit's download proxy while a destination request
    // is still in flight. That takes down the shared network process and
    // strands the reader's existing MessageChannel, even for local books.
    [file cancel:nil];
    decide(WKDownloadRedirectPolicyCancel);
    if (failure || !next) {
        [self fail:failure ?: @"此版本跳转到了未经确认的文件服务器，已停止下载"];
        return;
    }
    self.web.navigationDelegate = nil;
    [self.web stopLoading];
    __weak LumenSite *weak = self;
    self.bytes = [NSProgress discreteProgressWithTotalUnitCount:-1];
    [self sampleBytes:-1 total:-1];
    self.fileSession = [LumenBookTransfer start:next destination:self.destination
        redirects:self.redirects progress:self.bytes completion:^(NSDictionary *result) {
            [weak finish:result];
        }];
}
- (void)download:(WKDownload *)file decideDestinationUsingResponse:(NSURLResponse *)response
        suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))done {
    if (file != self.transfer) { done(nil); return; }
    NSString *reason = sameSite(response.URL) ? LumenFileError(response, NO) : @"无法确认下载来源";
    if (!self.reply || reason) {
        done(nil);
        if (reason) [self fail:reason];
        return;
    }
    self.mime = response.MIMEType ?: @"";
    self.bytes = file.progress;
    [self sampleBytes:-1 total:-1];
    done([NSURL fileURLWithPath:self.destination]);
}
- (void)downloadDidFinish:(WKDownload *)file {
    if (file != self.transfer) return;
    self.transfer = nil;
    [self finish:@{@"mime":self.mime ?: @""}];
}
- (void)download:(WKDownload *)file didFailWithError:(NSError *)error resumeData:(NSData *)data {
    if (file != self.transfer) return;
    self.transfer = nil;
    [self fail:@"下载中断，请检查网络后重试"];
}
@end

void lumen_account_close(void) {
    NSDictionary *cancelled = @{@"error":@"站点已更改，操作已取消"};
    [verification finish:cancelled];
    [covers close];
    covers = nil;
    [login finish:cancelled];
    [search finish:cancelled];
    [download finish:cancelled];
    host = nil;
    session = nil;
    status = nil;
}

void lumen_site_request(NSWindow *window, const char *payload, Reply reply) {
    NSData *data = [NSData dataWithBytes:payload length:strlen(payload)];
    NSDictionary *input = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    NSURL *home = [NSURL URLWithString:input[@"home"]];
    NSURL *url = [NSURL URLWithString:input[@"url"]];
    NSString *action = input[@"action"];
    if (!secure(home) || !secure(url) || ![home.host isEqual:url.host] || !window.contentView) {
        respond(reply,@{@"error":@"站点或窗口不可用"});
        return;
    }
    if (clearing) { respond(reply,@{@"error":@"正在退出登录，请稍后重试"}); return; }
    if (![host isEqual:home.host.lowercaseString]) {
        lumen_account_close();
        host = home.host.lowercaseString;
        session = profile(home,[input[@"ephemeral"] boolValue]);
        if (session.persistent && [NSUserDefaults.standardUserDefaults boolForKey:statusKey()]) status = @"saved";
    }
    if ([action isEqual:@"status"]) {
        NSMutableDictionary *result = [state() mutableCopy];
        result[@"recheck"] = @(existingProfile && (!status || [status isEqual:@"saved"]));
        respond(reply,result);
        return;
    }
    if ([action isEqual:@"cover"]) {
        if (!covers) { respond(reply,@{}); return; }
        [covers thumbnailForPage:input[@"coverPage"] completion:^(NSString *jpeg) {
            respond(reply,@{@"thumbnail":jpeg});
        }];
        return;
    }
    if ([action isEqual:@"logout"]) {
        [verification finish:@{@"error":@"已退出"}];
        clearing = YES;
        [login finish:@{@"error":@"已退出"}];
        [search finish:@{@"error":@"已退出"}];
        [download finish:@{@"error":@"已退出"}];
        [session removeDataOfTypes:WKWebsiteDataStore.allWebsiteDataTypes modifiedSince:NSDate.distantPast
            completionHandler:^{
            clearing = NO;
            observe(@"guest");
            respond(reply,state());
        }];
        return;
    }
    LumenSite *task = [LumenSite new];
    task.reply = reply;
    task.target = url;
    // Both action and script are constants from the native adapter.
    task.script = [NSString stringWithFormat:@"%@\nlumenCatalog('%@')", input[@"script"], action];
    if ([action isEqual:@"account"]) {
        if (login) { respond(reply,@{@"error":@"登录页已打开"}); return; }
        [verification finish:state()];
        task.returnOnLogin = ![status isEqual:@"signed"] && ![status isEqual:@"saved"];
        login = task;
    } else if ([action isEqual:@"verify"]) {
        if (login) { respond(reply,state()); return; }
        [verification finish:state()];
        verification = task;
    } else if ([action isEqual:@"search"]) {
        [search finish:@{@"error":@"已开始新的搜索"}];
        search = task;
    } else {
        if (download) { respond(reply,@{@"error":@"请等待当前版本下载完成"}); return; }
        download = task;
        task.destination = input[@"destination"];
        task.reportProgress = [input[@"reportProgress"] boolValue];
    }
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = session;
    config.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    task.web = [[WKWebView alloc] initWithFrame:NSMakeRect(0,0,1024,768) configuration:config];
    task.web.navigationDelegate = task;
    if (task == login) {
        [task showIn:window];
    } else {
        __weak LumenSite *weak = task;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,(task == verification ? 10 : task == search ? 25 : 90)*NSEC_PER_SEC),
            dispatch_get_main_queue(), ^{ [weak fail:@"站点响应超时，请重试"]; });
    }
    [task.web loadRequest:[NSURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:20]];
}

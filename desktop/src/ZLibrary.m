// Only the account view is visible, as a child of the existing content view.
// Plain WebKit views have no Tauri scripts, message handlers or file access.
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

static WKWebsiteDataStore *profile(NSURL *home, BOOL ephemeral) {
    if (@available(macOS 14.0, *)) {
        if (!ephemeral) {
            // A dedicated, random profile per configured domain. The defaults
            // entry contains only its identifier. It never enters a backup.
            NSString *key = [@"LumenAccountProfile." stringByAppendingString:home.host.lowercaseString];
            NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
            NSString *saved = [defaults stringForKey:key];
            NSUUID *identifier = saved ? [[NSUUID alloc] initWithUUIDString:saved] : nil;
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
@property(nonatomic, copy) NSString *destination;
@property(nonatomic, copy) NSString *mime;
@property(nonatomic) NSUInteger generation;
@property(nonatomic) BOOL downloading;
@property(nonatomic) BOOL returnOnLogin;
@property(nonatomic) BOOL loginRequested;
@end

static WKWebsiteDataStore *session;
static NSString *host, *status;
static LumenSite *login, *search, *download;
static BOOL clearing;
static const long long limit = 64 * 1024 * 1024;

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
    self.transfer.delegate = nil;
    if (self.transfer) [self.transfer cancel:nil];
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [self.panel removeFromSuperview];
    if (self == login) login = nil;
    if (self == search) search = nil;
    if (self == download) download = nil;
    respond(reply, value);
}

- (void)fail:(NSString *)message {
    if (self.panel) {
        self.location.stringValue = [NSString stringWithFormat:@"%@   ·   %@", host, message];
    } else {
        [self finish:@{@"error":message}];
    }
}

- (void)done:(id)sender { [self finish:state()]; }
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

- (void)downloadFile:(NSURL *)url {
    NSString *prefix = [NSString stringWithFormat:@"/dl/%@/", self.target.pathComponents[2]];
    if (!sameSite(url) || ![url.path hasPrefix:prefix]) {
        [self fail:@"该版本没有可用的站内下载链接"];
        return;
    }
    self.downloading = YES;
    [self.web startDownloadUsingRequest:[NSURLRequest requestWithURL:url] completionHandler:^(WKDownload *file) {
        if (!self.reply) { [file cancel:nil]; return; }
        self.transfer = file;
        file.delegate = self;
    }];
}

- (BOOL)expectedPage {
    NSURL *url = self.web.URL;
    if (!sameSite(url)) return NO;
    if (self.panel) return YES;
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
        observe(observed);
        if (self.panel) {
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
            reply[@"items"] = info[@"items"];
            [self finish:reply];
            return;
        } else if (self == download && info[@"link"]) {
            [self downloadFile:[NSURL URLWithString:info[@"link"]]];
            return;
        } else if (attempt >= 6 && (!self.web.loading || attempt >= 28)) {
            [self fail:self == search ? @"未能识别结果，请检查站点或在书源管理中完成验证" :
                @"无法获取此版本，请检查账号权限或选择其他版本"];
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

- (void)download:(WKDownload *)file willPerformHTTPRedirection:(NSHTTPURLResponse *)response
        newRequest:(NSURLRequest *)request decisionHandler:(void (^)(WKDownloadRedirectPolicy))decide {
    BOOL allowed = self.reply && sameSite(request.URL);
    decide(allowed ? WKDownloadRedirectPolicyAllow : WKDownloadRedirectPolicyCancel);
    if (!allowed) [self fail:@"此版本需要跨站下载，暂不支持"];
}
- (void)download:(WKDownload *)file decideDestinationUsingResponse:(NSURLResponse *)response
        suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))done {
    long long size = response.expectedContentLength;
    if (!self.reply || !sameSite(response.URL) || size <= 0 || size > limit ||
        ([response isKindOfClass:NSHTTPURLResponse.class] && ((NSHTTPURLResponse *)response).statusCode != 200)) {
        done(nil);
        [self fail:size > limit ? @"文件超过 64 MiB" : @"无法确认文件大小或下载权限"];
        return;
    }
    self.mime = response.MIMEType ?: @"";
    done([NSURL fileURLWithPath:self.destination]);
}
- (void)downloadDidFinish:(WKDownload *)file {
    self.transfer = nil;
    [self finish:@{@"mime":self.mime ?: @""}];
}
- (void)download:(WKDownload *)file didFailWithError:(NSError *)error resumeData:(NSData *)data {
    self.transfer = nil;
    [self fail:@"下载未完成，请检查网络或账号权限"];
}
@end

void lumen_account_close(void) {
    NSDictionary *cancelled = @{@"error":@"站点已更改，操作已取消"};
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
    if ([action isEqual:@"status"]) { respond(reply,state()); return; }
    if ([action isEqual:@"logout"]) {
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
        task.returnOnLogin = ![status isEqual:@"signed"] && ![status isEqual:@"saved"];
        login = task;
    } else if ([action isEqual:@"search"]) {
        [search finish:@{@"error":@"已开始新的搜索"}];
        search = task;
    } else {
        if (download) { respond(reply,@{@"error":@"请等待当前版本下载完成"}); return; }
        download = task;
        task.destination = input[@"destination"];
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
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,(task == search ? 25 : 90)*NSEC_PER_SEC),
            dispatch_get_main_queue(), ^{ [weak fail:@"站点响应超时，请重试"]; });
    }
    [task.web loadRequest:[NSURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:20]];
}

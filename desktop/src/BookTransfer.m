#import "BookTransfer.h"

static const long long limit = 64 * 1024 * 1024;

BOOL LumenIsRedirect(NSHTTPURLResponse *response) {
    switch (response.statusCode) {
        case 301: case 302: case 303: case 307: case 308: return YES;
        default: return NO;
    }
}

NSString *LumenFileError(NSURLResponse *response, BOOL streaming) {
    NSInteger code = [response isKindOfClass:NSHTTPURLResponse.class] ? ((NSHTTPURLResponse *)response).statusCode : 0;
    if (code == 401) return @"站点要求登录，请在书源管理中登录后重试";
    if (code == 403) return @"站点拒绝了下载请求（403），请在书源管理中检查站点验证";
    if (code == 429) return @"站点限制了请求频率，请稍后再试";
    if (code != 200) return [NSString stringWithFormat:@"站点未返回文件（HTTP %ld）",(long)code];
    if ([response.MIMEType isEqual:@"text/html"] || [response.MIMEType isEqual:@"application/xhtml+xml"])
        return streaming ? @"文件服务器返回了网页，未收到图书文件，请重新获取下载链接" :
            @"书源返回了网页，未收到图书文件，请在书源管理中检查登录状态或下载额度";
    if (response.expectedContentLength > limit) return @"文件超过 64 MiB";
    if (response.expectedContentLength == 0) return @"站点返回了空文件";
    if (response.expectedContentLength < 0 && !streaming)
        return @"站点未提供有效的文件大小，暂时无法直接入库";
    return nil;
}

// The session owns this delegate for one transfer. Its private serial queue
// handles responses and disk writes. Only the result reaches the main queue.
@interface LumenBookTransfer ()
@property(nonatomic, copy) NSString *destination;
@property(nonatomic, copy) void (^completion)(NSDictionary *);
@property(nonatomic, copy) NSString *failure;
@property(nonatomic, copy) NSString *mime;
@property(nonatomic, strong) NSFileHandle *output;
@property(nonatomic) NSUInteger redirects;
@property(nonatomic) long long expected;
@property(nonatomic) long long received;
@property(nonatomic, strong) NSProgress *progress;
@end

@implementation LumenBookTransfer
+ (NSURLRequest *)fileRequest:(NSURL *)url {
    if (![url.scheme.lowercaseString isEqual:@"https"] || url.user || url.password ||
        (url.port && url.port.integerValue != 443) || url.fragment || url.absoluteString.length > 8192)
        return nil;
    // Match complete DNS labels, never a substring of a URL or a shared
    // parent of the user-configurable catalog. Keep signed paths intact.
    NSString *domain = url.host.lowercaseString;
    NSString *pattern = @"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:ncdn\\.ec|cdn-zlib\\.sk)$";
    if (!domain.length || domain.length > 253 ||
        [domain rangeOfString:pattern options:NSRegularExpressionSearch].location == NSNotFound)
        return nil;
    // Rebuild every hop from the URL alone. Do not copy WebKit headers.
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    request.HTTPShouldHandleCookies = NO;
    [request setValue:@"identity" forHTTPHeaderField:@"Accept-Encoding"];
    return request;
}

+ (NSURLSessionConfiguration *)configuration {
    NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    config.HTTPCookieStorage = nil;
    config.HTTPShouldSetCookies = NO;
    config.URLCredentialStorage = nil;
    config.URLCache = nil;
    config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
    config.timeoutIntervalForRequest = 25;
    config.timeoutIntervalForResource = 90;
    return config;
}

+ (NSURLSession *)start:(NSURLRequest *)request destination:(NSString *)path
    redirects:(NSUInteger)redirects progress:(NSProgress *)progress
    completion:(void (^)(NSDictionary *))completion {
    LumenBookTransfer *transfer = [self new];
    transfer.destination = path;
    transfer.completion = completion;
    transfer.redirects = redirects;
    transfer.progress = progress;
    NSURLSession *session = [NSURLSession sessionWithConfiguration:[self configuration]
        delegate:transfer delegateQueue:nil];
    [[session dataTaskWithRequest:request] resume];
    return session;
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    didReceiveChallenge:(NSURLAuthenticationChallenge *)challenge
    completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition, NSURLCredential *))reply {
    if ([challenge.protectionSpace.authenticationMethod isEqual:NSURLAuthenticationMethodServerTrust]) {
        reply(NSURLSessionAuthChallengePerformDefaultHandling, nil);
    } else {
        self.failure = @"文件服务器要求额外认证，已停止下载";
        reply(NSURLSessionAuthChallengeCancelAuthenticationChallenge, nil);
    }
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
    completionHandler:(void (^)(NSURLRequest *))reply {
    NSURLRequest *next = LumenIsRedirect(response) ? [LumenBookTransfer fileRequest:request.URL] : nil;
    if (++self.redirects > LumenMaxRedirects) self.failure = @"下载跳转次数过多";
    else if (!next) self.failure = @"文件服务器跳转到了未经确认的地址，已停止下载";
    reply(self.failure ? nil : next);
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task
    didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))reply {
    if (!self.failure) self.failure = [LumenBookTransfer fileRequest:response.URL] ?
        LumenFileError(response, YES) : @"无法确认文件服务器地址";
    if (!self.failure) {
        self.expected = response.expectedContentLength;
        self.progress.totalUnitCount = self.expected;
        self.mime = response.MIMEType;
        // The Rust adapter supplies a unique, private temporary directory.
        // Never use a file name or a destination from the server.
        if ([NSFileManager.defaultManager createFileAtPath:self.destination contents:nil attributes:nil])
            self.output = [NSFileHandle fileHandleForWritingAtPath:self.destination];
        if (!self.output) self.failure = @"无法创建下载临时文件";
    }
    reply(self.failure ? NSURLSessionResponseCancel : NSURLSessionResponseAllow);
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    if (self.failure) return;
    if (data.length > (NSUInteger)(limit - self.received)) self.failure = @"文件超过 64 MiB";
    else if (![self.output writeData:data error:nil]) self.failure = @"无法保存下载文件，请检查可用空间";
    else {
        self.received += data.length;
        self.progress.completedUnitCount = self.received;
    }
    if (self.failure) [task cancel];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    BOOL closed = [self.output closeAndReturnError:nil];
    if (!self.failure && (error || !closed || !self.received ||
        (self.expected >= 0 && self.received != self.expected)))
        self.failure = @"文件下载不完整，请重试";
    NSDictionary *result = self.failure ? @{@"error":self.failure} : @{@"mime":self.mime ?: @""};
    [session finishTasksAndInvalidate];
    dispatch_async(dispatch_get_main_queue(), ^{ self.completion(result); });
}
@end

// Offline test adapter. Supply the body without a network connection.
#import "../desktop/src/BookTransfer.h"

@interface FixtureProtocol : NSURLProtocol
@end
@implementation FixtureProtocol
+ (BOOL)canInitWithRequest:(NSURLRequest *)request { return YES; }
+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request { return request; }
- (void)startLoading {
    NSURLRequest *req = self.request;
    for (NSString *key in @[@"Cookie", @"Authorization", @"Referer", @"Origin", @"Proxy-Authorization"]) {
        if ([req valueForHTTPHeaderField:key]) abort();
    }
    if (![req.HTTPMethod isEqual:@"GET"] || req.HTTPShouldHandleCookies ||
        ![req.URL.query isEqual:@"id=a%2Fb%3D&part=2"]) abort();
    NSString *path = req.URL.path;
    NSData *body = [@"海边的一座灯塔。" dataUsingEncoding:NSUTF8StringEncoding];
    NSMutableDictionary *headers = [@{@"Content-Type": @"text/plain"} mutableCopy];
    if ([path isEqual:@"/fixture.epub"]) {
        body = [NSData dataWithContentsOfFile:NSProcessInfo.processInfo.environment[@"TEST_EPUB"]];
        headers[@"Content-Type"] = @"application/epub+zip";
        headers[@"Content-Length"] = @(body.length).stringValue;
    }
    if ([path isEqual:@"/sized"] || [path isEqual:@"/chunked"])
        body = [NSMutableData dataWithLength:131072];
    if ([path isEqual:@"/sized"]) headers[@"Content-Length"] = @(body.length).stringValue;
    if ([path isEqual:@"/html"]) headers[@"Content-Type"] = @"text/html";
    if ([path isEqual:@"/short"]) headers[@"Content-Length"] = @"12000";
    if ([path isEqual:@"/huge"]) headers[@"Content-Length"] = @"67108865";
    NSHTTPURLResponse *r = [[NSHTTPURLResponse alloc] initWithURL:req.URL
        statusCode:[path isEqual:@"/expired"] ? 403 : 200 HTTPVersion:@"HTTP/1.1" headerFields:headers];
    [self.client URLProtocol:self didReceiveResponse:r cacheStoragePolicy:NSURLCacheStorageNotAllowed];
    if ([path isEqual:@"/sized"] || [path isEqual:@"/chunked"]) {
        [self.client URLProtocol:self didLoadData:[body subdataWithRange:NSMakeRange(0, 65536)]];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 420 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
            [self.client URLProtocol:self didLoadData:[body subdataWithRange:NSMakeRange(65536, body.length-65536)]];
            [self.client URLProtocolDidFinishLoading:self];
        });
        return;
    }
    [self.client URLProtocol:self didLoadData:body];
    [self.client URLProtocolDidFinishLoading:self];
}
- (void)stopLoading {}
@end

@interface FixtureTransfer : LumenBookTransfer
@end
@implementation FixtureTransfer
+ (NSURLSessionConfiguration *)configuration {
    NSURLSessionConfiguration *config = [super configuration];
    if (config.HTTPCookieStorage || config.HTTPShouldSetCookies || config.URLCredentialStorage || config.URLCache)
        abort();
    config.protocolClasses = @[FixtureProtocol.class];
    return config;
}
@end

@interface FixtureDownload : NSObject
@property(nonatomic, weak) id delegate;
@property(nonatomic) BOOL cancelled;
- (void)cancel:(void (^)(NSData *))completion;
@end
@implementation FixtureDownload
- (void)cancel:(void (^)(NSData *))completion {
    self.cancelled = YES;
    if (completion) completion(nil);
}
@end

// Restrict the substitution to the WebKit adapter in this test translation unit.
#define LumenBookTransfer FixtureTransfer
#import "../desktop/src/ZLibrary.m"
#undef LumenBookTransfer

static void redirectFixture(LumenSite *site, NSURL *source, NSString *address) {
    NSHTTPURLResponse *redirect = [[NSHTTPURLResponse alloc] initWithURL:source
        statusCode:302 HTTPVersion:@"HTTP/1.1" headerFields:@{@"Location":address}];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:address]];
    for (NSString *key in @[@"Referer", @"Cookie", @"Authorization", @"Origin"])
        [request setValue:@"must-not-forward" forHTTPHeaderField:key];
    WKDownload *job = (WKDownload *)(id)[FixtureDownload new];
    site.transfer = job;
    [site download:job willPerformHTTPRedirection:redirect newRequest:request decisionHandler:^(WKDownloadRedirectPolicy policy) {
        if (policy != WKDownloadRedirectPolicyCancel || ![(FixtureDownload *)(id)job cancelled]) abort();
    }];
    // A late WebKit cancellation must not win the race with the CDN.
    [site download:job didFailWithError:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorCancelled userInfo:nil] resumeData:nil];
}

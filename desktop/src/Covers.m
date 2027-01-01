#import "Covers.h"
#import <ImageIO/ImageIO.h>

static const NSUInteger maxCoverBytes = 2 * 1024 * 1024;

static NSURL *coverURL(NSString *source, NSURL *site) {
    if (![source isKindOfClass:NSString.class] || !source.length || source.length > 1024) return nil;
    NSURL *url = [NSURL URLWithString:source];
    NSString *domain = url.host.lowercaseString;
    if (![url.scheme.lowercaseString isEqual:@"https"] || url.port || url.user || url.password ||
        url.query || url.fragment || !domain.length) return nil;
    if (![domain isEqual:site.host.lowercaseString] && ![domain hasSuffix:@".cdn-zlib.sk"]) return nil;
    // Only public cover files. Don't accept general CDN URLs or signed queries.
    NSString *path = [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].percentEncodedPath;
    NSString *pattern = @"^/covers[0-9]*/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\\.(?:jpg|jpeg|png|webp)$";
    if (!path || [path rangeOfString:pattern options:NSRegularExpressionSearch|NSCaseInsensitiveSearch].location == NSNotFound)
        return nil;
    return url;
}

static NSString *smallJPEG(NSData *bytes) {
    if (!bytes.length || bytes.length > maxCoverBytes) return @"";
    CGImageSourceRef input = CGImageSourceCreateWithData((__bridge CFDataRef)bytes, NULL);
    if (!input) return @"";
    NSString *type = (__bridge NSString *)CGImageSourceGetType(input);
    NSDictionary *props = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(input, 0, NULL));
    double width = [props[(__bridge NSString *)kCGImagePropertyPixelWidth] doubleValue];
    double height = [props[(__bridge NSString *)kCGImagePropertyPixelHeight] doubleValue];
    CGImageRef thumb = NULL;
    if (type && [@[@"public.jpeg", @"public.png", @"org.webmproject.webp"] containsObject:type] &&
        width >= 30 && height >= 40 && width*height <= 12000000) {
        NSDictionary *options = @{
            (__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways:@YES,
            (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform:@YES,
            (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize:@180
        };
        thumb = CGImageSourceCreateThumbnailAtIndex(input, 0, (__bridge CFDictionaryRef)options);
    }
    CFRelease(input);
    if (!thumb) return @"";
    NSMutableData *data = [NSMutableData data];
    CGImageDestinationRef dest = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)data,
        CFSTR("public.jpeg"), 1, NULL);
    BOOL ok = NO;
    if (dest) {
        NSDictionary *options = @{(__bridge NSString *)kCGImageDestinationLossyCompressionQuality:@0.82};
        CGImageDestinationAddImage(dest, thumb, (__bridge CFDictionaryRef)options);
        ok = CGImageDestinationFinalize(dest);
        CFRelease(dest);
    }
    CGImageRelease(thumb);
    if (!ok || data.length > 64*1024) return @"";
    return [@"data:image/jpeg;base64," stringByAppendingString:[data base64EncodedStringWithOptions:0]];
}

@interface LumenCovers () <NSURLSessionDataDelegate>
@property(nonatomic, strong) NSURLSession *network;
@property(nonatomic, strong) NSDictionary<NSString *,NSURL *> *pages;
@property(nonatomic, strong) NSMutableDictionary<NSNumber *,NSMutableData *> *buffers;
@property(nonatomic, strong) NSMutableDictionary<NSURL *,NSMutableArray *> *waiting;
@property(nonatomic, strong) NSCache<NSURL *,NSString *> *cache;
@end

@implementation LumenCovers
- (instancetype)init {
    if ((self = [super init])) {
        _buffers = [NSMutableDictionary dictionary];
        _waiting = [NSMutableDictionary dictionary];
        _cache = [NSCache new];
        _cache.countLimit = 128;
        NSURLSessionConfiguration *conf = NSURLSessionConfiguration.ephemeralSessionConfiguration;
        conf.HTTPCookieStorage = nil;
        conf.HTTPShouldSetCookies = NO;
        conf.URLCredentialStorage = nil;
        conf.URLCache = nil;
        conf.HTTPMaximumConnectionsPerHost = 4;
        conf.timeoutIntervalForResource = 12;
        _network = [NSURLSession sessionWithConfiguration:conf delegate:self delegateQueue:NSOperationQueue.mainQueue];
    }
    return self;
}

- (void)close {
    [self.network invalidateAndCancel];
    self.network = nil;
    self.pages = nil;
    [self.cache removeAllObjects];
}

- (NSArray *)registerItems:(NSArray *)items site:(NSURL *)site {
    NSMutableDictionary *pages = [NSMutableDictionary dictionary];
    NSMutableArray *filtered = [NSMutableArray array];
    for (NSDictionary *item in items) {
        NSMutableDictionary *row = [item mutableCopy];
        NSURL *cover = coverURL(row[@"cover"], site);
        [row removeObjectForKey:@"cover"];
        if (cover && [row[@"url"] hasPrefix:@"/book/"]) {
            NSURL *page = [NSURL URLWithString:row[@"url"] relativeToURL:site].absoluteURL;
            if (page) {
                pages[page.absoluteString] = cover;
                row[@"has_cover"] = @YES;
            }
        }
        [filtered addObject:row];
    }
    self.pages = pages;
    return filtered;
}

- (void)thumbnailForPage:(NSString *)page completion:(void (^)(NSString *))completion {
    NSURL *url = self.pages[page];
    if (!url || !self.network) { completion(@""); return; }
    NSString *hit = [self.cache objectForKey:url];
    if (hit) { completion(hit); return; }
    if (self.waiting[url]) {
        [self.waiting[url] addObject:[completion copy]];
        return;
    }
    self.waiting[url] = [NSMutableArray arrayWithObject:[completion copy]];
    [[self.network dataTaskWithURL:url] resume];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
    completionHandler:(void (^)(NSURLRequest *))reply {
    reply(nil);
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task
    didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))reply {
    if (![response isKindOfClass:NSHTTPURLResponse.class] || ((NSHTTPURLResponse *)response).statusCode != 200 ||
        ![response.MIMEType hasPrefix:@"image/"] || response.expectedContentLength > (long long)maxCoverBytes) {
        reply(NSURLSessionResponseCancel);
        return;
    }
    self.buffers[@(task.taskIdentifier)] = [NSMutableData data];
    reply(NSURLSessionResponseAllow);
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    NSMutableData *buffer = self.buffers[@(task.taskIdentifier)];
    if (buffer.length + data.length > maxCoverBytes) {
        [self.buffers removeObjectForKey:@(task.taskIdentifier)];
        [task cancel];
    } else [buffer appendData:data];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    NSURL *key = task.originalRequest.URL;
    NSData *data = self.buffers[@(task.taskIdentifier)];
    [self.buffers removeObjectForKey:@(task.taskIdentifier)];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0), ^{
        NSString *jpeg = error ? @"" : smallJPEG(data);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (self.network && jpeg.length) [self.cache setObject:jpeg forKey:key];
            NSArray *callbacks = self.waiting[key];
            [self.waiting removeObjectForKey:key];
            for (void (^callback)(NSString *) in callbacks) callback(self.network ? jpeg : @"");
        });
    });
}
@end

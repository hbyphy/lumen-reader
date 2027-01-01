#import <Foundation/Foundation.h>

// Used only after the configured site's own download endpoint redirects.
static const NSUInteger LumenMaxRedirects = 5;
BOOL LumenIsRedirect(NSHTTPURLResponse *response);
NSString *LumenFileError(NSURLResponse *response, BOOL streaming);

@interface LumenBookTransfer : NSObject <NSURLSessionDataDelegate>
+ (NSURLSessionConfiguration *)configuration;
+ (NSURLRequest *)fileRequest:(NSURL *)url;
+ (NSURLSession *)start:(NSURLRequest *)request destination:(NSString *)path
    redirects:(NSUInteger)redirects progress:(NSProgress *)progress
    completion:(void (^)(NSDictionary *))completion;
@end

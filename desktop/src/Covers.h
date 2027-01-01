#import <Foundation/Foundation.h>

// Scoped to the last search. Callers request a validated edition, never an
// arbitrary network URL. All state and delegate callbacks live on main.
@interface LumenCovers : NSObject
- (NSArray *)registerItems:(NSArray *)items site:(NSURL *)site;
- (void)thumbnailForPage:(NSString *)page completion:(void (^)(NSString *))completion;
- (void)close;
@end

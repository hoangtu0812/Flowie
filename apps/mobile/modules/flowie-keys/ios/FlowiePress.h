#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// Tells React Native of a key as a key press of the box `inner` belongs to, in the same queue as the box's letters. `key` holds what the press says.
// VI: Báo cho React Native một phím như phím nhấn của ô nhập chứa `inner`, trong cùng hàng đợi với chữ của ô. `key` là nội dung của phím nhấn.
FOUNDATION_EXTERN void FlowiePress(UIView *inner, NSDictionary<NSString *, id> *key);

NS_ASSUME_NONNULL_END

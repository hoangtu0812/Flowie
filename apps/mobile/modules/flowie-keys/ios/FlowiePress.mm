#import "FlowiePress.h"

#import <React/RCTViewComponentView.h>
#import <folly/dynamic.h>

// The emitter of a component is only open to its own class. VI: Bộ phát sự kiện của một component chỉ mở cho chính lớp của nó.
@interface RCTViewComponentView (FlowiePress)
- (void)flowiePress:(NSDictionary<NSString *, id> *)key;
@end

@implementation RCTViewComponentView (FlowiePress)
- (void)flowiePress:(NSDictionary<NSString *, id> *)key
{
  if (!_eventEmitter) return;
  folly::dynamic payload = folly::dynamic::object("key", std::string([key[@"key"] UTF8String]));
  for (NSString *held in @[ @"ctrl", @"alt", @"shift" ]) payload[std::string(held.UTF8String)] = (bool)[key[held] boolValue];
  _eventEmitter->dispatchEvent("keyPress", std::move(payload));
}
@end

void FlowiePress(UIView *inner, NSDictionary<NSString *, id> *key)
{
  UIView *view = inner;
  while (view && ![view isKindOfClass:RCTViewComponentView.class]) view = view.superview;
  [(RCTViewComponentView *)view flowiePress:key];
}

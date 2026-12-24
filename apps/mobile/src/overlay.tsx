// What slides in this app: one easing for screens and panels, the panel that comes from the bottom or the right over
// a dimmed screen and is dragged away, and the short message at the top.
// VI: Những gì trượt trong app: một kiểu chuyển động cho màn hình và bảng, bảng trượt từ dưới hoặc từ phải lên nền tối và
// VI: kéo đi được, và dòng thông báo ngắn ở trên cùng.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, PanResponder, Pressable, StyleSheet, useWindowDimensions, type GestureResponderHandlers } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mayMove } from './bot-motion';
import { clearToast, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { t } from './words';

const EASE = Easing.bezier(0.16, 1, 0.3, 1);
export function glide(value: Animated.Value, toValue: number, done?: () => void) {
   Animated.timing(value, { toValue, duration: mayMove() ? 300 : 0, easing: EASE, useNativeDriver: true, isInteraction: false }).start(
      ({ finished }) => finished && done?.()
   );
}

// `children` gets the handlers of the part that drags the panel away. What was last shown stays while it leaves.
// VI: `children` nhận handler cho phần dùng để kéo bảng đi. Nội dung hiện gần nhất được giữ trong lúc bảng rời đi.
export function Overlay({
   open,
   close,
   side,
   children,
}: {
   open: boolean;
   close: () => void;
   side: 'bottom' | 'right';
   children: (grip: GestureResponderHandlers) => ReactNode;
}) {
   const window = useWindowDimensions();
   const right = side === 'right';
   const size = right ? window.width : window.height;
   // 0 is in place, 1 is off the screen. VI: 0 là đúng chỗ, 1 là ngoài màn hình.
   const [at] = useState(() => new Animated.Value(1));
   const [shown, setShown] = useState(open);
   if (open && !shown) setShown(true);
   const kept = useRef(children);
   if (open) kept.current = children;
   const now = useRef({ close, size, open });
   now.current = { close, size, open };
   useEffect(() => {
      if (shown) glide(at, open ? 0 : 1, open ? undefined : () => setShown(false));
   }, [open, shown]);
   const [pan] = useState(() =>
      PanResponder.create({
         onMoveShouldSetPanResponder: (_, { dx, dy }) => (right ? dx > 12 && dx > 2 * Math.abs(dy) : dy > 6 && dy > Math.abs(dx)),
         onPanResponderMove: (_, { dx, dy }) => at.setValue(Math.max(0, (right ? dx : dy) / now.current.size)),
         onPanResponderRelease: (_, { dx, dy, vx, vy }) => {
            if ((right ? dx : dy) > 90 || (right ? vx : vy) > 0.6) now.current.close();
            // A panel that only stepped back stays, so it returns to its place. VI: Bảng chỉ lùi một bước thì ở lại, nên trở về đúng chỗ.
            requestAnimationFrame(() => now.current.open && glide(at, 0));
         },
         onPanResponderTerminate: () => glide(at, 0),
      })
   );
   if (!shown) return null;
   const move = at.interpolate({ inputRange: [0, 1], outputRange: [0, size] });
   return (
      <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
         <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#0008', opacity: at.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Close')} onPress={close} style={{ flex: 1 }} />
         </Animated.View>
         <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end' }}>
            <Animated.View
               style={[
                  right ? { flex: 1, marginLeft: '16%' } : { maxHeight: '88%' },
                  { transform: [right ? { translateX: move } : { translateY: move }] },
               ]}
               {...(right ? pan.panHandlers : undefined)}
            >
               {kept.current(pan.panHandlers)}
            </Animated.View>
         </KeyboardAvoidingView>
      </Modal>
   );
}

// The short message `toast()` shows, over everything but an open panel; a tap or a few seconds end it.
// VI: Dòng ngắn do `toast()` hiện, nằm trên mọi thứ trừ bảng đang mở; chạm vào hoặc sau vài giây thì mất.
export function Toast() {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const message = useStore((state) => state.toast);
   const [at] = useState(() => new Animated.Value(1));
   const [last, setLast] = useState(message);
   if (message && message !== last) setLast(message);
   useEffect(() => {
      glide(at, message ? 0 : 1);
      if (!message) return;
      const timer = setTimeout(clearToast, message.text.length > 40 ? 5000 : 2200);
      return () => clearTimeout(timer);
   }, [message]);
   return (
      <Animated.View
         pointerEvents={message ? 'box-none' : 'none'}
         style={{
            position: 'absolute',
            left: 16,
            right: 16,
            top: insets.top + 8,
            opacity: at.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
            transform: [{ translateY: at.interpolate({ inputRange: [0, 1], outputRange: [0, -120] }) }],
         }}
      >
         <Pressable
            accessibilityLiveRegion="polite"
            accessibilityLabel={message?.text}
            onPress={clearToast}
            style={{ backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, elevation: 6 }}
         >
            <Text style={{ color: colors.onPrimary, fontSize: 15, lineHeight: 20, fontWeight: '500' }}>{last?.text}</Text>
         </Pressable>
      </Animated.View>
   );
}

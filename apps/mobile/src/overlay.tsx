// What slides in this app: one easing for screens and panels, the panel that comes from the bottom over a dimmed
// screen and is dragged away, and the short message at the top.
// VI: Những gì trượt trong app: một kiểu chuyển động cho màn hình và bảng, bảng trượt từ dưới lên nền tối và kéo đi được,
// VI: và dòng thông báo ngắn ở trên cùng.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, PanResponder, Pressable, StyleSheet, useWindowDimensions, type GestureResponderHandlers } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mayMove } from './bot-motion';
import { clearToast, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { t } from './words';

const EASE = Easing.bezier(0.16, 1, 0.3, 1);
// With `speed`, in the value's own units a second, it goes on as fast as the finger that let it go.
// VI: Có `speed`, theo đơn vị của giá trị mỗi giây, thì nó đi tiếp nhanh như ngón tay vừa thả.
export function glide(value: Animated.Value, toValue: number, done?: () => void, duration = 300, speed?: number) {
   if (speed !== undefined && mayMove()) {
      return Animated.spring(value, { toValue, velocity: speed, stiffness: 220, damping: 30, mass: 1, overshootClamping: true, restDisplacementThreshold: 0.001, restSpeedThreshold: 0.01, useNativeDriver: true, isInteraction: false }).start(
         ({ finished }) => finished && done?.()
      );
   }
   Animated.timing(value, { toValue, duration: mayMove() ? duration : 0, easing: EASE, useNativeDriver: true, isInteraction: false }).start(
      ({ finished }) => finished && done?.()
   );
}

// Touches on a panel also reach the screen it was opened from, which must not slide meanwhile.
// VI: Chạm trên một bảng cũng tới màn đã mở nó, và màn đó không được trượt trong lúc ấy.
let panels = 0;
export const panelOpen = () => panels > 0;
export function usePanel(open: boolean) {
   useEffect(() => {
      if (!open) return;
      panels += 1;
      return () => void (panels -= 1);
   }, [open]);
}

// `children` gets the handlers of the part that drags the panel away. What was last shown stays while it leaves.
// VI: `children` nhận handler cho phần dùng để kéo bảng đi. Nội dung hiện gần nhất được giữ trong lúc bảng rời đi.
export function Overlay({
   open,
   close,
   children,
}: {
   open: boolean;
   close: () => void;
   children: (grip: GestureResponderHandlers) => ReactNode;
}) {
   const { height: size } = useWindowDimensions();
   // 0 is in place, 1 is off the screen. VI: 0 là đúng chỗ, 1 là ngoài màn hình.
   const [at] = useState(() => new Animated.Value(1));
   const [shown, setShown] = useState(open);
   if (open && !shown) setShown(true);
   usePanel(shown);
   const kept = useRef(children);
   if (open) kept.current = children;
   const now = useRef({ close, size, open });
   now.current = { close, size, open };
   useEffect(() => {
      if (shown) glide(at, open ? 0 : 1, open ? undefined : () => setShown(false));
   }, [open, shown]);
   const [pan] = useState(() =>
      PanResponder.create({
         onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > 6 && dy > Math.abs(dx),
         onPanResponderMove: (_, { dy }) => at.setValue(Math.max(0, dy / now.current.size)),
         onPanResponderRelease: (_, { dy, vy }) => {
            if (dy > 90 || vy > 0.6) now.current.close();
            // A panel that only stepped back stays, so it returns to its place. VI: Bảng chỉ lùi một bước thì ở lại, nên trở về đúng chỗ.
            requestAnimationFrame(() => now.current.open && glide(at, 0));
         },
         onPanResponderTerminate: () => glide(at, 0),
      })
   );
   if (!shown) return null;
   return (
      <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
         <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#0008', opacity: at.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Close')} onPress={close} style={{ flex: 1 }} />
         </Animated.View>
         <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end' }}>
            <Animated.View style={{ maxHeight: '88%', transform: [{ translateY: at.interpolate({ inputRange: [0, 1], outputRange: [0, size] }) }] }}>
               {kept.current(pan.panHandlers)}
            </Animated.View>
         </KeyboardAvoidingView>
         <Toast />
      </Modal>
   );
}

// The short message `toast()` shows, over everything, also drawn in an open panel, which is a window above the app's; a tap or a
// few seconds end it.
// VI: Dòng ngắn do `toast()` hiện, nằm trên mọi thứ, và được vẽ cả trong bảng đang mở, vì bảng là một cửa sổ nằm trên cửa sổ của app;
// VI: chạm vào hoặc sau vài giây thì mất.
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

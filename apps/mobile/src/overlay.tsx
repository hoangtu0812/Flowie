// What slides in this app: one easing for screens and panels, the panel that comes from the bottom over a dimmed
// screen and is dragged away, and the short message at the top.
// VI: Những gì trượt trong app: một kiểu chuyển động cho màn hình và bảng, bảng trượt từ dưới lên nền tối và kéo đi được,
// VI: và dòng thông báo ngắn ở trên cùng.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, AppState, Easing, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderHandlers, type ViewProps } from 'react-native';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import { Cover } from './cover';
import { mayMove, run } from './motion';
import { settle } from './places';
import { clearToast, useSide, useStore } from './store';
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
   run(value, toValue, duration, EASE, done);
}

// Touches on a panel also reach the screen it was opened from, which must not slide meanwhile.
// VI: Chạm trên một bảng cũng tới màn đã mở nó, và màn đó không được trượt trong lúc ấy.
let panels = 0;
// When the screen last came back into view, from under a panel or from another app. VI: Lúc màn hình hiện lại gần nhất, sau khi bảng đóng hoặc từ app khác về.
let uncoveredAt = 0;
export const uncovered = () => void (uncoveredAt = performance.now());
export const uncoveredSince = () => uncoveredAt;
export const panelOpen = () => panels > 0;
// Words are being chosen on the screen with the finger, which must not turn the page meanwhile.
// VI: Đang dùng ngón tay chọn chữ trên màn hình, nên trong lúc đó không được lật trang.
let choosing = false;
export const chooseWords = (on: boolean) => void (choosing = on);
export const choosesWords = () => choosing;
export function usePanel(open: boolean) {
   useEffect(() => {
      if (!open) return;
      panels += 1;
      return () => {
         panels -= 1;
         uncovered();
      };
   }, [open]);
}

// iOS stands one thing at a time over the app. What is asked for while a panel is still leaving is lost: a second panel never shows, and a
// screen of the system, such as the photo library, goes away with the panel, which then stays on: clear, over everything, taking every
// touch. So the next one waits until iOS says the last is gone. Android opens each in a window of its own and waits for nothing.
// `up` holds the panels that are there or leaving; a panel inside another one (`Inside`) does not wait for that.
// VI: iOS chỉ để một thứ đứng trên app mỗi lúc. Thứ được gọi khi một bảng còn đang rời đi sẽ mất: bảng thứ hai không bao giờ hiện, còn màn
// VI: hình của hệ thống, như thư viện ảnh, đóng theo bảng, và bảng đó ở lại: trong suốt, phủ lên tất cả, nhận hết cú chạm. Vì vậy thứ kế tiếp
// VI: chờ tới khi iOS báo thứ trước đã đi hẳn. Android mở mỗi thứ trong cửa sổ riêng nên không chờ gì.
// VI: `up` giữ các bảng đang có mặt hoặc đang rời đi; bảng nằm trong bảng khác (`Inside`) thì không chờ bảng chứa nó.
const ONE_AT_A_TIME = Platform.OS === 'ios';
// iOS says in a moment that a panel is there or gone. When it does not, nothing waits longer than this: a panel counts as gone, and one that
// could not come, since a screen of the system is over the app, tries again.
// VI: iOS báo gần như ngay khi một bảng đã hiện hoặc đã đi. Nếu không báo thì không gì phải chờ lâu hơn mức này: bảng được coi là đã đi, còn
// VI: bảng không hiện được, vì màn hình của hệ thống đang che app, thì thử lại.
const ANSWER_MS = 1000;
const up = new Set<object>();
const waiting = new Set<() => void>();
const Inside = createContext<object[]>([]);
function gone(panel: object) {
   if (up.delete(panel)) for (const look of [...waiting]) look();
}
// Before a screen of the system is opened from a panel that was just told to close. VI: Trước khi mở màn hình của hệ thống từ một bảng vừa được bảo đóng.
// On Android a panel is a window of its own: until the app's own window has the focus again, no keyboard comes for a box in it.
// VI: Trên Android mỗi bảng là một cửa sổ riêng: khi cửa sổ của app chưa có lại tiêu điểm thì bàn phím không hiện cho ô nhập trong đó.
let inFront = true;
if (!ONE_AT_A_TIME) {
   AppState.addEventListener('blur', () => void (inFront = false));
   AppState.addEventListener('focus', () => {
      inFront = true;
      for (const look of [...waiting]) look();
   });
}
export const panelsGone = () =>
   new Promise<void>((done) => {
      const finish = () => {
         waiting.delete(look);
         done();
      };
      const look = () => {
         if (!up.size && inFront) finish();
      };
      waiting.add(look);
      if (!ONE_AT_A_TIME) setTimeout(finish, ANSWER_MS);
      look();
   });

// A panel that is `long` fills TALL of the screen and opens lowered, with LOW of the screen in view; the finger, or `turn`,
// takes it from one stop to the other. Only its place moves, never its size, so it follows the finger smoothly; `hidden` is
// how much of it is under the screen's edge, which its list makes up for at the end. The keyboard needs all the room, so it
// raises the panel. `children` also gets the handlers of the part that is dragged. What was last shown stays while it leaves.
// VI: Bảng `long` cao bằng TALL của màn hình và mở ở nấc thấp, thấy được LOW của màn hình; ngón tay, hoặc `turn`, đưa nó từ nấc
// VI: này sang nấc kia. Chỉ vị trí thay đổi, kích thước thì không, nên bảng theo ngón tay mượt; `hidden` là phần nằm dưới mép
// VI: màn hình, được danh sách bù lại ở cuối. Bàn phím cần hết chỗ nên nâng bảng lên. `children` còn nhận handler của phần dùng
// VI: để kéo. Nội dung hiện gần nhất được giữ trong lúc bảng rời đi.
const TALL = 0.88;
const LOW = 0.55;
// A panel or a message on a tablet is no wider than this. VI: Bảng hay dòng thông báo trên máy tính bảng không rộng quá mức này.
const WIDEST = 640;
export type Stops = { grip: GestureResponderHandlers; hidden: number; turn?: () => void; tall: boolean };
export function Overlay({
   open,
   close,
   long,
   children,
}: {
   open: boolean;
   close: () => void;
   long: boolean;
   children: (stops: Stops) => ReactNode;
}) {
   const { height: size } = useWindowDimensions();
   // 0 is in place, 1 is off the screen. VI: 0 là đúng chỗ, 1 là ngoài màn hình.
   const [at] = useState(() => new Animated.Value(1));
   const inside = useContext(Inside);
   const [me] = useState(() => ({}));
   const [shown, setShown] = useState(open && !ONE_AT_A_TIME);
   if (open && !shown && !ONE_AT_A_TIME) setShown(true);
   useEffect(() => {
      if (!ONE_AT_A_TIME || !open || shown) return;
      const look = () => {
         if ([...up].some((one) => !inside.includes(one))) return;
         up.add(me);
         setShown(true);
      };
      waiting.add(look);
      look();
      return () => void waiting.delete(look);
   }, [open, shown]);
   const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
   useEffect(() => {
      if (!ONE_AT_A_TIME || !shown) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setShown(false), ANSWER_MS);
      return () => {
         clearTimeout(timer.current);
         timer.current = setTimeout(() => gone(me), ANSWER_MS);
      };
   }, [shown]);
   usePanel(shown);
   const kept = useRef(children);
   if (open) kept.current = children;
   const [tall, setTall] = useState(false);
   const still = useRef(false);
   const height = useRef(0);
   // Half of a phone on its side is too low for a list: there is one stop only. VI: Nửa màn của điện thoại nằm ngang quá thấp cho một danh sách: chỉ có một nấc.
   const side = useSide();
   const stops = long && !side;
   const rest = stops ? TALL - LOW : 0;
   const place = tall ? 0 : rest;
   const now = useRef({ close, size, open, tall, rest, place });
   now.current = { close, size, open, tall, rest, place };
   useEffect(() => {
      if (shown) glide(at, open ? place : 1, () => (open ? (still.current = true) : setShown(false)));
      else still.current = false;
   }, [open, shown, place]);
   // A panel that turns long while it is open, as when its file arrives, keeps its top edge where it was and goes on from there.
   // VI: Bảng trở nên dài lúc đang mở, như khi file vừa tải về, giữ mép trên ở đúng chỗ cũ rồi chuyển động tiếp từ đó.
   useLayoutEffect(() => {
      if (long && still.current) at.setValue(Math.max(0, TALL - height.current / size));
   }, [long]);
   useEffect(() => {
      if (!open) return;
      setTall(false);
      const typing = Keyboard.addListener('keyboardDidShow', () => setTall(true));
      return () => typing.remove();
   }, [open]);
   const [pan] = useState(() =>
      PanResponder.create({
         // Taken at the first touch: what nobody takes then, React Native's Modal does, and no move is asked about after that.
         // VI: Nhận ngay từ lần chạm đầu: chạm không ai nhận thì Modal của React Native nhận, và sau đó không động tác nào được hỏi nữa.
         onStartShouldSetPanResponder: () => true,
         // For a touch that began on a button. VI: Cho lần chạm bắt đầu trên một nút.
         onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dy) > Math.abs(dx) && (dy > 6 || (dy < -6 && now.current.place > 0)),
         onPanResponderMove: (_, { dy }) => at.setValue(Math.max(0, now.current.place + dy / now.current.size)),
         onPanResponderRelease: (_, { dy, vy }) => {
            const { place: from, size: whole, rest: low, tall: high, close: leave } = now.current;
            const to = settle(from + dy / whole, vy, low, high);
            if (to === 'closed') leave();
            else setTall(to === 'tall');
            // A panel that only stepped back stays, so it returns to its place. VI: Bảng chỉ lùi một bước thì ở lại, nên trở về đúng chỗ.
            requestAnimationFrame(() => now.current.open && glide(at, now.current.place));
         },
         onPanResponderTerminate: () => glide(at, now.current.place),
      })
   );
   // On iOS it stays to hear that it is gone. VI: Trên iOS nó ở lại để nghe báo là đã đi hẳn.
   if (!shown && !ONE_AT_A_TIME) return null;
   return (
      <Modal transparent visible={shown} onShow={() => clearTimeout(timer.current)} onDismiss={() => gone(me)} animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
         <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#0008', opacity: at.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Close')} onPress={close} style={{ flex: 1 }} />
         </Animated.View>
         <OverKeyboard pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end' }}>
            {/* A second tap while the panel leaves reaches nothing on it. VI: Chạm lần nữa khi bảng đang rời đi thì không trúng gì trên bảng. */}
            <Animated.View onStartShouldSetResponderCapture={() => !now.current.open} onLayout={({ nativeEvent }) => void (height.current = nativeEvent.layout.height)} style={{ alignSelf: 'center', width: '100%', maxWidth: WIDEST, [long ? 'height' : 'maxHeight']: `${TALL * 100}%`, transform: [{ translateY: at.interpolate({ inputRange: [0, 1], outputRange: [0, size] }) }] }}>
               <Inside.Provider value={[...inside, me]}>{kept.current({ grip: pan.panHandlers, hidden: Math.round(place * size), turn: stops ? () => setTall(!tall) : undefined, tall })}</Inside.Provider>
            </Animated.View>
         </OverKeyboard>
         <Toast />
         <Cover />
      </Modal>
   );
}

// The edges of the window for a panel opened from a tile, which is told of none, since a tile stands clear of them and a panel does not.
// VI: Lề của cửa sổ cho bảng mở từ một ô: ô được báo là không có lề, vì nó nằm cách mép, còn bảng thì không.
export const WindowInsets = createContext<EdgeInsets | undefined>(undefined);

// How much of the app's window the keyboard covers, from its bottom edge; Android only. React Native also tells where the keyboard begins, but on the
// screen: in the lower half of a split screen that is off by the whole upper half. Its `height` is of the window, without the system's bar.
// VI: Bàn phím che bao nhiêu cửa sổ của app, tính từ mép dưới; chỉ dùng cho Android. React Native cũng báo bàn phím bắt đầu từ đâu, nhưng tính theo màn
// VI: hình: ở nửa dưới của màn hình chia đôi, số đó lệch đi cả nửa trên. Còn `height` thì tính theo cửa sổ, chưa gồm thanh của hệ thống.
export function useCovered() {
   const own = useSafeAreaInsets();
   const { bottom } = useContext(WindowInsets) ?? own;
   const [height, setHeight] = useState<number>();
   useEffect(() => {
      const on = [Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) => setHeight(endCoordinates.height)), Keyboard.addListener('keyboardDidHide', () => setHeight(undefined))];
      return () => on.forEach((one) => one.remove());
   }, []);
   // No height: a real keyboard is attached, and nothing is covered (`useTyping` in ui.tsx). VI: Không có chiều cao: đang gắn bàn phím rời, không có gì bị che (`useTyping` trong ui.tsx).
   return height && height > 0 ? height + bottom : 0;
}
// A view down to the bottom edge of the window whose content stays above the keyboard. VI: View chạm mép dưới cửa sổ, có nội dung luôn nằm trên bàn phím.
export function OverKeyboard({ enabled = true, ...props }: ViewProps & { enabled?: boolean }) {
   const covered = useCovered();
   return Platform.OS === 'ios' ? <KeyboardAvoidingView {...props} enabled={enabled} behavior="padding" /> : <View {...props} style={[props.style, { paddingBottom: enabled ? covered : 0 }]} />;
}

// The short message `toast()` shows, over everything, also drawn in an open panel, which is a window above the app's; a tap or a
// few seconds end it.
// VI: Dòng ngắn do `toast()` hiện, nằm trên mọi thứ, và được vẽ cả trong bảng đang mở, vì bảng là một cửa sổ nằm trên cửa sổ của app;
// VI: chạm vào hoặc sau vài giây thì mất.
export function Toast() {
   const { colors } = useColors();
   const own = useSafeAreaInsets();
   const insets = useContext(WindowInsets) ?? own;
   const message = useStore((state) => state.toast);
   const side = Math.max(16, (useWindowDimensions().width - WIDEST) / 2);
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
            left: side,
            right: side,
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
            <Text style={{ color: colors.onPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500' }}>{last?.text}</Text>
         </Pressable>
      </Animated.View>
   );
}

// Whether anything may move, and a value that beats for as long as something is live. Nothing moves while the app is in the
// background or the system asks for less motion.
// VI: Có được phép chuyển động không, và một giá trị đập nhịp trong lúc có thứ đang chạy. Không gì chuyển động khi app ở nền hoặc hệ
// VI: thống yêu cầu giảm chuyển động.
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing } from 'react-native';

let front = AppState.currentState !== 'background';
// Still until the system has answered. VI: Đứng yên cho tới khi hệ thống trả lời.
let calm = true;
const told = new Set<() => void>();
const tell = () => told.forEach((one) => one());
AppState.addEventListener('change', (now) => {
   front = now === 'active';
   tell();
});
const setCalm = (now: boolean) => {
   calm = now;
   tell();
};
AccessibilityInfo.addEventListener('reduceMotionChanged', setCalm);
void AccessibilityInfo.isReduceMotionEnabled().then(setCalm, () => setCalm(false));
const subscribe = (one: () => void) => {
   told.add(one);
   return () => void told.delete(one);
};
export const mayMove = () => front && !calm;
export const useMayMove = () => useSyncExternalStore(subscribe, mayMove);
export const useFront = () => useSyncExternalStore(subscribe, () => front);

// True on a screen that lies under another: what beats there stops where it is, as nobody sees it.
// VI: Đúng với màn đang nằm dưới màn khác: thứ đang đập nhịp ở đó dừng tại chỗ, vì không ai thấy.
export const Covered = createContext(false);

// A value that runs 0 to 1 in `ms`, again and again while `on`; it rests at 1. It takes a new value 30 times a second, not on every frame of
// the screen: a frame with nothing new is not drawn, and a beat may go on for as long as an agent works.
// VI: Giá trị chạy từ 0 tới 1 trong `ms`, lặp mãi khi `on`; nghỉ ở 1. Mỗi giây nó đổi 30 lần chứ không theo từng khung hình của màn hình:
// VI: khung không có gì mới thì không phải vẽ, mà nhịp này có thể chạy suốt lúc agent làm việc.
const BEATS = 30;
export function useBeat(ms: number, on = true) {
   const [beat] = useState(() => new Animated.Value(1));
   const isCovered = useContext(Covered);
   const covered = useRef(isCovered);
   covered.current = isCovered;
   const may = useMayMove() && on && !isCovered;
   useEffect(() => {
      if (!may) return;
      beat.setValue(0);
      const steps = Math.ceil((ms / 1000) * BEATS);
      const going = Animated.loop(Animated.timing(beat, { toValue: 1, duration: ms, easing: (x) => Math.floor(x * steps) / steps, useNativeDriver: true, isInteraction: false }));
      going.start();
      return () => {
         going.stop();
         if (!covered.current) beat.setValue(1);
      };
   }, [beat, ms, may]);
   return beat;
}

// Desktop's spring (prototype of DTD-2150): there within the time given, a little past its place on the way. The out-easing is CSS's own.
// VI: Lò xo của Desktop (bản mẫu DTD-2150): tới nơi đúng trong thời gian đã cho, có vượt quá chỗ một chút. Kiểu rời đi là ease-in của CSS.
const DAMP = 0.8;
const PACE = 6.9 / DAMP;
const WAVE = PACE * Math.sqrt(1 - DAMP * DAMP);
export const SPRING = (x: number) => (x >= 1 ? 1 : 1 - Math.exp(-DAMP * PACE * x) * (Math.cos(WAVE * x) + ((DAMP * PACE) / WAVE) * Math.sin(WAVE * x)));
export const LEAVE = Easing.bezier(0.42, 0, 1, 1);
export const SETTLE = Easing.bezier(0, 0, 0.58, 1);

// How long a page takes to slide in. VI: Một trang trượt vào trong bao lâu.
export const OPEN_MS = 380;

// Takes a value somewhere, at once when nothing may move. `done` is told only when nothing stopped it on the way.
// VI: Đưa một giá trị tới đích, tới ngay khi không được chuyển động. `done` chỉ được gọi khi không gì chặn nó giữa đường.
export function run(value: Animated.Value, toValue: number, duration: number, easing: (x: number) => number, done?: () => void) {
   Animated.timing(value, { toValue, duration: mayMove() ? duration : 0, easing, useNativeDriver: true, isInteraction: false }).start(({ finished }) => finished && done?.());
}

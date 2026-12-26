// Whether anything may move, and a value that beats for as long as something is live. Nothing moves while the app is in the
// background or the system asks for less motion.
// VI: Có được phép chuyển động không, và một giá trị đập nhịp trong lúc có thứ đang chạy. Không gì chuyển động khi app ở nền hoặc hệ
// VI: thống yêu cầu giảm chuyển động.
import { useEffect, useState, useSyncExternalStore } from 'react';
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
const useMayMove = () => useSyncExternalStore(subscribe, mayMove);

// A value that runs 0 to 1 in `ms`, again and again while `on`; it rests at 1. VI: Giá trị chạy từ 0 tới 1 trong `ms`, lặp mãi khi `on`; nghỉ ở 1.
export function useBeat(ms: number, on = true) {
   const [beat] = useState(() => new Animated.Value(1));
   const may = useMayMove() && on;
   useEffect(() => {
      if (!may) return;
      beat.setValue(0);
      const going = Animated.loop(Animated.timing(beat, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true, isInteraction: false }));
      going.start();
      return () => {
         going.stop();
         beat.setValue(1);
      };
   }, [beat, ms, may]);
   return beat;
}

// The card a page grows out of, told right before the page is shown and taken once. VI: Thẻ mà một trang mở rộng ra từ đó, báo ngay trước khi trang hiện và chỉ lấy một lần.
export type Rect = { x: number; y: number; width: number; height: number };
let from: Rect | undefined;
export const growFrom = (card?: Rect) => void (from = card);
export function takeCard() {
   const card = from;
   from = undefined;
   return card;
}

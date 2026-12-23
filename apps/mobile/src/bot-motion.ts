// How a bot's picture moves: the keyframes of Desktop's styles.css (`bm-*`) with the same times, sizes and
// easing, as tables a native animation can follow. One linear run from 0 to 1 drives them, so a loop never
// goes back to JavaScript. Nothing moves while the app is in the background or the system asks for less motion.
// VI: Ảnh bot chuyển động ra sao: các keyframe trong styles.css của Desktop (`bm-*`) với cùng thời lượng, biên độ và
// VI: easing, ở dạng bảng để animation native chạy theo. Một lượt tuyến tính từ 0 tới 1 điều khiển chúng, nên vòng lặp
// VI: không quay về JavaScript. Không gì chuyển động khi app ở nền hoặc hệ thống yêu cầu giảm chuyển động.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing } from 'react-native';

type Stops = [at: number, value: number][];
type Track = { inputRange: number[]; outputRange: number[] };
const IN_OUT = Easing.bezier(0.42, 0, 0.58, 1);
const OUT = Easing.bezier(0, 0, 0.58, 1);
const STEPS = 100;

// CSS eases between each pair of keyframes, not over the whole run. `late` starts the loop later, as a delay.
// VI: CSS áp easing giữa từng cặp keyframe, không phải trên cả lượt. `late` cho vòng lặp bắt đầu muộn hơn, như delay.
function track(stops: Stops, ease: (x: number) => number, late = 0): Track {
   const inputRange = [
      ...new Set([...stops.map(([at]) => (at + late) % 1), ...Array.from({ length: STEPS + 1 }, (_, step) => step / STEPS)]),
   ].sort((a, b) => a - b);
   const outputRange = inputRange.map((now) => {
      const at = now === 1 && !late ? 1 : (now - late + 1) % 1;
      const next = Math.max(
         1,
         stops.findIndex(([stop]) => stop >= at)
      );
      const [[from, a], [to, b]] = [stops[next - 1], stops[next]];
      return a + (b - a) * ease((at - from) / (to - from));
   });
   return { inputRange, outputRange };
}

type Move = { ms: number; rotate?: Track; x?: Track; y?: Track; scaleX?: Track; scaleY?: Track };
const hop = {
   y: track(
      [
         [0, 0],
         [0.14, 0],
         [0.3, -4],
         [0.46, 0],
         [1, 0],
      ],
      OUT
   ),
   scaleX: track(
      [
         [0, 1],
         [0.14, 1.07],
         [0.3, 0.96],
         [0.46, 1.05],
         [0.6, 1],
         [1, 1],
      ],
      OUT
   ),
   scaleY: track(
      [
         [0, 1],
         [0.14, 0.92],
         [0.3, 1.05],
         [0.46, 0.94],
         [0.6, 1],
         [1, 1],
      ],
      OUT
   ),
};
// Lengths are in the mascot's own units, 64 to its side. VI: Độ dài tính theo đơn vị của mascot, mỗi cạnh 64.
export const MOVES: { [mood: string]: Move } = {
   thinking: {
      ms: 2600,
      rotate: track(
         [
            [0, -4],
            [0.5, 4],
            [1, -4],
         ],
         IN_OUT
      ),
   },
   working: {
      ms: 550,
      y: track(
         [
            [0, 0],
            [0.5, -1.6],
            [1, 0],
         ],
         IN_OUT
      ),
      scaleX: track(
         [
            [0, 1],
            [0.5, 1.025],
            [1, 1],
         ],
         IN_OUT
      ),
      scaleY: track(
         [
            [0, 1],
            [0.5, 0.975],
            [1, 1],
         ],
         IN_OUT
      ),
   },
   waiting: { ms: 1500, ...hop },
   done: { ms: 800, ...hop },
   failed: {
      ms: 500,
      x: track(
         [
            [0, 0],
            [0.2, -2],
            [0.4, 2],
            [0.6, -1.5],
            [0.8, 1],
            [1, 0],
         ],
         IN_OUT
      ),
   },
};
export const BLINKS = [0, 0.2, 0.4].map((delay) =>
   track(
      [
         [0, 0.3],
         [0.5, 1],
         [1, 0.3],
      ],
      IN_OUT,
      delay / 1.2
   )
);
export const BLINK_MS = 1200;
export const SPIN_MS = 900;
export const PULSE = track(
   [
      [0, 0],
      [0.5, 1],
      [1, 0],
   ],
   IN_OUT
);
export const PULSE_MS = 1400;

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

// A value that runs 0 to 1 in `ms`: again and again for 'live', a single time for 'once', even if the app
// was away meanwhile. At 1 a 'once' move is back at rest.
// VI: Giá trị chạy từ 0 tới 1 trong `ms`: lặp mãi với 'live', đúng một lần với 'once', kể cả khi app vừa ra nền rồi
// VI: quay lại. Ở 1, chuyển động 'once' đã về vị trí nghỉ.
export function useBeat(ms: number, motion?: 'live' | 'once') {
   const [beat] = useState(() => new Animated.Value(0));
   const played = useRef(0);
   const may = useMayMove();
   useEffect(() => {
      if (motion !== 'once') played.current = 0;
      if (!motion || !may || played.current === ms) return;
      if (motion === 'once') played.current = ms;
      beat.setValue(0);
      const run = Animated.timing(beat, {
         toValue: 1,
         duration: ms,
         easing: Easing.linear,
         useNativeDriver: true,
         isInteraction: false,
      });
      const going = motion === 'live' ? Animated.loop(run) : run;
      going.start();
      return () => {
         going.stop();
         beat.setValue(1);
      };
   }, [beat, ms, motion, may]);
   return beat;
}

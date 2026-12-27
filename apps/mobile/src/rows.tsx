// A list whose rows show what happened to it: one that comes slides in, one that goes slides away first, and the others then move to
// their new places. Lists may stand in one another: a row that goes in an inner one moves what is under it in the outer one too.
// Nothing here changes a size, so only transforms run, on the native side. Without motion the list just changes.
// VI: Danh sách cho thấy chuyện gì vừa xảy ra: dòng mới trượt vào, dòng bị bỏ trượt đi trước, rồi các dòng khác về chỗ mới. Danh sách
// VI: có thể lồng nhau: dòng rời danh sách trong thì những gì nằm dưới ở danh sách ngoài cũng dời theo. Không thứ gì đổi kích thước nên chỉ
// VI: có transform chạy, ở phía native. Khi không được chuyển động thì danh sách đổi ngay.
import { Children, createContext, isValidElement, useContext, useLayoutEffect, useMemo, useReducer, useRef, useState, type ComponentRef, type ReactElement, type ReactNode } from 'react';
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native';
import { LEAVE, mayMove, run, SPRING } from './motion';
import { merge } from './places';

const MOVE_MS = 420;
const COME_MS = 300;
const GO_MS = 150;

type Line = {
   box: { current: ComponentRef<typeof View> | null };
   // Where it is, 1 in place and 0 not there; and how far below its place it is drawn while it moves.
   // VI: Nó đang ở đâu, 1 là đúng chỗ và 0 là chưa có hoặc đã đi; và nó được vẽ thấp hơn chỗ của mình bao nhiêu trong lúc dời.
   here: Animated.Value;
   off: Animated.Value;
   top?: number;
   slide?: { from: number; at: number };
   until: number;
   timer?: ReturnType<typeof setTimeout>;
   going?: boolean;
   gone?: boolean;
};
type Shown = { key: string; line: Line; element: ReactElement; isLeaving: boolean };

// Tells the list around that something inside took another height. VI: Báo cho danh sách bên ngoài biết bên trong vừa đổi chiều cao.
const Around = createContext(() => {});
// Keeps the row it is called in for a while after it has left the list, to say how it ended: until that moment of performance.now().
// VI: Giữ lại dòng gọi hàm này thêm một lúc sau khi nó rời danh sách, để nói kết quả: tới thời điểm đó của performance.now().
const Hold = createContext<(until: number) => void>(() => {});
export const useHold = () => useContext(Hold);

// `up` lets a row leave upwards, as an answered card does, not to the left. `moved` is told whenever rows are about to close up.
// VI: `up` cho dòng rời đi lên trên, như thẻ đã trả lời, thay vì sang trái. `moved` được gọi mỗi khi các dòng sắp dồn lại.
export function Rows({ children, style, up, moved }: { children: ReactNode; style?: StyleProp<ViewStyle>; up?: boolean; moved?: () => void }) {
   const [, redraw] = useReducer((count: number) => count + 1, 0);
   const around = useContext(Around);
   const drawn = useRef<Shown[]>(undefined);
   const old = drawn.current ?? [];
   const lines = new Map(old.map((one) => [one.key, one.line]));
   const now = Children.toArray(children)
      .filter(isValidElement)
      .map((element): Shown => ({ key: element.key!, element, isLeaving: false, line: lines.get(element.key!) ?? { box: { current: null }, here: new Animated.Value(1), off: new Animated.Value(0), until: 0 } }));
   const shown = merge(old, now, (one) => (one.line.gone || (!mayMove() && !one.line.going && one.line.until <= performance.now()) ? undefined : { ...one, isLeaving: true }));

   const measure = useMemo(
      () => () => {
         const time = performance.now();
         for (const { line } of drawn.current ?? []) {
            const top = line.box.current?.offsetTop;
            if (top === undefined) continue;
            if (line.top !== undefined && Math.abs(top - line.top) > 1 && mayMove()) {
               // One still on its way goes on from where it is seen. VI: Dòng còn đang dời thì đi tiếp từ chỗ đang thấy.
               const rest = line.slide ? line.slide.from * (1 - SPRING(Math.min(1, (time - line.slide.at) / MOVE_MS))) : 0;
               const from = rest + line.top - top;
               line.slide = { from, at: time };
               line.off.setValue(from);
               run(line.off, 0, MOVE_MS, SPRING);
            }
            line.top = top;
         }
         around();
      },
      [around]
   );
   const go = (line: Line) => {
      line.going = true;
      run(line.here, 0, GO_MS, LEAVE, () => {
         line.gone = true;
         redraw();
      });
   };
   const part = (line: Line) => {
      clearTimeout(line.timer);
      if (line.going || line.until === Infinity) return;
      const wait = line.until - performance.now();
      if (wait > 0) line.timer = setTimeout(() => go(line), wait);
      else go(line);
   };
   useLayoutEffect(() => {
      const isFirst = !drawn.current;
      const closes = old.length > shown.length;
      drawn.current = shown;
      for (const { line, isLeaving } of shown) {
         if (isLeaving) part(line);
         else if (line.going) {
            // Back before it was gone. VI: Trở lại khi chưa kịp đi hẳn.
            line.going = line.gone = false;
            line.here.setValue(1);
         } else if (line.top === undefined && !isFirst && mayMove()) {
            line.here.setValue(0);
            run(line.here, 1, COME_MS, SPRING);
         }
      }
      measure();
      if (closes) moved?.();
   });
   useLayoutEffect(() => () => drawn.current?.forEach(({ line }) => clearTimeout(line.timer)), []);

   return (
      <Around.Provider value={measure}>
         <View style={style}>
            {shown.map(({ key, line, element, isLeaving }) => (
               <Slot key={key} line={line} isLeaving={isLeaving} up={up} part={part}>
                  {element}
               </Slot>
            ))}
         </View>
      </Around.Provider>
   );
}

function Slot({ line, isLeaving, up, part, children }: { line: Line; isLeaving: boolean; up?: boolean; part: (line: Line) => void; children: ReactNode }) {
   const left = useRef(isLeaving);
   left.current = isLeaving;
   const [hold] = useState(() => (until: number) => {
      line.until = until;
      if (left.current) part(line);
   });
   const { here, off } = line;
   const between = (from: number, to: number) => here.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
   return (
      <Animated.View
         ref={line.box}
         pointerEvents={isLeaving ? 'none' : 'auto'}
         // It fades as one picture, or what lies under its parts would show through. VI: Mờ đi như một hình liền, nếu không phần nằm dưới sẽ lộ ra.
         needsOffscreenAlphaCompositing
         // A change this list knows nothing of, such as longer words, just happens. VI: Thay đổi mà danh sách không biết tới, như chữ dài ra, thì cứ diễn ra.
         onLayout={({ nativeEvent }) => void (line.top = nativeEvent.layout.y)}
         style={{
            // A long request takes no more than its list may. VI: Yêu cầu dài không chiếm quá phần danh sách được phép.
            flexShrink: 1,
            opacity: isLeaving ? here : here.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1], extrapolate: 'clamp' }),
            transform: isLeaving
               ? [{ translateY: off }, ...(up ? [{ translateY: between(-10, 0) }, { scale: between(0.98, 1) }] : [{ translateX: between(-46, 0) }])]
               : [{ translateY: off }, { translateY: between(-18, 0) }, { scale: between(0.97, 1) }],
         }}
      >
         <Hold.Provider value={hold}>{children}</Hold.Provider>
      </Animated.View>
   );
}

// One thing that comes into view by itself, such as a new message: from 10 dp below. VI: Một thứ tự hiện ra, như tin nhắn mới: từ thấp hơn 10 dp.
export function Arrive({ on = true, children }: { on?: boolean; children: ReactNode }) {
   const [here] = useState(() => new Animated.Value(on && mayMove() ? 0 : 1));
   useLayoutEffect(() => run(here, 1, COME_MS, SPRING), [here]);
   const between = (from: number, extrapolate?: 'clamp') => here.interpolate({ inputRange: [0, 1], outputRange: [from, from > 1 ? 0 : 1], extrapolate });
   return <Animated.View needsOffscreenAlphaCompositing style={{ opacity: between(0.55, 'clamp'), transform: [{ translateY: between(10) }, { scale: between(0.97) }] }}>{children}</Animated.View>;
}

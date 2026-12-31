// The desk of a tablet (DTD-2144): the bar over the tiles, the tiles with the bars between them, and what is carried over them. The views of
// the tiles never change their order or their parent, whatever happens to the tiles: Android would take a terminal's webview down and make it anew.
// VI: Bàn làm việc trên máy tính bảng (DTD-2144): thanh phía trên, các ô cùng vạch chia giữa chúng, và thứ đang được mang qua. View của các ô không
// VI: bao giờ đổi thứ tự hay đổi cha, dù các ô ra sao: nếu không Android sẽ gỡ webview của terminal rồi dựng lại.
import { memo, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Keyboard, PanResponder, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame } from 'react-native-safe-area-context';
import { barsOf, boxesOf, EVEN, fills, MOST_TILES, overKeyboard, PAD, sized, splitBy, type Box, type Pane } from './board';
import { carried, ground } from './carry';
import { useDesks } from './desks';
import { moveCaret, wasGiven } from './keyboard';
import { useCovered } from './overlay';
import { groupOf, rowsOf, spotOf, type Desk } from './places';
import { Pressable } from './press';
import { chooseTile, getState, openDesk, openProject, setSplit, setTiles, show, toggleList, useStore, useTablet } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { Dot, IconButton, InTile, KindIcon, NeedsButton, stateColor } from './ui';
import { t } from './words';

const STEP = 0.1;
// A tile less wide than SNUG does not say that a terminal runs; below NARROW it shows only its name and buttons (ui.tsx).
// VI: Ô hẹp hơn SNUG thì không ghi terminal đang chạy; dưới NARROW thì chỉ còn tên và các nút (ui.tsx).
const SNUG = 440;
const NARROW = 300;
const room = { width: 0, height: 0 };
// Larger or smaller without dragging a bar. VI: To hơn hoặc nhỏ hơn mà không cần kéo vạch chia.
export const sizeTile = (at: number, larger: boolean) => {
   const { panes, split } = getState().board;
   setSplit(sized(panes.length, at, room, split, larger ? STEP : -STEP));
};

// Where in the window the keyboard begins, or nothing while there is none. VI: Bàn phím bắt đầu từ đâu trong cửa sổ, hoặc không có gì khi không có bàn phím.
function useKeyboardTop() {
   const [top, setTop] = useState<number>();
   const covered = useCovered();
   const { height } = useSafeAreaFrame();
   useEffect(() => {
      const on = [Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) => setTop(endCoordinates.screenY)), Keyboard.addListener('keyboardDidHide', () => setTop(undefined))];
      return () => on.forEach((one) => one.remove());
   }, []);
   return Platform.OS === 'ios' ? top : covered ? height - covered : undefined;
}

// `page` draws the pages of one tile; a phone shows the chosen one only, over all the room.
// VI: `page` vẽ các trang của một ô; điện thoại chỉ hiện ô đang chọn, trên toàn bộ chỗ.
export function Tiles({ page }: { page: (pane: Pane, at: { left: number; width: number; shown: boolean; active: boolean }) => ReactNode }) {
   const { colors } = useColors();
   const board = useStore((state) => state.board);
   const over = useStore((state) => state.drag?.over);
   const tablet = useTablet();
   const [size, setSize] = useState({ width: 0, height: 0 });
   const [corner, setCorner] = useState({ left: 0, top: 0 });
   const [typing, setTyping] = useState<number>();
   const keyboard = useKeyboardTop();
   const ref = useRef<ComponentRef<typeof View>>(null);
   const { panes, at, split, zoom } = board;
   const inner = tablet ? { width: size.width - 2 * PAD, height: size.height - PAD } : size;
   const known = inner.width > 0 && inner.height > 0;
   const boxes = useMemo(() => boxesOf(panes.length, inner, split), [panes.length, inner.width, inner.height, split]);
   const isPage = fills(panes[at].stack);
   const alone = !tablet || zoom || isPage || panes.length === 1;
   const whole: Box = { left: 0, top: 0, ...inner };
   Object.assign(room, inner);
   Object.assign(ground, { boxes: alone ? [whole] : boxes, left: corner.left + (tablet ? PAD : 0), top: corner.top });
   const covered = tablet && keyboard !== undefined && typing === panes[at].id ? Math.max(0, corner.top + inner.height - keyboard) : 0;
   const typed = covered ? overKeyboard(alone ? [whole] : boxes, alone ? 0 : at, inner, covered) : undefined;
   return (
      <View
         ref={ref}
         style={{ flex: 1, backgroundColor: tablet ? colors.bg : undefined }}
         onLayout={({ nativeEvent: { layout } }) => {
            setSize({ width: layout.width, height: layout.height });
            ref.current?.measureInWindow((left, top) => setCorner((now) => (now.left === left && now.top === top ? now : { left, top })));
         }}
      >
         {[...panes]
            .sort((one, other) => one.id - other.id)
            .map((pane) => {
               const index = panes.indexOf(pane);
               const active = index === at;
               const shown = !alone || active;
               const box = (active && typed?.box) || (alone && active ? whole : boxes[index]);
               const seen = shown && !(typed && !alone && typed.hidden.includes(index));
               return (
                  <View
                     key={pane.id}
                     pointerEvents={seen ? 'auto' : 'none'}
                     importantForAccessibility={seen ? 'auto' : 'no-hide-descendants'}
                     // Whatever is touched or typed in is the chosen tile, before the touch does anything. VI: Chạm hay gõ vào đâu thì đó là ô được chọn, trước khi cú chạm làm gì.
                     // `active` is of the last drawing, and two quick touches come before the next one. VI: `active` là của lần vẽ trước, mà hai cú chạm nhanh tới trước lần vẽ kế tiếp.
                     onStartShouldSetResponderCapture={() => {
                        if (index !== getState().board.at) {
                           moveCaret('left');
                           Keyboard.dismiss();
                           chooseTile(index);
                        }
                        return false;
                     }}
                     onFocus={({ nativeEvent }) => {
                        setTyping(pane.id);
                        if (!wasGiven(nativeEvent.target)) chooseTile(index);
                     }}
                     onBlur={() => setTyping((now) => (now === pane.id ? undefined : now))}
                     style={[
                        known ? { position: 'absolute', left: box.left + (tablet ? PAD : 0), top: box.top, width: box.width, height: box.height } : StyleSheet.absoluteFill,
                        { opacity: seen ? 1 : 0, overflow: 'hidden' },
                        tablet && { borderRadius: 12, borderWidth: 1, borderColor: active && !alone ? colors.text : colors.border },
                     ]}
                  >
                     <Told index={index} count={panes.length} zoomed={zoom} page={isPage && active} active={active} tight={box.width < NARROW ? 2 : box.width < SNUG ? 1 : 0} on={tablet}>
                        {page(pane, { left: corner.left + (tablet ? PAD : 0) + box.left, width: box.width - (tablet ? 2 : 0), shown, active })}
                     </Told>
                  </View>
               );
            })}
         {!alone && over !== undefined && boxes[over] && (
            <View pointerEvents="none" style={{ position: 'absolute', ...boxes[over], left: boxes[over].left + PAD, borderRadius: 12, borderWidth: 2, borderColor: colors.link, backgroundColor: colors.link + '22' }} />
         )}
         {!alone && !typed && known && barsOf(panes.length, inner, split).map(({ way, box }) => <Bar key={way} way={way} box={{ ...box, left: box.left + PAD }} />)}
      </View>
   );
}
const Told = memo(function Told({ on, children, index, count, zoomed, page, active, tight }: { on: boolean; children: ReactNode; index: number; count: number; zoomed: boolean; page: boolean; active: boolean; tight: 0 | 1 | 2 }) {
   const told = useMemo(() => (on ? { index, count, zoomed, page, active, tight } : undefined), [on, index, count, zoomed, page, active, tight]);
   return <InTile.Provider value={told}>{children}</InTile.Provider>;
});

// Only the bar follows the finger: the tiles take their new sizes once it is let go, or every terminal would be laid out anew on each frame.
// VI: Chỉ vạch chia đi theo ngón tay: các ô nhận cỡ mới khi thả tay, nếu không mọi terminal phải dàn lại ở từng khung hình.
function Bar({ way, box }: { way: 'x' | 'y'; box: Box }) {
   const { colors } = useColors();
   const [off] = useState(() => new Animated.Value(0));
   const [held, setHeld] = useState(false);
   const [pan] = useState(() => {
      const by = ({ dx, dy }: { dx: number; dy: number }) => (way === 'x' ? dx : dy);
      const end = () => {
         setHeld(false);
         off.setValue(0);
      };
      return PanResponder.create({
         onStartShouldSetPanResponder: () => true,
         onPanResponderTerminationRequest: () => false,
         onPanResponderGrant: () => setHeld(true),
         onPanResponderMove: (_, moved) => off.setValue(by(moved)),
         onPanResponderRelease: (_, moved) => {
            end();
            setSplit(splitBy(getState().board.split, way, by(moved), room));
         },
         onPanResponderTerminate: end,
      });
   });
   const step = (more: boolean) => setSplit(splitBy(getState().board.split, way, (more ? STEP : -STEP) * (way === 'x' ? room.width : room.height), room));
   return (
      <Animated.View
         {...pan.panHandlers}
         accessible
         accessibilityRole="adjustable"
         accessibilityLabel={way === 'x' ? t('Width of the tiles') : t('Height of the tiles')}
         accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
         onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName === 'increment')}
         hitSlop={way === 'x' ? { left: 12, right: 12 } : { top: 12, bottom: 12 }}
         style={{ position: 'absolute', ...box, alignItems: 'center', justifyContent: 'center', transform: way === 'x' ? [{ translateX: off }] : [{ translateY: off }] }}
      >
         <View style={{ width: way === 'x' ? (held ? 4 : 3) : 44, height: way === 'x' ? 44 : held ? 4 : 3, borderRadius: 999, backgroundColor: held ? colors.link : colors.muted }} />
         {held && <View style={[{ position: 'absolute', backgroundColor: colors.link }, way === 'x' ? { top: 0, bottom: 0, width: 1 } : { left: 0, right: 0, height: 1 }]} />}
      </Animated.View>
   );
}

// What is carried, a little over the finger. VI: Thứ đang được mang, nằm hơi cao hơn ngón tay.
export function Carried() {
   const { colors } = useColors();
   const title = useStore((state) => state.drag?.title);
   if (title === undefined) return null;
   return (
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, maxWidth: 260, marginLeft: -40, marginTop: -58, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: colors.primary, elevation: 8, transform: carried.getTranslateTransform() }}>
         <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.onPrimary }}>{title}</Text>
      </Animated.View>
   );
}

// How many tiles, as a small drawing of them. VI: Số ô, vẽ thành hình nhỏ của chúng.
function Count({ count }: { count: number }) {
   const { colors } = useColors();
   const now = useStore((state) => state.board.panes.length);
   const here = now === count;
   const drawn = boxesOf(count, { width: 28, height: 22 }, EVEN);
   return (
      <Pressable
         accessibilityRole="radio"
         accessibilityState={{ checked: here }}
         accessibilityLabel={count === 1 ? t('1 tile') : t('{0} tiles', count)}
         onPress={() => setTiles(count)}
         hitSlop={{ top: 6, bottom: 6 }}
         style={{ width: 40, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: here ? colors.card : undefined }}
      >
         <View style={{ width: 18, height: 14 }}>
            {drawn.map((box, index) => (
               <View key={index} style={{ position: 'absolute', left: box.left && 10, top: box.top && 8, width: box.width === 28 ? 18 : 8, height: box.height === 22 ? 14 : 6, borderRadius: 2 /* off the scale: a drawing */, borderWidth: 1.5, borderColor: here ? colors.text : colors.muted }} />
            ))}
         </View>
      </Pressable>
   );
}

// The state a desk is in, by the one of its tabs that matters most. VI: Trạng thái của một bàn, theo tab đáng chú ý nhất của nó.
const worst = (desk: Desk) => {
   const rows = rowsOf([desk]);
   return ['waiting', 'failed', 'working', 'done'].map((group) => rows.find(({ state }) => groupOf(state) === group)).find(Boolean)?.state;
};
function Bit({ name, icon, selected, state, onPress }: { name: string; icon?: ReactNode; selected: boolean; state?: string; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         accessibilityRole="tab"
         accessibilityState={{ selected }}
         onPress={onPress}
         hitSlop={{ top: 5, bottom: 5 }}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 36, maxWidth: 220, paddingHorizontal: 12, borderRadius: 12, backgroundColor: selected ? colors.subtle : undefined }}
      >
         {icon}
         <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: selected ? '600' : '400', color: selected ? colors.text : colors.muted }}>{name}</Text>
         {!!state && <Dot color={stateColor(state)} size={7} live={groupOf(state) === 'working'} />}
      </Pressable>
   );
}

// The desks, how many tiles, and what the list says when it is not beside: its button, what needs you, and the tabs of this desk.
// VI: Các bàn, số ô, và những gì danh sách cho biết khi nó không nằm bên cạnh: nút mở nó, việc cần bạn, và các tab của bàn này.
export function DeskBar({ hostId, listed }: { hostId: string; listed: boolean }) {
   const board = useStore((state) => state.board);
   const desks = useDesks(hostId);
   const view = useStore((state) => state.homes[hostId]);
   const desk = desks.find(({ id }) => id === board.desk);
   const open = board.panes.map(({ stack }) => spotOf(desks, stack[stack.length - 1], view)?.row.key);
   const { colors } = useColors();
   return (
      <View>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 52, paddingHorizontal: PAD }}>
            <IconButton name="PanelLeft" size={20} label={listed ? t('Hide the list') : t('Show the list')} onPress={toggleList} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ alignItems: 'center', gap: 4 }}>
               {desks.map((one) => (
                  <Bit key={one.id} name={desks.some((other) => other !== one && other.name === one.name) && one.note ? one.note : one.name} selected={one.id === board.desk} state={worst(one)} onPress={() => (view?.projects && one.repos ? openProject(hostId, one.id) : one.id !== board.desk && openDesk(hostId, one.id))} />
               ))}
            </ScrollView>
            {!listed && <NeedsButton />}
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', padding: 2, borderRadius: 12, backgroundColor: colors.subtle }}>
               {Array.from({ length: MOST_TILES }, (_, index) => (
                  <Count key={index} count={index + 1} />
               ))}
            </View>
         </View>
         {!listed && !!desk && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 4, paddingHorizontal: PAD, paddingBottom: 6 }}>
               {rowsOf([desk]).map((row) => (
                  <Bit key={row.key} name={row.title} icon={<KindIcon row={row} size={16} />} selected={open.includes(row.key)} state={groupOf(row.state) === 'idle' ? undefined : row.state} onPress={() => show(row.route)} />
               ))}
            </ScrollView>
         )}
      </View>
   );
}

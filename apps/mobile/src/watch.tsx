// The card in the corner: how the tab the person pinned is doing, while something else is on screen. It says what the drawer's
// line of that tab says, so nothing more is asked of the computer than its home. A tap opens the tab, a drag takes the card to
// another corner. It goes away with its tab.
// VI: Thẻ ở góc: tab đã ghim đang ra sao trong lúc xem thứ khác. Thẻ nói đúng những gì dòng của tab đó trong ngăn kéo nói, nên
// VI: không cần hỏi máy tính gì hơn trang chính của nó. Chạm thì mở tab, kéo thì đưa thẻ sang góc khác. Tab mất thì thẻ cũng mất.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSteps } from './drawer';
import { glide } from './overlay';
import { drawerSections, groupOf, isRowOf, lastWords } from './places';
import { pin, show, takeEnd, useStore } from './store';
import { TabLine } from './tab-line';
import { useColors } from './theme';
import { IconButton, useTyping } from './ui';
import { t } from './words';

const WIDTH = 264;
const GAP = 8;
// What stays free: above, the bar and the row under it (a page's switch, its search or the offline line); below, the message box,
// also when a draft makes it taller.
// VI: Phần được chừa: ở trên là thanh trên và dòng ngay dưới nó (nút chuyển của trang, ô tìm hoặc dòng báo mất kết nối); ở dưới là ô nhập,
// VI: kể cả khi bản nháp làm nó cao hơn.
const BAR = 120;
const BOX = 124;
// A message box with nothing in it. VI: Ô nhập khi chưa có gì.
const EMPTY_BOX = 76;

export function WatchCard({ left, hidden }: { left: number; hidden: boolean }) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const pinned = useStore((state) => state.pinned);
   const hostId = pinned?.hostId ?? '';
   const view = useStore((state) => state.homes[hostId]);
   const earlier = useStore((state) => state.activity[hostId]?.earlier);
   const root = useStore((state) => state.stack[0]);
   const over = useStore((state) => state.stack.length > 1);
   const typing = useTyping();
   const row = useMemo(
      () => (pinned && view ? drawerSections(hostId, view, lastWords(earlier)).flatMap(({ rows }) => rows).find((one) => isRowOf(one, pinned, view)) : undefined),
      [pinned, view, earlier]
   );
   const seen = !!row && !hidden && (over || !('hostId' in root) || root.hostId !== hostId || !isRowOf(row, root, view));
   useSteps(hostId, seen && groupOf(row.state) === 'working');

   const [area, setArea] = useState({ width: 0, height: 0 });
   const [tall, setTall] = useState(0);
   const [corner, setCorner] = useState({ right: true, bottom: false });
   const spot = {
      x: corner.right ? area.width - WIDTH - GAP - insets.right : GAP + (left ? 0 : insets.left),
      y: corner.bottom && !typing ? area.height - tall - BOX - insets.bottom : insets.top + BAR,
   };
   const [x] = useState(() => new Animated.Value(0));
   const [y] = useState(() => new Animated.Value(0));
   const now = useRef({ area, tall, spot });
   now.current = { area, tall, spot };
   const rest = () => {
      glide(x, now.current.spot.x);
      glide(y, now.current.spot.y);
   };
   // Where it is first drawn, and after the screen was turned, it is there at once. VI: Lần vẽ đầu và sau khi xoay màn hình thì thẻ ở ngay đúng chỗ.
   useEffect(() => {
      x.setValue(spot.x);
      y.setValue(spot.y);
   }, [area, tall]);
   useEffect(rest, [corner, typing]);
   // At the bottom it covers the end of a chat, which gets that much more room to scroll. VI: Ở phía dưới nó che cuối chat, nên chat được thêm chừng đó chỗ để cuộn.
   const taken = seen && corner.bottom && !typing ? BOX - EMPTY_BOX + tall : 0;
   useEffect(() => takeEnd(taken), [taken]);
   const [pan] = useState(() =>
      PanResponder.create({
         onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => Math.abs(dx) > 8 || Math.abs(dy) > 8,
         onPanResponderTerminationRequest: () => false,
         onPanResponderMove: (_, { dx, dy }) => {
            x.setValue(now.current.spot.x + dx);
            y.setValue(now.current.spot.y + dy);
         },
         onPanResponderRelease: (_, { dx, dy }) => {
            const { area: whole, tall: high, spot: from } = now.current;
            setCorner({ right: from.x + dx + WIDTH / 2 > whole.width / 2, bottom: from.y + dy + high / 2 > whole.height / 2 });
         },
         onPanResponderTerminate: rest,
      })
   );
   if (!pinned || !row || !seen) return null;
   // Above the window's own elevation: Android gives a touch to the highest view first, and the list under the card would scroll instead.
   // VI: Cao hơn elevation của cửa sổ: Android đưa cú chạm cho view cao nhất trước, nếu không danh sách dưới thẻ sẽ cuộn thay cho thẻ.
   return (
      <View pointerEvents="box-none" onLayout={({ nativeEvent: { layout } }) => setArea({ width: layout.width, height: layout.height })} style={{ position: 'absolute', top: 0, bottom: 0, right: 0, left, elevation: 17 }}>
         <Animated.View
            {...pan.panHandlers}
            onLayout={({ nativeEvent }) => setTall(nativeEvent.layout.height)}
            style={{
               position: 'absolute',
               width: WIDTH,
               flexDirection: 'row',
               alignItems: 'center',
               borderRadius: 14,
               borderWidth: 1,
               borderColor: groupOf(row.state) === 'waiting' ? colors.attention : colors.border,
               backgroundColor: colors.bg,
               elevation: 6,
               opacity: area.width && tall ? 1 : 0,
               transform: [{ translateX: x }, { translateY: y }],
            }}
         >
            <View style={{ flex: 1 }}>
               <TabLine hostId={hostId} row={{ ...row, under: false }} live onPress={() => show(pinned)} />
            </View>
            <IconButton name="X" size={18} quiet label={t('Remove from the corner')} onPress={() => pin()} />
         </Animated.View>
      </View>
   );
}

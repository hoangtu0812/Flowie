// Flowie AI on the phone: the first screen of one of the paired computers, and what is opened from it over it. A page grows out of the
// card it was opened from or slides in, a swipe goes to the tile beside, and Android's Back, a drag from the left edge or two fingers
// drawn together go back. Around them the status bar following the theme, notifications, and a look for a newer version.
// VI: Flowie AI trên điện thoại: màn đầu tiên của một trong các máy đã ghép, và những gì được mở từ đó nằm lên trên. Trang mở rộng ra từ
// VI: thẻ của nó hoặc trượt vào, vuốt ngang để sang ô bên cạnh, còn nút Back của Android, kéo từ mép trái hoặc chụm hai ngón tay để quay
// VI: về. Quanh đó là thanh trạng thái theo theme, thông báo, và việc tìm phiên bản mới hơn.
import { StatusBar } from 'expo-status-bar';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, AppState, BackHandler, Keyboard, Linking, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BESIDE_FROM, fills, listIn, listWidth } from './board';
import { Commit, Diff, Git } from './changes';
import { useDesks, useSpot } from './desks';
import { FilesScreen } from './files';
import { Home } from './home';
import { startLive } from './live-watch';
import { KeysView, settled, touched, useShortcuts } from './keyboard';
import { drawnAnew, LockScreen, LockWatch } from './lock';
import { NeedSheet } from './needs';
import { nameActions, startNotifications } from './notify';
import { OpenSheet } from './open';
import { NewChat } from './new-chat';
import { listenToPeople, usePeople } from './people.generated';
import './people-kept';
import { signedIn } from './people-server';
import { PickPage, TalkFindPage, TalkInfoPage } from './people-group';
import { PeoplePage } from './people-list';
import { TaskFromPage } from './people-task';
import { TalkPage } from './people-thread';
import { Pressable } from './press';
import { ProjectPage } from './project';
import { Covered, LEAVE, OPEN_MS, run, SETTLE, SPRING } from './motion';
import { choosesWords, glide, panelOpen, Toast, uncovered, WindowInsets } from './overlay';
import { Pair, Session, Settings, TerminalScreen } from './screens';
import { Read, Sessions } from './sessions';
import { pairingFrom } from './link';
import { ShareSheet } from './share';
import { askAll, back, checkUpdate, closeDrawer, closeProject, load, navigate, pairWith, share, startDesk, toggleList, touch, turnTo, useListed, useSide, useStore, useTablet, type Route } from './store';
import { KeysSheet, shortcut } from './shortcuts';
import { CloseSheet, TabSheet } from './tab-row';
import { LookScreen } from './look';
import { Notices } from './notices';
import { Tasks, TaskPage } from './tasks';
import { useColors } from './theme';
import { FilePage, TilePage } from './tiles';
import { LogPage, RunPage } from './checks';
import { Carried, DeskBar, Tiles } from './tiles-view';
import { Button, Empty, Here, Screen, TooOld, useTyping } from './ui';
import { Usage } from './usage';
import { Automations } from './automations';
import { FlowPage } from './flow';
import { RoomPage } from './room-page';
import { t } from './words';

function pageOf(route: Route) {
   switch (route.name) {
      case 'pair':
         return <Pair code={route.code} />;
      case 'home':
         return <FirstScreen hostId={route.hostId} />;
      case 'project':
         return <ProjectPage key={route.desk} hostId={route.hostId} desk={route.desk} />;
      case 'new':
         return <NewChat hostId={route.hostId} desk={route.desk} tree={route.tree} />;
      case 'sessions':
         return <Sessions hostId={route.hostId} />;
      case 'read':
         return <Read hostId={route.hostId} session={route.session} />;
      case 'usage':
         return <Usage hostId={route.hostId} />;
      case 'automations':
         return <Automations hostId={route.hostId} />;
      case 'tasks':
         return <Tasks hostId={route.hostId} worktreeId={route.worktreeId} />;
      case 'task':
         return <TaskPage {...route} />;
      case 'flow':
         return <FlowPage hostId={route.hostId} worktreeId={route.worktreeId} runId={route.runId} />;
      case 'room':
         return <RoomPage {...route} />;
      case 'people':
         return <PeoplePage />;
      case 'talk':
         return <TalkPage />;
      case 'people-info':
         return <TalkInfoPage />;
      case 'people-find':
         return <TalkFindPage />;
      case 'people-task':
         return <TaskFromPage messageId={route.messageId} />;
      case 'people-new':
         return <PickPage to={route.to} />;
      case 'files':
         return <FilesScreen hostId={route.hostId} worktreeId={route.worktreeId} />;
      case 'session':
         return <Session hostId={route.hostId} worktreeId={route.worktreeId} tabId={route.tabId} />;
      case 'terminal':
         return <TerminalScreen hostId={route.hostId} ptyId={route.ptyId} />;
      case 'file':
         return <FilePage hostId={route.hostId} worktreeId={route.worktreeId} path={route.path} line={route.line} />;
      case 'tile':
         return <TilePage hostId={route.hostId} worktreeId={route.worktreeId} tabId={route.tabId} />;
      case 'changes':
         return <Git hostId={route.hostId} worktreeId={route.worktreeId} chatId={route.chatId} first={route.tab} />;
      case 'run':
         return <RunPage {...route} />;
      case 'log':
         return <LogPage {...route} />;
      case 'commit':
         return <Commit hostId={route.hostId} worktreeId={route.worktreeId} hash={route.hash} />;
      case 'diff':
         return <Diff {...route} />;
      case 'settings':
         return <Settings />;
      case 'look':
         return <LookScreen />;
      case 'notices':
         return <Notices at={route.at} />;
   }
}
// On a tablet the first screen stands beside the tiles, and a tile with nothing in it has a word on what to do.
// VI: Trên máy tính bảng, màn đầu tiên đứng cạnh các ô, và ô chưa có gì chỉ có một lời gợi ý.
function FirstScreen({ hostId }: { hostId: string }) {
   const live = useStore((state) => state.stack.length === 1);
   const listed = useListed();
   if (!useTablet()) return <Home hostId={hostId} live={live} />;
   return (
      <View style={{ flex: 1, justifyContent: 'center' }}>
         <Empty title={listed ? t('Choose something on the left') : t('Choose something from the list')}>{!listed && <Button label={t('Show the list')} onPress={toggleList} />}</Empty>
      </View>
   );
}
// Drawn again only for another route: the pages over it change nothing in it.
// VI: Chỉ vẽ lại khi là route khác: các trang nằm trên không làm nó thay đổi gì.
const Shown = memo(function Shown({ route, below, beside }: { route: Route; below?: Route; beside: boolean }) {
   const here = useMemo(() => ({ route, below, beside }), [route, below, beside]);
   // The first screen says it by itself, beside the way to the other computers. VI: Màn đầu tiên tự báo, cạnh lối sang các máy khác.
   const tooOld = useStore((state) => route.name !== 'home' && 'hostId' in route && !!state.tooOld[route.hostId]);
   return <Here.Provider value={here}>{tooOld ? <Screen><TooOld /></Screen> : pageOf(route)}</Here.Provider>;
});

// Each route is a screen of its own, so nothing of the one before it (its place in the list, its terminal) stays when another
// tab of the same kind takes its place. VI: Mỗi route là một màn riêng, để không còn gì của màn trước (vị trí trong danh sách,
// VI: terminal) sót lại khi một tab cùng loại thay chỗ nó.
const keys = new WeakMap<Route, string>();
let made = 0;
function keyOf(route: Route) {
   if (!keys.has(route)) keys.set(route, `${route.name}-${++made}`);
   return keys.get(route)!;
}

// Screens below the top stay as they are, so going back finds the list where it was; a screen that is left stays until it is out of sight.
// `at` is how far each screen is from its place, 0 there and 1 gone: over the right edge. `under` is how far it is
// pushed back and dimmed by the page over it. `side` is how far a
// tile is moved sideways, in widths of the screen: a swipe moves it under the finger and the tile beside follows.
// The finger's start is read from where it is now, as React Native gives it only to a gesture already taken. The first 30 dp or so from the
// edge are Android's own when it goes back by a swipe, so the edge reaches past them.
// VI: Các màn bên dưới giữ nguyên, để khi quay lại danh sách vẫn ở chỗ cũ; màn vừa rời đi còn lại tới khi khuất hẳn. `at` là khoảng cách của mỗi
// VI: màn tới chỗ của nó, 0 là đúng chỗ và 1 là đã đi: qua mép phải. `under` là mức nó bị trang bên trên
// VI: đẩy lùi và làm mờ. `side` là độ lệch ngang của một ô, tính theo bề
// VI: rộng màn hình: vuốt thì ô đi theo ngón tay và ô bên cạnh nối theo.
// VI: Điểm đặt ngón tay được tính từ vị trí hiện tại, vì React Native chỉ cho biết nó khi cử chỉ đã được nhận. Khoảng 30 dp đầu từ mép là của
// VI: Android khi nó quay lại bằng cách vuốt, nên vùng mép phải rộng hơn thế.
const EDGE = 72;
const PINCH = 0.75;
type Moves = { at: Animated.Value; under: Animated.Value; side: Animated.Value };
const BACK_MS = 220;
const REVEAL_MS = 260;
// On a tablet these are the pages of one tile: `left` and `width` are its place in the window, `shown` whether it is seen, and `active`
// whether it is the chosen one. With room enough, a list keeps the first part of it and what is opened from it slides in over the rest.
// VI: Trên máy tính bảng, đây là các trang của một ô: `left` và `width` là chỗ của nó trong cửa sổ, `shown` là có đang thấy không, và `active` là có
// VI: đang được chọn không. Khi đủ chỗ, danh sách giữ phần đầu của ô còn thứ được mở từ nó trượt vào trên phần còn lại.
const LIST = 340;
function Screens({ stack, left, width, shown, active }: { stack: Route[]; left: number; width: number; shown: boolean; active: boolean }) {
   const { colors } = useColors();
   const turn = useStore((state) => (active ? state.turn : undefined));
   const tablet = useTablet();
   const top = stack[stack.length - 1];
   // The way into Chat takes all the room: there is nothing to choose beside it, and the list and the talk would each show it. VI: Lối vào Chat dùng hết chỗ: bên cạnh nó không có gì để chọn, và danh sách với khung chat sẽ cùng hiện nó.
   const shut = usePeople(({ state }) => state.stage !== 'open') && (top.name === 'people' || top.name === 'talk');
   const list = tablet && width >= BESIDE_FROM && !shut ? listIn(stack) : -1;
   const spot = useSpot(top);
   const [before, setBefore] = useState(stack);
   const [leaving, setLeaving] = useState<{ route: Route; turn?: 1 | -1 }>();
   const [swiping, setSwiping] = useState(false);
   const [moves] = useState(() => new Map<string, Moves>());
   // How far the finger has moved the tile that leaves. VI: Ngón tay đã kéo ô sắp rời đi được bao xa.
   const dragged = useRef(0);
   const begin = (at = 0, side = 0): Moves => ({ at: new Animated.Value(at), under: new Animated.Value(0), side: new Animated.Value(side) });
   const movesOf = (route: Route) => {
      const key = keyOf(route);
      if (!moves.has(key)) moves.set(key, begin());
      return moves.get(key)!;
   };
   if (before !== stack) {
      setBefore(stack);
      const last = before[before.length - 1];
      const gone = !stack.includes(last);
      const isTurn = !!turn && gone && stack.length === before.length;
      setLeaving(gone && (isTurn || stack.length < before.length) ? { route: last, turn: isTurn ? turn : undefined } : undefined);
      if (!before.includes(top)) {
         if (isTurn) moves.set(keyOf(top), begin(0, turn + dragged.current));
         else if (stack.length > before.length) moves.set(keyOf(top), begin(1));
      }
      dragged.current = 0;
   }
   useEffect(() => {
      if (active) Keyboard.dismiss();
      setSwiping(false);
      run(movesOf(top).at, 0, OPEN_MS, SPRING);
      run(movesOf(top).under, 0, REVEAL_MS, SETTLE);
      stack.slice(0, -1).forEach((route, index) => run(movesOf(route).under, index === list ? 0 : 1, OPEN_MS, SPRING));
      glide(movesOf(top).side, 0);
      if (leaving) {
         const { at, side } = movesOf(leaving.route);
         const end = () => setLeaving((now) => (now === leaving ? undefined : now));
         if (leaving.turn) glide(side, -leaving.turn, end);
         else run(at, 1, BACK_MS, LEAVE, end);
      }
      const kept = new Set([...stack, ...(leaving ? [leaving.route] : [])].map(keyOf));
      for (const key of moves.keys()) if (!kept.has(key)) moves.delete(key);
   }, [stack, leaving, list]);
   // A swipe may choose another tile, and leaves this one's page where the finger had it. VI: Cú vuốt có thể chọn ô khác, để lại trang của ô này ở chỗ ngón tay đã kéo tới.
   useEffect(() => {
      if (active) return;
      dragged.current = 0;
      setSwiping(false);
      movesOf(top).side.setValue(0);
   }, [active]);
   const now = useRef({ stack, width, left, spot, tablet, list });
   now.current = { stack, width, left, spot, tablet, list };
   const [pan] = useState(() => {
      let mode: 'edge' | 'swipe' | undefined;
      let apart = 0;
      const topMoves = () => movesOf(now.current.stack[now.current.stack.length - 1]);
      const belowMoves = () => movesOf(now.current.stack[now.current.stack.length - 2]);
      const beside = (dx: number) => {
         const { among = [], row } = now.current.spot ?? {};
         return row && among[among.indexOf(row) + (dx < 0 ? 1 : -1)];
      };
      const settle = () => {
         glide(topMoves().at, 0);
         glide(belowMoves().under, 1);
         glide(topMoves().side, 0, () => setSwiping(false));
      };
      return PanResponder.create({
         onStartShouldSetPanResponderCapture: () => {
            apart = 0;
            return false;
         },
         onMoveShouldSetPanResponderCapture: ({ nativeEvent: { touches } }, { moveX, dx, dy }) => {
            // The tab of a tile stays in it, and beside its list a page has nothing under it. VI: Tab của một ô thì ở lại trong ô, và trang đứng cạnh danh sách thì không có gì bên dưới.
            const { stack: pages, tablet: isTile, list: from } = now.current;
            if (panelOpen() || pages.length < 2 || (isTile && (from >= 0 || (pages.length < 3 && !fills(pages))))) return false;
            if (touches.length === 2) {
               const gap = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
               // In a terminal two fingers set the size of the letters. VI: Trong terminal, hai ngón tay chỉnh cỡ chữ.
               if (isTile || !now.current.spot || pages.at(-1)!.name === 'terminal') return false;
               if (!apart) apart = gap;
               if (gap > apart * PINCH) return false;
               mode = undefined;
               back();
               return true;
            }
            mode = 'edge';
            return moveX - dx - now.current.left < EDGE && dx > 12 && dx > 2 * Math.abs(dy);
         },
         onMoveShouldSetPanResponder: ({ nativeEvent: { touches } }, { dx, dy }) => {
            if (now.current.tablet || panelOpen() || choosesWords() || touches.length !== 1 || (now.current.spot?.among.length ?? 0) < 2) return false;
            mode = 'swipe';
            return Math.abs(dx) > 18 && Math.abs(dx) > 2 * Math.abs(dy);
         },
         onPanResponderGrant: () => mode === 'swipe' && setSwiping(true),
         onPanResponderTerminationRequest: () => false,
         onPanResponderMove: (_, { dx }) => {
            const part = dx / now.current.width;
            if (mode === 'edge') {
               topMoves().at.setValue(Math.max(0, part));
               belowMoves().under.setValue(1 - Math.min(1, Math.max(0, part)));
            }
            if (mode === 'swipe') topMoves().side.setValue((dragged.current = beside(dx) ? part : part / 5));
         },
         onPanResponderRelease: (_, { dx, vx }) => {
            const next = mode === 'swipe' ? beside(dx) : undefined;
            const far = Math.abs(dx) > now.current.width / 3 || (Math.abs(vx) > 0.4 && vx * dx > 0);
            if (mode === 'edge' && (dx > now.current.width / 3 || vx > 0.6)) back();
            else if (next && far) turnTo(next.route, dx < 0 ? 1 : -1);
            else {
               dragged.current = 0;
               settle();
            }
         },
         onPanResponderTerminate: () => {
            dragged.current = 0;
            settle();
         },
      });
   });
   const layers = leaving ? [...stack, leaving.route] : stack;
   const beside = list >= 0 && list < layers.length - 1;
   const between = (value: Animated.Value, away: number) => value.interpolate({ inputRange: [0, 1], outputRange: [0, away] });
   return (
      <View style={{ flex: 1, backgroundColor: colors.page }} {...pan.panHandlers}>
         {list >= 0 && (
            <View style={{ position: 'absolute', left: LIST, right: 0, top: 0, bottom: 0, justifyContent: 'center', borderLeftWidth: 1, borderColor: colors.border }}>
               <Empty title={t('Choose something on the left')} />
            </View>
         )}
         {layers.map((route, index) => {
            const { at, under, side } = movesOf(route);
            const isTop = route === top || index === list;
            const turns = !!leaving?.turn && (isTop || route === leaving.route);
            return (
               <Animated.View
                  key={keyOf(route)}
                  pointerEvents={isTop ? 'auto' : 'none'}
                  importantForAccessibility={isTop ? 'auto' : 'no-hide-descendants'}
                  onStartShouldSetResponderCapture={() => {
                     touch(route);
                     return false;
                  }}
                  style={[
                     StyleSheet.absoluteFill,
                     index === list && { right: undefined, width: LIST },
                     list >= 0 && index > list && { left: LIST, borderLeftWidth: 1, borderColor: colors.border, overflow: 'hidden' },
                     // Nothing from below shows between two tiles, nor beside a list: there a page set aside would lie over the list or in the empty room.
                     // VI: Không để màn bên dưới lộ ra giữa hai ô, hay cạnh một danh sách: ở đó trang đã dạt sang sẽ đè lên danh sách hoặc nằm trong khoảng trống.
                     { opacity: !isTop && !turns && (swiping || leaving?.turn || (list >= 0 && route !== leaving?.route)) ? 0 : 1 },
                     { transform: [{ translateX: between(side, width) }, { translateX: between(at, width) }, { translateX: between(under, -0.24 * width) }] },
                  ]}
               >
                  <Covered.Provider value={!shown || (!isTop && route !== leaving?.route)}>
                     <Shown route={route} below={layers[index - 1]} beside={beside && index === list + 1} />
                  </Covered.Provider>
                  {/* The spring goes a little past its place: nothing from below shows there. Under the page over it, a screen dims to 60%.
                      VI: Lò xo vượt quá chỗ một chút: không để màn bên dưới lộ ra ở đó. Nằm dưới trang khác thì màn mờ còn 60%. */}
                  <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: '100%', width: 24, backgroundColor: colors.page }} />
                  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.page, opacity: between(under, 0.4) }]} />
               </Animated.View>
            );
         })}
      </View>
   );
}

// On a tablet the list stands beside the tiles, or comes out over them when the tablet is upright. The tiles are the same views on every
// screen, so turning the device or making its window smaller keeps every page as it is, with what is being typed in it.
// VI: Trên máy tính bảng, danh sách nằm cạnh các ô, hoặc hiện ra trên chúng khi máy dựng dọc. Các ô là cùng những view đó trên mọi màn hình, nên
// VI: xoay máy hay thu nhỏ cửa sổ vẫn giữ nguyên mọi trang cùng chữ đang gõ trong đó.
const BESIDE = 360;
const NO_INSETS = { top: 0, left: 0, right: 0, bottom: 0 };
// A phone on its side is so low that the system's bar makes way too while the keyboard is open.
// VI: Điện thoại nằm ngang thấp tới mức thanh của hệ thống cũng nhường chỗ khi bàn phím đang mở.
function Bar({ dark }: { dark: boolean }) {
   const typing = useTyping();
   return <StatusBar style={dark ? 'light' : 'dark'} hidden={useSide() && typing} />;
}

// The list over the tiles. While something is carried out of it, it only makes way: gone, it would let the finger go.
// VI: Danh sách nằm trên các ô. Khi có thứ đang được mang ra khỏi nó, nó chỉ tránh chỗ: nếu mất hẳn thì ngón tay sẽ bị thả ra.
function Drawer({ children }: { children: ReactNode }) {
   const open = useStore((state) => !!state.drawer);
   const away = useStore((state) => !!state.drag);
   const [at] = useState(() => new Animated.Value(0));
   const [shown, setShown] = useState(open);
   if (open && !shown) setShown(true);
   useEffect(() => run(at, open && !away ? 1 : 0, OPEN_MS, SETTLE, () => !open && setShown(false)), [open, away]);
   if (!shown) return null;
   return (
      <View pointerEvents={open ? 'auto' : 'none'} accessibilityViewIsModal style={StyleSheet.absoluteFill}>
         <Animated.View style={[StyleSheet.absoluteFill, { opacity: at.interpolate({ inputRange: [0, 1], outputRange: [0, 0.45] }), backgroundColor: '#000' }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Hide the list')} style={{ flex: 1 }} onPress={closeDrawer} />
         </Animated.View>
         <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: BESIDE, transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [-BESIDE, 0] }) }] }}>{children}</Animated.View>
      </View>
   );
}

function Shell() {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const window = useWindowDimensions();
   const [root] = useStore((state) => state.stack);
   const desk = useStore((state) => state.board.desk);
   const tablet = useTablet();
   const isHome = root.name === 'home';
   const known = useDesks(isHome ? root.hostId : '');
   const wide = useListed() && isHome;
   const left = wide ? listWidth(window) + insets.left : 0;
   // The first desk is the one on the computer's screen; what is open already goes there with its own. VI: Bàn đầu tiên là bàn đang hiện trên máy tính; thứ đang mở sẵn thì đi cùng bàn của nó.
   useEffect(() => {
      if (tablet && isHome && !desk && known.length) startDesk(root.hostId, (known.find(({ shown }) => shown) ?? known[0]).id);
   }, [tablet, isHome, desk, known, root]);
   useShortcuts(tablet && isHome, shortcut);
   const project = useStore((state) => state.project);
   // The page of a desk lies over the list, which keeps its place under it. VI: Trang của một bàn nằm trên danh sách, còn danh sách giữ nguyên chỗ bên dưới.
   const list = isHome && (
      <View style={{ flex: 1 }}>
         <Covered.Provider value={!!project}>
            <View style={{ flex: 1 }} importantForAccessibility={project ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={!!project}>
               <Home key={root.hostId} hostId={root.hostId} live={!project} />
            </View>
         </Covered.Provider>
         {!!project && (
            <View style={StyleSheet.absoluteFill}>
               <ProjectPage key={project} hostId={root.hostId} desk={project} close={closeProject} />
            </View>
         )}
      </View>
   );
   return (
      <View style={{ flex: 1, flexDirection: 'row' }}>
         {wide && (
            <View style={{ width: left }}>
               <SafeAreaInsetsContext.Provider value={{ ...insets, right: 0 }}>{list}</SafeAreaInsetsContext.Provider>
            </View>
         )}
         <View key="window" style={{ flex: 1, overflow: 'hidden', borderLeftWidth: wide ? 1 : 0, borderColor: colors.border, ...(tablet ? { paddingTop: insets.top, paddingRight: insets.right, paddingBottom: insets.bottom, paddingLeft: wide ? 0 : insets.left, backgroundColor: colors.bg } : undefined) }}>
            {tablet && isHome && <DeskBar key="bar" hostId={root.hostId} listed={wide} />}
            <SafeAreaInsetsContext.Provider key="tiles" value={tablet ? NO_INSETS : insets}>
               <WindowInsets.Provider value={insets}>
                  <Tiles page={({ stack }, at) => <Screens stack={stack} {...at} {...(tablet ? undefined : { left: 0, width: window.width })} />} />
               </WindowInsets.Provider>
            </SafeAreaInsetsContext.Provider>
         </View>
         {tablet && !wide && isHome && <Drawer>{list}</Drawer>}
         <Carried />
         <KeysSheet />
      </View>
   );
}

// Android may draw the app anew in the same process, after a change of text size for example: everything is still here then.
// VI: Android có thể vẽ lại app trong cùng tiến trình, ví dụ sau khi đổi cỡ chữ: khi đó mọi thứ vẫn còn nguyên.
let begun = false;
// The link the app started with, which Android gives again to each drawing. VI: Link lúc mở app, Android đưa lại cho mỗi lần vẽ.
let startedWith: string | null | undefined;

export function App() {
   useState(drawnAnew);
   const { colors, dark } = useColors();
   const loaded = useStore((state) => state.loaded);
   const locked = useStore((state) => state.locked);
   const language = useStore((state) => state.settings.language);
   useEffect(nameActions, [language]);
   useEffect(() => {
      if (!begun) {
         begun = true;
         void load();
         listenToPeople();
         void startNotifications().then(startLive);
      }
      // A function of its own: React Native keeps one entry for the same function, and the screens Android replaces would take
      // the new ones' away. VI: Một hàm riêng: React Native chỉ giữ một mục cho cùng một hàm, và các màn bị Android thay sẽ gỡ mất
      // VI: mục của các màn mới.
      const handler = BackHandler.addEventListener('hardwareBackPress', () => back());
      const front = AppState.addEventListener('change', (now) => {
         if (now !== 'active') return;
         uncovered();
         void checkUpdate();
      });
      // The phone's own camera opens the app with the QR code's link. It only fills the code in: a link from anywhere
      // else must not pair a computer by itself. The link the app started with is dropped once it has expired, because
      // Android gives it again when the app comes back from the recent apps.
      // VI: Camera của điện thoại mở app bằng link trong mã QR. Link chỉ điền sẵn mã: link từ nơi khác không được tự ghép
      // VI: máy tính. Link lúc mở app bị bỏ khi đã hết hạn, vì Android đưa lại link đó khi mở app từ danh sách gần đây.
      const paired = (url: string) => void (url.startsWith('flowie://pair') && pairWith(url));
      // From the notice of agents at work: only a list opens, so it does no harm from anywhere else. VI: Từ thông báo agent đang làm: chỉ mở một danh sách, nên từ nơi khác tới cũng vô hại.
      const asked = (url: string) => void (url.startsWith('flowie://needs') && askAll());
      const linked = Linking.addEventListener('url', ({ url }) => {
         share(url);
         paired(url);
         asked(url);
         if (signedIn(url)) navigate({ name: 'people' });
      });
      void Linking.getInitialURL().then((url) => {
         if (url === startedWith) return;
         startedWith = url;
         if (url) share(url);
         if (url) asked(url);
         if (url && signedIn(url)) navigate({ name: 'people' });
         try {
            if (url && pairingFrom(url)) paired(url);
         } catch {
            // Expired or not a pairing link. VI: Hết hạn hoặc không phải link ghép đôi.
         }
      });
      return () => {
         handler.remove();
         front.remove();
         linked.remove();
      };
   }, []);
   return (
      <SafeAreaProvider>
         <Bar dark={dark} />
         {loaded ? (
            <KeysView onTouchStart={touched} onBlur={settled} style={{ flex: 1, backgroundColor: colors.bg }}>
               {locked ? (
                  <LockScreen />
               ) : (
                  <>
                     {/* Drawn anew in another language, since rows keep the words they were drawn with. VI: Vẽ lại khi đổi ngôn ngữ, vì các dòng giữ chữ đã vẽ. */}
                     <Shell key={language} />
                     <NeedSheet />
                     <OpenSheet />
                     <TabSheet />
                     <CloseSheet />
                     <ShareSheet />
                  </>
               )}
               <Toast />
               <LockWatch />
            </KeysView>
         ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
               <ActivityIndicator />
            </View>
         )}
      </SafeAreaProvider>
   );
}

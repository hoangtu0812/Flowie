// Flowie AI on the phone, after Tern's phone shell: one window that fills the screen with a tab of one of the paired
// computers, a drawer under it with everything else, pages that slide over a tab, Android's Back, the status bar following
// the theme, notifications, and a look for a newer version.
// VI: Flowie AI trên điện thoại, theo khung điện thoại của Tern: một cửa sổ chiếm cả màn hình với một tab của một trong các
// VI: máy đã ghép, ngăn kéo bên dưới chứa mọi thứ khác, các trang trượt lên trên một tab, nút Back của Android, thanh trạng
// VI: thái theo theme, thông báo, và việc tìm phiên bản mới hơn.
import { StatusBar } from 'expo-status-bar';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, BackHandler, Keyboard, Linking, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BotPage } from './bot-page';
import { Commit, Diff, Git } from './changes';
import { CloseSheet, Drawer } from './drawer';
import { FilesScreen } from './files';
import { drawnAnew, LockScreen, LockWatch } from './lock';
import { NeedSheet } from './needs';
import { nameActions, startNotifications } from './notify';
import { OpenSheet } from './open';
import { glide, panelOpen, Toast, uncovered } from './overlay';
import { Room } from './room';
import { Bot, Pair, Session, Settings, Start, TerminalScreen } from './screens';
import { pairingFrom } from './link';
import { ShareSheet } from './share';
import { back, checkUpdate, closeDrawer, load, openDrawer, pairWith, share, useStore, useWide, type Route } from './store';
import { useColors } from './theme';
import { Here } from './ui';
import { Usage } from './usage';
import { WatchCard } from './watch';
import { t } from './words';

function pageOf(route: Route) {
   switch (route.name) {
      case 'pair':
         return <Pair code={route.code} />;
      case 'start':
         return <Start hostId={route.hostId} />;
      case 'usage':
         return <Usage hostId={route.hostId} />;
      case 'files':
         return <FilesScreen hostId={route.hostId} worktreeId={route.worktreeId} />;
      case 'session':
         return <Session hostId={route.hostId} worktreeId={route.worktreeId} tabId={route.tabId} />;
      case 'terminal':
         return <TerminalScreen hostId={route.hostId} ptyId={route.ptyId} />;
      case 'bot':
         return <Bot hostId={route.hostId} botId={route.botId} />;
      case 'botPage':
         return <BotPage hostId={route.hostId} botId={route.botId} />;
      case 'changes':
         return <Git hostId={route.hostId} worktreeId={route.worktreeId} chatId={route.chatId} />;
      case 'commit':
         return <Commit hostId={route.hostId} worktreeId={route.worktreeId} hash={route.hash} />;
      case 'room':
         return <Room hostId={route.hostId} roomId={route.roomId} talkId={route.talkId} />;
      case 'diff': {
         const { name: _, ...file } = route;
         return <Diff {...file} />;
      }
      case 'settings':
         return <Settings />;
   }
}
// Drawn again only for another route: the drawer and the pages over it change nothing in it.
// VI: Chỉ vẽ lại khi là route khác: ngăn kéo và các trang nằm trên không làm nó thay đổi gì.
const Shown = memo(function Shown({ route, below }: { route: Route; below?: Route }) {
   const here = useMemo(() => ({ route, below }), [route, below]);
   return <Here.Provider value={here}>{pageOf(route)}</Here.Provider>;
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

// Screens below the top stay as they are, so going back finds the list where it was; a screen that is left stays until
// it has slid away. A drag from the left edge goes back too. The finger's start is read from where it is now, as React Native
// gives it only to a gesture already taken.
// VI: Các màn bên dưới giữ nguyên, để khi quay lại danh sách vẫn ở chỗ cũ; màn vừa rời đi còn lại tới khi trượt hết. Kéo
// VI: từ cạnh trái cũng quay lại. Điểm đặt ngón tay được tính từ vị trí hiện tại, vì React Native chỉ cho biết nó khi cử chỉ
// VI: đã được nhận.
// The first 30 dp or so are Android's own when it goes back by a swipe, so the edge reaches past them.
// VI: Khoảng 30 dp đầu là của Android khi nó quay lại bằng cách vuốt, nên vùng mép phải rộng hơn thế.
// `left` is where they begin on the screen: beside the drawer when it stays open. VI: `left` là chỗ chúng bắt đầu trên màn hình: bên cạnh ngăn kéo khi ngăn kéo luôn mở.
const EDGE = 72;
function Screens({ left }: { left: number }) {
   const stack = useStore((state) => state.stack);
   const width = useWindowDimensions().width - left;
   const [before, setBefore] = useState(stack);
   const [leaving, setLeaving] = useState<Route>();
   // How far each screen is to the right: 0 in place, 1 off the screen. VI: Mỗi màn lệch sang phải bao nhiêu: 0 đúng chỗ, 1 ngoài màn hình.
   const [places] = useState(() => new Map<string, Animated.Value>());
   if (before !== stack) {
      setBefore(stack);
      const last = before[before.length - 1];
      const gone = !stack.some((route) => keyOf(route) === keyOf(last));
      setLeaving(gone && stack.length < before.length ? last : undefined);
      const top = stack[stack.length - 1];
      if (stack.length > before.length && !places.has(keyOf(top))) places.set(keyOf(top), new Animated.Value(1));
   }
   const placeOf = (route: Route) => {
      const key = keyOf(route);
      if (!places.has(key)) places.set(key, new Animated.Value(0));
      return places.get(key)!;
   };
   useEffect(() => {
      Keyboard.dismiss();
      glide(placeOf(stack[stack.length - 1]), 0);
      if (leaving) glide(placeOf(leaving), 1, () => setLeaving((now) => (now === leaving ? undefined : now)));
      const kept = new Set([...stack, ...(leaving ? [leaving] : [])].map(keyOf));
      for (const key of places.keys()) if (!kept.has(key)) places.delete(key);
   }, [stack, leaving]);
   const now = useRef({ stack, width, left });
   now.current = { stack, width, left };
   const [pan] = useState(() => {
      const top = () => placeOf(now.current.stack[now.current.stack.length - 1]);
      return PanResponder.create({
         onMoveShouldSetPanResponderCapture: (_, { moveX, dx, dy }) => !panelOpen() && now.current.stack.length > 1 && moveX - dx - now.current.left < EDGE && dx > 12 && dx > 2 * Math.abs(dy),
         onPanResponderMove: (_, { dx }) => top().setValue(Math.max(0, dx / now.current.width)),
         onPanResponderRelease: (_, { dx, vx }) => {
            if (dx > now.current.width / 3 || vx > 0.6) back();
            else glide(top(), 0);
         },
         onPanResponderTerminate: () => glide(top(), 0),
      });
   });
   const layers = leaving ? [...stack, leaving] : stack;
   return (
      <View style={{ flex: 1 }} {...pan.panHandlers}>
         {layers.map((route, index) => {
            const over = layers[index + 1];
            const right = placeOf(route).interpolate({ inputRange: [0, 1], outputRange: [0, width] });
            const pushed = over && placeOf(over).interpolate({ inputRange: [0, 1], outputRange: [-0.24 * width, 0] });
            const covered = route !== stack[stack.length - 1];
            return (
               <Animated.View
                  key={keyOf(route)}
                  pointerEvents={covered ? 'none' : 'auto'}
                  importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
                  style={[StyleSheet.absoluteFill, { transform: [{ translateX: pushed ? Animated.add(right, pushed) : right }] }]}
               >
                  <Shown route={route} below={layers[index - 1]} />
               </Animated.View>
            );
         })}
      </View>
   );
}

// The window over the drawer. Opening the drawer slides it aside, a little smaller and round; a drag from the left edge moves
// it under the finger, and a tap or a drag on what is left of it closes the drawer. The drawer trails in behind it.
// VI: Cửa sổ nằm trên ngăn kéo. Mở ngăn kéo thì cửa sổ trượt sang bên, nhỏ lại một chút và bo tròn; kéo từ mép trái thì nó đi
// VI: theo ngón tay, còn chạm hoặc kéo phần còn thấy thì đóng ngăn kéo. Ngăn kéo trượt theo phía sau.
// On a wide screen the drawer stays beside the window. Both layouts are the same views with other styles, so turning the device
// keeps every screen as it is, with what is being typed in it.
// VI: Trên màn hình rộng, ngăn kéo luôn nằm cạnh cửa sổ. Hai bố cục là cùng các view với style khác nhau, nên xoay máy vẫn giữ
// VI: nguyên mọi màn cùng chữ đang gõ trong đó.
const SLIDE_MS = 420;
const BESIDE = 320;
function Shell() {
   const { colors } = useColors();
   const { width } = useWindowDimensions();
   const insets = useSafeAreaInsets();
   const paired = useStore((state) => state.stack[0].name !== 'pair');
   const wide = useWide() && paired;
   const drawer = useStore((state) => !!state.drawer);
   const open = drawer && !wide;
   const root = useStore((state) => state.stack.length === 1) && paired && !wide;
   const panel = wide ? BESIDE + insets.left : Math.min(Math.round(width * 0.81), 380);
   const left = wide ? panel : 0;
   useEffect(() => {
      if (wide && drawer) closeDrawer();
   }, [wide, drawer]);
   // 0 closed, 1 open. VI: 0 là đóng, 1 là mở.
   const [at] = useState(() => new Animated.Value(open ? 1 : 0));
   const now = useRef({ open, root, panel });
   now.current = { open, root, panel };
   // The speed the finger let go with, in panels a second. VI: Tốc độ lúc ngón tay thả ra, tính bằng số bề rộng ngăn kéo mỗi giây.
   const thrown = useRef<number>(undefined);
   useEffect(() => {
      if (open) Keyboard.dismiss();
      glide(at, open ? 1 : 0, undefined, SLIDE_MS, thrown.current);
      thrown.current = undefined;
   }, [open]);
   const [pan] = useState(() => {
      const settle = (next: boolean, speed = 0) => {
         if (next === now.current.open) return glide(at, next ? 1 : 0, undefined, SLIDE_MS, speed);
         thrown.current = speed;
         if (next) openDrawer();
         else closeDrawer();
      };
      return PanResponder.create({
         onMoveShouldSetPanResponderCapture: (_, { moveX, dx, dy }) =>
            !panelOpen() && Math.abs(dx) > 10 && Math.abs(dx) > 2 * Math.abs(dy) && (now.current.open ? dx < 0 : now.current.root && dx > 0 && moveX - dx < EDGE),
         onPanResponderTerminationRequest: () => false,
         onPanResponderMove: (_, { dx }) => at.setValue(Math.max(0, Math.min(1, (now.current.open ? 1 : 0) + dx / now.current.panel))),
         onPanResponderRelease: (_, { dx, vx }) => settle(Math.abs(vx) > 0.35 ? vx > 0 : (now.current.open ? 1 : 0) + dx / now.current.panel > 0.5, (vx * 1000) / now.current.panel),
         onPanResponderTerminate: () => settle(now.current.open),
      });
   });
   const between = (from: number, to: number) => at.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
   // Always from `at`: a plain 0 in its place, once turned to a wide screen, never reached the native side, which kept the list off to the left.
   // VI: Luôn lấy từ `at`: nếu thay bằng số 0 thường khi xoay sang màn hình rộng thì phía native không nhận được và danh sách vẫn lệch sang trái.
   const trail = between(wide ? 0 : -0.3 * panel, 0);
   return (
      <>
         <Animated.View
            pointerEvents={open || wide ? 'auto' : 'none'}
            importantForAccessibility={open || wide ? 'auto' : 'no-hide-descendants'}
            style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: panel, transform: [{ translateX: trail }] }}
         >
            <Drawer />
         </Animated.View>
         <Animated.View
            {...pan.panHandlers}
            style={{
               flex: 1,
               marginLeft: left,
               borderLeftWidth: wide ? 1 : 0,
               borderColor: colors.border,
               overflow: 'hidden',
               backgroundColor: colors.page,
               borderRadius: between(0, 36),
               elevation: 16,
               transformOrigin: 'left center',
               transform: [{ translateX: between(0, panel) }, { scale: between(1, 0.9) }],
            }}
         >
            <View style={{ flex: 1 }} importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}>
               <SafeAreaInsetsContext.Provider value={wide ? { ...insets, left: 0 } : insets}>
                  <Screens left={left} />
               </SafeAreaInsetsContext.Provider>
            </View>
            {/* Its shadow does not show in dark. VI: Bóng của nó không thấy được ở nền tối. */}
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 1, borderColor: colors.border, borderRadius: 36, opacity: at }]} />
            <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: between(0, 0.12) }]}>
               <Pressable accessible={open} accessibilityRole="button" accessibilityLabel={t('Close the menu')} onPress={closeDrawer} style={{ flex: 1 }} />
            </Animated.View>
         </Animated.View>
         <WatchCard left={left} hidden={open} />
      </>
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
         void startNotifications();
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
      const linked = Linking.addEventListener('url', ({ url }) => {
         share(url);
         paired(url);
      });
      void Linking.getInitialURL().then((url) => {
         if (url === startedWith) return;
         startedWith = url;
         if (url) share(url);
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
         <StatusBar style={dark ? 'light' : 'dark'} />
         {loaded ? (
            <View style={{ flex: 1, backgroundColor: colors.bg }}>
               {locked ? (
                  <LockScreen />
               ) : (
                  <>
                     {/* Drawn anew in another language, since rows keep the words they were drawn with. VI: Vẽ lại khi đổi ngôn ngữ, vì các dòng giữ chữ đã vẽ. */}
                     <Shell key={language} />
                     <NeedSheet />
                     <OpenSheet />
                     <CloseSheet />
                     <ShareSheet />
                  </>
               )}
               <Toast />
               <LockWatch />
            </View>
         ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
               <ActivityIndicator />
            </View>
         )}
      </SafeAreaProvider>
   );
}

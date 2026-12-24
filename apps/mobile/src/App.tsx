// Flowie AI on the phone, as the prototype on the UI Map (DTD-1688) and Orca's mobile app: a stack of
// screens over the paired computers that slide in and out, Android's back button going one screen back, the status bar
// following the theme, notifications, and a look for a newer version.
// VI: Flowie AI trên điện thoại, theo prototype trên UI Map (DTD-1688) và app mobile của Orca: một chồng màn hình
// VI: trên các máy đã ghép đôi, trượt vào và ra, nút Back của Android lùi một màn, thanh trạng thái theo theme, thông
// VI: báo, và việc tìm phiên bản mới hơn.
import { StatusBar } from 'expo-status-bar';
import { memo, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, BackHandler, Keyboard, Linking, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BotPage } from './bot-page';
import { Commit, Diff, Git } from './changes';
import { LockScreen, LockWatch } from './lock';
import { NeedSheet } from './needs';
import { nameActions, startNotifications } from './notify';
import { glide, Toast } from './overlay';
import { Room } from './room';
import { Bot, Host, Hosts, Pair, Session, Settings, TerminalScreen } from './screens';
import { pairingFrom } from './link';
import { back, checkUpdate, load, navigate, useStore, type Route } from './store';
import { useColors } from './theme';

const Shown = memo(function Shown({ route }: { route: Route }) {
   switch (route.name) {
      case 'pair':
         return <Pair code={route.code} />;
      case 'host':
         return <Host hostId={route.hostId} />;
      case 'session':
         return <Session hostId={route.hostId} worktreeId={route.worktreeId} tabId={route.tabId} draft={route.draft} />;
      case 'terminal':
         return <TerminalScreen hostId={route.hostId} ptyId={route.ptyId} title={route.title} />;
      case 'bot':
         return <Bot hostId={route.hostId} botId={route.botId} draft={route.draft} />;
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
      default:
         return <Hosts tab={route.tab} />;
   }
});

// A tapped notification can open another chat or terminal from the same kind of screen; each route is its own screen,
// so nothing of the one before it (its chosen tab, its terminal) stays. The first screen stays one whatever its tab.
// VI: Bấm thông báo có thể mở chat hay terminal khác ngay từ màn cùng loại; mỗi route là một màn riêng, để không còn gì
// VI: của màn trước (tab đã chọn, terminal) sót lại. Màn đầu tiên luôn là một, dù ở tab nào.
const keys = new WeakMap<Route, string>();
let made = 0;
function keyOf(route: Route) {
   if (route.name === 'hosts') return 'hosts';
   if (!keys.has(route)) keys.set(route, `${route.name}-${++made}`);
   return keys.get(route)!;
}

// Screens below the top stay as they are, so going back finds the list where it was; a screen that is left stays until
// it has slid away. A drag from the left edge goes back too.
// VI: Các màn bên dưới giữ nguyên, để khi quay lại danh sách vẫn ở chỗ cũ; màn vừa rời đi còn lại tới khi trượt hết. Kéo
// VI: từ cạnh trái cũng quay lại.
function Screens() {
   const stack = useStore((state) => state.stack);
   const { width } = useWindowDimensions();
   const [before, setBefore] = useState(stack);
   const [leaving, setLeaving] = useState<Route>();
   // How far each screen is to the right: 0 in place, 1 off the screen. VI: Mỗi màn lệch sang phải bao nhiêu: 0 đúng chỗ, 1 ngoài màn hình.
   const [places] = useState(() => new Map<string, Animated.Value>());
   if (before !== stack) {
      setBefore(stack);
      const left = before[before.length - 1];
      const gone = !stack.some((route) => keyOf(route) === keyOf(left));
      setLeaving(gone && stack.length < before.length ? left : undefined);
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
   const now = useRef({ stack, width });
   now.current = { stack, width };
   const [pan] = useState(() => {
      const top = () => placeOf(now.current.stack[now.current.stack.length - 1]);
      return PanResponder.create({
         onMoveShouldSetPanResponderCapture: (_, { x0, dx, dy }) => now.current.stack.length > 1 && x0 < 28 && dx > 12 && dx > 2 * Math.abs(dy),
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
                  <Shown route={route} />
               </Animated.View>
            );
         })}
      </View>
   );
}

export function App() {
   const { colors, dark } = useColors();
   const loaded = useStore((state) => state.loaded);
   const locked = useStore((state) => state.locked);
   const language = useStore((state) => state.settings.language);
   useEffect(nameActions, [language]);
   useEffect(() => {
      void load();
      void startNotifications();
      const handler = BackHandler.addEventListener('hardwareBackPress', back);
      const front = AppState.addEventListener('change', (now) => now === 'active' && void checkUpdate());
      // The phone's own camera opens the app with the QR code's link. It only fills the code in: a link from anywhere
      // else must not pair a computer by itself. The link the app started with is dropped once it has expired, because
      // Android gives it again when the app comes back from the recent apps.
      // VI: Camera của điện thoại mở app bằng link trong mã QR. Link chỉ điền sẵn mã: link từ nơi khác không được tự ghép
      // VI: máy tính. Link lúc mở app bị bỏ khi đã hết hạn, vì Android đưa lại link đó khi mở app từ danh sách gần đây.
      const paired = (url: string) => void (url.startsWith('flowie://pair') && navigate({ name: 'pair', code: url }));
      const linked = Linking.addEventListener('url', ({ url }) => paired(url));
      void Linking.getInitialURL().then((url) => {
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
                     <Screens key={language} />
                     <NeedSheet />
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

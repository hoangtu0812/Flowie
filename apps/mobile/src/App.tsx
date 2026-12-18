// Flowie AI on the phone, as the prototype on the UI Map (DTD-1688) and Orca's mobile app: a stack of
// screens over the paired computers, Android's back button going one screen back, the status bar
// following the theme, and notifications.
// VI: Flowie AI trên điện thoại, theo prototype trên UI Map (DTD-1688) và app mobile của Orca: một chồng màn hình
// VI: trên các máy đã ghép đôi, nút Back của Android lùi một màn, thanh trạng thái theo theme, và thông báo.
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BotPage } from './bot-page';
import { startNotifications } from './notify';
import { Bot, Host, Hosts, Pair, Session, Settings, TerminalScreen } from './screens';
import { back, load, useStore } from './store';
import { useColors } from './theme';

// A tapped notification can open another chat or terminal from the same kind of screen; the key makes it
// a new screen, so nothing of the one before it (its chosen tab, its terminal) stays.
// VI: Bấm thông báo có thể mở chat hay terminal khác ngay từ màn cùng loại; key biến nó thành màn mới, để không còn
// VI: gì của màn trước (tab đã chọn, terminal) sót lại.
function Current() {
   const route = useStore((state) => state.stack[state.stack.length - 1]);
   switch (route.name) {
      case 'pair':
         return <Pair />;
      case 'host':
         return <Host hostId={route.hostId} />;
      case 'session':
         return (
            <Session
               key={`${route.hostId}:${route.worktreeId}:${route.tabId}`}
               hostId={route.hostId}
               worktreeId={route.worktreeId}
               tabId={route.tabId}
               draft={route.draft}
            />
         );
      case 'terminal':
         return <TerminalScreen key={`${route.hostId}:${route.ptyId}`} hostId={route.hostId} ptyId={route.ptyId} title={route.title} />;
      case 'bot':
         return <Bot key={`${route.hostId}:${route.botId}`} hostId={route.hostId} botId={route.botId} draft={route.draft} />;
      case 'botPage':
         return <BotPage key={`${route.hostId}:${route.botId}`} hostId={route.hostId} botId={route.botId} />;
      case 'settings':
         return <Settings />;
      default:
         return <Hosts tab={route.tab} />;
   }
}

export function App() {
   const { colors, dark } = useColors();
   const loaded = useStore((state) => state.loaded);
   useEffect(() => {
      void load();
      void startNotifications();
      const handler = BackHandler.addEventListener('hardwareBackPress', back);
      return () => handler.remove();
   }, []);
   return (
      <SafeAreaProvider>
         <StatusBar style={dark ? 'light' : 'dark'} />
         {loaded ? (
            <Current />
         ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
               <ActivityIndicator />
            </View>
         )}
      </SafeAreaProvider>
   );
}

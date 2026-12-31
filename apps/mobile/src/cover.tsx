// What hides the screens while the app is away and its lock is on (DTD-2045).
// VI: Thứ che các màn khi app đang ở nền và khoá app đang bật (DTD-2045).
import { useEffect, useState } from 'react';
import { AppState, Image, Platform, StyleSheet, View } from 'react-native';
import { useStore } from './store';
import { useColors } from './theme';

export function Mark() {
   const { colors } = useColors();
   return (
      <View style={{ width: 88, height: 88, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
         <Image accessible={false} source={require('../assets/adaptive-icon-monochrome.png')} style={{ width: 176, height: 176, tintColor: colors.text }} />
      </View>
   );
}

// Whether the screens are to be hidden now; `begun` says whether the app was away already. The lock screen needs no cover.
// VI: Lúc này có phải che các màn không; `begun` cho biết app đã ở nền từ trước chưa. Màn khoá thì không cần che.
export function useAway(begun: boolean) {
   const on = useStore((state) => state.settings.lock.on);
   const locked = useStore((state) => state.locked);
   const [away, setAway] = useState(begun);
   useEffect(() => {
      const watch = AppState.addEventListener('change', (now) => {
         if (now === 'background') setAway(true);
         else if (now === 'active') setAway(false);
      });
      return () => watch.remove();
   }, []);
   return on && away && !locked;
}

// The cover on iOS, which refuses a second window over the app while a panel is open: it is drawn last in the app and in each
// panel instead. Android opens the cover in a window of its own (`LockWatch`).
// VI: Tấm che trên iOS. iOS từ chối cửa sổ thứ hai trên app khi một bảng đang mở, nên tấm che được vẽ sau cùng trong app và
// VI: trong từng bảng. Android mở tấm che trong cửa sổ riêng (`LockWatch`).
export function Cover() {
   const { colors } = useColors();
   const away = useAway(AppState.currentState === 'background');
   if (!away || Platform.OS !== 'ios') return null;
   return (
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }]}>
         <Mark />
      </View>
   );
}

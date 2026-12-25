// The app lock (DTD-2045): after a while away, chats and terminals are gone from the screen until the phone's fingerprint,
// face or code says who it is, also when a notification opened the app. It guards the screens on this phone; what a paired
// computer accepts does not depend on it.
// VI: Khoá app (DTD-2045): sau một lúc rời đi, chat và terminal biến khỏi màn hình tới khi vân tay, khuôn mặt hoặc mã của máy
// VI: xác nhận, kể cả khi app được mở từ thông báo. Khoá này che các màn trên điện thoại; việc máy tính đã ghép đôi chấp nhận
// VI: gì không phụ thuộc vào nó.
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import { useEffect, useState } from 'react';
import { AppState, Image, Modal, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getState, setLocked, setSettings, toast, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { Button } from './ui';
import { t, w } from './words';

export const LOCK_AFTER = [
   [0, w('At once')],
   [1, w('1 minute')],
   [5, w('5 minutes')],
   [15, w('15 minutes')],
] as const;

let asking = false;
// When the phone last said it is the person: its own dialog may count as leaving the app. VI: Lần gần nhất máy xác nhận chính chủ: hộp thoại của máy có thể bị tính là rời app.
let proved = 0;
const enrolled = async () => (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;

// Asks the phone who is holding it. VI: Hỏi điện thoại xem ai đang cầm nó.
async function prove(promptMessage: string) {
   if (asking) return false;
   asking = true;
   try {
      const { success } = await LocalAuthentication.authenticateAsync({ promptMessage });
      if (success) {
         proved = Date.now();
         setLocked(false);
      }
      return success;
   } catch {
      return false;
   } finally {
      asking = false;
   }
}

export async function unlock() {
   // A phone that lost its own screen lock can prove nothing, and removing that lock took its code: the app opens.
   // VI: Điện thoại không còn khoá màn hình thì không xác nhận được gì, mà gỡ khoá đó đã phải nhập mã: app mở ra.
   if (!(await enrolled())) {
      await setSettings({ lock: { ...getState().settings.lock, on: false } });
      setLocked(false);
      toast(t('This phone has no screen lock any more, so the app lock is off.'));
      return;
   }
   await prove(t('Unlock Flowie AI'));
}

// Both ways need the person: nobody else may turn it off on a phone left open. VI: Bật hay tắt đều cần chính chủ: người khác không tắt được trên máy đang mở.
export async function turnLock(on: boolean) {
   if (!(await enrolled())) return toast(t('Set a screen lock in the phone’s settings first.'));
   if (await prove(on ? t('Lock Flowie AI') : t('Turn off the app lock'))) await setSettings({ lock: { ...getState().settings.lock, on } });
}

function Mark() {
   const { colors } = useColors();
   return (
      <View style={{ width: 88, height: 88, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
         <Image accessible={false} source={require('../assets/adaptive-icon-monochrome.png')} style={{ width: 176, height: 176, tintColor: colors.text }} />
      </View>
   );
}

// Shown in place of the screens, so nothing of them is left to read or type into.
// VI: Hiện thay cho các màn, nên không còn gì của chúng để đọc hay gõ vào.
export function LockScreen() {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   useEffect(() => {
      if (AppState.currentState === 'active') void unlock();
      // Coming back asks again, and so does an app still on its way to the front when it starts; a cancelled dialog does not.
      // VI: Quay lại app thì hỏi lại, app vừa mở mà chưa kịp hiện ra cũng vậy; bấm huỷ hộp thoại thì không.
      let away = AppState.currentState !== 'active';
      const front = AppState.addEventListener('change', (now) => {
         if (now === 'background') away = !asking;
         else if (now === 'active' && away) {
            away = false;
            void unlock();
         }
      });
      return () => front.remove();
   }, []);
   return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }}>
         <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 }}>
            <Mark />
            <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 20, lineHeight: 27, fontWeight: '700' }}>{t('Flowie AI is locked')}</Text>
            <Text style={{ color: colors.muted, fontSize: 16, lineHeight: 22, textAlign: 'center' }}>{t('Unlock to see your chats and computers.')}</Text>
         </View>
         <View style={{ paddingHorizontal: 16 }}>
            <Button wide variant="primary" label={t('Unlock')} onPress={() => void unlock()} />
         </View>
      </View>
   );
}

// Watches the app leave and come back while the lock is on. The cover hides the screens the moment the app leaves, so coming
// back never shows them before the lock does; screenshots and the recent apps show nothing.
// VI: Theo dõi lúc app rời đi và quay lại khi khoá đang bật. Tấm che giấu các màn ngay khi app rời đi, nên lúc quay lại chúng
// VI: không hiện ra trước khoá; ảnh chụp màn hình và danh sách app gần đây không thấy gì.
export function LockWatch() {
   const { colors } = useColors();
   const { on, after } = useStore((state) => state.settings.lock);
   const locked = useStore((state) => state.locked);
   const [covered, setCovered] = useState(false);
   useEffect(() => {
      if (!on) return;
      void ScreenCapture.preventScreenCaptureAsync('lock').catch(() => {});
      if (Platform.OS === 'ios') void ScreenCapture.enableAppSwitcherProtectionAsync().catch(() => {});
      let left: number | undefined;
      const watch = AppState.addEventListener('change', (now) => {
         if (now === 'background') {
            left ??= Date.now();
            setCovered(true);
         } else if (now === 'active') {
            // A clock set back counts as a long time. VI: Đồng hồ bị chỉnh lùi được tính là đã lâu.
            const away = left === undefined ? 0 : Date.now() - left;
            if (left !== undefined && proved < left && (away < 0 || away >= after * 60_000)) setLocked(true);
            left = undefined;
            setCovered(false);
         }
      });
      return () => {
         watch.remove();
         setCovered(false);
         void ScreenCapture.allowScreenCaptureAsync('lock').catch(() => {});
         if (Platform.OS === 'ios') void ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => {});
      };
   }, [on, after]);
   if (!covered || locked) return null;
   return (
      <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>
         <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
            <Mark />
         </View>
      </Modal>
   );
}

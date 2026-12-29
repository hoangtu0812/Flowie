// The app lock (DTD-2045): after a while away, chats and terminals are gone from the screen until the phone's fingerprint,
// face or code says who it is, also when a notification opened the app. It guards the screens on this phone; what a paired
// computer accepts does not depend on it.
// VI: Khoá app (DTD-2045): sau một lúc rời đi, chat và terminal biến khỏi màn hình tới khi vân tay, khuôn mặt hoặc mã của máy
// VI: xác nhận, kể cả khi app được mở từ thông báo. Khoá này che các màn trên điện thoại; việc máy tính đã ghép đôi chấp nhận
// VI: gì không phụ thuộc vào nó.
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import { useEffect, useState } from 'react';
import { AppState, Image, Modal, PixelRatio, Platform, Settings, View } from 'react-native';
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

// Android may destroy the screens and draw the app anew while its process lives on: to save memory, after a change of text size,
// or when it is opened again with its task cleared. When the app was left is therefore kept here, outside the screens.
// VI: Android có thể huỷ các màn rồi vẽ lại app trong khi tiến trình vẫn sống: để tiết kiệm bộ nhớ, sau khi đổi cỡ chữ, hoặc khi app
// VI: được mở lại với task đã xoá. Vì vậy lúc rời app được giữ ở đây, ngoài các màn.
let left: number | undefined;
// How many times the app was drawn. VI: App đã được vẽ bao nhiêu lần.
let drawn = 0;
// The drawing of the app that asks now, 0 for none. VI: Lần vẽ app đang hỏi, 0 là không hỏi.
let asking = 0;
// Whether the phone said it is the person since the app was left: its own dialog may count as leaving. VI: Từ lúc rời app, máy đã xác nhận chính chủ chưa: hộp thoại của máy có thể bị tính là rời app.
let proved = false;
// Another text size draws an app in front anew, which passes for leaving it. The new size is known only once the app
// is in front, so the lock closes as the app is drawn and opens again when the size did change and the app was away no longer
// than this. VI: Đổi cỡ chữ khiến app đang ở phía trước được vẽ lại, và bị tính là rời app. Chỉ biết cỡ mới khi app
// VI: đã ở phía trước, nên khoá đóng lúc app được vẽ rồi mở lại nếu đúng là cỡ đã đổi và app rời đi không quá mức này.
const REDRAW_MS = 2000;
let sizeThen = PixelRatio.getFontScale();
let closedByDrawing = false;

const away = () => Date.now() - left!;
function lockIfLate() {
   const { settings, locked } = getState();
   if (!settings.lock.on || locked || left === undefined || proved) return;
   // A clock set back counts as a long time. VI: Đồng hồ bị chỉnh lùi được tính là đã lâu.
   if (away() < 0 || away() >= settings.lock.after * 60_000) setLocked(true);
}

// Called as the app is drawn, before anything of it shows: a screen drawn anew must not show a chat before the lock does.
// VI: Gọi khi app được vẽ, trước khi có gì hiện ra: màn được vẽ lại không được hiện chat trước khoá.
export function drawnAnew() {
   drawn += 1;
   const open = !getState().locked;
   lockIfLate();
   closedByDrawing = open && !!getState().locked;
}

AppState.addEventListener('change', (now) => {
   if (now === 'background') {
      if (left === undefined) proved = false;
      left ??= Date.now();
      sizeThen = PixelRatio.getFontScale();
   } else if (now === 'active') {
      if (closedByDrawing && left !== undefined && PixelRatio.getFontScale() !== sizeThen && away() >= 0 && away() < REDRAW_MS) setLocked(false);
      else lockIfLate();
      closedByDrawing = false;
      left = undefined;
   }
});

const enrolled = async () => (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;

// Asks the phone who is holding it. VI: Hỏi điện thoại xem ai đang cầm nó.
async function prove(promptMessage: string) {
   if (asking === drawn) return false;
   // A question left by screens that are gone never gets its answer. VI: Câu hỏi của các màn đã mất không bao giờ nhận được câu trả lời.
   const lost = !!asking;
   const mine = (asking = drawn);
   try {
      if (lost) await LocalAuthentication.cancelAuthenticate();
      const { success } = await LocalAuthentication.authenticateAsync({ promptMessage });
      if (success) {
         proved = true;
         setLocked(false);
      }
      return success;
   } catch {
      return false;
   } finally {
      if (asking === mine) asking = 0;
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
            // The lock may just have opened by itself. VI: Khoá có thể vừa tự mở.
            if (getState().locked) void unlock();
         }
      });
      return () => front.remove();
   }, []);
   return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }}>
         <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 }}>
            <Mark />
            <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 17, lineHeight: 27, fontWeight: '700' }}>{t('Flowie AI is locked')}</Text>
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
   const on = useStore((state) => state.settings.lock.on);
   const locked = useStore((state) => state.locked);
   const [covered, setCovered] = useState(left !== undefined);
   useEffect(() => {
      if (!on) return;
      if (!Settings.get('trialNoCap')) void ScreenCapture.preventScreenCaptureAsync('lock').catch(() => {});
      if (Platform.OS === 'ios') void ScreenCapture.enableAppSwitcherProtectionAsync().catch(() => {});
      const watch = AppState.addEventListener('change', (now) => {
         if (now === 'background') setCovered(true);
         else if (now === 'active') setCovered(false);
      });
      return () => {
         watch.remove();
         setCovered(false);
         void ScreenCapture.allowScreenCaptureAsync('lock').catch(() => {});
         if (Platform.OS === 'ios') void ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => {});
      };
   }, [on]);
   if (!on || !covered || locked) return null;
   return (
      <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>
         <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
            <Mark />
         </View>
      </Modal>
   );
}

// The way in and out of Chat between people on a phone (DTD-2336), after the approved mockup: what stands there until the person is signed in, and the face in
// the corner of the list with the account and the way to sign out. The password is typed on the page of the phone's browser, never in this app.
// VI: Lối vào và ra của Chat giữa người với người trên điện thoại (DTD-2336), theo bản mẫu đã duyệt: phần hiện ra cho tới khi người dùng đăng nhập, và khuôn
// VI: mặt ở góc danh sách với tài khoản và nút đăng xuất. Mật khẩu được gõ trên trang của trình duyệt trong máy, không bao giờ trong app này.
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, ScrollView, View } from 'react-native';
import { say } from './flows';
import { panelsGone } from './overlay';
import { unsentIn, usePeople } from './people.generated';
import { showProblem } from './people-calls';
import { Face } from './people-face';
import { useHere } from './people-group';
import { cancel, connect, Problem, reopen, signOut } from './people-server';
import { Pressable } from './press';
import { question } from './question';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { Button, Group, Icon, Sheet, SheetRow } from './ui';
import { many, t } from './words';

const FACES = require('./art/faces.png');
const MIDDLE = { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 12, width: '100%', maxWidth: 460, alignSelf: 'center', paddingHorizontal: 28, paddingTop: 16, paddingBottom: 40 } as const;

// In place of the list or of a chat while nobody is signed in or the server is not there. VI: Thay chỗ danh sách hoặc khung chat khi chưa ai đăng nhập hoặc chưa tới được máy chủ.
export function NotOpen() {
   const stage = usePeople(({ state }) => state.stage);
   return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={MIDDLE}>{stage === 'off' ? <SignedOut /> : <Waiting stage={stage} />}</ScrollView>;
}

const Said = ({ children, title, alert }: { children: ReactNode; title?: boolean; alert?: boolean }) => {
   const { colors } = useColors();
   return <Text prose accessibilityRole={title ? 'header' : undefined} accessibilityLiveRegion={alert ? 'polite' : undefined} style={{ textAlign: 'center', fontSize: title ? 17 : 14, lineHeight: title ? 24 : 21, fontWeight: title ? '600' : '400', color: alert ? colors.error : title ? colors.text : colors.muted }}>{children}</Text>;
};

function SignedOut() {
   const { colors } = useColors();
   const { address, ended, wrong: why } = usePeople(({ state }) => state);
   const [typed, setTyped] = useState(address);
   const [busy, setBusy] = useState(false);
   const here = useHere();
   const [wrong, setWrong] = useState(why && say(why));
   // It may be told a little later, as when the browser comes back. VI: Có thể được báo muộn hơn một chút, như khi trình duyệt quay về.
   useEffect(() => void (why && setWrong(say(why))), [why]);
   useEffect(() => void (address && setTyped(address)), [address]);
   const go = () => {
      if (busy || !typed.trim()) return;
      setBusy(true);
      setWrong(undefined);
      void connect(typed, () => here.drawn).catch((cause) => (cause instanceof Problem ? setWrong(say(cause)) : showProblem(cause))).finally(() => setBusy(false));
   };
   return (
      <>
         <Image accessible={false} source={FACES} style={{ width: 156, height: 60 }} />
         <Said title>{t('Sign in to Flowie to chat')}</Said>
         {ended && <Said>{t('Your session has ended. Sign in again to go on.')}</Said>}
         <Said>{t('Chat talks to the Flowie server. It works even when your computer is off.')}</Said>
         <TextInput
            prose
            accessibilityLabel={t('Server')}
            placeholder={'https://'}
            placeholderTextColor={colors.muted}
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={go}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            style={{ alignSelf: 'stretch', minHeight: 46, marginTop: 6, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: wrong ? colors.error : colors.border, backgroundColor: colors.card, fontSize: 16, color: colors.text }}
         />
         {!!wrong && <Said alert>{wrong}</Said>}
         <Button variant="primary" wide label={t('Sign in with the browser')} busy={busy} disabled={busy || !typed.trim()} onPress={go} style={{ alignSelf: 'stretch' }} />
      </>
   );
}

function Waiting({ stage }: { stage: string }) {
   const { colors } = useColors();
   const email = usePeople(({ state }) => state.me?.email);
   if (stage === 'failed')
      return (
         <>
            <Icon name="WifiOff" size={24} color={colors.muted} />
            <Said title>{t('Could not reach the Flowie server.')}</Said>
            <Said>{t('Check your network or VPN. The app tries again by itself.')}</Said>
            <Button label={t('Try again')} onPress={reopen} />
            <Button label={t('Sign out')} onPress={askSignOut} />
         </>
      );
   if (stage === 'empty')
      return (
         <>
            <Icon name="CircleAlert" size={24} color={colors.muted} />
            <Said title>{t('Your account is in no workspace.')}</Said>
            <Said>{[email, t('Ask your Flowie administrator.')].filter(Boolean).join('\n')}</Said>
            <Button label={t('Sign out')} onPress={askSignOut} />
         </>
      );
   return (
      <>
         <ActivityIndicator color={colors.muted} />
         {stage === 'signing' && (
            <>
               <Said title>{t('Sign in in the browser that opened')}</Said>
               <Said>{t('It is the sign-in page of your Flowie server. This app never sees your password.')}</Said>
               <Button label={t('Cancel')} onPress={cancel} />
            </>
         )}
      </>
   );
}

// What is not sent would be lost, so that is said first. VI: Những gì chưa gửi sẽ mất, nên phải nói trước.
function askSignOut() {
   const left = unsentIn(usePeople.getState());
   question(t('Sign out of Chat?'), left ? t('{0} not sent yet will be deleted from this phone.', many(left, 'message')) : t('The chats are removed from this phone. They stay on the server.'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Sign out'), style: 'destructive', onPress: () => void signOut() },
   ]);
}

// The person's own face in the corner of the list. VI: Khuôn mặt của chính người dùng ở góc danh sách.
export function OwnFace() {
   const me = usePeople(({ state }) => state.me);
   const online = usePeople(({ state }) => state.online);
   const address = usePeople(({ state }) => state.address);
   const { colors } = useColors();
   const [open, setOpen] = useState(false);
   if (!me) return null;
   return (
      <>
         <Pressable accessibilityRole="button" accessibilityLabel={t('Your account, {0}', me.name)} hitSlop={6} onPress={() => setOpen(true)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Face name={me.name} size={32} online={online} /></Pressable>
         <Sheet title={t('Your account')} open={open} close={() => setOpen(false)}>
            <View style={{ gap: 12 }}>
               <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 }}>
                  <Face name={me.name} size={44} />
                  <View style={{ flex: 1 }}>
                     <Text prose numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>{me.name}</Text>
                     {!!me.email && <Text prose numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{me.email}</Text>}
                     <Text prose numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{address.replace(/^https?:\/\//, '')}</Text>
                  </View>
               </View>
               <Group><SheetRow icon={<Icon name="LogOut" color={colors.error} />} label={t('Sign out')} ink={colors.error} onPress={() => (setOpen(false), void panelsGone().then(askSignOut))} /></Group>
            </View>
         </Sheet>
      </>
   );
}

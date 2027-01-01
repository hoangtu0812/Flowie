// What is done with one message between people (DTD-2336), after the approved mockup: held, it opens a sheet with reactions, a reply, copying, and for one's
// own message changing and deleting it. What each of them does is Desktop's own rule (people.generated.ts).
// VI: Những việc làm với một tin giữa người với người (DTD-2336), theo bản mẫu đã duyệt: giữ tin thì mở bảng có cảm xúc, trả lời, sao chép, và với tin của
// VI: mình thì sửa và xoá. Mỗi việc làm gì là đúng luật của Desktop (people.generated.ts).
import * as Clipboard from 'expo-clipboard';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { panelsGone } from './overlay';
import { briefOf, copyLink, editMessage, react, removeMessage, setDraft, whyNot } from './people.generated';
import { quoteOf, type Message } from './people-text.generated';
import { Pressable } from './press';
import { question } from './question';
import { navigate, toast } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AnswerInput, Button, Group, Icon, IconButton, Sheet, SheetRow, type IconName } from './ui';
import { t } from './words';

export const HOLD_MS = 350;
const REACTIONS = ['👍', '❤️', '✅', '🎉', '👀', '🙏'];

// Opens the sheet of a message. VI: Mở bảng của một tin.
export const Held = createContext<(id: string) => void>(() => {});
// For what a screen reader stops at in a message, since it cannot hold. VI: Cho phần mà trình đọc màn hình dừng lại trong một tin, vì nó không giữ tin được.
export function useHeld(id?: string) {
   const open = useContext(Held);
   return id ? { accessibilityActions: [{ name: 'more', label: t('Message actions') }], onAccessibilityAction: () => open(id) } : undefined;
}

// What is pressed inside a message takes the touch from it, so it is held the same way. VI: Phần bấm được bên trong tin giữ lấy cú chạm, nên cũng phải nhận việc giữ lâu.
export function useHoldOn(id?: string) {
   const open = useContext(Held);
   return id ? () => open(id) : undefined;
}

// `answer`: a reply was chosen, so the box is to be written in. VI: `answer`: đã chọn trả lời, nên đưa con trỏ vào ô soạn.
export function MessageSheet({ message, draw, me, readOnly, gone, close, answer }: { message?: Message; draw: (one: Message, lit: boolean) => ReactNode; me?: string; readOnly: boolean; gone: boolean; close: () => void; answer: () => void }) {
   const { colors } = useColors();
   const { height } = useWindowDimensions();
   const [editing, setEditing] = useState(false);
   // It stays drawn while the sheet goes down. VI: Vẫn được vẽ trong lúc bảng trượt xuống.
   const [shown, setShown] = useState(message);
   const [held, setHeld] = useState(message?.id);
   // While it is drawn, so the box of the last one is never there for the next. VI: Làm ngay trong lúc vẽ, để ô sửa của tin trước không hiện ra ở tin sau.
   if (message?.id !== held) {
      setHeld(message?.id);
      if (message) {
         setShown(message);
         setEditing(false);
      }
   }
   // A change on its way to the server keeps the sheet: its words would be lost if it is refused. VI: Đang lưu thì bảng ở lại: nếu bị từ chối, chữ vừa sửa sẽ mất.
   const saving = useRef(false);
   const one = message ?? shown;
   if (!one) return null;
   const mine = one.author.id === me;
   // The message stands raised over the sheet, its first lines when it is long, and only to be seen. VI: Tin được nâng lên trên bảng, tin dài thì thấy các dòng đầu, và chỉ để nhìn.
   const raised = (lit: boolean) => (
      <View accessible accessibilityLabel={`${one.author.name}, ${briefOf(quoteOf(one))}`} pointerEvents="none" style={{ maxHeight: height * 0.3, overflow: 'hidden', paddingHorizontal: lit ? 12 : 4, paddingBottom: 10 }}>
         <View importantForAccessibility="no-hide-descendants">{draw(one, lit)}</View>
      </View>
   );
   const after = (act: () => void) => () => {
      close();
      // A box of the system, or the keyboard, comes only once the sheet is gone. VI: Hộp thoại hệ thống hoặc bàn phím chỉ hiện khi bảng đã đóng hẳn.
      void panelsGone().then(act);
   };
   const row = (icon: IconName, label: string, press: () => void, ink = colors.text) => <SheetRow icon={<Icon name={icon} color={ink} />} label={label} ink={ink} onPress={press} />;
   const ask = () =>
      question(t('Delete this message?'), t('Its text, files and reactions are removed from the server for good. Everyone will see “Message deleted.”'), [
         { text: t('Cancel'), style: 'cancel' },
         { text: t('Delete'), style: 'destructive', onPress: () => void removeMessage(one).catch(whyNot) },
      ]);
   return (
      <Sheet title={editing ? t('Edit message') : mine ? t('Your message') : one.author.name} open={!!message} above={editing ? undefined : raised} close={() => void (saving.current || close())}>
         {editing ? <Edit message={one} saving={saving} done={close} /> : (
            <View style={{ gap: 12 }}>
               {!readOnly && (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                     {REACTIONS.map((emoji) => {
                        const on = one.reactions.some((given) => given.emoji === emoji && given.reacted);
                        return (
                           <Pressable key={emoji} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={on ? t('Take back {0}', emoji) : t('React with {0}', emoji)} onPress={() => (close(), react(one, emoji))} style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: on ? colors.link : 'transparent', backgroundColor: pressed ? colors.border : colors.subtle })}>
                              <Text prose allowFontScaling={false} style={{ fontSize: 22 /* off the scale: an emoji to press */, lineHeight: 28 }}>{emoji}</Text>
                           </Pressable>
                        );
                     })}
                  </View>
               )}
               <Group>
                  {!gone && row('Reply', t('Reply'), after(() => (setDraft(one.conversationId, { replyTo: one }), answer())))}
                  {!readOnly && row('SquareKanban', t('Create task'), after(() => navigate({ name: 'people-task', messageId: one.id })))}
                  {!!one.content && row('Copy', t('Copy text'), () => (close(), void Clipboard.setStringAsync(one.content).then(() => toast(t('Copied')), whyNot)))}
                  {row('Link', t('Copy link to message'), () => (close(), copyLink(one)))}
               </Group>
               {mine && (
                  <Group>
                     {!!one.content && !readOnly && row('Pencil', t('Edit'), () => setEditing(true))}
                     {row('Trash2', t('Delete'), after(ask), colors.error)}
                  </Group>
               )}
            </View>
         )}
      </Sheet>
   );
}

function Edit({ message, saving, done }: { message: Message; saving: { current: boolean }; done: () => void }) {
   const { colors } = useColors();
   const [text, setText] = useState(message.content);
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useState('');
   const ready = !busy && !!(text.trim() || message.attachments.length);
   // The page may be left all the same, as when a notice opens another one. VI: Trang vẫn có thể bị rời đi, ví dụ khi một thông báo mở trang khác.
   const here = useRef(true);
   useEffect(() => () => void (here.current = saving.current = false), []);
   const save = () => {
      if (!ready) return;
      if (text.trim() === message.content) return done();
      setBusy((saving.current = true));
      setWrong('');
      void editMessage(message, text, []).then(
         () => {
            saving.current = false;
            if (here.current) done();
         },
         (cause: Error) => {
            saving.current = false;
            if (!here.current) return whyNot(cause);
            setWrong(cause.message || t('The server did not answer. Try again later.'));
            setBusy(false);
         }
      );
   };
   return (
      <View style={{ gap: 12 }}>
         <AnswerInput prose autoFocus multiline accessibilityLabel={t('Edit message')} value={text} onChangeText={setText} send={save} maxLength={10_000} style={{ minHeight: 88, maxHeight: 220, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, fontSize: 16, lineHeight: 22, color: colors.text, textAlignVertical: 'top' }} />
         {!!wrong && <Text prose accessibilityLiveRegion="polite" style={{ fontSize: 13, lineHeight: 18, color: colors.error }}>{wrong}</Text>}
         <Button label={t('Save')} busy={busy} disabled={!ready} onPress={save} />
      </View>
   );
}

// Above the box: what is being answered. VI: Phía trên ô soạn: tin đang được trả lời.
export function Replying({ to, me }: { to: Message; me?: string }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 8 }}>
         <Icon name="Reply" size={16} color={colors.link} />
         <View accessible style={{ flex: 1, paddingVertical: 4 }}>
            <Text prose numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.text }}>{to.author.id === me ? t('Replying to yourself') : t('Replying to {0}', to.author.name)}</Text>
            <Text prose numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{briefOf(quoteOf(to))}</Text>
         </View>
         <IconButton quiet name="X" size={16} label={t('Cancel reply')} onPress={() => setDraft(to.conversationId, { replyTo: undefined })} />
      </View>
   );
}

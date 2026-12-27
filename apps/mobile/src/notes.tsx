// The notes on a worktree's changes (DTD-2172): kept with the drafts, so leaving the screen or the app does not lose them, and sent to one
// chat in one message. VI: Các ghi chú trên thay đổi của một worktree (DTD-2172): lưu cùng các bản nháp nên rời màn hay rời app không mất, và
// VI: gửi tới một chat trong một tin.
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { notesFrom, notesText, putNote, type Note } from './diff';
import { buzz } from './haptics';
import { call, changeDraft, toast, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AGENT_NAMES, Button, IconButton, Sheet } from './ui';
import { many, t } from './words';

export function useNotes(hostId: string, worktreeId: string) {
   const id = `notes:${worktreeId}`;
   const text = useStore((state) => state.drafts[`${hostId}:${id}`]?.text);
   const notes = useMemo(() => notesFrom(text), [text]);
   const change = (by: (now: Note[]) => Note[]) =>
      changeDraft(hostId, id, (now) => {
         const next = by(notesFrom(now.text));
         return { text: next.length ? JSON.stringify(next) : '' };
      });
   return { notes, put: (note: Note) => change((now) => putNote(now, note)), drop: (gone: Note[]) => change((now) => gone.reduce((left, one) => putNote(left, { ...one, text: '' }), now)) };
}

export function NotesBar({ hostId, worktreeId, chatId }: { hostId: string; worktreeId: string; chatId?: string }) {
   const { colors } = useColors();
   const { notes, drop } = useNotes(hostId, worktreeId);
   const tree = useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));
   const online = useStore((state) => state.status[hostId] === 'online');
   const [open, setOpen] = useState(false);
   const [busy, setBusy] = useState(false);
   // The chat this was opened from, else the worktree's first. VI: Chat đã mở màn này, nếu không thì chat đầu tiên của worktree.
   const chats = tree?.tabs.filter(({ kind, chatId: id }) => kind === 'chat' && id) ?? [];
   const chat = chats.find((one) => one.chatId === chatId) ?? chats[0];
   if (!notes.length) return null;
   const send = async () => {
      buzz();
      setBusy(true);
      try {
         await call(hostId, 'chat.open', chat!.chatId, worktreeId, chat!.agent ?? 'claude');
         await call(hostId, 'chat.message', chat!.chatId, notesText(notes));
         drop(notes);
         setOpen(false);
         toast(t('{0} sent to the agent', many(notes.length, 'note')));
      } catch (cause) {
         toast(t('Notes not sent: {0}', (cause as Error).message));
      } finally {
         setBusy(false);
      }
   };
   return (
      <View style={{ paddingHorizontal: 12, paddingTop: 8 }}>
         <Button wide variant="primary" label={t('Send {0} to the agent', many(notes.length, 'note'))} onPress={() => setOpen(true)} />
         <Sheet
            title={many(notes.length, 'note')}
            open={open}
            close={() => setOpen(false)}
            footer={
               <View style={{ gap: 8, paddingHorizontal: 16, paddingTop: 12 }}>
                  <Text style={{ fontSize: 14, lineHeight: 19, color: colors.muted }}>
                     {chat ? t('Goes to “{0}” as one message.', chat.label || AGENT_NAMES[chat.agent ?? ''] || t('Chat')) : t('Open a chat in this worktree first.')}
                  </Text>
                  <Button wide variant="primary" label={t('Send')} busy={busy} disabled={!chat || !online} onPress={() => void send()} />
               </View>
            }
         >
            {notes.map((note) => (
               <View key={`${note.path}${note.del}${note.at}${note.line}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingLeft: 16, paddingRight: 8 }}>
                  <View style={{ flex: 1 }}>
                     <Text numberOfLines={1} ellipsizeMode="head" style={{ fontSize: 13, lineHeight: 18, color: note.del ? colors.removed : colors.muted }}>{`${note.path}:${note.at}${note.del ? ` (${t('removed')})` : ''}`}</Text>
                     <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{note.text}</Text>
                  </View>
                  <IconButton name="X" label={t('Remove this note')} disabled={busy} onPress={() => drop([note])} />
               </View>
            ))}
         </Sheet>
      </View>
   );
}

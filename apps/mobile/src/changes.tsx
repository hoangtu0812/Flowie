// A worktree's changes on the phone (DTD-2045): the staged and unstaged files, one file's diff with a note on a line for
// the agent, and a commit that always asks first. The computer does the Git work and keeps files that may hold secrets to
// itself; nothing is pushed or thrown away from here.
// VI: Thay đổi của một worktree trên điện thoại (DTD-2045): các file đã và chưa stage, diff của một file kèm ghi chú trên một
// VI: dòng cho agent, và commit luôn hỏi trước. Máy tính làm việc với Git và không gửi file có thể chứa bí mật; ở đây không
// VI: push và không bỏ thay đổi nào.
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { diffLines, noteText, type DiffLine } from './diff';
import type { PhoneChange, PhoneChanges } from './protocol';
import { back, call, hostName, isOld, navigate, toast, useStore, type Route } from './store';
import { MONO, STATE, useColors } from './theme';
import { AGENT_NAMES, Button, Empty, Group, Icon, IconButton, Screen, Section, Sheet, Skeleton } from './ui';

const files = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;
const nameOf = (path: string) => path.split('/').pop()!;
const useTree = (hostId: string, worktreeId: string) => useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));
const isTop = (route: (one: Route) => boolean) => useStore((state) => route(state.stack[state.stack.length - 1]));

// A file Git does not track yet has no counts. VI: File Git chưa theo dõi thì chưa có số dòng.
function Counts({ status, added, removed }: PhoneChange) {
   if (status === '?') return <Text style={{ color: STATE.done }}>New file</Text>;
   return (
      <>
         <Text style={{ color: STATE.done }}>+{added}</Text> <Text style={{ color: STATE.failed }}>−{removed}</Text>
      </>
   );
}

export function Changes({ hostId, worktreeId, chatId }: { hostId: string; worktreeId: string; chatId?: string }) {
   const { colors } = useColors();
   const tree = useTree(hostId, worktreeId);
   const online = useStore((state) => state.status[hostId] === 'online');
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const top = isTop((route) => route.name === 'changes');
   const [view, setView] = useState<PhoneChanges>();
   const [problem, setProblem] = useState('');
   const [busy, setBusy] = useState(false);
   const [message, setMessage] = useState('');
   const [asking, setAsking] = useState(false);
   const [done, setDone] = useState('');
   // Only the newest answer counts. VI: Chỉ câu trả lời mới nhất được tính.
   const turn = useRef(0);
   const run = async (method: string, ...args: unknown[]) => {
      const mine = ++turn.current;
      setBusy(true);
      try {
         const next = await call<PhoneChanges>(hostId, method, worktreeId, ...args);
         if (mine === turn.current) {
            setView(next);
            setProblem('');
         }
         return true;
      } catch (cause) {
         const why = isOld(cause) ? 'Update Flowie Desktop on this computer to see changes here.' : (cause as Error).message;
         if (method === 'mobile.changes') setProblem(why);
         else toast(why);
         return false;
      } finally {
         if (mine === turn.current) setBusy(false);
      }
   };
   useEffect(() => {
      if (top && online) void run('mobile.changes');
   }, [top, online]);
   const commit = async () => {
      setAsking(false);
      // `tree` is what is staged as shown here: the computer refuses when it is no longer that.
      // VI: `tree` là phần đã stage đúng như đang hiện: máy tính từ chối nếu nó không còn như vậy.
      if (await run('mobile.commit', message.trim(), view!.tree)) {
         setDone(message.trim().split('\n')[0]);
         setMessage('');
      } else void run('mobile.changes');
   };
   const staged = view?.staged.length ?? 0;
   const blocked = view?.hidden
      ? `${files(view.hidden)} that may hold secrets ${view.hidden === 1 ? 'is' : 'are'} staged. Commit on the computer.`
      : view?.more
        ? 'Too many changes to show here. Commit on the computer.'
        : '';
   const list = (title: string, all: PhoneChange[], on: boolean) =>
      !!all.length && (
         <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
               <View style={{ flex: 1 }}>
                  <Section>{`${title} ${all.length}`}</Section>
               </View>
               <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  hitSlop={12}
                  onPress={() => void run('mobile.stage', all.map(({ path }) => path), !on)}
               >
                  <Text style={{ paddingHorizontal: 4, fontSize: 15, lineHeight: 20, color: colors.link }}>{on ? 'Unstage all' : 'Stage all'}</Text>
               </Pressable>
            </View>
            <Group>
               {all.map((file, index) => {
                  const name = nameOf(file.path);
                  const folder = file.path.slice(0, -name.length - 1);
                  return (
                     <View key={file.path} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
                        <Pressable
                           android_ripple={{ color: colors.border }}
                           accessibilityRole="button"
                           accessibilityLabel={`${file.path}, ${file.status === '?' ? 'new file' : `${file.added} added, ${file.removed} removed`}`}
                           onPress={() => navigate({ name: 'diff', hostId, worktreeId, chatId, file, staged: on, place: `${index + 1} of ${all.length}` })}
                           style={{ flex: 1, minHeight: 58, justifyContent: 'center', paddingLeft: 16, paddingVertical: 8 }}
                        >
                           <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, color: colors.text, textDecorationLine: file.status === 'D' ? 'line-through' : 'none' }}>
                              {name}
                           </Text>
                           <Text numberOfLines={1} ellipsizeMode="head" style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>
                              {folder ? `${folder}  ` : ''}
                              <Counts {...file} />
                           </Text>
                        </Pressable>
                        <IconButton name={on ? 'Minus' : 'Plus'} label={`${on ? 'Unstage' : 'Stage'} ${file.path}`} disabled={busy} onPress={() => void run('mobile.stage', [file.path], !on)} />
                     </View>
                  );
               })}
            </Group>
         </View>
      );
   return (
      <Screen
         onBack={back}
         center
         title="Changes"
         subtitle={[tree?.repo, view?.branch || tree?.branch].filter(Boolean).join(' · ')}
         right={<IconButton name="RefreshCw" label="Refresh" disabled={!online} onPress={() => void run('mobile.changes')} />}
         footer={
            !!staged && (
               <View style={{ gap: 8, padding: 12 }}>
                  {!!blocked && <Text style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 19, color: colors.attention }}>{blocked}</Text>}
                  <TextInput
                     accessibilityLabel="Commit message"
                     placeholder="Commit message"
                     placeholderTextColor={colors.muted}
                     value={message}
                     onChangeText={setMessage}
                     multiline
                     style={{ maxHeight: 120, minHeight: 46, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, color: colors.text, backgroundColor: colors.subtle }}
                  />
                  <Button wide variant="primary" label={`Commit ${files(staged)}`} busy={busy} disabled={!online || !message.trim() || !!blocked} onPress={() => setAsking(true)} />
               </View>
            )
         }
      >
         <ScrollView
            contentContainerStyle={{ padding: 16, gap: 20 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => void run('mobile.changes')} />}
         >
            {!!done && (
               <Group>
                  <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16 }}>
                     <Icon name="Check" color={STATE.done} />
                     <Text numberOfLines={2} style={{ flex: 1, fontSize: 16, lineHeight: 21, color: colors.text }}>{`Committed “${done}”`}</Text>
                  </View>
               </Group>
            )}
            {!online && <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 15 }}>{`${hostName(host)} is offline.`}</Text>}
            {problem ? (
               <Empty title="Cannot show changes">{problem}</Empty>
            ) : view ? (
               <>
                  {list('Staged', view.staged, true)}
                  {list('Changes', view.unstaged, false)}
                  {!view.staged.length && !view.unstaged.length && <Empty title="No changes" />}
               </>
            ) : (
               online && <Skeleton />
            )}
         </ScrollView>
         <Sheet open={asking} close={() => setAsking(false)} title={`Commit ${files(staged)}?`}>
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <Text style={{ textAlign: 'center', fontSize: 15, lineHeight: 21, color: colors.muted }}>
                  {`On ${view?.branch || 'this worktree'}, on the computer ${hostName(host)}. Nothing is pushed.`}
               </Text>
               <Button wide variant="primary" label="Commit" onPress={() => void commit()} />
               <Button wide variant="secondary" label="Cancel" onPress={() => setAsking(false)} />
            </View>
         </Sheet>
      </Screen>
   );
}

export function Diff({ hostId, worktreeId, chatId, file, staged, place }: Omit<Extract<Route, { name: 'diff' }>, 'name'>) {
   const { colors, dark } = useColors();
   const tree = useTree(hostId, worktreeId);
   const online = useStore((state) => state.status[hostId] === 'online');
   const [lines, setLines] = useState<DiffLine[]>();
   const [problem, setProblem] = useState('');
   const [on, setOn] = useState<DiffLine>();
   const [open, setOpen] = useState(false);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [sent, setSent] = useState<{ at?: number; text: string }[]>([]);
   // The chat this was opened from, else the worktree's first. VI: Chat đã mở màn này, nếu không thì chat đầu tiên của worktree.
   const chats = tree?.tabs.filter(({ kind, chatId: id }) => kind === 'chat' && id) ?? [];
   const chat = chats.find((one) => one.chatId === chatId) ?? chats[0];
   useEffect(() => {
      if (!online) return;
      void call<string>(hostId, 'mobile.diff', worktreeId, file.path, staged).then(
         (text) => {
            setLines(diffLines(text));
            setProblem('');
         },
         (cause: Error) => setProblem(cause.message)
      );
   }, [online]);
   const stage = async () => {
      setBusy(true);
      try {
         await call(hostId, 'mobile.stage', worktreeId, [file.path], !staged);
         back();
      } catch (cause) {
         toast((cause as Error).message);
      } finally {
         setBusy(false);
      }
   };
   const send = async () => {
      setBusy(true);
      try {
         await call(hostId, 'chat.open', chat!.chatId, worktreeId, chat!.agent ?? 'claude');
         await call(hostId, 'chat.message', chat!.chatId, noteText(file.path, on!, note));
         setSent([...sent, { at: on!.at, text: note.trim() }]);
         setNote('');
         setOpen(false);
      } catch (cause) {
         toast(`Note not sent: ${(cause as Error).message}`);
      } finally {
         setBusy(false);
      }
   };
   const paint = { add: dark ? '#10b98126' : '#10b98122', del: dark ? '#eb575726' : '#eb57571f', same: undefined, hunk: colors.subtle, meta: undefined };
   return (
      <Screen
         onBack={back}
         center
         page
         title={nameOf(file.path)}
         subtitle={
            <Text style={{ textAlign: 'center', fontSize: 13, lineHeight: 18, color: colors.muted }}>
               <Counts {...file} /> · {place}
            </Text>
         }
         right={<IconButton name={staged ? 'Minus' : 'Plus'} label={staged ? 'Unstage this file' : 'Stage this file'} disabled={busy || !online} onPress={() => void stage()} />}
         footer={
            !!sent.length && (
               <ScrollView style={{ maxHeight: 180 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
                  {sent.map((one, index) => (
                     <View key={index} accessibilityLiveRegion="polite" style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 }}>
                        <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{`Line ${one.at} · sent to the agent`}</Text>
                        <Text style={{ fontSize: 15, lineHeight: 20, color: colors.text }}>{one.text}</Text>
                     </View>
                  ))}
               </ScrollView>
            )
         }
      >
         {problem ? (
            <Empty title="Cannot show this file">{problem}</Empty>
         ) : !lines ? (
            <Skeleton />
         ) : (
            <FlatList
               data={lines}
               keyExtractor={(_, index) => String(index)}
               ListEmptyComponent={<Empty title="No lines to show" />}
               renderItem={({ item }) => (
                  <Pressable
                     disabled={!item.at}
                     accessibilityRole={item.at ? 'button' : undefined}
                     accessibilityLabel={item.at ? `${item.kind === 'add' ? 'Added line' : item.kind === 'del' ? 'Removed line' : 'Line'} ${item.at}: ${item.text}` : undefined}
                     accessibilityHint={item.at ? 'Writes a note for the agent' : undefined}
                     android_ripple={{ color: colors.border }}
                     onPress={() => {
                        setOn(item);
                        setOpen(true);
                     }}
                     style={{ flexDirection: 'row', paddingVertical: 3, paddingRight: 8, backgroundColor: open && item === on ? colors.border : paint[item.kind] }}
                  >
                     <Text style={{ width: 44, paddingRight: 8, textAlign: 'right', fontFamily: MONO, fontSize: 12, lineHeight: 18, color: colors.muted }}>{item.at ?? ''}</Text>
                     <Text style={{ flex: 1, fontFamily: MONO, fontSize: 12, lineHeight: 18, color: item.at ? colors.text : colors.muted }}>{item.text || ' '}</Text>
                  </Pressable>
               )}
            />
         )}
         <Sheet open={open} close={() => setOpen(false)} title={`Note on line ${on?.at ?? ''}`}>
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <TextInput
                  accessibilityLabel="Note"
                  placeholder="What should change here?"
                  placeholderTextColor={colors.muted}
                  value={note}
                  onChangeText={setNote}
                  multiline
                  style={{ minHeight: 84, maxHeight: 200, textAlignVertical: 'top', borderRadius: 14, padding: 14, fontSize: 16, color: colors.text, backgroundColor: colors.subtle }}
               />
               <Text style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 19, color: colors.muted }}>
                  {chat ? `Goes to “${chat.label || AGENT_NAMES[chat.agent ?? ''] || 'Chat'}” with this line.` : 'Open a chat in this worktree first.'}
               </Text>
               <Button wide variant="primary" label="Send to agent" busy={busy} disabled={!chat || !online || !note.trim()} onPress={() => void send()} />
            </View>
         </Sheet>
      </Screen>
   );
}

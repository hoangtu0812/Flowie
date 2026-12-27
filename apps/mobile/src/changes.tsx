// A worktree's changes on the phone (DTD-2045): the staged and unstaged files, one file's diff with a note on a line for
// the agent, and a commit that always asks first. The computer does the Git work and keeps files that may hold secrets to
// itself; nothing is pushed or thrown away from here. Beside them the commits of the branch, and what each changed (DTD-2057).
// VI: Thay đổi của một worktree trên điện thoại (DTD-2045): các file đã và chưa stage, diff của một file kèm ghi chú trên một
// VI: dòng cho agent, và commit luôn hỏi trước. Máy tính làm việc với Git và không gửi file có thể chứa bí mật; ở đây không
// VI: push và không bỏ thay đổi nào. Bên cạnh là các commit của nhánh, và mỗi commit đã đổi gì (DTD-2057).
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { diffLines, noteText, type DiffLine } from './diff';
import { problemText } from './places';
import type { PhoneChange, PhoneChanges, PhoneCommitDetails, PhoneCommits } from './protocol';
import { back, call, hostName, isOld, navigate, toast, turnTo, useStore, type Route } from './store';
import { Text, TextInput } from './text';
import { MONO, STATE, useColors } from './theme';
import { AGENT_NAMES, ago, Button, Dot, Empty, Group, Icon, IconButton, LineRow, Screen, Section, Sheet, Skeleton, Tabs, usePull } from './ui';
import { locale, many, t } from './words';

const files = (count: number) => many(count, 'file');
const nameOf = (path: string) => path.split('/').pop()!;
const useTree = (hostId: string, worktreeId: string) => useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));
const isTop = (route: (one: Route) => boolean) => useStore((state) => route(state.stack[state.stack.length - 1]));

// A file Git does not track yet has no counts. VI: File Git chưa theo dõi thì chưa có số dòng.
function Counts({ status, added, removed }: PhoneChange) {
   const { colors } = useColors();
   if (status === '?') return <Text style={{ color: colors.added }}>{t('New file')}</Text>;
   return (
      <>
         <Text style={{ color: colors.added }}>+{added}</Text> <Text style={{ color: colors.removed }}>−{removed}</Text>
      </>
   );
}

function FileRow({ file, onPress }: { file: PhoneChange; onPress: () => void }) {
   const { colors } = useColors();
   const name = nameOf(file.path);
   const folder = file.path.slice(0, -name.length - 1);
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityLabel={`${file.path}, ${file.status === '?' ? t('new file') : t('{0} added, {1} removed', file.added, file.removed)}`}
         onPress={onPress}
         style={{ flex: 1, minHeight: 58, justifyContent: 'center', paddingLeft: 16, paddingVertical: 8 }}
      >
         <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, color: colors.text, textDecorationLine: file.status === 'D' ? 'line-through' : 'none' }}>
            {name}
         </Text>
         <Text numberOfLines={1} ellipsizeMode="head" style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>
            {folder ? `${folder}  ` : ''}
            <Counts {...file} />
         </Text>
      </Pressable>
   );
}

export function Git({ hostId, worktreeId, chatId }: { hostId: string; worktreeId: string; chatId?: string }) {
   const { colors } = useColors();
   const tree = useTree(hostId, worktreeId);
   const online = useStore((state) => state.status[hostId] === 'online');
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const top = isTop((route) => route.name === 'changes');
   const [tab, setTab] = useState<'changes' | 'history'>('changes');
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
         const why = isOld(cause) ? t('Update Flowie Desktop on this computer to see changes here.') : problemText(cause);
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
   const pull = usePull(() => run('mobile.changes'));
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
      ? t('Staged files that may hold secrets: {0}. Commit on the computer.', view.hidden)
      : view?.more
        ? t('Too many changes to show here. Commit on the computer.')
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
                  <Text style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 20, color: colors.link }}>{on ? t('Unstage all') : t('Stage all')}</Text>
               </Pressable>
            </View>
            <Group>
               {all.map((file, index) => (
                  <View key={file.path} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
                     <FileRow file={file} onPress={() => navigate({ name: 'diff', hostId, worktreeId, chatId, file, staged: on, files: all })} />
                     <IconButton name={on ? 'Minus' : 'Plus'} label={`${on ? t('Unstage') : t('Stage')} ${file.path}`} disabled={busy} onPress={() => void run('mobile.stage', [file.path], !on)} />
                  </View>
               ))}
            </Group>
         </View>
      );
   return (
      <Screen
         subtitle={[tree?.repo, view?.branch || tree?.branch || tree?.name].filter(Boolean).join(' · ') || undefined}
         right={tab === 'changes' ? <IconButton name="RefreshCw" label={t('Refresh')} disabled={!online} onPress={() => void run('mobile.changes')} /> : undefined}
         footer={
            tab === 'changes' && !!staged && (
               <View style={{ gap: 8, padding: 12 }}>
                  {!!blocked && <Text style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 19, color: colors.attention }}>{blocked}</Text>}
                  <TextInput
                     accessibilityLabel={t('Commit message')}
                     placeholder={t('Commit message')}
                     placeholderTextColor={colors.muted}
                     value={message}
                     onChangeText={setMessage}
                     multiline
                     style={{ maxHeight: 120, minHeight: 46, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, color: colors.text, backgroundColor: colors.subtle }}
                  />
                  <Button wide variant="primary" label={t('Commit {0}', files(staged))} busy={busy} disabled={!online || !message.trim() || !!blocked} onPress={() => setAsking(true)} />
               </View>
            )
         }
      >
         <Tabs
            tabs={[
               ['changes', t('Changes'), 0],
               ['history', t('History'), 0],
            ]}
            chosen={tab}
            choose={setTab}
         />
         {tab === 'history' && <History hostId={hostId} worktreeId={worktreeId} online={online} />}
         <ScrollView
            style={{ display: tab === 'changes' ? 'flex' : 'none' }}
            contentContainerStyle={{ padding: 16, gap: 20 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={pull}
         >
            {!!done && (
               <Group>
                  <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16 }}>
                     <Icon name="Check" color={STATE.done} />
                     <Text numberOfLines={2} style={{ flex: 1, fontSize: 16, lineHeight: 21, color: colors.text }}>{t('Committed “{0}”', done)}</Text>
                  </View>
               </Group>
            )}
            {!online && <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 14 }}>{t('{0} is offline.', hostName(host))}</Text>}
            {problem ? (
               <Empty title={t('Cannot show changes')}>{problem}</Empty>
            ) : view ? (
               <>
                  {list(t('Staged'), view.staged, true)}
                  {list(t('Changes'), view.unstaged, false)}
                  {!view.staged.length && !view.unstaged.length && <Empty title={t('No changes')} />}
               </>
            ) : (
               online && <Skeleton />
            )}
         </ScrollView>
         <Sheet open={asking} close={() => setAsking(false)} title={t('Commit {0}?', files(staged))}>
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <Text style={{ textAlign: 'center', fontSize: 14, lineHeight: 21, color: colors.muted }}>
                  {t('On {0}, on the computer {1}. Nothing is pushed.', view?.branch || t('this worktree'), hostName(host))}
               </Text>
               <Button wide variant="primary" label={t('Commit')} onPress={() => void commit()} />
               <Button wide variant="secondary" label={t('Cancel')} onPress={() => setAsking(false)} />
            </View>
         </Sheet>
      </Screen>
   );
}

// The commits of the open branch, newest first; those a branch or a tag stands on have a full dot and its name.
// VI: Các commit của nhánh đang mở, mới nhất trước; commit có nhánh hay tag thì có chấm đậm và tên của chúng.
const PAGE = 50;
function History({ hostId, worktreeId, online }: { hostId: string; worktreeId: string; online: boolean }) {
   const { colors } = useColors();
   const [most, setMost] = useState(PAGE);
   const [read, setRead] = useState<PhoneCommits>();
   const [problem, setProblem] = useState('');
   const load = () =>
      call<PhoneCommits>(hostId, 'mobile.commits', worktreeId, most).then(
         (next) => {
            setRead(next);
            setProblem('');
         },
         (cause) => setProblem(isOld(cause) ? t('Update Flowie Desktop on this computer to see commits here.') : problemText(cause))
      );
   useEffect(() => {
      if (online) void load();
   }, [online, most]);
   const pull = usePull(load);
   if (problem) return <Empty title={t('Cannot show commits')}>{problem}</Empty>;
   if (!read) return <Skeleton />;
   return (
      <FlatList
         data={read.commits}
         keyExtractor={({ hash }) => hash}
         refreshControl={pull}
         ListEmptyComponent={<Empty title={t('No commits yet')} />}
         renderItem={({ item: { hash, subject, refs, author, at } }) => (
            <LineRow
               lead={<Dot color={refs.length ? colors.link : colors.border} size={10} />}
               title={subject || hash.slice(0, 9)}
               text={[...refs, author].join(' · ')}
               age={ago(at)}
               onPress={() => navigate({ name: 'commit', hostId, worktreeId, hash })}
            />
         )}
         ListFooterComponent={
            read.more && most < 2000 ? (
               <View style={{ padding: 16 }}>
                  <Button variant="secondary" label={t('Show older commits')} busy={read.commits.length < most} onPress={() => setMost(most * 2)} />
               </View>
            ) : undefined
         }
      />
   );
}

export function Commit({ hostId, worktreeId, hash }: { hostId: string; worktreeId: string; hash: string }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const [commit, setCommit] = useState<PhoneCommitDetails>();
   const [problem, setProblem] = useState('');
   useEffect(() => {
      if (!online || commit) return;
      void call<PhoneCommitDetails>(hostId, 'mobile.commitDetails', worktreeId, hash).then(
         (next) => {
            setCommit(next);
            setProblem('');
         },
         (cause) => setProblem(problemText(cause))
      );
   }, [online]);
   const [subject, ...rest] = (commit?.message ?? '').split('\n');
   const body = rest.join('\n').trim();
   return (
      <Screen>
         {problem ? (
            <Empty title={t('Cannot show this commit')}>{problem}</Empty>
         ) : !commit ? (
            <Skeleton />
         ) : (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
               <View style={{ gap: 6, paddingHorizontal: 4 }}>
                  <Text selectable style={{ fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text }}>{subject}</Text>
                  <Text style={{ fontSize: 14, lineHeight: 19, color: colors.muted }}>
                     {commit.author} · {new Date(commit.at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}
                  </Text>
                  {!!body && <Text selectable style={{ paddingTop: 4, fontSize: 14, lineHeight: 21, color: colors.text }}>{body}</Text>}
               </View>
               <View style={{ gap: 8 }}>
                  <Section>{files(commit.files.length + commit.hidden)}</Section>
                  {!!commit.files.length && (
                     <Group>
                        {commit.files.map((file, index) => (
                           <View key={file.path} style={{ borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
                              <FileRow file={file} onPress={() => navigate({ name: 'diff', hostId, worktreeId, file, staged: false, files: commit.files, commit: hash })} />
                           </View>
                        ))}
                     </Group>
                  )}
                  {!!commit.hidden && <Text style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 19, color: colors.muted }}>{t('Files that may hold secrets, not shown: {0}', commit.hidden)}</Text>}
                  {commit.more && <Text style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 19, color: colors.muted }}>{t('Only the first {0} are shown.', files(commit.files.length))}</Text>}
               </View>
            </ScrollView>
         )}
      </Screen>
   );
}

export function Diff(route: Extract<Route, { name: 'diff' }>) {
   const { hostId, worktreeId, chatId, file, staged, commit, files: all = [] } = route;
   const at = all.indexOf(file);
   const turn = (by: 1 | -1) => turnTo({ ...route, file: all[at + by] }, by);
   const { colors } = useColors();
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
      void (commit ? call<string>(hostId, 'mobile.commitDiff', worktreeId, commit, file.path) : call<string>(hostId, 'mobile.diff', worktreeId, file.path, staged)).then(
         (text) => {
            setLines(diffLines(text));
            setProblem('');
         },
         (cause) => setProblem(problemText(cause))
      );
   }, [online]);
   const stage = async () => {
      setBusy(true);
      try {
         await call(hostId, 'mobile.stage', worktreeId, [file.path], !staged);
         // On to the next file still in the list, or the one before the last. VI: Sang file kế tiếp còn trong danh sách, hoặc file trước nếu đây là file cuối.
         const rest = all.filter((one) => one !== file);
         if (rest.length) turnTo({ ...route, file: rest[at] ?? rest[at - 1], files: rest }, rest[at] ? 1 : -1);
         else back();
      } catch (cause) {
         toast(problemText(cause));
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
         toast(t('Note not sent: {0}', (cause as Error).message));
      } finally {
         setBusy(false);
      }
   };
   const paint = { add: colors.addedFill, del: colors.removedFill, same: undefined, hunk: colors.subtle, meta: undefined };
   return (
      <Screen
         page
         subtitle={
            // Opened as a tile of the desk, its counts are not known. VI: Mở như một ô của bàn thì chưa biết các số đếm.
            file.status ? (
               <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>
                  <Counts {...file} />
                  {all.length > 1 && ` · ${t('{0} of {1}', at + 1, all.length)}`}
               </Text>
            ) : undefined
         }
         footer={
            <>
            {!!sent.length && (
               <ScrollView style={{ maxHeight: 180 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
                  {sent.map((one, index) => (
                     <View key={index} accessibilityLiveRegion="polite" style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 }}>
                        <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('Line {0} · sent to the agent', one.at)}</Text>
                        <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{one.text}</Text>
                     </View>
                  ))}
               </ScrollView>
            )}
            {(all.length > 1 || !commit) && (
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8 }}>
                  {all.length > 1 && <IconButton name="ChevronLeft" label={t('Previous file')} disabled={busy || !all[at - 1]} onPress={() => turn(-1)} />}
                  <View style={{ flex: 1 }}>
                     {!commit && <Button wide variant="secondary" label={staged ? t('Unstage this file') : t('Stage this file')} busy={busy} disabled={!online} onPress={() => void stage()} />}
                  </View>
                  {all.length > 1 && <IconButton name="ChevronRight" label={t('Next file')} disabled={busy || !all[at + 1]} onPress={() => turn(1)} />}
               </View>
            )}
            </>
         }
      >
         {problem ? (
            <Empty title={t('Cannot show this file')}>{problem}</Empty>
         ) : !lines ? (
            <Skeleton />
         ) : (
            <FlatList
               data={lines}
               keyExtractor={(_, index) => String(index)}
               ListEmptyComponent={<Empty title={t('No lines to show')} />}
               renderItem={({ item }) => (
                  <Pressable
                     // A note is about the file as it is now, not as a commit had it. VI: Ghi chú là về file hiện tại, không phải file trong một commit.
                     disabled={!item.at || !!commit}
                     accessibilityRole={item.at && !commit ? 'button' : undefined}
                     accessibilityLabel={item.at ? `${item.kind === 'add' ? t('Added line') : item.kind === 'del' ? t('Removed line') : t('Line')} ${item.at}: ${item.text}` : undefined}
                     accessibilityHint={item.at && !commit ? t('Writes a note for the agent') : undefined}
                     android_ripple={{ color: colors.border }}
                     onPress={() => {
                        setOn(item);
                        setOpen(true);
                     }}
                     style={{ flexDirection: 'row', paddingVertical: 3, paddingRight: 8, backgroundColor: open && item === on ? colors.border : paint[item.kind] }}
                  >
                     <Text style={{ width: 44, paddingRight: 8, textAlign: 'right', fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.muted }}>{item.at ?? ''}</Text>
                     <Text style={{ flex: 1, fontFamily: MONO, fontSize: 13, lineHeight: 19, color: item.at ? colors.text : colors.muted }}>{item.text || ' '}</Text>
                  </Pressable>
               )}
            />
         )}
         <Sheet open={open} close={() => setOpen(false)} title={t('Note on line {0}', on?.at ?? '')}>
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <TextInput
                  accessibilityLabel={t('Note')}
                  placeholder={t('What should change here?')}
                  placeholderTextColor={colors.muted}
                  value={note}
                  onChangeText={setNote}
                  multiline
                  style={{ minHeight: 84, maxHeight: 200, textAlignVertical: 'top', borderRadius: 12, padding: 14, fontSize: 16, color: colors.text, backgroundColor: colors.subtle }}
               />
               <Text style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 19, color: colors.muted }}>
                  {chat ? t('Goes to “{0}” with this line.', chat.label || AGENT_NAMES[chat.agent ?? ''] || t('Chat')) : t('Open a chat in this worktree first.')}
               </Text>
               <Button wide variant="primary" label={t('Send to agent')} busy={busy} disabled={!chat || !online || !note.trim()} onPress={() => void send()} />
            </View>
         </Sheet>
      </Screen>
   );
}

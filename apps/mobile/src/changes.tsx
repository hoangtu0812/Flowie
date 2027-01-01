// A worktree's changes on the phone (DTD-2045): the staged and unstaged files, one file's diff with a note on a line for
// the agent, and a commit, push or pull (DTD-2168); a commit and a push always ask first. The computer does the Git work and keeps
// files that may hold secrets to itself; nothing is thrown away from here. Beside them the commits of the branch, and what each changed (DTD-2057).
// VI: Thay đổi của một worktree trên điện thoại (DTD-2045): các file đã và chưa stage, diff của một file kèm ghi chú trên một
// VI: dòng cho agent, và commit, push hay pull (DTD-2168); commit và push luôn hỏi trước. Máy tính làm việc với Git và không gửi file
// VI: có thể chứa bí mật; ở đây không bỏ thay đổi nào. Bên cạnh là các commit của nhánh, và mỗi commit đã đổi gì (DTD-2057).
import { useContext, useEffect, useRef, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { codeOf, Inked } from './code';
import { diffLines, findNote, laneAt, LANES, noteOn, type DiffLine } from './diff';
import { Covered } from './motion';
import { NotesBar, useNotes } from './notes';
import { problemText } from './places';
import { Pressable } from './press';
import { PullRequest } from './pull-request';
import type { PhoneChange, PhoneChanges, PhoneCode, PhoneCommit, PhoneCommitDetails, PhoneCommits, PhoneJobChanges } from './protocol';
import { back, call, hostName, isOld, navigate, toast, turnTo, useSide, useStore, type Route } from './store';
import { Text, TextInput } from './text';
import { MONO, STATE, useColors } from './theme';
import { AGENT_NAMES, ago, Button, Dot, Empty, Group, Here, Icon, IconButton, LineRow, Screen, Section, Sheet, Skeleton, Tabs, useOpened, usePull } from './ui';
import { locale, many, t } from './words';

const files = (count: number) => many(count, 'file');
const nameOf = (path: string) => path.split('/').pop()!;
const useTree = (hostId: string, worktreeId: string) => useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));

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

export function Git({ hostId, worktreeId, chatId, first }: { hostId: string; worktreeId: string; chatId?: string; first?: 'pr' }) {
   const side = useSide();
   const { colors } = useColors();
   const tree = useTree(hostId, worktreeId);
   const online = useStore((state) => state.status[hostId] === 'online');
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const covered = useContext(Covered);
   const opened = useOpened();
   const shown = opened[opened.length - 1];
   const [tab, setTab] = useState<'changes' | 'history' | 'pr'>(first ?? 'changes');
   const [view, setView] = useState<PhoneChanges>();
   const [problem, setProblem] = useState('');
   const [busy, setBusy] = useState(false);
   const [message, setMessage] = useState('');
   const git = useStore((state) => state.homes[hostId]?.git);
   const [asking, setAsking] = useState<'commit' | 'push'>();
   const [done, setDone] = useState('');
   // Why the computer or the remote said no to a push or a pull, kept in view. VI: Vì sao máy tính hoặc remote từ chối push hay pull, giữ lại để đọc.
   const [refusal, setRefusal] = useState('');
   const [doing, setDoing] = useState<'push' | 'pull' | 'write'>();
   // Only the newest answer counts. VI: Chỉ câu trả lời mới nhất được tính.
   const turn = useRef(0);
   const run = async (method: string, ...args: unknown[]) => {
      const mine = ++turn.current;
      setBusy(true);
      try {
         const next = await call<PhoneChanges>(hostId, method, worktreeId, ...args);
         if (mine === turn.current) {
            setView((was) => ({ writer: was?.writer, ...next }));
            setProblem('');
         }
         return true;
      } catch (cause) {
         const why = isOld(cause) ? t('Update Flowie Desktop on this computer to see changes here.') : problemText(cause);
         if (method === 'mobile.changes') setProblem(why);
         else if (method === 'mobile.push' || method === 'mobile.pull') setRefusal(why);
         else toast(why);
         return false;
      } finally {
         if (mine === turn.current) setBusy(false);
      }
   };
   useEffect(() => {
      if (!covered && online) void run('mobile.changes');
      // A file opened beside the list may have been staged there. VI: File mở bên cạnh danh sách có thể vừa được stage ở đó.
   }, [covered, online, shown]);
   // Asked by hand, the computer looks at the remote first. VI: Người dùng tự làm mới thì máy tính hỏi remote trước.
   const reload = () => run('mobile.changes', true);
   const pull = usePull(reload);
   const commit = async () => {
      setAsking(undefined);
      // `tree` is what is staged as shown here: the computer refuses when it is no longer that.
      // VI: `tree` là phần đã stage đúng như đang hiện: máy tính từ chối nếu nó không còn như vậy.
      if (await run('mobile.commit', message.trim(), view!.tree)) {
         setDone(t('Committed “{0}”', message.trim().split('\n')[0]));
         setMessage('');
      } else void run('mobile.changes');
   };
   const ahead = view?.ahead ?? 0;
   const behind = view?.behind ?? 0;
   const sync = async (how: 'push' | 'pull') => {
      setAsking(undefined);
      setRefusal('');
      setDone('');
      setDoing(how);
      if (await run(`mobile.${how}`, view!.branch, view!.head)) setDone(how === 'push' ? t('Pushed {0}', many(ahead, 'commit')) : t('Pulled. The branch is up to date.'));
      else void run('mobile.changes');
      setDoing(undefined);
   };
   const write = async () => {
      setDoing('write');
      try {
         const written = await call<string>(hostId, 'mobile.writeCommit', worktreeId);
         // Words typed meanwhile stay. VI: Chữ gõ trong lúc chờ thì giữ nguyên.
         setMessage((now) => (now.trim() ? now : written));
      } catch (cause) {
         toast(problemText(cause));
      } finally {
         setDoing(undefined);
      }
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
                  <View key={file.path} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: shown?.name === 'diff' && shown.file.path === file.path && shown.staged === on ? colors.subtle : undefined, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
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
         right={tab === 'changes' ? <IconButton name="RefreshCw" label={t('Refresh')} disabled={!online} onPress={() => void reload()} /> : undefined}
         footer={
            tab === 'changes' && (
               <>
               <NotesBar hostId={hostId} worktreeId={worktreeId} chatId={chatId} />
               {!!staged && (
               <View style={{ gap: 8, padding: 12, paddingVertical: side ? 6 : 12 }}>
                  {!!blocked && <Text style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 19, color: colors.attention }}>{blocked}</Text>}
                  <View style={{ flexDirection: side ? 'row' : 'column', alignItems: side ? 'center' : 'stretch', gap: 8 }}>
                     <TextInput
                        accessibilityLabel={t('Commit message')}
                        placeholder={t('Commit message')}
                        placeholderTextColor={colors.muted}
                        value={message}
                        onChangeText={setMessage}
                        multiline
                        style={{ flex: side ? 1 : undefined, maxHeight: side ? 72 : 120, minHeight: 46, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, color: colors.text, backgroundColor: colors.subtle }}
                     />
                     <View style={{ flexDirection: 'row', gap: 8 }}>
                        {git && !message.trim() && <Button wide={!side} variant="secondary" label={t('Write it for me')} busy={doing === 'write'} disabled={!online || !!blocked || !!doing} onPress={() => void write()} />}
                        <Button wide={!side} variant="primary" style={{ flex: side ? undefined : 1 }} label={t('Commit {0}', files(staged))} busy={busy && !doing} disabled={!online || !message.trim() || !!blocked} onPress={() => setAsking('commit')} />
                     </View>
                  </View>
                  {git && !message.trim() && !!view?.writer && <Text style={{ paddingHorizontal: 4, fontSize: 13, color: colors.muted }}>{t('{0} writes it on the computer.', AGENT_NAMES[view.writer] ?? view.writer)}</Text>}
               </View>
               )}
               </>
            )
         }
      >
         <Tabs
            tabs={[
               ['changes', t('Changes'), 0],
               ['history', t('History'), 0],
               ...(view?.hosted ? [['pr', tree?.pr ? `PR #${tree.pr.number}` : 'PR', 0] as ['pr', string, number]] : []),
            ]}
            chosen={tab}
            choose={setTab}
         />
         {tab !== 'pr' && git && !!view?.branch && !!view.head && (
            <View style={{ gap: 8, paddingHorizontal: 16, paddingBottom: tab === 'history' ? 8 : 0 }}>
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text accessibilityLiveRegion="polite" style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.muted }}>
                     {[ahead && t('{0} to push', many(ahead, 'commit')), behind && t('{0} to pull', many(behind, 'commit'))].filter(Boolean).join(' · ') || (view.upstream ? t('Same as the remote') : t('Not pushed yet'))}
                  </Text>
                  <Button small variant={behind ? 'primary' : 'secondary'} label={t('Pull')} busy={doing === 'pull'} disabled={!online || busy || !view.upstream} onPress={() => void sync('pull')} />
                  {git.push && <Button small variant={ahead && !behind ? 'primary' : 'secondary'} label={t('Push')} busy={doing === 'push'} disabled={!online || busy || (!!view.upstream && !ahead)} onPress={() => setAsking('push')} />}
               </View>
               {!!refusal && <Text accessibilityRole="alert" selectable style={{ fontSize: 14, lineHeight: 20, color: colors.error }}>{refusal}</Text>}
            </View>
         )}
         {tab === 'pr' && <PullRequest hostId={hostId} worktreeId={worktreeId} online={online} mayMerge={!!git?.push} />}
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
                     <Text numberOfLines={2} style={{ flex: 1, fontSize: 16, lineHeight: 21, color: colors.text }}>{done}</Text>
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
         <Sheet open={asking === 'commit'} close={() => setAsking(undefined)} title={t('Commit {0}?', files(staged))}>
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <Text style={{ textAlign: 'center', fontSize: 14, lineHeight: 21, color: colors.muted }}>
                  {t('On {0}, on the computer {1}. Nothing is pushed.', view?.branch || t('this worktree'), hostName(host))}
               </Text>
               <Button wide variant="primary" label={t('Commit')} onPress={() => void commit()} />
               <Button wide variant="secondary" label={t('Cancel')} onPress={() => setAsking(undefined)} />
            </View>
         </Sheet>
         <Sheet open={asking === 'push'} close={() => setAsking(undefined)} title={ahead ? t('Push {0}?', many(ahead, 'commit')) : t('Push this branch?')}>
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <Text style={{ textAlign: 'center', fontSize: 14, lineHeight: 21, color: colors.muted }}>
                  {t('{0}, from the computer {1}. Others who use the repository will see it.', view?.branch, hostName(host))}
               </Text>
               <Button wide variant="primary" label={t('Push')} onPress={() => void sync('push')} />
               <Button wide variant="secondary" label={t('Cancel')} onPress={() => setAsking(undefined)} />
            </View>
         </Sheet>
      </Screen>
   );
}

// The lines beside a commit, cut into an upper and a lower half that meet the rows around it. A branch goes over to another lane at the
// height of the commit. Each half reaches a little over what is below it, as a height that is no whole number of pixels leaves a gap.
// VI: Các đường cạnh một commit, chia nửa trên và nửa dưới để nối với hàng trước và sau. Nhánh rẽ sang làn khác ở ngang tầm commit. Mỗi
// VI: nửa phủ xuống phần bên dưới một chút, vì chiều cao không tròn điểm ảnh sẽ để hở một khe.
function Lanes({ row: { lane, up, down }, widest, named }: { row: NonNullable<PhoneCommit['row']>; widest: number; named: boolean }) {
   const { colors } = useColors();
   const inks = [colors.link, colors.added, colors.attention, colors.removed];
   const x = (at: number) => 6 + laneAt(at, widest);
   const size = named ? 12 : 8;
   const half = (lines: [number, number][], top: boolean) =>
      lines.map(([from, to], index) => {
         const [side, ink] = top ? [from, inks[from % 4]] : [to, inks[to % 4]];
         return (
            <View key={`${top}${index}`} style={{ position: 'absolute', top: top ? 0 : '50%', bottom: top ? '50%' : 0, left: 0, right: 0 }}>
               <View style={{ position: 'absolute', top: 0, bottom: -1, left: x(side) - 1, width: 2, backgroundColor: ink }} />
               {from !== to && <View style={{ position: 'absolute', [top ? 'bottom' : 'top']: -1, height: 2, left: Math.min(x(from), x(to)) - 1, width: Math.abs(x(from) - x(to)) + 2, backgroundColor: ink }} />}
            </View>
         );
      });
   return (
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 10, width: LANES + 12 }}>
         {half(up, true)}
         {half(down, false)}
         <View style={{ position: 'absolute', top: '50%', marginTop: -size / 2, left: x(lane) - size / 2, width: size, height: size, borderRadius: size / 2 /* off the scale: a dot */, borderWidth: named ? 3 : 0, borderColor: inks[lane % 4], backgroundColor: named ? colors.page : inks[lane % 4] }} />
      </View>
   );
}

// The commits of the open branch, newest first, with the lines between them; those a branch or a tag stands on have a ring and its name.
// VI: Các commit của nhánh đang mở, mới nhất trước, kèm đường nối giữa chúng; commit có nhánh hay tag thì có vòng tròn và tên của chúng.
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
   const widest = Math.max(1, ...read.commits.map(({ row }) => row?.width ?? 1));
   return (
      <FlatList
         data={read.commits}
         keyExtractor={({ hash }) => hash}
         refreshControl={pull}
         ListEmptyComponent={<Empty title={t('No commits yet')} />}
         renderItem={({ item: { hash, subject, refs, author, at, row } }) => (
            <View>
               <LineRow
                  lead={!row && <Dot color={refs.length ? colors.link : colors.border} size={10} />}
                  title={subject || hash.slice(0, 9)}
                  text={[...refs, author].join(' · ')}
                  age={ago(at)}
                  onPress={() => navigate({ name: 'commit', hostId, worktreeId, hash })}
               />
               {row && <Lanes row={row} widest={widest} named={!!refs.length} />}
            </View>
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

// All that a job of a PM's room changed (DTD-2470), up to the commit its card asks about. It is read again when the job moves on. VI: Mọi thứ một việc trong
// VI: phòng PM đã đổi (DTD-2470), tới đúng commit mà thẻ của nó đang hỏi. Việc đi tiếp thì đọc lại.
export function JobChanges({ hostId, desk, job, moved }: { hostId: string; desk: string; job: string; moved: string }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const [got, setGot] = useState<PhoneJobChanges>();
   const [problem, setProblem] = useState('');
   useEffect(() => {
      if (!online) return;
      let here = true;
      void call<PhoneJobChanges>(hostId, 'mobile.jobChanges', desk, job).then(
         (next) => here && (setGot(next), setProblem('')),
         (cause) => here && setProblem(problemText(cause))
      );
      return () => void (here = false);
   }, [online, hostId, desk, job, moved]);
   const note = (words: string) => <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{words}</Text>;
   if (!got) return problem ? note(problem) : online ? <Skeleton rows={3} /> : note(t('Not read yet. It comes when the computer is reached.'));
   return (
      <View style={{ gap: 8 }}>
         {!!problem && note(problem)}
         {note(got.files.length + got.hidden ? `${files(got.files.length + got.hidden + got.more)} · ${t('Commit {0}.', got.commit.slice(0, 7))}` : t('This job has changed no file yet.'))}
         {!!got.files.length && (
            <Group>
               {got.files.map((file, index) => (
                  <View key={file.path} style={{ borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
                     <FileRow file={file} onPress={() => navigate({ name: 'diff', hostId, worktreeId: desk, job, file, staged: false, files: got.files, commit: got.commit })} />
                  </View>
               ))}
            </Group>
         )}
         {!!got.hidden && note(t('Files that may hold secrets, not shown: {0}', got.hidden))}
         {!!got.more && note(t('Only the first {0} are shown.', files(got.files.length)))}
      </View>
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
   // The list beside it has the notes already. VI: Danh sách bên cạnh đã có phần ghi chú.
   const hasList = !!useContext(Here).beside;
   const { hostId, worktreeId, chatId, file, staged, commit, files: all = [], job } = route;
   const at = all.indexOf(file);
   const turn = (by: 1 | -1) => turnTo({ ...route, file: all[at + by] }, by);
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const [lines, setLines] = useState<DiffLine[]>();
   const [colours, setColours] = useState<number[][]>();
   const [problem, setProblem] = useState('');
   const [on, setOn] = useState<DiffLine>();
   const [open, setOpen] = useState(false);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const { notes, put } = useNotes(hostId, worktreeId);
   const noted = on && findNote(notes, noteOn(file.path, on));
   useEffect(() => {
      if (!online) return;
      void (job ? call<PhoneCode>(hostId, 'mobile.jobDiff', worktreeId, job, commit, file.path) : commit ? call<string | PhoneCode>(hostId, 'mobile.commitDiff', worktreeId, commit, file.path, true) : call<string | PhoneCode>(hostId, 'mobile.diff', worktreeId, file.path, staged, true)).then(
         (reply) => {
            const code = codeOf(reply);
            setLines(diffLines(code.text));
            setColours(code.colours);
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
   const write = (words: string) => {
      put(noteOn(file.path, on!, words));
      setOpen(false);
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
            {!commit && !hasList && <NotesBar hostId={hostId} worktreeId={worktreeId} chatId={chatId} />}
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
               extraData={notes}
               keyExtractor={(_, index) => String(index)}
               ListEmptyComponent={<Empty title={t('No lines to show')} />}
               renderItem={({ item, index }) => {
                  const own = !commit && item.at ? findNote(notes, noteOn(file.path, item)) : undefined;
                  return (
                  <Pressable
                     // A note is about the file as it is now, not as a commit had it. VI: Ghi chú là về file hiện tại, không phải file trong một commit.
                     disabled={!item.at || !!commit}
                     accessibilityRole={item.at && !commit ? 'button' : undefined}
                     accessibilityLabel={item.at ? `${item.kind === 'add' ? t('Added line') : item.kind === 'del' ? t('Removed line') : t('Line')} ${item.at}: ${item.text}${own ? `. ${t('Note')}: ${own.text}` : ''}` : undefined}
                     accessibilityHint={item.at && !commit ? t('Writes a note for the agent') : undefined}
                     android_ripple={{ color: colors.border }}
                     onPress={() => {
                        setOn(item);
                        setNote(own?.text ?? '');
                        setOpen(true);
                     }}
                     style={{ paddingVertical: 3, paddingRight: 8, backgroundColor: open && item === on ? colors.border : paint[item.kind] }}
                  >
                     <View style={{ flexDirection: 'row' }}>
                        <Text style={{ width: 44, paddingRight: 8, textAlign: 'right', fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.muted }}>{item.at ?? ''}</Text>
                        <Text style={{ flex: 1, fontFamily: MONO, fontSize: 13, lineHeight: 19, color: item.at ? colors.text : colors.muted }}><Inked text={item.text} runs={colours?.[index]} /></Text>
                     </View>
                     {own && (
                        <View style={{ marginLeft: 44, marginTop: 4, marginBottom: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderLeftWidth: 3, borderColor: colors.link, backgroundColor: colors.card }}>
                           <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{own.text}</Text>
                        </View>
                     )}
                  </Pressable>
                  );
               }}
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
                  {t('It stays under this line until you send all notes together.')}
               </Text>
               <Button wide variant="primary" label={t('Save')} disabled={!note.trim()} onPress={() => write(note)} />
               {noted && <Button wide variant="secondary" label={t('Remove this note')} onPress={() => write('')} />}
            </View>
         </Sheet>
      </Screen>
   );
}

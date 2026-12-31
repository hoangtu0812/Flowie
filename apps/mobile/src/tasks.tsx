// The Flowie tasks of a project on the computer (DTD-2170), only to read: a list by status, a board to swipe through, one task in full, and
// giving it to an agent. The computer's app asks Flowie, so it must be open there. Handing a task over fills the message box: the person
// reads it and sends it.
// VI: Các task Flowie của một dự án trên máy tính (DTD-2170), chỉ để đọc: danh sách theo trạng thái, board vuốt ngang, một task đầy đủ, và giao nó
// VI: cho agent. App trên máy tính hỏi Flowie, nên app phải đang mở ở đó. Giao task chỉ điền vào ô nhập: người dùng đọc lại rồi mới gửi.
import { useEffect, useState } from 'react';
import { FlatList, ScrollView, SectionList, useWindowDimensions, View } from 'react-native';
import { useDesks } from './desks';
import { openLink } from './links';
import { Markdown } from './markdown';
import { groupOf, newestOnly, onePerProject, placeName, problemText, rowsOf, runningOf, taskColumns, taskDraft, whereAt, whereWords } from './places';
import { Pressable } from './press';
import type { PhoneTask, PhoneTaskColumn, PhoneTaskPage, PhoneTasks, PhoneTaskSession } from './protocol';
import { call, changeDraft, isOld, navigate, openNew, show, useStore } from './store';
import { ListRow, TabRow } from './tab-row';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Button, Chip, Connection, Dot, Empty, Icon, IconButton, KindIcon, PickRow, Screen, SearchField, Section, Segments, Sheet, SheetRow, Skeleton, useOpened, usePull, useTop, type IconName } from './ui';
import { language, t, w } from './words';

type Status = Pick<PhoneTaskColumn, 'name' | 'category' | 'color'>;
// The shape tells the kind of status apart where colours are alike or not seen, as on the computer. VI: Hình cho biết nhóm trạng thái khi màu giống nhau hoặc không nhìn ra màu, như trên máy tính.
const SHAPES: Record<Status['category'], IconName> = { TRIAGE: 'CircleAlert', BACKLOG: 'CircleDashed', UNSTARTED: 'Circle', STARTED: 'CircleDot', COMPLETED: 'CircleCheck', CANCELED: 'CircleX' };
function StatusMark({ status, size = 20 }: { status: Status; size?: number }) {
   const { colors } = useColors();
   return <Icon name={SHAPES[status.category] ?? 'Circle'} size={size} color={status.color ?? colors.muted} />;
}
function StatusTitle({ status, count }: { status: Status; count: number }) {
   const { colors } = useColors();
   return (
      <View accessibilityRole="header" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 10, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.subtle }}>
         {!!status.color && <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, opacity: 0.14, backgroundColor: status.color }} />}
         <StatusMark status={status} size={16} />
         <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{status.name}</Text>
         <Text style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{count}</Text>
      </View>
   );
}

const PRIORITY: Partial<Record<PhoneTask['priority'], string>> = { URGENT: w('Urgent'), HIGH: w('High priority') };
const dayOf = (due: string) => {
   const [, month, day] = due.split('-').map(Number);
   return language() === 'vi' ? `${day}/${month}` : `${month}/${day}`;
};
const factsOf = ({ id, priority, due, who, tags = [] }: PhoneTask) => [id, PRIORITY[priority] && t(PRIORITY[priority]), due && t('due {0}', dayOf(due)), who, ...tags].filter(Boolean).join(' · ');

const STATES: Record<PhoneTaskSession['state'], string> = { working: w('Working'), queued: w('Waiting to start'), asks: w('Needs you'), done: w('Done, to review'), failed: w('Failed'), stopped: w('Stopped') };
function SessionMark({ session }: { session: PhoneTaskSession }) {
   const { colors } = useColors();
   const color = { working: colors.caution, queued: colors.muted, asks: colors.attention, done: colors.added, failed: colors.error, stopped: colors.muted }[session.state];
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
         <Dot color={color} size={7} live={session.state === 'working'} />
         <Text style={{ fontSize: 13, lineHeight: 17, color }}>{t(STATES[session.state])}</Text>
      </View>
   );
}

function TaskCard({ task, here, onPress }: { task: PhoneTask; here: boolean; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={{ selected: here }}
         onPress={onPress}
         style={{ gap: 4, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: here ? colors.subtle : colors.card }}
      >
         <Text numberOfLines={3} style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.text }}>{task.title}</Text>
         <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{factsOf(task)}</Text>
         {task.session && <SessionMark session={task.session} />}
      </Pressable>
   );
}

// What was read last of each project, shown at once when its page opens again; read anew when older than this, as Flowie answers a
// connection only so often. VI: Lần đọc gần nhất của mỗi dự án, hiện ngay khi mở lại trang; chỉ đọc lại khi cũ hơn mức này, vì Flowie giới hạn số
// VI: lần trả lời cho một kết nối.
const FRESH = 30_000;
const held = new Map<string, { at: number; board: PhoneTasks }>();
function useBoard(hostId: string, worktreeId: string | undefined, done: boolean) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const front = useTop();
   const key = `${hostId}:${worktreeId?.split('::')[0]}:${done}`;
   const [read, setRead] = useState<{ key: string; board?: PhoneTasks; problem?: string }>();
   const [ask] = useState(newestOnly);
   const again = () => {
      const job = call<PhoneTasks>(hostId, 'mobile.tasks', worktreeId, done);
      ask(
         job,
         (board) => {
            held.set(key, { at: Date.now(), board });
            setRead({ key, board });
         },
         (cause) => setRead({ key, problem: isOld(cause) ? t('Update Flowie Desktop on this computer to see tasks here.') : problemText(cause) })
      );
      return job.catch(() => {});
   };
   useEffect(() => {
      if (online && front && worktreeId && Date.now() - (held.get(key)?.at ?? 0) > FRESH) void again();
   }, [key, online, front]);
   const now = read?.key === key ? read : undefined;
   return { board: now?.board ?? held.get(key)?.board, problem: now?.problem, again };
}

// How the page was left, for as long as the app runs. VI: Trang được để lại ra sao, giữ trong lúc app còn chạy.
const last = { board: false, mine: false, done: false };

export function Tasks({ hostId, worktreeId }: { hostId: string; worktreeId?: string }) {
   const { colors } = useColors();
   const { width } = useWindowDimensions();
   const view = useStore((state) => state.homes[hostId]);
   const projects = onePerProject(view);
   const [chosen, setChosen] = useState(worktreeId ?? projects[0]?.id);
   const [choosing, setChoosing] = useState(false);
   const [shown, setShown] = useState({ ...last });
   const change = (next: Partial<typeof last>) => setShown(Object.assign(last, next) && { ...last });
   const [words, setWords] = useState('');
   const { board, problem, again } = useBoard(hostId, chosen, shown.done);
   const pull = usePull(again);
   const [opened] = useOpened();
   const isHere = ({ id }: PhoneTask) => opened?.name === 'task' && opened.task.id === id;
   const repoOf = (id = '') => projects.find((tree) => tree.id.split('::')[0] === id.split('::')[0]);
   const isMine = shown.mine && !!board?.person;
   const columns = taskColumns(board?.columns ?? [], words, isMine);
   const any = columns.some(({ tasks }) => tasks.length);
   const open = (task: PhoneTask, { name, category, color }: Status) => navigate({ name: 'task', hostId, worktreeId: chosen!, task, status: { name, category, color } });
   const wide = Math.min(320, Math.round(width * 0.82));
   return (
      <Screen subtitle={repoOf(chosen)?.repo} right={board && <IconButton name="RefreshCw" label={t('Read again')} onPress={() => void again()} />}>
         <Connection hostId={hostId} />
         <View style={{ gap: 10, paddingHorizontal: 14, paddingBottom: 10 }}>
            {projects.length > 1 && <PickRow label={t('Project')} value={repoOf(chosen)?.repo ?? ''} onPress={() => setChoosing(true)} />}
            {!!board && (
               <>
                  <SearchField label={t('Find an id or a title')} value={words} change={setWords} />
                  <Segments>
                     <Chip selected={!shown.board} onPress={() => change({ board: false })}>{t('List')}</Chip>
                     <Chip selected={shown.board} onPress={() => change({ board: true })}>{t('Board')}</Chip>
                  </Segments>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                     {board.person && <Filter on={shown.mine} label={t('Mine')} onPress={() => change({ mine: !shown.mine })} />}
                     <Filter on={shown.done} label={t('Finished lately')} onPress={() => change({ done: !shown.done })} />
                  </View>
               </>
            )}
            {!!board && !!problem && <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: colors.error }}>{`${problem} ${t('Showing what was read before.')}`}</Text>}
         </View>
         {!board ? (
            problem || !chosen ? (
               <Empty title={t('Cannot show the tasks')}>
                  <Text prose selectable style={{ textAlign: 'center', fontSize: 14, lineHeight: 22, color: colors.muted }}>{problem ?? t('No project is open on the computer.')}</Text>
                  {!!chosen && <Button variant="secondary" label={t('Try again')} onPress={() => void again()} />}
               </Empty>
            ) : (
               <Skeleton rows={8} />
            )
         ) : !any ? (
            <ScrollView refreshControl={pull} contentContainerStyle={{ flexGrow: 1 }}>
               <Empty title={words || isMine ? t('No task matches') : t('No tasks')}>{words || isMine ? undefined : t('There is nothing open in {0}.', board.project)}</Empty>
            </ScrollView>
         ) : shown.board ? (
            <FlatList
               key="board"
               horizontal
               data={columns}
               keyExtractor={({ name }) => name}
               keyboardShouldPersistTaps="handled"
               snapToInterval={wide + 12}
               decelerationRate="fast"
               contentContainerStyle={{ gap: 12, paddingHorizontal: 14 }}
               renderItem={({ item: column }) => (
                  <View style={{ width: wide }}>
                     <StatusTitle status={column} count={column.tasks.length} />
                     <FlatList
                        nestedScrollEnabled
                        data={column.tasks}
                        keyExtractor={({ id }) => id}
                        keyboardShouldPersistTaps="handled"
                        refreshControl={pull}
                        contentContainerStyle={{ paddingTop: 8, paddingBottom: 16 }}
                        ListEmptyComponent={<Text style={{ padding: 10, fontSize: 14, color: colors.muted }}>{t('Empty')}</Text>}
                        renderItem={({ item }) => <TaskCard task={item} here={isHere(item)} onPress={() => open(item, column)} />}
                     />
                  </View>
               )}
            />
         ) : (
            <SectionList
               key="list"
               sections={columns.filter(({ tasks }) => tasks.length).map((column) => ({ column, data: column.tasks }))}
               keyExtractor={({ id }) => id}
               stickySectionHeadersEnabled={false}
               keyboardShouldPersistTaps="handled"
               refreshControl={pull}
               contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 16 }}
               renderSectionHeader={({ section: { column } }) => (
                  <View style={{ paddingTop: 8, paddingBottom: 4 }}>
                     <StatusTitle status={column} count={column.tasks.length} />
                  </View>
               )}
               renderItem={({ item, section: { column } }) => (
                  <ListRow here={isHere(item)} icon={<StatusMark status={column} />} title={item.title} lines={2} about={factsOf(item)} right={item.session && <SessionMark session={item.session} />} onPress={() => open(item, column)} />
               )}
            />
         )}
         <Sheet title={t('Project')} open={choosing} close={() => setChoosing(false)}>
            {projects.map(({ id, repo }) => (
               <SheetRow
                  key={id}
                  icon={<Icon name="Folder" color={colors.muted} />}
                  label={repo}
                  checked={repoOf(chosen)?.id === id}
                  onPress={() => {
                     setChosen(id);
                     setChoosing(false);
                  }}
               />
            ))}
         </Sheet>
      </Screen>
   );
}

function Filter({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="switch"
         accessibilityState={{ checked: on }}
         onPress={onPress}
         hitSlop={{ top: 4, bottom: 4 }}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: on ? colors.muted : colors.border, overflow: 'hidden', backgroundColor: on ? colors.subtle : undefined }}
      >
         {on && <Icon name="Check" size={16} color={colors.text} />}
         <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: on ? '600' : '400', color: on ? colors.text : colors.muted }}>{label}</Text>
      </Pressable>
   );
}

export function TaskPage({ hostId, worktreeId, task, status }: { hostId: string; worktreeId: string; task: PhoneTask; status: Status }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const view = useStore((state) => state.homes[hostId]);
   const rows = [...rowsOf(useDesks(hostId)), ...runningOf(hostId, view)];
   const [page, setPage] = useState<PhoneTaskPage>();
   const [problem, setProblem] = useState('');
   const [giving, setGiving] = useState(false);
   const read = () =>
      call<PhoneTaskPage>(hostId, 'mobile.task', worktreeId, task.id).then(
         (next) => {
            setPage(next);
            setProblem('');
         },
         (cause) => setProblem(problemText(cause))
      );
   useEffect(() => {
      if (online) void read();
   }, [online]);
   const pull = usePull(read);
   const session = page ? page.session : task.session;
   const row = session && rows.find((one) => (session.chatId ? one.chatId === session.chatId : one.tab?.ptyId === session.ptyId));
   const ready = rows.filter((one) => one.kind === 'chat' && one.chatId && one !== row && one.tree?.split('::')[0] === worktreeId.split('::')[0] && !['working', 'waiting'].includes(groupOf(one.state)));
   const place = (id?: string) => view?.worktrees.find((tree) => tree.id === id);
   return (
      <Screen
         right={page && <IconButton name="ExternalLink" label={t('Open in Flowie')} onPress={() => openLink(page.link)} />}
         footer={
            <View style={{ gap: 8, padding: 14, paddingBottom: 6 }}>
               {row && <Button wide variant="primary" label={t('Open its session')} onPress={() => show(row.route)} />}
               <Button wide variant={row ? 'secondary' : 'primary'} label={row ? t('Give it to another agent') : t('Give it to an agent')} disabled={!online} onPress={() => setGiving(true)} />
            </View>
         }
      >
         <Connection hostId={hostId} />
         <ScrollView refreshControl={pull} contentContainerStyle={{ gap: 14, paddingHorizontal: 16, paddingBottom: 24 }}>
            <Text selectable accessibilityRole="header" style={{ fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text }}>{page?.title ?? task.title}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
               {/* Changed since the list was read: the shape belonged to the old one. VI: Đã đổi từ lúc đọc danh sách: hình cũ thuộc về trạng thái trước. */}
               {(!page?.status || page.status === status.name) && <StatusMark status={status} size={18} />}
               <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{page?.status ?? status.name}</Text>
               <Text style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{factsOf({ ...task, id: '' })}</Text>
            </View>
            {row && (
               <View>
                  <Section>{t('The session that has this task')}</Section>
                  <TabRow hostId={hostId} row={row} place={row.place} onPress={() => show(row.route)} />
               </View>
            )}
            {problem ? (
               <View style={{ gap: 10 }}>
                  <Text accessibilityLiveRegion="polite" selectable style={{ fontSize: 14, lineHeight: 20, color: colors.error }}>{problem}</Text>
                  <Button variant="secondary" label={t('Try again')} onPress={() => void read()} />
               </View>
            ) : !page ? (
               <Skeleton rows={5} />
            ) : page.text?.trim() ? (
               <Markdown selectable text={page.text} />
            ) : (
               <Text style={{ fontSize: 14, color: colors.muted }}>{t('No description')}</Text>
            )}
            {!!page?.documents.length && (
               <View style={{ gap: 4 }}>
                  <Section>{t('Documents')}</Section>
                  {page.documents.map((title, index) => <Text key={index} style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{title}</Text>)}
               </View>
            )}
            {!!page?.comments.length && (
               <View style={{ gap: 12 }}>
                  <Section>{t('Latest comments')}</Section>
                  {page.comments.map(({ author, at, text }) => (
                     <View key={at} style={{ gap: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
                        <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{`${author} · ${dayOf(at.slice(0, 10))}`}</Text>
                        <Markdown selectable text={text} />
                     </View>
                  ))}
               </View>
            )}
         </ScrollView>
         <Sheet title={t('Give {0} to', task.id)} open={giving} close={() => setGiving(false)}>
            {!!view?.git && (
               <SheetRow
                  icon={<Icon name="GitBranch" color={colors.text} />}
                  label={t('A new agent in a worktree of its own')}
                  about={t('A branch of its own, beside the work going on')}
                  onPress={() => {
                     setGiving(false);
                     openNew(worktreeId, true, { id: task.id, title: task.title });
                  }}
               />
            )}
            {ready.map((one) => (
               <SheetRow
                  key={one.key}
                  icon={one.agent ? <AgentIcon agent={one.agent} size={24} /> : <KindIcon row={one} size={22} />}
                  label={one.title}
                  about={whereWords(whereAt(view, one.tree), place(one.tree) ? placeName(place(one.tree)!) : one.place)}
                  onPress={() => {
                     setGiving(false);
                     changeDraft(hostId, one.chatId!, (now) => ({ text: taskDraft(task.id, now.text) }));
                     show(one.route);
                  }}
               />
            ))}
            <Text style={{ paddingHorizontal: 16, paddingTop: 8, fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('The task goes into the message box. Read it, then send it. The agent gets the description and the latest comments with it.')}</Text>
         </Sheet>
      </Screen>
   );
}

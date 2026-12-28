// The Tasks tile (DTD-2132): the tasks of a linked Flowie project as a board, a list or a Gantt chart. A task's status, its comments
// and a new task are done here (DTD-2273, TaskEdit.tsx); every other change stays with the web, which each task's card opens.
// VI: Ô Tasks (DTD-2132): task của một dự án Flowie đã liên kết, dạng board, list hoặc biểu đồ Gantt. Đổi trạng thái, bình luận và tạo
// VI: task làm được ngay ở đây (DTD-2273, TaskEdit.tsx); mọi thay đổi khác vẫn làm trên web, và thẻ của mỗi task mở được trang đó.
import { ChartGantt, ExternalLink, Kanban, List, Plus, RefreshCw, Workflow } from 'lucide-react';
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { TaskFacts } from '../ai/task-brief';
import { DESK, type AgentState, type ChatTask, type FlowieTask, type FlowieTeam, type Repo, type Tab } from '../ai/types';
import { api, type Failure } from './api';
import { took } from './chat/activity';
import { Markdown } from './chat/Markdown';
import { reasonOf } from './CodeView';
import { plain } from './palette-match';
import { goTo } from './Desks';
import { AGENT_NAMES, linkOf, newChatTab, openSettings, preferredAgent, showProblem, useApp, useSay } from './store';
import { giveTask } from './flows';
import { dropTask, handTask, takesTasks, useHolders, warningsFor, type Holder } from './task-hands';
import { startTaskDrag, TaskDrag, type ToColumn } from './TaskDrag';
import { Comments, MissingRights, NewTask, PRIORITY, StatusButton, StatusMark, useComments, useRights, WriteComment } from './TaskEdit';
import { byStatus, choicesOf, dayNumber, isoOf, rangeOf, shownTasks, spanOf, statusColor, statusesOf, ticksOf, todayIso, type TaskPrefs, type TaskZoom } from './task-view';
import { chooseProject, moveTask, prefsOf, readTasks, setPrefs, useTasks } from './tasks';
import { PaneBar, TabIcon, useTabTitle, Views } from './Tile';
import { AgentLogo, Button, cn, Dialog, IconButton, Light, StatusGlyph, useTicking } from './ui';

type Link = NonNullable<Repo['flowie']>;
type Say = ReturnType<typeof useSay>;
const EVERY = 30_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (iso: string, say: Say) => {
   const [day, month] = [Number(iso.slice(8, 10)), Number(iso.slice(5, 7))];
   return say({ vi: `${day}/${month}`, en: `${MONTHS[month - 1]} ${day}` });
};
const FIELD = 'h-7 rounded-md border border-border bg-background px-2 text-xs';

export function TasksView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const connection = useApp((state) => state.settings?.flowie);
   const listings = useApp((state) => state.listings);
   const kept = useTasks((state) => state.kept);
   const hidden = useApp((state) => state.shown === false);
   const own = tab.worktreeId === DESK ? undefined : listings.find(({ worktrees }) => worktrees.some(({ id }) => id === tab.worktreeId))?.repo;
   // On the shared desk any linked project can be shown; on a worktree's, its own. VI: Ở bàn chung xem được mọi dự án đã liên kết; ở bàn của worktree thì chỉ dự án của nó.
   const links = [...new Map((own ? [own] : tab.worktreeId === DESK ? listings.map(({ repo }) => repo) : []).flatMap((repo) => linkOf(repo, connection) ?? []).map((link) => [link.projectId, link])).values()];
   const link = links.find(({ projectId }) => projectId === kept.project) ?? links[0];
   const settings = () => openSettings('flowie');
   return (
      <div data-pane={tab.id} data-tasks data-still={!visible || hidden || undefined} className="@container/tasks absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         {link && connection ? (
            <Project key={link.projectId} link={link} links={links} visible={visible} place={tab.worktreeId} repoId={own?.id} />
         ) : (
            <>
               <PaneBar />
               {connection ? (
                  own ? (
                     <Nothing title={say({ vi: 'Dự án chưa liên kết', en: 'This project is not linked' })} about={say({ vi: 'Chọn dự án Flowie ứng với thư mục này.', en: 'Choose the Flowie project this folder belongs to.' })}>
                        <Button primary onClick={() => useApp.setState({ linking: { repoId: own.id } })}>{say({ vi: 'Liên kết dự án', en: 'Link a project' })}</Button>
                     </Nothing>
                  ) : (
                     <Nothing title={say({ vi: 'Chưa có dự án nào được liên kết', en: 'No project is linked yet' })} about={say({ vi: 'Liên kết dự án trên máy với dự án Flowie để xem task.', en: 'Link a project here to its Flowie project to see the tasks.' })}>
                        <Button primary onClick={settings}>{say({ vi: 'Mở cài đặt Flowie', en: 'Open Flowie settings' })}</Button>
                     </Nothing>
                  )
               ) : (
                  <Nothing title={say({ vi: 'Chưa kết nối Flowie', en: 'Flowie is not connected' })} about={say({ vi: 'Nhập địa chỉ và token để xem task ở đây.', en: 'Enter an address and a token to see tasks here.' })}>
                     <Button primary onClick={settings}>{say({ vi: 'Mở cài đặt Flowie', en: 'Open Flowie settings' })}</Button>
                  </Nothing>
               )}
            </>
         )}
      </div>
   );
}

function Nothing({ title, about, children }: { title: string; about?: string; children?: ReactNode }) {
   return (
      <div data-nothing className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto p-6 text-center">
         <h3 className="m-0 text-[15px] font-semibold">{title}</h3>
         {about && <p className="m-0 max-w-[44ch] text-[13px] text-muted-foreground">{about}</p>}
         {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
      </div>
   );
}

// These do not mend by asking again. VI: Những lỗi này hỏi lại cũng không hết.
const LASTING = new Set(['token', 'scope', 'old', 'address']);

function Project({ link, links, visible, place, repoId }: { link: Link; links: Link[]; visible: boolean; place: string; repoId?: string }) {
   const say = useSay();
   const connection = useApp((state) => state.settings!.flowie!);
   const seen = useApp((state) => state.shown !== false) && visible;
   const board = useTasks((state) => state.boards[link.projectId]);
   const kept = useTasks((state) => state.kept);
   const prefs = prefsOf(kept, link.projectId, repoId);
   const set = (change: Partial<TaskPrefs>) => setPrefs(change, link.projectId, repoId);
   const [typed, setTyped] = useState('');
   const words = useDeferredValue(typed);
   const [open, setOpen] = useState<FlowieTask>();
   const [making, setMaking] = useState(false);
   const { done } = prefs;
   useEffect(() => {
      if (!seen) return;
      const read = () => void readTasks(link, { done });
      read();
      const timer = setInterval(() => !LASTING.has(useTasks.getState().boards[link.projectId]?.problem?.flowie ?? '') && read(), EVERY);
      window.addEventListener('focus', read);
      return () => {
         clearInterval(timer);
         window.removeEventListener('focus', read);
      };
   }, [seen, link.projectId, connection, done]);

   const me = connection.person?.id;
   const tasks = useMemo(() => shownTasks(board?.tasks ?? [], prefs, words, me, plain), [board?.tasks, prefs.mine, prefs.priority, prefs.subProject?.id, prefs.label?.id, done, words, me]);
   const all = board?.tasks ?? [];
   const within = {
      subProject: { name: 'Sub project', any: say({ vi: 'Mọi sub project', en: 'Any sub project' }), choices: choicesOf(all, 'subProjects', prefs.subProject) },
      label: { name: say({ vi: 'Nhãn', en: 'Label' }), any: say({ vi: 'Mọi nhãn', en: 'Any label' }), choices: choicesOf(all, 'labels', prefs.label) },
   };
   const people = useMemo(() => new Map(board?.team.members.map(({ id, name }) => [id, name])), [board?.team]);
   const today = todayIso();
   const holders = useHolders();
   const shared: Shared = { people, today, holders, onOpen: setOpen };
   const filtered = !!words.trim() || prefs.mine || !!prefs.priority || !!prefs.subProject || !!prefs.label;
   const again = () => void readTasks(link, { done, full: true });
   // Every card gets the same one, so a card is drawn again only when its own task changes. VI: Mọi thẻ dùng chung một hàm, nên thẻ chỉ vẽ lại khi chính task của nó đổi.
   const toColumn = useCallback<ToColumn>((task, status) => {
      const to = task.statusName !== status && statusesOf(useTasks.getState().boards[link.projectId].team, task).find(({ name }) => name === status);
      return to ? () => void moveTask(task, { statusName: to.name, category: to.category }, link).catch(showProblem) : undefined;
   }, [link.projectId, link.teamId]);
   const made = async (id: string) => {
      setMaking(false);
      await readTasks(link, { done, now: true });
      setOpen(useTasks.getState().boards[link.projectId]?.tasks.find((task) => task.id === id));
   };
   // As it is now, not as it was when the card was opened. VI: Task như hiện tại, không phải như lúc mở thẻ.
   const shown = open && (board?.tasks.find(({ id }) => id === open.id) ?? open);
   const at = board?.readAt && new Date(board.readAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
   return (
      <>
         <PaneBar>
            {links.length > 1 ? (
               <select aria-label={say({ vi: 'Dự án', en: 'Project' })} value={link.projectId} onChange={(event) => chooseProject(event.target.value)} className={cn(FIELD, 'max-w-44 min-w-0 shrink text-foreground')}>
                  {links.map(({ projectId, name }) => <option key={projectId} value={projectId}>{name}</option>)}
               </select>
            ) : (
               <span className="min-w-0 truncate" title={link.name}>{link.name}</span>
            )}
            <span className="flex-1" />
            <Views
               value={prefs.view}
               onChange={(view) => set({ view })}
               options={[['board', 'Board', <Kanban />], ['list', 'List', <List />], ['gantt', 'Gantt', <ChartGantt />]] as const}
            />
         </PaneBar>
         <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-3 py-1.5">
            <input value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={say({ vi: 'Tìm mã hoặc tiêu đề', en: 'Find an id or a title' })} aria-label={say({ vi: 'Tìm mã hoặc tiêu đề', en: 'Find an id or a title' })} className={cn(FIELD, 'min-w-28 flex-1')} />
            {me && <Chip on={prefs.mine} onClick={() => set({ mine: !prefs.mine })}>{say({ vi: 'Của tôi', en: 'Mine' })}</Chip>}
            <select aria-label={say({ vi: 'Ưu tiên', en: 'Priority' })} value={prefs.priority} onChange={(event) => set({ priority: event.target.value as TaskPrefs['priority'] })} className={FIELD}>
               <option value="">{say({ vi: 'Mọi ưu tiên', en: 'Any priority' })}</option>
               {(Object.keys(PRIORITY) as FlowieTask['priority'][]).map((one) => <option key={one} value={one}>{say(PRIORITY[one])}</option>)}
            </select>
            {(['subProject', 'label'] as const).map((kind) => !!within[kind].choices.length && (
               <select key={kind} aria-label={within[kind].name} value={prefs[kind]?.id ?? ''} onChange={(event) => set({ [kind]: within[kind].choices.find(({ id }) => id === event.target.value) })} className={cn(FIELD, 'max-w-40 min-w-0')}>
                  <option value="">{within[kind].any}</option>
                  {within[kind].choices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
               </select>
            ))}
            <Chip on={done} title={say({ vi: 'Hiện cả task đã xong hoặc đã huỷ trong 30 ngày qua', en: 'Also show tasks finished or canceled in the last 30 days' })} onClick={() => set({ done: !done })}>{say({ vi: 'Đã xong', en: 'Finished' })}</Chip>
            {prefs.view === 'gantt' && (
               <select aria-label={say({ vi: 'Mức thời gian', en: 'Time scale' })} value={prefs.zoom} onChange={(event) => set({ zoom: event.target.value as TaskZoom })} className={FIELD}>
                  <option value="week">{say({ vi: 'Tuần', en: 'Week' })}</option>
                  <option value="month">{say({ vi: 'Tháng', en: 'Month' })}</option>
                  <option value="quarter">{say({ vi: 'Quý', en: 'Quarter' })}</option>
               </select>
            )}
            {!!board?.readAt && <button type="button" onClick={() => setMaking(true)} className={cn(FIELD, 'inline-flex items-center gap-1 whitespace-nowrap hover:bg-foreground/6')}><Plus aria-hidden className="size-3.5" />{say({ vi: 'Task mới', en: 'New task' })}</button>}
         </div>
         {board?.problem && !!board.readAt && <Trouble problem={board.problem} at={at || ''} onAgain={again} />}
         {!board?.readAt ? (
            board?.problem && !board.loading ? (
               <Nothing title={board.problem.flowie === 'token' ? say({ vi: 'Token đã hết hạn', en: 'The token has expired' }) : say({ vi: 'Không đọc được task', en: 'The tasks could not be read' })} about={board.problem.flowie === 'token' ? say({ vi: 'Dán token mới để đọc tiếp. Liên kết dự án vẫn còn.', en: 'Paste a new token to go on. The project links are kept.' }) : wordsOf(board.problem, say)}>
                  {board.problem.flowie !== 'token' && <Button primary onClick={again}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>}
                  {LASTING.has(board.problem.flowie ?? '') && <Button primary={board.problem.flowie === 'token'} onClick={() => openSettings('flowie')}>{say({ vi: 'Mở cài đặt Flowie', en: 'Open Flowie settings' })}</Button>}
               </Nothing>
            ) : (
               <div role="status" aria-label={say({ vi: 'Đang tải task', en: 'Loading the tasks' })} className="flex min-h-0 flex-1 flex-col gap-2 p-3">
                  {[80, 60, 70].map((width) => <span key={width} className="h-4 animate-pulse rounded-md bg-foreground/8 motion-reduce:animate-none" style={{ width: `${width}%` }} />)}
               </div>
            )
         ) : !tasks.length ? (
            filtered ? (
               <Nothing title={say({ vi: 'Không có task nào khớp', en: 'No task matches' })} about={say({ vi: 'Bỏ bớt bộ lọc để xem các task khác.', en: 'Clear a filter to see the others.' })}>
                  <Button onClick={() => (setTyped(''), set({ mine: false, priority: '', subProject: undefined, label: undefined }))}>{say({ vi: 'Bỏ bộ lọc', en: 'Clear the filters' })}</Button>
               </Nothing>
            ) : (
               <Nothing title={say({ vi: 'Không có task nào chưa xong', en: 'No unfinished tasks' })} about={done ? undefined : say({ vi: 'Task đã xong và đã huỷ đang được ẩn.', en: 'Finished and canceled tasks are hidden.' })}>
                  {!done && <Button onClick={() => set({ done: true })}>{say({ vi: 'Hiện cả task đã xong', en: 'Show finished tasks' })}</Button>}
               </Nothing>
            )
         ) : prefs.view === 'board' ? (
            <BoardOf columns={byStatus(tasks, board.team, done)} toColumn={toColumn} {...shared} />
         ) : prefs.view === 'list' ? (
            <ListOf columns={byStatus(tasks, board.team, done)} {...shared} />
         ) : (
            <Gantt tasks={tasks} zoom={prefs.zoom} {...shared} />
         )}
         <div className="flex shrink-0 items-center gap-2 border-t border-border px-3 py-1 text-xs text-muted-foreground">
            <span role="status" data-count={tasks.length} className="min-w-0 flex-1 truncate">{board?.readAt ? (done ? say({ vi: `${tasks.length} task`, en: `${tasks.length} task${tasks.length === 1 ? '' : 's'}` }) : say({ vi: `${tasks.length} task chưa xong`, en: `${tasks.length} unfinished task${tasks.length === 1 ? '' : 's'}` })) : ''}</span>
            {at && <span className="shrink-0">{say({ vi: `Đọc lúc ${at}`, en: `Read at ${at}` })}</span>}
            <IconButton label={say({ vi: 'Đọc lại task', en: 'Read the tasks again' })} className="size-6" onClick={again}><RefreshCw className={cn(board?.loading && 'animate-spin motion-reduce:animate-none')} /></IconButton>
         </div>
         {visible && <TaskDrag />}
         {shown && <TaskDialog key={shown.id} task={shown} team={board!.team} link={link} person={people.get(shown.assigneeId ?? '')} holder={holders.get(shown.identifier)} place={place} onClose={() => setOpen(undefined)} />}
         {making && <NewTask link={link} members={board!.team.members} onClose={() => setMaking(false)} onMade={(id) => void made(id)} />}
      </>
   );
}

const wordsOf = (problem: Failure, say: Say) => (problem.vi && problem.en ? say({ vi: problem.vi, en: problem.en }) : (problem.detail ?? ''));

// The last tasks read stay in sight while the server cannot be asked. VI: Các task đọc được lần cuối vẫn hiện khi chưa hỏi được server.
function Trouble({ problem, at, onAgain }: { problem: Failure; at: string; onAgain: () => void }) {
   const say = useSay();
   return (
      <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-foreground/4 px-3 py-1.5 text-xs text-agent-question">
         <span className="min-w-40 flex-1">{wordsOf(problem, say)} {say({ vi: `Đang hiện dữ liệu đọc lúc ${at}.`, en: `Showing what was read at ${at}.` })}</span>
         {LASTING.has(problem.flowie ?? '') ? <Button className="h-6 text-xs" onClick={() => openSettings('flowie')}>{say({ vi: 'Mở cài đặt Flowie', en: 'Open Flowie settings' })}</Button> : <Button className="h-6 text-xs" onClick={onAgain}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>}
      </div>
   );
}

function Chip({ on, title, onClick, children }: { on: boolean; title?: string; onClick: () => void; children: ReactNode }) {
   return <button type="button" aria-pressed={on} title={title} onClick={onClick} className={cn('h-7 rounded-md border border-border px-2.5 text-xs', on ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}>{children}</button>;
}

type Shared = { people: Map<string, string>; today: string; holders: Map<string, Holder>; onOpen: (task: FlowieTask) => void };
type Row = { task: FlowieTask; person?: string; today: string; holder?: Holder; onOpen: Shared['onOpen'] };

const STATES: Record<ChatTask['state'], { vi: string; en: string; tone: string; glyph?: AgentState }> = {
   working: { vi: 'Đang làm', en: 'Working', tone: 'text-agent-working', glyph: 'working' },
   queued: { vi: 'Đang chờ', en: 'Queued', tone: 'text-muted-foreground' },
   asks: { vi: 'Cần bạn', en: 'Needs you', tone: 'text-agent-question', glyph: 'waiting' },
   done: { vi: 'Xong lượt, chờ xem', en: 'Turn done, to review', tone: 'text-agent-done', glyph: 'done' },
   failed: { vi: 'Lỗi', en: 'Failed', tone: 'text-destructive', glyph: 'failed' },
   stopped: { vi: 'Đã dừng', en: 'Stopped', tone: 'text-muted-foreground' },
};
// Which agent has the task and how that stands. VI: Agent nào đang giữ task và việc đó đang ra sao.
function Mark({ holder: { agent, task }, className }: { holder: Holder; className?: string }) {
   const say = useSay();
   const working = task.state === 'working';
   useTicking(working);
   const { tone, glyph, ...words } = STATES[task.state];
   return (
      <span data-task-state={task.state} className={cn('flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap', tone, className)}>
         <AgentLogo agent={agent} className="size-3.5" />
         {glyph && <StatusGlyph state={glyph} />}
         {say(words)}
         {working && !!task.at && <span className="font-normal tabular-nums">{took(Date.now() - task.at)}</span>}
      </span>
   );
}
type Column = ReturnType<typeof byStatus>[number];

function ColumnTitle({ column: { name, category, tasks }, className }: { column: Column; className: string }) {
   return (
      <h4 title={name} className={cn('flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium', className)} style={{ background: `color-mix(in srgb, ${statusColor(name, category)} 14%, transparent)` }}>
         <StatusMark name={name} category={category} />
         <span className="truncate">{name} · {tasks.length}</span>
      </h4>
   );
}

function Due({ task, today }: { task: FlowieTask; today: string }) {
   const say = useSay();
   if (!task.dueDate) return null;
   const late = task.dueDate < today && task.category !== 'COMPLETED' && task.category !== 'CANCELED';
   const day = dayText(task.dueDate, say);
   return <span data-late={late || undefined} className={cn('shrink-0 whitespace-nowrap', late && 'text-destructive')}>{late ? say({ vi: `Quá hạn ${day}`, en: `Overdue ${day}` }) : say({ vi: `Hạn ${day}`, en: `Due ${day}` })}</span>;
}

// Cards out of sight are not laid out, so hundreds of tasks scroll smoothly. VI: Thẻ ngoài tầm nhìn không được dàn trang, nên hàng trăm task vẫn cuộn mượt.
const Card = memo(function Card({ task, person, today, holder, onOpen, toColumn }: Row & { toColumn: ToColumn }) {
   const say = useSay();
   return (
      <button type="button" data-task={task.identifier} onPointerDown={(event) => startTaskDrag(event, task, toColumn)} onClick={() => onOpen(task)} className={cn('relative block w-full shrink-0 rounded-[10px] border border-border bg-card px-2.5 py-2 text-left text-[13px] [contain-intrinsic-size:auto_84px] [content-visibility:auto] focus-visible:outline-2 focus-visible:outline-ring', holder?.task.state === 'working' ? 'task-working' : holder?.task.state === 'asks' ? 'border-agent-question' : 'hover:border-muted-foreground')}>
         {holder?.task.state === 'working' && <Light />}
         <span className="text-xs text-muted-foreground">{task.identifier}</span>
         <span className="mt-0.5 mb-1.5 line-clamp-3 [overflow-wrap:anywhere]">{task.title}</span>
         <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            {task.priority !== 'NONE' && <span>{say(PRIORITY[task.priority])}</span>}
            {person && <span className="min-w-0 truncate">{person}</span>}
            <Due task={task} today={today} />
         </span>
         {holder && <Mark holder={holder} className="mt-1.5" />}
      </button>
   );
});

function BoardOf({ columns, people, today, holders, onOpen, toColumn }: Shared & { columns: Column[]; toColumn: ToColumn }) {
   return (
      <div data-board className="flex min-h-0 flex-1 gap-2.5 overflow-x-auto p-2.5">
         {columns.map((column) => (
            <section key={column.name} data-column={column.name} aria-label={column.name} className="flex min-w-[170px] flex-1 basis-0 flex-col">
               <ColumnTitle column={column} className="mt-0 mb-2 shrink-0" />
               <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-2">
                  {column.tasks.map((task) => <Card key={task.id} task={task} person={people.get(task.assigneeId ?? '')} today={today} holder={holders.get(task.identifier)} onOpen={onOpen} toColumn={toColumn} />)}
               </div>
            </section>
         ))}
      </div>
   );
}

const Line = memo(function Line({ task, person, today, holder, onOpen }: Row) {
   const say = useSay();
   return (
      <button type="button" data-task={task.identifier} onPointerDown={(event) => startTaskDrag(event, task)} onClick={() => onOpen(task)} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] [contain-intrinsic-size:auto_36px] [content-visibility:auto] hover:bg-foreground/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
         <StatusMark name={task.statusName} category={task.category} />
         <span className="w-[68px] shrink-0 text-xs text-muted-foreground">{task.identifier}</span>
         <span className="min-w-0 flex-1 truncate" title={task.title}>{task.title}</span>
         {holder && <Mark holder={holder} />}
         <span className="flex shrink-0 gap-2 text-xs text-muted-foreground">
            <Due task={task} today={today} />
            {task.priority !== 'NONE' && <span>{say(PRIORITY[task.priority])}</span>}
            {person && <span className="max-w-24 truncate @max-md/tasks:hidden">{person}</span>}
         </span>
      </button>
   );
});

function ListOf({ columns, people, today, holders, onOpen }: Shared & { columns: Column[] }) {
   return (
      <div data-list className="min-h-0 flex-1 overflow-y-auto p-1.5">
         {columns.filter(({ tasks }) => tasks.length).map((column) => (
            <section key={column.name} data-column={column.name} aria-label={column.name}>
               <ColumnTitle column={column} className="mt-2.5 mb-1" />
               {column.tasks.map((task) => <Line key={task.id} task={task} person={people.get(task.assigneeId ?? '')} today={today} holder={holders.get(task.identifier)} onOpen={onOpen} />)}
            </section>
         ))}
      </div>
   );
}

const DAY_WIDTH: Record<TaskZoom, number> = { week: 40, month: 14, quarter: 5 };

function Gantt({ tasks, zoom, people, today, holders, onOpen }: Shared & { tasks: FlowieTask[]; zoom: TaskZoom }) {
   const say = useSay();
   const box = useRef<HTMLDivElement>(null);
   const now = dayNumber(today);
   const width = DAY_WIDTH[zoom];
   const { dated, undated, range } = useMemo(() => {
      const spans = tasks.flatMap((task) => {
         const span = spanOf(task);
         return span ? [{ task, ...span }] : [];
      });
      return { dated: spans.sort((one, other) => one.from - other.from || one.to - other.to), undated: tasks.filter((task) => !spanOf(task)), range: rangeOf(spans, now) };
   }, [tasks, now]);
   const left = (day: number) => (day - range.from) * width;
   const total = left(range.to + 1);
   // It opens with today a third of the way in. VI: Mở ra với hôm nay ở một phần ba chiều ngang.
   useLayoutEffect(() => {
      const names = box.current!.querySelector<HTMLElement>('[data-gantt-names]')?.offsetWidth ?? 0;
      box.current!.scrollLeft = left(now) - (box.current!.clientWidth - names) / 3;
   }, [zoom]);
   const name = 'sticky left-0 z-[2] flex w-[200px] shrink-0 items-center border-r border-border bg-background px-2.5 @max-lg/tasks:w-[110px]';
   return (
      <div ref={box} data-gantt className="relative min-h-0 flex-1 overflow-auto text-[13px]">
         {tasks.every(({ startDate }) => startDate === undefined) && (
            <p role="status" className="sticky left-0 m-0 border-b border-border px-3 py-1.5 text-xs text-agent-question">{say({ vi: 'Server này chưa trả ngày bắt đầu của task. Nhờ người quản trị cập nhật Flowie để xem Gantt.', en: 'This server does not send start dates yet. Ask your administrator to update Flowie to see the chart.' })}</p>
         )}
         {!!dated.length && (
            <div className="relative w-max min-w-full">
               <div className="sticky top-0 z-[3] flex h-8 border-b border-border bg-background text-xs text-muted-foreground">
                  <span data-gantt-names className={cn(name, 'z-[4]')}>Task</span>
                  <div className="relative" style={{ width: total }}>
                     {ticksOf(range, zoom, now).map((day) => <span key={day} className="absolute top-2 whitespace-nowrap" style={{ left: left(day) + 3 }}>{dayText(isoOf(day), say)}</span>)}
                  </div>
               </div>
               {dated.map(({ task, from, to }) => {
                  const holder = holders.get(task.identifier);
                  const state = holder?.task.state;
                  return (
                  <div key={task.id} className="flex h-9 border-b border-border/60">
                     {/* A stripe, not an icon: every row of the chart is laid out, and 600 more icons held the window on macOS.
                         VI: Vạch màu, không phải biểu tượng: mọi dòng của biểu đồ đều được dàn trang, thêm 600 biểu tượng làm cửa sổ khựng trên macOS. */}
                     <span data-status={task.statusName} title={`${task.title} · ${task.statusName}`} className={name} style={{ boxShadow: `inset 4px 0 ${statusColor(task.statusName, task.category)}` }}><span className="truncate">{task.title}</span></span>
                     <div className="relative" style={{ width: total }}>
                        <span aria-hidden className="absolute inset-y-0 w-0.5 bg-hot/70" style={{ left: left(now) + width / 2 }} />
                        {to >= range.from && from <= range.to && (
                           <button
                              type="button"
                              data-task={task.identifier}
                              data-from={isoOf(from)}
                              data-to={isoOf(to)}
                              aria-label={`${task.identifier} ${task.title}, ${dayText(isoOf(from), say)} – ${dayText(isoOf(to), say)}`}
                              title={`${task.identifier} ${task.title} · ${task.statusName}`}
                              onPointerDown={(event) => startTaskDrag(event, task)}
                              onClick={() => onOpen(task)}
                              className={cn('absolute top-1 z-[1] flex h-7 min-w-3 items-center gap-2 overflow-hidden rounded-[7px] border border-border bg-muted px-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-ring', state === 'working' ? 'task-working task-streak' : state === 'asks' ? 'border-agent-question' : 'hover:border-muted-foreground', task.dueDate && task.dueDate < today && task.category !== 'COMPLETED' && task.category !== 'CANCELED' && 'text-destructive')}
                              style={{ left: left(Math.max(from, range.from)), width: left(Math.min(to, range.to) + 1) - left(Math.max(from, range.from)) }}
                           >
                              {state === 'working' && <Light />}
                              <span className="shrink-0">{task.identifier}</span>
                              {holder && <Mark holder={holder} />}
                           </button>
                        )}
                     </div>
                  </div>
                  );
               })}
            </div>
         )}
         {!!undated.length && (
            <section data-undated aria-label={say({ vi: 'Chưa có lịch', en: 'No dates' })} className="sticky left-0 w-[100cqw] p-1.5">
               <h4 className="mx-2 mt-2 mb-1 text-xs font-medium text-muted-foreground">{say({ vi: 'Chưa có lịch', en: 'No dates' })} · {undated.length}</h4>
               {undated.map((task) => <Line key={task.id} task={task} person={people.get(task.assigneeId ?? '')} today={today} holder={holders.get(task.identifier)} onOpen={onOpen} />)}
            </section>
         )}
      </div>
   );
}

function TaskDialog({ task, team, link, person, holder, place, onClose }: { task: FlowieTask; team: FlowieTeam; link: Link; person?: string; holder?: Holder; place: string; onClose: () => void }) {
   const say = useSay();
   const connection = useApp((state) => state.settings?.flowie);
   const [facts, setFacts] = useState<TaskFacts>();
   const [problem, setProblem] = useState('');
   const [giving, setGiving] = useState(false);
   const [refused, setRefused] = useState('');
   const rights = useRights();
   const comments = useComments(task.id);
   const page = useRef<HTMLDivElement>(null);
   useEffect(() => {
      let gone = false;
      void api.flowie.task(task.identifier).then((found) => !gone && setFacts(found), (cause) => !gone && setProblem(reasonOf(cause)));
      return () => void (gone = true);
   }, [task.identifier]);
   const span = spanOf(task);
   return (
      <Dialog open onClose={onClose} width="w-[560px]">
         <div data-task-card={task.identifier} className="flex min-h-0 flex-col gap-3">
            <div>
               <p className="m-0 flex items-center gap-1.5 text-xs text-muted-foreground"><StatusMark name={task.statusName} category={task.category} /><span>{task.identifier} · <StatusButton task={task} team={team} link={link} disabled={rights?.move === false} onProblem={setRefused} />{task.priority !== 'NONE' && ` · ${say(PRIORITY[task.priority])}`}</span></p>
               {refused && <p role="alert" data-refused className="m-0 mt-1 text-xs text-destructive">{refused}</p>}
               <h2 className="m-0 mt-1 text-lg font-semibold [overflow-wrap:anywhere]">{task.title}</h2>
               <p className="m-0 mt-1 text-xs text-muted-foreground">
                  {[person ?? say({ vi: 'Chưa giao ai', en: 'Nobody assigned' }), span ? `${dayText(isoOf(span.from), say)} – ${dayText(isoOf(span.to), say)}` : say({ vi: 'chưa có lịch', en: 'no dates' }), task.dueDate && say({ vi: `hạn ${dayText(task.dueDate, say)}`, en: `due ${dayText(task.dueDate, say)}` })].filter(Boolean).join(' · ')}
               </p>
            </div>
            {holder && (
               <div className="flex flex-wrap items-center gap-2 rounded-lg bg-foreground/5 py-1.5 pr-1.5 pl-3">
                  <Mark holder={holder} />
                  <span className="min-w-0 flex-1" />
                  <Button className="h-7" onClick={() => (onClose(), goTo(holder.tab.worktreeId, holder.tab))}>{say({ vi: 'Mở phiên', en: 'Open the session' })}</Button>
                  <Button className="h-7" onClick={() => void dropTask(holder)}>{say({ vi: 'Gỡ khỏi phiên', en: 'Take off the session' })}</Button>
               </div>
            )}
            {giving ? <Sessions task={task} place={place} onDone={onClose} /> : <div ref={page} className="max-h-[45vh] overflow-auto text-[13px]">
               {problem ? <p role="alert" className="m-0 text-destructive">{problem}</p> : !facts ? <p role="status" className="m-0 text-muted-foreground">{say({ vi: 'Đang đọc mô tả…', en: 'Reading the description…' })}</p> : facts.description?.trim() ? <Markdown text={facts.description} /> : <p className="m-0 text-muted-foreground">{say({ vi: 'Task này chưa có mô tả.', en: 'This task has no description.' })}</p>}
               <Comments {...comments} />
            </div>}
            {!giving && rights?.comment !== false && <WriteComment task={task} onSent={() => void comments.read().then(() => requestAnimationFrame(() => page.current?.scrollTo({ top: page.current.scrollHeight })))} />}
            {rights && <MissingRights lacks={(['move', 'comment'] as const).filter((one) => !rights[one])} onLeave={onClose} />}
            <div className="flex flex-wrap justify-end gap-2">
               <Button primary={!giving} aria-expanded={giving} onClick={() => setGiving(!giving)}>{giving ? say({ vi: 'Quay lại mô tả', en: 'Back to the description' }) : say({ vi: 'Giao cho phiên…', en: 'Give to a session…' })}</Button>
               <Button onClick={() => (onClose(), giveTask({ place, task }))}><Workflow className="size-3.5" />{say({ vi: 'Giao cho quy trình…', en: 'Give to a flow…' })}</Button>
               {connection && <Button onClick={() => api.app.openLink(`flowie://${connection.workspace.slug}/issue/${task.identifier}`)}><ExternalLink className="size-3.5" />{say({ vi: 'Mở trên web', en: 'Open on the web' })}</Button>}
               <Button onClick={onClose}>{say({ vi: 'Đóng', en: 'Close' })}</Button>
            </div>
         </div>
      </Dialog>
   );
}

// The sessions that can take the task, for those who do not drag; what to know about each is said before it is chosen.
// VI: Các phiên có thể nhận task, cho người không kéo thả; điều cần biết về mỗi phiên được nói trước khi chọn.
function Sessions({ task, place, onDone }: { task: FlowieTask; place: string; onDone: () => void }) {
   const say = useSay();
   const tabsByWorktree = useApp((state) => state.tabsByWorktree);
   const listings = useApp((state) => state.listings);
   const agent = preferredAgent();
   const desks = [{ id: DESK, name: say({ vi: 'Bàn chung', en: 'Shared desk' }) }, ...listings.flatMap(({ repo, worktrees }) => worktrees.map((one) => ({ id: one.id, name: `${repo.displayName} · ${one.displayName || one.name}` })))];
   const sessions = desks.flatMap(({ id, name }) => (tabsByWorktree[id] ?? []).filter(takesTasks).map((tab) => ({ tab, desk: name })));
   // Those of this desk come first. VI: Phiên của bàn này đứng trước.
   sessions.sort((one, other) => Number(other.tab.worktreeId === place) - Number(one.tab.worktreeId === place));
   const give = (tab: Tab) => {
      onDone();
      void handTask(task, tab);
   };
   return (
      <div role="group" aria-label={say({ vi: 'Các phiên', en: 'Sessions' })} data-sessions className="flex max-h-[45vh] flex-col gap-1 overflow-auto p-0.5">
         {sessions.map(({ tab, desk }) => <Session key={tab.id} task={task} tab={tab} desk={desk} onGive={() => give(tab)} />)}
         {agent && (
            <button type="button" onClick={() => give(newChatTab(place, { agent }))} className={SESSION}>
               <AgentLogo agent={agent} className="size-4" />
               <span>{say({ vi: `Chat ${AGENT_NAMES[agent]} mới ở bàn này`, en: `A new ${AGENT_NAMES[agent]} chat on this desk` })}</span>
            </button>
         )}
      </div>
   );
}
const SESSION = 'flex min-h-9 w-full shrink-0 flex-wrap items-center gap-x-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-foreground/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

function Session({ task, tab, desk, onGive }: { task: FlowieTask; tab: Tab; desk: string; onGive: () => void }) {
   const say = useSay();
   return (
      <button type="button" data-give-to={tab.id} onClick={onGive} className={SESSION}>
         <TabIcon tab={tab} />
         <span className="min-w-0 flex-1 truncate">{useTabTitle(tab)}</span>
         <span className="max-w-[45%] truncate text-xs text-muted-foreground">{desk}</span>
         {warningsFor(task, tab).map((one) => <span key={one.en} className="w-full text-xs text-agent-question">{say(one)}</span>)}
      </button>
   );
}

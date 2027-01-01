// What opens at the right of a PM's room (DTD-2429): the thread of one job with its chart, the team, or the jobs that are over.
// VI: Phần mở bên phải phòng PM (DTD-2429): luồng của một việc kèm sơ đồ, đội, hoặc các việc đã qua.
import { ChevronDown, ChevronRight, GitMerge, GitPullRequest, TriangleAlert, Workflow, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { KINDS, type StepAccess, type StepKind, type Words } from '../ai/flow';
import type { Job, RoleSet } from '../ai/flow-plan';
import { isCustom } from '../ai/custom-agent';
import type { AgentId, Tab } from '../ai/types';
import { api } from './api';
import { ACCESS_WORDS } from './flow-words';
import { readLog, useFlows, useLogs, useRoom } from './flows';
import { AskCard, BotCard, ChoicesCard, CommandsChoice, Hint, leadOf, membersOf, Press, useBusy, useClock, useFlash, useTail, type OpenThread } from './PmRoom';
import { PmChanges } from './PmChanges';
import { PmChart } from './PmChart';
import { choicesOf, isFull, liveIn, meetsOf, nameOfTask, opened, pmName, standingOf, tookWords, usePm, type RoomNow } from './pm-room';
import { agentWord, useApp, useSay, useUsableAgents } from './store';
import { Bot, Dots } from './TeamBot';
import { TeamComposer } from './TeamComposer';
import { Broken, dayWords, Message } from './TeamRoom';
import { flowName, ledRun, membersIn, standing, talksOf, type Member, type Naming } from './team-room';
import { cn, Dialog, IconButton } from './ui';

export type Open = { job: string; view?: 'diff' } | 'team' | 'past';
type Props = { tab: Tab; room: RoomNow; flash?: { id: string }; steps: Member[]; open: Open; small: boolean; visible: boolean; root: RefObject<HTMLElement | null>; onOpen: OpenThread; onClose: () => void; onSetup: () => void };

export function PmSide(props: Props) {
   const { open, small, root, onClose } = props;
   const box = useRef<HTMLElement>(null);
   // The keyboard goes in with what was opened by a button, and back to that button; someone who types is left where they are.
   // VI: Bàn phím đi vào cùng phần được mở bằng nút, rồi về lại nút đó; người đang gõ thì để yên chỗ của họ.
   useEffect(() => {
      const from = document.activeElement;
      if (!(from instanceof HTMLElement) || !root.current?.contains(from) || (from instanceof HTMLTextAreaElement && !small)) return;
      box.current!.focus({ preventScroll: true });
      return () => {
         if (from.isConnected) requestAnimationFrame(() => (document.activeElement === document.body || !document.activeElement) && from.focus({ preventScroll: true }));
      };
   }, []);
   return (
      <aside
         ref={box} tabIndex={-1} data-pm-side={typeof open === 'string' ? open : 'job'}
         // A dialog asked from here lies outside it on the page and closes by itself. VI: Hộp thoại mở từ đây nằm ngoài nó trên trang và tự đóng.
         onKeyDown={(event) => event.key === 'Escape' && !event.defaultPrevented && event.currentTarget.contains(event.target as Node) && (event.preventDefault(), event.stopPropagation(), onClose())}
         className={cn('team-side flex min-h-0 flex-col outline-none', small ? 'absolute inset-0 z-[5] bg-background' : 'w-[min(432px,46%)] shrink-0 border-l border-border bg-foreground/2')}
      >
         {open === 'team' ? <Team {...props} /> : open === 'past' ? <Past {...props} /> : <Thread {...props} job={open.job} at={open} />}
      </aside>
   );
}

const Top = ({ title, onClose, children, under }: { title: ReactNode; onClose: () => void; children?: ReactNode; under?: ReactNode }) => {
   const say = useSay();
   return (
      <header className="grid shrink-0 gap-2 border-b border-border pt-[11px] pr-2.5 pl-4">
         <div className={cn('flex items-start gap-1.5', !under && 'pb-[11px]')}>
            <h3 className="m-0 min-w-0 flex-1 pt-[3px] text-sm leading-[1.4] font-semibold [overflow-wrap:anywhere]">{title}</h3>
            {children}
            <IconButton label={say({ vi: 'Đóng', en: 'Close' })} className="size-7" onClick={onClose}><X /></IconButton>
         </div>
         {under}
      </header>
   );
};
const Code = ({ children }: { children?: string }) => (children ? <code className="mr-1.5 font-mono text-xs font-normal text-muted-foreground">{children}</code> : null);

const VIEWS = { log: { vi: 'Trao đổi', en: 'Messages' }, chart: { vi: 'Sơ đồ', en: 'Chart' }, diff: { vi: 'Thay đổi', en: 'Changes' } };
function Thread({ tab, room, flash, job: id, at: wanted, visible, small, onClose }: Props & { job: string; at: { view?: 'diff' } }) {
   const say = useSay();
   const job = room.jobs.find((one) => one.id === id);
   const run = useFlows((state) => state.runs.find((one) => one.id === id));
   const news = useFlows((state) => state.news);
   const { done } = useRoom(tab.worktreeId);
   const log = useLogs((logs) => logs[id]);
   const [view, setView] = useState<'log' | 'chart' | 'diff'>(wanted.view ?? 'log');
   // Each press that leads here says what to show. VI: Mỗi lần bấm dẫn tới đây đều nói cần xem gì.
   useEffect(() => setView(wanted.view ?? 'log'), [wanted]);
   const [giving, setGiving] = useState(false);
   const { busy, run: go } = useBusy();
   const { box, inner, stuck, onScroll } = useTail();
   useFlash(box, stuck, flash);
   const born = useRef(Date.now());
   const over = !job || job.state === 'done' || job.state === 'stopped';
   useEffect(() => void (visible && readLog(id)), [visible, id, news]);
   const members = useMemo(() => (run ? ledRun(run).steps : membersIn(log ?? [])), [run, log]);
   const past = done.find((one) => one.id === id);
   const task = job?.task ?? run?.task ?? past?.task;
   const name = task ? nameOfTask(task) : '';
   // Led by its own chat, as before the PM: it is written to there and can only be ended. VI: Do chat riêng dẫn, như trước khi có PM: nhắn cho chat đó và chỉ kết thúc được.
   const lead = job?.lead ?? (job ? undefined : run?.lead);
   // The PM's own jobs call it as the room does now; a chat that leads keeps the name its flow gives. VI: Việc của PM gọi PM như phòng đang gọi; chat tự dẫn thì giữ tên do quy trình đặt.
   const own = lead ? undefined : room.pm.name;
   const named = useCallback<Naming>((one) => (one.kind === 'in' && own ? own : flowName(one)), [own]);
   const talks = useMemo(() => talksOf(log ?? [], named), [log, named]);
   const waits = job?.state === 'queue';
   const now = useClock();
   const words = job && say(standingOf(job, room, now));
   const said = usePm((state) => state.lines[room.desk]);
   // Nothing to read before a commit was made. VI: Chưa có commit thì chưa có gì để đọc.
   const views = (['log', 'chart', ...(run?.commit ? ['diff' as const] : [])] as const);
   return (
      <>
         <Top
            title={<><Code>{task?.identifier}</Code>{task?.title ?? say({ vi: 'Việc này không còn', en: 'This job is gone' })}</>} onClose={onClose}
            under={<>
               {job && (job.pull || !!job.overlaps?.length) && (
                  <div data-pm-links className="grid justify-items-start gap-1 text-[12.5px] text-muted-foreground">
                     {job.pull && <button type="button" data-pull={job.pull.state} title={job.pull.url} onClick={() => api.app.openLink(job.pull!.url)} className="inline-flex items-center gap-1.5 rounded-sm hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring">{job.pull.state === 'merged' ? <GitMerge aria-hidden className="size-[13px] text-agent-done" /> : <GitPullRequest aria-hidden className="size-[13px]" />}Pull request #{job.pull.number} · {job.pull.state === 'merged' ? say({ vi: 'đã gộp', en: 'merged' }) : say({ vi: 'đang mở', en: 'open' })}</button>}
                     {meetsOf(job).map((words, at) => <Hint key={job.overlaps![at]!.job} icon={<TriangleAlert aria-hidden className="text-agent-question" />}><span data-meets>{say(words)}: {job.overlaps![at]!.files.slice(0, 3).join(', ')}{job.overlaps![at]!.files.length > 3 && '…'}</span></Hint>)}
                  </div>
               )}
               <div role="tablist" aria-label={say({ vi: 'Xem', en: 'View' })} className="-ml-2 flex gap-0.5" onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  const next = views[(views.indexOf(view) + (event.key === 'ArrowRight' ? 1 : views.length - 1)) % views.length]!;
                  setView(next);
                  event.currentTarget.querySelector<HTMLElement>(`[data-view=${next}]`)?.focus();
               }}>
                  {views.map((one) => (
                     <button key={one} type="button" data-view={one} role="tab" aria-selected={view === one} tabIndex={view === one ? 0 : -1} onClick={() => setView(one)} className={cn('relative h-8 rounded-md px-[9px] text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', view === one ? 'font-medium text-foreground after:absolute after:inset-x-[9px] after:-bottom-px after:h-0.5 after:rounded-sm after:bg-foreground' : 'text-muted-foreground hover:text-foreground')}>{say(VIEWS[one])}</button>
                  ))}
               </div>
            </>}
         >
            {job && !over && !lead && (job.state === 'paused' ? <Press small disabled={busy} onClick={() => go(api.pm.resume(room.desk, id))}>{say({ vi: 'Làm tiếp', en: 'Go on' })}</Press>
               : job.problem ? <Press small disabled={busy} onClick={() => go(api.pm.resume(room.desk, id))}>{say({ vi: 'Thử lại', en: 'Try again' })}</Press>
               : waits ? <Press small disabled={busy} onClick={() => go(api.pm.first(room.desk, id))}>{say({ vi: 'Cho chạy trước', en: 'Put it first' })}</Press>
               : job.state === 'broken' ? !job.asks.length && <Press small disabled={busy} onClick={() => go(api.pm.resume(room.desk, id))}>{say({ vi: 'Chạy lại', en: 'Run again' })}</Press>
               : <Press small disabled={busy} onClick={() => go(api.pm.pause(room.desk, id))}>{say({ vi: 'Tạm dừng', en: 'Pause' })}</Press>)}
            {!over && (lead || waits || job.state === 'paused' || job.state === 'broken') && <Press small disabled={busy} onClick={() => (waits ? go(api.flows.unqueue(room.desk, id)) : setGiving(true))}>{lead && !waits ? say({ vi: 'Dừng', en: 'Stop' }) : say({ vi: 'Bỏ việc', en: 'Give up' })}</Press>}
         </Top>
         {view === 'chart' && (run ? <PmChart tab={tab} run={run} job={job} steps={members} /> : (
            <p className="m-auto px-6 text-center text-muted-foreground">{over ? say({ vi: 'Việc đã qua chỉ còn phần trao đổi.', en: 'Of a job that is over only the messages are kept.' }) : say({ vi: 'Việc chưa bắt đầu nên chưa có sơ đồ.', en: 'It has not begun, so there is no chart yet.' })}</p>
         ))}
         {view === 'diff' && <PmChanges job={id} commit={run?.commit} />}
         <div ref={box} hidden={view !== 'log'} onScroll={onScroll} tabIndex={0} role="log" aria-label={say({ vi: `Trao đổi về ${name}`, en: `Messages about ${name}` })} data-pm-thread={id} className="min-h-0 flex-1 overflow-y-auto px-4 pt-3.5 pb-4 text-[13.5px] leading-[1.55] outline-none [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
            <div ref={inner} className="flex min-h-full flex-col gap-[15px]">
               {talks.map((talk) => <Message key={talk.key} talk={talk} steps={members} live={!over} fresh={talk.at > born.current} worktreeId={run?.worktreeId ?? past?.worktreeId ?? ''} bare name={named} />)}
               {log && !talks.length && <p className="m-auto text-center text-muted-foreground">{say({ vi: 'Chưa ai làm việc này.', en: 'Nobody has worked on this yet.' })}{waits && <><br />{words}{isFull(room) && say({ vi: '. Đổi số này ở bảng Đội.', en: '. The team panel changes that number.' })}</>}</p>}
               {job?.state === 'run' && !job.waits && <div data-pm-now className="flex items-center gap-3.5 text-muted-foreground"><Bot steps={membersOf(room)} id={job.now?.role ?? leadOf(membersOf(room))} pose="work" className="size-[30px]" /><span className="min-w-0">{words}</span>{!job.now?.quiet && !job.asks.length && <Dots />}</div>}
               {job?.now?.quiet && <Stuck key={`${job.now.step} ${job.now.quiet}`} job={id} since={job.now.quiet} nameOf={(step) => say(room.team.find((one) => one.id === job.steps.find((at) => at.id === step)?.role)?.name ?? { vi: 'Bot', en: 'The bot' })} />}
               {job?.state === 'paused' && <Hint>{words}</Hint>}
               {job?.waits?.map((ask) => {
                  const role = room.team.find((one) => one.id === job.steps.find((step) => step.id === ask.step)?.role);
                  return <BotCard key={ask.approval.id} ask={ask} steps={membersOf(room)} role={role?.id} name={role ? say(role.name) : agentWord(ask.agent)} mark={false} />;
               })}
               {job?.asks.map((ask) => <AskCard key={ask.id} desk={room.desk} job={job} onOpen={(next) => next && setView(next)} mark={false} item={{ kind: 'ask', key: ask.id, job: id, ask, open: true }} />)}
               {said?.map((line) => line.kind === 'choices' && line.job === id && choicesOf(room, [], line).open && <ChoicesCard key={line.card} desk={room.desk} line={line} open mark={false} />)}
               {/* One the app leads has a question of its own then. VI: Việc do app dẫn thì khi đó có câu hỏi riêng. */}
               {job?.state === 'broken' && !job.asks.length && lead && run && <Broken run={ledRun(run)} />}
            </div>
         </div>
         {lead && run && !over && <TeamComposer run={ledRun(run)} hidden={view !== 'log'} narrow />}
         <Dialog open={giving} onClose={() => setGiving(false)} role="alertdialog" width="w-[440px]">
            <h2 className="m-0 text-lg font-semibold">{say({ vi: `Bỏ ${name}?`, en: `Give up ${name}?` })}</h2>
            <p className={cn('mt-1 mb-4 text-muted-foreground', small && 'text-sm')}>{say({ vi: 'Các bot đang làm sẽ dừng. Phần đã làm vẫn còn trong worktree. Việc này không tiếp tục lại được.', en: 'The bots at work stop. What they did stays in the worktree. This job cannot go on again.' })}</p>
            <div className="flex justify-end gap-2">
               <Press autoFocus onClick={() => setGiving(false)}>{say({ vi: 'Không bỏ', en: 'Keep it' })}</Press>
               <Press look="main" onClick={() => (go(api.flows.stop(id)), setGiving(false))}>{say({ vi: 'Bỏ việc', en: 'Give up' })}</Press>
            </div>
         </Dialog>
      </>
   );
}

// What a bot is there for, in a few words; one the person described says that. VI: Một bot để làm gì, bằng vài chữ; bot người dùng tự mô tả thì nói theo mô tả đó.
const TASKS: Partial<Record<StepKind, Words>> = {
   in: { vi: 'Nói chuyện với bạn, lập kế hoạch. Chỉ đọc code.', en: 'Talks with you, makes plans. Only reads code.' }, ba: { vi: 'Làm rõ yêu cầu', en: 'Makes requests clear' }, code: { vi: 'Viết code và bài thử', en: 'Writes code and tests' },
   rc: { vi: 'Đọc lại code, trả về nếu chưa đạt', en: 'Reads the code again, sends it back if needed' }, rs: { vi: 'Tìm lỗi bảo mật, trả về nếu chưa đạt', en: 'Looks for security faults, sends it back if needed' },
   test: { vi: 'Thử màn hình', en: 'Tries the screens' }, doc: { vi: 'Viết tài liệu', en: 'Writes the documents' }, dep: { vi: 'Deploy, sau khi bạn bấm', en: 'Deploys, after you press' },
};
const SELECT = 'h-8 w-full rounded-lg border border-border bg-card px-2 text-foreground outline-none focus-visible:border-ring';
function Team({ room, steps, onClose, onSetup }: Props) {
   const say = useSay();
   const name = useApp((state) => state.listings.find(({ repo }) => repo.id === room.desk.split('::')[0])?.repo.displayName ?? '');
   const agents = useUsableAgents().filter(({ id, installed }) => installed && !isCustom(id));
   const [edit, setEdit] = useState('');
   const { busy, run } = useBusy();
   const { desk, pm, team, most } = room;
   const live = liveIn(room);
   const choices = (now: AgentId | undefined, all: AgentId[]) => (!now || all.includes(now) ? all : [now, ...all]).map((id) => <option key={id} value={id} className="bg-popover">{agentWord(id)}</option>);
   const rows = [{ id: leadOf(steps), kind: 'in' as const, name: pmName(room), agent: pm.agent, model: pm.model, access: 'read' as StepAccess }, ...team.filter(({ kind }) => kind !== 'gate' && kind !== 'in')];
   return (
      <>
         <Top title={say({ vi: `Đội của ${name}`, en: `The team of ${name}` })} onClose={onClose} />
         <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-4 pt-3.5 pb-4 text-[13.5px] [scrollbar-width:thin]">
            <div className="flex min-h-[38px] items-center gap-2.5">
               <span className="flex-1">{say({ vi: 'Số việc cùng lúc', en: 'Jobs at once' })}</span>
               <span role="group" aria-label={say({ vi: 'Số việc cùng lúc', en: 'Jobs at once' })} className="inline-flex gap-0.5 rounded-[9px] bg-foreground/5 p-0.5">
                  {[...new Set([1, 2, 3, most])].map((count) => <button key={count} type="button" aria-disabled={busy} aria-pressed={count === most} onClick={() => !busy && run(api.flows.most(desk, count))} className={cn('h-[27px] rounded-[7px] px-[11px] text-[13px] focus-visible:outline-2 focus-visible:outline-ring', count === most ? 'bg-card text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.12)]' : 'text-muted-foreground hover:text-foreground')}>{count}</button>)}
               </span>
            </div>
            <CommandsChoice value={room.commands} busy={busy} onChoose={(choice) => run(api.pm.commands(desk, choice))} />
            <div className="my-2 h-px shrink-0 bg-border" />
            {rows.map((role) => {
               const lead = role.kind === 'in';
               const open = edit === role.id;
               const busyWith = live.filter((job) => job.state === 'run' && job.now?.role === role.id);
               // Only what the person set is sent, and always, even when it is what the flow or the project gives now: a chosen access never widens by itself, and what was not chosen goes on
               // following them. VI: Chỉ gửi những gì người dùng đã đặt, và luôn gửi, kể cả khi trùng với quy trình hay dự án lúc này: mức quyền đã chọn không bao giờ tự nới rộng, còn phần không chọn vẫn
               // VI: đổi theo quy trình và dự án.
               const chosen = 'set' in role ? role.set : undefined;
               const own = !!chosen?.access;
               const set = (more: RoleSet) => run(api.pm.team(desk, role.id, { ...chosen, ...more }));
               return (
                  <div key={role.id} data-pm-role={role.id} className={cn('-mx-2 rounded-xl', open && 'bg-foreground/5')}>
                     <button type="button" aria-expanded={open} onClick={() => setEdit(open ? '' : role.id)} className="flex w-full items-center gap-4 rounded-xl py-1.5 pr-2.5 pl-3 text-left hover:bg-foreground/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                        <Bot steps={steps} id={role.id} pose={busyWith.length ? 'work' : 'wait'} className="size-11" />
                        <span className="min-w-0 flex-1"><b className="block truncate text-sm font-medium">{say(role.name)}</b><small className="block truncate text-[12.5px] text-muted-foreground">{busyWith.length ? say({ vi: `đang làm ${busyWith.map(({ task }) => nameOfTask(task)).join(', ')}`, en: `at work on ${busyWith.map(({ task }) => nameOfTask(task)).join(', ')}` }) : lead || !('what' in role) || role.what === KINDS[role.kind].what.vi ? say(TASKS[role.kind] ?? KINDS[role.kind].what) : role.what}</small></span>
                        {open ? <ChevronDown aria-hidden className="size-4 text-muted-foreground" /> : <ChevronRight aria-hidden className="size-4 text-muted-foreground" />}
                     </button>
                     {open && (
                        <div className="grid gap-[9px] pt-0.5 pr-3.5 pb-3.5 pl-[72px] text-[13px]">
                           <p className="m-0">{lead ? say(KINDS.in.what) : 'what' in role && role.what === KINDS[role.kind].what.vi ? say(KINDS[role.kind].what) : 'what' in role ? role.what : ''}</p>
                           {role.agent && <label className="grid gap-[3px]"><span className="text-xs text-muted-foreground">Agent</span><select aria-disabled={busy} value={role.agent} onChange={({ target }) => !busy && (lead ? run(opened(desk).then(() => api.pm.choose(desk, target.value as AgentId))) : set({ agent: target.value as AgentId, model: undefined }))} className={SELECT}>{choices(role.agent, agents.map(({ id }) => id).filter((id) => !lead || id === 'claude' || id === 'codex'))}</select></label>}
                           {!lead && <label className="grid gap-[3px]"><span className="text-xs text-muted-foreground">{say({ vi: 'Quyền', en: 'Access' })}</span><select aria-disabled={busy} value={own ? role.access : ''} onChange={({ target }) => !busy && set({ access: (target.value || undefined) as StepAccess | undefined })} className={SELECT}><option value="" className="bg-popover">{say({ vi: 'Theo dự án', en: 'As the project' })}{!own && `: ${say(ACCESS_WORDS[role.access][0])}`}</option>{(Object.keys(ACCESS_WORDS) as StepAccess[]).map((one) => <option key={one} value={one} className="bg-popover">{say(ACCESS_WORDS[one][0])}</option>)}</select></label>}
                           {'asks' in role && role.asks && <p className="m-0 text-agent-question">{say({ vi: 'Agent này vẫn hỏi trước từng lệnh: nó không có mức quyền nào vừa tự chạy vừa bị giới hạn.', en: 'This agent still asks before each command: it has no access that both runs alone and stays limited.' })}</p>}
                           <p className="m-0 text-muted-foreground">{lead ? say({ vi: 'PM chỉ đọc code. Nó không sửa file và không duyệt thay bạn.', en: 'The PM only reads code. It changes no files and approves nothing for you.' }) : role.kind === 'dep' ? say({ vi: 'Dù chọn gì, gộp và deploy vẫn chờ bạn bấm.', en: 'Whatever you choose, merge and deploy still wait for your press.' }) : say({ vi: 'Hạ quyền có tác dụng ngay. Tăng quyền, đổi agent hay model dùng từ việc sau.', en: 'Lower access takes effect at once. Higher access, another agent or model are used from the next job on.' })}</p>
                        </div>
                     )}
                  </div>
               );
            })}
            <div className="my-2 h-px shrink-0 bg-border" />
            <Press small className="self-start" onClick={onSetup}><Workflow aria-hidden />{say({ vi: 'Xem và sửa quy trình', en: 'See and change the flows' })}</Press>
         </div>
      </>
   );
}

// Every job that is over, also those from before the PM. VI: Mọi việc đã qua, kể cả những việc từ trước khi có PM.
function Past({ tab, room, onOpen, onClose }: Props) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const { done } = useRoom(tab.worktreeId);
   const ended = room.jobs.filter((job): job is Job & { endedAt: number } => (job.state === 'done' || job.state === 'stopped') && !!job.endedAt && !done.some(({ id }) => id === job.id));
   const all = [...ended.map(({ id, task, endedAt, state }) => ({ id, task, endedAt, state: state as 'done' | 'stopped' })), ...done].toSorted((one, other) => other.endedAt - one.endedAt);
   return (
      <>
         <Top title={say({ vi: 'Các việc đã qua', en: 'Past jobs' })} onClose={onClose} />
         <div className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]">
            {all.map((one) => (
               <button key={one.id} type="button" data-past={one.id} onClick={() => onOpen(one.id)} className="flex min-h-[38px] w-full items-center gap-3 rounded-[9px] px-2 text-left text-[13.5px] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                  <span className="min-w-0 flex-1 truncate"><Code>{one.task.identifier}</Code>{one.task.title}</span>
                  <small className="shrink-0 text-xs text-muted-foreground">{say(standing(one).words)}, {dayWords(one.endedAt, lang).toLowerCase()}</small>
               </button>
            ))}
            {!all.length && <p className="m-0 px-2 py-2 text-muted-foreground">{say({ vi: 'Chưa có việc nào xong.', en: 'No job is over yet.' })}</p>}
         </div>
      </>
   );
}

// The command of a bot that has been quiet, shown only when the app knows that it runs. The press ends the turn of that bot and nothing else.
// VI: Lệnh của một bot đang im lặng, chỉ hiện khi app biết chắc nó đang chạy. Lần bấm chỉ ngắt lượt của bot đó, không dừng gì khác.
function Stuck({ job, since, nameOf }: { job: string; since: number; nameOf: (step: string) => string }) {
   const say = useSay();
   const now = useClock();
   const { busy, run } = useBusy();
   const [all, setAll] = useState<Awaited<ReturnType<typeof api.flows.running>>>([]);
   useEffect(() => {
      let here = true;
      void api.flows.running(job).then((found) => here && setAll(found), () => {});
      return () => void (here = false);
   }, [job]);
   return all.map(({ id, step, command, since: began, last }) => {
      const [took, ago] = [tookWords(now - began), tookWords(now - since)];
      return (
         <section key={id} data-stuck={step} aria-label={say({ vi: 'Lệnh đang chạy', en: 'The command that runs' })} className="grid justify-items-start gap-1.5 rounded-[14px] border border-border bg-card px-3.5 py-3">
            <b className="font-semibold">{say({ vi: `Đang chạy ${took.vi}`, en: `Running for ${took.en}` })}</b>
            <code className="max-h-24 max-w-full overflow-y-auto text-[12.5px] whitespace-pre-wrap [overflow-wrap:anywhere]">{command}</code>
            {last && <span className="text-muted-foreground [overflow-wrap:anywhere]">{say({ vi: `Dòng cuối, ${ago.vi} trước: “${last}”`, en: `Last line, ${ago.en} ago: “${last}”` })}</span>}
            <Press small disabled={busy} onClick={() => run(api.flows.unstick(job, step, id).then(() => setAll((left) => left.filter((one) => one.id !== id))))}>{say({ vi: `Ngắt lệnh, bảo ${nameOf(step)} thử cách khác`, en: `Stop it, have ${nameOf(step)} try another way` })}</Press>
         </section>
      );
   });
}

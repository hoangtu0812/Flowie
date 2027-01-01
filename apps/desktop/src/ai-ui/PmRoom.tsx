// The room of a project's PM (DTD-2429): one conversation, the jobs under way over it, and one job's thread, the team or the past jobs at the
// right (PmSide.tsx). What is shown comes from the daemon's data (pm-room.ts). Merging and deploying are allowed by a button only; a typed
// message carries the plan card that was in sight, and the daemon decides whether it is a yes.
// VI: Phòng PM của một dự án (DTD-2429): một cuộc trò chuyện, các việc đang làm nằm phía trên, và luồng của một việc, đội hoặc các việc cũ ở bên
// VI: phải (PmSide.tsx). Những gì hiện ra lấy từ dữ liệu của daemon (pm-room.ts). Gộp và deploy chỉ cho phép bằng nút; tin gõ mang theo thẻ kế
// VI: hoạch đang nằm trong tầm mắt, và daemon quyết định đó có phải lời đồng ý không.
import { ArrowUp, Check, ChevronRight, CircleCheck, Clock, GitBranch, GitMerge, GitPullRequest, History, Info, Lock, MessageCircle, Paperclip, Pause, Rocket, ShieldCheck, SquareTerminal, TriangleAlert, Undo2, UserRound } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { KINDS, MERGE, SMALL, type StepKind, type Words } from '../ai/flow';
import { needsChoice, roleOf, type Commands, type Job, type Plan, type PlanStep, type PmRoom, type RoomLine } from '../ai/flow-plan';
import { isShell, runsTests } from '../ai/shell-tool';
import type { AgentId, Tab } from '../ai/types';
import { api } from './api';
import { ApprovalCard } from './chat/Approval';
import { AttachmentChip, useAttached } from './chat/Attachment';
import { Markdown, OpenFile, OpenJob } from './chat/Markdown';
import { deskOf } from './desk-of';
import { ACCESS_WORDS } from './flow-words';
import { wordsOf } from './flow-setup';
import { act, roomOf, useFlows } from './flows';
import { still } from './motion';
import { useBots } from './pm-bots';
import { OneFile, useChanges } from './PmChanges';
import { PmSide, type Open } from './PmSide';
import { UNREVIEWED, cardInSight, choosing, countsOf, enter, inView, inWords, itemsOf, linkJobs, liveIn, low, meetsOf, nameOfTask, needsYou, opened, pmName, readLines, refreshRooms, roleIn, setWords, shownFor, standingOf, tookWords, unreviewed, usePm, whereOf, type BotAsk, type Item, type JobNow, type RoomNow } from './pm-room';
import { agentWord, newTab, openSettings, showProblem, useApp, useSay, useUsableAgents, worktreeById } from './store';
import { Bot, Dots } from './TeamBot';
import { Held } from './TeamQueue';
import { dayOf, dayWords, timeOf } from './TeamRoom';
import { teamOf, withLead, type Member, type Pose } from './team-room';
import { TileButtons } from './Tile';
import { cn, IconButton } from './ui';

// Opens the thread of a job, or what it changed. VI: Mở luồng của một việc, hoặc phần việc đó đã đổi.
export type OpenThread = (job: string, view?: 'diff') => void;
// Narrower than this, what opens at the right lies over the room. VI: Hẹp hơn mức này thì phần mở bên phải nằm đè lên phòng.
const NARROW = 760;
// How many lines of the journal are drawn, and how many more a press brings. VI: Vẽ bao nhiêu dòng nhật ký, và mỗi lần bấm thêm bao nhiêu.
const LINES = 200;
const NO_LINES: RoomLine[] = [];

const LOOKS = { usual: 'bg-foreground/8 hover:bg-foreground/14', main: 'bg-primary text-primary-foreground hover:opacity-90', ask: 'bg-agent-question text-background hover:opacity-90', quiet: 'text-muted-foreground hover:bg-foreground/8 hover:text-foreground' };
// While what it asked for is under way it takes no press but keeps the keyboard: the browser takes the focus from a `disabled` button and never gives it back,
// so Escape would not reach the thread. VI: Trong lúc việc nó yêu cầu đang chạy, nút không nhận bấm nhưng vẫn giữ bàn phím: trình duyệt lấy tiêu điểm khỏi nút
// VI: `disabled` và không trả lại, nên Escape sẽ không tới được luồng việc.
export const Press = ({ look = 'usual', small, disabled, onClick, className, ...more }: ComponentProps<'button'> & { look?: keyof typeof LOOKS; small?: boolean }) => (
   <button type="button" {...more} aria-disabled={disabled || more['aria-disabled']} onClick={disabled ? (event) => event.preventDefault() : onClick} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-[9px] font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-disabled:opacity-50 [&_svg]:size-[15px] [&_svg]:shrink-0', small ? 'min-h-7 px-[11px] py-0.5 text-[13px]' : 'min-h-8 px-[13px] py-1 text-[13.5px]', LOOKS[look], className)} />
);
export const Hint = ({ icon, children }: { icon?: ReactNode; children: ReactNode }) => <div className="flex items-start gap-1.5 text-[12.5px] leading-[18px] text-muted-foreground [&>svg]:mt-[2.5px] [&>svg]:size-[13px] [&>svg]:shrink-0">{icon}<span className="min-w-0 [overflow-wrap:anywhere]">{children}</span></div>;
export const ToThread = ({ icon, ok, onOpen, children }: { icon?: ReactNode; ok?: boolean; onOpen?: () => void; children: ReactNode }) => (
   <button type="button" data-to-thread disabled={!onOpen} onClick={onOpen} className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-[9px] bg-foreground/5 pr-2.5 pl-1.5 text-[13px] text-muted-foreground enabled:hover:bg-foreground/8 enabled:hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-3.5 [&_svg]:shrink-0">
      <span className={cn('flex', ok && 'text-agent-done')}>{icon ?? (ok ? <Check /> : <MessageCircle />)}</span><span className="truncate">{children}</span>
   </button>
);
const WARNS = 'text-[color-mix(in_srgb,var(--agent-question)_80%,var(--foreground))]';
// A kind by one short word, where a name has little room; a name the person gave stays. VI: Loại bước bằng một chữ ngắn, ở chỗ hẹp; tên người dùng đặt thì giữ nguyên.
const SHORT: Partial<Record<StepKind, Words>> = { rc: { vi: 'Review', en: 'Review' }, test: { vi: 'Kiểm thử', en: 'Test' } };
const shortName = ({ kind, name }: { kind: StepKind; name: Words }) => (name.vi === KINDS[kind].name.vi && name.en === KINDS[kind].name.en && SHORT[kind]) || name;
// Now, told again twice a minute, for what says how long something has gone on. VI: Thời điểm hiện tại, báo lại mỗi nửa phút, cho những chỗ ghi đã bao lâu.
export function useClock() {
   const [now, setNow] = useState(Date.now);
   useEffect(() => {
      const timer = setInterval(() => setNow(Date.now()), 30_000);
      return () => clearInterval(timer);
   }, []);
   // What just came in is never in the future. VI: Thứ vừa tới không bao giờ nằm ở tương lai.
   return Math.max(now, Date.now());
}
export const membersOf = (room: PmRoom): Member[] => withLead(room.team, room.pm.agent);
export const leadOf = (steps: Member[]) => steps.find(({ kind }) => kind === 'in')!.id;

// Stays at the end while more comes, until the person goes up. VI: Ở yên cuối khi có thêm nội dung, tới khi người dùng cuộn lên.
export function useTail() {
   const box = useRef<HTMLDivElement>(null);
   const inner = useRef<HTMLDivElement>(null);
   const stuck = useRef(true);
   const last = useRef({ top: 0, height: 0 });
   useLayoutEffect(() => {
      const end = () => {
         if (stuck.current) box.current!.scrollTop = box.current!.scrollHeight;
         last.current = { top: box.current!.scrollTop, height: box.current!.scrollHeight };
      };
      end();
      const observer = new ResizeObserver(end);
      observer.observe(inner.current!);
      observer.observe(box.current!);
      return () => observer.disconnect();
   }, []);
   const onScroll = () => {
      const { scrollTop: top, scrollHeight: height, clientHeight } = box.current!;
      if (height - top - clientHeight < 60) stuck.current = true;
      else if (top < last.current.top && height === last.current.height) stuck.current = false;
      last.current = { top, height };
   };
   return { box, inner, stuck, onScroll };
}

// The card a button leads to comes to the middle, takes the keyboard and lights up, once for each press and when it is there: a room just
// opened still reads its journal. VI: Thẻ mà một nút dẫn tới được đưa vào giữa, nhận bàn phím và sáng lên, mỗi lần bấm một lần và khi thẻ đã có:
// VI: phòng vừa mở còn đang đọc nhật ký.
export function useFlash(box: RefObject<HTMLElement | null>, stuck: RefObject<boolean>, flash?: { id: string }) {
   const done = useRef<{ id: string }>(undefined);
   useEffect(() => {
      const card = flash && done.current !== flash && box.current!.querySelector<HTMLElement>(`[data-card="${CSS.escape(flash.id)}"]`);
      if (!card) return;
      done.current = flash;
      stuck.current = false;
      card.classList.add('pm-flash');
      setTimeout(() => card.classList.remove('pm-flash'), 1700);
      // After the thread that opens with it took the keyboard. VI: Sau khi luồng việc mở cùng nó đã nhận bàn phím.
      requestAnimationFrame(() => {
         card.scrollIntoView({ block: 'center', behavior: still() ? 'instant' : 'smooth' });
         card.focus({ preventScroll: true });
      });
   });
}

// Only Claude and Codex can be the PM. Where the one it runs on is not on this computer or is turned off: the other when that one is there. Nothing while the agents are not listed yet.
// VI: Chỉ Claude và Codex làm PM được. Khi agent PM đang dùng không có trên máy này hoặc đã bị tắt: trả agent còn lại nếu có. Chưa liệt kê xong agent thì không trả gì.
function useMissing(agent: AgentId): { other?: AgentId } | undefined {
   const listed = useApp((state) => state.agents.length > 0);
   const usable = useUsableAgents();
   const has = (id: AgentId) => usable.some((one) => one.id === id && one.installed);
   return listed && !has(agent) ? { other: (['claude', 'codex'] as const).find(has) } : undefined;
}

export function PmRoomView({ tab, rooms, visible, onSetup }: { tab: Tab; rooms: PmRoom[]; visible: boolean; onSetup: () => void }) {
   const say = useSay();
   const call = usePm((state) => state.call);
   const link = useApp((state) => state.link);
   const show = useFlows((state) => state.show);
   const runs = useFlows((state) => state.runs);
   const [chosen, setChosen] = useState('');
   const at = rooms.find(({ desk }) => desk === chosen) ?? rooms[0]!;
   const room = useBots(useMemo(() => [at], [at]))[0]!;
   const { desk } = room;
   const listed = useApp((state) => state.agents.length > 0);
   const able = !useMissing(room.pm.agent) && listed;
   const asking = room.jobs.flatMap(({ waits = [] }) => waits.map(({ chatId }) => chatId)).join(' ');
   useEffect(() => {
      if (!visible || !asking) return;
      usePm.setState((state) => ({ asking: { ...state.asking, [desk]: asking.split(' ') } }));
      return () => usePm.setState((state) => ({ asking: { ...state.asking, [desk]: [] } }));
   }, [visible, desk, asking]);
   const steps = useMemo(() => membersOf(room), [room]);
   const [open, setOpen] = useState<Open>();
   const [flash, setFlash] = useState<{ id: string }>();
   const root = useRef<HTMLDivElement>(null);
   const input = useRef<HTMLTextAreaElement>(null);
   const talk = useRef<HTMLElement>(null);
   const [[width, column], setWidth] = useState([0, 0]);
   useLayoutEffect(() => {
      const observer = new ResizeObserver(() => root.current?.clientWidth && setWidth([root.current.clientWidth, talk.current!.clientWidth]));
      observer.observe(root.current!);
      observer.observe(talk.current!);
      return () => observer.disconnect();
   }, []);
   const small = width < NARROW;
   // What opens beside the talk takes room from its head and its strip too. VI: Phần mở bên cạnh cũng lấy bớt chỗ của đầu phòng và dải việc.
   const narrow = column < NARROW;
   // A task from elsewhere is in the box: the box comes up. VI: Task từ nơi khác đã nằm trong ô nhập: ô nhập hiện lên.
   useEffect(() => {
      if (!visible || !call || !rooms.some((one) => one.desk === call)) return;
      setChosen(call);
      if (small) setOpen(undefined);
      usePm.setState({ call: undefined });
      requestAnimationFrame(() => {
         const box = input.current;
         box?.focus();
         box?.setSelectionRange(box.value.length, box.value.length);
      });
   });
   // A notice, the shelf or the palette asks for one job. VI: Một thông báo, khay hay bảng lệnh yêu cầu xem một việc.
   useEffect(() => {
      if (!visible || !show) return;
      const planned = rooms.find(({ plans }) => plans.some(({ id }) => id === show));
      if (planned) {
         setChosen(planned.desk);
         if (small) setOpen(undefined);
         setFlash({ id: show });
         return useFlows.setState({ show: undefined });
      }
      const at = rooms.find(({ jobs }) => jobs.some(({ id }) => id === show));
      if (!at && !runs.some((run) => run.id === show && roomOf(run) === tab.worktreeId)) return;
      if (at) setChosen(at.desk);
      setOpen({ job: show });
      const ask = room.jobs.concat(at?.jobs ?? []).find(({ id }) => id === show);
      const id = ask?.asks[0]?.id ?? ask?.waits?.[0]?.approval.id ?? (ask && choosing(ask)?.card);
      if (id) setFlash({ id });
      useFlows.setState({ show: undefined });
   });
   useEffect(() => {
      // Each visit, and again under another daemon. When it failed the next visit or what is sent asks again; the room shows its journal
      // without it. VI: Mỗi lần vào phòng, và lần nữa khi có daemon khác. Lỗi thì lần vào sau hoặc lần gửi sau hỏi lại; không có nó phòng vẫn hiện nhật ký.
      if (visible && able) void enter(desk).catch(showProblem);
   }, [visible, desk, link, able]);
   const openJob: OpenThread = (job, view) => (setFlash(undefined), setOpen({ job, ...(view && { view }) }));
   // A card that is gone once answered leaves the keyboard in the room. VI: Thẻ biến mất sau khi trả lời thì bàn phím vẫn ở lại trong phòng.
   const last = useRef<Element>(undefined);
   useEffect(() => {
      const gone = last.current;
      if (!visible || !gone || gone.isConnected || gone.closest('[data-pm-side]') || (document.activeElement && document.activeElement !== document.body)) return;
      last.current = undefined;
      (root.current!.querySelector<HTMLElement>('[data-pm-thread]') ?? input.current)?.focus({ preventScroll: true });
   });
   const feed = useRef<HTMLDivElement>(null);
   const inSight = (id: string) => {
      const card = feed.current?.querySelector(`[data-card="${CSS.escape(id)}"]`)?.getBoundingClientRect();
      const box = feed.current?.getBoundingClientRect();
      return !!box && !!card && inView({ y: card.top, height: card.height }, { top: box.top, tall: box.height }) && !(small && open);
   };
   return (
      <div ref={root} onFocus={({ target }) => void (last.current = target)} data-pm-room={desk} data-beat={4} className="relative flex min-h-0 flex-1 leading-normal">
         <section ref={talk} inert={small && !!open} aria-label={say({ vi: 'Phòng PM', en: 'The PM’s room' })} className="flex min-w-0 flex-1 flex-col">
            <Head tab={tab} room={room} rooms={rooms} steps={steps} small={narrow} open={open} onOpen={setOpen} onChoose={(next) => (setOpen(undefined), setChosen(next))} />
            <Strip room={room} steps={steps} small={narrow} open={open} onOpen={openJob} onAnswer={(job) => {
               const id = waitingCard(job);
               if (id) setFlash({ id });
               else openJob(job.id);
            }} />
            <Held desk={tab.worktreeId} className="mx-3 mt-1.5 rounded-xl bg-agent-question/8 px-3 py-1.5" />
            <Feed key={desk} room={room} steps={steps} visible={visible} flash={flash} outer={feed} onOpen={openJob} />
            <PmBar room={room} />
            <Box key={`box ${desk}`} room={room} input={input} inSight={inSight} />
         </section>
         {open && <PmSide key={typeof open === 'string' ? open : open.job} tab={tab} room={room} steps={steps} open={open} small={small} visible={visible} flash={flash} root={root} onOpen={openJob} onClose={() => setOpen(undefined)} onSetup={onSetup} />}
      </div>
   );
}

function Head({ tab, room, rooms, steps, small, open, onOpen, onChoose }: { tab: Tab; room: RoomNow; rooms: PmRoom[]; steps: Member[]; small: boolean; open?: Open; onOpen: (open?: Open) => void; onChoose: (desk: string) => void }) {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const nameOf = (desk: string) => listings.find(({ repo }) => repo.id === desk.split('::')[0])?.repo.displayName ?? worktreeById(desk)?.displayName ?? '';
   const { pm, team } = room;
   const live = liveIn(room);
   const pose: Pose = pm.state === 'limit' || pm.state === 'failed' ? 'back' : live.some(needsYou) || room.plans.length ? 'ask' : pm.state === 'work' ? 'talk' : 'wait';
   const words = say(countsOf(room));
   const label = say({ vi: 'Xem đội', en: 'See the team' });
   // It stands still until the person answers it. VI: Bot đứng yên tới khi người dùng trả lời.
   const asking = (job: JobNow) => !!job.waits || (job.state === 'ask' && !!choosing(job));
   // Five have room: those at work, and of the others the first ones, all in the order of the team. VI: Đủ chỗ cho năm bot: các bot đang làm, rồi những bot đầu trong số còn lại, đều theo thứ tự của đội.
   const bots = teamOf(team).filter(({ kind }) => kind !== 'in').map((bot) => ({ ...bot, asks: live.some((job) => asking(job) && roleIn(job) === bot.id), busy: live.some((job) => (asking(job) ? roleIn(job) : job.state === 'run' ? job.now?.role : undefined) === bot.id) }));
   const faces = new Set([...bots.filter(({ busy }) => busy), ...bots.filter(({ busy }) => !busy)].slice(0, 5));
   const toggle = (what: 'team' | 'past') => onOpen(open === what ? undefined : what);
   return (
      <header data-tile-bar className="team-head relative flex shrink-0 items-center gap-3 pr-2.5 pl-4">
         <Bot steps={steps} id={leadOf(steps)} pose={pose} className="size-11" />
         <div className="min-w-0 flex-1">
            <h2 className="m-0 flex min-w-0 items-center text-[15px] leading-5 font-semibold">
               <span data-pm-name title={say(pmName(room))} className="max-w-[60%] shrink-0 truncate">{say(pmName(room))}</span><span aria-hidden className="shrink-0 whitespace-pre"> · </span>
               {rooms.length > 1 ? (
                  <select aria-label={say({ vi: 'Dự án', en: 'Project' })} value={room.desk} onChange={({ target }) => onChoose(target.value)} className="-ml-1 min-w-0 rounded-md bg-transparent font-semibold hover:bg-foreground/7">
                     {rooms.map(({ desk }) => <option key={desk} value={desk} className="bg-popover">{nameOf(desk)}</option>)}
                  </select>
               ) : <span className="truncate">{nameOf(room.desk)}</span>}
            </h2>
            <div className="flex min-w-0 items-center gap-2 text-[12.5px] leading-[17px] text-muted-foreground"><p role="status" data-pm-counts title={words} className="m-0 max-w-[65%] shrink-0 truncate">{words}</p><Reads room={room} /></div>
         </div>
         <button type="button" data-pm-team title={label} aria-label={label} aria-expanded={open === 'team'} onClick={() => toggle('team')} className="flex h-[50px] shrink-0 items-center rounded-[10px] px-1 hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring aria-expanded:bg-foreground/8">
            {bots.filter((bot) => faces.has(bot)).map(({ id, busy, asks, ...bot }) => {
               if (small && !busy) return null;
               return (
                  <span key={id} data-head-bot={id} className="grid min-w-[42px] max-w-[72px] justify-items-center px-1">
                     <Bot steps={steps} id={id} pose={asks ? 'ask' : busy ? 'work' : 'sleep'} className={cn('size-[26px]', !busy && 'opacity-45')} />
                     <small className={cn('max-w-full truncate text-[11px] leading-[13px]', busy ? 'font-medium' : 'text-muted-foreground')}>{say(shortName(bot))}</small>
                  </span>
               );
            })}
            {small && <span className="px-1 text-[12.5px] text-muted-foreground">{say({ vi: 'Đội', en: 'Team' })}</span>}
         </button>
         <IconButton label={say({ vi: 'Các việc đã qua', en: 'Past jobs' })} active={open === 'past'} expanded={open === 'past'} className="size-9 rounded-[10px]" onClick={() => toggle('past')}><History /></IconButton>
         <TileButtons worktreeId={deskOf(useApp.getState(), tab)} id={tab.id} />
      </header>
   );
}

// Which code the PM reads and how old that is; a press fetches it again. VI: PM đọc code nào và code đó cũ bao lâu; bấm thì lấy lại.
function Reads({ room: { desk, source, fetching } }: { room: PmRoom }) {
   const say = useSay();
   const now = useClock();
   const { busy, run } = useBusy();
   if (!source) return fetching ? <span role="status" data-pm-reads="first" className="inline-flex min-w-0 items-center gap-[5px]"><GitBranch aria-hidden className="size-3 shrink-0" /><span className="truncate">{say({ vi: 'Đang lấy code lần đầu…', en: 'Fetching the code for the first time…' })}</span><Dots /></span> : null;
   const { branch, at, why, behind } = source;
   const old = at ? tookWords(now - at) : undefined;
   const words: Words = why === 'folder' ? (behind ? { vi: `đọc thư mục của bạn, cũ hơn ${branch} ít nhất ${behind} commit`, en: `reads your folder, at least ${behind} ${behind === 1 ? 'commit' : 'commits'} behind ${branch}` } : { vi: 'đọc thẳng thư mục của bạn', en: 'reads your own folder' })
      : why === 'local' ? { vi: `đọc ${branch} trên máy này`, en: `reads ${branch} of this computer` }
      : why ? { vi: `${why === 'signin' ? `git chưa đăng nhập được để lấy ${branch}` : why === 'denied' ? `tài khoản git không có quyền đọc ${branch}` : `không lấy được ${branch}`}, đang đọc bản ${old ? `${old.vi} trước` : 'cũ'}`, en: `${why === 'signin' ? `git could not sign in to fetch ${branch}` : why === 'denied' ? `the git account may not read ${branch}` : `${branch} could not be fetched`}; this is ${old ? `from ${old.en} ago` : 'an older one'}` }
      : { vi: `đọc ${branch}, ${now - at! < 60_000 ? 'vừa cập nhật' : `cập nhật ${old!.vi} trước`}`, en: `reads ${branch}, ${now - at! < 60_000 ? 'just fetched' : `fetched ${old!.en} ago`}` };
   const Icon = why && why !== 'local' ? TriangleAlert : GitBranch;
   return (
      <button type="button" data-pm-reads={why ?? 'main'} aria-disabled={busy} title={`${say(words)}. ${say({ vi: 'PM đọc một bản riêng, không đụng tới thư mục của bạn. Bấm để lấy lại.', en: 'The PM reads a copy of its own and leaves your folder alone. Press to fetch it again.' })}`} onClick={() => !busy && run(opened(desk).then(() => api.pm.source(desk)))}
         className={cn('inline-flex min-w-0 items-center gap-[5px] rounded-[5px] hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring', why && why !== 'local' && WARNS)}>
         <Icon aria-hidden className="size-3 shrink-0" /><span className="truncate">{say(words)}</span>
      </button>
   );
}

const PIPS: Partial<Record<Job['steps'][number]['state'], string>> = { done: 'bg-agent-done', run: 'bg-agent-working', ask: 'bg-agent-question', limit: 'bg-agent-question', fail: 'bg-agent-question' };
// The card that waits in a job, which its button leads to. VI: Thẻ đang chờ của một việc, nơi nút của việc dẫn tới.
const waitingCard = (job: JobNow) => job.asks[0]?.id ?? job.waits?.[0]?.approval.id ?? choosing(job)?.card;
// What only a press of the person lets go: a gate, and a deploy also when it is its step that asks to begin. VI: Thứ chỉ người dùng bấm mới được đi tiếp: chốt duyệt, và deploy kể cả khi chính bước đó xin bắt đầu.
const waitsPress = ({ why, deploy }: Job['asks'][number]) => why === 'gate' || !!deploy;
// One line for each job, in the daemon's order: those that need the person first. VI: Mỗi việc một dòng, theo thứ tự của daemon: việc cần người dùng đứng đầu.
function Strip({ room, steps, small, open, onOpen, onAnswer }: { room: RoomNow; steps: Member[]; small: boolean; open?: Open; onOpen: OpenThread; onAnswer: (job: JobNow) => void }) {
   const say = useSay();
   const live = liveIn(room);
   const now = useClock();
   if (!live.length) return null;
   return (
      <ul aria-label={say({ vi: 'Các việc đang làm', en: 'Jobs under way' })} data-pm-jobs className="mx-3 my-0 grid max-h-[202px] shrink-0 list-none gap-px overflow-y-auto rounded-xl bg-foreground/4 p-[3px] [scrollbar-width:thin]">
         {live.map((job) => {
            const asks = needsYou(job);
            const words = say(standingOf(job, room, now));
            const where = whereOf(job, now);
            const quiet = !asks && job.state === 'run' && !!job.now?.quiet;
            const name = nameOfTask(job.task);
            const gate = job.asks[0] ? waitsPress(job.asks[0]) : !waitingCard(job);
            const meets = meetsOf(job).map(say).join(', ');
            return (
               <li key={job.id} data-job={job.id} data-state={job.state} className={cn('flex min-h-[38px] min-w-0 items-center gap-2.5 rounded-[9px] pr-1.5 pl-2', asks ? 'bg-agent-question/10 hover:bg-agent-question/15' : typeof open === 'object' && open.job === job.id ? 'bg-foreground/8' : 'hover:bg-foreground/5')}>
                  <button type="button" title={say({ vi: 'Mở luồng việc', en: 'Open the thread' })} onClick={() => onOpen(job.id)} className="flex min-h-[38px] min-w-0 flex-1 items-center gap-3 py-0.5 rounded-[7px] text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                     <Bot steps={steps} id={roleIn(job) ?? leadOf(steps)} pose={asks ? 'ask' : job.state === 'run' ? 'work' : 'sleep'} className="size-[26px]" />
                     <span className={cn('min-w-0 flex-1', small ? 'grid' : 'flex items-center gap-3')}>
                        {/* A long name leaves room for what the job does now. VI: Tên dài vẫn chừa chỗ cho việc đang làm gì. */}
                        <span className={cn('flex min-w-0 items-center gap-2.5', !small && 'max-w-[58%] flex-[0_1_auto]')}>
                           {job.task.identifier && <code className="shrink-0 font-mono text-xs text-muted-foreground">{job.task.identifier}</code>}
                           <span className="truncate font-medium">{job.task.title}</span>
                           {job.lead && !small && <small title={say({ vi: 'Do một chat riêng dẫn, từ trước khi có PM', en: 'Led by a chat of its own, from before the PM' })} className="shrink-0 rounded-md bg-foreground/7 px-1.5 text-[11.5px] leading-5 text-muted-foreground">{say({ vi: 'chat riêng dẫn', en: 'own chat leads' })}</small>}
                        </span>
                        <span className={cn('flex min-w-0 items-center', small ? 'gap-2 text-[12.5px] leading-[17px]' : 'flex-1 gap-3')}>
                           <span title={words} className={cn('min-w-0 truncate', !small && 'flex-1', asks ? WARNS : 'text-muted-foreground')}>
                              {words}{meets && <span data-meets title={job.overlaps!.flatMap(({ files }) => files).join('\n')} className="text-agent-question"> · {meets}</span>}
                           </span>
                           {where && <span data-where className={cn('shrink-0 text-[12.5px] tabular-nums', quiet ? WARNS : 'text-muted-foreground')}>{say(where)}</span>}
                        </span>
                     </span>
                     {job.state === 'run' && !asks && !quiet && !job.asks.length && <Dots />}
                     <span aria-hidden className="flex shrink-0 gap-[3px]">{job.steps.map(({ id, state }) => <i key={id} className={cn('h-1 rounded-[3px]', small ? 'w-2.5' : 'w-3.5', PIPS[state] ?? 'bg-foreground/15')} />)}</span>
                  </button>
                  {asks && <Press look="ask" small aria-label={gate ? say({ vi: `Xem ${name}`, en: `Look at ${name}` }) : say({ vi: `Trả lời ${name}`, en: `Answer ${name}` })} onClick={() => onAnswer(job)}>{gate ? say({ vi: 'Xem', en: 'Look' }) : job.asks[0]?.why === 'limit' ? say({ vi: 'Chọn', en: 'Choose' }) : say({ vi: 'Trả lời', en: 'Answer' })}</Press>}
                  {quiet && <Press small aria-label={say({ vi: `Xem ${name}`, en: `Look at ${name}` })} onClick={() => onOpen(job.id)}>{say({ vi: 'Xem', en: 'Look' })}</Press>}
               </li>
            );
         })}
      </ul>
   );
}

function Feed({ room, steps, visible, flash, outer, onOpen }: { room: RoomNow; steps: Member[]; visible: boolean; flash?: { id: string }; outer: RefObject<HTMLDivElement | null>; onOpen: OpenThread }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const { desk } = room;
   const news = usePm((state) => state.rooms);
   const all = usePm((state) => state.lines[desk]);
   const [most, setMost] = useState(LINES);
   useEffect(() => void (visible && readLines(desk)), [visible, desk, news]);
   const lines = all ?? NO_LINES;
   const pm = inWords(pmName(room));
   // The card of the result says the merge too. VI: Thẻ kết quả đã nói luôn việc gộp.
   const items = useMemo(() => (all ? itemsOf(room, all.slice(-most)).filter((item, _, every) => !(item.kind === 'job' && item.line.what === 'merged' && every.some((one) => one.kind === 'job' && one.line.job === item.line.job && !!resultOf(room, one.line)))) : []), [room, all, most]);
   const now = useClock();
   // With its link, as only the service can say why it keeps one open. VI: Kèm liên kết, vì chỉ dịch vụ mới nói được vì sao nó còn để mở.
   const merging = room.jobs.filter((job) => job.state === 'run' && job.now?.step === MERGE && job.pull?.state === 'open');
   const quiet = room.jobs.filter((job) => job.state === 'run' && !needsYou(job) && job.now?.quiet);
   const { box, inner, stuck, onScroll } = useTail();
   useEffect(() => void (outer.current = box.current));
   // What the person sent is followed down. VI: Tin người dùng vừa gửi thì cuộn theo xuống.
   const mine = lines.findLast(({ kind }) => kind === 'say')?.n;
   useEffect(() => {
      stuck.current = true;
      box.current!.scrollTop = box.current!.scrollHeight;
   }, [mine]);
   useFlash(box, stuck, flash);
   const born = useRef(Date.now());
   const open = (task: string) => {
      const job = room.jobs.find(({ task: { identifier } }) => identifier === task);
      if (job) onOpen(job.id);
   };
   let day = 0;
   const hello = !!all && !lines.some(({ kind }) => kind === 'say') && lines.length <= most;
   return (
      <div ref={box} data-pm-feed data-find tabIndex={0} role="log" aria-label={say({ vi: `Trò chuyện với ${pm.vi}`, en: `The talk with ${pm.en}` })} onScroll={onScroll} className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-5 pt-2.5 pb-3.5 [overflow-anchor:none] outline-none [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @max-[767px]/tile:px-3">
         <OpenJob.Provider value={open}><OpenFile.Provider value={desk}>
         <div ref={inner} className="mx-auto mt-auto flex w-full max-w-[720px] flex-col text-sm leading-[1.6]">
            {lines.length > most && <button type="button" data-older onClick={() => ((stuck.current = false), setMost(most + LINES))} className="mt-3 self-center rounded-lg px-3 py-1 text-xs font-medium text-hot hover:underline">{say({ vi: 'Xem tin cũ hơn', en: 'See earlier messages' })}</button>}
            {hello && <Hello room={room} steps={steps} />}
            {items.map((item, index) => {
               const before = items[index - 1];
               const next = item.at && dayOf(item.at) !== day ? (day = dayOf(item.at)) : 0;
               const goes = !!before && before.kind !== 'me' && !next;
               // The PM is drawn at the first of its lines, so there it shows that the plan below waits. VI: PM được vẽ ở dòng đầu của nó, nên ở đó nó báo kế hoạch bên dưới đang chờ.
               const end = items.findIndex(({ kind }, at) => at > index && kind === 'me');
               const waits = !goes && items.slice(index, end < 0 ? undefined : end).some((one) => one.kind === 'plan' && one.open);
               return (
                  <div key={item.key} className={item.at && item.at > born.current ? 'team-new' : undefined}>
                     {!!next && <div className="flex justify-center pt-2 text-xs text-muted-foreground">{dayWords(next, lang)}</div>}
                     <Row item={item} room={room} steps={steps} goes={goes} same={goes && !!jobOf(item) && jobOf(before) === jobOf(item)} waits={waits} onOpen={onOpen} />
                  </div>
               );
            })}
            {room.jobs.flatMap((job) => (job.waits ?? []).map((ask) => <BotAsks key={ask.approval.id} job={job} ask={ask} room={room} steps={steps} onOpen={onOpen} />))}
            {merging.map(({ id, task, now, pull }) => <div key={`merging ${id}`} data-merging={id} className="mt-3 pl-[53px]"><Hint icon={<GitMerge aria-hidden />}><span><button type="button" onClick={() => onOpen(id)} className="rounded-sm font-medium text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">{nameOfTask(task)}</button>: {low(say(now!.words))} · <button type="button" title={pull!.url} onClick={() => void api.app.openLink(pull!.url)} className="rounded-sm font-medium text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">{say({ vi: `Mở pull request #${pull!.number}`, en: `Open pull request #${pull!.number}` })}</button></span></Hint></div>)}
            {quiet.map((job) => <div key={`quiet ${job.id}`} data-quiet={job.id} className="mt-3 pl-[53px]"><Hint icon={<Clock aria-hidden />}><span><button type="button" onClick={() => onOpen(job.id)} className="rounded-sm font-medium text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">{nameOfTask(job.task)}</button>: {say({ vi: `đã ${tookWords(now - job.now!.quiet!).vi} chưa có gì mới. Có thể nó đang chạy một lệnh lâu, có thể nó kẹt.`, en: `nothing new for ${tookWords(now - job.now!.quiet!).en}. It may be running something slow, or be stuck.` })}</span></Hint></div>)}
            {room.source?.why && ['offline', 'signin', 'denied', 'failed'].includes(room.source.why) && <div data-stale className="mt-3 pl-[53px]"><Hint icon={<TriangleAlert aria-hidden className="text-agent-question" />}><span className={WARNS}>{say({ vi: `Không lấy được ${room.source.branch} mới nhất. Việc mới sẽ bắt đầu từ bản đang có; trước khi gộp, Flowie kiểm lại với bản mới nhất.`, en: `The newest ${room.source.branch} could not be fetched. New jobs begin from the one that is here; before a merge Flowie checks against the newest again.` })}</span></Hint></div>}
            {room.pm.state === 'work' && <div data-pm-busy className="mt-5 flex items-center gap-[17px]"><Bot steps={steps} id={leadOf(steps)} pose="talk" /><Dots /><span className="sr-only">{say({ vi: `${pm.vi} đang trả lời`, en: room.pm.name ? `${pm.en} is answering` : 'The PM is answering' })}</span></div>}
         </div>
         </OpenFile.Provider></OpenJob.Provider>
      </div>
   );
}

const JOB_WORDS: Record<Extract<RoomLine, { kind: 'job' }>['what'], Words> = {
   began: { vi: 'đã bắt đầu', en: 'began' }, waits: { vi: 'đã vào hàng chờ', en: 'is in the queue' }, paused: { vi: 'đang dừng', en: 'is paused' }, on: { vi: 'chạy tiếp', en: 'goes on' },
   done: { vi: 'đã xong', en: 'is done' }, stopped: { vi: 'đã bỏ', en: 'was given up' }, merged: { vi: 'đã gộp', en: 'was merged' },
};
// Which job a question is about and why it stands still, over its card; once it is closed only which job. VI: Câu hỏi thuộc việc nào và vì sao việc đứng lại, nằm ngay trên thẻ; câu đã đóng thì chỉ ghi việc nào.
const WAITS: Record<Extract<Item, { kind: 'ask' }>['ask']['why'], Words> = {
   limit: { vi: 'tạm đứng vì hết lượt dùng.', en: 'stands still: no usage left.' },
   gate: { vi: 'chờ bạn duyệt.', en: 'waits for your approval.' }, start: { vi: 'chờ bạn duyệt.', en: 'waits for your approval.' },
   rounds: { vi: 'cần bạn quyết.', en: 'needs a decision from you.' }, stuck: { vi: 'cần bạn quyết.', en: 'needs a decision from you.' },
};
const MERGES: Words = { vi: 'chờ bạn gộp.', en: 'waits for your merge.' };
const ALONE: Words = { vi: 'sẽ tự đi tiếp.', en: 'goes on by itself.' };
const ANSWERS: Words = { vi: 'cần bạn trả lời.', en: 'needs an answer from you.' };
// The job a line names, so the next about it need not. VI: Việc mà một dòng gọi tên, để dòng kế về nó khỏi nhắc lại.
const jobOf = (item: Item) => (item.kind === 'ask' ? item.job : item.kind === 'choices' || item.kind === 'job' ? item.line.job : item.kind === 'note' && item.back ? item.job : undefined);
function Row({ item, room, steps, goes, same, waits, onOpen }: { item: Item; room: PmRoom; steps: Member[]; goes: boolean; same: boolean; waits: boolean; onOpen: OpenThread }) {
   const say = useSay();
   const time = !!item.at && <time dateTime={new Date(item.at).toISOString()} className="self-end text-[11.5px] text-muted-foreground tabular-nums opacity-0 group-hover:opacity-100">{timeOf(item.at)}</time>;
   if (item.kind === 'me') {
      const { text, files, by } = item.line;
      const phone = by && by !== 'desktop' ? by.replace(/^phone: /, '') : undefined;
      return (
         <article data-line="me" className="group mt-5 flex justify-end gap-2">
            {time}
            <div className="max-w-[min(80%,520px)] rounded-[16px_16px_5px_16px] bg-foreground/8 px-3.5 py-2 [overflow-wrap:anywhere] whitespace-pre-wrap select-text">
               {text}
               {(!!files || phone !== undefined) && <small className="mt-0.5 block text-xs text-muted-foreground">{[files && say({ vi: `kèm ${files} file`, en: `with ${files} ${files === 1 ? 'file' : 'files'}` }), phone !== undefined && say({ vi: `từ điện thoại ${phone}`, en: `from the phone ${phone}` })].filter(Boolean).join(' · ')}</small>}
            </div>
         </article>
      );
   }
   const asks = (item.kind === 'ask' || item.kind === 'choices') && item.open;
   // It goes on by itself, so nobody is called. VI: Nó tự đi tiếp, nên không gọi ai.
   const alone = item.kind === 'ask' && !!item.ask.until;
   // Flowie led it and merged nothing, as in a project that is on neither GitHub nor Azure DevOps: the work is on its branch. Every job has a branch, so it is named only when a commit was made there.
   // VI: Flowie dẫn việc này và không gộp gì, như ở dự án không có GitHub hay Azure DevOps: phần việc nằm trên nhánh của nó. Việc nào cũng có nhánh, nên chỉ nêu tên khi trên đó đã có commit.
   const ended = item.kind === 'job' && item.line.what === 'done' ? room.jobs.find(({ id }) => id === item.line.job) : undefined;
   const committed = useFlows(({ runs }) => !!ended && !!runs.find(({ id }) => id === ended.id)?.commit);
   const onBranch = ended && committed && !ended.lead && !ended.pull ? ended.branch : undefined;
   const about = item.kind === 'ask' ? item.job : item.kind === 'choices' ? item.line.job : '';
   const task = item.kind === 'choices' ? item.line.task : room.jobs.find(({ id }) => id === about)?.task;
   const done = item.kind === 'job' && (item.line.what === 'done' || item.line.what === 'merged');
   // The PM is drawn once for what it says in a row; a question has it again. VI: PM được vẽ một lần cho các tin liền nhau; câu hỏi thì vẽ lại.
   const hides = goes && !asks;
   const result = item.kind === 'job' ? resultOf(room, item.line) : undefined;
   return (
      <article data-line={item.kind} className={cn('group flex items-start gap-[17px]', hides ? 'mt-3' : 'mt-5')}>
         <span className={cn((hides || result) && 'invisible')}><Bot steps={steps} id={leadOf(steps)} pose={(asks && !alone) || waits ? 'ask' : done ? 'done' : 'wait'} /></span>
         <div className="flex min-w-0 flex-1 flex-col items-start gap-[9px] pt-px">
            {item.kind === 'pm' ? <div className="max-w-full"><Markdown text={linkJobs(item.text, room.jobs)} /></div>
               : item.kind === 'plan' ? <PlanCard item={item} room={room} steps={steps} onOpen={onOpen} />
               : item.kind === 'ask' || item.kind === 'choices' ? (
                  <>
                     {task && (asks || !same) && <p data-ask-job={about} className="m-0 max-w-full [overflow-wrap:anywhere]">{!asks && say({ vi: 'Về ', en: 'About ' })}<button type="button" title={say({ vi: 'Mở luồng việc', en: 'Open the thread' })} onClick={() => onOpen(about)} className="rounded-sm text-left font-medium text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">{nameOfTask(task)}</button>{asks ? ` ${say(item.kind === 'choices' ? ANSWERS : item.ask.until ? ALONE : item.ask.merge ? MERGES : WAITS[item.ask.why])}` : '.'}</p>}
                     {item.kind === 'choices' ? <ChoicesCard desk={room.desk} {...item} /> : <AskCard desk={room.desk} item={item} job={room.jobs.find(({ id }) => id === item.job)} name={task && nameOfTask(task)} onOpen={(view) => onOpen(item.job, view)} />}
                  </>
               )
               : result ? <ResultCard desk={room.desk} main={room.source?.branch} job={result} steps={steps} onOpen={onOpen} />
               : item.kind === 'job' ? <ToThread ok={done} icon={item.line.what === 'paused' ? <Pause /> : item.line.what === 'merged' ? <GitMerge /> : undefined} onOpen={() => onOpen(item.line.job)}>{nameOfTask(item.line.task)} {say(JOB_WORDS[item.line.what])}{onBranch && ` ${say({ vi: 'trên nhánh', en: 'on the branch' })} ${onBranch}`} · {say({ vi: 'xem luồng việc', en: 'see the thread' })}</ToThread>
               : item.back ? <SentBack line={item.back} room={room} onOpen={onOpen} />
               : <Hint icon={<Info aria-hidden />}>{say(item.words)}</Hint>}
         </div>
         {time}
      </article>
   );
}

// A check sent the work back: of which job, why, and whether the bot it went to has put it right, as the job itself says now.
// VI: Một bước kiểm đã trả việc lại: việc nào, vì sao, và bot nhận lại đã sửa xong chưa, theo chính việc đó lúc này.
function SentBack({ line, room, onOpen }: { line: Extract<RoomLine, { kind: 'back' }>; room: PmRoom; onOpen: OpenThread }) {
   const say = useSay();
   const job = room.jobs.find(({ id }) => id === line.job);
   const to = line.to ?? { vi: 'Bot', en: 'The bot' };
   const fixed = !!job && ((job.round ?? 1) > line.round || job.steps.find(({ id }) => id === line.step)?.state === 'done');
   const live = !!job && job.state !== 'done' && job.state !== 'stopped';
   const now: Words = fixed ? { vi: `${to.vi} đã sửa`, en: `${to.en} fixed it` } : live ? { vi: `${to.vi} đang sửa`, en: `${to.en} is on it` } : { vi: `Đã trả lại ${line.to?.vi ?? ''}`.trim(), en: `Sent back${line.to ? ` to ${line.to.en}` : ''}` };
   return (
      <div data-back={fixed ? 'fixed' : live ? 'now' : 'over'}><Hint icon={<Undo2 aria-hidden className="text-agent-question" />}><span className={WARNS}>
         <button type="button" title={say({ vi: 'Mở luồng việc', en: 'Open the thread' })} onClick={() => onOpen(line.job)} className="rounded-sm font-medium text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">{nameOfTask(line.task)}</button>: {say({ vi: `${shortName({ kind: 'rc', name: line.by }).vi} chưa cho qua: ${line.why} ${now.vi}, vòng ${line.round} trên ${line.of}.`, en: `${shortName({ kind: 'rc', name: line.by }).en} sent it back: ${line.why} ${now.en}, round ${line.round} of ${line.of}.` })}
      </span></Hint></div>
   );
}

// What a bot waits for in its own chat, told in the talk as well, with its card. VI: Điều một bot đang chờ trong chat riêng của nó, nói cả trong cuộc trò chuyện, kèm thẻ.
function BotAsks({ job, ask, room, steps, onOpen }: { job: JobNow; ask: BotAsk; room: RoomNow; steps: Member[]; onOpen: OpenThread }) {
   const say = useSay();
   const { toolName, input } = ask.approval;
   const role = room.team.find(({ id }) => id === job.steps.find((step) => step.id === ask.step)?.role);
   const name = role ? say(role.name) : agentWord(ask.agent);
   const wants = isShell(toolName) ? (runsTests(String(input.command ?? '')) ? { vi: 'cần chạy bài thử', en: 'needs to run the tests' } : { vi: 'cần chạy một lệnh', en: 'needs to run a command' })
      : toolName === 'AskUserQuestion' ? { vi: 'hỏi bạn một câu', en: 'has a question for you' } : { vi: 'cần bạn cho phép', en: 'needs your permission' };
   return (
      <article data-line="bot" className="group mt-5 flex items-start gap-[17px]">
         <Bot steps={steps} id={leadOf(steps)} pose="ask" />
         <div className="flex min-w-0 flex-1 flex-col items-start gap-[9px] pt-px">
            <p data-ask-job={job.id} className="m-0 max-w-full [overflow-wrap:anywhere]"><button type="button" title={say({ vi: 'Mở luồng việc', en: 'Open the thread' })} onClick={() => onOpen(job.id)} className="rounded-sm text-left font-medium text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">{nameOfTask(job.task)}</button>: {name} {say(wants)}.</p>
            <BotCard ask={ask} steps={steps} role={role?.id} name={name} />
         </div>
         {/* The place the time has beside the other cards, so all are as wide. VI: Chỗ của giờ bên cạnh các thẻ khác, để mọi thẻ rộng như nhau. */}
         <span aria-hidden className="invisible text-[11.5px] tabular-nums">00:00</span>
      </article>
   );
}

const CARD = 'relative flex w-full max-w-[600px] flex-col gap-[9px] rounded-[14px] border px-3.5 py-3 text-[13.5px] leading-normal outline-none';
const QUIET = 'border-border bg-[color-mix(in_srgb,var(--card)_75%,transparent)]';
const ASKS = 'border-agent-question/45 bg-[color-mix(in_srgb,var(--agent-question)_6%,var(--card))]';
// One press at a time; what failed is said and can be pressed again. VI: Mỗi lúc một lần bấm; lỗi thì báo và bấm lại được.
export function useBusy() {
   const [busy, setBusy] = useState(false);
   return { busy, run: (what: Promise<unknown>) => (setBusy(true), void act(what).finally(() => setBusy(false))) };
}

// What a bot may do while the person has not chosen yet how commands run. The daemon gives `alone` only when that choice changes something and
// `asks` when the agent asks either way (flow-pm.ts); with neither, its access was set for this bot or lowered in the flow.
// VI: Bot được làm gì khi người dùng chưa chọn cách chạy lệnh. Daemon chỉ gửi `alone` khi lựa chọn đó làm thay đổi điều gì, và `asks` khi agent
// VI: đằng nào cũng hỏi (flow-pm.ts); không có cả hai thì quyền đã được đặt riêng cho bot này hoặc bị hạ trong quy trình.
function rightsOf({ access, alone, asks }: PlanStep): Words {
   const first = access === 'ask';
   if (asks && access !== 'read') return first ? { vi: 'hỏi trước khi sửa file và trước từng lệnh', en: 'asks before it changes files and before each command' } : { vi: 'tự sửa file trong nhánh riêng; vẫn hỏi từng lệnh', en: 'changes files in its own branch; still asks before each command' };
   if (!alone) return { vi: `${ACCESS_WORDS[access][0].vi}, chọn cách nào dưới đây cũng vậy`, en: `${ACCESS_WORDS[access][0].en}, whatever you choose below` };
   return first ? { vi: 'chạy lệnh theo cách bạn chọn dưới đây; nếu chọn hỏi thì trước khi sửa file cũng hỏi', en: 'runs commands the way you choose below; if it has to ask, it asks before changing files too' }
      : { vi: 'tự sửa file trong nhánh riêng; chạy lệnh theo cách bạn chọn dưới đây', en: 'changes files in its own branch; runs commands the way you choose below' };
}
// What is new against the version before: each new line with the one that made way for it. VI: Phần mới so với bản trước: mỗi dòng mới kèm dòng đã nhường chỗ cho nó.
function against(now: string[], before?: string[]): { text?: string; was?: string; fresh?: true }[] {
   if (!before) return now.map((text) => ({ text }));
   const gone = before.filter((one) => !now.includes(one));
   return [...now.map((text) => (before.includes(text) ? { text } : { text, fresh: true as const, was: gone.shift() })), ...gone.map((was) => ({ was, fresh: true as const }))];
}
// Who does it, in order, with the two things only the person does. VI: Ai làm, theo thứ tự, cùng hai việc chỉ người dùng làm.
function whoOf(plan: Plan, hosted: boolean): { id: string; role?: string; name: Words; rounds?: number }[] {
   const steps = plan.steps.filter(({ skip }) => !skip);
   const merge = { id: 'merge', name: { vi: 'Bạn gộp', en: 'You merge' } };
   const all = steps.flatMap((step, at): { id: string; role?: string; name: Words; rounds?: number }[] => {
      if (step.kind === 'dep') return [...(hosted ? [merge] : []), { id: step.id, name: { vi: 'Bạn cho deploy', en: 'You let it deploy' } }];
      // The gate right before a deploy is that same press. VI: Chốt ngay trước deploy chính là lần bấm đó.
      if (step.kind === 'gate') return steps[at + 1]?.kind === 'dep' ? [] : [{ id: step.id, name: { vi: 'Bạn duyệt', en: 'You approve' } }];
      return [{ id: step.id, role: roleOf(plan, step), name: shortName(step), ...(!Object.values(SMALL).includes(plan.flow) && { rounds: step.rounds }) }];
   });
   const writes = steps.some(({ kind, access }) => kind === 'code' || (access !== 'read' && kind !== 'dep' && kind !== 'gate'));
   const once = all.filter((one, at) => one.id !== 'merge' || all.findIndex(({ id }) => id === 'merge') === at);
   return hosted && writes && !once.some(({ id }) => id === 'merge') ? [...once, merge] : once;
}
const New = () => <span className="text-xs font-medium whitespace-nowrap text-agent-working">{useSay()({ vi: 'vừa đổi', en: 'changed' })}</span>;
const Was = ({ children }: { children: string }) => <del className="block text-[12.5px] text-muted-foreground">{children}</del>;
const textOf = (say: (words: Words) => string, words: string | Words) => (typeof words === 'string' ? words : say(words));

// What the person agrees to, to be read in a few seconds; what each bot is told is folded. `marks`: shows what changed since the version before.
// VI: Điều người dùng đồng ý, đọc được trong vài giây; lời giao cho từng bot thì gấp lại. `marks`: chỉ ra phần đã đổi so với bản trước.
function PlanBody({ plan, room, steps, marks, choose }: { plan: Plan; room: PmRoom; steps: Member[]; marks?: boolean; choose?: boolean }) {
   const say = useSay();
   const before = marks ? plan.before : undefined;
   const first = plan.after && room.jobs.find(({ id }) => id === plan.after);
   const out = plan.steps.filter(({ skip }) => skip);
   const why = [...new Set(out.map(({ skip }) => textOf(say, skip!)))].join('; ');
   const roles = plan.steps.map((step) => roleOf(plan, step));
   const own = marks && room.source?.why === 'folder';
   return (
      <>
         <div>
            <h3 className="m-0 text-[15px] leading-[1.45] font-semibold [overflow-wrap:anywhere]">{plan.task.identifier && <code className="mr-1.5 font-mono text-xs font-normal text-muted-foreground">{plan.task.identifier}</code>}{plan.task.title}</h3>
            <p data-plan-goal className={cn('m-0 text-sm leading-[1.55] [overflow-wrap:anywhere] select-text', before && before.goal !== plan.goal && '-mx-[7px] my-0.5 rounded-[7px] bg-agent-working/11 px-[7px] py-0.5')}>{plan.goal}{before && before.goal !== plan.goal && <> <New /><Was>{before.goal}</Was></>}</p>
         </div>
         {!!plan.todo?.length && (
            <ul data-plan-do className="m-0 grid list-none gap-[3px] p-0">
               {against(plan.todo, before?.todo).map(({ text, was, fresh }) => (
                  <li key={text ?? was} data-changed={fresh} className={cn('flex gap-2 before:mt-2 before:size-[5px] before:shrink-0 before:rounded-[2px] before:bg-muted-foreground', fresh && '-mx-[7px] rounded-[7px] bg-agent-working/11 px-[7px] py-0.5')}>
                     <span className="min-w-0 [overflow-wrap:anywhere] select-text">{text} {fresh && text && <New />}{was && <Was>{was}</Was>}</span>
                  </li>
               ))}
            </ul>
         )}
         <div data-plan-who className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]">
            <span className="mr-1 text-muted-foreground">{say({ vi: 'Ai làm', en: 'Who' })}</span>
            {whoOf(plan, !!room.on).map(({ id, role, name, rounds }, at, all) => (
               <span key={id} className="inline-flex items-center gap-1.5">
                  {role ? <Bot steps={steps} id={role} className="size-5" /> : <span aria-hidden className="grid size-[22px] place-items-center rounded-[7px] bg-agent-question/14 text-agent-question"><UserRound className="size-3" /></span>}{say(name)}{rounds && say({ vi: `, tối đa ${rounds} vòng`, en: `, at most ${rounds} ${rounds === 1 ? 'round' : 'rounds'}` })}
                  {at < all.length - 1 && <ChevronRight aria-hidden className="size-[13px] text-muted-foreground" />}
               </span>
            ))}
         </div>
         {Object.values(SMALL).includes(plan.flow) && !plan.steps.some(({ kind }) => kind === 'dep') && <div data-plan-small className="text-[13px] text-muted-foreground">{say({ vi: 'Việc nhỏ nên không có bước deploy. Muốn deploy thì nhắn mình.', en: 'A small job has no deploy. Write to me if you want one.' })}</div>}
         {unreviewed(plan) && <Hint icon={<TriangleAlert aria-hidden className="text-agent-question" />}><span data-plan-unreviewed>{say(UNREVIEWED)}</span></Hint>}
         {(!!out.length || first || plan.after) && <div data-plan-out className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{[
            out.length && say({ vi: `Không có ${out.map(({ name }) => name.vi).join(', ')}: ${why}`, en: `Without ${out.map(({ name }) => name.en).join(', ')}: ${why}` }),
            plan.after && say({ vi: `Bắt đầu sau ${first ? nameOfTask(first.task) : 'việc khác'}`, en: `Begins after ${first ? nameOfTask(first.task) : 'another job'}` }),
         ].filter(Boolean).join('. ')}</div>}
         {(!!plan.mind?.length || own) && (
            <div data-plan-mind className="grid gap-1 rounded-[10px] bg-agent-question/7 px-[11px] py-[9px]">
               <b className="text-[13px] font-semibold">{say({ vi: 'Cần để ý', en: 'Mind this' })}</b>
               {against(plan.mind ?? [], before && (before.mind ?? [])).filter(({ text }) => text).map(({ text, fresh }) => <div key={text} className="flex gap-2"><TriangleAlert aria-hidden className="mt-[3px] size-3.5 shrink-0 text-agent-question" /><span className="min-w-0 [overflow-wrap:anywhere] select-text">{text} {fresh && <New />}</span></div>)}
               {own && <div className="flex gap-2"><GitBranch aria-hidden className="mt-[3px] size-3.5 shrink-0 text-agent-question" /><span>{say(room.source!.behind ? { vi: `Kế hoạch lập từ thư mục của bạn, cũ hơn ${room.source!.branch} ít nhất ${room.source!.behind} commit. Bot làm trên ${room.source!.branch} mới nhất.`, en: `The plan was made from your folder, at least ${room.source!.behind} ${room.source!.behind === 1 ? 'commit' : 'commits'} behind ${room.source!.branch}. The bots work on the newest ${room.source!.branch}.` } : { vi: 'Kế hoạch lập từ thư mục của bạn, có thể cũ hơn nhánh chính. Bot làm trên nhánh chính mới nhất.', en: 'The plan was made from your folder, which may be behind the main branch. The bots work on the newest main branch.' })}</span></div>}
            </div>
         )}
         <details data-plan-briefs>
            <summary className="w-max max-w-full cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">{say({ vi: 'Chi tiết giao cho bot', en: 'What each bot is told' })}{!!plan.files.length && say({ vi: `, ${plan.files.length} file dự kiến sửa`, en: `, ${plan.files.length} ${plan.files.length === 1 ? 'file' : 'files'} expected to change` })}</summary>
            <ul className="m-0 grid list-none gap-[9px] p-0 pt-2">
               {plan.steps.map((step, index) => (
                  <li key={step.id} data-plan-step={step.id} className="flex items-start gap-[9px]">
                     {step.kind === 'gate' ? <span aria-hidden className="grid size-[26px] shrink-0 place-items-center rounded-lg bg-agent-question/14 text-agent-question"><UserRound className="size-3.5" /></span> : <Bot steps={steps} id={roles[index]!} pose={step.skip ? 'sleep' : 'wait'} className={cn('size-[26px]', step.skip && 'opacity-45')} />}
                     <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere] select-text', step.skip && 'text-muted-foreground')}>
                        <b className="font-semibold">{say(step.name)}</b> {step.skip ? say({ vi: 'bỏ qua: ', en: 'left out: ' }) + textOf(say, step.skip) : step.kind === 'gate' ? say({ vi: 'trước khi đi tiếp', en: 'before it goes on' }) : step.brief}
                        {step.agent && !step.skip && <small className="block text-xs text-muted-foreground">{agentWord(step.agent)} · {say(choose && (step.kind === 'code' || step.kind === 'test') ? rightsOf(step) : ACCESS_WORDS[step.access][0])}</small>}
                     </span>
                  </li>
               ))}
            </ul>
            <div className="mt-2 text-[12.5px] text-muted-foreground">{say({ vi: `Quy trình ${plan.flow}`, en: `Flow: ${plan.flow}` })}{plan.files.map((path) => <code key={path} className="block truncate font-mono text-xs" title={path}>{path}</code>)}</div>
         </details>
      </>
   );
}

const HOW_TO_LOCK = { github: 'https://docs.github.com/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches', azure: 'https://learn.microsoft.com/azure/devops/repos/git/branch-policies-overview' };
// Whether a bot could push to the main branch by itself, said where the person decides how commands run. What is not known is said so.
// VI: Bot có tự đẩy lên nhánh chính được không, nói ngay chỗ người dùng quyết cách chạy lệnh. Chưa biết thì nói là chưa biết.
function LockLine({ room: { desk, source, on } }: { room: PmRoom }) {
   const say = useSay();
   if (!source?.branch || source.why === 'local' || !on) return null;
   const { branch, locked } = source;
   const place = { github: 'GitHub', azure: 'Azure DevOps' }[on];
   const link = 'rounded-sm text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring';
   return (
      <div data-lock={locked ?? 'looking'}>
         {locked === 'yes' ? <Hint icon={<ShieldCheck aria-hidden />}>{say({ vi: `Nhánh ${branch} trên ${place} đã khoá: không bot nào đẩy thẳng lên được.`, en: `The branch ${branch} on ${place} is protected: no bot can push to it directly.` })}</Hint>
            : locked === 'no' ? <Hint icon={<TriangleAlert aria-hidden className="text-agent-question" />}><span className={WARNS}>{say({ vi: `Nhánh ${branch} trên ${place} chưa khoá: một lệnh sai có thể đẩy thẳng lên đó.`, en: `The branch ${branch} on ${place} is not protected: a wrong command could push to it.` })}</span> <button type="button" className={link} onClick={() => api.app.openLink(HOW_TO_LOCK[on])}>{say({ vi: 'Cách khoá', en: 'How to protect it' })}</button></Hint>
            : <Hint icon={<TriangleAlert aria-hidden className="text-agent-question" />}><span className={WARNS}>{say({ vi: `Không kiểm được nhánh ${branch} đã khoá chưa. Hãy coi như chưa khoá.`, en: `Could not check whether ${branch} is protected. Take it that it is not.` })}</span>{!source.unready && <> <CheckAgain desk={desk} /></>}</Hint>}
      </div>
   );
}
function CheckAgain({ desk }: { desk: string }) {
   const { busy, run } = useBusy();
   return <button type="button" aria-disabled={busy} className="rounded-sm text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => !busy && run(opened(desk).then(() => api.pm.source(desk)))}>{useSay()({ vi: 'Kiểm lại', en: 'Check again' })}</button>;
}
const RUNS: [Commands, Words, Words][] = [
   ['alone', { vi: 'Tự chạy', en: 'Run by itself' }, { vi: 'Không phải ngồi chờ. Lệnh sai có thể động tới file khác trên máy.', en: 'No waiting. A wrong command could touch other files on this computer.' }],
   ['ask', { vi: 'Hỏi tôi từng lệnh', en: 'Ask me each time' }, { vi: 'Thấy từng lệnh trước khi chạy. Việc đứng yên khi chờ bạn.', en: 'You see each command first. The job stands still while it waits.' }],
];
function RunOption({ name, head, checked, disabled, onPick, children }: { name: string; head: Words; checked: boolean; disabled?: boolean; onPick: () => void; children: ReactNode }) {
   return (
      <label className="grid cursor-pointer content-start gap-[3px] rounded-[11px] border border-border bg-card px-[11px] py-[9px] text-[13px] leading-normal hover:bg-foreground/5 has-checked:border-foreground has-checked:shadow-[inset_0_0_0_1px_var(--foreground)] has-focus-visible:outline-2 has-focus-visible:outline-ring">
         <b className="flex items-center gap-2 text-[13.5px] font-semibold"><input type="radio" name={name} checked={checked} onChange={() => !disabled && onPick()} className="m-0 size-3.5 accent-foreground" />{useSay()(head)}</b>
         <span className="text-muted-foreground">{children}</span>
      </label>
   );
}
// The same choice in the panel of the team, where it can be changed: each says from when it counts. VI: Cũng lựa chọn đó ở bảng Đội, nơi đổi lại được: mỗi ô ghi có hiệu lực từ lúc nào.
const COUNTS: Record<Commands, Words> = { alone: { vi: 'Không phải chờ bạn. Có hiệu lực từ việc sau.', en: 'No waiting for you. Counts from the next job.' }, ask: { vi: 'Có hiệu lực ngay, cả với việc đang chạy.', en: 'Counts at once, also for running jobs.' } };
export function CommandsChoice({ value, busy, onChoose }: { value?: Commands; busy: boolean; onChoose: (choice: Commands) => void }) {
   const say = useSay();
   return (
      <fieldset data-pm-commands={value ?? 'none'} aria-disabled={busy} className="m-0 grid min-w-0 gap-2 border-0 p-0">
         <legend className="mb-2 p-0 font-semibold">{say({ vi: 'Khi bot cần chạy lệnh', en: 'When a bot needs to run a command' })}</legend>
         {RUNS.map(([one, head]) => <RunOption key={one} name="team commands" head={head} checked={value === one} disabled={busy} onPick={() => onChoose(one)}>{say(COUNTS[one])}</RunOption>)}
      </fieldset>
   );
}
// Asked once for a project, apart from the yes, and nothing is chosen for the person. VI: Hỏi một lần cho mỗi dự án, tách khỏi lời đồng ý, và không chọn sẵn thay người dùng.
function Choice({ plan, room, picked, box }: { plan: Plan; room: PmRoom; picked?: Commands; box: RefObject<HTMLFieldSetElement | null> }) {
   const say = useSay();
   // Those that ask before each command whatever is chosen, as the daemon says. VI: Những agent chọn gì cũng vẫn hỏi trước từng lệnh, theo lời daemon.
   const asksOn = [...new Set(plan.steps.flatMap(({ agent, asks, skip }) => (asks && agent && !skip ? [agentWord(agent)] : [])))].join(', ');
   // Where Codex asks, it works in a read-only sandbox (codexPolicy): reading runs unasked, files and the network do not. VI: Ở mức hỏi, Codex làm trong vùng chỉ đọc (codexPolicy): lệnh đọc chạy không hỏi, sửa file và ra mạng thì hỏi.
   const codexAsks = plan.steps.some(({ kind, agent, access, skip }) => !skip && (kind === 'code' || kind === 'test') && agent === 'codex' && access === 'ask');
   return (
      <fieldset ref={box} data-plan-choice={picked ?? 'none'} className={'m-0 grid min-w-0 gap-[7px] border-0 border-t border-border p-0 pt-2.5'}>
         <legend className="float-left w-full p-0 font-semibold">{say({ vi: 'Khi bot cần chạy lệnh trên máy này thì sao?', en: 'When a bot needs to run a command on this computer?' })} {!picked && <span className="text-xs font-medium whitespace-nowrap text-agent-working">{say({ vi: 'cần chọn', en: 'choose one' })}</span>}</legend>
         <span className="clear-both text-[13px] text-muted-foreground">{say({ vi: 'Ví dụ chạy bài thử. Chọn một lần cho dự án, đổi lại được ở bảng Đội.', en: 'Such as running the tests. Chosen once for the project; the team panel changes it.' })}</span>
         <div className="grid grid-cols-2 gap-2">
            {RUNS.map(([one, head, words]) => (
               <RunOption key={one} name={`commands ${plan.id}`} head={head} checked={picked === one} onPick={() => usePm.setState((state) => ({ picked: { ...state.picked, [room.desk]: one } }))}>{say(words)}</RunOption>
            ))}
         </div>
         <LockLine room={room} />
         {codexAsks && <Hint icon={<Info aria-hidden />}>{say({ vi: 'Nếu chọn hỏi từng lệnh, Codex hỏi trước khi sửa file hoặc ra mạng. Lệnh chỉ đọc thì tự chạy trong vùng khoá.', en: 'If each command is asked, Codex asks before it changes files or reaches the network. Commands that only read run by themselves in a locked sandbox.' })}</Hint>}
         {asksOn && <Hint icon={<Info aria-hidden />}>{say({ vi: `${asksOn} vẫn hỏi từng lệnh dù bạn chọn tự chạy.`, en: `${asksOn} still asks before each command, even if you let the bots run them alone.` })}</Hint>}
      </fieldset>
   );
}

function PlanCard({ item: { plan, open, how, job, made }, room, steps, onOpen }: { item: Extract<Item, { kind: 'plan' }>; room: PmRoom; steps: Member[]; onOpen: OpenThread }) {
   const say = useSay();
   const { busy, run } = useBusy();
   const picked = usePm((state) => state.picked[room.desk]);
   const [reads, setReads] = useState(false);
   const box = useRef<HTMLFieldSetElement>(null);
   const name = nameOfTask(plan.task);
   if (!open) {
      if (how !== 'agreed' && how !== 'dropped') return <Hint icon={<Undo2 aria-hidden />}>{say(plan.rev > 1 ? { vi: 'Kế hoạch trước, đã thay bằng bản dưới', en: 'The plan before, replaced by the one below' } : { vi: 'Kế hoạch đầu, đã thay bằng bản dưới', en: 'The first plan, replaced by the one below' })}</Hint>;
      return (
         <div data-given={plan.id} className={cn(CARD, QUIET, 'gap-1.5 px-3 py-[9px]')}>
            <div className="flex flex-wrap items-center gap-[7px]">
               {how === 'agreed' ? <Check aria-hidden className="size-4 shrink-0 text-agent-done" /> : <Info aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
               <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{how === 'dropped' ? say(plan.job ? { vi: `Đã bỏ kế hoạch cho ${name}.`, en: `The plan for ${name} was dropped.` } : { vi: `Đã bỏ kế hoạch cho ${name}, chưa ai động vào code.`, en: `The plan for ${name} was dropped; nobody has touched the code.` }) : <>{say({ vi: 'Bạn đã đồng ý', en: 'You agreed' })} · {job ? <button type="button" data-to-thread title={say({ vi: 'Mở luồng việc', en: 'Open the thread' })} onClick={() => onOpen(job)} className="rounded-sm text-left font-medium text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">{made?.identifier ?? name}</button> : (made?.identifier ?? name)}{made?.identifier && ` ${say({ vi: 'vừa tạo trong Flowie', en: 'just made in Flowie' })}`}</>}</span>
               <Press small look="quiet" aria-expanded={reads} onClick={() => setReads(!reads)}>{reads ? say({ vi: 'Thu gọn', en: 'Close' }) : say({ vi: 'Xem lại kế hoạch', en: 'See the plan again' })}</Press>
            </div>
            {made?.why && <div data-no-task className="flex items-start gap-2 text-[13px]"><TriangleAlert aria-hidden className="mt-[3px] size-[15px] shrink-0 text-agent-question" /><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{say({ vi: `Chưa tạo được task: ${made.why.vi} Việc vẫn chạy, không cần mã.`, en: `The task was not made: ${made.why.en} The job runs on without an id.` })}</span><Press small disabled={busy} onClick={() => run(opened(room.desk).then(() => api.pm.newTask(room.desk, plan.id, true)))}>{say({ vi: 'Thử lại', en: 'Try again' })}</Press></div>}
            {reads && <div className="grid gap-[9px] border-t border-border pt-[9px]"><PlanBody plan={plan} room={room} steps={steps} /></div>}
         </div>
      );
   }
   const shown = { id: plan.id, rev: plan.rev, hash: plan.hash };
   // No job that changes code begins before that is chosen. VI: Chưa chọn thì không việc nào có sửa code được bắt đầu.
   const choose = needsChoice(plan.steps, room.commands);
   const yes = () => {
      if (!choose || picked) return run(opened(room.desk).then(() => api.pm.agree(room.desk, shown, ...(choose ? [picked] : []))));
      // Put on anew, so that each press shows it again. VI: Gắn lại từ đầu, để lần bấm nào cũng thấy.
      box.current!.classList.remove('plan-need');
      void box.current!.offsetWidth;
      box.current!.classList.add('plan-need');
      box.current!.scrollIntoView({ block: 'nearest' });
      box.current!.querySelector('input')!.focus({ preventScroll: true });
   };
   return (
      <div data-card={plan.id} data-rev={plan.rev} role="group" tabIndex={-1} aria-label={say({ vi: `Kế hoạch cho ${name}`, en: `The plan for ${name}` })} className={cn(CARD, QUIET, 'pb-0')}>
         <PlanBody plan={plan} room={room} steps={steps} marks choose={choose} />
         {choose && <Choice plan={plan} room={room} picked={picked} box={box} />}
         {/* Said before the bots begin, not at the merge. VI: Nói trước khi các bot bắt đầu, không đợi tới lúc gộp. */}
         {room.source?.unready && whoOf(plan, !!room.on).some(({ id }) => id === 'merge') && <Hint icon={<TriangleAlert aria-hidden className="text-agent-question" />}><span data-plan-unready className={WARNS}>{say({ vi: `Máy này chưa gộp được: ${room.source.unready.vi} Bot vẫn làm được tới bước gộp.`, en: `This computer cannot merge yet: ${room.source.unready.en} The bots can still work up to the merge.` })}</span> <CheckAgain desk={room.desk} /></Hint>}
         {/* Stays in sight while a long card is read, so the press is there without scrolling. VI: Luôn trong tầm mắt khi đọc thẻ dài, để bấm được mà không cần cuộn. */}
         <div data-plan-act className="sticky -bottom-3.5 z-[1] -mx-3.5 flex flex-wrap items-center gap-[7px] rounded-b-[13px] bg-card px-3.5 pt-2 pb-3">
            <Press look="main" disabled={busy} aria-disabled={choose && !picked} onClick={yes}>{say({ vi: 'Làm đi', en: 'Go ahead' })}</Press>
            <Press disabled={busy} onClick={() => run(opened(room.desk).then(() => api.pm.drop(room.desk, plan.id)))}>{say({ vi: 'Thôi', en: 'Drop it' })}</Press>
            {(plan.newTask || (!plan.task.identifier && room.flowie)) && <label className="flex min-w-0 cursor-pointer items-center gap-2 text-[13px]"><input type="checkbox" checked={!!plan.newTask} disabled={busy} onChange={() => run(opened(room.desk).then(() => api.pm.newTask(room.desk, plan.id, !plan.newTask)))} className="m-0 size-[15px] accent-foreground" />{say({ vi: `Tạo task Flowie từ nội dung này, dự án ${plan.newTask ?? room.flowie}`, en: `Create a Flowie task from this, project ${plan.newTask ?? room.flowie}` })}</label>}
         </div>
      </div>
   );
}

// A job that is over and that Flowie led, as the daemon still tells it: its end is told by one card. Older ones and given-up ones keep their line.
// VI: Một việc đã kết thúc do Flowie dẫn, khi daemon còn kể về nó: kết thúc được nói bằng một thẻ. Việc cũ hơn và việc đã bỏ vẫn là một dòng.
function resultOf(room: PmRoom, { job: id, what }: Extract<RoomLine, { kind: 'job' }>): Job | undefined {
   const job = what === 'done' || what === 'stopped' ? room.jobs.find((one) => one.id === id) : undefined;
   return job && !job.lead && job.goal && job.endedAt && (job.state === 'done' || job.pull?.state === 'merged') ? job : undefined;
}
function ResultCard({ desk, main, job, steps, onOpen }: { desk: string; main?: string; job: Job; steps: Member[]; onOpen: OpenThread }) {
   const say = useSay();
   const { busy, run } = useBusy();
   const [refused, setRefused] = useState<Words>();
   const { here } = job;
   const mergeHere = () => {
      setRefused(undefined);
      run(api.pm.mergeHere(desk, job.id, here!.commit).catch((cause: unknown) => setRefused(wordsOf(cause))));
   };
   const redoHere = () => {
      setRefused(undefined);
      run(api.pm.redoHere(desk, job.id, here!.commit).catch((cause: unknown) => setRefused(wordsOf(cause))));
   };
   const into = main ?? say({ vi: 'nhánh chính', en: 'the main branch' });
   const branch = useApp(() => worktreeById(desk)?.branch);
   const committed = useFlows(({ runs }) => !!runs.find(({ id }) => id === job.id)?.commit);
   const merged = job.pull?.state === 'merged' ? job.pull : undefined;
   const out = job.steps.some(({ kind, state }) => kind === 'dep' && state === 'done');
   const rows: [string, ReactNode][] = [
      ...(merged ? [[say({ vi: 'Gộp', en: 'Merged' }), <button key="pull" type="button" onClick={() => api.app.openLink(merged.url)} className="rounded-sm text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">Pull request #{merged.number}{merged.into && say({ vi: `, vào ${merged.into}`, en: `, into ${merged.into}` })}</button>]] as [string, ReactNode][] : here?.done ? [[say({ vi: 'Gộp', en: 'Merged' }), say({ vi: `Vào ${here.done.into} trên máy này lúc ${timeOf(here.done.at)}. Chưa đẩy đi đâu.`, en: `Into ${here.done.into} on this computer at ${timeOf(here.done.at)}. It was pushed nowhere.` })]] as [string, ReactNode][] : committed && job.branch ? [[say({ vi: 'Nhánh', en: 'Branch' }), say({ vi: `Phần việc nằm trên nhánh ${job.branch}, chưa gộp.`, en: `The work is on the branch ${job.branch}, not merged.` })]] as [string, ReactNode][] : []),
      ...(merged || out ? [['Deploy', out ? say({ vi: `Xong lúc ${timeOf(job.endedAt!)}, theo báo cáo của bot Deploy`, en: `Over at ${timeOf(job.endedAt!)}, as the Deploy bot reports` }) : say({ vi: 'Chưa. Bản đang dùng chưa đổi.', en: 'Not yet. What people use has not changed.' })]] as [string, ReactNode][] : []),
      ...(job.startedAt ? [[say({ vi: 'Mất', en: 'Took' }), `${say(tookWords(job.endedAt! - job.startedAt))}${(job.round ?? 1) > 1 ? say({ vi: `, ${job.round} vòng review`, en: `, ${job.round} rounds of review` }) : ''}`]] as [string, ReactNode][] : []),
   ];
   return (
      <div data-result={job.id} className={cn(CARD, QUIET)}>
         <div className="flex items-start gap-2.5"><Bot steps={steps} id={leadOf(steps)} pose="done" className="size-[30px]" /><div className="min-w-0"><h3 className="m-0 text-[15px] leading-[1.45] font-semibold [overflow-wrap:anywhere]">{say({ vi: 'Xong', en: 'Done' })}: {job.task.identifier && <code className="mr-1.5 font-mono text-xs font-normal text-muted-foreground">{job.task.identifier}</code>}{' '}{job.task.title}</h3><p className="m-0 [overflow-wrap:anywhere] select-text">{job.goal}</p></div></div>
         <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-[3px] text-[13px]">{rows.map(([head, words]) => <div key={head} className="contents"><dt className="text-muted-foreground">{head}</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere]">{words}</dd></div>)}</dl>
         <div className="flex flex-wrap gap-[7px]">{here?.clash && !here.done && <Press look="main" data-redo-here disabled={busy} onClick={redoHere}>{say({ vi: `Nhờ PM làm lại trên ${into} mới`, en: `Ask the PM to redo it on the newest ${main ?? 'main branch'}` })}</Press>}{here && !here.done && <Press look={here.clash ? undefined : 'main'} data-merge-here disabled={busy} onClick={mergeHere}><GitMerge aria-hidden />{main ? say({ vi: `Gộp vào ${main} trên máy này`, en: `Merge into ${main} on this computer` }) : say({ vi: 'Gộp vào nhánh chính trên máy này', en: 'Merge into the main branch on this computer' })}</Press>}{committed && <Press data-see-changes onClick={() => onOpen(job.id, 'diff')}>{say({ vi: 'Xem thay đổi', en: 'See the changes' })}</Press>}<Press data-to-thread onClick={() => onOpen(job.id)}>{say({ vi: 'Xem luồng việc', en: 'See the thread' })}</Press></div>
         {here?.clash && !here.done && !refused && <Hint icon={<TriangleAlert aria-hidden className="text-agent-question" />}>{say({ vi: `${main ?? 'Nhánh chính'} đã đổi cùng chỗ với việc này ở ${here.clash.slice(0, 3).join(', ')}. Khi bạn giao lại, bot sửa trong worktree của việc này, xong thì bạn bấm gộp.`, en: `${main ?? 'The main branch'} changed the same lines as this job in ${here.clash.slice(0, 3).join(', ')}. Given back, a bot settles it in the worktree of this job, and then you press Merge.` })}</Hint>}
         {refused && <div role="alert" data-refused className="flex items-start gap-2 text-[13px]"><TriangleAlert aria-hidden className="mt-[3px] size-[15px] shrink-0 text-agent-question" /><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{say(refused)}</span></div>}
         {here ? !here.done && <Hint icon={<Lock aria-hidden />}>{say({ vi: 'Chỉ bạn bấm được. Nút này đổi file trong thư mục của bạn và không đẩy đi đâu.', en: 'Only you can press it. It changes the files in your own folder and pushes nothing.' })}</Hint>
            : branch && <Hint icon={<GitBranch aria-hidden />}>{say({ vi: `Thư mục của bạn vẫn ở nhánh ${branch}. Flowie không tự đưa thay đổi này vào đó.`, en: `Your own folder is still on the branch ${branch}. Flowie does not bring this change into it.` })}</Hint>}
      </div>
   );
}

// A box on a card for words to a bot. VI: Ô trên thẻ để viết cho một bot.
const ANSWER = 'w-full resize-none rounded-[9px] border border-border bg-card px-2.5 py-[7px] text-[13.5px] leading-normal outline-none focus:border-ring';
// The most lines a change may have to be read on the card. VI: Thay đổi được tối đa bao nhiêu dòng thì đọc ngay trên thẻ.
const FEW = 12;
// What each way on means when a bot is out of usage (limited, flow-runs.ts). VI: Mỗi cách đi tiếp có nghĩa gì khi một bot hết lượt dùng (limited, flow-runs.ts).
function costOf(id: string): Words {
   if (id === 'wait') return { vi: 'Cùng bot làm tiếp, không cần đọc lại từ đầu.', en: 'The same bot goes on, with nothing to read again.' };
   if (id === 'again') return { vi: 'Cùng bot làm tiếp, khi bạn biết lượt dùng đã có lại.', en: 'The same bot goes on, for when you know there is usage again.' };
   const agent = id.startsWith('agent:') ? agentWord(id.slice(6) as AgentId) : undefined;
   return agent ? { vi: `Bot khác đọc lại phần đã làm rồi đi tiếp, tốn lượt dùng ${agent}.`, en: `Another bot reads what was done and goes on; it uses your ${agent} usage.` } : { vi: 'Bot khác đọc lại phần đã làm rồi đi tiếp.', en: 'Another bot reads what was done and goes on.' };
}

// A question of a job. Only a press answers it, and the answer carries the commit that was shown. `mark` is left out in the thread, so
// the button of the strip finds the one in the talk. VI: Câu hỏi của một việc. Chỉ bấm nút mới trả lời được, và câu trả lời mang theo commit đã
// VI: hiện. Trong luồng việc thì không có `mark`, để nút trên dải việc tìm đúng thẻ trong cuộc trò chuyện.
// A merge is let go by its own button and by nothing else: `options` holds no yes to it (flow-runs.ts), and the call names the commit on the card. Why it
// was refused stays on the card, whose button can be pressed again; when that press closed the card, a notice says it instead.
// VI: Việc gộp chỉ được cho phép bằng nút riêng: `options` không có lời đồng ý nào cho nó (flow-runs.ts), và lệnh gọi nêu đúng commit trên thẻ. Lý do bị từ
// VI: chối nằm lại trên thẻ và nút vẫn bấm lại được; nếu chính lần bấm đó làm thẻ đóng lại thì một thông báo nói thay.
export function AskCard({ desk, item: { ask, job, open, answer }, job: at, mark = true, name, onOpen }: { desk: string; item: Extract<Item, { kind: 'ask' }>; job?: Job; mark?: boolean; name?: string; onOpen?: (view?: 'diff') => void }) {
   const say = useSay();
   const { busy, run } = useBusy();
   const [refused, setRefused] = useState<Words>();
   const gate = waitsPress(ask);
   // A project merges one job at a time. VI: Mỗi dự án gộp một việc một lúc.
   const other = usePm(({ rooms }) => (ask.merge ? rooms?.find((room) => room.desk === desk)?.jobs.find((one) => one.id !== job && one.state === 'run' && one.now?.step === MERGE) : undefined));
   // A job that stands still takes an answer but does nothing with it yet, and a merge is refused (flow-runs.ts). VI: Việc đang đứng yên thì nhận câu trả lời nhưng chưa làm gì với nó, còn lần gộp bị từ chối (flow-runs.ts).
   const still = at?.state === 'paused' ? at.paused : undefined;
   // What must change, while it is being written. VI: Cần sửa gì, trong lúc đang viết.
   const [why, setWhy] = useState<string>();
   const after = !!ask.deploy && at?.pull?.state === 'merged';
   const title: Words = ask.merge && at ? { vi: `Gộp vào ${ask.merge.into}? ${at.task.title}`, en: `Merge into ${ask.merge.into}? ${at.task.title}` } : after ? { vi: 'Deploy bản vừa gộp?', en: 'Deploy what was just merged?' } : ask.title;
   const tech = ask.facts.filter(({ ok, tech }) => ok && tech);
   const passed = ask.facts.filter(({ ok, tech }) => ok && !tech).map(({ words }) => say(words));
   // What passed is one line, its commits among the technical ones. VI: Những gì đạt nằm gọn một dòng, commit của chúng ở phần kỹ thuật.
   const facts = [...(after ? [{ ok: true, words: say({ vi: `Pull request #${at!.pull!.number} đã vào ${at!.pull!.into ?? 'nhánh chính'}.`, en: `Pull request #${at!.pull!.number} is in ${at!.pull!.into ?? 'the main branch'}.` }) }] : []), ...ask.facts.filter(({ ok }) => !ok).map(({ words }) => ({ ok: false, words: say(words) })), ...(tech.length && passed.length ? [{ ok: true, words: `${passed.map((one) => one.replace(/ (?:ở|at) [0-9a-f]{7}$/, '')).join('. ')}.` }] : passed.map((words) => ({ ok: true, words })))];
   const wordOf = ({ id, label }: (typeof ask.options)[number]): Words => (id === 'back' && gate ? { vi: 'Trả lại', en: 'Send back' } : id === 'stop' && after ? { vi: 'Không deploy, kết thúc việc', en: 'No deploy, end the job' } : label);
   // Who gets it back, when that is one bot. VI: Ai nhận lại việc, khi đó là một bot duy nhất.
   const coders = at?.steps.filter(({ kind, state }) => kind === 'code' && state !== 'skip') ?? [];
   const coder = coders.length === 1 ? coders[0]!.name : undefined;
   // A change of a few lines in a small job is read on the card itself. VI: Thay đổi vài dòng của một việc nhỏ thì đọc ngay trên thẻ.
   const few = !!ask.merge && !!at && Object.values(SMALL).includes(at.flow) && ask.merge.plus !== undefined && ask.merge.plus + (ask.merge.minus ?? 0) <= FEW;
   const { got, files } = useChanges(few ? job : undefined, ask.commit);
   const here = few && !got?.cut && files.length > 0 && files.length <= 3;
   const merge = () => {
      setRefused(undefined);
      run(api.pm.merge(desk, job, ask.id, ask.commit!).catch(async (cause: unknown) => {
         await refreshRooms();
         if (!usePm.getState().rooms?.some(({ jobs }) => jobs.some((one) => one.id === job && one.asks.some(({ id }) => id === ask.id)))) throw cause;
         setRefused(wordsOf(cause));
      }));
   };
   if (!open) {
      if (!answer && ask.until) return <Hint icon={<Clock aria-hidden />}>{say({ vi: `${ask.title.vi}: đã qua.`, en: `${ask.title.en}: over.` })}</Hint>;
      if (!answer) return <Hint icon={<Undo2 aria-hidden />}>{say({ vi: `“${ask.title.vi}” không còn hiệu lực.`, en: `“${ask.title.en}” no longer holds.` })}</Hint>;
      const said = answer.label ? say(answer.label) : say({ vi: 'đã trả lời', en: 'answered' });
      return gate && onOpen ? <><ToThread ok onOpen={() => onOpen()}>{say({ vi: 'Bạn đã bấm', en: 'You pressed' })} “{said}” · {say({ vi: 'xem luồng việc', en: 'see the thread' })}</ToThread>{answer.words && <p data-sent-words className="m-0 border-l-2 border-border pl-2.5 whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{answer.words}</p>}</> : <Hint icon={<Check aria-hidden />}>{say(ask.title)} <b className="font-medium text-foreground">{said}</b></Hint>;
   }
   return (
      <div data-card={mark ? ask.id : undefined} data-ask-card={ask.id} role="group" tabIndex={-1} aria-label={ask.until ? say(title) : name ? say({ vi: `${name} cần bạn`, en: `${name} needs you` }) : say({ vi: 'Cần bạn', en: 'Needs you' })} className={cn(CARD, ask.until ? QUIET : ASKS)}>
         <div>
            <h3 className="m-0 text-[15px] leading-[1.45] font-semibold [overflow-wrap:anywhere]">{say(title)}</h3>
            {(ask.merge || ask.deploy) && at?.goal && <p className="m-0 [overflow-wrap:anywhere] select-text">{at.goal}</p>}
         </div>
         {ask.brief && (ask.brief.length <= BRIEF
            ? <div data-deploy-brief className="grid gap-0.5"><b className="text-[13px] font-semibold">{say(DEPLOYS)}</b><Said text={ask.brief} /></div>
            : <details data-deploy-brief><summary className="w-max max-w-full cursor-pointer text-[13px] font-semibold">{say(DEPLOYS)}</summary><Said text={ask.brief} /></details>)}
         {facts.map(({ ok, words }) => <div key={words} data-fact={ok ? 'ok' : 'note'} className="flex items-start gap-2">{ok ? <CircleCheck aria-hidden className="mt-[3px] size-[15px] shrink-0 text-agent-done" /> : <TriangleAlert aria-hidden className="mt-[3px] size-[15px] shrink-0 text-agent-question" />}<span className="min-w-0 [overflow-wrap:anywhere]">{words}</span></div>)}
         {tech.length ? (
            <details data-tech><summary className="w-max max-w-full cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">{say({ vi: 'Kỹ thuật', en: 'Technical' })}: {tech.map(({ words }) => low(say(words))).join(', ')}</summary><div className="mt-1 grid gap-1 text-muted-foreground"><span className="[overflow-wrap:anywhere]">{say(ask.text)}</span>{ask.said && <Said text={ask.said} />}</div></details>
         ) : (
            <>
               <div className="[overflow-wrap:anywhere] text-muted-foreground">{say(ask.text)}</div>
               {ask.said && <details><summary className="w-max cursor-pointer text-muted-foreground hover:text-foreground">{say({ vi: 'Đọc lời của agent', en: 'Read what the agent wrote' })}</summary><Said text={ask.said} /></details>}
            </>
         )}
         {here && <div data-few className="grid gap-1.5">{files.map((file) => <OneFile key={file.name} file={file} open />)}</div>}
         {/* Each way on with what it costs. VI: Mỗi cách đi tiếp kèm cái giá của nó. */}
         {ask.why === 'limit' && <div className="grid gap-[7px]">{ask.options.filter(({ id }) => id !== 'stop').map(({ id, label }) => <button key={id} type="button" aria-label={say(label)} aria-describedby={`${ask.id} ${id}`.replaceAll(/[\s:]/g, '-')} aria-disabled={busy} onClick={() => !busy && run(api.flows.answer(job, ask.id, id, ask.commit))} className="grid gap-[3px] rounded-[11px] border border-border bg-card px-[13px] py-[9px] text-left text-[13px] leading-normal hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring aria-disabled:opacity-50"><b className="text-[13.5px] font-semibold">{say(label)}</b><span id={`${ask.id} ${id}`.replaceAll(/[\s:]/g, '-')} className="text-muted-foreground">{say(costOf(id))}</span></button>)}</div>}
         {still && <div data-still><Hint icon={<Pause aria-hidden />}>{still === 'room' ? say({ vi: 'Việc này tạm nhường chỗ và sẽ tự chạy tiếp.', en: 'This job gave up its place and goes on by itself.' }) : ask.merge ? say({ vi: 'Việc này đang dừng. Cho làm tiếp rồi bạn mới gộp được.', en: 'This job is paused. Let it go on, then you can merge.' }) : say({ vi: 'Việc này đang dừng. Câu trả lời có tác dụng khi bạn cho làm tiếp.', en: 'This job is paused. Your answer counts once you let it go on.' })}</Hint></div>}
         {refused && <div role="alert" data-refused className="flex items-start gap-2"><TriangleAlert aria-hidden className="mt-[3px] size-[15px] shrink-0 text-agent-question" /><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{say(refused)}</span></div>}
         <div className="mt-0.5 flex flex-wrap items-center gap-[7px]">
            {ask.merge && <Press disabled={busy || !!other || !!still} look="ask" onClick={merge}><GitMerge aria-hidden />{say({ vi: 'Gộp', en: 'Merge' })}</Press>}
            {ask.merge && onOpen && !here && <Press data-see-changes onClick={() => onOpen('diff')}>{say({ vi: 'Xem thay đổi', en: 'See the changes' })}{ask.merge.plus !== undefined && <> <span className="text-added tabular-nums">+{ask.merge.plus}</span><span className="text-removed tabular-nums">−{ask.merge.minus}</span></>}</Press>}
            {/* The place the question speaks of is a press away. VI: Nơi câu hỏi nói tới chỉ cách một lần bấm. */}
            {ask.step === MERGE && !ask.merge && at?.pull && <Press look="main" onClick={() => void api.app.openLink(at.pull!.url)}><GitPullRequest aria-hidden />{say({ vi: `Mở pull request #${at.pull.number}`, en: `Open pull request #${at.pull.number}` })}</Press>}
            {at?.worktreeId && ask.options.some(({ id }) => id === 'ready') && <Press data-open-worktree onClick={() => void newTab(at.worktreeId!).catch(showProblem)}><SquareTerminal aria-hidden />{say({ vi: 'Mở terminal ở worktree', en: 'Open a terminal in the worktree' })}</Press>}
            {/* A merge has no end of the job beside it: its thread has that. VI: Cạnh nút gộp không có nút kết thúc việc: luồng việc có nút đó. */}
            {ask.options.filter(({ id }) => (ask.why === 'limit' ? id === 'stop' : !(ask.merge && id === 'stop'))).map((one) => <Press key={one.id} disabled={busy} aria-expanded={one.id === 'back' && gate ? why !== undefined : undefined} look={one.main ? (gate ? 'ask' : 'main') : 'usual'} onClick={() => (one.id === 'back' && gate ? setWhy(why === undefined ? '' : undefined) : run(api.flows.answer(job, ask.id, one.id, ask.commit)))}>{one.main && ask.deploy && <Rocket aria-hidden />}{say(wordOf(one))}</Press>)}
            {other && <span data-merge-waits className="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground"><Clock aria-hidden className="size-[13px] shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{say({ vi: `Đang gộp ${nameOfTask(other.task)}. Xong thì bạn bấm được.`, en: `${nameOfTask(other.task)} is being merged. You can press this after it.` })}</span></span>}
            {still && mark && still === 'person' && <Press disabled={busy} onClick={() => run(api.pm.resume(desk, job))}>{say({ vi: 'Làm tiếp', en: 'Go on' })}</Press>}
            {gate && !other && !still && <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground"><Lock aria-hidden className="size-[13px]" />{say({ vi: 'Chỉ bạn bấm được', en: 'Only you can press this' })}</span>}
         </div>
         {why !== undefined && (
            <form className="grid gap-[7px]" onSubmit={(event) => (event.preventDefault(), why.trim() && !busy && run(api.flows.answer(job, ask.id, 'back', ask.commit, why.trim())))}>
               <textarea autoFocus rows={2} value={why} data-why aria-label={say({ vi: 'Cần sửa gì?', en: 'What should change?' })} placeholder={say({ vi: `Cần sửa gì? ${coder?.vi ?? 'Bot'} nhận đúng câu này.`, en: `What should change? ${coder?.en ?? 'The bot'} gets these very words.` })} onChange={({ target }) => setWhy(target.value)} onKeyDown={(event) => {
                  if (event.key === 'Escape') return event.preventDefault(), event.stopPropagation(), setWhy(undefined);
                  // As in the box for the PM. VI: Như ở ô nhắn PM.
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) event.preventDefault(), event.currentTarget.form!.requestSubmit();
               }} className={ANSWER} />
               <span className="flex gap-[7px]"><Press type="submit" look="main" small disabled={busy || !why.trim()}>{say(coder ? { vi: `Gửi cho ${coder.vi}`, en: `Send to ${coder.en}` } : { vi: 'Gửi', en: 'Send' })}</Press><Press small onClick={() => setWhy(undefined)}>{say({ vi: 'Thôi', en: 'Never mind' })}</Press></span>
            </form>
         )}
      </div>
   );
}
// A brief up to this long is read without a press. VI: Lời giao không dài hơn mức này thì đọc được ngay, không phải bấm.
const BRIEF = 400;
const DEPLOYS: Words = { vi: 'Bot deploy sẽ làm', en: 'What the deploy bot will do' };
const Said = ({ text }: { text: string }) => <div className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap select-text [overflow-wrap:anywhere] [scrollbar-width:thin]">{text}</div>;

// A bot's question with the answers the PM suggests. A press sends that answer to the PM as the person's words and agrees to nothing; they can write their own too.
// Without answers it is the bot's own question, as the PM cannot run: what is written here goes straight to the bot.
// VI: Câu hỏi của một bot kèm các câu trả lời PM gợi ý. Bấm thì câu đó gửi cho PM như lời người dùng và không đồng ý điều gì; họ cũng có thể tự viết.
// VI: Không có câu trả lời nào thì đó là câu hỏi của chính bot, vì PM không chạy được: điều viết ở đây tới thẳng bot.
export function ChoicesCard({ desk, line: { job, card, by, text, options, task }, open, chosen, mark = true }: { desk: string; mark?: boolean } & Pick<Extract<Item, { kind: 'choices' }>, 'line' | 'open' | 'chosen'>) {
   const say = useSay();
   const { busy, run } = useBusy();
   const [words, setWords] = useState('');
   const step = usePm(({ rooms }) => rooms?.find((room) => room.desk === desk)?.jobs.find(({ id }) => id === job)?.steps.find((one) => one.card === card)?.id);
   if (!open) return chosen === undefined
      ? <Hint icon={<Undo2 aria-hidden />}>{say({ vi: `“${text}” đã đóng, không nút nào được bấm.`, en: `“${text}” is closed, and no button was pressed.` })}</Hint>
      : <Hint icon={<Check aria-hidden />}>{text} <b className="font-medium text-foreground">{chosen}</b></Hint>;
   return (
      <div data-card={mark ? card : undefined} data-choices={card} role="group" tabIndex={-1} aria-label={say({ vi: `${nameOfTask(task)} cần bạn trả lời`, en: `${nameOfTask(task)} needs an answer from you` })} className={cn(CARD, ASKS)}>
         <h3 className="m-0 max-h-48 overflow-y-auto text-[15px] leading-[1.45] font-semibold whitespace-pre-wrap [overflow-wrap:anywhere] select-text [scrollbar-width:thin]">{text}</h3>
         {!options.length && (
            <>
               <div>{say({ vi: `${by.vi} hỏi thẳng bạn vì lúc đó PM không chạy được. Việc đứng yên tới khi có câu trả lời.`, en: `${by.en} asks you directly, as the PM could not run then. The job stands still until there is an answer.` })}</div>
               <form className="grid gap-[7px]" onSubmit={(event) => (event.preventDefault(), words.trim() && step && !busy && run(api.flows.tell(job, step, words.trim())))}>
                  <textarea rows={2} value={words} data-answer aria-label={say({ vi: `Trả lời ${by.vi}`, en: `Answer ${by.en}` })} placeholder={say({ vi: `${by.vi} nhận đúng câu này.`, en: `${by.en} gets these very words.` })} onChange={({ target }) => setWords(target.value)} onKeyDown={(event) => {
                     // As in the box for the PM. VI: Như ở ô nhắn PM.
                     if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) event.preventDefault(), event.currentTarget.form!.requestSubmit();
                  }} className={ANSWER} />
                  <span><Press type="submit" look="main" small disabled={busy || !words.trim()}>{say({ vi: `Gửi cho ${by.vi}`, en: `Send to ${by.en}` })}</Press></span>
               </form>
            </>
         )}
         {!!options.length && <><div>{say({ vi: `${by.vi} hỏi. Kế hoạch không nói, nên mình không tự trả lời thay bạn. Việc đứng yên tới khi có câu trả lời.`, en: `${by.en} asks. The plan does not say, so I do not answer for you. The job stands still until there is an answer.` })}</div>
         <div className="mt-0.5 flex flex-wrap items-center gap-[7px]">
            {options.map((words, index) => <Press key={words} disabled={busy} className="max-w-full shrink text-left whitespace-normal [overflow-wrap:anywhere]" onClick={() => run(opened(desk).then(() => api.pm.pick(desk, job, card, index)))}>{words}</Press>)}
            <span className="text-[12.5px] text-muted-foreground">{say({ vi: 'hoặc trả lời ở ô dưới', en: 'or answer in the box below' })}</span>
         </div></>}
      </div>
   );
}

// A bot's own request, answered in its chat from here. The PM cannot answer it, and neither can typed words.
// VI: Yêu cầu của chính bot, trả lời vào chat của nó ngay từ đây. PM không trả lời thay được, lời gõ cũng không.
// `mark` is left out in the thread, as in AskCard. VI: Trong luồng việc thì không có `mark`, như ở AskCard.
export function BotCard({ ask: { chatId, approval, root, agent }, steps, role, name, mark = true }: { ask: BotAsk; steps: Member[]; role?: string; name: string; mark?: boolean }) {
   const say = useSay();
   // The bot's own words for the command: Claude puts them in the request, Codex in its reason. VI: Lời của chính bot về lệnh: Claude ghi trong yêu cầu, Codex ghi ở lý do.
   const runs = isShell(approval.toolName);
   const why = runs ? String(approval.input.description || (agent === 'codex' && approval.description) || '').trim() : '';
   return (
      <div data-card={mark ? approval.id : undefined} data-bot-card={approval.id} role="group" tabIndex={-1} aria-label={say({ vi: `${name} chờ bạn`, en: `${name} waits for you` })} className={cn(CARD, ASKS)}>
         {!runs && <div className="flex items-center gap-3"><Bot steps={steps} id={role ?? leadOf(steps)} pose="ask" className="size-[30px]" /><b className="flex-1 font-semibold">{say({ vi: `${name} đang chờ bạn`, en: `${name} waits for you` })}</b><span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground"><Lock aria-hidden className="size-[13px]" />{say({ vi: 'Chỉ bạn trả lời được', en: 'Only you can answer' })}</span></div>}
         <ApprovalCard floating chatId={chatId} approval={approval} root={root} agentName={agentWord(agent)} bot={runs ? { name, why: <div data-bot-why className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{why && say({ vi: `${name} ghi: “${why}”. `, en: `${name} wrote: “${why}”. ` })}{say({ vi: 'Lệnh chạy trong nhánh riêng của việc này.', en: 'It runs in the branch of this job.' })}</div> } : undefined} />
      </div>
   );
}

function Hello({ room, steps }: { room: PmRoom; steps: Member[] }) {
   const say = useSay();
   const named = room.pm.name;
   const name = useApp((state) => state.listings.find(({ repo }) => repo.id === room.desk.split('::')[0])?.repo.displayName ?? '');
   const { busy, run } = useBusy();
   const missing = useMissing(room.pm.agent);
   const branch = worktreeById(room.desk)?.branch;
   return (
      <div data-pm-hello className="flex flex-col items-center gap-1.5 pt-5 pb-1.5 text-center">
         <Bot steps={steps} id={leadOf(steps)} pose="talk" className="size-24" />
         <h2 className="m-0 mt-1.5 max-w-full [overflow-wrap:anywhere] text-[21px] leading-[1.35] font-semibold tracking-[-.012em]">{say(named ? { vi: `Chào bạn, mình là ${named.vi}, PM của ${name}`, en: `Hello, I am ${named.en}, the PM of ${name}` } : { vi: `Chào bạn, mình là PM của ${name}`, en: `Hello, I am the PM of ${name}` })}</h2>
         <p className="m-0 max-w-[470px] text-muted-foreground">{say({ vi: 'Nhắn mình như nhắn đồng nghiệp: hỏi về dự án, hoặc nói điều bạn muốn có. Cần sửa code thì mình đưa kế hoạch trước, bạn đồng ý mới làm. ', en: 'Write as you would to a colleague: ask about the project, or say what you want to have. If code must change I show a plan first, and nothing starts until you agree. ' })}{room.on ? say({ vi: 'Gộp và deploy luôn chờ bạn bấm.', en: 'Merging and deploying always wait for your press.' }) : say({ vi: 'Gộp luôn chờ bạn bấm.', en: 'Merging always waits for your press.' })}</p>
         <div className="mt-4 flex flex-wrap justify-center gap-[7px]">
            {[room.flowie ? { vi: 'Hôm nay có gì cần làm?', en: 'What is there to do today?' } : { vi: `${name} làm được những gì?`, en: `What can ${name} do?` }, { vi: 'Mình muốn thêm một tính năng nhỏ', en: 'I want to add a small feature' }, { vi: 'Tìm giúp mình một lỗi nhỏ nên sửa trước', en: 'Find me a small fault worth fixing first' }].map((words) => <button key={words.en} type="button" aria-disabled={busy || !!missing} onClick={() => !busy && !missing && run(opened(room.desk).then(() => api.pm.send(room.desk, say(words), [])))} className="h-8 rounded-full border border-border px-[13px] text-[13.5px] hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring aria-disabled:opacity-50">{say(words)}</button>)}
         </div>
         {room.source?.commit && branch && <div className="mt-3.5 text-left"><Hint icon={<GitBranch aria-hidden />}>{say({ vi: `Thư mục của bạn đang ở nhánh ${branch}. Mình đọc ${room.source.branch} từ một bản riêng, không động vào thư mục đó.`, en: `Your folder is on the branch ${branch}. I read ${room.source.branch} from a copy of its own and leave your folder alone.` })}</Hint></div>}
      </div>
   );
}

const SIGN_IN: Partial<Record<AgentId, string>> = { claude: 'claude', codex: 'codex login' };
// The PM cannot answer now: why, and who could take its place. VI: PM hiện không trả lời được: vì sao, và ai thay được.
function PmBar({ room: { desk, pm } }: { room: PmRoom }) {
   const say = useSay();
   const { busy, run } = useBusy();
   const missing = useMissing(pm.agent);
   if (!missing && pm.state !== 'limit' && pm.state !== 'failed') return null;
   const name = agentWord(pm.agent);
   const who = say(pm.name ?? { vi: 'PM', en: 'The PM' });
   const other = missing ? missing.other : pm.other;
   const till = pm.resetsAt ? timeOf(pm.resetsAt) : '';
   return (
      <div role="status" data-pm-bar={missing ? 'missing' : pm.state} className="mx-auto mb-2 flex min-h-9 w-[calc(100%-32px)] max-w-[752px] shrink-0 items-center gap-[9px] rounded-xl bg-agent-question/11 py-[7px] pr-2 pl-[13px] text-[13px]">
         <TriangleAlert aria-hidden className="size-[15px] shrink-0 text-agent-question" />
         <span className="min-w-0 flex-1">{missing ? (other
            ? say({ vi: `${who} đang dùng ${name}, nhưng máy này chưa cài hoặc đã tắt nó.`, en: `${who} runs on ${name}, which is not installed here or is turned off.` })
            : say({ vi: `${who} cần Claude Code hoặc Codex. Hãy cài hoặc bật một trong hai. Các việc đang có vẫn xem, trả lời và dừng được.`, en: `${who} needs Claude Code or Codex. Install or turn on one of them. Jobs already here can still be read, answered and stopped.` })) : pm.state === 'limit' ? say({ vi: `${who} hết lượt dùng ${name}${till && ` tới ${till}`}. Việc đang chạy vẫn tiếp tục, tin bạn gửi sẽ chờ.`, en: `${who} has no ${name} usage left${till && ` till ${till}`}. Running jobs go on, and what you write waits.` }) : pm.signedOut ? say({ vi: `${name} chưa đăng nhập nên ${who} chưa trả lời được. Đăng nhập xong thì bấm Thử lại.`, en: `${name} is not signed in, so ${who} cannot answer. Sign in, then press Try again.` }) : say({ vi: `Lượt vừa rồi của ${who} bị lỗi. Việc đang chạy vẫn tiếp tục, tin của bạn vẫn còn.`, en: `${who}’s last turn failed. Running jobs go on, and your message is kept.` })}</span>
         {other && <Press look="main" small disabled={busy} onClick={() => run(opened(desk).then(() => api.pm.choose(desk, other)))}>{say({ vi: `Đổi ${who} sang ${agentWord(other)}`, en: `Run ${inWords(pmName({ pm })).en} on ${agentWord(other)}` })}</Press>}
         {/* It types the command the message names; the person signs in there. VI: Nó gõ sẵn lệnh mà câu báo nêu; người dùng đăng nhập ở đó. */}
         {!missing && pm.signedOut && SIGN_IN[pm.agent] && <Press small onClick={() => void newTab(desk, { command: SIGN_IN[pm.agent] }).catch(showProblem)}><SquareTerminal aria-hidden />{say({ vi: 'Mở Terminal', en: 'Open a terminal' })}</Press>}
         {/* The same agent and model once more. Out of usage with a known time, it goes on by itself then. VI: Vẫn agent và model đó, thử thêm một lần. Hết hạn mức mà biết giờ thì tới lúc đó nó tự chạy tiếp. */}
         {!missing && !pm.resetsAt && <Press look={other ? 'usual' : 'main'} small disabled={busy} onClick={() => run(api.pm.choose(desk, pm.agent, pm.model))}>{say({ vi: 'Thử lại', en: 'Try again' })}</Press>}
         {missing && !other && <Press small onClick={() => openSettings('agents')}>{say({ vi: 'Mở Cài đặt', en: 'Open Settings' })}</Press>}
      </div>
   );
}

function Box({ room, input, inSight }: { room: PmRoom; input: React.RefObject<HTMLTextAreaElement | null>; inSight: (id: string) => boolean }) {
   const say = useSay();
   const { desk, pm } = room;
   const text = usePm((state) => state.words[desk] ?? '');
   const [busy, setBusy] = useState(false);
   const { attached, attach, setAttached } = useAttached(pm.chatId ?? '');
   const picker = useRef<HTMLInputElement>(null);
   // The card in sight when these words were begun. Words put here from elsewhere, or kept from an earlier visit, have none.
   // VI: Thẻ nằm trong tầm mắt lúc bắt đầu gõ những chữ này. Chữ được đặt từ nơi khác, hoặc còn lại từ lần vào trước, thì không có.
   const begun = useRef<ReturnType<typeof cardInSight>>(undefined);
   const words = text.trim();
   // Without an agent to read it nothing is sent, and the words stay. VI: Không có agent để đọc thì không gửi gì, và chữ vẫn còn.
   const missing = useMissing(pm.agent);
   const ready = !busy && !missing && (!!words || !!attached.length);
   const files = (list: FileList) => (pm.chatId ? void attach([...list]) : undefined);
   const send = async () => {
      if (!ready) return;
      setBusy(true);
      try {
         // What was in sight at the press, not after the wait. VI: Thứ nằm trong tầm mắt lúc bấm, không phải sau khi chờ.
         const shown = shownFor(room, begun.current, inSight);
         await opened(desk);
         // The choice on that very card goes with it, in a field of its own; the daemon keeps it only when the words are a yes.
         // VI: Lựa chọn trên chính thẻ đó đi kèm, ở một trường riêng; daemon chỉ lưu khi lời đó là lời đồng ý.
         const plan = shown && room.plans.find(({ id }) => id === shown.id);
         await api.pm.send(desk, words, attached.map(({ file }) => file.path), shown, plan && needsChoice(plan.steps, room.commands) ? usePm.getState().picked[desk] : undefined);
         // What was typed meanwhile stays. VI: Chữ gõ thêm trong lúc đó vẫn còn.
         if ((usePm.getState().words[desk] ?? '') === text) setWords(desk, '');
         begun.current = undefined;
         setAttached([]);
         void readLines(desk);
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
      }
   };
   const label = say({ vi: `Nhắn ${pmName(room).vi}`, en: `Message ${inWords(pmName(room)).en}` });
   const adds = say({ vi: 'Đính kèm file hoặc ảnh', en: 'Attach files or pictures' });
   return (
      <form onSubmit={(event) => (event.preventDefault(), void send())} className="mx-auto mb-3.5 w-[calc(100%-32px)] max-w-[752px] shrink-0 rounded-[18px] border border-border bg-card px-2.5 pt-2 pb-2 shadow-[0_1px_3px_rgb(0_0_0/0.06)] focus-within:border-ring/60 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ring)_12%,transparent)] @max-[767px]/tile:mb-2.5 @max-[767px]/tile:w-[calc(100%-20px)]">
         {!!attached.length && <div className="flex flex-wrap gap-1.5 pb-1">{attached.map(({ file, preview }) => <AttachmentChip key={file.path} file={file} preview={preview} onRemove={() => setAttached((before) => before.filter((one) => one.file !== file))} />)}</div>}
         {busy && room.fetching && <p role="status" data-pm-holds className="m-0 px-1 pb-1 text-[12.5px] text-muted-foreground">{say({ vi: 'Lấy code xong thì tin này được gửi.', en: 'This is sent once the code is here.' })}</p>}
         <div className="flex items-end gap-2">
            <input ref={picker} type="file" multiple hidden onChange={({ target }) => (target.files && files(target.files), (target.value = ''))} />
            <button type="button" disabled={!pm.chatId} aria-label={adds} title={adds} onClick={() => picker.current?.click()} className="grid size-8 shrink-0 place-items-center rounded-[10px] text-muted-foreground hover:bg-foreground/7 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-45"><Paperclip className="size-4" /></button>
            <textarea
               ref={input} rows={1} value={text} data-pm-input aria-label={label} placeholder={label}
               onChange={({ target }) => {
                  if (!text) begun.current = cardInSight(room, inSight);
                  if (!target.value) begun.current = undefined;
                  setWords(desk, target.value);
               }}
               onPaste={(event) => event.clipboardData.files.length && (event.preventDefault(), files(event.clipboardData.files))}
               onDragOver={(event) => event.dataTransfer.types.includes('Files') && event.preventDefault()}
               onDrop={(event) => event.dataTransfer.files.length && (event.preventDefault(), files(event.dataTransfer.files))}
               // Not while an input method is still composing a word. VI: Không khi bộ gõ còn đang ghép chữ.
               onKeyDown={(event) => event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && (event.preventDefault(), void send())}
               className="block max-h-[150px] min-h-8 min-w-0 flex-1 resize-none border-0 bg-transparent py-[5px] text-[14.5px] leading-[22px] [field-sizing:content] outline-none placeholder:text-muted-foreground"
            />
            <button type="submit" aria-disabled={!ready} aria-label={say({ vi: 'Gửi', en: 'Send' })} className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:opacity-45"><ArrowUp className="size-4" /></button>
         </div>
      </form>
   );
}

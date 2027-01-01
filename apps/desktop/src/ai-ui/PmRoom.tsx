// The room of a project's PM (DTD-2429): one conversation, the jobs under way over it, and one job's thread, the team or the past jobs at the
// right (PmSide.tsx). What is shown comes from the daemon's data (pm-room.ts). Merging and deploying are allowed by a button only; a typed
// message carries the plan card that was in sight, and the daemon decides whether it is a yes.
// VI: Phòng PM của một dự án (DTD-2429): một cuộc trò chuyện, các việc đang làm nằm phía trên, và luồng của một việc, đội hoặc các việc cũ ở bên
// VI: phải (PmSide.tsx). Những gì hiện ra lấy từ dữ liệu của daemon (pm-room.ts). Gộp và deploy chỉ cho phép bằng nút; tin gõ mang theo thẻ kế
// VI: hoạch đang nằm trong tầm mắt, và daemon quyết định đó có phải lời đồng ý không.
import { ArrowUp, Check, CircleCheck, GitMerge, History, Info, Lock, MessageCircle, Paperclip, Pause, Rocket, TriangleAlert, Undo2, UserRound } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { KINDS, type Words } from '../ai/flow';
import { needsChoice, roleOf, type Commands, type Job, type PlanStep, type PmRoom, type RoomLine } from '../ai/flow-plan';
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
import { PmSide, type Open } from './PmSide';
import { cardInSight, countsOf, enter, inWords, itemsOf, linkJobs, liveIn, meetsOf, nameOfTask, needsYou, opened, pmName, readLines, refreshRooms, roleIn, setWords, shownFor, standingOf, usePm, type BotAsk, type Item, type JobNow, type RoomNow } from './pm-room';
import { agentWord, openSettings, showProblem, useApp, useSay, useUsableAgents, worktreeById } from './store';
import { Bot, Dots } from './TeamBot';
import { Held } from './TeamQueue';
import { dayOf, dayWords, timeOf } from './TeamRoom';
import { teamOf, withLead, type Member, type Pose } from './team-room';
import { TileButtons } from './Tile';
import { cn, IconButton } from './ui';

// Narrower than this, what opens at the right lies over the room. VI: Hẹp hơn mức này thì phần mở bên phải nằm đè lên phòng.
const NARROW = 760;
// How many lines of the journal are drawn, and how many more a press brings. VI: Vẽ bao nhiêu dòng nhật ký, và mỗi lần bấm thêm bao nhiêu.
const LINES = 200;
const NO_LINES: RoomLine[] = [];

const LOOKS = { usual: 'bg-foreground/8 hover:bg-foreground/14', main: 'bg-primary text-primary-foreground hover:opacity-90', ask: 'bg-agent-question text-background hover:opacity-90' };
// While what it asked for is under way it takes no press but keeps the keyboard: the browser takes the focus from a `disabled` button and never gives it back,
// so Escape would not reach the thread. VI: Trong lúc việc nó yêu cầu đang chạy, nút không nhận bấm nhưng vẫn giữ bàn phím: trình duyệt lấy tiêu điểm khỏi nút
// VI: `disabled` và không trả lại, nên Escape sẽ không tới được luồng việc.
export const Press = ({ look = 'usual', small, disabled, onClick, className, ...more }: ComponentProps<'button'> & { look?: keyof typeof LOOKS; small?: boolean }) => (
   <button type="button" {...more} aria-disabled={disabled} onClick={disabled ? undefined : onClick} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-[9px] font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-disabled:opacity-50 [&_svg]:size-[15px] [&_svg]:shrink-0', small ? 'min-h-7 px-[11px] py-0.5 text-[13px]' : 'min-h-8 px-[13px] py-1 text-[13.5px]', LOOKS[look], className)} />
);
export const Hint = ({ icon, children }: { icon?: ReactNode; children: ReactNode }) => <div className="flex items-start gap-1.5 text-[12.5px] leading-[18px] text-muted-foreground [&>svg]:mt-[2.5px] [&>svg]:size-[13px] [&>svg]:shrink-0">{icon}<span className="min-w-0 [overflow-wrap:anywhere]">{children}</span></div>;
export const ToThread = ({ icon, ok, onOpen, children }: { icon?: ReactNode; ok?: boolean; onOpen?: () => void; children: ReactNode }) => (
   <button type="button" data-to-thread disabled={!onOpen} onClick={onOpen} className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-[9px] bg-foreground/5 pr-2.5 pl-1.5 text-[13px] text-muted-foreground enabled:hover:bg-foreground/8 enabled:hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-3.5 [&_svg]:shrink-0">
      <span className={cn('flex', ok && 'text-agent-done')}>{icon ?? (ok ? <Check /> : <MessageCircle />)}</span><span className="truncate">{children}</span>
   </button>
);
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
   const [width, setWidth] = useState(0);
   useLayoutEffect(() => {
      const observer = new ResizeObserver(() => root.current?.clientWidth && setWidth(root.current.clientWidth));
      observer.observe(root.current!);
      return () => observer.disconnect();
   }, []);
   const small = width < NARROW;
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
      const at = rooms.find(({ jobs }) => jobs.some(({ id }) => id === show));
      if (!at && !runs.some((run) => run.id === show && roomOf(run) === tab.worktreeId)) return;
      if (at) setChosen(at.desk);
      setOpen({ job: show });
      const ask = room.jobs.concat(at?.jobs ?? []).find(({ id }) => id === show);
      const id = ask?.asks[0]?.id ?? ask?.waits?.[0]?.approval.id;
      if (id) setFlash({ id });
      useFlows.setState({ show: undefined });
   });
   useEffect(() => {
      // Each visit, and again under another daemon. When it failed the next visit or what is sent asks again; the room shows its journal
      // without it. VI: Mỗi lần vào phòng, và lần nữa khi có daemon khác. Lỗi thì lần vào sau hoặc lần gửi sau hỏi lại; không có nó phòng vẫn hiện nhật ký.
      if (visible && able) void enter(desk).catch(showProblem);
   }, [visible, desk, link, able]);
   const openJob = (job: string) => (setFlash(undefined), setOpen({ job }));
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
      const middle = card && card.top + card.height / 2;
      return !!box && middle !== undefined && middle > box.top && middle < box.bottom && !(small && open);
   };
   return (
      <div ref={root} onFocus={({ target }) => void (last.current = target)} data-pm-room={desk} data-beat={4} className="relative flex min-h-0 flex-1 leading-normal">
         <section inert={small && !!open} aria-label={say({ vi: 'Phòng PM', en: 'The PM’s room' })} className="flex min-w-0 flex-1 flex-col">
            <Head tab={tab} room={room} rooms={rooms} steps={steps} small={small} open={open} onOpen={setOpen} onChoose={(next) => (setOpen(undefined), setChosen(next))} />
            <Strip room={room} steps={steps} small={small} open={open} onOpen={openJob} onAnswer={(job) => {
               if (!job.asks[0]) openJob(job.id);
               const id = job.asks[0]?.id ?? job.waits?.[0]?.approval.id;
               if (id) setFlash({ id });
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
   const pose: Pose = pm.state === 'limit' || pm.state === 'failed' ? 'back' : live.some(needsYou) ? 'ask' : pm.state === 'work' ? 'talk' : 'wait';
   const words = say(countsOf(room));
   const label = say({ vi: 'Xem đội', en: 'See the team' });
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
            <p role="status" data-pm-counts title={words} className="m-0 truncate text-[12.5px] leading-[17px] text-muted-foreground">{words}</p>
         </div>
         <button type="button" data-pm-team title={label} aria-label={label} aria-expanded={open === 'team'} onClick={() => toggle('team')} className="flex h-10 shrink-0 items-center rounded-[10px] px-2 hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring aria-expanded:bg-foreground/8">
            {teamOf(team).filter(({ kind }) => kind !== 'in').slice(0, small ? 3 : 5).map(({ id }) => {
               const busy = live.some((job) => job.state === 'run' && !job.waits && job.now?.role === id);
               return <Bot key={id} steps={steps} id={id} pose={busy ? 'work' : 'sleep'} className={cn('mx-[3px] size-[30px]', !busy && 'opacity-45')} />;
            })}
         </button>
         <IconButton label={say({ vi: 'Các việc đã qua', en: 'Past jobs' })} active={open === 'past'} expanded={open === 'past'} className="size-9 rounded-[10px]" onClick={() => toggle('past')}><History /></IconButton>
         <TileButtons worktreeId={deskOf(useApp.getState(), tab)} id={tab.id} />
      </header>
   );
}

const PIPS: Partial<Record<Job['steps'][number]['state'], string>> = { done: 'bg-agent-done', run: 'bg-agent-working', ask: 'bg-agent-question', limit: 'bg-agent-question', fail: 'bg-agent-question' };
// One line for each job, in the daemon's order: those that need the person first. VI: Mỗi việc một dòng, theo thứ tự của daemon: việc cần người dùng đứng đầu.
function Strip({ room, steps, small, open, onOpen, onAnswer }: { room: RoomNow; steps: Member[]; small: boolean; open?: Open; onOpen: (job: string) => void; onAnswer: (job: JobNow) => void }) {
   const say = useSay();
   const live = liveIn(room);
   if (!live.length) return null;
   return (
      <ul aria-label={say({ vi: 'Các việc đang làm', en: 'Jobs under way' })} data-pm-jobs className="mx-3 my-0 grid max-h-[202px] shrink-0 list-none gap-px overflow-y-auto rounded-xl bg-foreground/4 p-[3px] [scrollbar-width:thin]">
         {live.map((job) => {
            const asks = needsYou(job);
            const words = say(standingOf(job, room));
            const name = nameOfTask(job.task);
            const gate = job.asks[0] ? job.asks[0].why === 'gate' : !job.waits;
            const meets = meetsOf(job).map(say).join(', ');
            return (
               <li key={job.id} data-job={job.id} data-state={job.state} className={cn('flex min-h-[38px] min-w-0 items-center gap-2.5 rounded-[9px] pr-1.5 pl-2', asks ? 'bg-agent-question/10 hover:bg-agent-question/15' : typeof open === 'object' && open.job === job.id ? 'bg-foreground/8' : 'hover:bg-foreground/5')}>
                  <button type="button" title={say({ vi: 'Mở luồng việc', en: 'Open the thread' })} onClick={() => onOpen(job.id)} className="flex h-[38px] min-w-0 flex-1 items-center gap-3 rounded-[7px] text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                     <Bot steps={steps} id={roleIn(job) ?? leadOf(steps)} pose={asks ? 'ask' : job.state === 'run' ? 'work' : 'sleep'} className="size-[26px]" />
                     {job.task.identifier && <code className="shrink-0 font-mono text-xs text-muted-foreground">{job.task.identifier}</code>}
                     <span className={cn('truncate font-medium', small ? 'flex-1' : 'flex-[0_1_auto]')}>{job.task.title}</span>
                     {job.lead && !small && <small title={say({ vi: 'Do một chat riêng dẫn, từ trước khi có PM', en: 'Led by a chat of its own, from before the PM' })} className="shrink-0 rounded-md bg-foreground/7 px-1.5 text-[11.5px] leading-5 text-muted-foreground">{say({ vi: 'chat riêng dẫn', en: 'own chat leads' })}</small>}
                     <span title={words} className={cn('min-w-0 flex-1 truncate', asks ? 'text-[color-mix(in_srgb,var(--agent-question)_80%,var(--foreground))]' : 'text-muted-foreground')}>
                        {words}{meets && <span data-meets title={job.overlaps!.flatMap(({ files }) => files).join('\n')} className="text-agent-question"> · {meets}</span>}
                     </span>
                     {job.state === 'run' && !asks && <Dots />}
                     {!small && <span aria-hidden className="flex shrink-0 gap-[3px]">{job.steps.map(({ id, state }) => <i key={id} className={cn('h-1 w-3.5 rounded-[3px]', PIPS[state] ?? 'bg-foreground/15')} />)}</span>}
                  </button>
                  {asks && <Press look="ask" small aria-label={gate ? say({ vi: `Xem ${name}`, en: `Look at ${name}` }) : say({ vi: `Trả lời ${name}`, en: `Answer ${name}` })} onClick={() => onAnswer(job)}>{gate ? say({ vi: 'Xem', en: 'Look' }) : say({ vi: 'Trả lời', en: 'Answer' })}</Press>}
               </li>
            );
         })}
      </ul>
   );
}

function Feed({ room, steps, visible, flash, outer, onOpen }: { room: PmRoom; steps: Member[]; visible: boolean; flash?: { id: string }; outer: RefObject<HTMLDivElement | null>; onOpen: (job: string) => void }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const { desk } = room;
   const news = usePm((state) => state.rooms);
   const all = usePm((state) => state.lines[desk]);
   const [most, setMost] = useState(LINES);
   useEffect(() => void (visible && readLines(desk)), [visible, desk, news]);
   const lines = all ?? NO_LINES;
   const pm = inWords(pmName(room));
   const items = useMemo(() => (all ? itemsOf(room, all.slice(-most)) : []), [room, all, most]);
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
               return (
                  <div key={item.key} className={item.at && item.at > born.current ? 'team-new' : undefined}>
                     {!!next && <div className="flex justify-center pt-2 text-xs text-muted-foreground">{dayWords(next, lang)}</div>}
                     <Row item={item} room={room} steps={steps} goes={goes} onOpen={onOpen} />
                  </div>
               );
            })}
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
   limit: { vi: 'tạm đứng vì hết hạn mức.', en: 'stands still: no usage left.' },
   gate: { vi: 'chờ bạn duyệt.', en: 'waits for your approval.' }, start: { vi: 'chờ bạn duyệt.', en: 'waits for your approval.' },
   rounds: { vi: 'cần bạn quyết.', en: 'needs a decision from you.' }, stuck: { vi: 'cần bạn quyết.', en: 'needs a decision from you.' },
};
const MERGES: Words = { vi: 'chờ bạn cho gộp.', en: 'waits for your merge.' };
function Row({ item, room, steps, goes, onOpen }: { item: Item; room: PmRoom; steps: Member[]; goes: boolean; onOpen: (job: string) => void }) {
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
   const asks = item.kind === 'ask' && item.open;
   // Flowie led it and merged nothing, as in a project that is on neither GitHub nor Azure DevOps: the work is on its branch. Every job has a branch, so it is named only when a commit was made there.
   // VI: Flowie dẫn việc này và không gộp gì, như ở dự án không có GitHub hay Azure DevOps: phần việc nằm trên nhánh của nó. Việc nào cũng có nhánh, nên chỉ nêu tên khi trên đó đã có commit.
   const ended = item.kind === 'job' && item.line.what === 'done' ? room.jobs.find(({ id }) => id === item.line.job) : undefined;
   const committed = useFlows(({ runs }) => !!ended && !!runs.find(({ id }) => id === ended.id)?.commit);
   const onBranch = ended && committed && !ended.lead && !ended.pull ? ended.branch : undefined;
   const task = item.kind === 'ask' ? room.jobs.find(({ id }) => id === item.job)?.task : undefined;
   const done = item.kind === 'job' && (item.line.what === 'done' || item.line.what === 'merged');
   // The PM is drawn once for what it says in a row; a question has it again. VI: PM được vẽ một lần cho các tin liền nhau; câu hỏi thì vẽ lại.
   const hides = goes && !asks;
   return (
      <article data-line={item.kind} className={cn('group flex items-start gap-[17px]', hides ? 'mt-3' : 'mt-5')}>
         <span className={cn(hides && 'invisible')}><Bot steps={steps} id={leadOf(steps)} pose={asks ? 'ask' : done ? 'done' : 'wait'} /></span>
         <div className="flex min-w-0 flex-1 flex-col items-start gap-[9px] pt-px">
            {item.kind === 'pm' ? <div className="max-w-full"><Markdown text={linkJobs(item.text, room.jobs)} /></div>
               : item.kind === 'plan' ? <PlanCard item={item} room={room} steps={steps} onOpen={onOpen} />
               : item.kind === 'ask' ? (
                  <>
                     {task && <p data-ask-job={item.job} className="m-0 max-w-full [overflow-wrap:anywhere]">{!asks && say({ vi: 'Về ', en: 'About ' })}<button type="button" title={say({ vi: 'Mở luồng việc', en: 'Open the thread' })} onClick={() => onOpen(item.job)} className="rounded-sm text-left font-medium text-hot hover:underline focus-visible:outline-2 focus-visible:outline-ring">{nameOfTask(task)}</button>{asks ? ` ${say(item.ask.merge ? MERGES : WAITS[item.ask.why])}` : '.'}</p>}
                     <AskCard desk={room.desk} item={item} name={task && nameOfTask(task)} onOpen={() => onOpen(item.job)} />
                  </>
               )
               : item.kind === 'job' ? <ToThread ok={done} icon={item.line.what === 'paused' ? <Pause /> : item.line.what === 'merged' ? <GitMerge /> : undefined} onOpen={() => onOpen(item.line.job)}>{nameOfTask(item.line.task)} {say(JOB_WORDS[item.line.what])}{onBranch && ` ${say({ vi: 'trên nhánh', en: 'on the branch' })} ${onBranch}`} · {say({ vi: 'xem luồng việc', en: 'see the thread' })}</ToThread>
               : <Hint icon={<Info aria-hidden />}>{say(item.words)}</Hint>}
         </div>
         {time}
      </article>
   );
}

const CARD = 'relative flex w-full max-w-[560px] flex-col gap-[9px] rounded-[14px] border px-3.5 py-3 text-[13.5px] leading-normal outline-none';
const QUIET = 'border-border bg-[color-mix(in_srgb,var(--card)_75%,transparent)]';
const ASKS = 'border-agent-question/45 bg-[color-mix(in_srgb,var(--agent-question)_6%,var(--card))]';
// One press at a time; what failed is said and can be pressed again. VI: Mỗi lúc một lần bấm; lỗi thì báo và bấm lại được.
export function useBusy() {
   const [busy, setBusy] = useState(false);
   return { busy, run: (what: Promise<unknown>) => (setBusy(true), void act(what).finally(() => setBusy(false))) };
}

// How the bots that write and test code run commands, chosen once for the project with the yes to its first plan (FIRST_YES), and changed
// in the team's panel. VI: Các bot viết và thử code chạy lệnh thế nào, chọn một lần cho cả dự án cùng lời đồng ý kế hoạch đầu tiên (FIRST_YES), và đổi
// VI: lại ở bảng Đội.
const FIRST_YES: [Commands, Words][] = [['alone', { vi: 'Làm, tự chạy lệnh trong nhánh riêng', en: 'Go, run commands alone in its own branch' }], ['ask', { vi: 'Làm, hỏi từng lệnh', en: 'Go, ask before each command' }]];
const COMMANDS: [Commands, Words][] = [['ask', { vi: 'Hỏi tôi trước mỗi lệnh', en: 'Ask me before each command' }], ['alone', { vi: 'Tự chạy trong nhánh của việc', en: 'Run them alone in the job’s branch' }]];
export function CommandsChoice({ value, busy, onChoose }: { value?: Commands; busy: boolean; onChoose: (choice: Commands) => void }) {
   const say = useSay();
   const label = say({ vi: 'Bot viết và thử code chạy lệnh thế nào?', en: 'How do the bots that write and test code run commands?' });
   return (
      <div role="group" aria-label={label} data-pm-commands={value ?? 'none'} className="grid gap-1.5">
         <span>{label}</span>
         <span className="flex flex-wrap gap-1.5">{COMMANDS.map(([one, words]) => <Press key={one} small disabled={busy} aria-pressed={value === one} className={value === one ? 'outline-2 outline-foreground/45' : undefined} onClick={() => onChoose(one)}>{say(words)}</Press>)}</span>
      </div>
   );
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
function PlanCard({ item: { plan, open, how, job }, room, steps, onOpen }: { item: Extract<Item, { kind: 'plan' }>; room: PmRoom; steps: Member[]; onOpen: (job: string) => void }) {
   const say = useSay();
   const { busy, run } = useBusy();
   const name = nameOfTask(plan.task);
   if (!open) {
      if (how === 'agreed') return <ToThread ok onOpen={job ? () => onOpen(job) : undefined}>{say({ vi: 'Đã giao', en: 'Given out' })} · {name}{job && ` · ${say({ vi: 'xem luồng việc', en: 'see the thread' })}`}</ToThread>;
      return <Hint icon={how === 'dropped' ? undefined : <Undo2 aria-hidden />}>{how === 'dropped' ? say({ vi: `Đã bỏ kế hoạch cho ${name}.`, en: `The plan for ${name} was dropped.` }) : say({ vi: `Kế hoạch này cho ${name} không còn hiệu lực vì đã đổi.`, en: `This plan for ${name} no longer holds, as it changed.` })}</Hint>;
   }
   const shown = { id: plan.id, rev: plan.rev, hash: plan.hash };
   // No job that changes code begins before that is chosen, so the first yes has two buttons and neither stands out.
   // VI: Chưa chọn thì không việc nào có sửa code được bắt đầu, nên lời đồng ý đầu tiên có hai nút và không nút nào nổi hơn.
   const choose = needsChoice(plan.steps, room.commands);
   // Those that ask before each command whatever is chosen, as the daemon says. VI: Những agent chọn gì cũng vẫn hỏi trước từng lệnh, theo lời daemon.
   const asksOn = choose ? [...new Set(plan.steps.flatMap(({ agent, asks, skip }) => (asks && agent && !skip ? [agentWord(agent)] : [])))].join(', ') : '';
   // Where Codex asks, it works in a read-only sandbox (codexPolicy): reading runs unasked, files and the network do not. VI: Ở mức hỏi, Codex làm trong vùng chỉ đọc (codexPolicy): lệnh đọc chạy không hỏi, sửa file và ra mạng thì hỏi.
   const codexAsks = choose && plan.steps.some(({ kind, agent, access, skip }) => !skip && (kind === 'code' || kind === 'test') && agent === 'codex' && access === 'ask');
   const first = plan.after && room.jobs.find(({ id }) => id === plan.after);
   // The bot of a step: the first of a kind and the second are two bots, as in the team. VI: Bot của một bước: bước đầu và bước thứ hai cùng loại là hai bot, như trong đội.
   const roles = plan.steps.map((step) => roleOf(plan, step));
   return (
      <div data-card={plan.id} data-rev={plan.rev} role="group" tabIndex={-1} aria-label={say({ vi: `Kế hoạch cho ${name}`, en: `The plan for ${name}` })} className={cn(CARD, QUIET)}>
         <div>
            <h3 className="m-0 text-sm leading-[1.45] font-semibold">{plan.task.identifier && <code className="mr-1.5 font-mono text-xs font-normal text-muted-foreground">{plan.task.identifier}</code>}{plan.task.title}</h3>
            <p className="m-0 [overflow-wrap:anywhere] select-text">{plan.goal}</p>
         </div>
         {!!plan.todo?.length && <ul data-plan-do className="m-0 grid list-disc gap-0.5 pl-5">{plan.todo.map((one) => <li key={one} className="[overflow-wrap:anywhere] select-text">{one}</li>)}</ul>}
         {!!plan.mind?.length && <div data-plan-mind className="grid gap-1"><b className="font-semibold">{say({ vi: 'Cần để ý', en: 'Mind this' })}</b>{plan.mind.map((one) => <Hint key={one} icon={<TriangleAlert aria-hidden />}>{one}</Hint>)}</div>}
         <ul className="m-0 grid list-none gap-1 p-0">
            {plan.steps.map((step, index) => (
               <li key={step.id} data-plan-step={step.id} className="flex min-h-7 items-start gap-2.5">
                  {step.kind === 'gate' ? <span aria-hidden className="grid size-[26px] shrink-0 place-items-center rounded-lg bg-agent-question/14 text-agent-question"><UserRound className="size-3.5" /></span> : <Bot steps={steps} id={roles[index]!} pose={step.skip ? 'sleep' : 'wait'} className={cn('size-[26px]', step.skip && 'opacity-45')} />}
                  <span className={cn('min-w-0 flex-1 pt-[3px] [overflow-wrap:anywhere]', step.skip && 'text-muted-foreground')}>
                     <b className="font-semibold">{say(step.name)}</b> {step.skip ? say({ vi: `bỏ qua: ${typeof step.skip === 'string' ? step.skip : step.skip.vi}`, en: `left out: ${typeof step.skip === 'string' ? step.skip : step.skip.en}` }) : step.kind === 'gate' ? say({ vi: 'trước khi đi tiếp', en: 'before it goes on' }) : step.brief}
                     {step.agent && !step.skip && <small className="block text-xs text-muted-foreground">{agentWord(step.agent)} · {say(choose && (step.kind === 'code' || step.kind === 'test') ? rightsOf(step) : ACCESS_WORDS[step.access][0])}</small>}
                  </span>
               </li>
            ))}
         </ul>
         <div className="text-[12.5px] text-muted-foreground">
            {say({ vi: `Quy trình ${plan.flow}`, en: `Flow: ${plan.flow}` })}{plan.after && ` · ${say({ vi: `bắt đầu sau ${first ? nameOfTask(first.task) : 'việc khác'}`, en: `begins after ${first ? nameOfTask(first.task) : 'another job'}` })}`}
            {!!plan.files.length && <details className="mt-0.5"><summary className="w-max cursor-pointer hover:text-foreground">{say({ vi: `Dự kiến sửa ${plan.files.length} file`, en: `Expects to change ${plan.files.length} ${plan.files.length === 1 ? 'file' : 'files'}` })}</summary>{plan.files.map((path) => <code key={path} className="block truncate font-mono text-xs" title={path}>{path}</code>)}</details>}
         </div>
         {(plan.newTask || (!plan.task.identifier && room.flowie)) && <label className="flex w-max max-w-full cursor-pointer items-center gap-2"><input type="checkbox" checked={!!plan.newTask} disabled={busy} onChange={() => run(opened(room.desk).then(() => api.pm.newTask(room.desk, plan.id, !plan.newTask)))} />{say({ vi: `Tạo task Flowie từ nội dung này, dự án ${plan.newTask ?? room.flowie}`, en: `Create a Flowie task from this, project ${plan.newTask ?? room.flowie}` })}</label>}
         {choose && <Hint icon={<TriangleAlert aria-hidden />}>{say({ vi: 'Tự chạy thì bot có thể chạy cả lệnh ngoài ý muốn, nên khoá nhánh chính trên GitHub hoặc Azure DevOps. Chọn một lần cho dự án, đổi lại ở bảng Đội.', en: 'Alone, a bot may also run commands you did not want, so protect the main branch on GitHub or Azure DevOps. Chosen once for the project; the team panel changes it.' })}</Hint>}
         {codexAsks && <Hint icon={<Info aria-hidden />}>{say({ vi: 'Nếu chọn hỏi từng lệnh, Codex hỏi trước khi sửa file hoặc ra mạng. Lệnh chỉ đọc thì tự chạy trong vùng khoá.', en: 'If each command is asked, Codex asks before it changes files or reaches the network. Commands that only read run by themselves in a locked sandbox.' })}</Hint>}
         {asksOn && <Hint icon={<Info aria-hidden />}>{say({ vi: `${asksOn} vẫn hỏi từng lệnh dù bạn chọn tự chạy.`, en: `${asksOn} still asks before each command, even if you let the bots run them alone.` })}</Hint>}
         <div className="mt-0.5 flex flex-wrap items-center gap-[7px]">
            {choose ? FIRST_YES.map(([one, words]) => <Press key={one} look="main" disabled={busy} onClick={() => run(opened(room.desk).then(() => api.pm.agree(room.desk, shown, one)))}>{say(words)}</Press>)
               : <Press look="main" disabled={busy} onClick={() => run(opened(room.desk).then(() => api.pm.agree(room.desk, shown)))}>{say({ vi: 'Làm đi', en: 'Go ahead' })}</Press>}
            <Press disabled={busy} onClick={() => run(opened(room.desk).then(() => api.pm.drop(room.desk, plan.id)))}>{say({ vi: 'Thôi', en: 'Drop it' })}</Press>
            <span className="text-[12.5px] text-muted-foreground">{say({ vi: 'hoặc nhắn để đổi', en: 'or write to change it' })}</span>
         </div>
      </div>
   );
}

// A question of a job. Only a press answers it, and the answer carries the commit that was shown. `mark` is left out in the thread, so
// the button of the strip finds the one in the talk. VI: Câu hỏi của một việc. Chỉ bấm nút mới trả lời được, và câu trả lời mang theo commit đã
// VI: hiện. Trong luồng việc thì không có `mark`, để nút trên dải việc tìm đúng thẻ trong cuộc trò chuyện.
// A merge is let go by its own button and by nothing else: `options` holds no yes to it (flow-runs.ts), and the call names the commit on the card. Why it
// was refused stays on the card, whose button can be pressed again; when that press closed the card, a notice says it instead.
// VI: Việc gộp chỉ được cho phép bằng nút riêng: `options` không có lời đồng ý nào cho nó (flow-runs.ts), và lệnh gọi nêu đúng commit trên thẻ. Lý do bị từ
// VI: chối nằm lại trên thẻ và nút vẫn bấm lại được; nếu chính lần bấm đó làm thẻ đóng lại thì một thông báo nói thay.
export function AskCard({ desk, item: { ask, job, open, answer }, mark = true, name, onOpen }: { desk: string; item: Extract<Item, { kind: 'ask' }>; mark?: boolean; name?: string; onOpen?: () => void }) {
   const say = useSay();
   const { busy, run } = useBusy();
   const [refused, setRefused] = useState<Words>();
   const gate = ask.why === 'gate';
   const merge = () => {
      setRefused(undefined);
      run(api.pm.merge(desk, job, ask.id, ask.commit!).catch(async (cause: unknown) => {
         await refreshRooms();
         if (!usePm.getState().rooms?.some(({ jobs }) => jobs.some((one) => one.id === job && one.asks.some(({ id }) => id === ask.id)))) throw cause;
         setRefused(wordsOf(cause));
      }));
   };
   if (!open) {
      if (!answer) return <Hint icon={<Undo2 aria-hidden />}>{say({ vi: `“${ask.title.vi}” không còn hiệu lực.`, en: `“${ask.title.en}” no longer holds.` })}</Hint>;
      const said = answer.label ? say(answer.label) : say({ vi: 'đã trả lời', en: 'answered' });
      return gate && onOpen ? <ToThread ok onOpen={onOpen}>{say({ vi: 'Bạn đã bấm', en: 'You pressed' })} “{said}” · {say({ vi: 'xem luồng việc', en: 'see the thread' })}</ToThread> : <Hint icon={<Check aria-hidden />}>{say(ask.title)} <b className="font-medium text-foreground">{said}</b></Hint>;
   }
   return (
      <div data-card={mark ? ask.id : undefined} data-ask-card={ask.id} role="group" tabIndex={-1} aria-label={name ? say({ vi: `${name} cần bạn`, en: `${name} needs you` }) : say({ vi: 'Cần bạn', en: 'Needs you' })} className={cn(CARD, ASKS)}>
         <h3 className="m-0 text-sm leading-[1.45] font-semibold">{say(ask.title)}</h3>
         {ask.facts.map(({ ok, words }) => <div key={words.en} data-fact={ok ? 'ok' : 'note'} className="flex items-start gap-2">{ok ? <CircleCheck aria-hidden className="mt-[3px] size-[15px] shrink-0 text-agent-done" /> : <TriangleAlert aria-hidden className="mt-[3px] size-[15px] shrink-0 text-agent-question" />}<span>{say(words)}</span></div>)}
         <div className="[overflow-wrap:anywhere] text-muted-foreground">{say(ask.text)}</div>
         {ask.said && <details><summary className="w-max cursor-pointer text-muted-foreground hover:text-foreground">{say({ vi: 'Đọc lời của agent', en: 'Read what the agent wrote' })}</summary><div className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap select-text [overflow-wrap:anywhere] [scrollbar-width:thin]">{ask.said}</div></details>}
         {refused && <div role="alert" data-refused className="flex items-start gap-2"><TriangleAlert aria-hidden className="mt-[3px] size-[15px] shrink-0 text-agent-question" /><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{say(refused)}</span></div>}
         <div className="mt-0.5 flex flex-wrap items-center gap-[7px]">
            {ask.merge && <Press disabled={busy} look="ask" onClick={merge}><GitMerge aria-hidden />{say({ vi: 'Gộp', en: 'Merge' })}</Press>}
            {ask.options.map(({ id, label, main }) => <Press key={id} disabled={busy} look={main ? (gate ? 'ask' : 'main') : 'usual'} onClick={() => run(api.flows.answer(job, ask.id, id, ask.commit))}>{main && ask.deploy && <Rocket aria-hidden />}{say(label)}</Press>)}
            {gate && <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground"><Lock aria-hidden className="size-[13px]" />{say({ vi: 'Chỉ bạn bấm được', en: 'Only you can press this' })}</span>}
         </div>
      </div>
   );
}

// A bot's own request, answered in its chat from here. The PM cannot answer it, and neither can typed words.
// VI: Yêu cầu của chính bot, trả lời vào chat của nó ngay từ đây. PM không trả lời thay được, lời gõ cũng không.
export function BotCard({ ask: { chatId, approval, root, agent }, steps, role, name }: { ask: BotAsk; steps: Member[]; role?: string; name: string }) {
   const say = useSay();
   return (
      <div data-card={approval.id} role="group" tabIndex={-1} aria-label={say({ vi: `${name} chờ bạn`, en: `${name} waits for you` })} className={cn(CARD, ASKS)}>
         <div className="flex items-center gap-3"><Bot steps={steps} id={role ?? leadOf(steps)} pose="ask" className="size-[30px]" /><b className="flex-1 font-semibold">{say({ vi: `${name} đang chờ bạn`, en: `${name} waits for you` })}</b><span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground"><Lock aria-hidden className="size-[13px]" />{say({ vi: 'Chỉ bạn trả lời được', en: 'Only you can answer' })}</span></div>
         <ApprovalCard floating chatId={chatId} approval={approval} root={root} agentName={agentWord(agent)} />
      </div>
   );
}

function Hello({ room, steps }: { room: PmRoom; steps: Member[] }) {
   const say = useSay();
   const named = room.pm.name;
   const name = useApp((state) => state.listings.find(({ repo }) => repo.id === room.desk.split('::')[0])?.repo.displayName ?? '');
   const { busy, run } = useBusy();
   const missing = useMissing(room.pm.agent);
   const rules: [ReactNode, Words, Words][] = [
      [<Check key="1" />, { vi: 'Mình tự làm', en: 'I just do' }, { vi: 'Trả lời, đọc code, nhờ BA phân tích', en: 'Answer, read code, have things analysed' }],
      [<MessageCircle key="2" />, { vi: 'Mình hỏi trước', en: 'I ask first' }, { vi: 'Mọi việc sửa code', en: 'Anything that changes code' }],
      [<Lock key="3" />, { vi: 'Chỉ bạn bấm', en: 'Only you press' }, { vi: 'Gộp và deploy', en: 'Merge and deploy' }],
   ];
   return (
      <div data-pm-hello className="flex flex-col items-center gap-1.5 pt-5 pb-1.5 text-center">
         <Bot steps={steps} id={leadOf(steps)} pose="talk" className="size-24" />
         <h2 className="m-0 mt-1.5 max-w-full [overflow-wrap:anywhere] text-[21px] leading-[1.35] font-semibold tracking-[-.012em]">{say(named ? { vi: `Chào bạn, mình là ${named.vi}, PM của ${name}`, en: `Hello, I am ${named.en}, the PM of ${name}` } : { vi: `Chào bạn, mình là PM của ${name}`, en: `Hello, I am the PM of ${name}` })}</h2>
         <p className="m-0 max-w-[470px] text-muted-foreground">{say({ vi: 'Cứ nhắn như với đồng nghiệp: hỏi một task, nhờ phân tích, hay giao việc. Mình chia cho đội rồi báo lại ở đây.', en: 'Write as you would to a colleague: ask about a task, have it analysed, or give it out. I share it among the team and report back here.' })}</p>
         <div className="mt-[18px] grid w-full max-w-[600px] grid-cols-3 gap-px overflow-hidden rounded-[14px] border border-border bg-border text-left @max-[767px]/tile:grid-cols-1">
            {rules.map(([icon, title, what]) => <div key={title.en} className="bg-background px-3.5 py-3 text-[13px] leading-normal"><b className="mb-[3px] flex items-center gap-[7px] font-semibold [&_svg]:size-3.5">{icon}{say(title)}</b><span className="text-muted-foreground">{say(what)}</span></div>)}
         </div>
         <div className="mt-4 flex flex-wrap justify-center gap-[7px]">
            {[{ vi: 'Hôm nay có gì cần làm?', en: 'What is there to do today?' }, { vi: 'Đội có những ai?', en: 'Who is on the team?' }].map((words) => <button key={words.en} type="button" aria-disabled={busy || !!missing} onClick={() => !busy && !missing && run(opened(room.desk).then(() => api.pm.send(room.desk, say(words), [])))} className="h-8 rounded-full border border-border px-[13px] text-[13.5px] hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-ring aria-disabled:opacity-50">{say(words)}</button>)}
         </div>
      </div>
   );
}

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
            : say({ vi: `${who} cần Claude Code hoặc Codex. Hãy cài hoặc bật một trong hai. Các việc đang có vẫn xem, trả lời và dừng được.`, en: `${who} needs Claude Code or Codex. Install or turn on one of them. Jobs already here can still be read, answered and stopped.` })) : pm.state === 'limit' ? say({ vi: `${who} hết hạn mức ${name}${till && ` tới ${till}`}. Việc đang chạy vẫn tiếp tục.`, en: `${who} has no ${name} usage left${till && ` till ${till}`}. Running jobs go on.` }) : say({ vi: `Lượt vừa rồi của ${who} bị lỗi. Việc đang chạy vẫn tiếp tục. Nhắn lại để ${who} thử lại.`, en: `${who}’s last turn failed. Running jobs go on. Write again to have it try once more.` })}</span>
         {other && <Press look="main" small disabled={busy} onClick={() => run(opened(desk).then(() => api.pm.choose(desk, other)))}>{say({ vi: `Đổi ${who} sang ${agentWord(other)}`, en: `Run ${inWords(pmName({ pm })).en} on ${agentWord(other)}` })}</Press>}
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
         await api.pm.send(desk, words, attached.map(({ file }) => file.path), shown);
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

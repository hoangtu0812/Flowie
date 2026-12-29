// The room of a desk's team (DTD-2329): the tasks given to the desk follow one another in one conversation, and the bots that do them
// are its members. What is said comes from the log of the runs, what each bot is doing from its step and its own chat. The chart is a
// second way to look at the same task. A question of Flowie is answered by its buttons only; no message counts as an approval.
// VI: Phòng của đội ở một bàn (DTD-2329): các task giao cho bàn nối tiếp nhau trong một cuộc trò chuyện, và các bot làm việc là thành viên.
// VI: Lời nói lấy từ nhật ký các lần chạy, còn bot đang làm gì lấy từ bước và chat của chính nó. Sơ đồ là cách nhìn thứ hai về cùng một task.
// VI: Câu hỏi của Flowie chỉ được trả lời bằng nút bấm; không tin nhắn nào được tính là lời duyệt.
import { ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronLeft, CircleCheck, CircleSlash, Clock, Crosshair, FileCode2, GitCommitHorizontal, GitPullRequest, History, PanelRight, Plus, RotateCw, Search, Settings, ShieldQuestion, SkipForward, Square, TriangleAlert, Undo2, UserRound, Users, Workflow, X } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { FlowEntry } from '../ai/flow-log';
import { nameOf } from '../ai/flow';
import type { DoneTask } from '../ai/flow-rooms';
import type { RunView } from '../ai/flow-runs';
import { DESK, type PullRequestView, type Tab } from '../ai/types';
import { api } from './api';
import { runningStep } from './chat/activity';
import { doing } from './chat/ChatPane';
import { Markdown } from './chat/Markdown';
import { describeTool } from './chat/tools';
import { deskOf } from './desk-of';
import { Chart, Question } from './FlowChart';
import { act, giveTask, readLog, runsAt, sessionTab, setGuest, shellTab, tabOf, toggleFollow, useFlows, useFollowing, useLogs, useRoom } from './flows';
import { still } from './motion';
import { plain } from './palette-match';
import { PaneSlot } from './Panes';
import { isGit, loadPullRequest, showProblem, useApp, useChats, useSay, worktreeById } from './store';
import { statusColor } from './task-view';
import { Bot, Dots } from './TeamBot';
import { usualPm } from './flow-setup';
import { FirstWords, TeamComposer } from './TeamComposer';
import { Held, QueueList } from './TeamQueue';
import { ASLEEP, busyIn, filesOf, membersIn, namesOf, ledRun, nowOf, pullLink, roundsOf, shortOf, standing, talksOf, teamName, teamOf, type Member, type Now, type Step, type Talk, type Tone, withLead } from './team-room';
import { Views, WorksIn, TileButtons } from './Tile';
import { focusTile, inTiles } from './tile-actions';
import { AgentLogo, Button, cn, Dialog, IconButton, menuKeys, Popover, useTicking } from './ui';

// The room takes the whole tile below this width, and its details open over it. VI: Hẹp hơn mức này thì phòng chiếm cả ô, và phần chi tiết mở thay chỗ nó.
const NARROW = 768;
const SIDE = 304;
// How many earlier tasks are over the one at work, and how many more a press brings. VI: Bao nhiêu task cũ nằm trên task đang làm, và mỗi lần bấm thêm bao nhiêu.
const EARLIER = 3;
const MORE = 10;
// How often an effect that goes on for ever takes a step, and how far along it that step goes: a third of the dots' turn, a quarter of the
// live line's, so it is still seen which way the line runs.
// VI: Bao lâu thì một hiệu ứng lặp mãi đi một nấc, và nấc đó tiến bao xa: một phần ba vòng của ba chấm, một phần tư vòng của dây đang chạy, để
// VI: vẫn thấy dây chạy về phía nào.
const BEAT: Record<'chat' | 'chart', { every: number; by: number }> = { chat: { every: 500, by: 500 }, chart: { every: 400, by: 175 } };
type Say = ReturnType<typeof useSay>;
type Mode = 'chat' | 'chart';
const TONES: Record<Tone, string> = { '': 'text-muted-foreground', run: 'text-agent-working', ask: 'text-agent-question', ok: 'text-agent-done', bad: 'text-destructive' };
const BAR_BUTTON = 'size-9 rounded-[10px]';

// The last message the person has seen of each task, for the line before the new ones. VI: Tin cuối người dùng đã xem của từng task, cho vạch đứng trước các tin mới.
const SEEN = 'flowie.ai.team-seen';
const seen: Record<string, number> = (() => {
   try {
      return JSON.parse(localStorage.getItem(SEEN) ?? '{}');
   } catch {
      return {};
   }
})();
const sawAll = (runId: string, n: number) => {
   if (seen[runId] === n) return;
   delete seen[runId];
   seen[runId] = n;
   // The newest hundred. VI: Một trăm task mới nhất.
   for (const old of Object.keys(seen).slice(0, -100)) delete seen[old];
   try {
      localStorage.setItem(SEEN, JSON.stringify(seen));
   } catch {
      // Storage full or blocked: known for this run of the app. VI: Bộ nhớ đầy hay bị chặn: chỉ nhớ trong lần mở app này.
   }
};

// What a bot at work is doing right now, from its own chat, else from its step. VI: Bot đang làm gì ngay lúc này, theo chat của chính nó, không có thì theo bước.
function useNow(run: RunView | undefined, step: Step | undefined): Now {
   const say = useSay();
   const now = run && step ? nowOf(run, step) : ASLEEP;
   const chatId = run && (step?.kind === 'in' ? run.lead : step?.chatId);
   const busy = !!run && !run.endedAt && (step?.kind === 'in' ? !run.broken && !run.asks.length : now.tone === 'run');
   // Words, not an object: a new one each time would draw for ever. VI: Trả về chữ chứ không phải object: mỗi lần một object mới sẽ vẽ lại mãi.
   const words = useChats((chats) => {
      const chat = busy && chatId ? chats[chatId] : undefined;
      if (chat?.state.status === 'waiting') return `?${say({ vi: 'chờ bạn trả lời', en: 'waits for your answer' })}`;
      if (chat?.state.status !== 'working') return '';
      const tool = runningStep(chat.records);
      const { verb = '', target = '' } = tool ? describeTool(tool.name, tool.input ?? {}) : {};
      const file = ['Read', 'Edited', 'Wrote'].includes(verb) ? target.split(/[\\/]/).pop() : '';
      const does = say(doing(chat.records));
      return `${does.charAt(0).toLowerCase()}${does.slice(1)}${file ? ` ${file}` : ''}`;
   });
   if (!words) return now;
   const ask = words.startsWith('?');
   const text = ask ? words.slice(1) : words;
   return { words: { vi: text, en: text }, tone: ask ? 'ask' : 'run', pose: ask ? 'ask' : 'work' };
}

export function TeamRoom({ tab, visible, onSetup }: { tab: Tab; visible: boolean; onSetup: (what: 'team' | 'flows') => void }) {
   const say = useSay();
   const desk = tab.worktreeId;
   const all = useFlows((state) => state.runs);
   const show = useFlows((state) => state.show);
   const { done } = useRoom(desk);
   // Which desk a run belongs to depends on the desks there are. VI: Một lần chạy thuộc bàn nào còn tuỳ các bàn đang có.
   const listings = useApp((state) => state.listings);
   const runs = useMemo(() => runsAt(all, desk).map(ledRun), [all, desk, listings]);
   const live = runs.filter(({ endedAt }) => !endedAt).toSorted((one, other) => one.startedAt - other.startedAt);
   const [chosen, setChosen] = useState<string>();
   const [mode, setMode] = useState<Mode>('chat');
   // The run in the open tab; with none at work, the last one, whose PM can still be written to. VI: Lần chạy của tab đang mở; khi không có lần nào đang làm thì là lần cuối, vẫn nhắn cho PM của nó được.
   const at = live.find(({ id }) => id === chosen) ?? live[0];
   const run = at ?? runs.toSorted((one, other) => (other.endedAt ?? 0) - (one.endedAt ?? 0))[0];
   useEffect(() => {
      if (!visible || !show || !runs.some(({ id }) => id === show)) return;
      setChosen(show);
      useFlows.setState({ show: undefined });
   });

   // As the flow has it, for the chart. VI: Đúng như quy trình, cho sơ đồ.
   const drawn = all.find(({ id }) => id === run?.id);

   const root = useRef<HTMLDivElement>(null);
   const [width, setWidth] = useState(0);
   useLayoutEffect(() => {
      const observer = new ResizeObserver(() => root.current?.clientWidth && setWidth(root.current.clientWidth));
      observer.observe(root.current!);
      return () => observer.disconnect();
   }, []);
   const one = width < NARROW;
   const [open, setOpen] = useState<boolean>();
   const [bot, setBot] = useState<{ id: string; view: BotView }>();
   const side = !!bot || (one ? open === true : (open ?? true));
   const main = !one || !side;
   const tight = one || width - (side ? SIDE : 0) < 720;
   useEffect(() => setBot(undefined), [run?.id]);
   // Each width has its own usual place for the details. VI: Mỗi bề rộng có chỗ quen thuộc riêng cho phần chi tiết.
   useEffect(() => setOpen(undefined), [one]);

   // The effects that go on for ever (the dots, the live line and the ring of the chart) take one step each beat instead of 60 frames a
   // second, which cost a third of a core; out of sight they take none.
   // VI: Các hiệu ứng lặp mãi (ba chấm, dây đang chạy và vòng xoay của sơ đồ) đi một nấc mỗi nhịp thay vì 60 khung hình một giây, vốn tốn một
   // VI: phần ba nhân CPU; khi không được thấy thì chúng đứng yên.
   const shown = useApp((state) => state.shown !== false);
   useEffect(() => {
      if (!visible || !shown) return;
      const step = () => {
         for (const loop of root.current!.getAnimations({ subtree: true })) {
            if (loop.effect?.getTiming().iterations !== Infinity) continue;
            if (loop.playState !== 'paused') loop.pause();
            loop.currentTime = Number(loop.currentTime ?? 0) + BEAT[mode].by;
         }
      };
      const timer = setInterval(step, BEAT[mode].every);
      return () => clearInterval(timer);
   }, [visible, shown, mode]);

   const [stopping, setStopping] = useState<RunView>();
   const [find, setFind] = useState<string>();
   const [goTo, setGoTo] = useState<{ id: string }>();
   const steps = useTeam(desk, run, visible);
   const give = () => giveTask({ place: desk });
   const pressBot = (id: string, view: BotView = 'chat') => {
      const step = run?.steps.find((one) => one.id === id);
      const known = view === 'chat' && step ? tabOf(step.kind === 'in' ? run!.lead : step.chatId) : undefined;
      // Shown in a tile of this desk already: that one comes to the front. VI: Đã có trong một ô của bàn này: ô đó lên phía trước.
      if (known && inTiles(deskOf(useApp.getState(), tab), known.id)) return focusTile(deskOf(useApp.getState(), tab), known.id);
      setBot({ id, view });
   };
   const views = <Views value={mode} onChange={setMode} options={[['chat', 'Chat'], ['chart', say({ vi: 'Sơ đồ', en: 'Chart' })]]} />;
   const stop = at && <Button className="h-[30px] shrink-0" onClick={() => setStopping(at)}><Square className="size-3.5" /><span aria-hidden>{say({ vi: 'Dừng', en: 'Stop' })}</span><span className="sr-only">{say({ vi: `Dừng ${at.task.identifier ?? at.task.title}`, en: `Stop ${at.task.identifier ?? at.task.title}` })}</span></Button>;
   const seek = mode === 'chat'
      ? <IconButton label={say({ vi: 'Tìm trong phòng', en: 'Search this room' })} active={find !== undefined} className={BAR_BUTTON} onClick={() => setFind(find === undefined ? '' : undefined)}><Search /></IconButton>
      : at && <FollowButton tab={tab} />;
   return (
      <div ref={root} data-room={desk} data-run={run?.id} data-state={run?.state} className="flex min-h-0 flex-1 flex-col leading-normal">
         {live.length > 1 && !(one && side) && <Tabs live={live} at={at!} onChoose={setChosen} />}
         <div className="flex min-h-0 flex-1">
            {main && (
               <section aria-label={at?.task.title ?? say({ vi: 'Phòng của đội', en: 'The team’s room' })} className="flex min-w-0 flex-1 flex-col">
                  <header data-tile-bar className={cn('team-head relative flex shrink-0 items-center gap-1 border-b border-border pr-3', one ? 'pl-2' : 'pl-4')}>
                     <Duo steps={steps} run={at} />
                     <div className="min-w-0 flex-1">
                        <TaskMenu desk={desk} live={live} at={at} done={done} onChoose={setChosen} onQueue={() => setOpen(true)} onDone={(id) => (setMode('chat'), setFind(undefined), setGoTo({ id }))} />
                        <Gist run={at} steps={steps} />
                     </div>
                     {!one && seek}
                     {!tight && <span className="mx-1 flex">{views}</span>}
                     {tight ? <IconButton label={say({ vi: 'Giao task', en: 'Give a task' })} className={BAR_BUTTON} onClick={give}><Plus /></IconButton> : <Button className="mx-1 h-[30px] shrink-0" onClick={give}><Plus className="size-4" />{say({ vi: 'Giao task', en: 'Give a task' })}</Button>}
                     {!tight && stop && <span className="mx-1 flex">{stop}</span>}
                     <IconButton label={say({ vi: 'Thành viên và chi tiết', en: 'Members and details' })} active={side} className={BAR_BUTTON} onClick={() => (setBot(undefined), setOpen(!side))}>{one ? <Users /> : <PanelRight />}</IconButton>
                     <WorksHere tab={tab} />
                     <TileButtons worktreeId={deskOf(useApp.getState(), tab)} id={tab.id} />
                  </header>
                  {tight && <div className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-2">{views}<span className="flex-1" />{one && seek}{stop}</div>}
                  {find !== undefined && mode === 'chat' && (
                     <div className="flex shrink-0 items-center gap-1 border-b border-border px-4 py-2">
                        <input autoFocus value={find} onChange={(event) => setFind(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && (event.preventDefault(), setFind(undefined))} placeholder={say({ vi: 'Tìm trong phòng, kể cả task cũ', en: 'Search this room, earlier tasks too' })} aria-label={say({ vi: 'Tìm trong phòng, kể cả task cũ', en: 'Search this room, earlier tasks too' })} className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 outline-none focus-visible:border-ring" />
                        <IconButton label={say({ vi: 'Đóng tìm kiếm', en: 'Close the search' })} className={BAR_BUTTON} onClick={() => setFind(undefined)}><X /></IconButton>
                     </div>
                  )}
                  {mode === 'chat' ? (
                     <Feed key={desk} desk={desk} at={at} run={run} done={done} visible={visible && shown} find={find} goTo={goTo} onBot={pressBot} onGive={give} />
                  ) : run ? (
                     <>
                        <Chart key={run.id} tab={tab} run={drawn!} visible={visible} />
                        {run.asks[0] && <Question key={run.asks[0].id} run={run} ask={run.asks[0]} />}
                     </>
                  ) : (
                     <div className="flex flex-col items-start gap-3 px-4 pt-4 text-muted-foreground">
                        <p className="m-0 max-w-[62ch]">{say({ vi: 'Chưa có task nào chạy theo quy trình ở bàn này.', en: 'No task has run through a flow at this desk yet.' })}</p>
                        <div className="flex flex-wrap gap-2">
                           <Button onClick={give}><Plus className="size-4" />{say({ vi: 'Giao task', en: 'Give a task' })}</Button>
                           <Button onClick={() => onSetup('flows')}><Workflow className="size-4" />{say({ vi: 'Xem và sửa quy trình', en: 'See and change the flows' })}</Button>
                        </div>
                     </div>
                  )}
                  {/* One for each task at work, all kept, so words half typed stay with their task. VI: Mỗi task đang làm một ô nhập, giữ cả lại, để chữ gõ dở ở nguyên với task của nó. */}
                  {(live.length ? live : run ? [run] : []).map((one) => <TeamComposer key={one.id} run={one} hidden={one !== run || mode !== 'chat'} narrow={width < NARROW} />)}
                  {!run && mode === 'chat' && <FirstWords key={`first ${desk}`} desk={desk} narrow={width < NARROW} />}
               </section>
            )}
            {side && (bot
               ? <BotSide key={bot.id} tab={tab} run={run} steps={steps} done={done} at={bot} visible={visible} wide={one} onView={(view) => setBot({ ...bot, view })} onBack={() => setBot(undefined)} />
               : <Details desk={desk} run={run} at={at} several={live.length > 1} steps={steps} visible={visible} wide={one} onBack={() => setOpen(false)} onBot={pressBot} onSetup={() => onSetup('team')} />)}
         </div>
         <Following tab={tab} run={at && drawn} visible={visible} />
         <Dialog open={!!stopping} onClose={() => setStopping(undefined)} role="alertdialog" width="w-[440px]">
            <h2 className="m-0 text-lg font-semibold">{say({ vi: `Dừng ${stopping?.task.identifier ?? 'task này'}?`, en: `Stop ${stopping?.task.identifier ?? 'this task'}?` })}</h2>
            <p className="mt-1 mb-4 text-muted-foreground">{say({ vi: 'Các bot đang làm sẽ dừng. Phần đã làm vẫn còn trong worktree. Task không tiếp tục lại được, và hàng chờ đợi bạn cho đi tiếp.', en: 'The bots at work stop. What they did stays in the worktree. The task cannot go on again, and the queue waits until you let it go on.' })}</p>
            <div className="flex justify-end gap-2">
               <Button autoFocus onClick={() => setStopping(undefined)}>{say({ vi: 'Không dừng', en: 'Keep running' })}</Button>
               <Button primary onClick={() => (void act(api.flows.stop(stopping!.id)), setStopping(undefined))}>{say({ vi: 'Dừng task', en: 'Stop the task' })}</Button>
            </div>
         </Dialog>
      </div>
   );
}

// The team: the steps of the run in sight, else those of the flow the project uses unless another is chosen, all asleep.
// VI: Đội: các bước của lần chạy đang xem, không có thì của quy trình mặc định của dự án, tất cả đang ngủ.
function useTeam(desk: string, run: RunView | undefined, visible: boolean): Member[] {
   const lang = useApp((state) => state.lang);
   const saved = useFlows((state) => state.saved);
   const [usual, setUsual] = useState<Member[]>([]);
   const wanted = !run && visible;
   useEffect(() => {
      if (!wanted) return;
      let over = false;
      void (desk === DESK ? api.flows.list(lang).then((flows) => ({ flows, pm: undefined })) : api.flows.saved(desk, lang)).then(({ flows, pm }) => over || setUsual(withLead((flows.find(({ main }) => main) ?? flows[0])?.steps.map((step) => ({ id: step.id, kind: step.kind, name: nameOf(step), agent: step.agent })) ?? [], (pm ?? usualPm()).agent)), () => {});
      return () => void (over = true);
   }, [wanted, desk, lang, saved]);
   return run?.steps ?? usual;
}

function WorksHere({ tab }: { tab: Tab }) {
   const away = useApp((state) => deskOf(state, tab) !== tab.worktreeId);
   return away ? <WorksIn tab={tab} /> : null;
}

function FollowButton({ tab }: { tab: Tab }) {
   const say = useSay();
   const on = useFlows((state) => !!state.follow[tab.id]?.on);
   return (
      <button type="button" data-follow aria-pressed={on} aria-label={say({ vi: 'Theo bước đang chạy', en: 'Follow the step at work' })} onClick={() => toggleFollow(tab)}
         title={on ? say({ vi: 'Phiên bên cạnh đang đổi theo bước đang chạy. Bấm để dừng', en: 'The session beside changes with the step at work. Press to stop' }) : say({ vi: 'Theo bước đang chạy: phiên bên cạnh đổi theo bước đó', en: 'Follow the step at work: the session beside changes with it' })}
         className={cn('grid shrink-0 place-items-center [&_svg]:size-4', BAR_BUTTON, on ? 'bg-hot/11 text-hot' : 'text-muted-foreground hover:bg-foreground/7 hover:text-foreground')}
      ><Crosshair /></button>
   );
}
// Looks once a second, and only while it was asked to follow. VI: Mỗi giây xem một lần, và chỉ khi được yêu cầu đi theo.
function Following({ tab, run, visible }: { tab: Tab; run?: RunView; visible: boolean }) {
   const say = useSay();
   const on = useFollowing(tab, run, visible, (step) => say(step.name));
   useTicking(on && visible && !!run);
   return null;
}

function Tabs({ live, at, onChoose }: { live: RunView[]; at: RunView; onChoose: (id: string) => void }) {
   const say = useSay();
   const keys = (event: KeyboardEvent<HTMLDivElement>) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!by) return;
      event.preventDefault();
      const next = (live.indexOf(at) + by + live.length) % live.length;
      onChoose(live[next]!.id);
      event.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
   };
   return (
      <div role="tablist" data-tile-bar aria-label={say({ vi: 'Task đang chạy', en: 'Tasks at work' })} onKeyDown={keys} className="team-tabs flex shrink-0 gap-1 overflow-x-auto border-b border-border px-2 py-1.5 [scrollbar-width:none]">
         {live.map((run) => {
            const { words, tone } = standing(run);
            const busy = busyIn(run);
            const line = tone === 'run' ? say(namesOf(busy.length ? busy : run.steps.filter(({ kind }) => kind === 'in'))) : '';
            return (
               <button key={run.id} type="button" role="tab" data-run-tab={run.id} aria-selected={run === at} tabIndex={run === at ? 0 : -1} onClick={() => onChoose(run.id)} className={cn('flex min-w-32 flex-[0_1_300px] items-center gap-2 rounded-[10px] px-3 py-[5px] text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', run === at ? 'bg-foreground/10' : 'text-muted-foreground hover:bg-foreground/5')}>
                  {(tone === 'ask' || tone === 'bad') && <i aria-hidden className={cn('size-2 shrink-0 rounded-full', tone === 'ask' ? 'bg-agent-question' : 'bg-destructive')} />}
                  <span className="min-w-0 flex-1 leading-[1.35]">
                     <b className="block truncate font-medium"><Code>{run.task.identifier}</Code>{run.task.title}</b>
                     <small className={cn('block truncate text-[11.5px]', (tone === 'ask' || tone === 'bad') && `${TONES[tone]} font-medium`)}>{line ? say({ vi: `${line} đang làm`, en: `${line} at work` }) : say(words)}</small>
                  </span>
               </button>
            );
         })}
      </div>
   );
}
const Code = ({ children }: { children?: string }) => (children ? <code className="mr-1.5 font-mono text-xs font-normal text-muted-foreground">{children}</code> : null);

// Who spoke last, and the PM beside them. VI: Bot vừa nói gần nhất, và PM đứng cạnh.
function Duo({ steps, run }: { steps: Member[]; run?: RunView }) {
   const log = useLogs((logs) => (run ? logs[run.id] : undefined));
   const team = teamOf(steps);
   const lead = team.find(({ kind }) => kind === 'in')?.id ?? '';
   const last = useMemo(() => (log ? talksOf(log).findLast((one) => one.kind === 'bot' && one.from !== lead) : undefined), [log, lead]);
   const other = (last?.kind === 'bot' && last.from) || (run && busyIn(run)[0]?.id) || team.find(({ kind }) => kind === 'code')?.id;
   if (!team.length) return null;
   const pose = run ? 'wait' : 'sleep';
   return (
      <span aria-hidden className="relative mr-2 size-9 shrink-0">
         <Bot steps={steps} id={lead} pose={pose} whole className="absolute -top-1 left-0 size-6" />
         {other && <Bot steps={steps} id={other} pose={pose} whole className="absolute top-[13px] right-0 size-6" />}
      </span>
   );
}

// The line under the task's name: who has it now, and the round. VI: Dòng dưới tên task: ai đang giữ việc, và vòng mấy.
function Gist({ run, steps }: { run?: RunView; steps: Member[] }) {
   const say = useSay();
   const many = teamOf(steps).length;
   const bots = say({ vi: `${many} bot`, en: `${many} ${many === 1 ? 'bot' : 'bots'}` });
   const busy = run ? busyIn(run) : [];
   const asked = run?.asks[0];
   const holds = run && (run.broken ? run.steps.find(({ state }) => state === 'fail') : asked?.deploy ? run.steps.find(({ kind }) => kind === 'dep') : asked ? undefined : busy[0]) || run?.steps.find(({ kind }) => kind === 'in');
   const now = useNow(run, holds);
   const words = !run ? say({ vi: 'cả đội đang nghỉ', en: 'all resting' })
      : busy.length > 1 && !asked && !run.broken ? say({ vi: `${namesOf(busy).vi} đang làm`, en: `${namesOf(busy).en} at work` })
      : `${say(teamName(holds!))} ${say({ vi: now.words.vi.replace(/^chờ/, 'đang chờ'), en: /ing\b/.test(now.words.en.split(' ')[0]!) ? `is ${now.words.en}` : now.words.en })}`;
   const most = run ? roundsOf(run) : 0;
   // A team always has its PM, so none means that the flows are still being read: then there is no number to give. VI: Đội luôn có PM, nên không có ai nghĩa là quy trình còn đang đọc: lúc đó chưa có con số để nói.
   const line = `${many ? `${bots} · ` : ''}${words}${most ? say({ vi: `, vòng ${run!.round}/${most}`, en: `, round ${run!.round}/${most}` }) : ''}`;
   const hot = !!run && (!!asked || run.broken);
   return <p role="status" title={line} className={cn('m-0 truncate text-xs leading-[1.35]', hot ? 'font-medium text-agent-question' : 'text-muted-foreground')}>{line}</p>;
}

const dayOf = (at: number) => new Date(at).setHours(0, 0, 0, 0);
function dayWords(at: number, lang: 'vi' | 'en') {
   const ago = Math.round((dayOf(Date.now()) - dayOf(at)) / 86_400_000);
   if (ago === 0) return { vi: 'Hôm nay', en: 'Today' }[lang];
   if (ago === 1) return { vi: 'Hôm qua', en: 'Yesterday' }[lang];
   const words = new Date(at).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB', ago < 7 ? { weekday: 'long' } : { day: '2-digit', month: '2-digit', year: 'numeric' });
   return words.charAt(0).toUpperCase() + words.slice(1);
}
const timeOf = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const lower = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

// The task at the head of the room, and the list of the desk's tasks behind it. VI: Task ở đầu phòng, và danh sách các task của bàn nằm sau nó.
function TaskMenu({ desk, live, at, done, onChoose, onQueue, onDone }: { desk: string; live: RunView[]; at?: RunView; done: DoneTask[]; onChoose: (id: string) => void; onQueue: () => void; onDone: (id: string) => void }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const name = useApp(() => (desk === DESK ? say({ vi: 'Bàn chung', en: 'Shared desk' }) : (worktreeById(desk)?.displayName || worktreeById(desk)?.name) ?? ''));
   const { queue } = useRoom(desk);
   const logs = useLogs();
   const [open, setOpen] = useState(false);
   const list = useRef<HTMLDivElement>(null);
   const box = useRef<HTMLHeadingElement>(null);
   useEffect(() => void (open && list.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true })), [open]);
   const go = (what: () => void) => () => (setOpen(false), what());
   const row = 'flex min-h-9 min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 text-left text-[13px] hover:bg-foreground/7 focus-visible:bg-foreground/7 focus-visible:outline-none';
   const title = (vi: string, en: string) => <p className="mx-2.5 mt-2 mb-1 text-xs font-semibold text-muted-foreground">{say({ vi, en })}</p>;
   return (
      <h2 ref={box} className="relative m-0 text-sm leading-[1.3] font-semibold" onKeyDown={open ? menuKeys(list) : undefined}>
         <button type="button" data-team-tasks aria-haspopup="menu" aria-expanded={open} title={say({ vi: 'Các task của bàn', en: 'Tasks of this desk' })} onClick={() => setOpen(!open)} className="-mx-1.5 -my-px flex max-w-full items-center rounded-[7px] px-1.5 py-px hover:bg-foreground/7 aria-expanded:bg-foreground/7">
            <Code>{at?.task.identifier}</Code>
            <span className="truncate">{at?.task.title ?? say({ vi: `Đội của ${name}`, en: `The team of ${name}` })}</span>
            <ChevronDown aria-hidden className="ml-1.5 size-3.5 shrink-0 text-muted-foreground" />
         </button>
         <Popover open={open} onClose={() => setOpen(false)} anchor={box} className="top-7 left-0 max-h-[380px] w-[420px] max-w-[calc(100vw-24px)] overflow-y-auto font-normal [scrollbar-width:thin]">
            <div ref={list} role="menu" aria-label={say({ vi: 'Task của bàn', en: 'Tasks of this desk' })}>
               {!!live.length && title('Đang chạy', 'Running')}
               {live.map((run) => {
                  const { words, tone } = standing(run);
                  return <button key={run.id} type="button" role="menuitem" aria-current={run === at || undefined} onClick={go(() => onChoose(run.id))} className={cn(row, 'w-full aria-[current]:bg-foreground/7')}><span className="min-w-0 flex-1 truncate"><Code>{run.task.identifier}</Code>{run.task.title}</span><small className={cn('shrink-0', TONES[tone])}>{say(words)}</small></button>;
               })}
               {!!queue.length && title('Hàng chờ', 'Queue')}
               {queue.map(({ id, task }, index) => <button key={id} type="button" role="menuitem" onClick={go(onQueue)} className={cn(row, 'w-full')}><span className="min-w-0 flex-1 truncate"><Code>{task.identifier}</Code>{task.title}</span><small className="shrink-0 text-muted-foreground">{say({ vi: `thứ ${index + 1}`, en: `number ${index + 1}` })}</small></button>)}
               {!!done.length && title('Đã xong', 'Done')}
               {done.map((one) => {
                  const { words, tone } = standing(one, logs[one.id]);
                  return (
                     <div key={one.id} data-done={one.id} className="group/done flex items-center">
                        <button type="button" role="menuitem" onClick={go(() => onDone(one.id))} className={row}><span className="min-w-0 flex-1 truncate"><Code>{one.task.identifier}</Code>{one.task.title}</span><small className={cn('shrink-0', TONES[tone])}>{say(words)}, {lower(dayWords(one.endedAt, lang))}</small></button>
                        <span className="opacity-0 group-hover/done:opacity-100 focus-within:opacity-100"><IconButton label={say({ vi: `Bỏ ${one.task.identifier ?? one.task.title} khỏi danh sách, cùng cuộc trò chuyện của nó`, en: `Take ${one.task.identifier ?? one.task.title} off the list, with what was said in it` })} className="size-6" onClick={() => void act(api.flows.forget(one.id))}><X /></IconButton></span>
                     </div>
                  );
               })}
               {!live.length && !queue.length && !done.length && <p className="m-0 px-2.5 py-2 text-[13px] text-muted-foreground">{say({ vi: 'Bàn này chưa có task nào.', en: 'This desk has had no task yet.' })}</p>}
            </div>
         </Popover>
      </h2>
   );
}

type Part = { id: string; task: RunView['task']; run?: RunView; state: RunView['state']; worktreeId: string; startedAt: number };
const NO_LOG: FlowEntry[] = [];

// The conversation: every task of the desk in the order they ended, each under a line with its name and how it ended, then the one at
// work. VI: Cuộc trò chuyện: mọi task của bàn theo thứ tự kết thúc, mỗi task dưới một vạch có tên và kết quả, rồi tới task đang làm.
function Feed({ desk, at, run, done, visible, find, goTo, onBot, onGive }: { desk: string; at?: RunView; run?: RunView; done: DoneTask[]; visible: boolean; find?: string; goTo?: { id: string }; onBot: (id: string) => void; onGive: () => void }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const logs = useLogs();
   const news = useFlows((state) => state.news);
   const { queue } = useRoom(desk);
   const [more, setMore] = useState(0);
   const query = plain(find?.trim() ?? '');
   const past = done.filter(({ id }) => id !== at?.id).toSorted((one, other) => one.endedAt - other.endedAt);
   const from = query ? 0 : Math.max(0, past.length - EARLIER - more);
   const parts: Part[] = [...past.slice(from), ...(at ? [{ ...at, run: at }] : [])];
   const ids = parts.map(({ id }) => id).join('\n');
   const wanted = visible && find !== undefined ? done.map(({ id }) => id).join('\n') : '';
   // What the open task had when the room was opened: what comes after it is new. VI: Task đang mở đã có gì lúc phòng được mở: thứ tới sau đó là tin mới.
   const [mark, setMark] = useState<{ id: string; n: number }>();
   const lastN = (run && logs[run.id]?.at(-1)?.n) || 0;
   useEffect(() => {
      if (visible) for (const id of ids.split('\n').filter(Boolean)) void readLog(id);
   }, [visible, news, ids]);
   useEffect(() => {
      for (const id of wanted.split('\n').filter(Boolean)) if (!useLogs.getState()[id]) void readLog(id);
   }, [wanted]);
   const id = run?.id;
   useEffect(() => {
      if (!visible || !id) return;
      void readLog(id).then(() => {
         const [had, last] = [seen[id], useLogs.getState()[id]?.at(-1)?.n ?? 0];
         setMark(had && had < last ? { id, n: had } : undefined);
      });
   }, [visible, id]);
   useEffect(() => {
      if (!visible || !id || !lastN) return;
      // After the line above was placed. VI: Sau khi vạch ở trên đã được đặt.
      const timer = setTimeout(() => sawAll(id, lastN), 600);
      return () => clearTimeout(timer);
   }, [visible, id, lastN]);

   const scroller = useRef<HTMLDivElement>(null);
   const inner = useRef<HTMLDivElement>(null);
   const stuck = useRef(true);
   const last = useRef({ top: 0, height: 0 });
   useEffect(() => {
      stuck.current = !query;
   }, [at?.id, query]);
   useLayoutEffect(() => {
      const box = scroller.current!;
      const end = () => {
         if (stuck.current) box.scrollTop = box.scrollHeight;
         last.current = { top: box.scrollTop, height: box.scrollHeight };
      };
      end();
      const observer = new ResizeObserver(end);
      observer.observe(inner.current!);
      observer.observe(box);
      return () => observer.disconnect();
   }, []);
   const [target, setTarget] = useState<string>();
   useEffect(() => {
      if (!goTo) return;
      stuck.current = false;
      setMore((had) => Math.max(had, past.length - EARLIER - past.findIndex((one) => one.id === goTo.id)));
      setTarget(goTo.id);
   }, [goTo]);
   useEffect(() => {
      const line = target && scroller.current!.querySelector(`[data-task="${CSS.escape(target)}"]`);
      if (!line || !logs[target]) return;
      line.scrollIntoView({ block: 'start', behavior: still() ? 'instant' : 'smooth' });
      setTarget(undefined);
   });
   // Only what comes while the room is open moves in. VI: Chỉ thứ tới trong lúc phòng đang mở mới trượt vào.
   const born = useRef(Date.now());

   let day = 0;
   const hits = (one: Talk, steps: Member[]) => {
      if (!query) return true;
      const words = one.kind === 'line' ? say(one.words) : [typeof one.text === 'string' ? one.text : say(one.text), one.kind === 'bot' ? say(namesOf(steps.filter(({ id }) => id === one.from))) : one.quote ? say(one.quote.words) : ''].join(' ');
      return plain(words).includes(query);
   };
   const drawn = parts.flatMap((part) => {
      const log = logs[part.id] ?? NO_LOG;
      const steps = part.run?.steps ?? membersIn(log);
      const talks = talksOf(log).filter((one) => hits(one, steps));
      const named = query && plain(`${part.task.identifier ?? ''} ${part.task.title}`).includes(query);
      if (query && !talks.length && !named) return [];
      const { words, tone } = standing(part.run ?? part, log);
      const nodes: ReactNode[] = [];
      const pill = (when: number, key: string) => {
         if (dayOf(when) === day) return;
         day = dayOf(when);
         nodes.push(<div key={key} className="mt-4 -mb-1 flex justify-center"><span className="rounded-xl bg-foreground/6 px-3 py-[3px] text-[11.5px] font-medium text-muted-foreground">{dayWords(when, lang)}</span></div>);
      };
      pill(talks[0]?.at ?? part.startedAt, `${part.id}:day`);
      nodes.push(
         <div key={part.id} data-task={part.id} role="heading" aria-level={3} className="mt-3 flex items-center gap-3 text-muted-foreground before:h-px before:min-w-3 before:flex-1 before:bg-border after:h-px after:min-w-3 after:flex-1 after:bg-border">
            <span className="flex max-w-[86%] flex-wrap items-baseline justify-center gap-x-2 text-center">
               {part.task.identifier && <code className="font-mono text-xs">{part.task.identifier}</code>}
               <b className="font-semibold text-foreground">{part.task.title}</b>
               <small data-standing={part.state} className={cn('text-xs', TONES[tone])}>{say(words)}</small>
            </span>
         </div>
      );
      let told = false;
      for (const one of talks) {
         pill(one.at, `${part.id}:${one.key}:day`);
         if (!query && !told && mark?.id === part.id && one.n > mark.n) {
            told = true;
            nodes.push(<div key={`${part.id}:new`} data-new role="separator" className="flex items-center gap-3 text-[11.5px] font-semibold text-destructive before:h-px before:flex-1 before:bg-destructive/35 after:h-px after:flex-1 after:bg-destructive/35"><span>{say({ vi: 'Tin mới', en: 'New messages' })}</span></div>);
         }
         nodes.push(<Message key={`${part.id}:${one.key}`} talk={one} steps={steps} live={part.run === at && !!at} fresh={one.at > born.current} worktreeId={part.worktreeId} onBot={part.id === run?.id ? onBot : undefined} />);
      }
      return nodes;
   });
   const resting = !at && !queue.length;
   return (
      <div
         ref={scroller}
         data-room-feed
         data-find
         tabIndex={0}
         role="log"
         aria-label={say({ vi: 'Phòng chat của đội', en: 'The team’s room' })}
         onScroll={({ currentTarget: box }) => {
            // Only the person going up lets go of the end. A question that goes as more is said also moves the talk up, but changes its height.
            // VI: Chỉ khi người dùng cuộn lên mới rời khỏi cuối. Câu hỏi biến mất đúng lúc có tin mới cũng đẩy dòng chat lên, nhưng khi đó chiều cao đổi.
            if (box.scrollHeight - box.scrollTop - box.clientHeight < 60) stuck.current = true;
            else if (box.scrollTop < last.current.top && box.scrollHeight === last.current.height) stuck.current = false;
            last.current = { top: box.scrollTop, height: box.scrollHeight };
         }}
         className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-6 pb-3 [overflow-anchor:none] outline-none [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @max-[767px]/tile:px-3"
      >
         <div ref={inner} className="mx-auto mt-auto flex w-full max-w-[848px] flex-col gap-3.5">
            {!query && from > 0 && <button type="button" data-older onClick={() => (stuck.current = false, setMore(more + MORE))} className="mt-3 self-center rounded-lg px-3 py-1 text-xs font-medium text-hot hover:underline"><History aria-hidden className="mr-1.5 inline size-3.5" />{say({ vi: 'Xem task cũ hơn', en: 'See earlier tasks' })}</button>}
            {drawn}
            {query ? !drawn.length && <p className="m-0 py-8 text-center text-muted-foreground">{say({ vi: 'Không có tin nào khớp.', en: 'No message matches.' })}</p> : (
               <>
                  {at && <Coming run={at} />}
                  {at && !at.broken && !at.asks.length && <Working run={at} />}
                  <Held desk={desk} className="rounded-2xl bg-agent-question/8 px-3.5 py-2.5" />
                  {at?.asks[0] ? <Pinned key={at.asks[0].id} run={at} /> : at?.broken ? <Broken key={at.id} run={at} /> : null}
                  {resting && (
                     <div data-resting className="grid justify-items-center gap-1.5 pt-[26px] pb-[18px] text-center">
                        <span aria-hidden className="flex gap-3.5">{(['ba', 'in', 'c1'] as const).map((id) => <Bot key={id} steps={NAPPERS} id={id} pose="sleep" whole className="size-[72px]" />)}</span>
                        <b className="text-[15px] font-semibold">{say({ vi: 'Cả đội đang nghỉ', en: 'The whole team is resting' })}</b>
                        <p className="m-0 mb-2 text-muted-foreground">{say({ vi: 'Giao một task thì đội bắt đầu ngay trong phòng này.', en: 'Give a task and the team starts right in this room.' })}</p>
                        <Button primary onClick={onGive}><Plus className="size-4" />{say({ vi: 'Giao task', en: 'Give a task' })}</Button>
                     </div>
                  )}
               </>
            )}
         </div>
      </div>
   );
}
const NONE = { vi: '', en: '' };
const NAPPERS: Member[] = [{ id: 'in', kind: 'in', name: NONE }, { id: 'ba', kind: 'ba', name: NONE }, { id: 'c1', kind: 'code', name: NONE }];

const LINES = { give: Workflow, skip: SkipForward, again: RotateCw, back: Undo2, gone: CircleSlash, done: CircleCheck, stopped: Square };
const Card = ({ icon, ok, title, note, more }: { icon: ReactNode; ok?: boolean; title: ReactNode; note: ReactNode; more?: ReactNode }) => (
   <>
      <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-[10px] [&_svg]:size-4', ok ? 'bg-agent-done/12 text-agent-done' : 'bg-foreground/6 text-muted-foreground')}>{icon}</span>
      <span className="min-w-0 flex-1"><b className="block truncate font-semibold">{title}</b><small className="block truncate text-[11.5px] text-muted-foreground tabular-nums">{note}</small></span>
      {more}
   </>
);
const CARD = 'flex max-w-full items-center gap-3 rounded-[14px] border border-border bg-card px-3 py-[9px] text-left';
const PULL: Record<NonNullable<PullRequestView['pr']>['state'], { vi: string; en: string }> = { open: { vi: 'đang mở', en: 'open' }, draft: { vi: 'bản nháp', en: 'draft' }, merged: { vi: 'đã ghép', en: 'merged' }, closed: { vi: 'đã đóng', en: 'closed' } };
// One the app read from the host of the code has its name and state; one an agent only wrote is a link and nothing more.
// VI: Pull request mà app tự đọc từ nơi chứa code thì có tên và trạng thái; cái chỉ do agent viết ra thì là một link, không hơn.
function PullCard({ link, worktreeId, className }: { link?: string; worktreeId: string; className?: string }) {
   const say = useSay();
   const read = useApp((state) => state.pullRequests[worktreeId]?.pr);
   const same = !link || (!!read && read.url.replace(/\/$/, '').toLowerCase() === link.replace(/\/$/, '').toLowerCase());
   if (!link && !read) return null;
   const known = same ? read : undefined;
   const url = known?.url ?? link!;
   return (
      <button type="button" data-pull={known ? known.state : 'link'} title={url} onClick={() => api.app.openLink(url)} className={cn(CARD, 'w-[300px] hover:bg-foreground/4', className)}>
         <Card icon={<GitPullRequest />} ok={known?.state === 'open' || known?.state === 'merged'} title={known ? `#${known.number} ${known.title}` : say({ vi: 'Mở link pull request', en: 'Open the pull request link' })} note={known ? `Pull request · ${say(PULL[known.state])}` : `${say({ vi: 'link trong báo cáo', en: 'a link in the report' })} · ${new URL(url).host}`} more={<ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />} />
      </button>
   );
}

const BUBBLE = 'max-w-full px-3.5 py-2 [overflow-wrap:anywhere] whitespace-pre-line select-text';
const MINE = 'rounded-[16px_4px_16px_16px] bg-primary text-primary-foreground';
const You = () => <span aria-hidden className="grid size-9 shrink-0 place-items-center bg-foreground/8 text-muted-foreground"><UserRound className="size-4" /></span>;

const Message = memo(function Message({ talk, steps, live, fresh, worktreeId, onBot }: { talk: Talk; steps: Member[]; live: boolean; fresh: boolean; worktreeId: string; onBot?: (id: string) => void }) {
   const say = useSay();
   const [whole, setWhole] = useState(false);
   const nameOf = (id: string) => say(namesOf(steps.filter((one) => one.id === id)));
   const moves = fresh && 'team-new';
   if (talk.kind === 'line') {
      const Icon = LINES[talk.icon];
      return <div data-talk="line" className={cn('flex items-center justify-center gap-[7px] text-center text-xs', talk.tone === 'ok' ? 'text-agent-done' : 'text-muted-foreground', moves)}><Icon aria-hidden className="size-[13px] shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{say(talk.words)}</span></div>;
   }
   const time = <time dateTime={new Date(talk.at).toISOString()} className="shrink-0 tabular-nums">{timeOf(talk.at)}</time>;
   const text = typeof talk.text === 'string' ? talk.text : say(talk.text);
   if (talk.kind === 'me') {
      return (
         <article data-talk="me" className={cn('flex flex-row-reverse items-start gap-3', moves)}>
            <You />
            <div className="flex min-w-0 flex-1 flex-col items-end gap-1">
               <div className="flex max-w-full items-baseline gap-1.5 text-xs leading-[18px] whitespace-nowrap text-muted-foreground">
                  {!talk.quote && talk.to && <span className="truncate"><ArrowRight aria-hidden className="mr-1 inline size-3 align-[-2px]" />{nameOf(talk.to)}</span>}
                  {talk.phone && <span className="truncate">{say({ vi: `từ điện thoại ${talk.phone}`, en: `from the phone ${talk.phone}` })}</span>}
                  {time}
               </div>
               <div className={cn(BUBBLE, MINE, talk.unsent && 'opacity-70')}>
                  {talk.quote && <span className="mb-1.5 block border-l-[3px] border-primary-foreground/45 px-2 py-px text-xs opacity-85"><b className="block font-semibold">{nameOf(talk.quote.from)}</b>{say(talk.quote.words)}</span>}
                  {text}
               </div>
               {talk.unsent && <p data-unsent className="m-0 text-right text-xs text-agent-question">{say({ vi: `Tin này chưa tới ${nameOf(talk.to!)}: task kết thúc trước khi bot bắt đầu.`, en: `${nameOf(talk.to!)} never got this: the task ended before the bot began.` })}</p>}
            </div>
         </article>
      );
   }
   const agent = steps.find(({ id }) => id === talk.from)?.agent;
   const short = shortOf(text);
   const bad = !!talk.tag;
   const files = talk.changed?.files ?? [];
   const count = files.length + (talk.changed?.more ?? 0);
   const sum = (side: 'plus' | 'minus') => files.reduce((all, one) => all + one[side], 0);
   const got = live && talk.took ? talk.to : [];
   const picture = <Bot steps={steps} id={talk.from} />;
   return (
      <article data-talk="bot" data-from={talk.from} className={cn('flex items-start gap-3', moves)}>
         {onBot ? <button type="button" tabIndex={-1} aria-hidden onClick={() => onBot(talk.from)} className="shrink-0">{picture}</button> : picture}
         <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
            <div className="flex max-w-full items-baseline gap-1.5 text-xs leading-[18px] whitespace-nowrap text-muted-foreground">
               <b className="font-semibold text-foreground">{nameOf(talk.from)}</b>
               {agent && <AgentLogo agent={agent} className="size-3! self-center" />}
               <span className="truncate"><ArrowRight aria-hidden className="mr-1 inline size-3 align-[-2px]" />{talk.to.length ? say(namesOf(steps.filter(({ id }) => talk.to.includes(id)))) : say({ vi: 'bạn', en: 'you' })}</span>
               {time}
            </div>
            <div className={cn(BUBBLE, 'rounded-[4px_16px_16px]', bad ? 'bg-destructive/7' : 'bg-foreground/6', whole && 'whitespace-normal')}>
               {talk.tag && <span className="mr-[7px] inline-block rounded-md bg-destructive/10 px-1.5 text-xs leading-5 font-medium whitespace-nowrap text-destructive">{say(talk.tag)}</span>}
               {whole ? <Markdown text={text} /> : (short ?? text)}
            </div>
            {(!!files.length || talk.link) && (
               <div className="mt-0.5 flex max-w-full flex-wrap gap-1.5">
                  {!!files.length && <div data-commit={talk.commit} className={cn(CARD, 'w-[230px]')}><Card icon={<GitCommitHorizontal />} title={<code className="font-mono text-[12.5px]">{talk.commit}</code>} note={<>{say({ vi: `${count} file`, en: `${count} ${count === 1 ? 'file' : 'files'}` })} <span className="text-agent-done">+{sum('plus')}</span> <span className="text-destructive">−{sum('minus')}</span></>} /></div>}
                  {talk.link && <PullCard link={talk.link} worktreeId={worktreeId} />}
               </div>
            )}
            {(!!got.length || short !== undefined) && (
               <div className="flex gap-3 pl-0.5 text-xs text-muted-foreground">
                  {!!got.length && <span className="inline-flex items-center gap-1"><Check aria-hidden className="size-3 text-agent-done" />{say({ vi: `${namesOf(steps.filter(({ id }) => got.includes(id))).vi} đã nhận`, en: `${namesOf(steps.filter(({ id }) => got.includes(id))).en} took it` })}</span>}
                  {short !== undefined && <button type="button" aria-expanded={whole} onClick={() => setWhole(!whole)} className="font-medium text-hot hover:underline">{whole ? say({ vi: 'Thu gọn', en: 'Show less' }) : say({ vi: 'Xem đủ', en: 'Show all' })}</button>}
               </div>
            )}
         </div>
      </article>
   );
});

// Words the person wrote that are still to go: to a bot in the middle of its turn when that is over, to one that has not begun with its brief.
// VI: Lời người dùng viết mà chưa tới nơi: tới bot đang giữa lượt khi lượt đó xong, tới bot chưa bắt đầu cùng đề bài của nó.
function Coming({ run }: { run: RunView }) {
   const say = useSay();
   const chats = useChats();
   const waits = run.steps.flatMap((step) => {
      const queued = chats[(step.kind === 'in' ? run.lead : step.chatId) ?? '']?.state.queued ?? [];
      return queued.filter(({ quiet }) => !quiet).map(({ id, text }) => ({ id, text, when: say({ vi: `gửi khi ${say(teamName(step))} xong lượt này`, en: `goes when ${say(teamName(step))} ends this turn` }), back: undefined as (() => void) | undefined }));
   });
   for (const { id, step: at, text } of run.told ?? []) {
      const step = run.steps.find((one) => one.id === at)!;
      const name = say(teamName(step));
      const when = step.state === 'skip' ? say({ vi: `${name} không cần cho task này nên chưa nhận tin`, en: `${name} is not needed here, so it has not got this` }) : say({ vi: `chờ PM giao việc cho ${name}`, en: `waits till the PM gives ${name} work` });
      waits.push({ id, text, when, back: () => void act(api.flows.untell(run.id, id)) });
   }
   return waits.map(({ id, text, when, back }) => (
      <article key={id} data-talk="waiting" className="flex flex-row-reverse items-start gap-3">
         <You />
         <div className="flex min-w-0 flex-1 flex-col items-end gap-1">
            <div className="flex max-w-full items-center gap-1.5 text-xs leading-[18px] whitespace-nowrap text-muted-foreground"><Clock aria-hidden className="size-3" />{when}{back && <IconButton label={say({ vi: 'Bỏ tin này', en: 'Remove this message' })} className="size-5" onClick={back}><X /></IconButton>}</div>
            <div className={cn(BUBBLE, MINE, 'opacity-70')}>{text}</div>
         </div>
      </article>
   ));
}

// Who works right now: a line for each, changed in place, never a new message. VI: Ai đang làm lúc này: mỗi bot một dòng, đổi tại chỗ, không bao giờ thành tin mới.
function Working({ run }: { run: RunView }) {
   const busy = busyIn(run);
   const lead = run.steps.find(({ kind }) => kind === 'in')!;
   return (busy.length ? busy : [lead]).map((step) => <WorkLine key={step.id} run={run} step={step} />);
}
function WorkLine({ run, step }: { run: RunView; step: Step }) {
   const say = useSay();
   const now = useNow(run, step);
   const busy = now.tone === 'run';
   const words = say(now.words);
   return (
      <div data-working={step.id} className="flex items-center gap-2 text-xs text-muted-foreground">
         <Bot steps={run.steps} id={step.id} pose={now.pose} className="mr-1 ml-[5px] size-[27px]" />
         {busy && <span className="rounded-xl bg-foreground/6 px-2.5 py-2 leading-none"><Dots /></span>}
         <span className={cn('min-w-0 truncate', now.tone === 'ask' && 'text-agent-question')}><b className="font-medium text-foreground">{say(teamName(step))}</b> {say({ vi: words, en: busy ? `is ${words}` : words })}</span>
      </div>
   );
}

// What the person has to decide, kept at the end of the room. The answer carries the commit that was shown, as in the chart (FlowChart.tsx).
// VI: Điều người dùng phải quyết định, ghim ở cuối phòng. Câu trả lời mang theo commit đã hiện, như ở sơ đồ (FlowChart.tsx).
function Pin({ steps, id, at, why, title, children }: { steps: Member[]; id: string; at?: number; why?: string; title: string; children: ReactNode }) {
   const say = useSay();
   return (
      <article role="group" aria-label={say({ vi: 'Cần bạn', en: 'Needs you' })} data-flow-ask={why} className="sticky -bottom-3 z-[2] -mx-3.5 flex items-start gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--agent-question)_10%,var(--card))] px-3.5 py-3 shadow-[0_0_0_1px_color-mix(in_srgb,var(--agent-question)_45%,transparent),0_-10px_24px_-14px_rgb(0_0_0/0.4)] @max-[767px]/tile:mx-0 @max-[767px]/tile:px-3 @max-[767px]/tile:py-2.5">
         <Bot steps={steps} id={id} pose="ask" />
         <div className="flex max-h-[50vh] min-w-0 flex-1 flex-col items-start gap-1 overflow-y-auto [scrollbar-width:thin]">
            <div className="flex max-w-full items-baseline gap-1.5 text-xs leading-[18px] text-muted-foreground">
               <b className="font-semibold text-foreground">{say(namesOf(steps.filter((one) => one.id === id)))}</b>
               <span className="rounded-md bg-agent-question/14 px-1.5 leading-5 font-medium text-agent-question">{say({ vi: 'Cần bạn', en: 'Needs you' })}</span>
               {!!at && <time className="tabular-nums">{timeOf(at)}</time>}
            </div>
            <b className="text-[13.5px] font-semibold">{title}</b>
            {children}
         </div>
      </article>
   );
}
function Pinned({ run }: { run: RunView }) {
   const say = useSay();
   const [ask] = run.asks as [RunView['asks'][number]];
   const at = useLogs((logs) => logs[run.id]?.findLast((one) => one.kind === 'ask' && one.ask.id === ask.id)?.at);
   const [busy, setBusy] = useState(false);
   const who = run.steps.find(({ kind }) => kind === (ask.deploy ? 'dep' : 'in')) ?? run.steps[0]!;
   const answer = (option: string) => {
      setBusy(true);
      void act(api.flows.answer(run.id, ask.id, option, ask.commit)).finally(() => setBusy(false));
   };
   return (
      <Pin steps={run.steps} id={who.id} at={at} why={ask.why} title={say(ask.title)}>
         {ask.facts.map(({ ok, words }) => (
            <div key={words.en} data-fact={ok ? 'ok' : 'note'} className="flex items-start gap-2">{ok ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-agent-done" /> : <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-agent-question" />}<span>{say(words)}</span></div>
         ))}
         <p className="m-0 text-muted-foreground">{say(ask.text)}</p>
         {ask.said && (
            <details>
               <summary className="w-max cursor-pointer text-muted-foreground hover:text-foreground">{say({ vi: 'Đọc lời của agent', en: 'Read what the agent wrote' })}</summary>
               <div className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap select-text [overflow-wrap:anywhere] [scrollbar-width:thin]">{ask.said}</div>
            </details>
         )}
         {run.asks.length > 1 && <p className="m-0 text-xs text-muted-foreground">{say({ vi: `Còn ${run.asks.length - 1} câu nữa sau câu này.`, en: `${run.asks.length - 1} more after this one.` })}</p>}
         <div className="mt-1 flex flex-wrap gap-1.5">{ask.options.map(({ id, label, main }) => <Button key={id} primary={main} disabled={busy} className="h-auto min-h-8 py-[5px]" onClick={() => answer(id)}>{say(label)}</Button>)}</div>
      </Pin>
   );
}
// A step that failed goes on only when the PM starts it again, so the button asks the PM to. VI: Bước bị lỗi chỉ đi tiếp khi PM mở lại nó, nên nút này nhờ PM làm việc đó.
function Broken({ run }: { run: RunView }) {
   const say = useSay();
   const step = run.steps.findLast(({ state }) => state === 'fail') ?? run.steps[0]!;
   const lead = run.steps.find(({ kind }) => kind === 'in')!;
   // It can be asked again once the PM has answered. VI: Nhờ lại được khi PM đã trả lời.
   const answers = useLogs((logs) => logs[run.id]?.filter((one) => one.kind === 'said' && !one.step).length ?? 0);
   const [askedAt, setAskedAt] = useState(-1);
   const asked = askedAt === answers;
   const name = teamName(step);
   const again = () => {
      setAskedAt(answers);
      const words = say({ vi: `Chạy lại bước “${say(step.name)}” (${step.id}).`, en: `Run the step “${say(step.name)}” (${step.id}) again.` });
      api.chat.send(run.lead, words).catch((cause) => (setAskedAt(-1), showProblem(cause)));
   };
   return (
      <Pin steps={run.steps} id={lead.id} why="broken" title={say({ vi: `${name.vi} dừng vì lỗi. Chạy lại không?`, en: `${name.en} stopped by an error. Run it again?` })}>
         <p className="m-0 text-muted-foreground">{step.note && `${say(step.note).replace(/[.\s]*$/, '.')} `}{say({ vi: 'Phần đã làm vẫn còn trong worktree.', en: 'What was done is still in the worktree.' })}</p>
         <div className="mt-1 flex flex-wrap gap-1.5"><Button primary disabled={asked} onClick={again}><RotateCw className="size-3.5" />{asked ? say({ vi: 'Đã nhờ PM chạy lại', en: 'The PM was asked to' }) : say({ vi: 'Chạy lại', en: 'Run again' })}</Button></div>
      </Pin>
   );
}

/* ---- the column at the right ---- */
const Section = ({ title, count, children }: { title: string; count?: number; children: ReactNode }) => (
   <section aria-label={title} className="border-t border-border px-4 py-3.5 first:border-t-0">
      <h4 className="m-0 mb-1.5 flex text-xs font-semibold text-muted-foreground">{title}{count !== undefined && <span className="ml-auto tabular-nums">{count}</span>}</h4>
      {children}
   </section>
);
const Head = ({ label, onBack, children }: { label: string; onBack: () => void; children: ReactNode }) => (
   <header data-tile-bar className="team-head flex shrink-0 items-center gap-2 border-b border-border pr-3 pl-2">
      <IconButton label={label} className={BAR_BUTTON} onClick={onBack}><ChevronLeft /></IconButton>
      {children}
   </header>
);

function MemberRow({ run, steps, step, onBot }: { run?: RunView; steps: Member[]; step: Member; onBot: (id: string, view?: BotView) => void }) {
   const say = useSay();
   const now = useNow(run, run?.steps.find(({ id }) => id === step.id));
   const ask = now.tone === 'ask';
   return (
      <button type="button" data-member={step.id} data-pose={now.pose} title={say({ vi: 'Mở chat riêng. Chuột phải: terminal', en: 'Open its own chat. Right click: terminal' })} onClick={() => onBot(step.id)} onContextMenu={(event) => (event.preventDefault(), onBot(step.id, 'term'))} className={cn('-mx-2 flex w-[calc(100%+16px)] items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', ask ? 'bg-agent-question/11 hover:bg-agent-question/18' : 'hover:bg-foreground/5')}>
         <Bot steps={steps} id={step.id} pose={now.pose} />
         <span className="min-w-0 flex-1">
            <span className={cn('block truncate', ask && 'font-semibold')}>{say(teamName(step))}{step.agent && <AgentLogo agent={step.agent} className="ml-1.5 size-3! align-[-1px]" />}</span>
            <small className={cn('block truncate text-[11.5px] leading-[1.35]', TONES[now.tone], ask && 'font-medium')}>{say(now.words)}</small>
         </span>
         {step.kind === 'in' && <span className="shrink-0 rounded-md border border-border px-1.5 py-0.5 text-[11px] font-medium">{say({ vi: 'Trưởng nhóm', en: 'Lead' })}</span>}
      </button>
   );
}

function Details({ desk, run, at, several, steps, visible, wide, onBack, onBot, onSetup }: { desk: string; run?: RunView; at?: RunView; several: boolean; steps: Member[]; visible: boolean; wide: boolean; onBack: () => void; onBot: (id: string, view?: BotView) => void; onSetup: () => void }) {
   const say = useSay();
   const { queue } = useRoom(desk);
   const log = useLogs((logs) => (run ? logs[run.id] : undefined));
   const { files, more } = useMemo(() => filesOf(log ?? NO_LOG), [log]);
   const link = useMemo(() => log?.findLast((one) => one.kind === 'report' && !!pullLink(one.text)), [log]);
   const team = teamOf(steps);
   return (
      <aside aria-label={say({ vi: 'Chi tiết', en: 'Details' })} data-room-side className={cn('team-side flex shrink-0 flex-col', wide ? 'w-full' : 'w-[304px] border-l border-border')}>
         {wide && <Head label={say({ vi: 'Về phòng chat', en: 'Back to the room' })} onBack={onBack}><h2 className="m-0 text-sm font-semibold">{say({ vi: 'Chi tiết', en: 'Details' })}</h2></Head>}
         <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
         {!!team.length && <Section title={`${say({ vi: 'Thành viên', en: 'Members' })}${several && at?.task.identifier ? ` · ${at.task.identifier}` : ''}`} count={team.length}>
            {team.map((step) => <MemberRow key={step.id} run={at} steps={steps} step={step} onBot={onBot} />)}
         </Section>}
         {!!queue.length && <Section title={say({ vi: 'Hàng chờ', en: 'Queue' })} count={queue.length}><QueueList desk={desk} /><Held desk={desk} className="mt-1.5" /></Section>}
         {run && !!files.length && (
            <Section title={say({ vi: 'File đã đổi', en: 'Changed files' })} count={files.length + more}>
               {files.map(({ path, plus, minus }) => (
                  <div key={path} data-changed={path} title={`${path}\n${say({ vi: 'Cộng dồn qua các vòng', en: 'Added up over the rounds' })}`} className="-mx-2 flex items-center gap-2.5 px-2 py-1.5">
                     <span aria-hidden className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-foreground/6 text-muted-foreground"><FileCode2 className="size-4" /></span>
                     <span className="min-w-0 flex-1"><span className="block truncate">{path.split('/').pop()}</span><small className="block text-[11.5px] leading-[1.35] text-muted-foreground tabular-nums"><span className="text-agent-done">+{plus}</span> <span className="text-destructive">−{minus}</span></small></span>
                  </div>
               ))}
               {!!more && <p className="m-0 text-xs text-muted-foreground">{say({ vi: `và ${more} file nữa`, en: `and ${more} more` })}</p>}
            </Section>
         )}
         {run && <Section title={say({ vi: 'Task và pull request', en: 'Task and pull request' })}><TaskLine run={run} visible={visible} /><PullCard link={undefined} worktreeId={run.worktreeId} className="mt-1.5 w-full" /><ReportLink run={run} link={link?.kind === 'report' ? pullLink(link.text) : undefined} /></Section>}
         <div className="border-t border-border px-4 pt-5 pb-3.5"><button type="button" onClick={onSetup} className="-mx-2 -mt-2 flex w-[calc(100%+16px)] items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left hover:bg-foreground/5"><Settings aria-hidden className="size-4 text-muted-foreground" />{say({ vi: 'Thiết lập đội và quy trình', en: 'Set up the team and the flows' })}</button></div>
         </div>
      </aside>
   );
}
const ReportLink = ({ run, link }: { run: RunView; link?: string }) => {
   const read = useApp((state) => state.pullRequests[run.worktreeId]?.pr);
   return link && !read ? <PullCard link={link} worktreeId={run.worktreeId} className="mt-1.5 w-full" /> : null;
};
// The task as Flowie has it, and the pull request of its branch as its host has it. Both are asked when the run took a step, not on a timer.
// VI: Task theo Flowie, và pull request của nhánh theo nơi chứa code. Cả hai được hỏi khi lần chạy vừa sang bước, không theo đồng hồ.
function TaskLine({ run, visible }: { run: RunView; visible: boolean }) {
   const say = useSay();
   const { identifier, title } = run.task;
   const connected = useApp((state) => !!state.settings?.flowie);
   const [status, setStatus] = useState('');
   useEffect(() => {
      if (!visible || !identifier || !connected) return;
      let over = false;
      void api.flowie.task(identifier).then((facts) => over || setStatus(facts.status ?? ''), () => {});
      return () => void (over = true);
   }, [visible, identifier, connected, run.state]);
   useEffect(() => {
      if (visible && run.commit && isGit(run.worktreeId)) void loadPullRequest(run.worktreeId).catch(() => {});
   }, [visible, run.worktreeId, run.commit, run.state]);
   return (
      <div className="-mx-2 flex items-center gap-2.5 px-2 py-1.5">
         <span aria-hidden data-status={status || undefined} className="mx-1 size-3.5 shrink-0 rounded-full border-[2.5px]" style={{ borderColor: status ? statusColor(status, 'UNSTARTED') : 'var(--muted-foreground)' }} />
         <span className="min-w-0 flex-1"><span className="block truncate" title={title}>{title}</span><small className="block truncate text-[11.5px] leading-[1.35] text-muted-foreground">{[identifier, status || say({ vi: `quy trình ${run.flow.name}`, en: `flow ${run.flow.name}` })].filter(Boolean).join(' · ')}</small></span>
      </div>
   );
}

/* ---- one bot ---- */
type BotView = 'chat' | 'term' | 'past';
// A bot's own chat or terminal is the real pane of its tab, moved here while the column is open (Panes.tsx), so nothing starts again.
// VI: Chat riêng hay terminal của bot chính là pane thật của tab đó, dời sang đây khi cột đang mở (Panes.tsx), nên không gì phải chạy lại.
function BotSide({ tab, run, steps, done, at, visible, wide, onView, onBack }: { tab: Tab; run?: RunView; steps: Member[]; done: DoneTask[]; at: { id: string; view: BotView }; visible: boolean; wide: boolean; onView: (view: BotView) => void; onBack: () => void }) {
   const say = useSay();
   const { id, view } = at;
   const step = run?.steps.find((one) => one.id === id);
   const member = step ?? steps.find((one) => one.id === id)!;
   const now = useNow(run?.endedAt ? undefined : run, step);
   const chatId = step?.kind === 'in' ? run?.lead : step?.chatId;
   const worktreeId = step?.kind === 'in' ? run?.worktreeId : step?.worktreeId;
   const name = say(teamName(member));
   const [guest, setShown] = useState<string>();
   useEffect(() => {
      if (view === 'past' || !chatId || !worktreeId) return;
      let over = false;
      const session = { chatId, worktreeId, agent: step?.agent };
      void (view === 'chat' ? sessionTab(session, name) : shellTab(session)).then((found) => {
         if (over || !found) return;
         setGuest(tab.id, found.id);
         setShown(found.id);
      }, showProblem);
      return () => {
         over = true;
         setGuest(tab.id);
         setShown(undefined);
      };
   }, [view, chatId, worktreeId]);
   // Once a tile of this desk shows the same session, it is there and not here. VI: Khi một ô của bàn này hiện cùng phiên đó thì nó ở đó, không ở đây.
   const elsewhere = useApp((state) => !!guest && inTiles(deskOf(state, tab), guest, state));
   const gone = useApp((state) => !!guest && !Object.values(state.tabsByWorktree).flat().some((one) => one.id === guest));
   useEffect(() => {
      if (elsewhere || gone) onBack();
   }, [elsewhere, gone]);
   return (
      <aside aria-label={name} data-bot-side={id} className={cn('team-side flex shrink-0 flex-col overflow-hidden', wide ? 'w-full' : 'w-[304px] border-l border-border')}>
         <Head label={say({ vi: 'Quay lại chi tiết', en: 'Back to the details' })} onBack={onBack}>
            <Bot steps={steps} id={id} pose={now.pose} />
            <div className="min-w-0 flex-1"><h2 className="m-0 truncate text-sm leading-[1.3] font-semibold">{name}</h2><p className={cn('m-0 truncate text-xs leading-[1.35]', TONES[now.tone])}>{[run?.task.identifier, say(now.words)].filter(Boolean).join(' · ')}</p></div>
         </Head>
         <div className="flex shrink-0 border-b border-border px-3 py-2"><Views value={view} onChange={onView} options={[['chat', 'Chat'], ['term', 'Terminal'], ['past', say({ vi: 'Đã làm', en: 'Past work' })]]} /></div>
         {view === 'past' ? <Past step={member} run={run} done={done} visible={visible} /> : guest && !elsewhere ? (
            <div className="team-guest @container/tile relative min-h-0 flex-1"><PaneSlot key={guest} id={guest} /></div>
         ) : chatId ? null : (
            <div className="grid flex-1 place-content-center justify-items-center gap-3 px-6 text-center text-muted-foreground">
               <Bot steps={steps} id={id} pose="sleep" whole className="size-[84px]" />
               {step?.kind === 'in' || member.kind === 'in' ? say({ vi: 'PM thức dậy khi bạn giao task.', en: 'The PM wakes up when you give a task.' }) : say({ vi: 'Chưa có phiên nào. Bot thức dậy khi PM giao việc.', en: 'No session yet. The bot wakes up when the PM gives it work.' })}
            </div>
         )}
      </aside>
   );
}
// The tasks of this desk that the bot had a part in. VI: Các task của bàn này mà bot đã góp phần.
function Past({ step, run, done, visible }: { step: Member; run?: RunView; done: DoneTask[]; visible: boolean }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const logs = useLogs();
   const all = [...(run && !run.endedAt ? [{ ...run, endedAt: 0 }] : []), ...done];
   const ids = all.map(({ id }) => id).join('\n');
   useEffect(() => {
      if (visible) for (const id of ids.split('\n').filter(Boolean)) if (!useLogs.getState()[id]) void readLog(id);
   }, [visible, ids]);
   const name = teamName(step).vi;
   const rows = all.flatMap((one) => {
      const log = logs[one.id] ?? NO_LOG;
      const ids = membersIn(log).filter((other) => teamName(other).vi === name).map(({ id }) => id);
      const rounds = step.kind === 'in' ? Math.max(1, ...log.map((entry) => (entry.kind === 'brief' ? entry.round : 1))) : log.filter((entry) => entry.kind === 'brief' && ids.includes(entry.step)).length;
      return ids.length && rounds ? [{ ...one, rounds }] : [];
   });
   return (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 [scrollbar-width:thin]">
         <p className="m-0 mb-2 text-xs text-muted-foreground">{say({ vi: 'Mỗi task mở một phiên mới. Danh sách này giữ 50 task gần nhất của bàn.', en: 'Each task opens a new session. This list keeps the last 50 tasks of the desk.' })}</p>
         {rows.map(({ id, task, endedAt, rounds }) => (
            <div key={id} className="border-t border-border py-2">
               <span className="block truncate"><Code>{task.identifier}</Code>{task.title}</span>
               <small className="text-[11.5px] text-muted-foreground">{endedAt ? lower(dayWords(endedAt, lang)) : say({ vi: 'đang chạy', en: 'running' })}, {say({ vi: `${rounds} vòng`, en: `${rounds} ${rounds === 1 ? 'round' : 'rounds'}` })}</small>
            </div>
         ))}
         {!rows.length && <p className="m-0 border-t border-border py-2 text-muted-foreground">{say({ vi: 'Bot này chưa làm task nào ở bàn này.', en: 'This bot has done no task at this desk yet.' })}</p>}
      </div>
   );
}

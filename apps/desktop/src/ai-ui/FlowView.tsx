// The Flow tile (DTD-2281): the runs of this project, the steps of the chosen one as a chart that moves with the work, and what the
// person has to decide. A press on a step opens its session beside this tile.
// VI: Ô Quy trình (DTD-2281): các lần chạy của dự án này, các bước của lần đang chọn dưới dạng sơ đồ chuyển động theo việc, và điều người
// VI: dùng phải quyết định. Bấm một bước thì phiên của nó mở cạnh ô này.
import { Check, Crosshair, Minus, Plus, ShieldQuestion, SlidersHorizontal, Square, TriangleAlert, UserCheck, Workflow, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { KINDS } from '../ai/flow';
import type { RunView } from '../ai/flow-runs';
import { DESK, type Tab } from '../ai/types';
import { api } from './api';
import { took } from './chat/activity';
import { layOut } from './flow-layout';
import { Chip, Glyph, STATES } from './flow-parts';
import { change, isDirty, load, save, speak, useSetups } from './flow-setup';
import { FlowSetup, TryOut } from './FlowSetup';
import { act, giveTask, runsAt, showStep, toggleFollow, useFlows, useFollowing } from './flows';
import { allWorktrees, isGit, showProblem, useApp, useSay, worktreeById } from './store';
import { isZoomed, zoomOn } from './tile-actions';
import { deskOf } from './desk-of';
import { PaneBar, Views } from './Tile';
import { isEmpty, leaves } from './tiles';
import { AgentLogo, Button, cn, Dialog, IconButton, Light, useTicking } from './ui';

type Step = RunView['steps'][number];
type Ask = RunView['asks'][number];
type Say = ReturnType<typeof useSay>;

const WAY: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

const lasted = ({ startedAt, endedAt }: Step) => (startedAt ? took((endedAt ?? Date.now()) - startedAt) : '');
// The step a run is about now: one that needs the person, one at work, or the last that ended. VI: Bước mà lần chạy đang ở: bước cần người dùng, bước đang làm, hoặc bước kết thúc sau cùng.
const busyOf = ({ steps, asks }: RunView) => steps.find(({ id }) => id === asks[0]?.step) ?? steps.find(({ state }) => state === 'ask') ?? steps.findLast(({ state }) => state === 'run') ?? steps.toSorted((one, other) => (other.endedAt ?? 0) - (one.endedAt ?? 0))[0]!;
const doing = (step: Step, say: Say) => (step.note ? say(step.note) : say(STATES[step.state]));
function nowOf(run: RunView, say: Say) {
   if (run.state === 'done') return say({ vi: 'Đã xong', en: 'Done' });
   if (run.state === 'stopped') return say(run.note ?? { vi: 'Đã dừng', en: 'Stopped' });
   if (run.asks[0]) return say({ vi: `Cần bạn: ${run.asks[0].title.vi}`, en: `Needs you: ${run.asks[0].title.en}` });
   const step = busyOf(run);
   return `${say(step.name)}: ${doing(step, say)}`;
}

export function FlowView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const [mode, setMode] = useState<'watch' | 'setup'>('watch');
   // The project whose flows are set up: this tile's, or on the shared desk the one chosen. VI: Dự án đang thiết lập quy trình: của ô này, hoặc ở Bàn chung thì dự án được chọn.
   const mains = useApp(() => (tab.worktreeId === DESK ? allWorktrees().filter(({ id, isMainWorktree }) => isMainWorktree && isGit(id)).map(({ id }) => id).join('\n') : tab.worktreeId)).split('\n').filter(Boolean);
   const [chosen, setChosen] = useState('');
   const place = mains.includes(chosen) ? chosen : (mains[0] ?? '');
   const asked = useFlows((state) => state.setUp);
   // The board takes the whole desk, and gives it back if it was not so before. VI: Bảng vẽ chiếm cả bàn, và trả lại nếu trước đó không phải vậy.
   const grew = useRef(false);
   const go = (next: 'watch' | 'setup') => {
      if (next === mode) return;
      if (next === 'setup') {
         grew.current = !isZoomed(tab);
         zoomOn(tab, true);
      } else if (grew.current) zoomOn(tab, false);
      setMode(next);
   };
   useEffect(() => {
      if (!visible || !asked) return;
      const project = asked.split('::')[0];
      const own = mains.find((id) => id.split('::')[0] === project);
      if (!own) return;
      if (tab.worktreeId === DESK) setChosen(own);
      go('setup');
      useFlows.setState({ setUp: undefined });
   });
   return (
      <div data-pane={tab.id} data-flow={mode} data-still={!visible || undefined} className="flow absolute inset-0 flex flex-col bg-background text-[13px]" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         {mode === 'watch' ? <Watch tab={tab} visible={visible} views={<Modes mode={mode} onGo={go} />} onSetup={() => go('setup')} /> : <Board places={mains} place={place} onPlace={setChosen} visible={visible} views={<Modes mode={mode} onGo={go} />} />}
      </div>
   );
}

function Modes({ mode, onGo }: { mode: 'watch' | 'setup'; onGo: (mode: 'watch' | 'setup') => void }) {
   const say = useSay();
   return <Views icons value={mode} onChange={onGo} options={[['watch', say({ vi: 'Theo dõi', en: 'Watch' }), <Workflow key="w" />], ['setup', say({ vi: 'Thiết lập', en: 'Set up' }), <SlidersHorizontal key="s" />]]} />;
}
const Title = () => {
   const say = useSay();
   return (
      <>
         <Workflow className="size-[17px] shrink-0 text-hot @max-[220px]/tile:hidden" />
         <strong className="shrink-0 text-sm font-medium text-foreground @max-[620px]/tile:hidden">{say({ vi: 'Quy trình', en: 'Flow' })}</strong>
      </>
   );
};

function Board({ places, place, onPlace, visible, views }: { places: string[]; place: string; onPlace: (place: string) => void; visible: boolean; views: ReactNode }) {
   const say = useSay();
   const project = place.split('::')[0]!;
   const setup = useSetups((all) => all[project]);
   const names = useApp((state) => state.listings);
   const nameOf = (id: string) => names.find(({ repo }) => repo.id === id.split('::')[0])?.repo.displayName ?? worktreeById(id)?.displayName ?? '';
   const [saving, setSaving] = useState(false);
   const [, late] = useState(0);
   const elsewhere = useFlows(({ saved }) => saved);
   useEffect(() => void (visible && place && load(project, place).catch(showProblem)), [visible, project, place, elsewhere]);
   const lang = useApp((state) => state.lang);
   useEffect(() => speak(project, lang), [project, lang, setup?.rev]);
   const fresh = !!setup?.savedAt && Date.now() - setup.savedAt < 3500;
   useEffect(() => {
      if (!fresh) return;
      const timer = setTimeout(() => late((count) => count + 1), 3600);
      return () => clearTimeout(timer);
   }, [setup?.savedAt, fresh]);
   const dirty = !!setup && isDirty(setup);
   const keep = () => {
      setSaving(true);
      void save(project, place).finally(() => setSaving(false));
   };
   return (
      <>
         <PaneBar named={false}>
            <Title />
            {views}
            <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
               {places.length > 1 ? (
                  <select aria-label={say({ vi: 'Dự án', en: 'Project' })} value={place} onChange={(event) => onPlace(event.target.value)} className="h-7 min-w-0 rounded-md border border-border bg-background px-1.5">
                     {places.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
                  </select>
               ) : <span className="truncate @max-[620px]/tile:hidden">{say({ vi: `của dự án ${nameOf(place)}`, en: `of ${nameOf(place)}` })}</span>}
            </span>
            {setup && (
               <>
                  <TryOut project={project} setup={setup} />
                  <Button className="h-7 shrink-0" disabled={!dirty && !setup.problem} onClick={() => void load(project, place, true).catch(showProblem)}>{say({ vi: 'Bỏ thay đổi', en: 'Discard' })}</Button>
                  <Button primary className="h-7 shrink-0" disabled={!dirty || saving || !!setup.offer} onClick={keep}>{say({ vi: 'Lưu', en: 'Save' })}</Button>
               </>
            )}
         </PaneBar>
         {setup?.problem && (
            <p role="alert" className="m-0 flex shrink-0 items-center gap-2 border-b border-border bg-destructive/8 px-3.5 py-2 text-destructive">
               <TriangleAlert className="size-4 shrink-0" /><span className="flex-1">{say(setup.problem)}</span>
               <IconButton label={say({ vi: 'Đóng', en: 'Close' })} className="size-6" onClick={() => change(project, { problem: undefined })}><X /></IconButton>
            </p>
         )}
         {setup?.note && <p role="status" className="m-0 shrink-0 border-b border-border bg-agent-question/8 px-3.5 py-2">{say(setup.note)}</p>}
         {setup ? <FlowSetup key={project} project={project} place={place} setup={setup} visible={visible} /> : !place && <p className="m-0 px-4 pt-4 text-muted-foreground">{say({ vi: 'Quy trình thuộc về một dự án Git. Thêm dự án ở danh sách bên trái trước.', en: 'A flow belongs to a Git project. Add one in the list on the left first.' })}</p>}
         {fresh && <p role="status" data-flow-saved className="glass absolute bottom-[18px] left-1/2 z-20 m-0 flex w-max max-w-[90%] -translate-x-1/2 items-center gap-2 rounded-[11px] px-[15px] py-[9px]"><Check className="size-4 text-agent-done" />{say({ vi: 'Đã lưu. Áp dụng từ task kế tiếp.', en: 'Saved. It is used from the next task on.' })}</p>}
      </>
   );
}

function Watch({ tab, visible, views, onSetup }: { tab: Tab; visible: boolean; views: ReactNode; onSetup: () => void }) {
   const say = useSay();
   const all = useFlows((state) => state.runs);
   const show = useFlows((state) => state.show);
   const listings = useApp((state) => state.listings);
   const runs = runsAt(all, tab.worktreeId);
   const [chosen, setChosen] = useState<string>();
   const [stopping, setStopping] = useState<RunView>();
   const run = runs.find(({ id }) => id === chosen) ?? runs[0];
   useEffect(() => {
      if (!visible || !show || !runs.some(({ id }) => id === show)) return;
      setChosen(show);
      useFlows.setState({ show: undefined });
   }, [visible, show, runs, listings]);
   useTicking(visible && runs.some(({ endedAt }) => !endedAt));
   const following = useFollowing(tab, run, visible, (step) => say(step.name));
   const waits = runs.filter(({ state }) => state === 'ask').length;
   const give = () => giveTask({ place: tab.worktreeId });
   const followWords = say({ vi: 'Theo bước đang chạy', en: 'Follow the step at work' });
   return (
      <>
         <PaneBar named={false}>
            <Title />
            {views}
            <span className="min-w-0 flex-1 truncate">{run?.flow.name}</span>
            {!!waits && (
               <span data-flow-waits className="inline-flex shrink-0 items-center gap-1 text-xs text-agent-question">
                  <ShieldQuestion className="size-3.5" />
                  {say({ vi: `${waits} cần bạn`, en: `${waits} need${waits === 1 ? 's' : ''} you` })}
               </span>
            )}
            {run && !run.endedAt && (
               <button
                  type="button" data-follow aria-pressed={following} aria-label={followWords} onClick={() => toggleFollow(tab)}
                  title={following ? say({ vi: 'Phiên bên cạnh đang đổi theo bước đang chạy. Bấm để dừng', en: 'The session beside changes with the step at work. Press to stop' }) : say({ vi: 'Phiên bên cạnh đổi theo bước đang chạy', en: 'The session beside changes with the step at work' })}
                  className={cn('flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] px-[9px] focus-visible:outline-2 focus-visible:outline-ring', following ? 'bg-hot/11 text-hot' : 'hover:bg-foreground/7 hover:text-foreground')}
               >
                  <Crosshair className="size-3.5" /><span className="@max-[760px]/tile:hidden">{followWords}</span>
               </button>
            )}
            <Button className="h-7 shrink-0 @max-[520px]/tile:hidden" onClick={give}><Plus className="size-4" />{say({ vi: 'Giao task', en: 'Give a task' })}</Button>
            <span className="hidden @max-[520px]/tile:block"><IconButton label={say({ vi: 'Giao task', en: 'Give a task' })} className="size-7" onClick={give}><Plus /></IconButton></span>
         </PaneBar>
         {run ? (
            <>
               <div className="max-h-[38%] shrink-0 overflow-y-auto border-b border-border [scrollbar-width:thin]">
                  {runs.map((one) => <Line key={one.id} run={one} current={one === run} onChoose={() => setChosen(one.id)} onStop={() => setStopping(one)} />)}
               </div>
               <Chart key={run.id} tab={tab} run={run} visible={visible} />
               {run.asks[0] && <Question key={run.asks[0].id} run={run} ask={run.asks[0]} />}
               <p className="sr-only" role="status">{nowOf(run, say)}</p>
            </>
         ) : (
            <div className="flex flex-col items-start gap-3 px-4 pt-4 text-muted-foreground">
               <p className="m-0 max-w-[62ch]">{say({ vi: 'Chưa có task nào chạy theo quy trình. Giao một task: trưởng nhóm viết đề bài, các agent code và review, và bạn duyệt trước khi deploy.', en: 'No task runs through a flow yet. Give one: a lead writes the briefs, agents write and review the code, and you approve before anything is deployed.' })}</p>
               <div className="flex flex-wrap gap-2">
                  <Button onClick={give}><Plus className="size-4" />{say({ vi: 'Giao task', en: 'Give a task' })}</Button>
                  <Button onClick={onSetup}><SlidersHorizontal className="size-4" />{say({ vi: 'Xem và sửa quy trình', en: 'See and change the flows' })}</Button>
               </div>
            </div>
         )}
         <Dialog open={!!stopping} onClose={() => setStopping(undefined)} role="alertdialog" width="w-[440px]">
            <h2 className="m-0 text-lg font-semibold">{say({ vi: 'Dừng quy trình này?', en: 'Stop this flow?' })}</h2>
            <p className="mt-1 mb-4 text-muted-foreground">{say({ vi: 'Các agent đang làm sẽ dừng. Phần đã làm vẫn còn trong worktree. Lần chạy không tiếp tục lại được.', en: 'The agents at work stop. What they did stays in the worktree. The run cannot go on again.' })}</p>
            <div className="flex justify-end gap-2">
               <Button autoFocus onClick={() => setStopping(undefined)}>{say({ vi: 'Không dừng', en: 'Keep running' })}</Button>
               <Button primary onClick={() => (void act(api.flows.stop(stopping!.id)), setStopping(undefined))}>{say({ vi: 'Dừng quy trình', en: 'Stop the flow' })}</Button>
            </div>
         </Dialog>
      </>
   );
}

function Line({ run, current, onChoose, onStop }: { run: RunView; current: boolean; onChoose: () => void; onStop: () => void }) {
   const say = useSay();
   const cols = layOut(run, 0);
   const shown = run.steps.filter(({ state }) => state !== 'skip').toSorted((one, other) => cols.box[one.id]!.y - cols.box[other.id]!.y);
   return (
      <div data-run={run.id} data-state={run.state} className={cn('flex items-center border-border pr-2 not-first:border-t', current ? 'bg-foreground/6' : 'hover:bg-foreground/4')}>
         <button type="button" aria-current={current} onClick={onChoose} className="flex h-[42px] min-w-0 flex-1 items-center gap-3 pr-2 pl-3.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
            {run.task.identifier && <code className="min-w-[52px] shrink-0 font-mono text-[12.5px] text-muted-foreground">{run.task.identifier}</code>}
            <b className="max-w-[60%] min-w-0 shrink truncate font-medium">{run.task.title}</b>
            <span className={cn('min-w-0 flex-1 truncate', run.asks.length ? 'text-agent-question' : 'text-muted-foreground')}>{nowOf(run, say)}</span>
            <span aria-hidden className="flex shrink-0 items-center gap-[3px] @max-[680px]/tile:hidden">
               {shown.map((step, index) => (
                  <span key={step.id} className="contents">
                     {index > 0 && cols.box[step.id]!.y !== cols.box[shown[index - 1]!.id]!.y && <span className="w-[7px] border-t border-border" />}
                     <span title={say(step.name)} className={step.state === 'idle' ? 'opacity-40' : undefined}><Glyph state={step.state} className="size-3.5" /></span>
                  </span>
               ))}
            </span>
         </button>
         {run.endedAt ? (
            <IconButton label={say({ vi: `Bỏ ${run.task.title} khỏi danh sách`, en: `Take ${run.task.title} off the list` })} className="size-6" onClick={() => void act(api.flows.forget(run.id))}><X /></IconButton>
         ) : (
            <IconButton label={say({ vi: `Dừng quy trình ${run.task.title}`, en: `Stop the flow ${run.task.title}` })} className="size-6" onClick={onStop}><Square /></IconButton>
         )}
      </div>
   );
}

function Chart({ tab, run, visible }: { tab: Tab; run: RunView; visible: boolean }) {
   const say = useSay();
   const box = useRef<HTMLDivElement>(null);
   const [width, setWidth] = useState(0);
   useLayoutEffect(() => {
      const observer = new ResizeObserver(() => box.current?.clientWidth && setWidth(box.current.clientWidth));
      observer.observe(box.current!);
      return () => observer.disconnect();
   }, []);
   const [picked, setPicked] = useState('');
   const step = run.steps.find(({ id }) => id === picked);
   // The mark is on the step whose session stands beside this tile. VI: Dấu chọn nằm ở bước có phiên đang đứng cạnh ô này.
   const beside = useApp((state) => {
      const open = step?.chatId && Object.values(state.tabsByWorktree).flat().find(({ chatId }) => chatId === step.chatId);
      const tiles = state.tiles[deskOf(state, tab)];
      return !step?.chatId || (!!open && !!tiles && leaves(tiles.root).some((id) => !isEmpty(id) && id === open.id));
   });
   const press = (one: Step) => {
      setPicked(one.id);
      if (one.chatId && one.worktreeId) void showStep(tab, { chatId: one.chatId, worktreeId: one.worktreeId, agent: one.agent }, say(one.name)).catch(showProblem);
   };
   const keys = (event: KeyboardEvent) => {
      const all = [...box.current!.querySelectorAll<HTMLElement>('[data-step]')];
      const from = all.indexOf(event.target as HTMLElement);
      if (!WAY[event.key] || from < 0) return;
      event.preventDefault();
      all[from + WAY[event.key]!]?.focus();
   };
   const chart = width ? layOut(run, width) : undefined;
   const seen = step && beside ? step : undefined;
   return (
      <>
         <div ref={box} data-flow-chart={chart && (chart.flat ? 'across' : 'down')} onKeyDown={keys} className="relative min-h-0 flex-1 overflow-auto [scrollbar-width:thin]">
            {chart && (
               <div className="relative mx-auto" style={{ width: chart.width, height: chart.height }}>
                  <svg aria-hidden width={chart.width} height={chart.height} className="flow-lines pointer-events-none absolute inset-0 overflow-visible">
                     {chart.lines.map(({ id, d, look }) => <path key={id} data-line={id} data-look={look} d={d} className={look} />)}
                     {chart.backs.map(({ id, d, tip, active }) => (
                        <g key={id} data-back={id}>
                           <path d={d} className={cn('back', active && 'on')} />
                           <path d={tip} className={cn('back tip', active && 'on')} />
                        </g>
                     ))}
                  </svg>
                  {chart.backs.map(({ id, x, y, active, round, rounds }) => (
                     <span key={id} data-round={round} className={cn('absolute -translate-1/2 rounded-[9px] bg-background px-[9px] py-px text-xs whitespace-nowrap', active ? 'font-medium text-agent-question' : 'text-muted-foreground')} style={{ left: x, top: y }}>
                        {!chart.flat ? `${round}/${rounds}`
                           : active ? say({ vi: `Trả lại để sửa · vòng ${round}/${rounds}`, en: `Back to be put right · round ${round}/${rounds}` })
                           : round > 1 ? say({ vi: `Vòng ${round}/${rounds}`, en: `Round ${round}/${rounds}` })
                           : say({ vi: `Chưa đạt thì trả lại, tối đa ${rounds} vòng`, en: `Not good enough goes back, ${rounds} rounds at most` })}
                     </span>
                  ))}
                  {run.steps.map((one) => <Node key={one.id} step={one} box={chart.box[one.id]!} flat={chart.flat} pressed={seen === one} moving={visible} onPress={() => press(one)} />)}
               </div>
            )}
         </div>
         {seen && !seen.chatId && (
            <div data-step-detail className="shrink-0 px-3.5 pb-3 text-muted-foreground">
               <b className="font-medium text-foreground">{say(seen.name)}</b>
               {': '}
               {seen.kind === 'gate' ? say({ vi: 'chỉ bạn bấm được.', en: 'only you can press this.' }) : seen.state === 'idle' ? say({ vi: 'bước này chưa tới lượt.', en: 'it is not its turn yet.' }) : `${doing(seen, say)}.`} {seen.what}
            </div>
         )}
      </>
   );
}

function Node({ step, box, flat, pressed, moving, onPress }: { step: Step; box: { x: number; y: number; w: number; h: number }; flat: boolean; pressed: boolean; moving: boolean; onPress: () => void }) {
   const say = useSay();
   const { id, kind, state } = step;
   // Its usual name is cut where the step is narrow. VI: Tên thường dùng của nó bị cắt khi bước hẹp.
   const name = kind === 'rs' && box.w < 172 && step.name.vi === KINDS.rs.name.vi ? say({ vi: 'Bảo mật', en: 'Security' }) : say(step.name);
   const asks = state === 'ask' || state === 'limit';
   const style: CSSProperties = { left: box.x, top: box.y, width: box.w, height: box.h };
   const shared = { type: 'button' as const, 'data-step': id, 'data-state': state, 'data-ask': asks || undefined, 'aria-pressed': pressed, title: `${name}: ${say(STATES[state])}`, onClick: onPress, style };
   if (kind === 'gate') {
      const Icon = state === 'done' ? Check : state === 'ask' ? ShieldQuestion : state === 'fail' ? X : state === 'skip' ? Minus : UserCheck;
      return (
         <button {...shared} aria-label={`${name}: ${say(STATES[state])}`} className={cn('flow-step gate', !flat && 'row')}>
            {asks && moving && <Light />}
            <Icon className={cn('size-[18px]', state === 'done' ? 'text-agent-done' : asks ? 'text-agent-question' : state === 'fail' && 'text-destructive')} />
            <small>{flat ? say({ vi: 'Bạn duyệt', en: 'You decide' }) : name}</small>
         </button>
      );
   }
   const narrow = box.w < 150;
   return (
      <button {...shared} aria-label={`${name}, ${say(STATES[state])}${step.note ? `: ${say(step.note)}` : ''}`} className="flow-step">
         {asks && moving && <Light />}
         <span className="flex min-w-0 items-center gap-[7px]">
            {!narrow && <Chip step={step} className="size-5 rounded-md [&_svg]:size-[13px]" />}
            <b className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{name}</b>
            <Glyph state={state} />
         </span>
         <span className="flex min-w-0 items-center gap-[7px] text-xs text-muted-foreground">
            {step.agent && !narrow && <AgentLogo agent={step.agent} className={cn('size-3', state === 'skip' && 'opacity-45')} />}
            <span className="min-w-0 flex-1 truncate">{step.note ? say(step.note) : state === 'idle' ? say({ vi: 'Chưa tới lượt', en: 'Not its turn yet' }) : say(STATES[state])}</span>
            {(state === 'run' || step.endedAt) && state !== 'skip' && state !== 'idle' && <span className="shrink-0 tabular-nums">{lasted(step)}</span>}
         </span>
      </button>
   );
}

// What the person decides. The answer carries the commit that was shown, so code that moved meanwhile makes it void (flow-runs.ts).
// VI: Điều người dùng quyết định. Câu trả lời mang theo commit đã hiện, nên code đổi trong lúc đó thì nó không có hiệu lực (flow-runs.ts).
function Question({ run, ask }: { run: RunView; ask: Ask }) {
   const say = useSay();
   const [busy, setBusy] = useState(false);
   const answer = (option: string) => {
      setBusy(true);
      void act(api.flows.answer(run.id, ask.id, option, ask.commit)).finally(() => setBusy(false));
   };
   return (
      <div role="group" aria-label={say({ vi: 'Cần bạn', en: 'Needs you' })} data-flow-ask={ask.why} data-ask className="flow-ask mx-3.5 mt-2 mb-3 flex max-h-[60%] shrink-0 rounded-xl border bg-agent-question/7">
         <Light />
         <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2.5 overflow-y-auto px-3.5 py-3 [scrollbar-width:thin]">
         <div className="min-w-0 flex-[1_1_300px]">
            <b className="text-sm font-semibold">{say(ask.title)}</b>
            <p className="m-0 mt-px text-muted-foreground">{say(ask.text)}</p>
            {!!ask.facts.length && (
               <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
                  {ask.facts.map(({ ok, words }) => (
                     <li key={words.en} data-fact={ok ? 'ok' : 'note'} className="flex items-center gap-1.5">
                        {ok ? <Check className="size-3.5 shrink-0 text-agent-done" /> : <TriangleAlert className="size-3.5 shrink-0 text-agent-question" />}
                        {say(words)}
                     </li>
                  ))}
               </ul>
            )}
            {ask.said && (
               <details className="mt-1.5">
                  <summary className="w-max cursor-pointer text-muted-foreground hover:text-foreground">{say({ vi: 'Đọc lời của agent', en: 'Read what the agent wrote' })}</summary>
                  <div className="mt-1 max-h-48 overflow-y-auto leading-[1.5] whitespace-pre-wrap select-text [overflow-wrap:anywhere] [scrollbar-width:thin]">{ask.said}</div>
               </details>
            )}
            {run.asks.length > 1 && <p className="m-0 mt-1 text-xs text-muted-foreground">{say({ vi: `Còn ${run.asks.length - 1} câu nữa sau câu này.`, en: `${run.asks.length - 1} more after this one.` })}</p>}
         </div>
         <div className="flex flex-wrap gap-2">
            {ask.options.map(({ id, label, main }) => <Button key={id} primary={main} disabled={busy} onClick={() => answer(id)}>{say(label)}</Button>)}
         </div>
         </div>
      </div>
   );
}

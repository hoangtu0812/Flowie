// The steps of a run as a chart that moves with the work (DTD-2281), and the question under it. A press on a step opens its session
// beside the tile it is drawn in.
// VI: Các bước của một lần chạy dưới dạng sơ đồ chuyển động theo việc (DTD-2281), và câu hỏi nằm dưới nó. Bấm một bước thì phiên của nó
// VI: mở cạnh ô đang vẽ sơ đồ.
import { Check, Minus, ShieldQuestion, TriangleAlert, UserCheck, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { KINDS } from '../ai/flow';
import type { RunView } from '../ai/flow-runs';
import type { Tab } from '../ai/types';
import { api } from './api';
import { took } from './chat/activity';
import { deskOf } from './desk-of';
import { layOut } from './flow-layout';
import { Chip, Glyph, STATES } from './flow-parts';
import { act, showStep } from './flows';
import { showProblem, useApp, useSay } from './store';
import { isEmpty, leaves } from './tiles';
import { AgentLogo, Button, cn, Light, useTicking } from './ui';

type Step = RunView['steps'][number];
type Ask = RunView['asks'][number];
type Say = ReturnType<typeof useSay>;

const WAY: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

// Only these few letters are drawn again each second, not the chart. VI: Mỗi giây chỉ vẽ lại mấy chữ này, không vẽ lại cả sơ đồ.
function Lasted({ step: { state, startedAt, endedAt }, moving }: { step: Step; moving: boolean }) {
   useTicking(moving && state === 'run');
   return <span className="shrink-0 tabular-nums">{startedAt ? took((endedAt ?? Date.now()) - startedAt) : ''}</span>;
}
// The step a run is about now: one that needs the person, one at work, or the last that ended. VI: Bước mà lần chạy đang ở: bước cần người dùng, bước đang làm, hoặc bước kết thúc sau cùng.
const busyOf = ({ steps, asks }: RunView) => steps.find(({ id }) => id === asks[0]?.step) ?? steps.find(({ state }) => state === 'ask') ?? steps.findLast(({ state }) => state === 'run') ?? steps.toSorted((one, other) => (other.endedAt ?? 0) - (one.endedAt ?? 0))[0]!;
const doing = (step: Step, say: Say) => (step.note ? say(step.note) : say(STATES[step.state]));
export function nowOf(run: RunView, say: Say) {
   if (run.state === 'done') return say({ vi: 'Đã xong', en: 'Done' });
   if (run.state === 'stopped') return say(run.note ?? { vi: 'Đã dừng', en: 'Stopped' });
   if (run.asks[0]) return say({ vi: `Cần bạn: ${run.asks[0].title.vi}`, en: `Needs you: ${run.asks[0].title.en}` });
   const step = busyOf(run);
   return `${say(step.name)}: ${doing(step, say)}`;
}

export function Chart({ tab, run, visible }: { tab: Tab; run: RunView; visible: boolean }) {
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
            {(state === 'run' || step.endedAt) && state !== 'skip' && state !== 'idle' && <Lasted step={step} moving={moving} />}
         </span>
      </button>
   );
}

// What the person decides. The answer carries the commit that was shown, so code that moved meanwhile makes it void (flow-runs.ts).
// VI: Điều người dùng quyết định. Câu trả lời mang theo commit đã hiện, nên code đổi trong lúc đó thì nó không có hiệu lực (flow-runs.ts).
export function Question({ run, ask }: { run: RunView; ask: Ask }) {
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

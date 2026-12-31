// The steps of a job in the thread of a PM's room (DTD-2429): one bot under the other on a thin line, what each does and where it stands.
// Steps that go on side by side are set in from the line, one that waits for other steps than those just above says which, and work that goes
// back is told below. A press on a step that has begun opens its session. The room before the PM keeps the drawing in FlowChart.tsx.
// VI: Các bước của một việc trong luồng ở phòng PM (DTD-2429): mỗi bot một dòng nối nhau bằng một dây mảnh, kèm việc nó làm và đang tới đâu.
// VI: Các bước chạy cùng lúc thì lùi vào so với dây, bước chờ những bước khác với các bước ngay phía trên thì ghi rõ chờ ai, còn việc bị trả lại
// VI: thì nói ở dưới. Bấm một bước đã bắt đầu thì mở phiên của nó. Phòng trước khi có PM vẫn dùng hình vẽ trong FlowChart.tsx.
import { UserRound } from 'lucide-react';
import { columns, type Words } from '../ai/flow';
import type { RunView } from '../ai/flow-runs';
import type { Tab } from '../ai/types';
import { STATES } from './flow-parts';
import { HINTS } from './flow-words';
import { showStep, useLogs } from './flows';
import { low, type JobNow } from './pm-room';
import { showProblem, useSay } from './store';
import { Bot } from './TeamBot';
import type { Member, Pose } from './team-room';
import { cn } from './ui';

type Step = RunView['steps'][number];
type State = Step['state'] | 'back';
const POSE: Partial<Record<State, Pose>> = { run: 'work', done: 'done', ask: 'ask', limit: 'ask', back: 'back', fail: 'bad' };
const TONE: Partial<Record<State, string>> = { run: 'text-agent-working', done: 'text-agent-done', ask: 'text-agent-question', limit: 'text-agent-question', back: 'text-agent-question', fail: 'text-agent-question' };
const LINE = 'pointer-events-none absolute left-4 rounded-sm';
const colour = (done: boolean) => (done ? 'bg-agent-done' : 'bg-foreground/14');

export function PmChart({ tab, run, job, steps }: { tab: Tab; run: RunView; job?: JobNow; steps: Member[] }) {
   const say = useSay();
   const log = useLogs((logs) => logs[run.id]);
   const nameOf = (id?: string): Words => run.steps.find((one) => one.id === id)?.name ?? { vi: 'bước trước', en: 'the step before' };
   const both = (ids: string[]) => say({ vi: ids.map((id) => nameOf(id).vi).join(', '), en: ids.map((id) => nameOf(id).en).join(', ') });
   // A check that sent the work back stands idle until it reads again. VI: Bước kiểm đã trả việc về thì ở trạng thái nghỉ cho tới khi đọc lại.
   const stateOf = ({ id, state }: Step): State => (state === 'idle' && run.links.some(({ a, active }) => a === id && active) ? 'back' : state);
   const doing = (step: Step, state: State) => {
      if (state === 'run' && job?.now?.step === step.id) return low(say(job.now.words));
      const report = state === 'back' && log?.findLast((one) => one.kind === 'report' && one.step === step.id);
      const said = report && 'text' in report && report.text?.trim().split('\n')[0];
      if (said) return said;
      if (step.note) return say(step.note);
      return step.kind === 'own' ? step.what : low(say(HINTS[step.kind]));
   };
   const cols = columns(run);
   return (
      <div data-pm-chart className="min-h-0 flex-1 overflow-y-auto px-4 pt-3.5 pb-4 [scrollbar-width:thin]">
         <ol className="m-0 list-none p-0">
            {cols.flatMap((ids, at) => ids.map((id, index) => {
               const step = run.steps.find((one) => one.id === id)!;
               const state = stateOf(step);
               const beside = ids.length > 1;
               const last = at === cols.length - 1;
               const waits = run.links.filter(({ kind, b }) => kind !== 'fail' && b === id).map(({ a }) => a);
               const above = cols[at - 1] ?? [];
               const after = waits.length === above.length && waits.every((one) => above.includes(one)) ? '' : say({ vi: `sau ${both(waits)} · `, en: `after ${both(waits)} · ` });
               const faint = state === 'idle' || state === 'skip';
               const inner = (
                  <>
                     <span className={cn('grid h-[30px] w-[34px] place-items-center', beside && 'self-start', faint && 'opacity-50')}>
                        {step.kind === 'gate' ? <span aria-hidden className="grid size-[26px] place-items-center rounded-lg bg-agent-question/14 text-agent-question"><UserRound className="size-3.5" /></span> : <Bot steps={steps} id={id} pose={POSE[state]} className="size-[30px]" />}
                     </span>
                     <span className="min-w-0">
                        <b className="block text-sm font-medium [overflow-wrap:anywhere]">{say(step.name)}</b>
                        <small className="line-clamp-2 text-[12.5px] text-muted-foreground [overflow-wrap:anywhere]">{after}{doing(step, state)}</small>
                     </span>
                     <span className={cn('text-xs', TONE[state] ?? 'text-muted-foreground')}>{state === 'idle' ? <span className="sr-only">{say(STATES.idle)}</span> : say(state === 'back' ? { vi: 'trả về', en: 'sent back' } : STATES[state])}</span>
                  </>
               );
               const row = 'grid w-full grid-cols-[34px_1fr_auto] items-center gap-x-3 text-left';
               return (
                  <li key={id} data-step={id} data-state={state} data-beside={beside || undefined} className={cn('relative pb-5', beside && 'pl-7')}>
                     {beside ? (
                        <>
                           <i aria-hidden className={cn(LINE, colour(false), 'w-0.5', !at && !index ? 'top-[15px]' : 'top-0', last && index === ids.length - 1 ? 'h-4' : 'bottom-0.5')} />
                           <i aria-hidden className={cn(LINE, colour(state === 'done'), 'top-[15px] h-0.5 w-2.5')} />
                        </>
                     ) : !last && <i aria-hidden className={cn(LINE, colour(state === 'done'), 'top-8 bottom-0.5 w-0.5')} />}
                     {step.chatId && step.worktreeId
                        ? <button type="button" title={say({ vi: 'Mở phiên của bot', en: 'Open the bot’s session' })} onClick={() => void showStep(tab, { chatId: step.chatId!, worktreeId: step.worktreeId!, agent: step.agent }, say(step.name)).catch(showProblem)} className={cn(row, 'relative rounded-lg hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring')}>{inner}</button>
                        : <div className={cn(row, 'relative')}>{inner}</div>}
                  </li>
               );
            }))}
         </ol>
         {/* `round` counts from one: the second round is the first return. VI: `round` đếm từ một: vòng hai là lần trả về đầu tiên. */}
         {run.links.filter(({ kind }) => kind === 'fail').map(({ id, a, b, to, round = 1, rounds = 3 }) => (
            <p key={id} data-round={round} className="m-0 mt-1.5 text-[13px] text-muted-foreground">
               {round > 1
                  ? say({ vi: `${nameOf(a).vi} đã trả về ${nameOf(to ?? b).vi} ${round - 1} lần. Đang ở vòng ${round}, tối đa ${rounds} vòng.`, en: `${nameOf(a).en} sent it back to ${nameOf(to ?? b).en} ${round === 2 ? 'once' : `${round - 1} times`}. This is round ${round} of at most ${rounds}.` })
                  : say({ vi: `${nameOf(a).vi} thấy chưa đạt thì trả về ${nameOf(b).vi}, tối đa ${rounds} vòng.`, en: `When ${nameOf(a).en} is not satisfied it goes back to ${nameOf(b).en}, ${rounds} rounds at most.` })}
            </p>
         ))}
      </div>
   );
}

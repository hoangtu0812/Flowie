// The jobs and the team of a room (flow-plan.ts), made from what the runs, the queue and the saved flows say. Nothing is kept here.
// VI: Các việc và đội của một phòng (flow-plan.ts), dựng từ các lần chạy, hàng chờ và quy trình đã lưu. Không giữ gì ở đây.
import { KINDS, nameOf, type Flow } from './flow';
import type { AgentId, ChatState } from './types';
import { accessFor, asksStill, roleOf, type Commands, type Job, type Role, type Team } from './flow-plan';
import type { Waiting } from './flow-rooms';
import type { RunView } from './flow-runs';
import { Problem } from './git';

const ENDED = 20;
const ORDER: Job['state'][] = ['ask', 'broken', 'run', 'paused', 'queue', 'done', 'stopped'];

function ofRun(run: RunView): Job {
   const at = run.steps.find(({ state }) => state === 'run' || state === 'limit') ?? run.steps.find(({ state }) => state === 'ask');
   const stuck = run.broken || (run.asks.length > 0 && run.asks.every(({ why, options }) => why === 'stuck' && options.some(({ id }) => id === 'again')));
   // Every step that stopped goes on by itself, so the job does not wait for the person. VI: Mọi bước đang dừng đều sẽ tự đi tiếp, nên việc không chờ người dùng.
   const alone = run.asks.length > 0 && run.asks.every(({ until }) => until) && run.steps.every((step) => step.state !== 'ask' || run.asks.some((ask) => ask.step === step.id));
   const state = run.endedAt ? (run.state === 'stopped' ? 'stopped' : 'done') : run.paused ? 'paused' : alone ? 'run' : stuck ? 'broken' : run.asks.length || run.steps.some((step) => step.state === 'ask') ? 'ask' : 'run';
   const own = run.asks.find(({ step }) => step === at?.id);
   return {
      id: run.id, task: run.task, state, flow: run.flow.name,
      ...(run.paused && { paused: run.paused }),
      steps: run.steps.map((step) => ({ id: step.id, role: roleOf(run, step), kind: step.kind, name: step.name, state: step.state, ...(step.question && !run.endedAt && { question: step.question.text.slice(0, 300), ...(step.question.card && { card: step.question.card }) }) })),
      ...(at && !run.endedAt && { now: { step: at.id, role: roleOf(run, at), words: own?.title ?? at.note ?? { vi: 'đang làm', en: 'at work' }, since: at.startedAt ?? run.startedAt, ...(at.quiet && { quiet: at.quiet }) } }),
      asks: run.asks, branch: run.branch, worktreeId: run.worktreeId,
      ...(run.goal && { goal: run.goal }), ...(run.mind && { mind: run.mind }), round: run.round, rounds: run.rounds,
      ...(!run.led && { lead: run.lead }),
      ...(run.pull && { pull: run.pull }), ...(run.here && { here: run.here }), ...(run.overlaps && { overlaps: run.overlaps }),
      startedAt: run.startedAt, ...(run.endedAt && { endedAt: run.endedAt }),
   };
}

function ofWaiting({ id, given, problem, starting }: Waiting & { starting?: true }, index: number): Job {
   const [flow, task] = [given.flow as Flow, given.task as Job['task']];
   const after = given.agreed?.plan.after;
   return {
      id, task, state: 'queue', place: index + 1, flow: flow.name,
      ...(after && { after }), ...(problem && { problem }), ...(starting && { starting }),
      steps: flow.steps.map((step) => ({ id: step.id, role: roleOf(flow, step), kind: step.kind, name: nameOf(step), state: 'idle' as const })),
      asks: [],
   };
}

// What needs the person first, then what goes on, the queue, and the newest that ended. VI: Việc cần người dùng đứng đầu, rồi tới việc đang chạy, hàng chờ, và những việc vừa kết thúc.
export function jobsOf(runs: RunView[], waiting: Parameters<typeof ofWaiting>[0][]): Job[] {
   const all = runs.map(ofRun);
   const open = all.filter(({ endedAt }) => !endedAt).toSorted((one, other) => ORDER.indexOf(one.state) - ORDER.indexOf(other.state) || one.startedAt! - other.startedAt!);
   return [...open, ...waiting.map(ofWaiting), ...all.filter(({ endedAt }) => endedAt).toSorted((one, other) => other.endedAt! - one.endedAt!).slice(0, ENDED)];
}

const mainFirst = (flows: Flow[]) => flows.toSorted((one, other) => Number(!!other.main) - Number(!!one.main));
// One bot works in several flows, which may each name its step otherwise ("Code", "Code 1"): all take the name it has in the team, the one of the
// main flow. Plans, jobs and what is said of them are made from these, so the room calls it by one name. Gates are the person's and keep theirs.
// VI: Một bot làm ở nhiều quy trình, mỗi nơi có thể đặt tên bước một kiểu ("Code", "Code 1"): tất cả lấy tên của nó trong đội, tức tên ở quy trình
// VI: chính. Kế hoạch, việc và những câu nói về chúng đều dựng từ đây, nên phòng chỉ gọi nó bằng một tên. Chốt là của người dùng nên giữ tên riêng.
export function oneName(flows: Flow[]): Flow[] {
   const names = new Map<string, string>();
   for (const flow of mainFirst(flows)) for (const step of flow.steps) if (!names.has(roleOf(flow, step))) names.set(roleOf(flow, step), step.name);
   return flows.map((flow) => ({ ...flow, steps: flow.steps.map((step) => (step.kind === 'in' || step.kind === 'gate' ? step : { ...step, name: names.get(roleOf(flow, step))! })) }));
}

// The model the chat of a PM said it runs, by the name the agent gives it. Nothing is guessed: not before the chat said so, and not of another agent.
// VI: Model mà chat của PM đã báo là đang chạy, theo tên agent gọi. Không đoán gì: không có khi chat chưa báo, hoặc khi đó là của agent khác.
export function modelSaid(chat: Pick<ChatState, 'agent' | 'model' | 'models' | 'runs' | 'named'> | undefined, agent: AgentId): string | undefined {
   if (chat?.agent !== agent) return undefined;
   const id = chat.named ?? (chat.model === 'default' ? chat.runs : undefined);
   return id && (chat.models.find(({ value }) => value === id)?.label ?? id);
}

// Every bot the flows of the project know, once each, as it would work now. VI: Mọi bot mà các quy trình của dự án có, mỗi bot một lần, đúng như nó sẽ làm việc lúc này.
export function teamOf(flows: Flow[], jobs: Job[], { team, commands }: { team: Team; commands?: Commands }): Role[] {
   const roles = new Map<string, Role>();
   for (const flow of mainFirst(flows)) {
      for (const step of flow.steps) {
         const id = roleOf(flow, step);
         if (step.kind === 'in' || step.kind === 'gate' || roles.has(id)) continue;
         const set = Object.hasOwn(team, id) ? team[id] : undefined;
         const agent = set?.agent ?? step.agent;
         // A model belongs to its agent. VI: Model đi theo agent của nó.
         const model = set?.model ?? (agent === step.agent ? step.model : undefined);
         roles.set(id, {
            id, kind: step.kind, name: nameOf(step), icon: step.icon ?? KINDS[step.kind].icon, what: step.what, agent, ...(model && { model }),
            access: accessFor(step.kind, agent, set, commands), ...(set && { set }), ...(asksStill(step.kind, agent, set, commands) && { asks: true as const }),
            jobs: jobs.filter((job) => !job.endedAt && job.steps.some((one) => one.role === id && ['run', 'limit', 'ask'].includes(one.state))).map((job) => job.id),
         });
      }
   }
   return [...roles.values()];
}

// The job a PM names: by the id of its task, where one that goes on comes before one that ended, or by its own id. VI: Việc mà PM gọi tên: theo mã task, việc đang dở đứng trước việc đã xong, hoặc theo mã của chính nó.
export function jobNamed(jobs: Job[], named: unknown): Job {
   const name = String(named ?? '').trim().toLowerCase();
   const job = name && (jobs.find(({ id }) => id === name) ?? jobs.find(({ task }) => task.identifier?.toLowerCase() === name));
   if (!job) throw new Problem('Không có việc này trong phòng.', `There is no such job in this room${jobs.length ? `. There are: ${jobs.slice(0, 20).map(({ id, task }) => task.identifier ?? id).join(', ')}` : ', and no other either'}.`);
   return job;
}

// What the phone reads out of the runs of a flow (DTD-2284), free of React Native so scripts/check-flow.mjs can test it in Node: which runs a
// project shows, which step one is at, what waits for the person, and the lines of the chart as straight pieces a View can draw.
// VI: Những gì điện thoại đọc ra từ các lần chạy quy trình (DTD-2284), không phụ thuộc React Native để scripts/check-flow.mjs kiểm thử được bằng
// VI: Node: dự án hiện những lần chạy nào, một lần chạy đang ở bước nào, điều gì chờ người dùng, và dây của sơ đồ thành các đoạn thẳng để View vẽ.
import type { HomeView, NeedItem, PhoneFlowAsk, PhoneFlowRun, PhoneFlowState, PhoneFlowStep } from './protocol';
import { language, t, w } from './words.ts';

// `DESK` of places.ts, which itself reads this file. VI: `DESK` của places.ts, nơi có đọc file này.
const SHARED = 'desk';
export const say = (words: { vi: string; en: string }) => words[language()];
export const STEP_STATES: Record<PhoneFlowState, string> = { idle: w('Not its turn yet'), run: w('Working'), ask: w('Needs you'), done: w('Done'), fail: w('Not good enough'), skip: w('Passed over'), limit: w('Out of usage') };

const repoOf = (worktreeId: string) => worktreeId.split('::')[0];
// A step that goes on by itself calls nobody. VI: Bước tự đi tiếp thì không gọi ai.
export const callsYou = ({ asks }: PhoneFlowRun) => asks.some(({ until }) => !until);
// The runs of a project, or all on the shared desk, as Desktop lists them: those that go on first, of these the ones that need the person.
// VI: Các lần chạy của một dự án, hoặc tất cả ở Bàn chung, theo thứ tự như Desktop: lần còn chạy đứng trước, trong đó lần cần người dùng đứng đầu.
const order = (one: PhoneFlowRun, other: PhoneFlowRun) => Number(!!one.endedAt) - Number(!!other.endedAt) || Number(callsYou(other)) - Number(callsYou(one)) || other.startedAt - one.startedAt;
export const runsAt = (runs: PhoneFlowRun[], worktreeId: string) => runs.filter((run) => worktreeId === SHARED || repoOf(run.worktreeId) === repoOf(worktreeId)).sort(order);

// A run that stands still because a step of it could not go on, which the computer sends as one still running. A check that is not satisfied
// sends the work back at once or asks, so a failed step beside none at work is one that broke; the lead's own step may be at work all the while.
// VI: Một lần chạy đứng yên vì có bước không làm tiếp được, mà máy tính vẫn gửi như đang chạy. Bước kiểm chưa đạt thì trả việc lại ngay hoặc hỏi, nên
// VI: bước lỗi mà không có bước nào đang làm là bước bị hỏng; riêng bước của trưởng nhóm có thể vẫn đang làm trong suốt thời gian đó.
export const isBroken = ({ state, waiting, steps }: PhoneFlowRun) =>
   state === 'run' && !waiting && steps.some((step) => step.state === 'fail') && !steps.some((step) => step.kind !== 'in' && ['run', 'ask', 'limit'].includes(step.state));

// The step a run is at: one that needs the person, one that broke, one at work, or the last that ended.
// VI: Bước mà lần chạy đang ở: bước cần người dùng, bước bị hỏng, bước đang làm, hoặc bước kết thúc sau cùng.
export function busyOf(run: PhoneFlowRun): PhoneFlowStep | undefined {
   const { steps, asks } = run;
   return steps.find(({ id }) => id === asks[0]?.step) ?? steps.find(({ state }) => state === (isBroken(run) ? 'fail' : 'ask')) ?? steps.filter(({ state }) => state === 'run').at(-1) ?? [...steps].sort((one, other) => (other.endedAt ?? 0) - (one.endedAt ?? 0))[0];
}
export const doing = ({ note, state }: PhoneFlowStep) => (note ? say(note) : t(STEP_STATES[state]));
export function nowOf(run: PhoneFlowRun) {
   if (run.state === 'done') return t('Done');
   if (run.state === 'stopped') return run.note ? say(run.note) : t('Stopped');
   if (run.asks[0]) return say(run.asks[0].title);
   const step = busyOf(run);
   return step ? `${say(step.name)}: ${doing(step)}` : '';
}
export const taskName = ({ task }: PhoneFlowRun) => [task.identifier, task.title].filter(Boolean).join(' · ');

// What the runs of a computer wait for, as requests of the first screen. VI: Những gì các lần chạy của một máy đang chờ, thành yêu cầu trên màn đầu.
export const flowNeeds = ({ flows, worktrees }: Pick<HomeView, 'flows' | 'worktrees'>): NeedItem[] =>
   (flows?.runs ?? []).flatMap((run) =>
      run.asks.filter(({ until }) => !until).map((ask): NeedItem => ({ kind: 'flow', runId: run.id, askId: ask.id, worktreeId: run.worktreeId, worktree: worktrees.find(({ id }) => id === run.worktreeId)?.repo ?? '', task: taskName(run), detail: ask.title, at: ask.at }))
   );

// The runs each desk shows on the first screen: those of its worktree, for a day after their end. One whose worktree has no desk stands on
// the first desk of its project, or on the shared desk, and never nowhere.
// VI: Các lần chạy mỗi bàn hiện trên màn đầu: của worktree đó, tới một ngày sau khi kết thúc. Lần chạy mà worktree không có bàn thì đứng ở bàn
// VI: đầu tiên của dự án, hoặc ở Bàn chung, và không bao giờ mất dạng.
const DAY = 86_400_000;
export function runsByDesk(runs: PhoneFlowRun[] = [], desks: { id: string; repos?: { id: string }[] }[], now: number) {
   const found = new Map<string, PhoneFlowRun[]>();
   for (const run of runs) {
      if (run.endedAt && now - run.endedAt > DAY) continue;
      const repo = repoOf(run.worktreeId);
      const desk = desks.find(({ id }) => id === run.worktreeId) ?? desks.find(({ id, repos }) => repoOf(id) === repo || repos?.some((one) => one.id === repo)) ?? desks.find(({ id }) => id === SHARED) ?? desks[0];
      if (desk) found.set(desk.id, [...(found.get(desk.id) ?? []), run]);
   }
   for (const list of found.values()) list.sort(order);
   return found;
}

// The answers that let a deploy or a pull request go are asked once more. VI: Câu trả lời cho deploy hay pull request đi thì được hỏi lại một lần nữa.
export const asksAgain = (ask: PhoneFlowAsk, option: string) => !!ask.deploy && option !== 'back' && option !== 'stop';

// An answer the computer lets no phone give: the yes to a deploy, while that is turned off there. A computer from before says nothing and
// takes it. VI: Câu trả lời mà máy tính không nhận từ điện thoại: lời đồng ý deploy, khi việc đó bị tắt ở máy tính. Máy tính bản trước không nói gì và vẫn nhận.
export const barred = (ask: PhoneFlowAsk, option: string, deploy?: boolean) => deploy === false && !!ask.deploy && option === 'yes';

// "KV-12: cancel an order" names a task and says it; words alone are a task without a name. VI: "KV-12: huỷ đơn hàng" vừa có mã vừa có việc; chỉ có chữ thì là việc không có mã.
const GIVEN = /^\s*([A-Za-z][A-Za-z0-9]*(?:-[A-Za-z]+)*-\d+)\s*:?\s*/;
export function taskFrom(text: string) {
   const identifier = GIVEN.exec(text)?.[1]?.toUpperCase();
   return { ...(identifier && { identifier }), title: text.replace(GIVEN, '').trim() };
}

// ---- The lines of the chart. VI: Dây của sơ đồ.
type Point = { x: number; y: number };
const mix = (one: number, other: number, share: number) => one + (other - one) * share;
// A path of flow-layout.ts (M, L, H, V, C, Q, all from the corner) as the points a line goes through. A curve is cut fine enough that its
// corners are not seen at this size. VI: Một path của flow-layout.ts (M, L, H, V, C, Q, toạ độ tuyệt đối) thành các điểm mà dây đi qua. Đường cong được
// VI: chia đủ nhỏ để không thấy góc gãy ở cỡ này.
export function pointsOf(d: string): Point[] {
   const points: Point[] = [];
   for (const [, command, rest] of d.matchAll(/([MLHVCQ])([^MLHVCQ]*)/g)) {
      const n = (rest.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      const from = points.at(-1) ?? { x: 0, y: 0 };
      if (command === 'H') points.push({ x: n[0], y: from.y });
      else if (command === 'V') points.push({ x: from.x, y: n[0] });
      else if (command === 'M' || command === 'L') points.push({ x: n[0], y: n[1] });
      else {
         // A quadratic curve is a cubic one with both handles two thirds of the way to its own. VI: Đường bậc hai là đường bậc ba có hai điểm kéo nằm ở hai phần ba đường tới điểm kéo của nó.
         const [a, b, c, e, x, y] = command === 'C' ? n : [mix(from.x, n[0], 2 / 3), mix(from.y, n[1], 2 / 3), mix(n[2], n[0], 2 / 3), mix(n[3], n[1], 2 / 3), n[2], n[3]];
         const straight = from.x === a && a === c && c === x;
         const cuts = straight ? 1 : Math.min(14, Math.max(4, Math.ceil((Math.hypot(a - from.x, b - from.y) + Math.hypot(c - a, e - b) + Math.hypot(x - c, y - e)) / 9)));
         for (let cut = 1; cut <= cuts; cut += 1) {
            const s = cut / cuts;
            const at = (p: number, q: number, r: number, z: number) => mix(mix(mix(p, q, s), mix(q, r, s), s), mix(mix(q, r, s), mix(r, z, s), s), s);
            points.push({ x: at(from.x, a, c, x), y: at(from.y, b, e, y) });
         }
      }
   }
   return points;
}
// The straight pieces between the points, each with how much of the line lies before it, so dashes go on from one to the next.
// VI: Các đoạn thẳng giữa những điểm đó, mỗi đoạn kèm phần dây đã đi trước nó, để nét đứt nối tiếp từ đoạn này sang đoạn sau.
export function piecesOf(d: string) {
   const points = pointsOf(d);
   let past = 0;
   return points.slice(1).flatMap((to, index) => {
      const from = points[index];
      const long = Math.hypot(to.x - from.x, to.y - from.y);
      if (long < 0.01) return [];
      const piece = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, long, turn: Math.atan2(to.y - from.y, to.x - from.x), past };
      past += long;
      return [piece];
   });
}

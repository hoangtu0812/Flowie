// The room of a project's PM for a phone (DTD-2431): what it gets, what it may do there, and what stays with the computer. Whether a message is a
// yes is judged in ai/flow-pm.ts, for a phone as for the window.
// VI: Phòng của PM dự án cho điện thoại (DTD-2431): nó nhận gì, được làm gì ở đó, và điều gì chỉ máy tính làm được. Một tin có phải lời đồng ý
// VI: không thì ai/flow-pm.ts xét, với điện thoại cũng như với cửa sổ.
import type { FlowPm } from '../ai/flow-pm';
import { needsChoice, type Commands, type Job, type Plan, type PmRoom, type RoomLine } from '../ai/flow-plan';
import type { Answering, RunView } from '../ai/flow-runs';
import { Problem } from '../ai/git';
import { folderOf, unplaced } from './flows';
import type { PhoneJob, PhonePlan, PhoneRoom, PhoneRoomLine } from './protocol';
import { newest } from './server';

const MOST_LINES = 200;

const phonePlan = ({ id, rev, hash, at, task, goal, flow, steps, after }: Plan, commands?: Commands): PhonePlan => ({
   id, rev, hash, at, task, goal, flow, ...(after && { after }), ...(needsChoice(steps, commands) && { choose: true }),
   steps: steps.map(({ id, kind, name, agent, access, brief, skip }) => ({ id, kind, name, agent, access, brief, ...(skip && { skip: true }) })),
});
const phoneJob = ({ flow: _flow, ...job }: Job): PhoneJob => job;

export const phoneRooms = (rooms: PmRoom[]): PhoneRoom[] =>
   rooms.map(({ desk, pm: { chatId: _chat, other: _other, ...pm }, most, commands, team, plans, jobs }) =>
      unplaced({ desk, pm, most, team, plans: plans.map((plan) => phonePlan(plan, commands)), jobs: jobs.map(phoneJob) }, [desk, ...jobs.map(({ worktreeId }) => worktreeId)].map(folderOf)));

// A phone that opens the room gets its end; what it reads on from there is whole. VI: Điện thoại mở phòng thì nhận phần cuối; phần đọc tiếp từ đó thì trọn vẹn.
export const phoneLines = (lines: RoomLine[], after: number, desk: string, jobs: Job[] = []): PhoneRoomLine[] =>
   newest(unplaced((after ? lines : lines.slice(-MOST_LINES)).map((line): PhoneRoomLine => (line.kind === 'plan' ? { ...line, plan: phonePlan(line.plan) } : line)), [desk, ...jobs.map(({ worktreeId }) => worktreeId)].map(folderOf)));

export type RoomHost = {
   pm: Pick<FlowPm, 'open' | 'send' | 'agree' | 'drop' | 'log'>;
   // The room of a place, or a refusal. VI: Phòng của một nơi, hoặc lời từ chối.
   roomAt(desk: unknown): string;
   jobsAt(desk: string): Job[];
   onJob(desk: string, job: string, what: 'pause' | 'resume'): Promise<void>;
};
// Reading a room makes no chat. What the phone does there opens it first, as the window does on each visit: the PM takes nothing in a daemon in
// which its room was not opened. VI: Đọc một phòng thì không tạo chat. Việc điện thoại làm ở đó thì mở phòng trước, như cửa sổ làm mỗi lần vào: PM không nhận gì
// VI: trong một daemon mà phòng của nó chưa được mở.
export const roomCalls = ({ pm, roomAt, jobsAt, onJob }: RoomHost): Record<string, (args: unknown[], by: Answering) => Promise<unknown>> => ({
   'mobile.room': async ([desk, after]) => {
      const [room, from] = [roomAt(desk), Number(after) || 0];
      return phoneLines(await pm.log(room, from), from, room, jobsAt(room));
   },
   'mobile.tellPm': async ([desk, text, shown], by) => {
      const room = roomAt(desk);
      await pm.open(room);
      await pm.send(room, typeof text === 'string' ? text.slice(0, 100_000) : '', [], shown, by);
   },
   'mobile.agreePlan': async ([desk, shown], by) => {
      const room = roomAt(desk);
      await pm.open(room);
      await pm.agree(room, shown, undefined, by);
   },
   'mobile.dropPlan': async ([desk, plan]) => {
      const room = roomAt(desk);
      await pm.open(room);
      await pm.drop(room, String(plan));
   },
   'mobile.pauseJob': ([desk, job]) => onJob(roomAt(desk), String(job), 'pause'),
   'mobile.resumeJob': ([desk, job]) => onJob(roomAt(desk), String(job), 'resume'),
});

// What the other calls of a phone may not do to a job of the PM: merge it, or give one of its bots, or the PM itself, another access, agent or model. An answer
// that allows more than the one command is such an access too. A run led by a chat of its own stays as it was before the PM.
// VI: Điều mà các lệnh khác của điện thoại không được làm với một việc của PM: gộp nó, hay cho bot của nó, hoặc chính PM, quyền, agent hoặc model khác. Câu trả lời cho phép
// VI: nhiều hơn đúng một lệnh cũng là một quyền như vậy. Lần chạy do một chat riêng dẫn thì vẫn như trước khi có PM.
export function keptToComputer(method: string, args: unknown[], runs: RunView[], isPm: (chatId: string) => boolean) {
   const led = runs.filter((run) => run.led && !run.endedAt);
   const bot = led.some(({ steps }) => steps.some(({ chatId }) => chatId && chatId === args[0]));
   if (method === 'mobile.mergePr' && led.some(({ worktreeId, steps }) => worktreeId === args[0] || steps.some((step) => step.worktreeId === args[0]))) {
      throw new Problem('Việc này do PM dẫn, nên chỉ gộp được bằng nút trên máy tính.', 'The PM leads this job, so it is merged only with the button on the computer.');
   }
   if (method === 'chat.configure' && isPm(String(args[0]))) throw new Problem('Chỉ đổi được agent và model của PM trên máy tính.', 'The agent and model of the PM are changed only on the computer.');
   if (method === 'chat.configure' && bot) throw new Problem('Bot này đang làm việc cho PM. Chỉ đổi được quyền, agent và model của nó trên máy tính.', 'This bot works for the PM. Its access, agent and model are changed only on the computer.');
   if (method === 'chat.answer' && bot && (args[2] as { decision?: unknown } | undefined)?.decision === 'allow-session') throw new Problem('Từ điện thoại chỉ cho bot của PM chạy từng lệnh một.', 'From a phone a bot of the PM is allowed one command at a time.');
}

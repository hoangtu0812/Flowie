// The room of a project's PM for a phone (DTD-2431): what it gets, what it may do there, and what stays with the computer. Whether a message is a
// yes is judged in ai/flow-pm.ts, for a phone as for the window.
// VI: Phòng của PM dự án cho điện thoại (DTD-2431): nó nhận gì, được làm gì ở đó, và điều gì chỉ máy tính làm được. Một tin có phải lời đồng ý
// VI: không thì ai/flow-pm.ts xét, với điện thoại cũng như với cửa sổ.
import type { FlowEntry } from '../ai/flow-log';
import type { FlowPm } from '../ai/flow-pm';
import { asWords, needsChoice, type Commands, type Job, type Plan, type PmRoom, type RoomLine } from '../ai/flow-plan';
import type { Answering, RunView } from '../ai/flow-runs';
import { Problem } from '../ai/git';
import { HIDDEN, piecesOf } from '../ai/secrets';
import { folderOf, unplaced } from './flows';
import type { PhoneJob, PhoneJobLine, PhonePlan, PhoneRoom, PhoneRoomLine } from './protocol';
import { newest } from './server';

const MOST_LINES = 200;

const phonePlan = ({ id, rev, hash, at, task, goal, todo, mind, newTask, flow, steps, after }: Plan, commands?: Commands): PhonePlan => ({
   id, rev, hash, at, task, goal, ...(todo && { todo }), ...(mind && { mind }), ...(newTask && { newTask }), flow, ...(after && { after }), ...(needsChoice(steps, commands) && { choose: true }),
   steps: steps.map(({ id, kind, name, agent, access, brief, skip }) => ({ id, kind, name, agent, access, brief, ...(skip && { skip: true }) })),
});
const phoneJob = ({ flow: _flow, ...job }: Job): PhoneJob => job;

// What the PM and the bots wrote may quote a file or a command, here as in the lines. VI: Chữ của PM và của các bot có thể trích file hay lệnh, ở đây cũng như trong các dòng.
export const phoneRooms = (rooms: PmRoom[]): PhoneRoom[] =>
   rooms.map(({ desk, pm: { chatId: _chat, other: _other, ...pm }, most, commands, team, plans, jobs }) =>
      fit({ desk, pm, most, team, plans: plans.map((plan) => phonePlan(plan, commands)), jobs: jobs.map(phoneJob) }, desk, jobs));

// A phone that opens the room gets its end; what it reads on from there is whole. VI: Điện thoại mở phòng thì nhận phần cuối; phần đọc tiếp từ đó thì trọn vẹn.
export const phoneLines = (lines: RoomLine[], after: number, desk: string, jobs: Job[] = []): PhoneRoomLine[] =>
   newest(fit((after ? lines : lines.slice(-MOST_LINES)).map((line): PhoneRoomLine => (line.kind === 'plan' ? { ...line, plan: phonePlan(line.plan) } : line.kind === 'back' || line.kind === 'task' || line.kind === 'choices' ? { kind: 'note', n: line.n, at: line.at, job: line.job, words: asWords(line), ...(line.kind === 'choices' && { choices: { card: line.card, by: line.by, text: line.text, options: line.options } }) } : line)), desk, jobs));

// What was said in a job. Bots quote output of commands and files there, so what looks like a key is hidden first, then the folders of this computer
// go, and only then is a long text cut: a cut before that could leave half a key, or half a folder that no longer looks like one. A line never fails
// for its length: one over the limit ends in "…".
// VI: Những gì đã nói trong một việc. Bot trích kết quả lệnh và nội dung file ở đó, nên chỗ giống khoá được che trước, rồi bỏ thư mục của máy này, sau
// VI: đó mới cắt chữ dài: cắt sớm hơn có thể để lại nửa khoá, hoặc nửa thư mục không còn nhận ra được. Một dòng không bao giờ hỏng vì dài: dòng quá giới
// VI: hạn kết thúc bằng "…".
const MOST_TEXT = 20_000;
function eachText<T>(value: T, change: (text: string) => string): T {
   if (typeof value === 'string') return change(value) as T;
   if (Array.isArray(value)) return value.map((item) => eachText(item, change)) as T;
   return value && typeof value === 'object' ? (Object.fromEntries(Object.entries(value).map(([name, item]) => [name, eachText(item, change)])) as T) : value;
}
const withoutKeys = (text: string) => piecesOf(text, [], HIDDEN.en).map((piece) => piece.text).join('');
const cut = (text: string) => (text.length > MOST_TEXT ? `${text.slice(0, MOST_TEXT)}…` : text);
const fit = <T>(value: T, desk: string, jobs: Job[]): T => eachText(unplaced(eachText(value, withoutKeys), [desk, ...jobs.map(({ worktreeId }) => worktreeId)].map(folderOf)), cut);
export const phoneTalk = (lines: FlowEntry[], after: number, desk: string, jobs: Job[] = []): PhoneJobLine[] => {
   const kept = after ? lines : lines.slice(-MOST_LINES);
   // The first line names the bots, without which none of the others can be read. VI: Dòng đầu nêu tên các bot, thiếu nó thì không đọc được dòng nào khác.
   const first = after || kept[0] === lines[0] ? [] : lines.filter(({ kind }) => kind === 'start').slice(0, 1);
   return newest(fit([...first, ...kept], desk, jobs));
};

export type RoomHost = {
   pm: Pick<FlowPm, 'open' | 'send' | 'agree' | 'drop' | 'log'>;
   // The room of a place, or a refusal. VI: Phòng của một nơi, hoặc lời từ chối.
   roomAt(desk: unknown): string;
   jobsAt(desk: string): Job[];
   // The log of a run, once the runs are read. VI: Nhật ký của một lần chạy, sau khi các lần chạy đã được đọc.
   logOf(job: string, after: number): Promise<FlowEntry[]>;
   onJob(desk: string, job: string, what: 'pause' | 'resume'): Promise<void>;
};
// Reading a room makes no chat. What the phone does there opens it first, as the window does on each visit: the PM takes nothing in a daemon in
// which its room was not opened. VI: Đọc một phòng thì không tạo chat. Việc điện thoại làm ở đó thì mở phòng trước, như cửa sổ làm mỗi lần vào: PM không nhận gì
// VI: trong một daemon mà phòng của nó chưa được mở.
export const roomCalls = ({ pm, roomAt, jobsAt, logOf, onJob }: RoomHost): Record<string, (args: unknown[], by: Answering) => Promise<unknown>> => ({
   'mobile.room': async ([desk, after]) => {
      const [room, from] = [roomAt(desk), Number(after) || 0];
      return phoneLines(await pm.log(room, from), from, room, jobsAt(room));
   },
   // Looked up after the wait, as a daemon that has just begun knows no job yet. A job of another project is none here.
   // VI: Tra sau khi chờ, vì daemon vừa khởi động chưa biết việc nào. Việc của dự án khác thì ở đây coi như không có.
   'mobile.job': async ([desk, job, after]) => {
      const [room, id, from] = [roomAt(desk), String(job), Number(after) || 0];
      const lines = await logOf(id, from);
      const jobs = jobsAt(room);
      if (!jobs.some((one) => one.id === id)) throw new Problem('Không có việc này.', 'There is no such job.');
      return phoneTalk(lines, from, room, jobs);
   },
   'mobile.tellPm': async ([desk, text, shown, commands], by) => {
      const room = roomAt(desk);
      await pm.open(room);
      await pm.send(room, typeof text === 'string' ? text.slice(0, 100_000) : '', [], shown, commands, by);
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

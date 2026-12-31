// The rooms of the projects' PMs (DTD-2429) as the daemon tells them, and what the window makes of one: which lines of its journal are drawn,
// which card is still open, and where a job stands. Every number and state comes from the app's own data, never from words an agent wrote.
// VI: Phòng PM của các dự án (DTD-2429) theo lời daemon, và những gì cửa sổ dựng từ đó: dòng nhật ký nào được vẽ, thẻ nào còn mở, một việc đang
// VI: ở đâu. Mọi con số và trạng thái lấy từ dữ liệu của chính app, không bao giờ từ lời agent viết.
import { create } from 'zustand';
import { MERGE, type Words } from '../ai/flow';
import type { Job, Plan, PlanShown, PmRoom, RoomLine } from '../ai/flow-plan';
import type { AgentId, ChatRecord } from '../ai/types';
import { api } from './api';

// `rooms` is undefined until the daemon answered once; a daemon without PM rooms leaves it empty and the older room is shown. `words`: what
// the person has not sent, by desk, so a task given elsewhere can be put there. `call` asks a desk's room to come up with its box in focus. `asking`: the chats
// whose requests a room on the screen shows, by desk, so the corner does not show them again (ReplyCard.tsx).
// VI: `rooms` là undefined tới khi daemon trả lời lần đầu; daemon chưa có phòng PM thì để trống và phòng cũ được hiện. `words`: chữ chưa gửi theo
// VI: từng bàn, để task được giao ở nơi khác đặt vào đó. `call` yêu cầu phòng của một bàn hiện lên với ô nhập được chọn. `asking`: các chat
// VI: có yêu cầu đang hiện trong một phòng trên màn hình, theo từng bàn, để góc không hiện lại chúng (ReplyCard.tsx).
type Pm = { rooms?: PmRoom[]; lines: Record<string, RoomLine[] | undefined>; words: Record<string, string | undefined>; call?: string; asking: Record<string, string[]> };
export const usePm = create<Pm>(() => ({ lines: {}, words: {}, asking: {} }));

let asked = 0;
export function refreshRooms(): Promise<void> {
   const at = ++asked;
   // Only the newest question counts, and one that failed takes away nothing that is shown.
   // VI: Chỉ câu hỏi mới nhất được tính, và câu hỏi bị lỗi không lấy đi thứ đang hiện.
   return api.pm.rooms().then(
      (rooms) => void (at === asked && usePm.setState({ rooms })),
      () => void (at === asked && usePm.setState(({ rooms }) => ({ rooms: rooms ?? [] })))
   );
}

// The PM takes nothing before its room was opened in the daemon that runs now; that it has a chat says nothing of it, since the chat outlives the
// daemon. Each visit opens it, and what is sent waits for the newest opening, or makes one when there is none.
// VI: PM chưa nhận gì khi phòng chưa được mở trong daemon đang chạy; việc nó có chat không nói lên điều đó, vì chat còn lại sau khi daemon tắt. Mỗi
// VI: lần vào phòng là một lần mở, và những gì gửi đi chờ lần mở mới nhất, hoặc tự mở khi chưa có lần nào.
const openings = new Map<string, Promise<void>>();
export function enter(desk: string): Promise<void> {
   const at = api.pm.open(desk).then(refreshRooms);
   openings.set(desk, at);
   at.catch(() => openings.get(desk) === at && openings.delete(desk));
   return at;
}
export const opened = (desk: string) => openings.get(desk) ?? enter(desk);
// Another daemon runs now. VI: Một daemon khác đang chạy.
export const forgetOpened = () => openings.clear();

// Read on from the last line known, one reading at a time, so no line is there twice. VI: Đọc tiếp từ dòng cuối đã biết, mỗi lúc một lần đọc, để không dòng nào có hai lần.
const reading = new Map<string, Promise<void>>();
export function readLines(desk: string): Promise<void> {
   const next = (reading.get(desk) ?? Promise.resolve()).then(async () => {
      const had = usePm.getState().lines[desk];
      const more = await api.pm.log(desk, had?.at(-1)?.n ?? 0);
      if (more.length || !had) usePm.setState(({ lines }) => ({ lines: { ...lines, [desk]: [...(had ?? []), ...more] } }));
      // Without its journal the room still shows what is open; the next change reads again. VI: Không có nhật ký thì phòng vẫn hiện những gì còn mở; thay đổi kế tiếp sẽ đọc lại.
   }).catch(() => usePm.setState(({ lines }) => ({ lines: { ...lines, [desk]: lines[desk] ?? [] } })));
   reading.set(desk, next);
   return next;
}

export const setWords = (desk: string, text: string) => usePm.setState(({ words }) => ({ words: { ...words, [desk]: text } }));
// A task from elsewhere joins what is typed already; nothing is sent. VI: Task từ nơi khác nối vào phần đã gõ; không gì được gửi đi.
export const withTask = (typed: string, task?: { identifier?: string; title: string }) => [typed.trimEnd(), task && [task.identifier, task.title].filter(Boolean).join(': ')].filter(Boolean).join('\n');

// A bot of a job that stands still in its own chat until the person lets it run a command, or answers it. The daemon says only that the job runs;
// the request comes from the chat itself, and only the person answers it. `words`: what it asks, for the strip.
// VI: Một bot của một việc đang đứng yên trong chat của nó tới khi người dùng cho chạy lệnh, hoặc trả lời. Daemon chỉ nói việc đang chạy; yêu cầu lấy
// VI: từ chính chat đó, và chỉ người dùng trả lời được. `words`: nó hỏi gì, để hiện trên dải việc.
export type BotAsk = { job: string; step: string; chatId: string; agent: AgentId; root?: string; approval: Extract<ChatRecord, { kind: 'approval' }>; words: Words };
export type JobNow = Job & { waits?: BotAsk[] };
export type RoomNow = Omit<PmRoom, 'jobs'> & { jobs: JobNow[] };
export function withBots(room: PmRoom, asks: BotAsk[]): RoomNow {
   if (!asks.length) return room;
   const jobs = room.jobs.map((job): JobNow => {
      const waits = asks.filter((one) => one.job === job.id);
      return waits.length ? { ...job, waits, steps: job.steps.map((step) => (waits.some((one) => one.step === step.id) ? { ...step, state: 'ask' } : step)) } : job;
   });
   // What needs the person stays first. VI: Việc cần người dùng vẫn đứng đầu.
   return { ...room, jobs: jobs.toSorted((one, other) => Number(needsYou(other)) - Number(needsYou(one))) };
}

export const liveIn = ({ jobs }: RoomNow) => jobs.filter(({ state }) => state !== 'done' && state !== 'stopped');
export const needsYou = ({ state, waits }: JobNow) => state === 'ask' || state === 'broken' || !!waits;
// How many jobs there are, how many of them really run, and how many wait for the person. VI: Có bao nhiêu việc, bao nhiêu việc đang chạy thật, và bao nhiêu việc chờ người dùng.
export function tallyOf(rooms: RoomNow[]) {
   const live = rooms.flatMap(liveIn);
   return { all: live.length, run: live.filter((job) => job.state === 'run' && !job.waits).length, wait: live.filter(needsYou).length };
}
// What is zero is left out. VI: Phần nào bằng không thì bỏ.
export function countsOf(...rooms: RoomNow[]): Words {
   const { all, run, wait } = tallyOf(rooms);
   if (!all) return { vi: 'đang rảnh', en: 'free' };
   return {
      vi: [`${all} việc`, run && `${run} đang chạy`, wait && `${wait} chờ bạn`].filter(Boolean).join(', '),
      en: [`${all} ${all === 1 ? 'job' : 'jobs'}`, run && `${run} running`, wait && `${wait} for you`].filter(Boolean).join(', '),
   };
}

export const low = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);
export const nameOfTask = ({ identifier, title }: Job['task']) => identifier ?? title;
// The bot a job is with now; none is the PM. VI: Bot đang giữ một việc; không có thì là PM.
export function roleIn(job: JobNow): string | undefined {
   const [ask] = job.asks;
   if (ask) return ask.why === 'gate' ? undefined : job.steps.find(({ id }) => id === ask.step)?.role;
   if (job.state === 'broken') return job.steps.findLast(({ state }) => state === 'fail')?.role;
   if (job.waits) return job.steps.find(({ id }) => id === job.waits![0]!.step)?.role;
   return job.now?.role;
}
export function standingOf(job: JobNow, room: RoomNow): Words {
   const by = room.team.find(({ id }) => id === roleIn(job))?.name;
   const [ask] = job.asks;
   if (ask?.deploy) return { vi: 'chờ bạn cho deploy', en: 'waits for your deploy' };
   if (ask?.merge) return { vi: 'chờ bạn cho gộp', en: 'waits for your merge' };
   if (ask) return ask.title;
   if (job.waits && job.state !== 'broken') return { vi: `${by?.vi ?? 'PM'} ${job.waits[0]!.words.vi}`, en: `${by?.en ?? 'PM'} ${job.waits[0]!.words.en}` };
   switch (job.state) {
      case 'broken': return by ? { vi: `${by.vi} dừng vì lỗi`, en: `${by.en} stopped by an error` } : { vi: 'dừng vì lỗi', en: 'stopped by an error' };
      case 'paused': return job.paused === 'room' ? { vi: 'tạm nhường chỗ, sẽ tự chạy tiếp', en: 'gave up its place, goes on by itself' } : { vi: 'đang dừng', en: 'paused' };
      case 'queue': {
         const first = room.jobs.find(({ id }) => id === job.after);
         if (job.problem) return job.problem;
         if (job.after) return { vi: `bắt đầu sau ${first ? nameOfTask(first.task) : 'việc khác'}`, en: `begins after ${first ? nameOfTask(first.task) : 'another job'}` };
         return job.place && job.place > 1 ? { vi: `chờ tới lượt, thứ ${job.place}`, en: `waits its turn, number ${job.place}` } : { vi: 'chờ tới lượt', en: 'waits its turn' };
      }
      case 'done': return { vi: 'xong', en: 'done' };
      case 'stopped': return { vi: 'đã bỏ', en: 'given up' };
      // The app merges, no bot does. VI: App gộp, không phải bot nào.
      case 'run': if (job.now?.step === MERGE) return { vi: `đang gộp · ${low(job.now.words.vi)}`, en: `merging · ${low(job.now.words.en)}` };
      // falls through
      default: return job.now ? { vi: `${by?.vi ?? 'PM'} ${low(job.now.words.vi)}`, en: `${by?.en ?? 'PM'}: ${low(job.now.words.en)}` } : { vi: 'đang chạy', en: 'running' };
   }
}

// Files that would conflict when both branches are joined. VI: Các file sẽ xung đột khi gộp hai nhánh.
export const meetsOf = (job: Job): Words[] => (job.overlaps ?? []).map(({ task, files }) => ({ vi: `đụng ${nameOfTask(task)} ở ${files.length} file`, en: `meets ${nameOfTask(task)} in ${files.length} ${files.length === 1 ? 'file' : 'files'}` }));

type Line<K extends RoomLine['kind']> = Extract<RoomLine, { kind: K }>;
// `plan`: open with its buttons only when it is the very plan the room still has open; a card of an older `rev` says that it changed.
// `ask`: open only while the job still asks it. VI: `plan`: chỉ mở cùng nút bấm khi đúng là kế hoạch phòng còn đang mở; thẻ của `rev` cũ thì ghi là đã đổi.
// VI: `ask`: chỉ mở khi việc đó còn hỏi câu ấy.
export type Item = { key: string; at?: number } & (
   | { kind: 'me'; line: Line<'say'> }
   | { kind: 'pm'; text: string }
   | { kind: 'plan'; plan: Plan; open: boolean; how?: Line<'plan-end'>['how']; job?: string }
   | { kind: 'ask'; job: string; ask: Line<'ask'>['ask']; open: boolean; answer?: Line<'answer'> }
   | { kind: 'job'; line: Line<'job'> }
   | { kind: 'note'; words: Words; job?: string }
);
export const sameCard = (one: PlanShown, other: PlanShown) => one.id === other.id && one.rev === other.rev && one.hash === other.hash;

// The first yes of a project also says how commands run, and the plan is written down anew with that choice: the same plan, each bot with the
// access the card had named for it. VI: Lần đồng ý đầu tiên của dự án cũng chọn cách chạy lệnh, và kế hoạch được ghi lại theo lựa chọn đó: vẫn
// VI: là kế hoạch ấy, mỗi bot có đúng một trong hai mức quyền mà thẻ đã nêu.
function onlyChose(old: Plan, next: Plan) {
   const rest = ({ goal, flow, files, after, steps }: Plan) => JSON.stringify([goal, flow, files, after, steps.map(({ id, agent, brief, skip }) => [id, agent, brief, skip])]);
   return old.steps.some(({ alone, asks }) => alone || asks) && rest(old) === rest(next)
      && next.steps.every(({ access, alone, asks }, at) => !alone && !asks && [old.steps[at]!.access, old.steps[at]!.alone].includes(access));
}

export function itemsOf(room: PmRoom, lines: RoomLine[]): Item[] {
   const openPlan = (plan: PlanShown) => room.plans.find((one) => one.state === 'open' && sameCard(one, plan));
   const openAsk = (job: string, ask: string) => room.jobs.find(({ id }) => id === job)?.asks.find(({ id }) => id === ask);
   const drawn = new Set<string>();
   // The job a plan became is told by the plan's own line, not twice. VI: Việc sinh ra từ một kế hoạch đã được nói ở dòng của kế hoạch, không nói hai lần.
   const told = new Set<number>();
   const items: Item[] = [];
   for (const [index, line] of lines.entries()) {
      const base = { key: String(line.n), at: line.at };
      if (line.kind === 'say') items.push({ ...base, kind: 'me', line });
      else if (line.kind === 'said') items.push({ ...base, kind: 'pm', text: line.text });
      else if (line.kind === 'note') items.push({ ...base, kind: 'note', words: line.words, job: line.job });
      else if (line.kind === 'plan') {
         const later = lines.slice(index + 1);
         // The same card written down twice keeps its buttons at the later place. VI: Cùng một thẻ ghi hai lần thì nút nằm ở chỗ sau.
         const again = later.some((one) => one.kind === 'plan' && sameCard(one.plan, line.plan));
         if (again) continue;
         const open = openPlan(line.plan);
         const newer = later.find((one): one is Line<'plan'> => one.kind === 'plan' && one.plan.id === line.plan.id);
         const then = newer && later.find((one) => one.kind === 'plan-end' && one.plan === line.plan.id && one.n > newer.n);
         if (!open && newer && then?.kind === 'plan-end' && then.how === 'agreed' && onlyChose(line.plan, newer.plan)) continue;
         const end = later.find((one) => one.kind === 'plan-end' && one.plan === line.plan.id);
         const how = open ? undefined : newer ? 'changed' as const : end?.kind === 'plan-end' ? end.how : undefined;
         const began = how === 'agreed' && end ? lines.find((one): one is Line<'job'> => one.kind === 'job' && one.n > end.n && (one.what === 'began' || one.what === 'waits') && one.task.identifier === line.plan.task.identifier && one.task.title === line.plan.task.title) : undefined;
         if (began) told.add(began.n);
         if (open) drawn.add(open.id);
         items.push({ ...base, kind: 'plan', plan: open ?? line.plan, open: !!open, how, job: line.plan.job ?? began?.job });
      } else if (line.kind === 'ask') {
         const ask = openAsk(line.job, line.ask.id);
         if (ask) drawn.add(`${line.job} ${ask.id}`);
         items.push({ ...base, kind: 'ask', job: line.job, ask: ask ?? line.ask, open: !!ask, answer: lines.find((one): one is Line<'answer'> => one.kind === 'answer' && one.job === line.job && one.ask === line.ask.id) });
      } else if (line.kind === 'job' && !told.has(line.n)) items.push({ ...base, kind: 'job', line });
   }
   // What is open and has no line here, or one too far up to be drawn, still has its card. VI: Thứ còn mở mà không có dòng ở đây, hoặc dòng nằm quá xa nên không vẽ, vẫn có thẻ.
   for (const plan of room.plans) if (plan.state === 'open' && !drawn.has(plan.id)) items.push({ key: `plan ${plan.id}`, kind: 'plan', plan, open: true });
   for (const job of room.jobs) for (const ask of job.asks) if (!drawn.has(`${job.id} ${ask.id}`)) items.push({ key: `ask ${job.id} ${ask.id}`, kind: 'ask', job: job.id, ask, open: true });
   return items;
}

// The plan a message may be a yes to: the only one open, its card in sight both when the person began to write and when they sent, and
// unchanged in between. Otherwise the message says nothing about any plan. VI: Kế hoạch mà một tin nhắn có thể là lời đồng ý: kế hoạch duy nhất còn
// VI: mở, thẻ của nó nằm trong tầm mắt cả lúc bắt đầu gõ lẫn lúc gửi, và không đổi trong khoảng đó. Không thì tin nhắn không nói gì về kế hoạch nào.
export function shownFor(room: PmRoom, begun: PlanShown | undefined, inSight: (id: string) => boolean): PlanShown | undefined {
   const now = cardInSight(room, inSight);
   return now && begun && sameCard(now, begun) ? now : undefined;
}
export function cardInSight(room: PmRoom, inSight: (id: string) => boolean): PlanShown | undefined {
   const open = room.plans.filter(({ state }) => state === 'open');
   const [plan] = open;
   return open.length === 1 && plan && inSight(plan.id) ? { id: plan.id, rev: plan.rev, hash: plan.hash } : undefined;
}

// Task numbers of the room's jobs in the PM's words become links to their threads; code, links and addresses stay as written.
// VI: Mã task của các việc trong phòng, nằm trong lời PM, thành liên kết tới luồng của việc; code, liên kết và địa chỉ giữ nguyên như đã viết.
export function linkJobs(text: string, jobs: Job[]) {
   const known = new Set(jobs.map(({ task }) => task.identifier));
   return text
      .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/\S+)/)
      .map((part, index) => (index % 2 ? part : part.replace(/(?<![\w-])[A-Z][A-Z0-9]*(?:-[A-Z]+)*-\d+(?![\w-])/g, (code) => (known.has(code) ? `[${code}](#job:${code})` : code))))
      .join('');
}

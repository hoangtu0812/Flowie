// What a room of a project's PM shows (DTD-2429): which lines of its journal are drawn, which card is still open, and where a job stands. Every
// number and state comes from the app's own data, never from words an agent wrote. The app on the phone is built with a copy of this file
// (apps/mobile/scripts/build-engines.mjs), so both follow one rule and nothing here needs the window.
// VI: Một phòng PM hiện gì (DTD-2429): dòng nhật ký nào được vẽ, thẻ nào còn mở, một việc đang ở đâu. Mọi con số và trạng thái lấy từ dữ liệu của
// VI: chính app, không bao giờ từ lời agent viết. App điện thoại được dựng kèm một bản chép của file này (apps/mobile/scripts/build-engines.mjs),
// VI: nên hai bên theo cùng một luật và ở đây không cần tới cửa sổ.
import { MERGE, type Words } from '../ai/flow';
import { asWords } from '../ai/flow-plan';
import type { Job, Plan, PlanShown, PmRoom, RoomLine } from '../ai/flow-plan';
import type { AgentId, ChatRecord } from '../ai/types';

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
   // What needs the person stays first. Not `toSorted`: a phone runs this too, and its engine has none. VI: Việc cần người dùng vẫn đứng đầu. Không dùng `toSorted`:
   // VI: điện thoại cũng chạy đoạn này, mà bộ chạy của nó không có hàm đó.
   return { ...room, jobs: jobs.sort((one, other) => Number(needsYou(other)) - Number(needsYou(one))) };
}

export const liveIn = ({ jobs }: RoomNow) => jobs.filter(({ state }) => state !== 'done' && state !== 'stopped');
// The step whose bot has a question the person may press an answer to (`choices`). VI: Bước mà bot có câu hỏi người dùng bấm trả lời được (`choices`).
export const choosing = ({ steps }: Job) => steps.find(({ card }) => card);
// One that could not begin stays still until the person has it tried again. VI: Việc không bắt đầu được thì đứng yên tới khi người dùng cho thử lại.
export const needsYou = ({ state, waits, problem }: JobNow) => state === 'ask' || state === 'broken' || !!waits || !!problem;
// How many jobs there are, how many of them really run, and how much waits for the person, a plan just as a job. VI: Có bao nhiêu việc, bao nhiêu việc đang chạy thật, và bao nhiêu thứ chờ người dùng, kế hoạch cũng như việc.
export function tallyOf(rooms: RoomNow[]) {
   const live = rooms.flatMap(liveIn);
   return { all: live.length, run: live.filter((job) => job.state === 'run' && !job.waits).length, wait: live.filter(needsYou).length + rooms.reduce((sum, { plans }) => sum + plans.length, 0) };
}
// What the PM is called, everywhere it is shown: as the person named it. `inWords` is the same inside an English sentence, where a role has an article and a
// name has none. VI: Tên của PM ở mọi chỗ nó hiện ra: theo người dùng đặt. `inWords` cũng là tên đó khi nằm trong câu tiếng Anh, vì vai có mạo từ còn tên thì không.
export const pmName = ({ pm }: { pm: Pick<PmRoom['pm'], 'name'> }): Words => pm.name ?? { vi: 'PM', en: 'PM' };
export const inWords = ({ vi, en }: Words): Words => ({ vi, en: en === 'PM' ? 'the PM' : en });

// What the PM itself does comes first, then how many jobs there are and how much waits for the person; what is zero is left out. "Free" is a PM with none of these.
// VI: Chính PM đang làm gì đứng trước, rồi tới có bao nhiêu việc và bao nhiêu thứ chờ người dùng; phần nào bằng không thì bỏ. "Đang rảnh" là PM không có gì trong số đó.
const DOES: [PmRoom['pm']['state'], Words][] = [
   ['limit', { vi: 'hết lượt dùng', en: 'out of usage' }], ['failed', { vi: 'lượt vừa rồi bị lỗi', en: 'the last turn failed' }], ['work', { vi: 'đang trả lời', en: 'answering' }],
];
// A phone also says how many run, as it has less room for the rows that show it. VI: Điện thoại nói thêm bao nhiêu việc đang chạy, vì nó có ít chỗ hơn cho các dòng thể hiện điều đó.
export function countsIn(rooms: RoomNow[], running = false): Words {
   const { all, run, wait } = tallyOf(rooms);
   const does = DOES.find(([state]) => rooms.some(({ pm }) => pm.state === state))?.[1];
   if (!does && !all && !wait) return { vi: 'đang rảnh', en: 'free' };
   return {
      vi: [does?.vi, all && `${all} việc`, running && run && `${run} đang chạy`, wait && `${wait} chờ bạn`].filter(Boolean).join(', '),
      en: [does?.en, all && `${all} ${all === 1 ? 'job' : 'jobs'}`, running && run && `${run} running`, wait && `${wait} for you`].filter(Boolean).join(', '),
   };
}
export const countsOf = (...rooms: RoomNow[]) => countsIn(rooms);

// A name in capitals, such as PM or CI, stays as it is. VI: Tên viết hoa cả chữ, như PM hay CI, giữ nguyên.
export const low = (words: string) => (/^\p{Lu}{2}/u.test(words) ? words : words.charAt(0).toLowerCase() + words.slice(1));
export const nameOfTask = ({ identifier, title }: Job['task']) => identifier ?? title;
// The bot a job is with now; none is the PM. VI: Bot đang giữ một việc; không có thì là PM.
export function roleIn(job: JobNow): string | undefined {
   const [ask] = job.asks;
   if (ask) return ask.why === 'gate' ? undefined : job.steps.find(({ id }) => id === ask.step)?.role;
   if (job.state === 'broken') return job.steps.findLast(({ state }) => state === 'fail')?.role;
   if (job.waits) return job.steps.find(({ id }) => id === job.waits![0]!.step)?.role;
   return (job.state === 'ask' && choosing(job)?.role) || job.now?.role;
}
const minutes = (since: number, now: number) => Math.max(0, Math.floor((now - since) / 60_000));
export const tookWords = (ms: number): Words => {
   const all = Math.max(1, Math.round(ms / 60_000));
   const [hours, left] = [Math.floor(all / 60), all % 60];
   return { vi: [hours && `${hours} giờ`, left && `${left} phút`].filter(Boolean).join(' '), en: [hours && `${hours} h`, left && `${left} min`].filter(Boolean).join(' ') };
};
// Which step of how many a job is at, the round when it is not the first, and for how long: what is known, and no guess of what is left.
// VI: Việc đang ở bước mấy trên mấy, vòng mấy nếu không phải vòng đầu, và đã bao lâu: những gì biết được, không đoán phần còn lại.
export function whereOf(job: JobNow, now = Date.now()): Words | undefined {
   const steps = job.steps.filter(({ state }) => state !== 'skip');
   const [ask] = job.asks;
   const at = steps.findIndex(({ id }) => id === (ask?.step ?? job.now?.step ?? choosing(job)?.id)) + 1;
   if (!at || job.state === 'queue' || job.state === 'paused') return undefined;
   const since = ask?.at ?? job.now?.since;
   const spent = since !== undefined && minutes(since, now) > 0 ? tookWords(now - since) : undefined;
   const round = (job.round ?? 1) > 1 && job.round;
   return {
      vi: [`bước ${at}/${steps.length}`, round && `vòng ${round}`, spent?.vi].filter(Boolean).join(' · '),
      en: [`step ${at} of ${steps.length}`, round && `round ${round}`, spent?.en].filter(Boolean).join(' · '),
   };
}
// As many jobs run as the team may do at once. VI: Số việc đang chạy đã bằng mức đội được làm cùng lúc.
export const isFull = ({ jobs, most }: RoomNow) => jobs.filter(({ state }) => state === 'run').length >= most;
export function standingOf(job: JobNow, room: RoomNow, now = Date.now()): Words {
   const by = room.team.find(({ id }) => id === roleIn(job))?.name;
   const pm = pmName(room);
   const [ask] = job.asks;
   // Paused by choice, so what it asks can wait until it goes on. VI: Được chủ ý tạm dừng, nên điều nó hỏi có thể chờ tới khi làm tiếp.
   if (job.state === 'paused') return job.paused === 'room' ? { vi: 'tạm nhường chỗ, sẽ tự chạy tiếp', en: 'gave up its place, goes on by itself' } : { vi: 'đang dừng', en: 'paused' };
   if (ask?.deploy) return { vi: 'chờ bạn cho deploy', en: 'waits for your deploy' };
   if (ask?.merge) return { vi: 'chờ bạn gộp', en: 'waits for your merge' };
   if (ask) return ask.title;
   if (job.waits && job.state !== 'broken') return { vi: `${by?.vi ?? pm.vi} ${job.waits[0]!.words.vi}`, en: `${by?.en ?? pm.en} ${job.waits[0]!.words.en}` };
   if (job.state === 'ask' && choosing(job)) return { vi: `${by?.vi ?? pm.vi} hỏi bạn một câu`, en: `${by?.en ?? pm.en} has a question for you` };
   switch (job.state) {
      case 'broken': return by ? { vi: `${by.vi} dừng vì lỗi`, en: `${by.en} stopped by an error` } : { vi: 'dừng vì lỗi', en: 'stopped by an error' };
      case 'queue': {
         const first = room.jobs.find(({ id }) => id === job.after);
         if (job.starting) return { vi: 'đang chuẩn bị nhánh', en: 'getting its branch ready' };
         if (job.problem) return job.problem;
         if (job.after) return { vi: `bắt đầu sau ${first ? nameOfTask(first.task) : 'việc khác'}`, en: `begins after ${first ? nameOfTask(first.task) : 'another job'}` };
         const full = isFull(room) ? { vi: `, đội làm tối đa ${room.most} việc cùng lúc`, en: `, the team does ${room.most} at once` } : { vi: '', en: '' };
         return job.place && job.place > 1 ? { vi: `chờ tới lượt, thứ ${job.place}${full.vi}`, en: `waits its turn, number ${job.place}${full.en}` } : { vi: `chờ tới lượt${full.vi}`, en: `waits its turn${full.en}` };
      }
      case 'done': return { vi: 'xong', en: 'done' };
      case 'stopped': return { vi: 'đã bỏ', en: 'given up' };
      // The app merges, no bot does. VI: App gộp, không phải bot nào.
      case 'run': if (job.now?.step === MERGE) return { vi: `đang gộp · ${low(job.now.words.vi)}`, en: `merging · ${low(job.now.words.en)}` };
         if (job.now?.quiet) return { vi: `${by?.vi ?? pm.vi} im lặng ${tookWords(now - job.now.quiet).vi}`, en: `${by?.en ?? pm.en}: quiet for ${tookWords(now - job.now.quiet).en}` };
      // falls through
      default: return job.now ? { vi: `${by?.vi ?? pm.vi} ${low(job.now.words.vi)}`, en: `${by?.en ?? pm.en}: ${low(job.now.words.en)}` } : { vi: 'đang chạy', en: 'running' };
   }
}

// Files that would conflict when both branches are joined. VI: Các file sẽ xung đột khi gộp hai nhánh.
export const meetsOf = (job: Job): Words[] => (job.overlaps ?? []).map(({ task, files }) => ({ vi: `đụng ${nameOfTask(task)} ở ${files.length} file`, en: `meets ${nameOfTask(task)} in ${files.length} ${files.length === 1 ? 'file' : 'files'}` }));

type Line<K extends RoomLine['kind']> = Extract<RoomLine, { kind: K }>;
// `plan`: open with its buttons only when it is the very plan the room still has open; a card of an older `rev` says that it changed.
// `ask`: open only while the job still asks it. VI: `plan`: chỉ mở cùng nút bấm khi đúng là kế hoạch phòng còn đang mở; thẻ của `rev` cũ thì ghi là đã đổi.
// VI: `ask`: chỉ mở khi việc đó còn hỏi câu ấy.
// Said once, on the card of the plan, and not again at each merge. A step left out is told with its reason there.
// VI: Nói một lần, ở thẻ kế hoạch, không nhắc lại ở mỗi lần gộp. Bước bị bỏ thì thẻ đó đã nói kèm lý do.
export const unreviewed = ({ steps }: { steps: { kind: string }[] }) => steps.some(({ kind }) => kind === 'code') && !steps.some(({ kind }) => kind === 'rs');
export const UNREVIEWED: Words = { vi: 'Quy trình này không có review bảo mật.', en: 'This flow has no security review.' };
export type Item = { key: string; at?: number } & (
   | { kind: 'me'; line: Line<'say'> }
   | { kind: 'pm'; text: string }
   // `made`: the task in Flowie made on its yes, or why there is none. VI: `made`: task trong Flowie được tạo khi đồng ý, hoặc vì sao không có.
   | { kind: 'plan'; plan: Plan; open: boolean; how?: Line<'plan-end'>['how']; job?: string; made?: Line<'task'> }
   | { kind: 'ask'; job: string; ask: Line<'ask'>['ask']; open: boolean; answer?: Line<'answer'> }
   // `chosen`: the answer that was pressed; closed without one when the question ended another way. VI: `chosen`: câu trả lời đã bấm; đóng mà không có thì câu hỏi đã kết thúc bằng cách khác.
   | { kind: 'choices'; line: Line<'choices'>; open: boolean; chosen?: string }
   | { kind: 'job'; line: Line<'job'> }
   // `back`: a check sent the work back, and the window says how far that is (backOf). VI: `back`: một bước kiểm đã trả việc lại, và cửa sổ nói đã sửa tới đâu (backOf).
   | { kind: 'note'; words: Words; job?: string; back?: Line<'back'> }
);
export const sameCard = (one: PlanShown, other: PlanShown) => one.id === other.id && one.rev === other.rev && one.hash === other.hash;

// The first yes of a project also says how commands run, and the plan is written down anew with that choice: the same plan, each bot with the
// access the card had named for it. VI: Lần đồng ý đầu tiên của dự án cũng chọn cách chạy lệnh, và kế hoạch được ghi lại theo lựa chọn đó: vẫn
// VI: là kế hoạch ấy, mỗi bot có đúng một trong hai mức quyền mà thẻ đã nêu.
function onlyChose(old: Plan, next: Plan) {
   const rest = ({ goal, flow, files, after, steps }: Plan) => JSON.stringify([goal, flow, files, after, steps.map(({ id, agent, brief, skip }) => [id, agent, brief, skip])]);
   // A phone is told only that the choice was open (`choose`), not what each bot would get. VI: Điện thoại chỉ được biết là còn phải chọn (`choose`), không biết mỗi bot sẽ nhận quyền gì.
   if ('choose' in old) return rest(old) === rest(next);
   return old.steps.some(({ alone, asks }) => alone || asks) && rest(old) === rest(next)
      && next.steps.every(({ access, alone, asks }, at) => !alone && !asks && [old.steps[at]!.access, old.steps[at]!.alone].includes(access));
}

// Nothing but the choice of a task in Flowie differs.
// VI: Chỉ lựa chọn tạo task trong Flowie là khác.
const onlyTask = (old: Plan, next: Plan) => {
   const rest = ({ id, task, goal, todo, mind, flow, files, after, steps }: Plan) => JSON.stringify([id, task, goal, todo, mind, flow, files, after, steps]);
   return old.newTask !== next.newTask && rest(old) === rest(next);
};

// A card of answers as it is now: open while a step of its job names it, and what was pressed. VI: Thẻ câu trả lời như lúc này: còn mở khi một bước của việc còn nêu nó, và đã bấm gì.
export const choicesOf = (room: Pick<PmRoom, 'jobs'>, lines: RoomLine[], line: Line<'choices'>) => ({
   line,
   open: !!room.jobs.find(({ id }) => id === line.job)?.steps.some(({ card }) => card === line.card),
   chosen: lines.find((one): one is Line<'say'> => one.kind === 'say' && one.card === line.card)?.text,
});

export function itemsOf(room: PmRoom, lines: RoomLine[]): Item[] {
   const openPlan = (plan: PlanShown) => room.plans.find((one) => one.state === 'open' && sameCard(one, plan));
   const openAsk = (job: string, ask: string) => room.jobs.find(({ id }) => id === job)?.asks.find(({ id }) => id === ask);
   const drawn = new Set<string>();
   // The job a plan became is told by the plan's own line, not twice. VI: Việc sinh ra từ một kế hoạch đã được nói ở dòng của kế hoạch, không nói hai lần.
   const told = new Set<number>();
   const items: Item[] = [];
   for (const [index, line] of lines.entries()) {
      const base = { key: String(line.n), at: line.at };
      // One that ended, was given back and ended again has its card at the last end. VI: Việc đã xong, được giao lại rồi lại xong thì thẻ nằm ở lần xong cuối.
      if (line.kind === 'job' && line.what === 'done' && lines.slice(index + 1).some((one) => one.kind === 'job' && one.what === 'done' && one.job === line.job)) continue;
      if (line.kind === 'say') items.push({ ...base, kind: 'me', line });
      else if (line.kind === 'said') items.push({ ...base, kind: 'pm', text: line.text });
      else if (line.kind === 'task' && items.some((one) => one.kind === 'plan' && one.plan.id === line.plan)) Object.assign(items.findLast((one) => one.kind === 'plan' && one.plan.id === line.plan)!, { made: line });
      else if (line.kind === 'back' || line.kind === 'task') items.push({ ...base, kind: 'note', words: asWords(line), job: line.job, ...(line.kind === 'back' && { back: line }) });
      else if (line.kind === 'choices') items.push({ ...base, kind: 'choices', ...choicesOf(room, lines, line) });
      else if (line.kind === 'note') items.push({ ...base, kind: 'note', words: line.words, job: line.job });
      else if (line.kind === 'plan') {
         const later = lines.slice(index + 1);
         // The same card written down twice keeps its buttons at the later place. VI: Cùng một thẻ ghi hai lần thì nút nằm ở chỗ sau.
         const again = later.some((one) => one.kind === 'plan' && sameCard(one.plan, line.plan));
         if (again) continue;
         const open = openPlan(line.plan);
         const newer = later.find((one): one is Line<'plan'> => one.kind === 'plan' && one.plan.id === line.plan.id);
         const then = newer && later.find((one) => one.kind === 'plan-end' && one.plan === line.plan.id && one.n > newer.n);
         // Only the task in Flowie was turned on or off: one card, where it is now. VI: Chỉ bật hoặc tắt việc tạo task trong Flowie: vẫn một thẻ, ở chỗ mới nhất.
         if (!open && newer && onlyTask(line.plan, newer.plan)) continue;
         if (!open && newer && then?.kind === 'plan-end' && then.how === 'agreed' && onlyChose(line.plan, newer.plan)) continue;
         const end = later.find((one) => one.kind === 'plan-end' && one.plan === line.plan.id);
         const how = open ? undefined : newer ? 'changed' as const : end?.kind === 'plan-end' ? end.how : undefined;
         const began = how === 'agreed' && end ? lines.find((one): one is Line<'job'> => one.kind === 'job' && one.n > end.n && (one.what === 'began' || one.what === 'waits') && (!line.plan.task.identifier || one.task.identifier === line.plan.task.identifier) && one.task.title === line.plan.task.title) : undefined;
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
// Half of a card is seen, or it fills half of what is seen: in a low window a long plan is taller than the talk, and its middle is above it while
// its buttons are in sight. VI: Thấy được nửa thẻ, hoặc thẻ chiếm nửa phần đang thấy: ở cửa sổ thấp, kế hoạch dài cao hơn khung trò chuyện, và phần
// VI: giữa của nó nằm phía trên trong khi các nút vẫn trong tầm mắt.
export const inView = (card: { y: number; height: number }, { top, tall }: { top: number; tall: number }) =>
   Math.min(card.y + card.height, top + tall) - Math.max(card.y, top) >= Math.min(card.height, tall) / 2 && tall > 0;

// Task numbers of the room's jobs in the PM's words become links to their threads; code, links and addresses stay as written.
// VI: Mã task của các việc trong phòng, nằm trong lời PM, thành liên kết tới luồng của việc; code, liên kết và địa chỉ giữ nguyên như đã viết.
export function linkJobs(text: string, jobs: Job[]) {
   const known = new Set(jobs.map(({ task }) => task.identifier));
   return text
      .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/\S+)/)
      .map((part, index) => (index % 2 ? part : part.replace(/(?<![\w-])[A-Z][A-Z0-9]*(?:-[A-Z]+)*-\d+(?![\w-])/g, (code) => (known.has(code) ? `[${code}](#job:${code})` : code))))
      .join('');
}

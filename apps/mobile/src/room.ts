// What the phone reads out of the room of a project's PM (DTD-2431), free of React Native so scripts/check-room.mjs can test it in Node. Which line
// is drawn, which card is open and where a job stands is judged by Desktop's own pm-items.ts; here is only what a phone has to do around it: the
// requests of bots come from the list of what needs the person, and the lines are read on from the last one known.
// VI: Những gì điện thoại đọc ra từ phòng PM của một dự án (DTD-2431), không phụ thuộc React Native để scripts/check-room.mjs kiểm thử được bằng Node. Dòng nào
// VI: được vẽ, thẻ nào còn mở và việc đang ở đâu là do chính pm-items.ts của Desktop xét; ở đây chỉ có phần điện thoại phải làm quanh đó: yêu cầu của bot lấy từ
// VI: danh sách những gì cần người dùng, và các dòng được đọc tiếp từ dòng cuối đã biết.
import { say } from './flows.ts';
import { ACCESS_WORDS } from './flow-words.generated.ts';
import { isCommand, needLine, repoOf } from './places.ts';
export { isUsed } from './places.ts';
import { choosing, countsIn, itemsOf, liveIn, low, needsYou, pmName, shownFor, withBots, type BotAsk, type Item, type JobNow, type PmRoom, type RoomNow } from './pm-items.generated.ts';
import type { Both, HomeView, NeedItem, PhonePlan, PhonePlanShown, PhoneRoom, PhoneRoomLine } from './protocol';
import { cellOf, withLead, type Member, type Pose } from './team-room.generated.ts';
import { language, t } from './words.ts';

export * from './pm-items.generated.ts';
// A phone says how many run too; this takes the place of Desktop's own. VI: Điện thoại nói cả số việc đang chạy; hàm này thế chỗ hàm của Desktop.
export const countsOf = (...rooms: RoomNow[]) => countsIn(rooms, true);

// What a yes names. `taskShown` lets the computer make the task, so it may go only with a plan whose card says so (PlanCard); `newTask` is part of `hash`,
// so a plan with the same hash has the same card. VI: Điều mà lời đồng ý nêu. `taskShown` cho máy tính tạo task, nên chỉ được gửi cùng kế hoạch mà thẻ có nói điều đó
// VI: (PlanCard); `newTask` nằm trong `hash`, nên kế hoạch cùng hash thì thẻ cũng như nhau.
export const yesTo = ({ id, rev, hash, newTask }: Pick<PhonePlan, 'id' | 'rev' | 'hash' | 'newTask'>): PhonePlanShown => ({ id, rev, hash, ...(newTask && { taskShown: true }) });
// The plan a message began with: the one in sight at the first letter in an empty box. Words put there by a tap on a suggested answer began with none, and editing
// them gives none. A keyboard that corrects a word may empty the box and fill it again before it is drawn, so it is empty only when it is both drawn and kept so.
// VI: Kế hoạch mà một tin nhắn bắt đầu cùng: kế hoạch đang hiện lúc gõ chữ đầu vào ô trống. Chữ do chạm vào gợi ý thì bắt đầu không kèm kế hoạch nào, và sửa chữ đó
// VI: cũng không thêm vào. Bàn phím tự sửa chữ có thể xoá trắng ô rồi điền lại trước khi kịp vẽ, nên ô chỉ là trống khi cả bản đã vẽ lẫn bản đang giữ đều trống.
export const begunWith = (drawn: string, kept: string, begun: PhonePlanShown | undefined, card: () => PhonePlanShown | undefined) => (drawn || kept ? begun : card());
export function typedYes(room: RoomNow, begun: PhonePlanShown | undefined, inSight: (id: string) => boolean) {
   const shown = shownFor(room, begun, inSight);
   const plan = shown && room.plans.find(({ id }) => id === shown.id);
   return plan && yesTo(plan);
}

// A computer sends the plans that wait for the person and no others. VI: Máy tính chỉ gửi những kế hoạch đang chờ người dùng.
const whole = (room: PhoneRoom): PmRoom => ({ ...room, plans: room.plans.map((plan) => ({ ...plan, state: 'open' })) });

// What the bots of the PM's jobs wait for in their own chats, as the window lays it into the room (pm-bots.ts). VI: Những gì bot trong việc của PM đang chờ ở chat riêng, gắn vào phòng như cửa sổ làm (pm-bots.ts).
function botAsks({ flows, needs }: HomeView, { jobs }: PmRoom): BotAsk[] {
   return needs.flatMap((need): BotAsk[] => {
      if (need.kind !== 'approval') return [];
      for (const job of liveIn({ jobs } as RoomNow)) {
         const step = flows?.runs.find(({ id }) => id === job.id)?.steps.find(({ chatId }) => chatId === need.chatId);
         if (!step) continue;
         const first = need.detail.trim().split('\n')[0];
         const asked = low(needLine(need).text);
         return [{ job: job.id, step: step.id, chatId: need.chatId, agent: need.agent, approval: need, words: isCommand(need.tool) && first ? { vi: `xin chạy lệnh: ${first}`, en: `asks to run: ${first}` } : { vi: asked, en: asked } }];
      }
      return [];
   });
}

// The rooms of a computer, made once for each answer of it; none from one older than 0.60.0. VI: Các phòng của một máy tính, dựng một lần cho mỗi câu trả lời của nó; máy cũ hơn 0.60.0 thì không có.
const made = new WeakMap<HomeView, RoomNow[]>();
export function roomsOf(view?: HomeView): RoomNow[] {
   if (!view?.rooms) return [];
   const had = made.get(view);
   if (had) return had;
   const rooms = view.rooms.map(whole).map((room) => withBots(room, botAsks(view, room)));
   made.set(view, rooms);
   return rooms;
}
// The room of a desk, which goes by the worktree of any of its repositories. VI: Phòng của một bàn, tìm được theo worktree của bất kỳ repository nào thuộc bàn.
export const roomOf = (view: HomeView | undefined, desk: string): RoomNow | undefined => {
   const rooms = roomsOf(view);
   const repos = view?.projects?.find(({ id }) => id === desk)?.repos?.map(({ id }) => id) ?? [repoOf(desk)];
   return rooms.find((room) => room.desk === desk) ?? rooms.find((room) => repos.includes(repoOf(room.desk)));
};

// What waits in the rooms beside the questions of the runs (flowNeeds), as the window lists it (useFlowAsks): a plan, a bot's question, and a job that could not begin.
// VI: Những gì đang chờ trong các phòng ngoài câu hỏi của lần chạy (flowNeeds), đúng như cửa sổ liệt kê (useFlowAsks): kế hoạch, câu hỏi của bot, và việc không bắt đầu được.
export const roomNeeds = ({ rooms, worktrees }: Pick<HomeView, 'rooms' | 'worktrees'>): NeedItem[] =>
   (rooms ?? []).flatMap(({ desk, plans, jobs }) => {
      const one = (runId: string, askId: string, task: PhonePlan['task'], detail: Both, at = 0): NeedItem => ({ kind: 'flow', runId, askId, worktreeId: desk, worktree: worktrees.find(({ id }) => id === desk)?.repo ?? '', task: [task.identifier, task.title].filter(Boolean).join(' · '), detail, at });
      return [
         // Another key only when the PM says it anew: the person's own choice on the card makes a new version too. VI: Chỉ đổi khoá khi PM nói lại kế hoạch: chính lựa chọn của người dùng trên thẻ cũng tạo ra bản mới.
         ...plans.map(({ id, task, goal, todo = [], flow, steps, at }) => one(id, [id, goal, flow, ...todo, ...steps.map(({ brief }) => brief)].join('\n'), task, { vi: 'Kế hoạch chờ bạn đồng ý', en: 'The plan waits for your go-ahead' }, at)),
         ...jobs.flatMap(({ id, task, problem, steps }) => [
            ...(problem ? [one(id, id, task, { vi: `Chưa bắt đầu được: ${problem.vi}`, en: `Could not begin: ${problem.en}` })] : []),
            ...steps.flatMap(({ id: step, name, card, question }) => (card || question ? [one(id, card ?? `${id} ${step}`, task, question ? { vi: `${name.vi} hỏi: ${question}`, en: `${name.en} asks: ${question}` } : { vi: `${name.vi} hỏi bạn một câu`, en: `${name.en} has a question for you` })] : [])),
         ]),
      ];
   });

// The card in a PM's room that answers a request, if the PM leads that work; the thread of the job for what has no card. VI: Thẻ trong phòng PM trả lời được một yêu cầu, nếu việc đó do PM dẫn; thứ không có thẻ thì là luồng của việc.
export function cardOf(view: HomeView | undefined, need: NeedItem): { desk: string; job?: string; card?: string } | undefined {
   for (const { desk, plans, jobs } of roomsOf(view)) {
      if (need.kind === 'flow' && plans.some(({ id }) => id === need.runId)) return { desk, card: need.runId };
      for (const { id, lead, asks, waits, steps } of jobs) {
         if (lead) continue;
         if (need.kind === 'flow' && need.runId === id && (asks.some((ask) => ask.id === need.askId) || steps.some(({ card }) => card === need.askId))) return { desk, job: id, card: need.askId };
         if (need.kind === 'flow' && need.runId === id && (need.askId === id || steps.some((step) => need.askId === `${id} ${step.id}`))) return { desk, job: id };
         if (need.kind === 'approval' && waits?.some(({ approval }) => approval.approvalId === need.approvalId)) return { desk, job: id, card: need.approvalId };
      }
   }
   return undefined;
}
// Whether the PM waits for an answer or a yes, in a job or with a plan. VI: PM có đang chờ trả lời hoặc đồng ý không, trong một việc hay với một kế hoạch.
export const waitsForYou = (room: RoomNow) => !!room.plans.length || liveIn(room).some(needsYou);

// Which picture of bots.png shows a role of the team; no role is the PM. VI: Ô nào của bots.png là hình một vai trong đội; không có vai là PM.
export type Cell = readonly [column: number, row: number];
export function botIn({ team }: Pick<PhoneRoom, 'team'>, role: string | undefined, pose: Pose): Cell {
   const crew = withLead(team as Member[]);
   return cellOf(crew, role ?? crew.find(({ kind }) => kind === 'in')!.id, pose);
}
export const botName = (room: Pick<PhoneRoom, 'team' | 'pm'>, role?: string): Both => room.team.find(({ id }) => id === role)?.name ?? pmName(room);
// How the PM itself stands in the header and on the first screen. VI: Dáng của chính PM ở đầu trang và trên màn đầu.
export const poseOf = (room: RoomNow, away?: boolean): Pose => (away || room.pm.state === 'limit' ? 'sleep' : waitsForYou(room) ? 'ask' : 'wait');
// The button over a job that the app shows, as the computer would take it; none for one that waits its turn, that is over, or that another chat leads.
// VI: Nút cho một việc, đúng theo điều máy tính sẽ nhận; không có với việc đang chờ tới lượt, đã kết thúc, hoặc do chat khác dẫn.
export const turnOf = ({ state, lead, asks, problem }: JobNow): 'pause' | 'on' | 'again' | undefined =>
   problem ? 'again' : lead || ['queue', 'done', 'stopped'].includes(state) ? undefined : state === 'paused' ? 'on' : state === 'broken' && !asks.length ? 'again' : 'pause';

// A bot at work for the PM, which a phone allows one command at a time. VI: Bot đang làm việc cho PM, điện thoại chỉ cho nó chạy từng lệnh một.
export const isBotOfPm = (view: HomeView | undefined, chatId: string) =>
   roomsOf(view).some((room) => liveIn(room).some(({ id, lead }) => !lead && view!.flows?.runs.find((run) => run.id === id)?.steps.some((step) => step.chatId === chatId)));

// What a bot is answered with when its card has no answers, as the PM cannot run (`options` is empty): words in its own chat, which a phone may write in as it is.
// VI: Cách trả lời bot khi thẻ không có câu trả lời nào, vì PM không chạy được (`options` rỗng): viết vào chat của chính nó, nơi điện thoại vốn được viết.
export const chatOf = (view: HomeView | undefined, job: string, card: string) => {
   const step = roomsOf(view).flatMap(({ jobs }) => jobs).find(({ id }) => id === job)?.steps.find((one) => one.card === card)?.id;
   return view?.flows?.runs.find(({ id }) => id === job)?.steps.find(({ id }) => id === step)?.chatId;
};

// The question of a job the person has to answer, and the card it waits with. VI: Câu hỏi của việc mà người dùng phải trả lời, và thẻ mà việc đang chờ cùng.
export const askOn = ({ asks }: JobNow) => asks.find(({ until }) => !until);
export const cardOn = (job: JobNow) => askOn(job)?.id ?? job.waits?.[0]?.approval.approvalId ?? choosing(job)?.card;

// More lines after those known. An answer on its way twice brings none twice. VI: Các dòng mới nối sau những dòng đã biết. Câu trả lời đến hai lần cũng không làm dòng nào có hai lần.
export function readOn<T extends { n: number }>(had: T[] | undefined, more: T[]): T[] {
   const last = had?.at(-1)?.n ?? 0;
   const fresh = had?.length ? more.filter(({ n }) => n > last) : more;
   return had && !fresh.length ? had : [...(had ?? []), ...fresh];
}

const SHOWN = 3;
// The jobs over the talk: the first three, the others behind a line; only the one that matters most while the person writes.
// VI: Các việc nằm trên phần trò chuyện: ba việc đầu, các việc khác nằm sau một dòng; khi người dùng đang gõ thì chỉ còn việc quan trọng nhất.
export function stripOf(room: RoomNow, all: boolean, typing: boolean, most = SHOWN): { jobs: JobNow[]; rest: JobNow[] } {
   const live = liveIn(room);
   if (typing) return { jobs: [live.find(needsYou) ?? live[0]].filter((job) => !!job), rest: [] };
   return all ? { jobs: live, rest: [] } : { jobs: live.slice(0, most), rest: live.slice(most) };
}

const dayOf = (at: number) => new Date(at).setHours(0, 0, 0, 0);
export const timeOf = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export function dayWords(at: number, now = Date.now()) {
   const ago = Math.round((dayOf(now) - dayOf(at)) / 86_400_000);
   if (ago === 0) return t('Today');
   if (ago === 1) return t('Yesterday');
   const words = new Date(at).toLocaleDateString(language() === 'vi' ? 'vi-VN' : 'en-GB', ago < 7 ? { weekday: 'long' } : { day: '2-digit', month: '2-digit', year: 'numeric' });
   return words.charAt(0).toUpperCase() + words.slice(1);
}

// A bot's question comes as a note with its answers, so that an older phone still reads it; here it is the card again. The job of an open one is always there.
// VI: Câu hỏi của bot tới dưới dạng ghi chú kèm các câu trả lời, để điện thoại cũ vẫn đọc được; ở đây nó lại là thẻ. Thẻ còn mở thì việc của nó luôn có trong phòng.
function asCard({ jobs }: RoomNow, line: PhoneRoomLine): Parameters<typeof itemsOf>[1][number] {
   if (line.kind !== 'note' || !line.choices || !line.job) return line;
   const { n, at, job, words, choices } = line;
   return { n, at, kind: 'choices', job, words, task: jobs.find(({ id }) => id === job)?.task ?? { title: '' }, ...choices };
}
// The message box after a tap on a suggested answer: another suggestion gives way, the person's own words stay. VI: Ô nhắn sau khi chạm vào một gợi ý: gợi ý khác thì nhường chỗ, còn chữ người dùng tự gõ thì giữ lại.
export const withAnswer = (draft: string, options: string[], answer: string) => (!draft.trim() || options.includes(draft.trim()) ? answer : `${draft.trimEnd()} ${answer}`);

// The answers a question takes from a phone: a merge is pressed on the computer. Another question on the same step is answered like any.
// VI: Các câu trả lời mà điện thoại bấm được cho một câu hỏi: gộp thì bấm trên máy tính. Câu hỏi khác ở cùng bước đó được trả lời như mọi câu.
export const answersOf = ({ merge, options }: Extract<Item, { kind: 'ask' }>['ask']) => (merge ? [] : options);
// What is new in a plan against the version before: each new line with the one that made way for it, as Desktop's `against` (PmRoom.tsx).
// VI: Phần mới của kế hoạch so với bản trước: mỗi dòng mới kèm dòng đã nhường chỗ cho nó, như `against` của Desktop (PmRoom.tsx).
export function against(now: string[], before?: string[]): { text?: string; was?: string; fresh?: true }[] {
   if (!before) return now.map((text) => ({ text }));
   const gone = before.filter((one) => !now.includes(one));
   return [...now.map((text) => (before.includes(text) ? { text } : { text, fresh: true as const, was: gone.shift() })), ...gone.map((was) => ({ was, fresh: true as const }))];
}
// The job whose end a line tells with a card, by the rule of Desktop's `resultOf` (PmRoom.tsx); every other job line stays one line.
// VI: Việc mà một dòng báo kết thúc bằng thẻ, theo đúng luật `resultOf` của Desktop (PmRoom.tsx); các dòng việc khác vẫn là một dòng.
export function resultOf(room: RoomNow, { job: id, what }: Extract<Item, { kind: 'job' }>['line']) {
   const job = what === 'done' || what === 'stopped' ? room.jobs.find((one) => one.id === id) : undefined;
   return job && !job.lead && job.goal && job.endedAt && (job.state === 'done' || job.pull?.state === 'merged') ? job : undefined;
}

// What the room shows from top to bottom: a day before its first line, and the request of each bot as the card it is answered on.
// VI: Phòng hiện gì từ trên xuống: ngày đứng trước dòng đầu tiên của nó, và yêu cầu của mỗi bot là thẻ để trả lời.
export type Shown = Item | { key: string; kind: 'day'; at: number } | { key: string; kind: 'bot'; ask: BotAsk };
export function feedOf(room: RoomNow, lines: PhoneRoomLine[]): Shown[] {
   let day = 0;
   return [
      ...itemsOf(room, lines.map((line) => asCard(room, line))).flatMap((item): Shown[] => {
         const next = item.at ? dayOf(item.at) : day;
         if (next === day) return [item];
         day = next;
         return [{ key: `day ${next}`, kind: 'day', at: next }, item];
      }),
      ...room.jobs.flatMap(({ waits = [] }) => waits.map((ask): Shown => ({ key: `bot ${ask.approval.approvalId}`, kind: 'bot', ask }))),
   ];
}
// The card an entry of the list is, by the id a button leads to. VI: Mục trong danh sách là thẻ nào, theo id mà một nút dẫn tới.
export const cardIn = (item: Shown) => (item.kind === 'plan' ? (item.open ? item.plan.id : undefined) : item.kind === 'ask' ? (item.open ? item.ask.id : undefined) : item.kind === 'choices' ? (item.open ? item.line.card : undefined) : item.kind === 'bot' ? item.ask.approval.approvalId : undefined);

// What a bot of a plan may do. `auto` of Claude and `edit` of Codex are what the project chose with "run commands by themselves". While that is not
// chosen yet nothing is said of it. VI: Bot trong một kế hoạch được làm gì. `auto` của Claude và `edit` của Codex chính là lựa chọn "tự chạy lệnh" của dự án. Khi dự án chưa
// VI: chọn thì không nói gì về điều đó.
// A model by its short name; one this does not know is shown as it is. VI: Model theo tên ngắn; không nhận ra thì hiện nguyên.
export const modelWord = (id?: string) => id?.replace(/^claude-([a-z])([a-z]+)-(\d+)-(\d{1,2})(?!\d).*$/, (_, first: string, rest: string, major: string, minor: string) => `${first.toUpperCase()}${rest} ${major}.${minor}`);
export function rightsOf({ kind, agent, access }: Pick<PhonePlan['steps'][number], 'kind' | 'agent' | 'access'>, choose?: boolean) {
   const runs = kind === 'code' || kind === 'test';
   if (choose && runs) return '';
   if (runs && ((agent === 'claude' && access === 'auto') || (agent === 'codex' && access === 'edit'))) return t('runs commands by itself in its own branch');
   const words = ACCESS_WORDS[access as keyof typeof ACCESS_WORDS]?.[0];
   return words ? low(say(words)) : '';
}

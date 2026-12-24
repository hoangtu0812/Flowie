// Which workers the sidebar lists under a bot's chat, from the orchestration records the daemon already
// keeps (no second source of state): the ones that chat started with `flowie worker start`, as long as
// they are working or have just said they are done.
// VI: Worker nào sidebar liệt kê dưới chat của bot, lấy từ bản ghi điều phối mà daemon đã giữ (không dựng
// VI: nguồn trạng thái thứ hai): những worker chat đó đã mở bằng `flowie worker start`, khi còn đang làm
// VI: hoặc vừa báo xong.
import type { ItemComment } from '../ai/bot-types';
import type { Worker } from '../ai/orchestration';

export const workersUnder = (workers: Worker[], chatId: string) =>
   workers.filter(
      ({ coordinator, status }) =>
         coordinator === `chat:${chatId}` && (status === 'running' || status === 'settled')
   );

// The names of the workers this one still waits for (--after): it has not started, so it is neither at work nor idle.
// VI: Tên các worker mà worker này còn chờ (--after): nó chưa bắt đầu, nên không phải đang làm cũng không phải rảnh.
export const waitsFor = ({ after, status }: Worker, workers: Worker[]) =>
   status === 'running' && after
      ? workers.filter(({ id, summary, again }) => after.includes(id) && (summary === undefined || again)).map(({ name }) => name)
      : [];

type ChatRow = { chatId: string; title: string; preview?: string };

// The bot column's Chats tab, after Orca: each chat with every worker it started, ended ones too, newest first,
// narrowed by a search over the chat's title and preview and the workers' names and tasks. A chat whose own words
// match keeps all its workers; otherwise it shows only the workers that match, and goes when none do.
// VI: Tab Chats của cột bot, theo Orca: mỗi chat cùng mọi worker nó đã mở, cả worker đã kết thúc, mới nhất trước,
// VI: lọc theo tìm kiếm trên tiêu đề và dòng xem trước của chat, tên và task của worker. Chat tự khớp thì giữ mọi
// VI: worker; nếu không chỉ hiện worker khớp, và ẩn chat khi không worker nào khớp.
export function chatGroups<Chat extends ChatRow>(chats: Chat[], workers: Worker[], query: string) {
   const words = query.trim().toLowerCase();
   const has = (...texts: (string | undefined)[]) => !words || texts.some((one) => one?.toLowerCase().includes(words));
   return chats.flatMap((chat) => {
      const under = workers
         .filter(({ coordinator }) => coordinator === `chat:${chat.chatId}`)
         .sort((one, other) => other.startedAt - one.startedAt);
      if (has(chat.title, chat.preview)) return [{ chat, workers: under }];
      const found = under.filter(({ name, task }) => has(name, task));
      return found.length ? [{ chat, workers: found }] : [];
   });
}

// How long a worker ran, as the Chats tab shows it: a running worker counts to now, even with a doneAt left from an
// earlier finish (mail wakes a settled or ended worker without clearing it); a stopped one counts to doneAt, and one
// stopped without doneAt has no known end, so no time.
// VI: Worker đã chạy bao lâu, như tab Chats hiện: worker đang chạy tính tới hiện tại, kể cả khi còn doneAt từ lần xong
// VI: trước (thư đánh thức worker đã xong hay đã kết thúc mà không xoá nó); worker đã dừng tính tới doneAt, và worker
// VI: dừng mà không có doneAt thì không biết lúc kết thúc, nên không có thời gian.
export const ranFor = ({ status, startedAt, doneAt }: Pick<Worker, 'status' | 'startedAt' | 'doneAt'>, now: number) =>
   status === 'running' ? now - startedAt : doneAt === undefined ? undefined : doneAt - startedAt;

// The workers on a bot item, as chips in its detail: those a chat of the bot (ended chats too) started with
// `--item <n>`, oldest first. A worker from an older daemon has no item and shows on none.
// VI: Các worker của một item của bot, thành chip trong chi tiết: những worker mà chat của bot (cả chat đã đóng) mở
// VI: bằng `--item <n>`, cũ nhất trước. Worker từ daemon cũ không có item nên không hiện ở item nào.
export const itemWorkers = (workers: Worker[], chatIds: string[], number: number) =>
   workers
      .filter(({ item, coordinator }) => item === number && chatIds.some((chatId) => coordinator === `chat:${chatId}`))
      .sort((one, other) => one.startedAt - other.startedAt);

// The same for an item its owner gave from bot to bot: the workers of each earlier owner's item come along, as long as
// that bot is still there. VI: Như trên cho item chủ đã giao từ bot này sang bot khác: worker của item ở từng bot trước
// VI: cũng đi theo, chừng nào bot đó còn.
type Holder = { id: string; chats: { chatId: string }[]; items: (Placed & { number: number })[] };
type Placed = { from?: { botId: string; number: number } };
export function givenWorkers(workers: Worker[], bots: Holder[], botId: string, item: Placed & { number: number }): Worker[] {
   const own = itemWorkers(workers, bots.find(({ id }) => id === botId)?.chats.map(({ chatId }) => chatId) ?? [], item.number);
   const before = item.from && bots.find(({ id }) => id === item.from!.botId)?.items.find(({ number }) => number === item.from!.number);
   return before ? [...givenWorkers(workers, bots, item.from!.botId, before), ...own] : own;
}

export type ItemEntry = ItemComment & { worker?: Worker };

// An item's timeline: its comments, and a "Worker finished" entry at the doneAt of each of its workers that has
// stopped, in time order (a comment and a finish at the same moment keep the comment first).
// VI: Dòng thời gian của item: các ghi chú, và một mục "Worker finished" ở doneAt của mỗi worker của nó đã dừng, theo
// VI: thời gian (ghi chú và lúc xong cùng thời điểm thì ghi chú đứng trước).
export function itemTimeline(comments: ItemComment[], workers: Worker[]): ItemEntry[] {
   const finished = workers
      .filter(({ status, doneAt }) => status !== 'running' && doneAt !== undefined)
      .map((worker) => ({ at: worker.doneAt!, by: 'bot' as const, text: worker.summary ?? '', worker }));
   return [...comments, ...finished].sort((one, other) => one.at - other.at);
}

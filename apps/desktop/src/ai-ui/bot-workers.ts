// What a bot's pages say about the workers its chats started, from the daemon's records (worker-tree.ts).
// VI: Những gì các trang của bot nói về worker mà chat của nó đã mở, từ bản ghi của daemon (worker-tree.ts).
import type { ItemComment } from '../ai/bot-types';
import type { Worker } from '../ai/orchestration';

// For the phone's summary of a bot. VI: Cho bản tóm tắt bot trên điện thoại.
export { workersUnder } from './worker-tree';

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

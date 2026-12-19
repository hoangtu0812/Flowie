// Which workers the sidebar lists under a bot's chat, from the orchestration records the daemon already
// keeps (no second source of state): the ones that chat started with `flowie worker start`, as long as
// they are working or have just said they are done.
// VI: Worker nào sidebar liệt kê dưới chat của bot, lấy từ bản ghi điều phối mà daemon đã giữ (không dựng
// VI: nguồn trạng thái thứ hai): những worker chat đó đã mở bằng `flowie worker start`, khi còn đang làm
// VI: hoặc vừa báo xong.
import type { Worker } from '../ai/orchestration';

export const workersUnder = (workers: Worker[], chatId: string) =>
   workers.filter(
      ({ coordinator, status }) =>
         coordinator === `chat:${chatId}` && (status === 'running' || status === 'settled')
   );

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

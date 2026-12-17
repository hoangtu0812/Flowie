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

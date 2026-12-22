// What a bot's picture shows about its chat. The mood is read from the state the chat already has
// (its status, a permission card waiting, how the last turn ended); nothing new is tracked for it.
// VI: Ảnh bot cho thấy điều gì về chat của nó. Trạng thái đọc từ dữ liệu chat đã có (status, thẻ xin quyền đang
// VI: chờ, lượt cuối kết thúc ra sao); không theo dõi thêm nguồn nào mới.
import { isQuiet, runsBehind } from '../ai/bot-types';
import type { ChatRecord, ChatState, ChatStatus } from '../ai/types';

export type BotMood = 'idle' | 'thinking' | 'working' | 'waiting' | 'done' | 'failed';

export const BOT_MOODS: BotMood[] = ['idle', 'thinking', 'working', 'waiting', 'done', 'failed'];

// The words for the picture's accessible name and tooltip. VI: Chữ cho tên truy cập và tooltip của ảnh.
export const MOOD_WORDS: Record<BotMood, { vi: string; en: string }> = {
   idle: { vi: 'đang nghỉ', en: 'resting' },
   thinking: { vi: 'đang suy nghĩ', en: 'thinking' },
   working: { vi: 'đang làm việc', en: 'working' },
   waiting: { vi: 'đang chờ bạn', en: 'waiting for you' },
   done: { vi: 'đã xong', en: 'done' },
   failed: { vi: 'gặp lỗi', en: 'hit an error' },
};

// The user's own Stop is not a failure, as in the Activity inbox (statusOf). VI: Người dùng bấm Stop không phải lỗi, như hộp Activity (statusOf).
const STOPPED = 'Interrupted by the user.';

type Turn = {
   work: ChatRecord[];
   end?: Extract<ChatRecord, { kind: 'turn' }>;
};

// The mood of one turn.
// - The running turn (`live`): waiting for the person when the chat is `waiting` or a permission card
//   is open; thinking while nothing has been done yet or the step now open is a thought; else working.
// - A finished turn: failed when it ended in an error, done when it is the newest turn, resting when it is
//   an older one (so a long chat is not a wall of check marks). An error stays visible on any turn.
// - The newest turn stays working while work it started in the background still runs (`behind`).
// - The newest turn of a chat that failed before it could end is failed too.
// VI: Trạng thái của một lượt.
// VI: - Lượt đang chạy (`live`): chờ người dùng khi chat `waiting` hoặc có thẻ xin quyền đang mở; suy nghĩ khi chưa làm
// VI:   gì hay bước đang mở là một đoạn suy nghĩ; còn lại là làm việc.
// VI: - Lượt đã xong: lỗi nếu kết thúc bằng lỗi, xong nếu là lượt mới nhất, nghỉ nếu là lượt cũ (để chat dài không thành
// VI:   một bức tường dấu tick). Lỗi vẫn hiện ở mọi lượt.
// VI: - Lượt mới nhất vẫn là đang làm khi việc nó cho chạy nền còn chạy (`behind`).
// VI: - Lượt mới nhất của chat lỗi trước khi kịp kết thúc cũng là lỗi.
export function turnMood(
   turn: Turn,
   options: { live: boolean; newest: boolean; status?: ChatStatus; approvalPending?: boolean; behind?: boolean }
): BotMood {
   const { live, newest, status, approvalPending, behind } = options;
   if (live) {
      if (approvalPending || status === 'waiting') return 'waiting';
      const last = turn.work[turn.work.length - 1];
      if (!last || (last.kind === 'thinking' && !last.done)) return 'thinking';
      return 'working';
   }
   const { end } = turn;
   if (end) {
      if (end.isError && end.error && end.error !== STOPPED) return 'failed';
      if (newest && behind) return approvalPending ? 'waiting' : 'working';
      return newest ? 'done' : 'idle';
   }
   return newest && status === 'failed' ? 'failed' : 'idle';
}

// The mood of a chat: that of its newest turn, as the chat pane groups the records into turns. What the pane
// does not draw (a bot's silent [quiet], a card still waiting) is not a step.
// VI: Trạng thái của một chat: của lượt mới nhất, theo cách khung chat gom bản ghi thành lượt. Thứ khung chat không vẽ
// VI: ([quiet] im lặng của bot, thẻ còn đang chờ) không tính là một bước.
export function chatMood(records: ChatRecord[], state?: Pick<ChatState, 'status' | 'background'>): BotMood {
   const status = state?.status;
   const last = records.at(-1);
   const end = last?.kind === 'turn' ? last : undefined;
   const said = end ? records.slice(0, -1) : records;
   const work = said
      .slice(said.findLastIndex(({ kind }) => kind === 'user' || kind === 'turn') + 1)
      .filter(
         (record) =>
            !(record.kind === 'text' && !record.parent && isQuiet(record.text)) &&
            !(record.kind === 'approval' && record.state === 'pending')
      );
   return turnMood(
      { work, end },
      {
         live: !!status && status !== 'idle' && status !== 'failed',
         newest: true,
         status,
         behind: runsBehind(state),
         approvalPending: records.some((record) => record.kind === 'approval' && record.state === 'pending'),
      }
   );
}

// A bot in the sidebar, from the counts it already has: something needs the person, or something runs.
// VI: Bot trong sidebar, từ các số đã có: có việc cần người dùng, hoặc có việc đang chạy.
export function botMood(bot: { needsYou: number; waiting: number; working: number }): BotMood {
   if (bot.needsYou > 0 || bot.waiting > 0) return 'waiting';
   return bot.working > 0 ? 'working' : 'idle';
}

// Only a run in progress moves continuously; done and failed move once, on the newest turn. A rest never moves.
// VI: Chỉ lượt đang chạy mới chuyển động liên tục; xong và lỗi chuyển động một lần, ở lượt mới nhất. Nghỉ thì đứng yên.
export function motionOf(mood: BotMood, live: boolean, newest: boolean): 'live' | 'once' | undefined {
   if (live && (mood === 'thinking' || mood === 'working' || mood === 'waiting')) return 'live';
   if (newest && (mood === 'done' || mood === 'failed')) return 'once';
   return undefined;
}

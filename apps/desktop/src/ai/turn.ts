// One turn of a chat, cut out of its records, for the group chats (DTD-2050): the daemon (rooms.ts) asks what a bot said
// last and whether it did any steps, the room's page (RoomPage.tsx) draws them. Both ask here, so they agree.
// VI: Một lượt của chat, cắt ra từ các bản ghi, cho group chat (DTD-2050): daemon (rooms.ts) hỏi bot nói gì sau cùng và có làm
// VI: bước nào không, trang của phòng (RoomPage.tsx) vẽ chúng. Cả hai hỏi ở đây nên luôn khớp nhau.
import { QUIET } from './bot-types';
import type { ChatRecord } from './types';

// The error of a turn that the end of its session cut off, as chat.ts writes it in the record; the window shows it in both languages.
// VI: Lỗi của lượt bị ngắt vì phiên của nó kết thúc, như chat.ts ghi vào bản ghi; cửa sổ hiện nó bằng cả hai ngôn ngữ.
export const CUT = { vi: 'Bị ngắt: phiên đã dừng trước khi lượt này xong.', en: 'Interrupted: the session stopped before this turn ended.' };

// The records of the turn that the `turn` record with this id ended, or of the one running now; neither includes that
// record. A room's post always opens a turn, so what a turn cut off by a restart left before it is not part of this one.
// Nothing when the record is no longer kept.
// VI: Các bản ghi của lượt mà bản ghi `turn` có id này kết thúc, hoặc của lượt đang chạy; không gồm chính bản ghi đó. Bài của
// VI: phòng luôn mở một lượt, nên những gì lượt bị ngắt do khởi động lại để lại trước nó không thuộc lượt này. Rỗng khi bản ghi
// VI: không còn được giữ.
export function turnOf(records: ChatRecord[], turnId?: string) {
   const end = turnId === undefined ? records.length : records.findIndex((record) => record.kind === 'turn' && record.id === turnId);
   if (end < 0) return [];
   const before = records.slice(0, end);
   return before.slice(before.findLastIndex((record) => record.kind === 'turn' || (record.kind === 'bot' && record.event === 'room')) + 1);
}

// What an agent said last in a turn: the words after its last step, or its last words.
// VI: Lời cuối của agent trong một lượt: phần chữ sau bước cuối cùng, hoặc những lời cuối.
function lastSaid(records: ChatRecord[]) {
   const said: Extract<ChatRecord, { kind: 'text' }>[] = [];
   for (const record of records.toReversed()) {
      if (record.kind === 'text' && !record.parent) said.unshift(record);
      else if (record.kind === 'turn' || (said.length && (record.kind === 'tool' || record.kind === 'thinking'))) break;
   }
   return said;
}
export const lastWords = (records: ChatRecord[]) => lastSaid(records).map(({ text }) => text).join('\n\n').trim();

// What a room shows of a turn. Out: an answer of only [quiet], also while it is still being written; a question that waits,
// which has its card; a thought without words; and the last words, unless `words`, as they are the post itself.
// VI: Những gì phòng hiện của một lượt. Bỏ: câu trả lời chỉ có [quiet], kể cả khi còn đang viết; câu hỏi đang chờ, vốn có thẻ
// VI: riêng; suy nghĩ không có chữ; và những lời cuối, trừ khi có `words`, vì chúng chính là bài đăng.
export function workOf(turn: ChatRecord[], words: boolean) {
   const said: ChatRecord[] = words ? [] : lastSaid(turn);
   return turn.filter((record) => {
      if (record.kind === 'text' && !record.parent) return !QUIET.startsWith(record.text.trim()) && !said.includes(record);
      return !(record.kind === 'approval' && record.state === 'pending') && !(record.kind === 'thinking' && !record.text);
   });
}

// Whether there is anything to fold: cards and notices alone are not steps, as in the bot's own chat.
// VI: Có gì để gấp hay không: chỉ có thẻ và thông báo thì không phải là bước, như trong chat riêng của bot.
export const hasSteps = (work: ChatRecord[]) => work.some(({ kind }) => kind !== 'notice' && kind !== 'orchestration' && kind !== 'bot');

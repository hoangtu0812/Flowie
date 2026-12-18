// What a chat shows once it is opened: the daemon's snapshot, plus the events that reached the pane while the
// open was on its way and are newer than that snapshot. The main process hands a chat's events on at once but its
// answer to an open a moment later, so an event sent after the snapshot was taken can arrive before it; an event
// sent before can also still be on its way. Every event and snapshot carries its place among the daemon's messages
// (`seq`, from daemon-link.ts), so only an event placed after the snapshot is laid over it, in the order the events
// came; an older one never brings back what the snapshot already moved past (a request that was answered, a state
// that changed). While an open waits, each record keeps only its newest version, so the wait holds no more than the
// chat itself. Closing a chat drops its opens: a snapshot that comes back afterwards, or one older than what is
// shown, changes nothing.
// VI: Những gì chat hiện khi được mở: snapshot của daemon, cộng các sự kiện tới pane trong lúc lời mở đang đi và
// VI: mới hơn snapshot đó. Tiến trình chính chuyển sự kiện của chat đi ngay nhưng câu trả lời cho lời mở thì chậm một
// VI: nhịp, nên sự kiện gửi sau lúc chụp snapshot có thể tới trước nó; sự kiện gửi trước lúc chụp cũng có thể còn đang
// VI: đi. Mỗi sự kiện và snapshot mang vị trí của nó giữa các message của daemon (`seq`, từ daemon-link.ts), nên chỉ
// VI: sự kiện nằm sau snapshot mới được đặt lên nó, theo thứ tự tới; sự kiện cũ hơn không bao giờ đưa lại thứ snapshot
// VI: đã vượt qua (một yêu cầu đã được trả lời, một trạng thái đã đổi). Trong lúc chờ mở, mỗi bản ghi chỉ giữ bản mới
// VI: nhất, nên việc chờ không giữ nhiều hơn chính chat đó. Đóng chat thì bỏ các lời mở của nó: snapshot về sau đó, hoặc
// VI: cũ hơn cái đang hiện, không thay đổi gì.
import type { ChatRecord, ChatState, OpenedChat } from '../ai/types';

export type ChatView = { state: ChatState; records: ChatRecord[]; partial?: boolean };
type Opening = { state?: { seq: number; state: ChatState }; records: Map<string, { seq: number; record: ChatRecord }> };

export function chatFeed() {
   const waiting = new Map<string, Set<Opening>>();
   // The place of the snapshot each chat shows. VI: Vị trí của snapshot mà mỗi chat đang hiện.
   const shown = new Map<string, number>();
   const done = (chatId: string, opening: Opening) => {
      const opens = waiting.get(chatId);
      if (!opens?.delete(opening)) return false;
      if (!opens.size) waiting.delete(chatId);
      return true;
   };
   return {
      begin(chatId: string) {
         const opening: Opening = { records: new Map() };
         waiting.set(chatId, (waiting.get(chatId) ?? new Set()).add(opening));
         return opening;
      },
      state(chatId: string, state: ChatState, seq: number) {
         for (const opening of waiting.get(chatId) ?? []) opening.state = { seq, state };
      },
      // A record keeps the place it first came in, so new records stay in the order they were added.
      // VI: Bản ghi giữ chỗ lúc nó tới lần đầu, nên các bản ghi mới giữ đúng thứ tự được thêm.
      record(chatId: string, record: ChatRecord, seq: number) {
         for (const opening of waiting.get(chatId) ?? []) opening.records.set(record.id, { seq, record });
      },
      // The view to show for a finished open, or undefined when the chat was closed meanwhile or already shows a
      // newer snapshot. VI: View để hiện cho lời mở đã xong, hoặc undefined khi chat đã bị đóng trong lúc đó hay
      // VI: đang hiện snapshot mới hơn.
      end(chatId: string, opening: Opening, { records, seq, ...state }: OpenedChat): ChatView | undefined {
         if (!done(chatId, opening) || (shown.get(chatId) ?? 0) > seq) return undefined;
         shown.set(chatId, seq);
         let list = records;
         for (const late of opening.records.values()) if (late.seq > seq) list = upsert(list, late.record);
         return { state: opening.state && opening.state.seq > seq ? opening.state.state : state, records: list };
      },
      fail(chatId: string, opening: Opening) {
         done(chatId, opening);
      },
      close(chatId: string) {
         waiting.delete(chatId);
         shown.delete(chatId);
      },
      // Versions held for the opens of a chat, for the tests. VI: Số phiên bản đang giữ cho các lời mở của chat, cho test.
      held(chatId: string) {
         return [...(waiting.get(chatId) ?? [])].reduce((sum, opening) => sum + opening.records.size + (opening.state ? 1 : 0), 0);
      },
   };
}

// A record replaces the one with its id, or comes last; a new list, the given one is left as it is.
// VI: Bản ghi thay bản cùng id, hoặc thêm vào cuối; trả danh sách mới, danh sách đưa vào giữ nguyên.
export function upsert(list: ChatRecord[], record: ChatRecord) {
   const records = list.slice();
   let index = records.length - 1;
   while (index >= 0 && records[index].id !== record.id) index -= 1;
   if (index >= 0) records[index] = record;
   else records.push(record);
   return records;
}

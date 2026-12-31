// What a chat shows once it is opened: the daemon's snapshot, plus the events that reached the pane while the
// open was on its way and are newer than that snapshot. The main process hands a chat's events on at once but its
// answer to an open a moment later, so an event sent after the snapshot was taken can arrive before it; an event
// sent before can also still be on its way. Every event and snapshot carries its place in the order the daemon made
// them (`order`, from daemon.ts), so only an event placed after the snapshot is laid over it, in the order the events
// came; an older one never brings back what the snapshot already moved past (a request that was answered, a state
// that changed). Places are compared only within one daemon (`epoch`): an event of another daemon than the snapshot's
// is of one that has stopped, since a stopping daemon fails the opens it has not answered, and a snapshot of a new
// daemon is always shown. An event or snapshot without a place, from a daemon older than this, is laid over as it
// comes, as before. While an open waits, each record keeps only its newest version, so the wait holds no more than
// the chat itself. Closing a chat drops its opens: a snapshot that comes back afterwards, or one older than what is
// shown, changes nothing. An event can also arrive after the snapshot that already has it: `stale` says so.
// VI: Những gì chat hiện khi được mở: snapshot của daemon, cộng các sự kiện tới pane trong lúc lời mở đang đi và
// VI: mới hơn snapshot đó. Tiến trình chính chuyển sự kiện của chat đi ngay nhưng câu trả lời cho lời mở thì chậm một
// VI: nhịp, nên sự kiện gửi sau lúc chụp snapshot có thể tới trước nó; sự kiện gửi trước lúc chụp cũng có thể còn đang
// VI: đi. Mỗi sự kiện và snapshot mang vị trí của nó theo thứ tự daemon tạo ra (`order`, từ daemon.ts), nên chỉ
// VI: sự kiện nằm sau snapshot mới được đặt lên nó, theo thứ tự tới; sự kiện cũ hơn không bao giờ đưa lại thứ snapshot
// VI: đã vượt qua (một yêu cầu đã được trả lời, một trạng thái đã đổi). Vị trí chỉ được so trong cùng một daemon
// VI: (`epoch`): sự kiện của daemon khác daemon của snapshot là của daemon đã dừng, vì daemon dừng thì các lời mở nó chưa
// VI: trả lời đều lỗi, và snapshot của daemon mới luôn được hiện. Sự kiện hay snapshot không có vị trí, từ daemon cũ hơn
// VI: thay đổi này, được đặt lên theo thứ tự tới như trước. Trong lúc chờ mở, mỗi bản ghi chỉ giữ bản mới
// VI: nhất, nên việc chờ không giữ nhiều hơn chính chat đó. Đóng chat thì bỏ các lời mở của nó: snapshot về sau đó, hoặc
// VI: cũ hơn cái đang hiện, không thay đổi gì. Sự kiện cũng có thể tới sau chính snapshot đã có nó: `stale` cho biết điều đó.
import { MOST_RECORDS, type ChatOrder, type ChatRecord, type ChatState, type OpenedChat } from '../ai/types';

export type ChatView = { state: ChatState; records: ChatRecord[]; partial?: boolean };
type Opening = { state?: { order?: ChatOrder; state: ChatState }; records: Map<string, { order?: ChatOrder; record: ChatRecord }> };

// Whether an event comes after a snapshot. VI: Sự kiện có tới sau snapshot hay không.
function after(event: ChatOrder | undefined, snapshot: ChatOrder | undefined) {
   if (!event || !snapshot) return true;
   return event.epoch === snapshot.epoch && event.seq > snapshot.seq;
}

export function chatFeed() {
   const waiting = new Map<string, Set<Opening>>();
   // The place of the snapshot each chat shows. VI: Vị trí của snapshot mà mỗi chat đang hiện.
   const shown = new Map<string, ChatOrder>();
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
      state(chatId: string, state: ChatState, order?: ChatOrder) {
         for (const opening of waiting.get(chatId) ?? []) opening.state = { order, state };
      },
      // A record keeps the place it first came in, so new records stay in the order they were added.
      // VI: Bản ghi giữ chỗ lúc nó tới lần đầu, nên các bản ghi mới giữ đúng thứ tự được thêm.
      record(chatId: string, record: ChatRecord, order?: ChatOrder) {
         for (const opening of waiting.get(chatId) ?? []) opening.records.set(`${record.kind} ${record.id}`, { order, record });
      },
      // The view to show for a finished open, or undefined when the chat was closed meanwhile or already shows a
      // newer snapshot. VI: View để hiện cho lời mở đã xong, hoặc undefined khi chat đã bị đóng trong lúc đó hay
      // VI: đang hiện snapshot mới hơn.
      end(chatId: string, opening: Opening, { records, order, ...state }: OpenedChat): ChatView | undefined {
         if (!done(chatId, opening)) return undefined;
         const before = shown.get(chatId);
         if (order && before && before.epoch === order.epoch && before.seq > order.seq) return undefined;
         if (order) shown.set(chatId, order);
         else shown.delete(chatId);
         let list = records;
         for (const late of opening.records.values()) if (after(late.order, order)) list = upsert(list, late.record);
         return { state: opening.state && after(opening.state.order, order) ? opening.state.state : state, records: list };
      },
      // Whether an event is one the snapshot on screen already has, so showing it would bring back an older state.
      // VI: Sự kiện có phải là thứ snapshot đang hiện đã có rồi không; hiện nó thì sẽ đưa trạng thái cũ hơn trở lại.
      stale(chatId: string, order?: ChatOrder) {
         const at = shown.get(chatId);
         return !!order && order.epoch === at?.epoch && order.seq <= at.seq;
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

// Events that may wait are put together and shown at most once in `wait` ms, whatever number of chats they come from: each showing draws the page
// (DTD-2397). The first after a rest is shown at once. One that may not wait takes all before it along, so the order they came in stays.
// VI: Các sự kiện chờ được thì được gom lại và hiện nhiều nhất một lần trong `wait` ms, dù đến từ bao nhiêu chat: mỗi lần hiện là một lần vẽ trang
// VI: (DTD-2397). Sự kiện đầu tiên sau lúc yên thì hiện ngay. Sự kiện không chờ được kéo theo mọi thứ trước nó, nên thứ tự tới được giữ nguyên.
export function gathered<T>(show: (all: T[]) => void, wait = 100) {
   let waiting: T[] = [];
   let timer: ReturnType<typeof setTimeout> | undefined;
   let last = -wait;
   const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      if (!waiting.length) return;
      const all = waiting;
      waiting = [];
      last = performance.now();
      show(all);
   };
   return {
      flush,
      add(one: T, mayWait: boolean) {
         waiting.push(one);
         const rest = last + wait - performance.now();
         if (!mayWait || rest <= 0) flush();
         else timer ??= setTimeout(flush, rest);
      },
   };
}
// The words and steps of a turn at work; a request, an end, a failure and what the person said are shown at once.
// VI: Chữ và các bước của lượt đang làm; yêu cầu xin quyền, lúc kết thúc, lỗi và lời của người dùng thì hiện ngay.
export const mayWait = ({ kind }: ChatRecord) => kind === 'text' || kind === 'thinking' || kind === 'tool';

// A record replaces the one of its kind with its id, or comes last; a new list, the given one is left as it is. By id alone a
// request of Claude Code, which has the id of its tool call, would write over that call.
// VI: Bản ghi thay bản cùng loại, cùng id, hoặc thêm vào cuối; trả danh sách mới, danh sách đưa vào giữ nguyên. Nếu chỉ theo id thì
// VI: yêu cầu của Claude Code, vốn mang id của lần gọi tool, sẽ ghi đè lên chính lần gọi đó.
// The oldest go as they do in the daemon, or a chat at work for days would grow without end. They go some hundreds at a time, so
// the page above a reader seldom changes. The words that began the turn the cut falls in stay: the turn is drawn under their id.
// VI: Bản ghi cũ nhất bị bỏ như ở daemon, nếu không chat làm việc nhiều ngày sẽ phình mãi. Mỗi lần bỏ vài trăm, để
// VI: phần trang phía trên người đọc ít khi đổi. Lời mở đầu của lượt bị cắt ngang thì ở lại: lượt được vẽ theo id của nó.
export function upsert(list: ChatRecord[], record: ChatRecord) {
   const records = list.slice();
   let index = records.length - 1;
   while (index >= 0 && (records[index].id !== record.id || records[index].kind !== record.kind)) index -= 1;
   if (index >= 0) records[index] = record;
   else records.push(record);
   if (records.length <= MOST_RECORDS + 300) return records;
   const old = records.splice(0, records.length - MOST_RECORDS);
   const start = old.findLast((one) => one.kind === 'turn' || (one.kind === 'user' && !one.joined));
   return start?.kind === 'user' ? [start, ...records] : records;
}

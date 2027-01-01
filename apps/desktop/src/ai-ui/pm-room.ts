// The rooms of the projects' PMs (DTD-2429) as the daemon tells them, and what the person has not sent yet. What the window makes of a room is in
// pm-items.ts.
// VI: Phòng PM của các dự án (DTD-2429) theo lời daemon, và những gì người dùng chưa gửi. Cửa sổ dựng gì từ một phòng thì nằm ở pm-items.ts.
import { create } from 'zustand';
import type { Commands, PmRoom, RoomLine } from '../ai/flow-plan';
import { api } from './api';

export * from './pm-items';

// `rooms` is undefined until the daemon answered once; a daemon without PM rooms leaves it empty and the older room is shown. `words`: what
// the person has not sent, by desk, so a task given elsewhere can be put there. `call` asks a desk's room to come up with its box in focus. `asking`: the chats
// whose requests a room on the screen shows, by desk, so the corner does not show them again (ReplyCard.tsx).
// VI: `rooms` là undefined tới khi daemon trả lời lần đầu; daemon chưa có phòng PM thì để trống và phòng cũ được hiện. `words`: chữ chưa gửi theo
// VI: từng bàn, để task được giao ở nơi khác đặt vào đó. `call` yêu cầu phòng của một bàn hiện lên với ô nhập được chọn. `asking`: các chat
// VI: có yêu cầu đang hiện trong một phòng trên màn hình, theo từng bàn, để góc không hiện lại chúng (ReplyCard.tsx).
// `picked`: how commands run, chosen on the card of a first plan and not said to the daemon before the yes, by desk. VI: `picked`: cách chạy lệnh đã chọn trên thẻ kế hoạch đầu tiên, chưa báo daemon trước khi có lời đồng ý, theo từng bàn.
type Pm = { picked: Record<string, Commands | undefined>; rooms?: PmRoom[]; lines: Record<string, RoomLine[] | undefined>; words: Record<string, string | undefined>; call?: string; asking: Record<string, string[]> };
export const usePm = create<Pm>(() => ({ lines: {}, words: {}, asking: {}, picked: {} }));

let asked = 0;
export function refreshRooms(): Promise<void> {
   const at = ++asked;
   // Only the newest question counts, and one that failed takes away nothing that is shown.
   // VI: Chỉ câu hỏi mới nhất được tính, và câu hỏi bị lỗi không lấy đi thứ đang hiện.
   return api.pm.rooms().then(
      (rooms) => void (at === asked && usePm.setState({ rooms })),
      () => void (at === asked && usePm.setState(({ rooms }) => ({ rooms: rooms ?? [] })))
   );
}

// The PM takes nothing before its room was opened in the daemon that runs now; that it has a chat says nothing of it, since the chat outlives the
// daemon. Each visit opens it, and what is sent waits for the newest opening, or makes one when there is none.
// VI: PM chưa nhận gì khi phòng chưa được mở trong daemon đang chạy; việc nó có chat không nói lên điều đó, vì chat còn lại sau khi daemon tắt. Mỗi
// VI: lần vào phòng là một lần mở, và những gì gửi đi chờ lần mở mới nhất, hoặc tự mở khi chưa có lần nào.
const openings = new Map<string, Promise<void>>();
export function enter(desk: string): Promise<void> {
   const at = api.pm.open(desk).then(refreshRooms);
   openings.set(desk, at);
   at.catch(() => openings.get(desk) === at && openings.delete(desk));
   return at;
}
export const opened = (desk: string) => openings.get(desk) ?? enter(desk);
// Another daemon runs now. VI: Một daemon khác đang chạy.
export const forgetOpened = () => openings.clear();

// Read on from the last line known, one reading at a time, so no line is there twice. VI: Đọc tiếp từ dòng cuối đã biết, mỗi lúc một lần đọc, để không dòng nào có hai lần.
const reading = new Map<string, Promise<void>>();
export function readLines(desk: string): Promise<void> {
   const next = (reading.get(desk) ?? Promise.resolve()).then(async () => {
      const had = usePm.getState().lines[desk];
      const more = await api.pm.log(desk, had?.at(-1)?.n ?? 0);
      if (more.length || !had) usePm.setState(({ lines }) => ({ lines: { ...lines, [desk]: [...(had ?? []), ...more] } }));
      // Without its journal the room still shows what is open; the next change reads again. VI: Không có nhật ký thì phòng vẫn hiện những gì còn mở; thay đổi kế tiếp sẽ đọc lại.
   }).catch(() => usePm.setState(({ lines }) => ({ lines: { ...lines, [desk]: lines[desk] ?? [] } })));
   reading.set(desk, next);
   return next;
}

export const setWords = (desk: string, text: string) => usePm.setState(({ words }) => ({ words: { ...words, [desk]: text } }));
// A task from elsewhere joins what is typed already; nothing is sent. VI: Task từ nơi khác nối vào phần đã gõ; không gì được gửi đi.
export const withTask = (typed: string, task?: { identifier?: string; title: string }) => [typed.trimEnd(), task && [task.identifier, task.title].filter(Boolean).join(': ')].filter(Boolean).join('\n');


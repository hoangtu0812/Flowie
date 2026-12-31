// When chats that are not open last came to rest, read from their journals without opening them, so the list can put finished ones away
// right after the app starts. A chat that was cut off, still has a message waiting or never had a turn is not at rest and is left out.
// VI: Các chat chưa mở đã nghỉ từ lúc nào, đọc từ journal mà không mở chat, để danh sách cất được chat đã xong ngay khi app khởi động. Chat bị
// VI: ngắt giữa chừng, còn tin đang chờ hoặc chưa có lượt nào thì không tính là nghỉ và bị bỏ qua.
import { open, readFile } from 'node:fs/promises';

// The two ends of a journal as chat.ts writes it: what the chat waits for stands before its records, and the last turn near its end. The
// middle can be tens of megabytes and is not read. `head` and `tail` may be the same text. An end that does not show what is asked for tells
// nothing, and the chat then stays in the list.
// VI: Hai đầu của một journal như chat.ts ghi: những gì chat đang chờ đứng trước các bản ghi, còn lượt cuối nằm gần cuối. Phần giữa có thể tới
// VI: hàng chục MB và không được đọc. `head` và `tail` có thể là cùng một đoạn chữ. Đầu nào không cho thấy điều cần biết thì không kết luận gì, và
// VI: chat vẫn ở lại danh sách.
export function isAtRest(head: string, tail = head) {
   const records = head.indexOf('"records":');
   const before = head.slice(0, records);
   // `next`: it waits to move to another branch; `stuck`: it could not, and the person has yet to choose (DTD-2402).
   // VI: `next`: chat đang chờ chuyển sang nhánh khác; `stuck`: chưa chuyển được và người dùng chưa chọn lại (DTD-2402).
   if (records < 0 || /"turnStartedAt":\d|"queued":\[(?!\])|"(next|stuck)":[^n]/.test(before)) return false;
   const last = tail.lastIndexOf('{"kind":"turn"');
   if (last < 0) return false;
   const [turn, ...after] = tail.slice(last).split(/,(?=\{"kind":")/);
   return !turn!.includes('"isError":true') && !after.some((one) => one.startsWith('{"kind":"user"'));
}

const END = 64 * 1024;
async function endsOf(file: string) {
   const handle = await open(file);
   try {
      const { size, mtimeMs } = await handle.stat();
      const read = async (from: number) => {
         const { buffer, bytesRead } = await handle.read(Buffer.alloc(Math.min(END, size)), 0, Math.min(END, size), from);
         return buffer.toString('utf8', 0, bytesRead);
      };
      const head = await read(0);
      return { head, tail: size > END ? await read(size - END) : head, mtimeMs };
   } finally {
      await handle.close();
   }
}

// A move to another branch that is still to be put back (chat-move.ts), so the chat takes no message; only the note about that move says it.
// A note that cannot be read is taken for one. VI: Một lần chuyển nhánh còn phải trả lại (chat-move.ts), nên chat chưa nhận tin; chỉ ghi chép về
// VI: lần chuyển đó cho biết. Ghi chép không đọc được cũng tính là vậy.
async function isHeld(move: string) {
   try {
      return (JSON.parse(await readFile(move, 'utf8')) as { step?: string }).step !== 'done';
   } catch (cause) {
      return (cause as NodeJS.ErrnoException).code !== 'ENOENT';
   }
}

// `move`: where the note about the chat's last move is, if it ever moved. VI: `move`: nơi để ghi chép về lần chuyển gần nhất của chat, nếu nó từng chuyển.
export async function restsOf(files: { id: string; file: string; move?: string }[]): Promise<Record<string, number>> {
   const rests: Record<string, number> = {};
   for (const { id, file, move } of files) {
      try {
         const { head, tail, mtimeMs } = await endsOf(file);
         // It is last written as its turn ends. VI: Nó được ghi lần cuối khi lượt kết thúc.
         if (isAtRest(head, tail) && !(move && (await isHeld(move)))) rests[id] = Math.round(mtimeMs);
      } catch {
         // Nothing kept of it, so nothing is known. VI: Không lưu gì về nó, nên không biết gì.
      }
   }
   return rests;
}

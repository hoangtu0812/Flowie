// When chats that are not open last came to rest, read from their journals without opening them, so the list can put finished ones away
// right after the app starts. A chat that was cut off, still has a message waiting or never had a turn is not at rest and is left out.
// VI: Các chat chưa mở đã nghỉ từ lúc nào, đọc từ journal mà không mở chat, để danh sách cất được chat đã xong ngay khi app khởi động. Chat bị
// VI: ngắt giữa chừng, còn tin đang chờ hoặc chưa có lượt nào thì không tính là nghỉ và bị bỏ qua.
import { readFile, stat } from 'node:fs/promises';

// `text` as chat.ts writes it: what the chat waits for stands before its records. Not parsed, since a long journal is slow to read as JSON.
// VI: `text` như chat.ts ghi: những gì chat đang chờ đứng trước các bản ghi. Không parse, vì journal dài thì đọc JSON chậm.
export function isAtRest(text: string) {
   const records = text.indexOf('"records":');
   const head = text.slice(0, records);
   return records > 0 && text.includes('"kind":"turn"', records) && !/"turnStartedAt":\d/.test(head) && !/"queued":\[(?!\])/.test(head);
}

export async function restsOf(files: { id: string; file: string }[]): Promise<Record<string, number>> {
   const rests: Record<string, number> = {};
   for (const { id, file } of files) {
      try {
         // It is last written as its turn ends. VI: Nó được ghi lần cuối khi lượt kết thúc.
         if (isAtRest(await readFile(file, 'utf8'))) rests[id] = Math.round((await stat(file)).mtimeMs);
      } catch {
         // Nothing kept of it, so nothing is known. VI: Không lưu gì về nó, nên không biết gì.
      }
   }
   return rests;
}

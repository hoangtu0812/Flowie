// Which worktree each chat works in, as its journal says (chat.ts), read without opening the chat. A chat can move while no window is open,
// and the tabs a window saved then still name the old place.
// VI: Mỗi chat đang làm việc ở worktree nào, theo journal của nó (chat.ts), đọc mà không mở chat. Chat có thể chuyển chỗ khi không cửa sổ nào
// VI: mở, và lúc đó các tab cửa sổ đã lưu vẫn ghi nơi cũ.
import { open } from 'node:fs/promises';

// The place stands before everything that grows, and a journal can be many megabytes. VI: Nơi làm việc đứng trước mọi phần dài ra theo thời gian, mà journal có thể tới nhiều megabyte.
const HEAD = 16 * 1024;

export async function placesOf(files: { id: string; file: string }[]): Promise<Record<string, string>> {
   const places: Record<string, string> = {};
   for (const { id, file } of files) {
      const read = await open(file).catch(() => undefined);
      if (!read) continue;
      try {
         const { buffer, bytesRead } = await read.read(Buffer.alloc(HEAD), 0, HEAD, 0);
         const text = buffer.toString('utf8', 0, bytesRead);
         const place = /^\{"chatId":"[^"]*","worktreeId":("(?:[^"\\]|\\.)*")/.exec(text)?.[1];
         if (place) places[id] = JSON.parse(place) as string;
      } catch {
         // It cannot be read, so nothing is known of it. VI: Không đọc được nên không biết gì về nó.
      } finally {
         await read.close();
      }
   }
   return places;
}

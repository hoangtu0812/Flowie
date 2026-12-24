// The one way Flowie changes what a bot wrote or its owner edits in the bot's home: SOUL.md, MEMORY.md,
// memory/<topic>.md and avatar.png (DTD-1803). A bot's agent writes the same files at the same time and can put links
// in the folder, so a write never goes through a link, never replaces a version the writer has not seen, and leaves
// either the old file whole or the new one.
// VI: Cách duy nhất Flowie đổi những gì bot viết hay chủ bot sửa trong nhà của bot: SOUL.md, MEMORY.md,
// VI: memory/<chủ đề>.md và avatar.png (DTD-1803). Agent của bot cũng ghi các file này cùng lúc và có thể đặt liên kết
// VI: trong thư mục, nên lần ghi không bao giờ đi qua liên kết, không bao giờ thay một phiên bản người ghi chưa thấy, và
// VI: để lại trọn file cũ hoặc trọn file mới.
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Problem } from './git';
import { writeWhole } from './whole-file';

const NAMES = /^(SOUL\.md|MEMORY\.md|avatar\.png|memory\/[\p{L}\p{N}_][\p{L}\p{N}_. -]*\.md)$/u;

// The file changed after the writer read it. VI: File đã đổi sau khi người ghi đọc nó.
export class Conflict extends Problem {
   constructor() {
      super('File đã đổi từ lúc bạn mở.', 'The file changed since you opened it.');
   }
}

export type BotFile = { text: string; version: string };

const isMissing = (cause: unknown) => (cause as NodeJS.ErrnoException).code === 'ENOENT';

export function botFilePath(home: string, name: string) {
   if (!NAMES.test(name)) throw new Problem('Không có file này của bot.', 'The bot has no such file.');
   return join(home, name);
}

// The text and its version, empty for a missing file. VI: Nội dung và phiên bản, rỗng khi file không có.
export function readBotFile(home: string, name: string): BotFile {
   try {
      const bytes = readFileSync(botFilePath(home, name));
      return { text: bytes.toString('utf8'), version: createHash('sha256').update(bytes).digest('hex') };
   } catch (cause) {
      if (isMissing(cause)) return { text: '', version: '' };
      throw cause;
   }
}

// Refuses a home or memory folder that is a link: its files would land where the link points.
// VI: Từ chối khi nhà của bot hay thư mục memory là liên kết: file sẽ nằm ở nơi liên kết trỏ tới.
export function realHome(home: string) {
   for (const folder of [home, join(home, 'memory')]) {
      mkdirSync(folder, { recursive: true });
      if (!lstatSync(folder).isDirectory()) {
         throw new Problem('Thư mục của bot là một liên kết nên không ghi gì.', "The bot's folder is a link, so nothing was written.");
      }
   }
}

// Replaces the whole file; with `expected`, only while the file still is that version, checked again before every try.
// shortcut: another process can still write between that check and the rename, lock the file if agents ever take locks.
// VI: Thay trọn file; có `expected` thì chỉ khi file vẫn là phiên bản đó, kiểm lại trước mỗi lần thử.
// VI: shortcut: tiến trình khác vẫn có thể ghi giữa lần kiểm đó và lúc đổi tên, hãy khoá file nếu sau này agent biết dùng khoá.
export function replaceBotFile(home: string, name: string, data: string | Uint8Array, expected?: string) {
   const file = botFilePath(home, name);
   const guard = () => {
      realHome(home);
      if (expected !== undefined && readBotFile(home, name).version !== expected) throw new Conflict();
   };
   guard();
   try {
      writeWhole(file, data, { guard });
   } catch (cause) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes((cause as NodeJS.ErrnoException).code ?? '')) throw cause;
      throw new Problem('File đang được chương trình khác dùng nên chưa lưu. Hãy thử lại.', 'Another program is using the file, so it was not saved. Try again.');
   }
}

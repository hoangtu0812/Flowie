// Writes a file whole: to a temporary file first, then renamed over the old one, so a crash never
// leaves half of it. On Windows the rename fails while another process has the file open for a
// moment (the app, the daemon or a reader); it is tried again, and as a last resort the file is
// written in place rather than the change being lost. It never writes through a link: an agent can put one in a
// folder Flowie writes to (its themes), and that would change a file somewhere else.
// VI: Ghi trọn một file: ghi file tạm trước rồi đổi tên đè lên file cũ, để có sập cũng không để lại nửa file.
// VI: Trên Windows việc đổi tên lỗi khi tiến trình khác đang mở file trong chốc lát (app, daemon hay người đọc);
// VI: nó được thử lại, và cuối cùng thì ghi thẳng vào file thay vì để mất thay đổi. Nó không bao giờ ghi qua một liên kết:
// VI: agent có thể đặt liên kết trong thư mục Flowie ghi vào (theme của nó), và như vậy sẽ làm đổi một file ở nơi khác.
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const pause = new Int32Array(new SharedArrayBuffer(4));

// Renames a file that cannot be understood, so that what is written in its place loses nothing, and says its new name.
// VI: Đổi tên một file không hiểu được, để thứ ghi vào chỗ nó không làm mất gì, và cho biết tên mới của nó.
export function setAside(file: string) {
   const aside = existsSync(`${file}.damaged`) ? `${file}.damaged-${Date.now()}` : `${file}.damaged`;
   renameSync(file, aside);
   return aside;
}

// `flush` waits for the disk to have it. `guard` runs before every try and stops the write by throwing; with it the
// file is never written in place, since nothing can be checked while that happens.
// VI: `flush` chờ tới khi đĩa đã có dữ liệu. `guard` chạy trước mỗi lần thử và dừng việc ghi bằng cách ném lỗi; có nó thì
// VI: không bao giờ ghi thẳng vào file, vì trong lúc đó không kiểm được gì.
export function writeWhole(
   file: string,
   text: string | Uint8Array,
   { guard, ...options }: { mode?: number; flush?: boolean; guard?: () => void } = {}
) {
   // A name nobody can guess, and `wx` refuses one that exists. VI: Tên không ai đoán được, và `wx` từ chối tên đã có.
   const temporary = `${file}.${randomUUID()}.tmp`;
   try {
      writeFileSync(temporary, text, { ...options, flag: 'wx' });
   } catch (cause) {
      rmSync(temporary, { force: true });
      throw cause;
   }
   for (let turn = 0; turn < 6; turn += 1) {
      try {
         guard?.();
         renameSync(temporary, file);
         return;
      } catch (cause) {
         const code = (cause as NodeJS.ErrnoException).code;
         const target = turn === 5 ? lstatSync(file, { throwIfNoEntry: false }) : undefined;
         if ((code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') || (turn === 5 && guard) || (target && (!target.isFile() || target.nlink > 1))) {
            rmSync(temporary, { force: true });
            throw cause;
         }
         Atomics.wait(pause, 0, 0, 25 * (turn + 1));
      }
   }
   rmSync(temporary, { force: true });
   writeFileSync(file, text, options);
}

// Deletes what `writeWhole` left beside `file` when the app was killed in the middle of it: names only it gives.
// VI: Xoá thứ `writeWhole` để lại cạnh `file` khi app bị tắt giữa chừng: những tên chỉ nó mới đặt.
export function dropTemporaries(file: string) {
   const [folder, name] = [dirname(file), basename(file)];
   if (!existsSync(folder)) return;
   for (const one of readdirSync(folder)) {
      if (!one.startsWith(`${name}.`) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/.test(one.slice(name.length + 1))) continue;
      try {
         rmSync(join(folder, one), { force: true });
      } catch {
         // Held by another program: a stray copy, which is no reason to stop. VI: Chương trình khác đang giữ: chỉ là bản thừa, không đáng để dừng lại.
      }
   }
}

// Whether the journal in `file` holds a conversation: one with no records, or damaged, does not. VI: Journal trong `file` có cuộc trò chuyện không: không có record nào, hay hỏng, thì không.
export function hasRecords(file: string) {
   try {
      return !!(JSON.parse(readFileSync(file, 'utf8')) as { records?: unknown[] } | null)?.records?.length;
   } catch (cause) {
      if ((cause as NodeJS.ErrnoException)?.code === 'ENOENT' || cause instanceof SyntaxError) return false;
      throw cause;
   }
}

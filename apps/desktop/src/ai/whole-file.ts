// Writes a file whole: to a temporary file first, then renamed over the old one, so a crash never
// leaves half of it. On Windows the rename fails while another process has the file open for a
// moment (the app, the daemon or a reader); it is tried again, and as a last resort the file is
// written in place rather than the change being lost.
// VI: Ghi trọn một file: ghi file tạm trước rồi đổi tên đè lên file cũ, để có sập cũng không để lại nửa file.
// VI: Trên Windows việc đổi tên lỗi khi tiến trình khác đang mở file trong chốc lát (app, daemon hay người đọc);
// VI: nó được thử lại, và cuối cùng thì ghi thẳng vào file thay vì để mất thay đổi.
import { renameSync, writeFileSync } from 'node:fs';

const pause = new Int32Array(new SharedArrayBuffer(4));

// `flush` waits for the disk to have it. VI: `flush` chờ tới khi đĩa đã có dữ liệu.
export function writeWhole(
   file: string,
   text: string | Uint8Array,
   options: { mode?: number; flush?: boolean } = {}
) {
   const temporary = `${file}.tmp`;
   writeFileSync(temporary, text, options);
   for (let turn = 0; turn < 6; turn += 1) {
      try {
         renameSync(temporary, file);
         return;
      } catch (cause) {
         const code = (cause as NodeJS.ErrnoException).code;
         if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw cause;
         Atomics.wait(pause, 0, 0, 25 * (turn + 1));
      }
   }
   writeFileSync(file, text, options);
}

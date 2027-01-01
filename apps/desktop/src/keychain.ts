// What Flowie seals with the system's own key: safeStorage, which is DPAPI on Windows and the item "Flowie Safe Storage" of the Keychain on macOS.
// The first process that needs that item makes it. When the app and its daemon, or two copies of the app, try that at once, one of them fails, and
// Electron keeps that failure until the process ends. So on macOS the first question of each process waits its turn (DTD-2448). Once it was answered
// the process asks no more, whatever the answer was. The turn never depends on the person: who waited LONGEST asks anyway, as macOS may be asking
// them about the other process right then, and nothing may stand still for that (DTD-1881).
// VI: Những gì Flowie niêm bằng khoá của chính hệ thống: safeStorage, trên Windows là DPAPI, trên macOS là mục "Flowie Safe Storage" trong Keychain.
// VI: Tiến trình đầu tiên cần mục đó sẽ tạo nó. Khi app và daemon, hoặc hai bản app, cùng làm việc đó một lúc thì một bên hỏng, và Electron giữ lỗi đó
// VI: tới khi tiến trình kết thúc. Nên trên macOS, câu hỏi đầu tiên của mỗi tiến trình phải chờ tới lượt (DTD-2448). Đã được trả lời rồi thì tiến trình
// VI: không hỏi nữa, dù câu trả lời là gì. Lượt không bao giờ phụ thuộc người dùng: chờ đủ LONGEST thì vẫn hỏi, vì có thể lúc đó macOS đang hỏi họ về
// VI: tiến trình kia, và không gì được đứng yên vì chuyện đó (DTD-1881).
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { safeStorage } from 'electron';
import { exists } from './ai/process-tree';

const LONGEST = 10_000;

// One that ended without giving its turn back holds nobody up. VI: Bên đã kết thúc mà chưa trả lượt thì không làm ai phải chờ.
function leftOver(file: string, longest: number) {
   try {
      return !exists(Number(readFileSync(file, 'utf8')) || process.pid) || Math.abs(Date.now() - statSync(file).mtimeMs) > longest;
   } catch {
      return false;
   }
}

// Where no file can be written there are no turns, as before. VI: Nơi không ghi được file thì không có lượt, như trước đây.
async function turn(file: string, longest: number) {
   const mine = String(process.pid);
   for (const end = Date.now() + longest; Date.now() < end; await new Promise((done) => setTimeout(done, 50))) {
      try {
         writeFileSync(file, mine, { flag: 'wx' });
         return () => {
            try {
               if (readFileSync(file, 'utf8') === mine) rmSync(file, { force: true });
            } catch {
               // Another process took it over. VI: Tiến trình khác đã lấy lượt.
            }
         };
      } catch (cause) {
         if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') break;
         if (leftOver(file, longest)) rmSync(file, { force: true });
      }
   }
   return () => {};
}

// `file` says whose turn it is; without one every question is asked at once. VI: `file` cho biết đang là lượt của ai; không có thì mọi câu hỏi được hỏi ngay.
export function inTurn(file?: string, longest = LONGEST) {
   let first: Promise<() => void> | undefined;
   return async <T>(ask: () => Promise<T>): Promise<T> => {
      if (!file) return ask();
      const over = await (first ??= turn(file, longest));
      try {
         return await ask();
      } finally {
         over();
      }
   };
}

// The account's own folder, whatever HOME says, as the Keychain is the account's too. VI: Thư mục của chính tài khoản, dù HOME ghi gì, vì Keychain cũng là của tài khoản.
const asked = inTurn(process.platform === 'darwin' && process.versions.electron ? join(userInfo().homedir, 'Library', 'Caches', 'io.flowie.first-key') : undefined);
export const seal = (text: string) => asked(() => safeStorage.encryptStringAsync(text));
export const unseal = async (sealed: Buffer) => (await asked(() => safeStorage.decryptStringAsync(sealed))).result;

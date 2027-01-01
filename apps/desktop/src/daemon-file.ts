// What the app and the session daemon agree on through files in the profile: daemon.json says where the running
// daemon listens, and daemon.lock says which process may serve the profile. One daemon at a time: two would write the
// same chats, mail and phone keys. The lock stays when the daemon ends, so whoever comes next can wait for that very
// process to be gone (a new one started before that, on a new profile, loses the paired phones, because Electron had
// not yet written the key they are sealed with). It is taken over only once its process is proven gone.
// VI: Những gì app và daemon phiên thống nhất qua file trong profile: daemon.json cho biết daemon đang chạy nghe ở đâu, và
// VI: daemon.lock cho biết tiến trình nào được phục vụ profile. Mỗi lúc một daemon: hai daemon sẽ cùng ghi một bộ chat, thư
// VI: và khoá điện thoại. Khoá vẫn ở lại khi daemon kết thúc, để bên tới sau chờ được đúng tiến trình đó mất hẳn (daemon mới
// VI: mở trước lúc đó, trên profile mới, sẽ mất các điện thoại đã ghép, vì Electron chưa kịp ghi khoá niêm chúng). Khoá chỉ bị
// VI: lấy lại khi tiến trình của nó đã được chứng minh là không còn.
import { randomUUID } from 'node:crypto';
import { linkSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { exists, identities, type Identity } from './ai/process-tree';

// 2: the app and the CLI have tokens of their own. VI: 2: app và CLI có token riêng.
export const PROTOCOL = 2;

export type DaemonFile = {
   pid: number;
   pipe: string;
   token: string;
   version: string;
   protocol: number;
};
export const daemonFile = (home: string) => join(home, 'daemon.json');

// What the daemon runs, as the app needs to know it without asking. VI: Những gì daemon đang chạy, để app biết mà không phải hỏi.
export type DaemonState = {
   ptys: { id: string; worktreeId: string; paneKey: string; alive: boolean }[];
   working: number;
   // Agents working in terminals; absent from an older daemon. VI: Agent đang làm trong terminal; daemon cũ không có.
   inTerminals?: number;
   // Those there that wait for the person's answer in the middle of a turn. VI: Các agent ở đó đang chờ người dùng trả lời giữa lượt.
   askingInTerminals?: number;
   // Jobs of a PM that go from step to step only while the app is open; absent from an older daemon. VI: Các việc của PM chỉ đi từ bước này sang bước khác khi app đang mở; daemon cũ không có.
   jobs?: number;
   // Its automations stand on their own, and it opens the chats of versions before 0.42.0; absent from a daemon of those (old-bots.ts).
   // VI: Automation của nó tự đứng được, và nó mở được chat của các bản trước 0.42.0; daemon của các bản đó không có (old-bots.ts).
   ownAutomations?: true;
};

type Lock = { pid: number; at: number; nonce: string };
const lockFile = (home: string) => join(home, 'daemon.lock');
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function readLock(file: string): Lock | undefined {
   try {
      const lock = JSON.parse(readFileSync(file, 'utf8')) as Lock;
      return typeof lock?.pid === 'number' && typeof lock.at === 'number' ? lock : undefined;
   } catch {
      return undefined;
   }
}

// When a process started, where the system says it as a time. VI: Thời điểm tiến trình bắt đầu, ở nơi hệ thống cho biết dưới dạng giờ.
function startedMs({ startedAt }: Identity) {
   if (process.platform === 'win32') return Number(startedAt) / 10_000 - 11_644_473_600_000;
   if (process.platform === 'darwin') return Date.parse(`${startedAt} UTC`);
   return NaN;
}

// Whether the process that took the lock still runs. Its pid may have gone to another process since: one from before
// the computer started, or a process younger than the lock, is not it.
// VI: Tiến trình đã giữ khoá còn chạy không. Pid của nó có thể đã về tay tiến trình khác: khoá có từ trước khi máy khởi
// VI: động, hoặc tiến trình trẻ hơn khoá, thì không phải nó.
async function holds({ pid, at }: Lock) {
   if (!exists(pid) || at < Date.now() - uptime() * 1000 - 5000) return false;
   const found = (await identities([pid])).get(pid);
   return !(found && startedMs(found) > at + 5000);
}

// The process serving this profile, or still ending after it did. VI: Tiến trình đang phục vụ profile này, hoặc còn đang kết thúc sau khi phục vụ.
export async function holderOf(home: string) {
   const lock = readLock(lockFile(home));
   return lock && (await holds(lock)) ? lock.pid : undefined;
}

// Waits for a process to be gone; false when it still runs after `limit`. VI: Chờ một tiến trình mất hẳn; false khi nó còn chạy sau `limit`.
export async function gone(pid: number, limit = 5000) {
   const until = Date.now() + limit;
   while (exists(pid)) {
      if (Date.now() >= until) return false;
      await wait(50);
   }
   return true;
}

// Takes the profile for this process; false when another process has it.
// VI: Giữ profile cho tiến trình này; false khi tiến trình khác đang giữ.
export async function claim(home: string) {
   const file = lockFile(home);
   const mine: Lock = { pid: process.pid, at: Date.now(), nonce: randomUUID() };
   for (let turn = 0; turn < 20; turn += 1) {
      try {
         writeFileSync(file, JSON.stringify(mine), { flag: 'wx', mode: 0o600 });
         return true;
      } catch (cause) {
         if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause;
      }
      const found = readLock(file);
      // Half written, by a process taking it now or one that died doing so. VI: Mới ghi dở, bởi tiến trình đang giữ lấy hoặc đã chết giữa chừng.
      if (!found && turn < 10) {
         await wait(50);
         continue;
      }
      if (found && (await holds(found))) return false;
      // Moved aside, not deleted, so that a lock another process took over meanwhile is seen and put back.
      // VI: Dời đi chứ không xoá, để khoá mà tiến trình khác vừa lấy lại trong lúc đó được nhận ra và trả về chỗ cũ.
      const aside = `${file}.${mine.nonce}`;
      try {
         renameSync(file, aside);
      } catch {
         continue;
      }
      if (readLock(aside)?.nonce !== found?.nonce) {
         try {
            linkSync(aside, file);
         } catch {
            // Taken again already. VI: Đã có tiến trình khác giữ.
         }
      }
      rmSync(aside, { force: true });
   }
   return false;
}

// Clears a Unix socket nobody listens on. A daemon from before the lock may still serve it: then false, and it stays.
// VI: Dọn Unix socket không còn ai nghe. Daemon từ trước khi có khoá có thể còn phục vụ nó: khi đó trả false và để nguyên.
export async function clearSocket(path: string) {
   const answered = await new Promise<boolean>((resolve) => {
      const socket = connect(path);
      socket.on('connect', () => (socket.destroy(), resolve(true)));
      socket.on('error', ({ code }: NodeJS.ErrnoException) =>
         resolve(code !== 'ECONNREFUSED' && code !== 'ENOENT')
      );
   });
   if (!answered) rmSync(path, { force: true });
   return !answered;
}

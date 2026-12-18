// Terminals and chats outlive the app in the session daemon; a test that ends its app stops that daemon
// too, with everything it runs.
// VI: Terminal và chat sống lâu hơn app trong daemon phiên; test kết thúc app thì cũng dừng daemon đó, cùng mọi
// VI: thứ nó đang chạy.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function stopDaemon(profile) {
   try {
      killTree(JSON.parse(readFileSync(join(profile, 'daemon.json'), 'utf8')).pid);
   } catch {
      // No daemon was started. VI: Chưa mở daemon.
   }
}

// Ends a process and everything it started: a child left behind keeps the pipes of the test process open and the
// test file never ends. Windows: `taskkill /T /F`. Elsewhere agents run in process groups of their own, so killing
// the pid leaves them: every descendant is found through `ps` first (once its parent ends it can no longer be
// found), then each one and its process group get SIGKILL. Nothing to end, or already ended, is not an error.
// VI: Dừng một tiến trình và mọi thứ nó đã mở: tiến trình con còn sót giữ pipe của tiến trình test mở nên file test
// VI: không bao giờ kết thúc. Windows: `taskkill /T /F`. Nơi khác agent chạy trong nhóm tiến trình riêng, nên kill
// VI: pid thì chúng còn sót: mọi tiến trình con cháu được tìm qua `ps` trước (cha đã kết thúc thì không còn tìm
// VI: được), rồi từng tiến trình và nhóm của nó nhận SIGKILL. Không có gì để dừng, hay đã dừng rồi, không phải lỗi.
export function killTree(pid) {
   if (process.platform === 'win32') {
      try {
         execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {
         // Already ended. VI: Đã thoát.
      }
      return;
   }
   for (const one of [pid, ...descendants(pid)]) {
      for (const target of [-one, one]) {
         try {
            process.kill(target, 'SIGKILL');
         } catch {
            // Already ended, or no such group. VI: Đã thoát, hoặc không có nhóm đó.
         }
      }
   }
}

// Every process below `pid`, read from `ps` once. VI: Mọi tiến trình bên dưới `pid`, đọc từ `ps` một lần.
export function descendants(pid, table = psTable()) {
   const found = [];
   const queue = [pid];
   while (queue.length) {
      const parent = queue.shift();
      for (const [child, of] of table) {
         if (of === parent && child !== pid && !found.includes(child)) {
            found.push(child);
            queue.push(child);
         }
      }
   }
   return found;
}

function psTable() {
   try {
      return execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' })
         .split('\n')
         .map((line) => line.trim().split(/\s+/).map(Number))
         .filter(([child, of]) => Number.isInteger(child) && Number.isInteger(of));
   } catch {
      return [];
   }
}

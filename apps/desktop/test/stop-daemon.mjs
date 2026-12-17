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

// Ends a process and, on Windows, everything it started: a child left behind there keeps the pipes of the test
// process open and the test file never ends. Nothing to end, or already ended, is not an error.
// VI: Dừng một tiến trình và, trên Windows, cả mọi thứ nó đã mở: tiến trình con còn sót giữ pipe của tiến trình test
// VI: mở nên file test không bao giờ kết thúc. Không có gì để dừng, hay đã dừng rồi, không phải lỗi.
export function killTree(pid) {
   try {
      if (process.platform === 'win32') {
         execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
         process.kill(pid, 'SIGKILL');
      }
   } catch {
      // Already ended. VI: Đã thoát.
   }
}

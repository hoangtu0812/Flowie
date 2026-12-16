// Terminals and chats outlive the app in the session daemon; a test that ends its app stops that daemon
// too, with everything it runs.
// VI: Terminal và chat sống lâu hơn app trong daemon phiên; test kết thúc app thì cũng dừng daemon đó, cùng mọi
// VI: thứ nó đang chạy.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function stopDaemon(profile) {
   try {
      const { pid } = JSON.parse(readFileSync(join(profile, 'daemon.json'), 'utf8'));
      if (process.platform === 'win32') {
         execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
         process.kill(pid, 'SIGKILL');
      }
   } catch {
      // No daemon was started, or it has ended. VI: Chưa mở daemon, hoặc daemon đã thoát.
   }
}

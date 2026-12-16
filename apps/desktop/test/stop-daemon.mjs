import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Terminals outlive the app in the session daemon; a test that kills its app stops that daemon too.
// VI: Terminal sống lâu hơn app trong daemon phiên; test giết app thì cũng dừng daemon đó.
export function stopDaemon(profile) {
   try {
      const { pid } = JSON.parse(readFileSync(join(profile, 'daemon.json'), 'utf8'));
      process.kill(pid, 'SIGKILL');
   } catch {
      // No daemon was started, or it has ended. VI: Chưa mở daemon, hoặc daemon đã thoát.
   }
}

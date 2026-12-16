// Where the person's own Claude Code is. The app never runs a copy of its own: Orca also passes the
// installed CLI to the Agent SDK, whose fallback is a bundled binary the app does not ship.
// VI: Claude Code của người dùng nằm ở đâu. App không chạy bản riêng: Orca cũng đưa CLI đã cài cho Agent
// VI: SDK, vì nếu không SDK dùng bản đi kèm mà app không đóng gói.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { pathOfPerson } from './agents';
import { Problem } from './git';

const windows = process.platform === 'win32';

// npm installs a `claude.cmd` shim on Windows; the program it starts is named inside it as
// `"%dp0%\node_modules\...\claude.exe"`. The SDK needs that program, since it cannot start a .cmd.
// VI: Trên Windows npm cài shim `claude.cmd`; chương trình nó mở được ghi bên trong dạng
// VI: `"%dp0%\node_modules\...\claude.exe"`. SDK cần chương trình đó vì không mở được file .cmd.
export function programInShim(folder: string, shim: string) {
   const named = /"%~?dp0%?\\([^"]+\.(?:exe|js|cjs|mjs))"/i.exec(shim)?.[1];
   return named ? join(folder, named) : undefined;
}

export async function findClaude(): Promise<string> {
   // Tests point at a stand-in that speaks the same stream-json. VI: Test trỏ tới bản giả nói cùng stream-json.
   const pinned = process.env.FLOWIE_CLAUDE_PATH;
   if (pinned && existsSync(pinned)) return pinned;
   const folders = ((await pathOfPerson()) ?? '').split(delimiter).filter(Boolean);
   folders.push(join(homedir(), '.local', 'bin'), join(homedir(), '.claude', 'local'));
   for (const folder of folders) {
      if (windows) {
         const program = join(folder, 'claude.exe');
         if (existsSync(program)) return program;
         const shim = join(folder, 'claude.cmd');
         if (existsSync(shim)) {
            const target = programInShim(folder, readFileSync(shim, 'utf8'));
            if (target && existsSync(target)) return target;
         }
      } else {
         const program = join(folder, 'claude');
         if (existsSync(program)) return realpathSync(program);
      }
   }
   throw new Problem(
      'Chưa thấy Claude Code trên máy này. Cài Claude Code rồi mở lại tab chat.',
      'Claude Code is not installed on this computer. Install it, then open the chat again.'
   );
}

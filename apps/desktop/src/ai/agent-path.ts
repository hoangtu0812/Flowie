// Where the person's own Claude Code and Codex are. The app never runs a copy of its own: the installed
// CLI is passed to the Agent SDK, whose fallback is a bundled binary the app does not ship.
// VI: Claude Code và Codex của người dùng nằm ở đâu. App không chạy bản riêng: CLI đã cài được đưa cho Agent
// VI: SDK, vì nếu không SDK dùng bản đi kèm mà app không đóng gói.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { pathOfPerson } from './agents';
import { Problem } from './git';
import { programOn } from './node-path';

const windows = process.platform === 'win32';

// npm installs a `claude.cmd` shim on Windows; the program it starts is named inside it as
// `"%dp0%\node_modules\...\claude.exe"`. The SDK needs that program, since it cannot start a .cmd.
// VI: Trên Windows npm cài shim `claude.cmd`; chương trình nó mở được ghi bên trong dạng
// VI: `"%dp0%\node_modules\...\claude.exe"`. SDK cần chương trình đó vì không mở được file .cmd.
// Node's own `npx.cmd` names it in a variable first. VI: `npx.cmd` của Node ghi nó vào một biến trước.
// The shim of a package that runs on Node, such as Codex, asks for a `node.exe` beside itself before it names its script.
// VI: Shim của gói chạy bằng Node, như Codex, hỏi xem cạnh nó có `node.exe` không rồi mới ghi tên script của gói.
export function programInShim(folder: string, shim: string) {
   const named = /"(?:NPX_CLI_JS=)?%~?dp0%?\\(?!node\.exe")([^"]+\.(?:exe|js|cjs|mjs))"/i.exec(shim)?.[1];
   return named ? join(folder, named) : undefined;
}

// A script found through a shim runs with the Node of `PATH`; said plainly when there is none, as the agent itself is installed.
// VI: Script tìm qua shim chạy bằng Node của `PATH`; nói rõ khi không có Node, vì bản thân agent thì đã cài.
const lacksNode = (program: string, PATH: string) => /\.[cm]?js$/i.test(program) && !programOn('node', PATH);
const needsNode = (name: string) =>
   new Problem(
      `Lệnh \`${name}\` trên máy này cần Node.js, nhưng Flowie không thấy Node.js. Cài Node.js rồi mở lại tab chat.`,
      `The command \`${name}\` on this computer needs Node.js, which Flowie does not find. Install Node.js, then open the chat again.`
   );

// The person's own program for an agent, as their terminal would find it: a pinned path first (tests
// pin a stand-in), then each PATH folder and the agent's usual install folders. On Windows a `.cmd`
// shim is read for the program it starts, since a .cmd cannot be started without a shell.
// VI: Chương trình agent của người dùng, tìm như terminal của họ: đường dẫn được ghim trước (test ghim bản
// VI: giả), rồi từng thư mục trong PATH và thư mục cài đặt quen thuộc của agent. Trên Windows, shim `.cmd`
// VI: được đọc để lấy chương trình nó mở, vì không mở được file .cmd nếu không có shell.
async function findProgram(
   name: string,
   pinned: string | undefined,
   extra: string[],
   missing: Problem
) {
   if (pinned && existsSync(pinned)) return pinned;
   const PATH = (await pathOfPerson()) ?? '';
   const folders = PATH.split(delimiter).filter(Boolean);
   folders.push(...extra);
   let problem = missing;
   for (const folder of folders) {
      if (windows) {
         const program = join(folder, `${name}.exe`);
         if (existsSync(program)) return program;
         const shim = join(folder, `${name}.cmd`);
         if (existsSync(shim)) {
            const target = programInShim(folder, readFileSync(shim, 'utf8'));
            if (target && existsSync(target)) {
               if (!lacksNode(target, PATH)) return target;
               problem = needsNode(name);
            }
         }
      } else {
         const program = join(folder, name);
         if (existsSync(program)) return realpathSync(program);
      }
   }
   throw problem;
}

export function findClaude(): Promise<string> {
   return findProgram(
      'claude',
      process.env.FLOWIE_CLAUDE_PATH,
      [join(homedir(), '.local', 'bin'), join(homedir(), '.claude', 'local')],
      new Problem(
         'Chưa thấy Claude Code trên máy này. Cài Claude Code rồi mở lại tab chat.',
         'Claude Code is not installed on this computer. Install it, then open the chat again.'
      )
   );
}

// The Codex app for Windows puts its CLI under Programs/OpenAI/Codex/bin, which is not always on PATH.
// VI: App Codex cho Windows đặt CLI trong Programs/OpenAI/Codex/bin, không phải lúc nào cũng có trong PATH.
export function findCodex(): Promise<string> {
   const local = process.env.LOCALAPPDATA;
   return findProgram(
      'codex',
      process.env.FLOWIE_CODEX_PATH,
      [
         join(homedir(), '.local', 'bin'),
         ...(windows && local ? [join(local, 'Programs', 'OpenAI', 'Codex', 'bin')] : []),
      ],
      new Problem(
         'Chưa thấy Codex trên máy này. Cài Codex CLI rồi mở lại tab chat.',
         'Codex is not installed on this computer. Install the Codex CLI, then open the chat again.'
      )
   );
}

// Antigravity's installer puts `agy` under %LOCALAPPDATA%/agy/bin on Windows and ~/.local/bin elsewhere.
// VI: Bộ cài Antigravity đặt `agy` trong %LOCALAPPDATA%/agy/bin trên Windows và ~/.local/bin ở nơi khác.
export function findAntigravity(): Promise<string> {
   const local = process.env.LOCALAPPDATA;
   return findProgram(
      'agy',
      process.env.FLOWIE_AGY_PATH,
      [join(homedir(), '.local', 'bin'), ...(windows && local ? [join(local, 'agy', 'bin')] : [])],
      new Problem(
         'Chưa thấy Antigravity CLI (agy) trên máy này. Cài agy rồi mở lại tab chat.',
         'The Antigravity CLI (agy) is not installed on this computer. Install it, then open the chat again.'
      )
   );
}

// OpenCode's install script puts `opencode` under ~/.opencode/bin; npm puts it on PATH.
// VI: Script cài OpenCode đặt `opencode` trong ~/.opencode/bin; npm đặt nó trên PATH.
export function findOpenCode(): Promise<string> {
   return findProgram(
      'opencode',
      process.env.FLOWIE_OPENCODE_PATH,
      [join(homedir(), '.opencode', 'bin'), join(homedir(), '.local', 'bin')],
      new Problem(
         'Chưa thấy OpenCode (opencode) trên máy này. Cài OpenCode rồi mở lại tab chat.',
         'OpenCode (opencode) is not installed on this computer. Install it, then open the chat again.'
      )
   );
}

// The program of an agent the person added: a full path, or a name found as their terminal would.
// VI: Chương trình của agent người dùng tự thêm: một đường dẫn đầy đủ, hoặc tên được tìm như terminal của họ.
export async function findNamed(program: string, agent: string): Promise<string> {
   const missing = new Problem(
      `Không tìm thấy lệnh \`${program}\` của ${agent} trên máy này. Cài nó, hoặc sửa lệnh trong Settings › Agents.`,
      `The command \`${program}\` of ${agent} was not found on this computer. Install it, or change the command in Settings › Agents.`
   );
   if (isAbsolute(program)) {
      if (!existsSync(program)) throw missing;
      if (!/\.(cmd|bat)$/i.test(program)) return program;
      const target = programInShim(dirname(program), readFileSync(program, 'utf8'));
      if (!target || !existsSync(target)) throw missing;
      if (lacksNode(target, (await pathOfPerson()) ?? '')) throw needsNode(program);
      return target;
   }
   if (/[\\/]/.test(program)) throw missing;
   return findProgram(windows ? program.replace(/\.(exe|cmd)$/i, '') : program, undefined, [join(homedir(), '.local', 'bin')], missing);
}

// The coding agents this computer may run, as one table: how to find and
// start each one, how its chat runs, how to ask it whether it is signed in and has Flowie's MCP server, and how to install it.
// The interface reads this table, so adding an agent needs no interface code.
// VI: Các coding agent máy này có thể chạy, gom thành một bảng: cách tìm và mở từng
// VI: agent, chat của nó chạy ra sao, cách hỏi nó đã đăng nhập và có MCP server của Flowie chưa, và cách cài.
// VI: Giao diện đọc từ bảng này, nên thêm agent không cần sửa code giao diện.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { Problem } from './git';
import { cliRuntime, cmdShim, programOn } from './node-path';
import type { AgentAccount, AgentInfo, BuiltInAgent } from './types';

export type AgentSpec = {
   name: string;
   command: string;
   // How the first request reaches the agent: as an argument after `--`, a plain argument, or after `--prompt`.
   // VI: Yêu cầu đầu tiên tới agent thế nào: làm tham số sau `--`, tham số thường, hoặc sau `--prompt`.
   prompt: 'argv-separator' | 'argv' | '--prompt';
   // How its native chat runs. VI: Chat native của nó chạy bằng gì.
   chat: 'claude-sdk' | 'codex-app-server' | 'acp';
   // The flag that adds a folder to the agent's workspace. VI: Cờ thêm một thư mục vào workspace của agent.
   addDir?: string;
   // Arguments that print whether Flowie's MCP server is set up. VI: Tham số in ra MCP server Flowie đã cài chưa.
   mcpCheck: string[];
   install: { url: string; command?: string };
   // Its npm package, which names the newest version, and the arguments of its own update command.
   // VI: Gói npm của nó, nơi ghi phiên bản mới nhất, và tham số lệnh cập nhật của chính nó.
   npm?: string;
   update: string[];
};

export const AGENT_CATALOG: Record<BuiltInAgent, AgentSpec> = {
   claude: {
      name: 'Claude Code',
      command: 'claude',
      prompt: 'argv-separator',
      chat: 'claude-sdk',
      addDir: '--add-dir',
      mcpCheck: ['mcp', 'get', 'flowie'],
      install: {
         url: 'https://docs.anthropic.com/en/docs/claude-code/setup',
         command: 'npm install -g @anthropic-ai/claude-code',
      },
      npm: '@anthropic-ai/claude-code',
      update: ['update'],
   },
   codex: {
      name: 'Codex',
      command: 'codex',
      prompt: 'argv',
      chat: 'codex-app-server',
      addDir: '--add-dir',
      mcpCheck: ['mcp', 'get', 'flowie'],
      install: {
         url: 'https://developers.openai.com/codex/cli',
         command: 'npm install -g @openai/codex',
      },
      npm: '@openai/codex',
      update: ['update'],
   },
   antigravity: {
      name: 'Antigravity',
      command: 'agy',
      prompt: 'argv',
      chat: 'acp',
      addDir: '--add-dir',
      mcpCheck: ['mcp', 'list'],
      install: { url: 'https://antigravity.google/download' },
      update: ['update'],
   },
   // A plain argument would be the folder OpenCode opens. VI: Tham số thường sẽ là thư mục OpenCode mở.
   opencode: {
      name: 'OpenCode',
      command: 'opencode',
      prompt: '--prompt',
      chat: 'acp',
      mcpCheck: ['mcp', 'list'],
      install: { url: 'https://opencode.ai/docs/', command: 'npm install -g opencode-ai' },
      npm: 'opencode-ai',
      update: ['upgrade'],
   },
};

const windows = process.platform === 'win32';
const run = promisify(execFile);

// An app opened from the Dock does not have the person's PATH; their login shell does.
// VI: App mở từ Dock không có PATH của người dùng; shell đăng nhập của họ thì có.
let personPath: Promise<string | undefined> | undefined;
// Flowie keeps the PATH it was started with, so on Windows a Node installed later is not in it: the folder its installer uses then
// comes last, for chats and terminals alike. Looked at each time, as the session service runs for days.
// VI: Flowie giữ PATH có từ lúc được mở, nên trên Windows Node cài sau đó không nằm trong PATH: khi ấy thư mục mà bộ cài Node dùng được
// VI: thêm vào cuối, cho cả chat lẫn terminal. Xem lại mỗi lần, vì dịch vụ phiên chạy nhiều ngày.
function pathWithNode(PATH = '') {
   const folder = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs');
   return programOn('node', PATH) || !programOn('node', folder) ? PATH : [PATH, folder].filter(Boolean).join(delimiter);
}
export function pathOfPerson(): Promise<string | undefined> {
   if (windows) return Promise.resolve(pathWithNode(process.env.PATH));
   personPath ??= run(userInfo().shell ?? '/bin/zsh', ['-ilc', '/usr/bin/env'], { timeout: 10_000 }).then(
      ({ stdout }) => /^PATH=(.*)$/m.exec(stdout)?.[1] ?? process.env.PATH,
      () => process.env.PATH
   );
   return personPath;
}

// Runs one of the catalog's own commands with fixed arguments. On Windows a shell finds the npm
// `.cmd` shims; nothing the person typed is ever part of the line.
// VI: Chạy một lệnh của danh mục với tham số cố định. Trên Windows cần shell để tìm shim `.cmd` của npm;
// VI: không có gì người dùng gõ nằm trong dòng lệnh.
async function ask(id: BuiltInAgent, args: string[], timeout = 15_000) {
   const PATH = await pathOfPerson();
   return run(AGENT_CATALOG[id].command, args, {
      timeout,
      windowsHide: true,
      shell: windows,
      // Not the folder of a repository, which could bring its own claude.cmd.
      // VI: Không chạy trong thư mục repository, nơi có thể có sẵn claude.cmd giả.
      cwd: dirname(process.execPath),
      env: { ...process.env, PATH, NoDefaultCurrentDirectoryInExePath: '1' },
   }).then(
      // Some answers come on stderr (`codex login status` does), so both are read.
      // VI: Một số câu trả lời ra stderr (`codex login status` là vậy), nên đọc cả hai.
      ({ stdout, stderr }) => ({ ok: true, stdout: `${stdout}\n${stderr}`.trim() }),
      (error: { stdout?: string; stderr?: string }) => ({
         ok: false,
         stdout: `${error.stdout ?? ''}\n${error.stderr ?? ''}`.trim(),
      })
   );
}

// Which agents are installed, and their version, by running `<command> --version`.
// VI: Agent nào đã cài, và phiên bản, bằng cách chạy `<lệnh> --version`.
export async function detectAgents(): Promise<(AgentInfo & { id: BuiltInAgent })[]> {
   return Promise.all(
      (Object.keys(AGENT_CATALOG) as BuiltInAgent[]).map(async (id) => {
         // A missing command fails; its error text must not pass for a version.
         // VI: Lệnh không có thì thất bại; lời báo lỗi không được coi là phiên bản.
         const { ok, stdout } = await ask(id, ['--version']);
         const version = ok ? /\d+\.\d+(\.\d+)?/.exec(stdout)?.[0] : undefined;
         const { name, chat, install, command, update } = AGENT_CATALOG[id];
         return { id, name, chat, install, update: [command, ...update].join(' '), installed: ok && !!stdout, version };
      })
   );
}

// Runs the agent's own update command; what it printed last explains a failure.
// VI: Chạy lệnh cập nhật của chính agent; dòng cuối nó in ra giải thích khi lỗi.
export async function updateAgent(id: BuiltInAgent) {
   const { ok, stdout } = await ask(id, AGENT_CATALOG[id].update, 5 * 60_000);
   if (!ok) {
      const why = stdout.split('\n').filter(Boolean).at(-1)?.slice(0, 300) ?? '';
      throw new Problem(`Không cập nhật được ${AGENT_CATALOG[id].name}. ${why}`, `${AGENT_CATALOG[id].name} could not be updated. ${why}`);
   }
}

// Whether an agent of this profile can read the orchestration guide: runs `flowie skills get orchestration` the way a
// chat's agent does, with the shim in the profile's bin folder and the daemon that serves it.
// VI: Agent của profile này có đọc được hướng dẫn điều phối không: chạy `flowie skills get orchestration` đúng cách agent
// VI: của chat chạy, với shim trong thư mục bin của profile và daemon đang phục vụ nó.
export async function skillRuns(home: string) {
   const PATH = [join(home, 'bin'), await pathOfPerson()].filter(Boolean).join(delimiter);
   return run('flowie', ['skills', 'get', 'orchestration'], {
      timeout: 20_000,
      windowsHide: true,
      shell: windows,
      cwd: dirname(process.execPath),
      env: { ...process.env, ...cmdShim(cliRuntime().runtime).env, PATH, FLOWIE_HOME: home, NoDefaultCurrentDirectoryInExePath: '1' },
   }).then(
      ({ stdout }) => stdout.includes('# Flowie orchestration'),
      () => false
   );
}

// A plan as people say it. VI: Tên gói theo cách người dùng gọi.
const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
export const planName = (brand: string, plan?: string) =>
   plan ? `${brand} ${title(plan)}` : undefined;

// Accounts seen while an agent ran, for agents with no way to ask without opening the keyring.
// VI: Tài khoản thấy được khi agent chạy, cho agent không hỏi được mà không mở keyring.
const seen = new Map<BuiltInAgent, string>();
export function noteAccount(agent: BuiltInAgent, plan: string) {
   if (plan) seen.set(agent, plan);
}

// The Codex plan is a claim in the ID token Codex saved; only the plan name is read from it.
// VI: Gói Codex là một claim trong ID token Codex đã lưu; chỉ đọc tên gói từ đó.
function codexPlan(): string | undefined {
   try {
      // Codex keeps its home in CODEX_HOME when set, as the CLI does. VI: Codex đặt thư mục ở CODEX_HOME nếu có, như CLI.
      const home = process.env.CODEX_HOME || join(homedir(), '.codex');
      const auth = JSON.parse(readFileSync(join(home, 'auth.json'), 'utf8')) as {
         tokens?: { id_token?: string };
      };
      const payload = auth.tokens?.id_token?.split('.')[1];
      if (!payload) return undefined;
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
         string,
         { chatgpt_plan_type?: string } | undefined
      >;
      return claims['https://api.openai.com/auth']?.chatgpt_plan_type;
   } catch {
      return undefined;
   }
}

// Whether an installed agent is signed in, on which plan, and whether Flowie's MCP server is set up.
// `null` means it could not be told without the agent running.
// VI: Agent đã cài có đăng nhập chưa, gói gì, và MCP server của Flowie đã cài chưa. `null` nghĩa là chưa
// VI: biết được nếu agent không chạy.
export async function inspectAgent(id: BuiltInAgent): Promise<AgentAccount> {
   const mcpCheck = ask(id, AGENT_CATALOG[id].mcpCheck, 20_000).then(
      ({ ok, stdout }) => ok && /flowie/i.test(stdout)
   );
   let signedIn: boolean | null = null;
   let plan: string | undefined;
   if (id === 'claude') {
      const { stdout } = await ask(id, ['auth', 'status']);
      try {
         const status = JSON.parse(stdout) as { loggedIn?: boolean; subscriptionType?: string };
         signedIn = status.loggedIn === true;
         plan = planName('Claude', status.subscriptionType);
      } catch {
         signedIn = null;
      }
   } else if (id === 'codex') {
      const { ok, stdout } = await ask(id, ['login', 'status']);
      signedIn = ok && /logged in/i.test(stdout);
      plan = signedIn ? planName('ChatGPT', codexPlan()) : undefined;
   } else if (seen.has(id)) {
      signedIn = true;
      plan = seen.get(id);
   }
   return { signedIn, plan, mcp: await mcpCheck };
}

// What a terminal runs a prompt through. On Windows the terminal is PowerShell 5.1, which hands a native
// program its argument wrapped in "…" without escaping what is inside; a `.cmd` shim (npm's agents) then
// passes the line through cmd.exe, which reads quotes but not backslashes. So the quoting depends on the
// program PowerShell finds for the command:
// - 'program' (an .exe, or npm's .ps1 shim, which calls node.exe the same way): `"` becomes `\"`, with the
//   backslashes before it doubled, as the program's own argument parser expects.
//   A prompt with `"` starts with a space, because PowerShell 5.1 counts `\"` as a quote when it decides
//   whether to wrap the argument, and would otherwise pass it unwrapped, split at its spaces.
// - 'batch' (.cmd/.bat): `"` becomes `""`, so cmd.exe sees the whole prompt inside one quoted run and
//   `&`, `|`, `<`, `>` stay text; the prompt always holds a space, so PowerShell always wraps it.
// Inside PowerShell's single quotes, `'` and the curly quotes it also takes for one (‘ ’ ‚ ‛) are doubled,
// so a prompt pasted from Word or the web cannot end the string early. Other shells get POSIX quoting.
// What cmd.exe still does: `%NAME%` of a defined variable is replaced by its value, which changes the
// words but runs nothing.
// VI: Cách terminal chuyển prompt. Trên Windows terminal là PowerShell 5.1: nó đưa tham số cho chương trình ngoài
// VI: trong "…" mà không thoát ký tự bên trong; shim `.cmd` (agent cài bằng npm) lại cho dòng lệnh qua cmd.exe, nơi
// VI: đọc dấu nháy nhưng không hiểu dấu gạch ngược. Vì vậy cách đặt nháy tuỳ chương trình PowerShell tìm thấy:
// VI: - 'program' (.exe, hoặc shim .ps1 của npm, gọi node.exe theo cùng cách): `"` thành `\"`, nhân đôi các dấu `\`
// VI:   đứng trước nó, đúng như bộ đọc tham số của chương trình mong đợi.
// VI:   Prompt có `"` được thêm khoảng trắng ở đầu, vì PowerShell 5.1 đếm `\"` là dấu nháy khi quyết định có bọc
// VI:   tham số không, và nếu không sẽ đưa nguyên không bọc, bị tách ở các khoảng trắng.
// VI: - 'batch' (.cmd/.bat): `"` thành `""`, nên cmd.exe thấy cả prompt nằm trong một đoạn nháy và `&`, `|`, `<`, `>`
// VI:   vẫn là chữ; prompt luôn có khoảng trắng nên PowerShell luôn bọc nháy.
// VI: Trong nháy đơn của PowerShell, `'` và các nháy cong nó cũng coi là nháy đơn (‘ ’ ‚ ‛) được nhân đôi, nên prompt
// VI: dán từ Word hay web không thể đóng chuỗi sớm. Shell khác dùng cách đặt nháy POSIX.
// VI: Điều cmd.exe vẫn làm: `%TÊN%` của biến đã có được thay bằng giá trị, làm đổi chữ nhưng không chạy gì.
export type ShellTarget = 'program' | 'batch';

export function quoteForShell(text: string, target: ShellTarget = 'program', onWindows = windows) {
   let line = text.replace(/[\r\n]+/g, ' ').trim();
   if (!onWindows) return `'${line.replaceAll("'", "'\\''")}'`;
   line = line.replace(/(\\*)"/g, (_, slashes: string) => `${slashes}${slashes}${target === 'batch' ? '""' : '\\"'}`);
   if (target === 'batch' && !/\s/.test(line)) line += ' ';
   // PowerShell 5.1 counts `\"` as a quote when it decides whether to wrap; a space first makes it wrap.
   // VI: PowerShell 5.1 đếm `\"` là dấu nháy khi quyết định có bọc hay không; khoảng trắng đứng đầu khiến nó bọc.
   if (target === 'program' && line.includes('"')) line = ` ${line}`;
   if (/\s/.test(line)) line = line.replace(/(\\+)$/, '$1$1');
   return `'${line.replace(/['‘’‚‛]/g, (quote) => quote + quote)}'`;
}

// Which kind of program PowerShell runs for a command, asked once per command. VI: PowerShell chạy loại chương trình nào cho một lệnh, hỏi một lần mỗi lệnh.
const targets = new Map<string, Promise<ShellTarget>>();
export function shellTargetOf(command: string): Promise<ShellTarget> {
   if (!windows || !/^[\w.-]+$/.test(command)) return Promise.resolve('program');
   let found = targets.get(command);
   if (!found) {
      found = pathOfPerson().then((PATH) =>
         run(
            'powershell.exe',
            [
               '-NoProfile',
               '-NonInteractive',
               '-Command',
               `(Get-Command -Name ${command} -CommandType Application,ExternalScript -ErrorAction SilentlyContinue | Select-Object -First 1).Path`,
            ],
            { timeout: 15_000, windowsHide: true, env: { ...process.env, PATH } }
         ).then(
            ({ stdout }) => (/\.(cmd|bat)\s*$/i.test(stdout) ? 'batch' : 'program'),
            () => 'program' as const
         )
      );
      targets.set(command, found);
   }
   return found;
}

// The command a terminal tab types to start an agent, with the first request when there is one.
// VI: Lệnh tab terminal gõ để mở agent, kèm yêu cầu đầu tiên nếu có.
export async function startupCommand(agent: BuiltInAgent, prompt?: string) {
   const { command, prompt: way } = AGENT_CATALOG[agent];
   if (!prompt?.trim()) return command;
   const quoted = quoteForShell(prompt, await shellTargetOf(command));
   return `${command} ${way === 'argv-separator' ? '-- ' : way === '--prompt' ? '--prompt ' : ''}${quoted}`;
}

// An agent's environment with Flowie's own variables, and Flowie's bin folder (the `flowie` CLI)
// first on PATH so the agent can run it.
// VI: Môi trường của agent kèm biến riêng của Flowie, và thư mục bin của Flowie (CLI `flowie`) đứng đầu PATH
// VI: để agent chạy được.
export function withFlowie(
   env: Record<string, string | undefined>,
   extra: Record<string, string>
): Record<string, string | undefined> {
   const bin = extra.FLOWIE_BIN;
   return {
      ...env,
      ...extra,
      ...(bin ? { PATH: [bin, env.PATH].filter(Boolean).join(delimiter) } : {}),
   };
}

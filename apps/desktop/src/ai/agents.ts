// The coding agents this computer may run, after Orca's catalog
// (src/shared/agent-launch/catalog/tui-agent-config.ts): how to find each one and how to start it with a
// first request.
// VI: Các coding agent máy này có thể chạy, theo danh mục của Orca: cách tìm từng agent và cách mở nó
// VI: kèm yêu cầu đầu tiên.
import { execFile } from 'node:child_process';
import { userInfo } from 'node:os';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import type { AgentId, AgentInfo } from './types';

type AgentConfig = {
   name: string;
   command: string;
   // How the first request reaches the agent: as an argument after `--`, or as a plain argument.
   // VI: Yêu cầu đầu tiên tới agent thế nào: làm tham số sau `--`, hoặc tham số thường.
   prompt: 'argv-separator' | 'argv';
};

export const AGENTS: Record<AgentId, AgentConfig> = {
   claude: { name: 'Claude Code', command: 'claude', prompt: 'argv-separator' },
   codex: { name: 'Codex', command: 'codex', prompt: 'argv' },
   antigravity: { name: 'Antigravity', command: 'agy', prompt: 'argv' },
};

const windows = process.platform === 'win32';
const run = promisify(execFile);

// An app opened from the Dock does not have the person's PATH; their login shell does.
// VI: App mở từ Dock không có PATH của người dùng; shell đăng nhập của họ thì có.
let personPath: Promise<string | undefined> | undefined;
export function pathOfPerson() {
   personPath ??= windows
      ? Promise.resolve(process.env.PATH)
      : run(userInfo().shell ?? '/bin/zsh', ['-ilc', '/usr/bin/env'], { timeout: 10_000 }).then(
           ({ stdout }) => /^PATH=(.*)$/m.exec(stdout)?.[1] ?? process.env.PATH,
           () => process.env.PATH
        );
   return personPath;
}

// Which agents are installed, and their version, by running `<command> --version`.
// VI: Agent nào đã cài, và phiên bản, bằng cách chạy `<lệnh> --version`.
export async function detectAgents(): Promise<AgentInfo[]> {
   const PATH = await pathOfPerson();
   return Promise.all(
      (Object.keys(AGENTS) as AgentId[]).map(async (id) => {
         const { stdout } = await run(AGENTS[id].command, ['--version'], {
            timeout: 15_000,
            windowsHide: true,
            shell: windows,
            // Not the folder of a repository, which could bring its own claude.cmd.
            // VI: Không chạy trong thư mục repository, nơi có thể có sẵn claude.cmd giả.
            cwd: dirname(process.execPath),
            env: { ...process.env, PATH, NoDefaultCurrentDirectoryInExePath: '1' },
         }).catch(() => ({ stdout: '' }));
         const version = /\d+\.\d+(\.\d+)?/.exec(stdout)?.[0];
         return { id, name: AGENTS[id].name, installed: !!stdout.trim(), version };
      })
   );
}

// A prompt quoted for the shell the terminal runs: PowerShell on Windows, a POSIX shell elsewhere.
// VI: Yêu cầu được đặt trong dấu nháy cho shell mà terminal chạy: PowerShell trên Windows, shell POSIX
// VI: ở nơi khác.
export function quoteForShell(text: string) {
   const line = text.replace(/[\r\n]+/g, ' ').trim();
   return `'${line.replaceAll("'", windows ? "''" : "'\\''")}'`;
}

// The command a terminal tab types to start an agent, with the first request when there is one.
// VI: Lệnh tab terminal gõ để mở agent, kèm yêu cầu đầu tiên nếu có.
export function startupCommand(agent: AgentId, prompt?: string) {
   const { command, prompt: way } = AGENTS[agent];
   if (!prompt?.trim()) return command;
   return `${command} ${way === 'argv-separator' ? '-- ' : ''}${quoteForShell(prompt)}`;
}

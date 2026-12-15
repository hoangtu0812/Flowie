import { exec, execFile } from 'node:child_process';
import { userInfo } from 'node:os';
import { promisify } from 'node:util';

const windows = process.platform === 'win32';
const CHECKS = {
   claude: ['claude --version', 'claude auth status', 'claude mcp get flowie'],
   codex: ['codex --version', 'codex login status', 'codex mcp get flowie'],
};
const MISSING = ['program', 'sign-in', 'flowie'] as const;

export type Agent = keyof typeof CHECKS;

// An app opened from the Dock does not have the person's PATH; their shell does.
// VI: App mở từ Dock không có PATH của người dùng; shell của họ thì có.
export async function personPath() {
   if (windows) return process.env.PATH;
   const shell = userInfo().shell ?? '/bin/zsh';
   const { stdout } = await promisify(execFile)(shell, ['-ilc', '/usr/bin/env'], {
      timeout: 10_000,
   });
   return /^PATH=(.*)$/m.exec(stdout)?.[1];
}

// The first thing an agent still needs before it can work on a task, if any. Only a command that ends
// with an error counts: one that takes too long says nothing.
// VI: Thứ đầu tiên agent còn thiếu để làm được task, nếu có. Chỉ tính lệnh kết thúc với lỗi: lệnh chạy
// VI: quá lâu thì không nói lên điều gì.
export async function whatIsMissing(agent: Agent, cwd: string) {
   const PATH = await personPath();
   const results = await Promise.allSettled(
      CHECKS[agent].map((command) =>
         promisify(exec)(command, {
            cwd,
            timeout: 15_000,
            windowsHide: true,
            // Windows would otherwise run a claude.cmd that the repository brings along.
            // VI: Nếu không, Windows sẽ chạy cả file claude.cmd do repository mang theo.
            env: { ...process.env, PATH, NoDefaultCurrentDirectoryInExePath: '1' },
         })
      )
   );
   const failed = results.findIndex(
      (result) => result.status === 'rejected' && typeof result.reason.code === 'number'
   );
   return MISSING[failed];
}

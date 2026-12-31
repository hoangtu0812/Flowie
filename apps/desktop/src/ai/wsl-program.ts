// Programs run inside a Linux of WSL, through wsl.exe and never through a shell.
// VI: Chương trình chạy trong một bản Linux của WSL, qua wsl.exe và không bao giờ qua shell.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { linuxOf } from './wsl';

// Tests pin a stand-in, as with `gh`. By its full path, so no folder can bring a wsl.exe of its own.
// VI: Test ghim một bản giả, như với `gh`. Gọi theo đường dẫn đầy đủ, nên không thư mục nào mang được wsl.exe của nó vào.
const wsl = (args: string[]): [string, string[]] =>
   process.env.FLOWIE_WSL_PATH
      ? ['node', [process.env.FLOWIE_WSL_PATH, ...args]]
      : [join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wsl.exe'), args];

// `--exec` hands every argument over as it is; it starts in `/` because the folder of the app may not exist in there.
// VI: `--exec` đưa từng tham số vào nguyên vẹn; bắt đầu ở `/` vì thư mục của app có thể không có ở trong đó.
export const inLinux = (distro: string, program: string, args: string[], at = '/') => wsl(['-d', distro, '--cd', at, '--exec', program, ...args]);

// Only what is named here reaches Linux, beside what the person passes on already. WSL_UTF8 is for the words of wsl.exe itself.
// VI: Chỉ những biến nêu ở đây tới được Linux, bên cạnh những gì người dùng đã cho qua. WSL_UTF8 là cho lời của chính wsl.exe.
export const linuxEnv = (env: NodeJS.ProcessEnv, given: Record<string, string>) => ({
   ...env,
   ...given,
   WSL_UTF8: '1',
   WSLENV: [env.WSLENV, ...Object.keys(given)].filter(Boolean).join(':'),
});

// An older wsl.exe does not know WSL_UTF8 and writes UTF-16. VI: wsl.exe cũ không biết WSL_UTF8 và viết UTF-16.
export const wordsOf = (bytes: Buffer) => bytes.toString(bytes.includes(0) ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').trim();
// What wsl.exe ends with when the failure is its own: -1, read as a number without a sign. No program in Linux can end with it.
// VI: Mã thoát của wsl.exe khi lỗi là của chính nó: -1, đọc thành số không dấu. Không chương trình nào trong Linux thoát được với mã này.
export const wslFailed = (code: unknown) => code === 0xffffffff || code === -1;

// Asking this does not start it. VI: Hỏi điều này không bật nó lên.
export const isRunning = (distro: string) =>
   new Promise<boolean>((done) => {
      const [program, args] = wsl(['--list', '--running', '--quiet']);
      execFile(program, args, { encoding: 'buffer', windowsHide: true, timeout: 20_000, env: linuxEnv(process.env, {}) }, (_error, out) =>
         done(wordsOf(out).split(/\r?\n/).some((name) => name.trim().toLowerCase() === distro.toLowerCase()))
      );
   });

// Whether reading this folder would start a Linux that is off: one look at a file through \\wsl.localhost is enough for that. Work nobody
// is looking at leaves such a folder alone. A worktree on a Windows drive may belong to a repository inside WSL.
// VI: Đọc thư mục này có làm bật một bản Linux đang tắt không: chỉ nhìn một file qua \\wsl.localhost là đủ. Việc không ai đang xem thì để
// VI: yên thư mục như vậy. Worktree trên ổ của Windows vẫn có thể thuộc một repository nằm trong WSL.
export async function isAsleep(folder: string) {
   const distro = linuxOf(folder) ?? (process.platform === 'win32' ? linuxOf((await readFile(join(folder, '.git'), 'utf8').catch(() => '')).replace(/^gitdir: /, '')) : undefined);
   return !!distro && !(await isRunning(distro));
}

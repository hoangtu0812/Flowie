// The Processes tab (DTD-2021): what the daemon's terminals and chats are running, how much CPU and memory each takes, and
// stopping one. Only programs started from a Flowie session can be stopped, and each is looked up again at that moment, by
// its number and its start time, so a number the system has given to another program since is never touched.
// VI: Tab Processes (DTD-2021): terminal và chat của daemon đang chạy những gì, mỗi thứ dùng bao nhiêu CPU và bộ nhớ, và dừng
// VI: một tiến trình. Chỉ dừng được chương trình mở từ một phiên của Flowie, và nó được tra lại ngay lúc đó theo số và thời
// VI: điểm bắt đầu, nên số mà hệ thống đã cấp cho chương trình khác không bao giờ bị đụng tới.
import { execFile } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import { basename } from 'node:path';
import { Problem } from './git';
import { safePid, withoutModulePath } from './process-tree';
import type { AgentId, ProcessList, ProcessRow } from './types';

const WINDOWS = process.platform === 'win32';

// A session of the daemon: its own process when known, or the session id its agent carries on its command line.
// VI: Một phiên của daemon: tiến trình của nó khi biết, hoặc mã phiên mà agent mang trên dòng lệnh.
export type SessionRoot = { pid?: number; session?: string; ptyId?: string; chatId?: string; worktreeId: string; agent?: AgentId; tokens?: number };
export type Sessions = { daemon: number; roots: SessionRoot[] };
export type Found = { pid: number; ppid: number; cpu: number; memory: number; startedAt: string; program: string; command: string };

// `ps` with the program's path, which may hold spaces, read apart from the whole command line.
// VI: `ps` với đường dẫn chương trình, có thể chứa khoảng trắng, đọc riêng khỏi cả dòng lệnh.
export function parsePs(numbers: string, programs: string): Found[] {
   const program = new Map(
      programs.split('\n').flatMap((line) => {
         const match = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
         return match ? [[Number(match[1]), match[2]!] as const] : [];
      })
   );
   return numbers.split('\n').flatMap((line) => {
      const match = /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(\w{3} \w{3} +\d+ [\d:]{8} \d{4})\s+(.*)$/.exec(line);
      if (!match) return [];
      const pid = Number(match[1]);
      const command = match[6]!.trim();
      return [{ pid, ppid: Number(match[2]), cpu: Number(match[3]), memory: Number(match[4]) * 1024, startedAt: match[5]!.replace(/ +/g, ' '), program: program.get(pid) ?? command.split(' ')[0]!, command }];
   });
}

const CIM = `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
$cpu = @{}; Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | ForEach-Object { $cpu[[int]$_.IDProcess] = $_.PercentProcessorTime }
ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Where-Object { $_.CreationDate } | ForEach-Object { @{ pid = $_.ProcessId; ppid = $_.ParentProcessId; cpu = [double]$cpu[[int]$_.ProcessId]; memory = $_.WorkingSetSize; startedAt = [string]$_.CreationDate.ToFileTimeUtc(); program = [string]($(if ($_.ExecutablePath) { $_.ExecutablePath } else { $_.Name })); command = [string]$_.CommandLine } })`;

const run = (file: string, args: string[], env: NodeJS.ProcessEnv) =>
   new Promise<string>((done, fail) =>
      execFile(file, args, { env, windowsHide: true, timeout: 15_000, maxBuffer: 2 ** 25 }, (error, stdout) => (error ? fail(error) : done(stdout)))
   );

// The system counts in percent of one core, so a busy program passes 100; here it is a share of the whole computer.
// VI: Hệ thống tính theo phần trăm của một nhân nên chương trình bận sẽ vượt 100; ở đây là phần của cả máy.
export const ofComputer = (all: Found[], cores = cpus().length || 1): Found[] => all.map((one) => ({ ...one, cpu: Math.min(100, one.cpu / cores) }));

async function everything(): Promise<Found[]> {
   if (WINDOWS) {
      return ofComputer(JSON.parse(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(CIM, 'utf16le').toString('base64')], withoutModulePath)) as Found[]);
   }
   const env = { ...process.env, LC_ALL: 'C', TZ: 'UTC' };
   const [numbers, programs] = await Promise.all([
      run('/bin/ps', ['-axww', '-o', 'pid=,ppid=,pcpu=,rss=,lstart=,command='], env),
      run('/bin/ps', ['-axww', '-o', 'pid=,comm='], env),
   ]);
   return ofComputer(parsePs(numbers, programs));
}

// Everything under `pid`, itself first. VI: Mọi thứ bên dưới `pid`, chính nó đứng đầu.
function under(all: Found[], pid: number): Found[] {
   const children = new Map<number, Found[]>();
   for (const one of all) children.set(one.ppid, [...(children.get(one.ppid) ?? []), one]);
   const found: Found[] = all.filter((one) => one.pid === pid);
   const seen = new Set([pid]);
   for (const one of found) {
      for (const child of children.get(one.pid) ?? []) {
         if (seen.has(child.pid)) continue;
         seen.add(child.pid);
         found.push(child);
      }
   }
   return found;
}

// The app's folder of a program, so its helpers count as the app too. VI: Thư mục app của một chương trình, để các helper cũng tính là app.
const appOf = (program: string) => /^.*?\.app(?=\/)/.exec(program)?.[0] ?? program.toLowerCase();

// The rows the tab lists: the app and the daemon, each with its own helpers added up, then every program the sessions
// started, with the session it belongs to.
// VI: Các dòng tab liệt kê: app và daemon, mỗi thứ cộng cả helper của nó, rồi mọi chương trình các phiên đã mở, kèm phiên mà
// VI: nó thuộc về.
export function rowsOf(all: Found[], app: number, { daemon, roots }: Sessions): ProcessRow[] {
   const byPid = new Map(all.map((one) => [one.pid, one]));
   const daemonTree = under(all, daemon);
   const inDaemon = new Set(daemonTree.map(({ pid }) => pid));
   const flowie = byPid.get(daemon) && appOf(byPid.get(daemon)!.program);
   const own = new Set(daemonTree.filter(({ program }) => appOf(program) === flowie).map(({ pid }) => pid));
   const sum = (some: Found[], pid: number, name: string): ProcessRow[] => {
      const head = byPid.get(pid);
      return head ? [{ pid, ppid: 0, name, detail: '', command: head.command, startedAt: head.startedAt, own: true, cpu: some.reduce((total, one) => total + one.cpu, 0), memory: some.reduce((total, one) => total + one.memory, 0) }] : [];
   };
   const rootOf = (one: Found) => roots.find(({ pid, session }) => pid === one.pid || (!!session && one.command.includes(session)));
   const programs = daemonTree.filter(({ pid }) => !own.has(pid)).map((one): ProcessRow => {
      let parent = byPid.get(one.ppid);
      while (parent && own.has(parent.pid) && parent.pid !== daemon) parent = byPid.get(parent.ppid);
      const mine = rootOf(one);
      let owner = mine;
      for (let above = byPid.get(one.ppid); !owner && above && inDaemon.has(above.pid) && above.pid !== daemon; above = byPid.get(above.ppid)) owner = rootOf(above);
      const name = basename(one.program.replaceAll('\\', '/')).replace(/\.exe$/i, '').replace(/^-/, '');
      // A terminal's own start-up words are not the person's. VI: Phần lệnh khởi động riêng của terminal không phải của người dùng.
      const detail = /\$global:FlowiePrompt = /.test(one.command) ? '' : one.command.startsWith(one.program) ? one.command.slice(one.program.length) : one.command.replace(/^("[^"]*"|\S+)/, '');
      return {
         pid: one.pid, ppid: parent?.pid ?? daemon, name, detail: detail.trim(), command: one.command, startedAt: one.startedAt,
         cpu: one.cpu, memory: one.memory, own: false,
         ...(owner && { ptyId: owner.ptyId, chatId: owner.chatId, worktreeId: owner.worktreeId, agent: owner.agent }),
         // Counted once a session, on its agent's own row. VI: Mỗi phiên chỉ tính một lần, ở dòng của chính agent.
         ...(mine?.tokens && { tokens: mine.tokens }),
      };
   });
   const inApp = under(all, app).filter(({ pid }) => !inDaemon.has(pid));
   return [...sum(inApp, app, 'Flowie'), ...sum(daemonTree.filter(({ pid }) => own.has(pid)), daemon, 'flowie-daemon'), ...programs];
}

// The folder the shell of a terminal is in, by the process that holds the terminal. Outside Windows only: there the prompt
// says it (shell-marks.ts). VI: Thư mục mà shell của một terminal đang đứng, theo tiến trình giữ terminal đó. Chỉ ngoài Windows:
// VI: ở Windows thì dấu nhắc tự báo (shell-marks.ts).
export async function folderOf(holder: number): Promise<string | undefined> {
   if (WINDOWS || !safePid(holder)) return undefined;
   const shell = (await run('/usr/bin/pgrep', ['-P', String(holder)], process.env)).split('\n')[0]!;
   if (!/^\d+$/.test(shell)) return undefined;
   const found = await run('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-p', shell, '-Fn'], process.env);
   return /^n(\/.*)$/m.exec(found)?.[1];
}

// The failure holds the whole command, so it goes to the log. VI: Câu lỗi chứa cả dòng lệnh nên chỉ vào nhật ký.
const unread = (vi: string, en: string) => (cause: unknown): never => {
   console.error('[processes]', cause);
   throw new Problem(`Chưa đọc được danh sách tiến trình, có thể vì máy đang bận. ${vi}`, `The list of processes could not be read; the computer may be busy. ${en}`);
};

// `app` is the window's process: the daemon asks too, and there it is another one. VI: `app` là tiến trình của cửa sổ: daemon cũng gọi hàm này, và ở đó nó là tiến trình khác.
export async function listProcesses(sessions: Sessions, app = process.pid): Promise<ProcessList> {
   const all = await everything().catch(unread('Flowie đang thử lại.', 'Flowie is trying again.'));
   return { rows: rowsOf(all, app, sessions), totalMemory: totalmem() };
}

// Stop asks as Ctrl+C does, Quit asks to end, Force Quit ends it and everything it started.
// VI: Stop yêu cầu như Ctrl+C, Quit yêu cầu kết thúc, Force Quit kết thúc nó cùng mọi thứ nó đã mở.
export async function endProcess(sessions: Sessions, pid: number, startedAt: string, how: 'stop' | 'quit' | 'force') {
   const all = await everything().catch(unread('Chưa dừng gì cả, hãy thử lại.', 'Nothing was stopped; try again.'));
   const row = rowsOf(all, process.pid, sessions).find((one) => one.pid === pid && one.startedAt === startedAt);
   if (!row) throw new Problem('Tiến trình này không còn chạy.', 'This process is no longer running.');
   if (row.own || !safePid(pid)) throw new Problem('Đây là tiến trình của chính Flowie.', 'This process is part of Flowie itself.');
   if (WINDOWS) {
      if (how === 'stop') throw new Problem('Windows không cho gửi Ctrl+C tới tiến trình này. Dùng Quit hoặc Force Quit.', 'Windows cannot send Ctrl+C to this process. Use Quit or Force Quit.');
      await run('taskkill', ['/pid', String(pid), ...(how === 'force' ? ['/t', '/f'] : [])], process.env).catch(() => {
         throw new Problem('Windows không kết thúc được tiến trình này. Thử Force Quit.', 'Windows could not end this process. Try Force Quit.');
      });
      return;
   }
   if (how !== 'force') return void process.kill(pid, how === 'stop' ? 'SIGINT' : 'SIGTERM');
   for (const one of under(all, pid)) {
      try {
         if (safePid(one.pid)) process.kill(one.pid, 'SIGKILL');
      } catch (cause) {
         if ((cause as NodeJS.ErrnoException).code !== 'ESRCH') throw cause;
      }
   }
}

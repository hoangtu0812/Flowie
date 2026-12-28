// Terminals and chats outlive the app in the session daemon; a test that ends its app stops that daemon
// too, with everything it runs.
// VI: Terminal và chat sống lâu hơn app trong daemon phiên; test kết thúc app thì cũng dừng daemon đó, cùng mọi
// VI: thứ nó đang chạy.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

export function stopDaemon(profile) {
   try {
      const file = join(profile, 'daemon.json');
      if (!lstatSync(file).isFile()) return;
      killTree(JSON.parse(readFileSync(file, 'utf8')).pid, resolve(profile));
   } catch {
      // No daemon was started. VI: Chưa mở daemon.
   }
}

// What a test file does when its tests are done: stop the app and the daemon with everything they run, then delete the
// folder. Every step has a limit and says its name when it overruns, so a clean-up that cannot finish fails the file in
// seconds with a reason instead of holding the run until the 300 s test timeout with none. The app goes first, as it starts
// another daemon as soon as it has lost one. A daemon of this folder that is there after all that is ended and fails the file.
// VI: Việc file test làm khi test đã xong: dừng app và daemon cùng mọi thứ chúng chạy, rồi xoá thư mục. Mỗi bước có giới hạn
// VI: và nêu tên khi quá giờ, nên việc dọn dẹp không xong được sẽ làm hỏng file trong vài giây kèm lý do, thay vì giữ lượt
// VI: chạy tới hết 300 giây của test mà không có lý do nào. App dừng trước, vì nó mở daemon khác ngay khi mất daemon. Daemon của
// VI: thư mục này mà sau đó vẫn còn thì bị dừng và làm hỏng file test.
export async function endApp({ profile, running, server, folder }) {
   stopApp(running);
   if (profile) stopDaemon(profile);
   server.closeAllConnections();
   server.close();
   const { daemons: left, children } = profile ? await electronLeft(basename(folder ?? profile)) : { daemons: [], children: [] };
   // On Windows a terminal process whose daemon was killed just as it opened its shell can hang for good and hold the folder (DTD-2257).
   // Its parent is gone, so no tree reaches it. It hangs inside Electron, where this code cannot help it, so it does not fail the file.
   // VI: Trên Windows, tiến trình terminal mà daemon bị kill đúng lúc nó đang mở shell có thể treo mãi và giữ thư mục (DTD-2257).
   // VI: Cha đã mất nên không dừng được nó theo cây. Nó treo bên trong Electron, nơi mã này không can thiệp được, nên không làm hỏng file test.
   [...children, ...left].forEach(endTree);
   if (folder) await within('deleting the test folder', 30_000, rm(folder, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 }));
   if (left.length) throw new Error(`[clean-up] a session daemon was still running after its app was stopped (pid ${left.join(', ')})`);
}

// The daemons whose command line has this folder's random name, and Electron's child processes with it; a daemon that is ending has
// five seconds to go.
// VI: Các daemon có tên ngẫu nhiên của thư mục này trong dòng lệnh, và các tiến trình con của Electron có tên đó; daemon đang thoát
// VI: có năm giây để đi hẳn.
async function electronLeft(name) {
   for (let turn = 0; ; turn += 1) {
      await new Promise((done) => setTimeout(done, 500));
      const left = electronNaming(name);
      if (!left.daemons.length || turn === 9) return left;
   }
}

export function electronNaming(name) {
   const pids = (flag) => (WINDOWS
      ? rows.filter(([, kind]) => kind === flag)
      : rows.filter(([, , , , command]) => command.includes(flag) && command.includes(name))).map(([pid]) => Number(pid));
   let rows = [];
   try {
      rows = !WINDOWS ? psTable() : execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
         `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and "$($_.CommandLine)".Contains('${name}') } | ForEach-Object {
            if ($_.CommandLine.Contains('--flowie-daemon=')) { "$($_.ProcessId) --flowie-daemon=" } elseif ($_.CommandLine.Contains('--type=')) { "$($_.ProcessId) --type=" } }`],
      { encoding: 'utf8', windowsHide: true, timeout: 15_000, env: withoutModulePath }).split(/\r?\n/).filter(Boolean).map((line) => line.split(' '));
   } catch {
      // Not known; the sweep of the test run ends what is left. VI: Không biết được; phần dọn của bộ chạy test sẽ dừng những gì còn lại.
   }
   return { daemons: pids('--flowie-daemon='), children: pids('--type=') };
}

function endTree(pid) {
   try {
      if (WINDOWS) execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 15_000 });
      else for (const one of [...descendants(pid), pid]) process.kill(one, 'SIGKILL');
   } catch {
      // Already ended. VI: Đã thoát.
   }
}

// On Windows a killed Electron leaves its agents running and holding the folder; the tree goes too.
// VI: Trên Windows, Electron bị kill để lại agent đang chạy giữ thư mục; dừng cả cây tiến trình.
export function stopApp(running) {
   if (WINDOWS && running?.pid && running.exitCode === null) {
      try {
         execFileSync('taskkill', ['/PID', String(running.pid), '/T', '/F'], { stdio: 'ignore', timeout: 15_000 });
      } catch (error) {
         // Any other failure means it has already ended. VI: Lỗi khác nghĩa là nó đã thoát rồi.
         if (error.code === 'ETIMEDOUT') console.log(`[clean-up] taskkill of the app (pid ${running.pid}) took over 15 s and was ended`);
      }
   }
   running?.kill('SIGKILL');
   letGo(running);
}

// A pipe of an ended app stays open while anything it started still holds the other end, and an open pipe keeps the test file's process
// from ending. VI: Ống của app đã thoát vẫn mở khi thứ nó từng mở còn giữ đầu kia, và ống còn mở thì tiến trình của file test không kết thúc được.
export const letGo = (ended) => ended?.stdio?.forEach((pipe) => pipe?.destroy());

export async function within(step, limit, work) {
   let timer;
   const late = new Promise((_, fail) => {
      timer = setTimeout(() => fail(new Error(`[clean-up] ${step} took over ${limit / 1000} s`)), limit);
   });
   try {
      return await Promise.race([work, late]);
   } finally {
      clearTimeout(timer);
   }
}

const WINDOWS = process.platform === 'win32';
const LINUX = process.platform === 'linux';
// The environment for powershell.exe without PSModulePath: one inherited from PowerShell 7 (a CI runner) makes Windows
// PowerShell 5.1 load the wrong modules. VI: Môi trường cho powershell.exe không có PSModulePath: biến kế thừa từ
// VI: PowerShell 7 (runner CI) khiến Windows PowerShell 5.1 nạp sai module.
export const withoutModulePath = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^psmodulepath$/i.test(key)));
export const killable = (pid) => Number.isInteger(pid) && pid > 1 && pid <= 0x7fffffff && pid !== process.pid;

// Only a direct child of the test or the daemon with both switches for this test's profile may root the tree.
// VI: Chỉ tiến trình con trực tiếp của test hoặc daemon có đủ hai cờ của profile test được làm gốc cây.
export function matchesProfile(command, profile) {
   const flags = [`--flowie-daemon=${profile}`, `--user-data-dir=${join(profile, 'daemon')}`];
   if (Array.isArray(command)) {
      const first = command.findIndex((arg) => arg.startsWith('--flowie-daemon='));
      return first > 0 && command[first] === flags[0] && command[first + 1] === flags[1];
   }
   // ps on macOS flattens arguments. Both final switches must match so a profile prefix cannot match another test.
   // VI: ps trên macOS gộp các tham số. Hai cờ cuối phải khớp để tiền tố của profile không khớp với test khác.
   return typeof command === 'string' && command.endsWith(` ${flags.join(' ')}`);
}

export function killTree(pid, profile) {
   if (!killable(pid)) return;
   if (WINDOWS) {
      try {
         const expected = profile === undefined ? '' : Buffer.from(JSON.stringify([
            `--flowie-daemon=${profile}`, `--user-data-dir=${join(profile, 'daemon')}`,
         ])).toString('base64');
         const script = [
            "$ErrorActionPreference = 'Stop'",
            `$p = Get-Process -Id ${pid}`,
            'try {',
            '$null = $p.Handle',
            `$row = Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'`,
            'if ($null -eq $row -or $p.HasExited) { exit 2 }',
            profile === undefined
               ? `if ($row.ParentProcessId -ne ${process.pid}) { exit 2 }`
               : `$flags = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${expected}')) | ConvertFrom-Json;
                  $tail = ' ' + (($flags | ForEach-Object { if ($_ -match '\\s') { '"' + $_ + '"' } else { $_ } }) -join ' ');
                  if (-not $row.CommandLine.EndsWith($tail, [StringComparison]::OrdinalIgnoreCase)) { exit 2 }`,
            `& (Join-Path $env:SystemRoot 'System32/taskkill.exe') /PID ${pid} /T /F`,
            '} finally { $p.Dispose() }',
         ].join('\n');
         execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
            stdio: 'ignore', windowsHide: true, timeout: 15_000, env: withoutModulePath,
         });
      } catch {
         // Already ended. VI: Đã thoát.
      }
      return;
   }
   const table = psTable();
   const root = table.find(([one]) => one === pid);
   if (!root) return;
   let command = root[4];
   if (profile && LINUX) {
      try {
         command = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      } catch {
         return;
      }
   }
   if (profile ? !matchesProfile(command, profile) : root[1] !== process.pid) return;
   const byPid = new Map(table.map((row) => [row[0], row]));
   for (const one of [...descendants(pid, table), pid].filter(killable)) {
      const prior = byPid.get(one);
      const current = psTable(one)[0];
      if (!current || prior[2] !== current[2] || prior[3] !== current[3] || prior[4] !== current[4]) continue;
      try {
         process.kill(one, 'SIGKILL');
      } catch {
         // The process may have ended since the last check. VI: Tiến trình có thể đã thoát sau lần kiểm tra cuối.
      }
   }
}

// Every process below `pid`, read from `ps` once. VI: Mọi tiến trình bên dưới `pid`, đọc từ `ps` một lần.
export function descendants(pid, table = psTable()) {
   if (!killable(pid)) return [];
   const found = [];
   const queue = [pid];
   while (queue.length) {
      const parent = queue.shift();
      for (const [child, of] of table) {
         if (of === parent && killable(child) && child !== pid && !found.includes(child)) {
            found.push(child);
            queue.push(child);
         }
      }
   }
   return found;
}

export function psTable(pid) {
   try {
      return execFileSync('/bin/ps', ['-ww', ...(pid === undefined ? ['-A'] : ['-p', String(pid)]),
         '-o', 'pid=,ppid=,pgid=,lstart=,command='], {
         encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, timeout: 5_000,
      })
         .split('\n')
         .map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\w{3} \w{3} +\d+ [\d:]{8} \d{4})\s+(.+)\s*$/.exec(line))
         .filter(Boolean)
         .map(([, child, parent, group, startedAt, command]) => [Number(child), Number(parent), Number(group), startedAt, command]);
   } catch {
      return [];
   }
}

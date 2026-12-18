// Terminals and chats outlive the app in the session daemon; a test that ends its app stops that daemon
// too, with everything it runs.
// VI: Terminal và chat sống lâu hơn app trong daemon phiên; test kết thúc app thì cũng dừng daemon đó, cùng mọi
// VI: thứ nó đang chạy.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function stopDaemon(profile) {
   try {
      const file = join(profile, 'daemon.json');
      if (!lstatSync(file).isFile()) return;
      killTree(JSON.parse(readFileSync(file, 'utf8')).pid, resolve(profile));
   } catch {
      // No daemon was started. VI: Chưa mở daemon.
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

function psTable(pid) {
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

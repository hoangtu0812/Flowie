// Loaded first into every test file's process by scripts/run-tests.mjs (`--import`). It gives the file a temp folder of
// its own, in which every profile, daemon and stand-in agent of the file lives, so their command lines name it. It also
// starts this same module as a small process outside the file's process group, which waits for the file's process to end
// in any way (done, timed out, killed) or for the runner to be gone, and then ends whatever still names that folder, with
// everything under it, and deletes the folder. Only that random folder name selects a process, so nothing else on the
// machine can match. `node --test test/one.test.mjs` without the runner is not swept.
// VI: Được nạp đầu tiên vào tiến trình của mỗi file test bởi scripts/run-tests.mjs (`--import`). Module cho file một thư mục
// VI: tạm riêng, nơi mọi profile, daemon và agent giả của file nằm trong đó, nên dòng lệnh của chúng có tên thư mục. Module
// VI: cũng mở chính nó thành một tiến trình nhỏ ngoài nhóm tiến trình của file, chờ tiến trình của file kết thúc theo bất kỳ
// VI: cách nào (xong, quá giờ, bị kill) hoặc bộ chạy không còn, rồi dừng mọi thứ còn nêu tên thư mục đó, cùng mọi thứ bên
// VI: dưới, và xoá thư mục. Chỉ tên thư mục ngẫu nhiên đó chọn tiến trình, nên không gì khác trên máy bị trúng. Chạy
// VI: `node --test test/one.test.mjs` không qua bộ chạy thì không được dọn.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { descendants, killable, psTable, withoutModulePath } from './stop-daemon.mjs';

const WINDOWS = process.platform === 'win32';
const SELF = fileURLToPath(import.meta.url);

if (process.argv[1] === SELF) {
   const [folder, file, runner] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
   let sweeping = false;
   const sweep = () => {
      if (sweeping) return;
      sweeping = true;
      // Twice: a process may have started another while the first list was read. VI: Hai lần: một tiến trình có thể đã mở tiến trình khác trong lúc đọc danh sách đầu.
      for (let turn = 0; turn < 2; turn += 1) endNaming(basename(folder));
      try {
         rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
         // Left for the system to clean. VI: Để lại cho hệ thống dọn.
      }
      process.exit();
   };
   // The pipe closes when the file's process ends, however it ends. VI: Ống đóng khi tiến trình của file kết thúc, dù bằng cách nào.
   process.stdin.on('end', sweep).on('error', sweep).resume();
   setInterval(() => {
      try {
         process.kill(runner, 0);
      } catch {
         end(file);
         sweep();
      }
   }, 500);
} else {
   // /tmp and not the long macOS one: the daemon's socket lives in the profile, and a socket path holds 104 bytes at most.
   // VI: /tmp chứ không phải thư mục dài của macOS: socket của daemon nằm trong profile, và đường dẫn socket tối đa 104 byte.
   const folder = mkdtempSync(join(WINDOWS ? tmpdir() : '/tmp', 'flowie-t-'));
   for (const name of ['TMPDIR', 'TEMP', 'TMP']) process.env[name] = folder;
   const sweeper = spawn(process.execPath, [SELF, folder, String(process.pid), String(process.ppid)], {
      detached: true, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true,
   });
   sweeper.on('error', (error) => console.log(`[sweep] could not start: ${error.message}`));
   sweeper.unref();
   sweeper.stdin.unref();
}

function end(pid) {
   if (!killable(pid)) return;
   try {
      process.kill(pid, 'SIGKILL');
   } catch {
      // Already ended. VI: Đã thoát.
   }
}

function endNaming(name) {
   if (!WINDOWS) {
      const table = psTable();
      for (const [pid, , , , command] of table) {
         if (command.includes(name) && pid !== process.pid) for (const one of [...descendants(pid, table), pid]) end(one);
      }
      return;
   }
   try {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
         Get-CimInstance Win32_Process |
            Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${name}') -and $_.ProcessId -ne $PID -and $_.ProcessId -ne ${process.pid} } |
            ForEach-Object { & (Join-Path $env:SystemRoot 'System32/taskkill.exe') /PID $_.ProcessId /T /F }`],
      { stdio: 'ignore', windowsHide: true, timeout: 30_000, env: withoutModulePath });
   } catch {
      // The rest goes with the machine. VI: Phần còn lại đi cùng máy.
   }
}

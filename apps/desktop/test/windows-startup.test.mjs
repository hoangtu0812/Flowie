// The contract the terminal's startup command relies on (src/ai/pty.ts types it at the first chunk of output):
// on Windows, ConPTY prints control sequences before powershell.exe has started, and keys typed then are not
// lost. They wait in the console and run once, in order, however late PowerShell comes up. Checked with
// node-pty and powershell.exe themselves, so it opens no window; it runs on Windows only. DTD-1740 measured
// 240 of 240 commands run this way on CI, with a 5 s start and with 24 shells under CPU load.
// VI: Hợp đồng mà lệnh khởi động của terminal dựa vào (src/ai/pty.ts gõ nó ở mẩu output đầu tiên): trên Windows,
// VI: ConPTY in chuỗi điều khiển trước khi powershell.exe chạy, và phím gõ lúc đó không bị mất. Chúng chờ trong
// VI: console rồi chạy đúng một lần, đúng thứ tự, dù PowerShell lên trễ đến đâu. Kiểm bằng chính node-pty và
// VI: powershell.exe nên không mở cửa sổ; chỉ chạy trên Windows. DTD-1740 đo được 240/240 lệnh chạy theo cách này
// VI: trên CI, kể cả khi khởi động chậm 5 giây và khi 24 shell chạy lúc CPU bận.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const windows = process.platform === 'win32';
// Control and title sequences, which carry no text. VI: Chuỗi điều khiển và tiêu đề, không mang chữ.
const CONTROL = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const WORDS = ['alpha1', 'beta22', 'gamma3'];

// Starts PowerShell as terminal.ts does and types one line per word at the first chunk, as pty.ts does. A line
// prints its word joined from two pieces, so only running the line (not its echo) shows the whole word.
// Returns the screen text once every word is there, or what the screen shows after `wait` ms.
// VI: Mở PowerShell như terminal.ts và gõ mỗi chữ một dòng ở mẩu đầu tiên, như pty.ts. Dòng in chữ ghép từ hai
// VI: mảnh, nên chỉ khi dòng được chạy (không phải echo) mới thấy đủ chữ. Trả về chữ trên màn hình khi đủ mọi chữ,
// VI: hoặc những gì đang hiện sau `wait` ms.
async function typedAtFirstChunk(args = [], wait = 40_000) {
   const { spawn } = require('node-pty');
   const shell = spawn('powershell.exe', args, {
      name: 'xterm-256color',
      cwd: process.cwd(),
      cols: 120,
      rows: 30,
      env: { LANG: 'en_US.UTF-8', COLORTERM: 'truecolor', ...process.env },
   });
   let printed = '';
   let typed = false;
   shell.onData((text) => {
      printed += text;
      if (typed) return;
      typed = true;
      const lines = WORDS.map((word) => `Write-Output ('${word.slice(0, 2)}'+'${word.slice(2)}')`);
      shell.write(`${lines.join('\r')}\r`);
   });
   const end = Date.now() + wait;
   const shown = () => printed.replace(CONTROL, '');
   while (Date.now() < end && !WORDS.every((word) => shown().includes(word)))
      await new Promise((resolve) => setTimeout(resolve, 100));
   // Time for a second run of a line to show up, if there were one. VI: Thời gian để lần chạy thứ hai của một dòng hiện ra, nếu có.
   await new Promise((resolve) => setTimeout(resolve, 1500));
   shell.kill();
   return shown();
}

// Each word once, in the order typed. VI: Mỗi chữ một lần, theo thứ tự đã gõ.
function assertRanOnce(screen) {
   const at = WORDS.map((word) => screen.indexOf(word));
   assert.ok(
      WORDS.every((word, index) => at[index] >= 0 && screen.lastIndexOf(word) === at[index]),
      `each line runs once; the screen shows:\n${screen}`
   );
   assert.ok(at[0] < at[1] && at[1] < at[2], `in order; the screen shows:\n${screen}`);
}

test('a command typed at the first chunk runs once, in order, in powershell.exe', { skip: !windows }, async () => {
   assertRanOnce(await typedAtFirstChunk());
});

test('and so does one typed before a slow start has finished', { skip: !windows }, async () => {
   assertRanOnce(await typedAtFirstChunk(['-NoExit', '-Command', 'Start-Sleep -Seconds 5']));
});

test('and several terminals opening at once each run theirs', { skip: !windows }, async () => {
   const screens = await Promise.all(Array.from({ length: 6 }, () => typedAtFirstChunk()));
   for (const screen of screens) assertRanOnce(screen);
});

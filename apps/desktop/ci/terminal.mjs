// Checks terminals in a packaged app: the same package as Flowie, except that it starts
// terminal-app.mjs. Build it with: electron-builder --dir --config ci/terminal.yml
// VI: Kiểm tra terminal trong app đã đóng gói: gói giống hệt Flowie, chỉ khác là nó chạy
// VI: terminal-app.mjs. Build bằng: electron-builder --dir --config ci/terminal.yml
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Stands in for Claude Code: takes over the screen, reads single keys, follows the window size and
// has a process of its own.
// VI: Đóng vai Claude Code: chiếm cả màn hình, đọc từng phím, theo kích thước cửa sổ và có tiến trình
// VI: con riêng.
if (process.argv[2] === 'screen') {
   const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
   });
   const show = (text) => process.stdout.write(`\x1b[2J\x1b[H${text}\r\n`);
   const size = () => show(`size ${process.stdout.columns}x${process.stdout.rows}.`);
   process.stdout.write('\x1b[?1049h');
   process.stdin.setRawMode(true);
   process.stdin.setEncoding('utf8');
   process.stdin.on('data', (key) => {
      if (key === 'q') {
         child.kill();
         process.stdout.write('\x1b[?1049l', () => process.exit());
      } else show(`phím ${key}.`);
   });
   process.stdout.on('resize', size);
   show(`pids ${process.ppid} ${process.pid} ${child.pid}.`);
} else if (process.argv[2] === 'fast') {
   for (let line = 0; line < 50_000; line += 1) process.stdout.write(`${line} ${'x'.repeat(60)}\n`);
   process.stdout.write(`the-${'end'}\n`);
} else {
   const windows = process.platform === 'win32';
   const folder = join(import.meta.dirname, '../release/terminal');
   const program = windows
      ? join(folder, 'win-unpacked', 'Terminal.exe')
      : join(folder, 'mac-arm64', 'Terminal.app', 'Contents', 'MacOS', 'Terminal');
   const home = mkdtempSync(join(tmpdir(), 'flowie-terminal-'));
   for (const name of ['.zprofile', '.bash_profile']) {
      writeFileSync(join(home, name), 'export PATH="$PATH:/flowie-path"\n');
   }
   // What an app gets from the Dock: no PATH of the person and no language.
   // VI: Những gì app nhận được từ Dock: không có PATH của người dùng, không có ngôn ngữ.
   const env = windows
      ? { ...process.env, PATH: `${process.env.PATH};C:\\flowie-path` }
      : { HOME: home, USER: process.env.USER, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' };

   const alive = (pid) => {
      try {
         return process.kill(pid, 0);
      } catch {
         return false;
      }
   };
   const run = (ending) =>
      new Promise((resolve, reject) => {
         let output = '';
         const app = spawn(
            program,
            [
               `--user-data-dir=${join(home, 'data')}`,
               ending,
               process.execPath,
               import.meta.filename,
            ],
            { env, stdio: ['ignore', 'pipe', 'inherit'] }
         );
         app.stdout.setEncoding('utf8').on('data', (text) => {
            process.stdout.write(text);
            output += text;
            if (ending === 'crash' && /^left .*\n/m.test(output)) app.kill('SIGKILL');
         });
         app.on('error', reject);
         app.on('exit', (code) => resolve({ code, output }));
      });

   for (const ending of ['quit', 'crash']) {
      const { code, output } = await run(ending);
      if (ending === 'quit') assert.equal(code, 0);
      const pids = /^left (.*)$/m.exec(output)[1].split(' ').map(Number);
      assert.equal(pids.length, 3);
      for (let second = 0; second < 15 && pids.some(alive); second += 1) {
         await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      assert.deepEqual(pids.filter(alive), [], `still running after ${ending}`);
      console.log(`ok: nothing is left after ${ending}`);
   }
}

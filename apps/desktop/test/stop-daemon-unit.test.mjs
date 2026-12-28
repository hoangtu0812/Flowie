// The clean-up of the Electron tests (stop-daemon.mjs). A terminal process whose daemon is killed just as it opens the shell can hang on
// Windows: its script no longer runs, it never ends, and it holds the folder it was started in (DTD-2257). Its parent is gone, so
// ending the daemon's tree does not reach it. A child that blocks for ever stands in for it here.
// VI: Phần dọn dẹp của các test Electron (stop-daemon.mjs). Tiến trình terminal mà daemon bị kill đúng lúc nó đang mở shell có thể treo
// VI: trên Windows: script của nó không chạy nữa, nó không bao giờ thoát, và giữ thư mục nơi nó được mở (DTD-2257). Cha của nó đã mất
// VI: nên dừng cây của daemon không tới được nó. Ở đây một tiến trình con bị chặn mãi đóng vai nó.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { electronNaming, endApp, psTable } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const electron = createRequire(import.meta.url)('electron');
const runs = (pid) => {
   try {
      return process.kill(pid, 0);
   } catch {
      return false;
   }
};

test('a terminal process that hangs after its daemon was killed is ended, and the folder goes', async (t) => {
   const folder = mkdtempSync(join(tmpdir(), 'flowie-orphan-'));
   const profile = join(folder, 'profile');
   mkdirSync(profile);
   writeFileSync(join(folder, 'package.json'), '{ "main": "main.cjs" }');
   writeFileSync(join(folder, 'child.cjs'), `require('node:fs').writeFileSync(require('node:path').join(__dirname, 'runs'), String(process.pid));
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);`);
   writeFileSync(join(folder, 'main.cjs'), `const { app, utilityProcess } = require('electron');
app.disableHardwareAcceleration();
app.whenReady().then(() => utilityProcess.fork(require('node:path').join(__dirname, 'child.cjs')));`);
   const daemon = spawn(electron, [folder, `--user-data-dir=${join(profile, 'daemon')}`], { cwd: folder, stdio: 'ignore' });
   const ended = once(daemon, 'exit');
   const child = await until('the child runs', () => existsSync(join(folder, 'runs')) && Number(readFileSync(join(folder, 'runs'), 'utf8')));
   daemon.kill('SIGKILL');
   await ended;
   await new Promise((done) => setTimeout(done, 1_000));
   const outlived = runs(child);
   if (process.platform === 'win32') assert.ok(outlived, 'the child outlived its parent');
   const named = process.platform === 'win32' ? [] : psTable().filter(([pid, , , , command]) => pid === child || command.includes(basename(folder)));
   t.diagnostic(`the child ${child} ${outlived ? 'still runs' : 'has ended'}; ps: ${JSON.stringify(named)}`);
   if (outlived) assert.ok(electronNaming(basename(folder)).children.includes(child), 'the clean-up sees the child');
   await endApp({ profile, server: createServer(), folder });
   assert.equal(existsSync(folder), false);
   assert.equal(runs(child), false);
   if (!outlived) t.skip('here a child ends with its parent, so there was nothing to end');
});

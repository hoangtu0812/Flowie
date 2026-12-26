// Which programs belong to which session, and that only those can be stopped (DTD-2021).
// VI: Chương trình nào thuộc phiên nào, và chỉ những chương trình đó mới dừng được (DTD-2021).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { endProcess, listProcesses, ofComputer, parsePs, rowsOf } = createRequire(import.meta.url)('../dist/ai/processes.js');
const APP = '/Applications/Flowie.app/Contents';
const at = 'Thu Dec 24 09:15:04 2026';
const one = (pid, ppid, program, rest = '', cpu = 1, memory = 100) => ({ pid, ppid, program, command: `${program} ${rest}`.trim(), cpu, memory, startedAt: at });

test('ps output keeps a program path with spaces and its arguments', () => {
   const [found] = parsePs(
      `  501     1  12.5  20480 Thu Dec  3 09:15:04 2026     /Applications/My App.app/Contents/MacOS/My App --flag one\n`,
      '  501 /Applications/My App.app/Contents/MacOS/My App\n'
   );
   assert.deepEqual(found, { pid: 501, ppid: 1, cpu: 12.5, memory: 20480 * 1024, startedAt: 'Thu Dec 3 09:15:04 2026', program: '/Applications/My App.app/Contents/MacOS/My App', command: '/Applications/My App.app/Contents/MacOS/My App --flag one' });
});

test('CPU is a share of the whole computer, never above 100', () => {
   assert.deepEqual(ofComputer([one(1, 0, 'busy', '', 160), one(2, 0, 'all', '', 1605)], 16).map(({ cpu }) => cpu), [10, 100]);
});

test('programs are named after their session, and Flowie’s own processes are added up', () => {
   const helper = `${APP}/Frameworks/Flowie Helper.app/Contents/MacOS/Flowie Helper`;
   const all = [
      one(10, 1, `${APP}/MacOS/Flowie`, '', 5, 500),
      one(11, 10, helper, '--type=renderer', 7, 300),
      one(20, 1, `${APP}/MacOS/Flowie`, '--daemon', 2, 200),
      one(21, 20, helper, '--type=utility', 1, 50),
      one(22, 21, '-zsh', '', 0, 9),
      one(23, 22, '/usr/local/bin/node', 'server.js', 90, 900),
      one(30, 20, '/Users/me/.local/bin/claude', '--resume 7d0c', 40, 400),
      one(31, 30, '/bin/sh', '-c npm test', 3, 30),
      one(99, 1, '/usr/bin/other', '', 50, 50),
   ];
   const rows = rowsOf(all, 10, { daemon: 20, roots: [{ pid: 21, ptyId: 'pty', worktreeId: 'w' }, { session: '7d0c', chatId: 'chat', worktreeId: 'w', agent: 'claude', tokens: 1200 }] });
   assert.deepEqual(rows.map(({ pid }) => pid).sort((a, b) => a - b), [10, 20, 22, 23, 30, 31]);
   const row = (pid) => rows.find((row) => row.pid === pid);
   assert.deepEqual([row(10).cpu, row(10).memory, row(10).own], [12, 800, true]);
   assert.deepEqual([row(20).cpu, row(20).memory, row(20).name], [3, 250, 'flowie-daemon']);
   assert.deepEqual([row(22).name, row(22).ppid, row(22).ptyId], ['zsh', 20, 'pty']);
   assert.deepEqual([row(23).ptyId, row(23).name, row(23).detail], ['pty', 'node', 'server.js']);
   assert.deepEqual([row(30).chatId, row(30).tokens], ['chat', 1200]);
   assert.deepEqual([row(31).chatId, row(31).tokens], ['chat', undefined]);
});

test('a process is ended only under the daemon, by its number and start time, and never Flowie itself', async () => {
   // The first child stands in for the daemon, what it starts for a session's program.
   // VI: Tiến trình con đầu đóng vai daemon, thứ nó mở đóng vai chương trình của một phiên.
   const program = process.platform === 'win32' ? ['ping', ['-n', '300', '127.0.0.1']] : ['sleep', ['300']];
   const script = `const child = require('child_process').spawn(${JSON.stringify(program[0])}, ${JSON.stringify(program[1])}, { stdio: 'ignore' }); child.on('exit', () => console.log('ended')); console.log(child.pid); setInterval(() => {}, 1000)`;
   const daemon = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
   const outside = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
   const sessions = { daemon: daemon.pid, roots: [] };
   let pid;
   try {
      pid = Number(String((await once(daemon.stdout, 'data'))[0]));
      const { rows, totalMemory } = await listProcesses(sessions);
      assert.ok(totalMemory > 0);
      const row = rows.find((one) => one.pid === pid);
      assert.equal(row.name.toLowerCase(), program[0]);
      const own = rows.find((one) => one.pid === daemon.pid);
      assert.equal(own.own, true);
      await assert.rejects(endProcess(sessions, daemon.pid, own.startedAt, 'force'), /Flowie/);
      await assert.rejects(endProcess(sessions, outside.pid, own.startedAt, 'force'), /no longer|không còn/);
      await assert.rejects(endProcess(sessions, pid, 'another time', 'force'), /no longer|không còn/);
      const ended = once(daemon.stdout, 'data');
      await endProcess(sessions, pid, row.startedAt, 'force');
      assert.match(String((await ended)[0]), /ended/);
      assert.deepEqual([daemon.exitCode, outside.exitCode], [null, null]);
   } finally {
      daemon.kill('SIGKILL');
      outside.kill('SIGKILL');
      if (pid) try { process.kill(pid, 'SIGKILL'); } catch { /* It has ended. VI: Đã kết thúc. */ }
   }
});

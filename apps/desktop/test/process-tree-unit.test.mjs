// How agent process trees end, with no app and no window: stopTree ends an agent together with what it started,
// the daemon's journal names the agents it runs and forgets those that exit, the next daemon stops what a dead
// daemon left and nothing else (not a live daemon's agents, not a pid now held by another process), and the test
// cleanup finds every descendant of a process.
// VI: Cây tiến trình agent kết thúc thế nào, không cần app hay cửa sổ: stopTree dừng agent cùng những gì nó đã mở,
// VI: journal của daemon ghi các agent nó chạy và bỏ những agent đã thoát, daemon kế tiếp dừng những gì daemon đã chết
// VI: để lại và không gì khác (không agent của daemon còn sống, không pid nay thuộc tiến trình khác), và phần dọn của
// VI: test tìm được mọi tiến trình con cháu của một tiến trình.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { descendants } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
const { journalChildren, ownChild, startTimes, stopTree, sweepOrphans } = require('../dist/ai/process-tree.js');

const root = mkdtempSync(join(tmpdir(), 'flowie-process-tree-'));
const running = [];
after(() => {
   for (const child of running) child.kill('SIGKILL');
   rmSync(root, { recursive: true, force: true });
});

const alive = (pid) => {
   try {
      process.kill(pid, 0);
      return true;
   } catch {
      return false;
   }
};

// A process that runs until it is killed, in a group of its own outside Windows as the engines' are.
// VI: Một tiến trình chạy tới khi bị kill, ngoài Windows trong nhóm riêng như các engine.
function sleeper(script = 'setInterval(() => {}, 1000)') {
   const child = spawn(process.execPath, ['-e', script], {
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
   });
   running.push(child);
   return child;
}

// The pid of a process that has already ended. VI: Pid của một tiến trình đã kết thúc.
async function endedPid() {
   const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
   await new Promise((resolve) => child.once('exit', resolve));
   return child.pid;
}

test('stopTree ends an agent together with the process it started', async () => {
   const agent = sleeper(
      "const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });" +
         "process.stdout.write(String(c.pid) + '\\n'); setInterval(() => {}, 1000);"
   );
   const started = Number(
      await new Promise((resolve) => agent.stdout.once('data', (chunk) => resolve(String(chunk).trim())))
   );
   assert.ok(alive(started));
   stopTree(agent);
   await until('agent and its child gone', () => !alive(agent.pid) && !alive(started), 15_000);
});

test('start times are read for running pids only, the same each time', async () => {
   const gone = await endedPid();
   const first = await startTimes([process.pid, gone]);
   const second = await startTimes([process.pid]);
   assert.ok(first.get(process.pid));
   assert.equal(first.get(process.pid), second.get(process.pid));
   assert.equal(first.has(gone), false);
   assert.equal((await startTimes([])).size, 0);
});

test('a dead daemon\'s agents are stopped; a live daemon\'s, and a reused pid, are not', async () => {
   const folder = join(root, 'sweep', 'children');
   mkdirSync(folder, { recursive: true });
   const orphan = sleeper();
   const kept = sleeper();
   const reused = sleeper();
   const times = await startTimes([process.pid, orphan.pid, kept.pid, reused.pid]);
   const deadOwner = await endedPid();
   writeFileSync(
      join(folder, `${deadOwner}.json`),
      JSON.stringify({
         owner: { pid: deadOwner, startedAt: 'long ago' },
         children: [
            { pid: orphan.pid, startedAt: times.get(orphan.pid) },
            // Same pid, another start time: the pid now belongs to another process. VI: Cùng pid, khác thời điểm: pid nay thuộc tiến trình khác.
            { pid: reused.pid, startedAt: 'another process' },
         ],
      })
   );
   // A live owner is named by its journal, not by its file name. VI: Chủ còn sống được nhận theo nội dung journal, không theo tên file.
   writeFileSync(
      join(folder, '1.json'),
      JSON.stringify({ owner: { pid: process.pid, startedAt: times.get(process.pid) }, children: [{ pid: kept.pid, startedAt: times.get(kept.pid) }] })
   );
   // An unreadable journal is removed. VI: Journal không đọc được bị xoá.
   writeFileSync(join(folder, '2.json'), '{broken');
   const own = await sweepOrphans(folder);
   assert.deepEqual(own, { owner: { pid: process.pid, startedAt: times.get(process.pid) }, children: [] });
   await until('orphan stopped', () => !alive(orphan.pid), 15_000);
   assert.ok(alive(kept.pid), 'a live daemon keeps its agents');
   assert.ok(alive(reused.pid), 'a pid held by another process is not touched');
   assert.equal(existsSync(join(folder, `${deadOwner}.json`)), false);
   assert.equal(existsSync(join(folder, '2.json')), false);
   assert.ok(existsSync(join(folder, '1.json')));
});

test('the journal names an agent while it runs and forgets it when it exits', async () => {
   const home = join(root, 'journal');
   const journal = await journalChildren(home);
   assert.ok(journal, 'the journal started');
   const read = () => JSON.parse(readFileSync(journal.file, 'utf8'));
   assert.deepEqual(read().children, []);
   const agent = sleeper();
   ownChild(agent);
   await until('agent in the journal', () => read().children.some(({ pid }) => pid === agent.pid), 15_000);
   agent.kill('SIGKILL');
   await until('agent out of the journal', () => read().children.length === 0, 15_000);
});

test('the test cleanup finds every descendant, not only children', () => {
   const table = [
      [10, 1],
      [11, 10],
      [12, 11],
      [13, 10],
      [20, 1],
      [21, 20],
   ];
   assert.deepEqual(descendants(10, table).sort(), [11, 12, 13]);
   assert.deepEqual(descendants(99, table), []);
});

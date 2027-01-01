// The first question to the system's key waits its turn on macOS (src/keychain.ts, DTD-2448), without the app. Each `inTurn` stands for a process.
// VI: Câu hỏi đầu tiên tới khoá của hệ thống phải chờ tới lượt trên macOS (src/keychain.ts, DTD-2448), không cần app. Mỗi `inTurn` đóng vai một tiến trình.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, utimesSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder, inTurn;
let made = 0;
const place = () => join(folder, `turn-${++made}`);
const now = async () => 'now';

before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-turn-'));
   const electron = join(folder, 'electron.cjs');
   writeFileSync(electron, '');
   const outfile = join(folder, 'keychain.cjs');
   await build({ entryPoints: ['src/keychain.ts'], bundle: true, format: 'cjs', platform: 'node', outfile, logLevel: 'silent', alias: { electron } });
   ({ inTurn } = createRequire(import.meta.url)(outfile));
});
after(() => rm(folder, { recursive: true, force: true }));

test('the second process asks only once the first was answered, whatever the answer was', async () => {
   for (const settle of ['resolve', 'reject']) {
      const file = place();
      const question = Promise.withResolvers();
      const first = inTurn(file)(() => question.promise);
      const order = [];
      const second = inTurn(file)(async () => order.push('second'));
      await new Promise((done) => setTimeout(done, 200));
      assert.deepEqual(order, []);
      question[settle](new Error('The answer'));
      await first.catch((cause) => assert.match(cause.message, /^The answer$/));
      await second;
      assert.deepEqual(order, ['second']);
      assert.equal(existsSync(file), false);
   }
});

test('two processes that begin together never ask together', async () => {
   const file = place();
   let asking = 0;
   await Promise.all(Array.from({ length: 6 }, () => inTurn(file)(async () => {
      assert.equal(++asking, 1);
      await new Promise((done) => setTimeout(done, 20));
      asking--;
   })));
});

test('a question the person leaves open holds nobody longer than the limit, and its answer still counts', async () => {
   const file = place();
   const question = Promise.withResolvers();
   const first = inTurn(file, 300)(() => question.promise);
   assert.equal(await inTurn(file, 300)(now), 'now');
   question.resolve('late');
   assert.equal(await first, 'late');
});

test('within one process only the first question waits', async () => {
   const file = place();
   const ask = inTurn(file);
   await ask(now);
   writeFileSync(file, String(process.pid));
   const began = Date.now();
   await ask(now);
   assert.ok(Date.now() - began < 1000);
});

test('a turn left by a process that is gone, or long ago, is taken at once', async () => {
   const gone = spawnSync(process.execPath, ['-e', '']).pid;
   for (const [pid, age] of [[gone, 0], [process.pid, 60]]) {
      const file = place();
      writeFileSync(file, String(pid));
      const at = Date.now() / 1000 - age;
      utimesSync(file, at, at);
      const began = Date.now();
      await inTurn(file)(now);
      assert.ok(Date.now() - began < 2000);
   }
});

test('without a place for the turn, and off macOS, the question is asked at once', async () => {
   assert.equal(await inTurn(join(folder, 'missing', 'turn'))(now), 'now');
   assert.equal(await inTurn()(now), 'now');
});

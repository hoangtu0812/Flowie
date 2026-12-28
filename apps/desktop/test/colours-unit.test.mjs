// The time limit of the thread that colours code (ai/colours.ts, DTD-2187) is for the colouring only: on a slow computer starting the
// thread and loading the library took longer than the limit, and the first file opened stayed plain. The real module, beside a stand-in library.
// VI: Hạn giờ của luồng tô màu code (ai/colours.ts, DTD-2187) chỉ dành cho việc tô: trên máy chậm, mở luồng và nạp thư viện lâu hơn hạn đó,
// VI: và file đầu tiên mở ra bị để chữ thường. Module thật, đặt cạnh một thư viện giả.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = mkdtempSync(join(tmpdir(), 'flowie-colours-'));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const hold = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// `colourRuns(ms)` takes that long. VI: `colourRuns(ms)` mất đúng chừng ấy thời gian.
function withLibrary(name, load) {
   for (const folder of ['ai', 'ai-ui']) mkdirSync(join(root, name, folder), { recursive: true });
   copyFileSync(fileURLToPath(new URL('../dist/ai/colours.js', import.meta.url)), join(root, name, 'ai', 'colours.js'));
   writeFileSync(join(root, name, 'ai-ui', 'code-colours.js'), `const hold = ${hold}; ${load}; exports.colourRuns = (ms) => { hold(ms); return 'coloured'; };`);
   return createRequire(import.meta.url)(join(root, name, 'ai', 'colours.js')).inThread;
}

test('a library that loads slowly still gives the colours', async () => {
   assert.equal(await withLibrary('slow', 'hold(3000)')('colourRuns', [0]), 'coloured');
});

test('colouring that takes longer than two seconds is cut off, in a new thread and in the one that was kept', async () => {
   const inThread = withLibrary('quick', '');
   for (const kept of [false, true]) {
      if (kept) assert.equal(await inThread('colourRuns', [0]), 'coloured');
      const from = performance.now();
      assert.equal(await inThread('colourRuns', [20_000]), undefined);
      const took = performance.now() - from;
      assert.ok(took >= 1990 && took < 6000, `${took} ms`);
   }
});

test('a library that cannot be loaded gives no answer, at once', async () => {
   const from = performance.now();
   assert.equal(await withLibrary('broken', "throw new Error('broken')")('colourRuns', [0]), undefined);
   assert.ok(performance.now() - from < 6000);
});

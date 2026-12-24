// The commit graph against its parents, the lines of a diff, and where a note lands after the file moved (DTD-2012).
// VI: Sơ đồ commit đối chiếu với cha của chúng, các dòng của một diff, và ghi chú rơi vào đâu sau khi file dịch chuyển (DTD-2012).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function load(entry) {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-graph-'));
   const file = join(folder, 'out.mjs');
   try {
      await build({ entryPoints: [entry], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
      return await import(pathToFileURL(file).href);
   } finally {
      await rm(folder, { recursive: true, force: true });
   }
}
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const { graphOf } = await load('src/ai-ui/graph.ts');
const { rowOf, notesText } = await load('src/ai-ui/review.ts');

// Follows each line from a commit down to the commit it ends at. VI: Đi theo từng đường từ một commit xuống tới commit nó kết thúc.
function reached(commits, rows, at, lane) {
   for (let row = at + 1; row < rows.length; row++) {
      const step = rows[row].up.filter(([from]) => from === lane);
      assert.equal(step.length, 1, `row ${row} has one line in lane ${lane}`);
      if (step[0][1] === rows[row].lane && !rows[row].down.some(([from, to]) => from === lane && to === lane && lane !== rows[row].lane)) return commits[row].hash;
      lane = step[0][1];
   }
   return undefined;
}

test('every line of the graph leads from a commit to each of its parents', () => {
   let seed = 11;
   const random = (most) => (seed = (seed * 48271) % 2147483647) % most;
   for (let round = 0; round < 200; round++) {
      const size = 2 + random(30);
      const commits = Array.from({ length: size }, (_one, index) => {
         const later = size - index - 1;
         const parents = new Set();
         if (later) for (let count = random(8) === 0 ? 3 : random(3) === 0 ? 2 : random(12) === 0 ? 0 : 1; count > 0; count--) parents.add(`c${index + 1 + random(Math.min(later, 6))}`);
         return { hash: `c${index}`, parents: [...parents] };
      });
      const rows = graphOf(commits);
      commits.forEach(({ parents }, at) => {
         const mine = rows[at].down.filter(([from]) => from === rows[at].lane);
         const targets = new Set(mine.map(([, to]) => reached(commits, rows, at, to)));
         for (const parent of parents) assert.ok(targets.has(parent), `round ${round}: ${commits[at].hash} reaches ${parent}`);
         assert.ok(rows[at].width > Math.max(rows[at].lane, ...rows[at].down.flat(), -1));
      });
   }
});

test('a straight history stays in one lane, and a merge opens a second and closes it', () => {
   const rows = graphOf([
      { hash: 'm', parents: ['b', 's'] },
      { hash: 's', parents: ['a'] },
      { hash: 'b', parents: ['a'] },
      { hash: 'a', parents: [] },
   ]);
   assert.deepEqual(rows.map(({ lane }) => lane), [0, 1, 0, 0]);
   assert.deepEqual(rows.map(({ width }) => width), [2, 2, 2, 2]);
});

test('a note follows its line, and is kept aside once the line is gone', () => {
   const line = (text, now) => ({ kind: 'add', text, now });
   const note = { path: 'a.ts', line: line('x', 5), around: [line('x', 5)], text: ' why? ' };
   assert.equal(rowOf(note, [line('x', 1), line('y', 4), line('x', 7)]), 2);
   assert.equal(rowOf(note, [line('y', 5)]), -1);
   assert.equal(notesText([note]), '`a.ts:5`\n```diff\n+x\n```\nwhy?\n');
});

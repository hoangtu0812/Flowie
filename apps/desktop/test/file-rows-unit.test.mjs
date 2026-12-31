// The rows of a file tab with their marks (DTD-2157), where a line goes when the file changes, and ticking a task.
// VI: Các dòng của tab file kèm dấu (DTD-2157), một dòng đi đâu khi file đổi, và tích một việc.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
const { changedPlaces, fileRows, movedBy, tickAt } = require('../dist/ai/file-rows.js');
const { lookAt } = require('../dist/ai/patch.js');
const { diffWithText } = require('../dist/ai/source.js');
let root;
const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-C', root, ...args], { encoding: 'utf8' });
const put = (text, name = 'a.ts') => writeFile(join(root, name), text);
// Each row as its sign and text. VI: Mỗi dòng gồm dấu và chữ.
const seen = (rows) => rows.map(({ kind, changed, text }) => ({ add: changed ? '~' : '+', del: '-', same: ' ' })[kind] + text);
const marked = ({ text, marks = [] }) => marks.map(([from, to]) => text.slice(from, to));

before(async () => {
   root = await mkdtemp(join(tmpdir(), 'flowie-file-rows-'));
   git('init', '-q');
   git('config', 'core.autocrlf', 'false');
});
after(() => rm(root, { recursive: true, force: true }));

test('a line much like the old one is changed, with its new words marked; others are gone and new, in place', async () => {
   await put('import a;\nconst FEE = 30_000;\n\nfunction fee(order) {\n  const one = table[order.address.city] ?? FEE;\n  return one;\n}\n\n// Free from here.\nexport const free = (total) => total >= 500_000;\nlast();\n');
   git('add', '-A');
   await put('import a;\nconst FEE = 32_000;\n\nfunction fee(order) {\n  // Each address has its own.\n  const all = order.addresses.map((d) => table[d.city] ?? FEE);\n  return all.reduce((sum, one) => sum + one, 0);\n}\n\n// Free from here.\n// Set by sales.\nexport const free = (total) => total >= 300_000;\n');
   const text = 'import a;\nconst FEE = 32_000;\n\nfunction fee(order) {\n  // Each address has its own.\n  const all = order.addresses.map((d) => table[d.city] ?? FEE);\n  return all.reduce((sum, one) => sum + one, 0);\n}\n\n// Free from here.\n// Set by sales.\nexport const free = (total) => total >= 300_000;\n';
   const rows = fileRows(text, (await lookAt(root, 'a.ts')).diff);
   assert.deepEqual(seen(rows), [
      ' import a;',
      '~const FEE = 32_000;',
      ' ',
      ' function fee(order) {',
      '-  const one = table[order.address.city] ?? FEE;',
      '-  return one;',
      '+  // Each address has its own.',
      '+  const all = order.addresses.map((d) => table[d.city] ?? FEE);',
      '+  return all.reduce((sum, one) => sum + one, 0);',
      ' }',
      ' ',
      ' // Free from here.',
      '+// Set by sales.',
      '~export const free = (total) => total >= 300_000;',
      '-last();',
      ' ',
   ]);
   assert.deepEqual(rows.filter(({ changed }) => changed).map(marked), [['32_000'], ['300_000']]);
   assert.deepEqual(rows.flatMap(({ now }) => now ?? []), text.split('\n').map((_line, index) => index + 1));
   assert.deepEqual(changedPlaces(rows), [2, 5, 11]);
});

test('lines taken out at the start, in the middle and at the end stay where they were', async () => {
   await put('1\n2\n3\n4\n5\n');
   git('add', '-A');
   await put('2\n4\n');
   const rows = fileRows('2\n4\n', (await lookAt(root, 'a.ts')).diff);
   assert.deepEqual(seen(rows), ['-1', ' 2', '-3', ' 4', '-5', ' ']);
   assert.deepEqual(changedPlaces(rows), [1, 2, 3]);
   assert.deepEqual(changedPlaces(fileRows('a')), []);
});

test('Windows line endings, a byte order mark and a diff of another moment', async () => {
   await put('\ufeffone\r\ntwo\r\nthree\r\n', 'w.txt');
   git('add', '-A');
   await put('\ufeffone more\r\ntwo\r\nthree\r\n', 'w.txt');
   const { diff } = await lookAt(root, 'w.txt');
   assert.deepEqual(seen(fileRows('one more\ntwo\nthree\n', diff)), ['~one more', ' two', ' three', ' ']);
   assert.deepEqual(seen(fileRows('something else\ntwo\nthree\n', diff)), [' something else', ' two', ' three', ' ']);
   // Only the endings are other: nothing changed. VI: Chỉ kiểu xuống dòng khác: không có gì đổi.
   await put('\ufeffone\ntwo\nthree\n', 'w.txt');
   assert.equal((await lookAt(root, 'w.txt')).diff, '');
});

test('the disk is asked cheaply: nothing until the file or the index changed; no marks outside git', async () => {
   await put('one\n', 'n.txt');
   const first = await lookAt(root, 'n.txt');
   assert.equal(first.diff, '', 'git does not follow it yet');
   assert.equal(await lookAt(root, 'n.txt', first.mark), undefined);
   git('add', '-A');
   const second = await lookAt(root, 'n.txt', first.mark);
   assert.notEqual(second.mark, first.mark);
   await put('one two\n', 'n.txt');
   assert.match((await lookAt(root, 'n.txt', second.mark)).diff, /\+one two/);
   git('add', '-A');
   assert.equal((await lookAt(root, 'n.txt', second.mark)).diff, '');
   const outside = await mkdtemp(join(tmpdir(), 'flowie-no-git-'));
   try {
      await writeFile(join(outside, 'x.txt'), 'x');
      const { mark, diff } = await lookAt(outside, 'x.txt');
      assert.equal(diff, '');
      assert.equal(await lookAt(outside, 'x.txt', mark), undefined);
      await assert.rejects(() => lookAt(outside, '../x.txt'));
   } finally {
      await rm(outside, { recursive: true, force: true });
   }
});

test('a line is found again after the file changed around it', async () => {
   const old = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nn\n';
   await put('new\nnew\na\nb\nC\nd\ne\nf\ng\nh\ni\nj\nl\nm\nn\nend\n', 'm.txt');
   const { fresh, lineOf } = movedBy(await diffWithText(root, 'm.txt', old));
   assert.deepEqual(fresh, [1, 2, 5, 16]);
   assert.deepEqual([1, 2, 3, 4, 10, 12, 14].map(lineOf), [3, 4, 5, 6, 12, 13, 15]);
   assert.equal(lineOf(11), 13, 'a line taken out: the one that came up in its place');
   assert.deepEqual(movedBy('').fresh, []);
   assert.equal(movedBy('').lineOf(7), 7);
});

test('ticking changes one character, only where a task is', () => {
   const text = '- [ ] one\n  1. [x] two\n- three [ ]\n';
   assert.equal(tickAt(text, 0), '- [x] one\n  1. [x] two\n- three [ ]\n');
   assert.equal(tickAt(text, 12), '- [ ] one\n  1. [ ] two\n- three [ ]\n');
   assert.equal(tickAt(text, text.indexOf('- three')), undefined);
});

test('a file written anew does not hold the screen', () => {
   // Four times the lines may take four times as long, not sixteen. The best of a few turns, as other work on the machine only makes one slower.
   // VI: Số dòng gấp bốn thì được lâu gấp bốn, không phải mười sáu. Lấy lượt nhanh nhất, vì việc khác trên máy chỉ làm một lượt chậm đi.
   // Up to ten rounds, and one good one is enough: a busy machine has a quiet moment, code that takes sixteen times as long has none.
   // VI: Tối đa mười vòng, một vòng tốt là đủ: máy bận vẫn có lúc rảnh, còn mã lâu gấp mười sáu thì không vòng nào đạt.
   const best = (count) => {
      const body = (word) => Array.from({ length: count }, (_one, index) => `   const ${word}${index} = compute(${word}, ${index}, options.values[${index}]);`);
      const now = body('next');
      const diff = [`@@ -1,${count} +1,${count} @@`, ...body('old').map((line) => `-${line}`), ...now.map((line) => `+${line}`)].join('\n');
      return Math.min(...Array.from({ length: 5 }, () => {
         const started = performance.now();
         const rows = fileRows(now.join('\n'), diff);
         const took = performance.now() - started;
         assert.ok(rows.length >= count);
         return took;
      }));
   };
   let one, four;
   for (let round = 1; round <= 10 && !(four < one * 9 + 5); round++) {
      [one, four] = [best(1250), best(5000)];
      console.log(`# round ${round}: ${one.toFixed(1)} ms, and ${four.toFixed(1)} ms for four times as much`);
   }
   assert.ok(four < one * 9 + 5, `${one.toFixed(1)} ms, and ${four.toFixed(1)} ms for four times as much`);
});

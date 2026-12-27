// Which words of a changed line are marked, and where an edit landed in its file, without the app (DTD-2155).
// VI: Chữ nào của dòng thay đổi được tô, và lần sửa nằm ở đâu trong file, không cần app (DTD-2155).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hunkOf, patchText } from '../dist/ai/diff.js';
import { changedWords } from '../dist/ai/words.js';

const lines = (text) => text.split('\n').map((line) => ({ kind: { '-': 'del', '+': 'add' }[line[0]] ?? 'same', text: line.slice(1) }));
const marked = (text) => {
   const all = lines(text);
   const marks = changedWords(all);
   return all.map((line, row) => (marks.get(row) ?? []).map(([from, to]) => line.text.slice(from, to)));
};

test('one word changed in a long line is the only one marked', () => {
   const words = Array.from({ length: 90 }, (_, index) => `word${index}`);
   const now = words.with(60, 'other');
   assert.deepEqual(marked(` same\n-${words.join(' ')}\n+${now.join(' ')}`), [[], ['word60'], ['other']]);
});

test('words side by side share one mark, Vietnamese letters stay whole, and signs count', () => {
   assert.deepEqual(marked('-phí giao hàng là 32'), [[]]);
   assert.deepEqual(marked('-tổng phí giao hàng = 32;\n+tổng phí vận chuyển = 32;'), [['giao hàng'], ['vận chuyển']]);
   assert.deepEqual(marked('-if (a < b) return;\n+if (a > b) return;'), [['<'], ['>']]);
});

test('lines only added, only removed or simply others have no marks', () => {
   assert.deepEqual(marked('+one\n+two\n same\n-three'), [[], [], [], []]);
   assert.deepEqual(marked('-import fs from "fs";\n+const total = sum(rows);'), [[], []]);
});

test('a line split in two marks only what is new', () => {
   assert.deepEqual(marked('-const a = one(two);\n+const b = two;\n+const a = one(b);'), [['two'], ['b = two;'], ['const', 'b']]);
});

test('a line too long keeps its colour only, and 2,000 changed lines take no noticeable time', () => {
   const long = 'x '.repeat(600);
   assert.deepEqual(marked(`-${long}a\n+${long}b`), [[], []]);
   const line = (index, last) => `const value${index} = compute(first, second, third, ${last}) ?? fallback${index};`;
   const apart = Array.from({ length: 2000 }, (_, index) => `-${line(index, 'old')}\n+${line(index, 'fresh')}`).join('\n same\n');
   const together = [...Array.from({ length: 2000 }, (_, index) => `-${line(index, 'old')}`), ...Array.from({ length: 2000 }, (_, index) => `+${line(index, 'fresh')}`)].join('\n');
   for (const text of [apart, together]) {
      const all = lines(text);
      const at = performance.now();
      const marks = changedWords(all);
      const took = performance.now() - at;
      assert.ok(took < 400, `${took} ms`);
      assert.equal(marks.size, 4000);
   }
   // One huge block with other line counts is not compared at all. VI: Một khối rất lớn, hai phía khác số dòng, thì không so.
   assert.equal(changedWords(lines(`${together}\n+one more`)).size, 0);
});

test('the hunks of Claude Code become a diff; anything else is no diff', () => {
   assert.equal(patchText([{ oldStart: 6, oldLines: 2, newStart: 6, newLines: 2, lines: [' a', '-b', '+c'] }]), '@@ -6,2 +6,2 @@\n a\n-b\n+c');
   for (const wrong of [undefined, null, [], 'x', [{ oldStart: '6', lines: [] }]]) assert.equal(patchText(wrong), undefined);
});

test('an edit is found in its file with a line around it, or not at all when that would be a guess', () => {
   const file = 'one\ntwo\nthree now\nfour\nfive\n';
   // Inside one line: the whole line shows. VI: Bên trong một dòng: hiện cả dòng.
   assert.equal(hunkOf(file, 'three', 'three now'), '@@ -3,1 +3,1 @@\n-three\n+three now');
   assert.equal(hunkOf(file, 'two\nthree\nfour', 'two\nthree now\nfour'), '@@ -2,3 +2,3 @@\n two\n-three\n+three now\n four');
   assert.equal(hunkOf('one\r\ntwo\r\nthree\r\n', 'two', 'two\nthree'), '@@ -2,1 +2,2 @@\n two\n+three');
   assert.equal(hunkOf('new\nlast\n', 'old\n', 'new\n'), '@@ -1,1 +1,1 @@\n-old\n+new');
   assert.equal(hunkOf('a\na\n', 'b', 'a'), undefined);
   assert.equal(hunkOf(file, 'gone', ''), undefined);
   assert.equal(hunkOf(file, 'x', 'not there'), undefined);
});

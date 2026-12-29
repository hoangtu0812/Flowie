import assert from 'node:assert/strict';
import { diffLines, findNote, laneAt, LANES, noteOn, notesFrom, notesText, noteText, putNote } from '../src/diff.ts';

const lines = diffLines(
   ['diff --git a/q.sql b/q.sql', '--- a/q.sql', '+++ b/q.sql', '@@ -3,3 +3,3 @@ x', ' select 1', '--- old note', '+-- new note', ' ;', '\\ No newline at end of file', ''].join('\n')
);
// A changed line that looks like a header stays a line. VI: Dòng thay đổi trông giống phần đầu diff vẫn là một dòng.
assert.deepEqual(lines.slice(1), [
   { kind: 'same', text: 'select 1', at: 3 },
   { kind: 'del', text: '-- old note', at: 4 },
   { kind: 'add', text: '-- new note', at: 4 },
   { kind: 'same', text: ';', at: 5 },
]);
assert.deepEqual(diffLines('Binary files a/x.png and b/x.png differ\n').map(({ kind }) => kind), ['meta']);
assert.equal(noteText('q.sql', lines[2], ' Keep it '), '`q.sql:4` (the removed line)\n```\n-- old note\n```\nKeep it');
assert.match(noteText('a.md', { kind: 'add', text: '```js', at: 1 }, 'x'), /^`a\.md:1`\n````\n```js\n````\nx$/);
// The removed and the added line 4 keep notes of their own; one is rewritten in its place, and an empty one is gone.
// VI: Dòng 4 bị xoá và dòng 4 thêm vào có ghi chú riêng; viết lại thì thay đúng chỗ, và ghi chú rỗng thì bỏ.
const [gone, added] = [lines[2], lines[3]];
let notes = putNote(putNote([], noteOn('q.sql', gone, 'why?')), noteOn('q.sql', added, ' better '));
assert.deepEqual([findNote(notes, noteOn('q.sql', gone)).text, findNote(notes, noteOn('q.sql', added)).text], ['why?', 'better']);
assert.equal(findNote(notes, noteOn('other.sql', gone)), undefined);
assert.equal(findNote(notes, noteOn('q.sql', { ...gone, text: 'moved' })), undefined, 'another line has that number now');
notes = putNote(notes, noteOn('q.sql', gone, 'keep'));
assert.equal(notesText(notes), '`q.sql:4` (the removed line)\n```\n-- old note\n```\nkeep\n\n`q.sql:4`\n```\n-- new note\n```\nbetter');
assert.deepEqual(putNote(notes, noteOn('q.sql', gone)).map(({ text }) => text), ['better']);
assert.deepEqual(putNote([], noteOn('q.sql', gone, ' ')), []);
assert.deepEqual([notesFrom(JSON.stringify(notes)), notesFrom(undefined), notesFrom('{')], [notes, [], []]);
// Lanes keep their order and stay in their strip, and the commonest graphs have a place for each. VI: Các làn giữ thứ tự và không ra khỏi dải của chúng; sơ đồ thường gặp có đủ chỗ cho từng làn.
for (const widest of [1, 3, 6, 14, 40]) {
   const places = Array.from({ length: widest }, (_, lane) => laneAt(lane, widest));
   assert.ok(places[0] === 0 && places.every((at, lane) => at <= LANES && (!lane || at >= places[lane - 1])), `${widest} lanes: ${places}`);
   assert.equal(new Set(places).size, Math.min(widest, 8));
}

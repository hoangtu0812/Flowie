import assert from 'node:assert/strict';
import { diffLines, noteText } from '../src/diff.ts';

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

// Checks src/blocks.ts: list numbers and nesting. VI: Kiểm tra src/blocks.ts: số thứ tự và cấp của danh sách.
import assert from 'node:assert/strict';
import { blocksOf, spansOf } from '../src/blocks.ts';

const marks = (source) => blocksOf(source).flatMap((block) => (block.kind === 'list' ? [block.items.map(({ mark, depth, text }) => `${depth}${mark}${text}`).join('|')] : []));
assert.deepEqual(marks('1. a\n2. b'), ['01.a|02.b']);
// Code between two steps does not start the count again. VI: Mã nằm giữa hai bước không làm đếm lại từ đầu.
assert.deepEqual(marks('1. a\n```\nx\n```\n2. b\n3. c'), ['01.a', '02.b|03.c']);
assert.deepEqual(marks('1. a\n1. b\n1. c'), ['01.a|02.b|03.c']);
assert.deepEqual(marks('- a\n  - b\n    1. c\n    2. d\n- e'), ['0•a|1•b|21.c|22.d|0•e']);
assert.deepEqual(marks('1. a\n   - x\n2. b\n   - y'), ['01.a|1•x|02.b|1•y']);
assert.deepEqual(marks('- a\n\t- b'), ['0•a|1•b']);
assert.deepEqual(blocksOf('text\n- a\n\nend').map(({ kind }) => kind), ['paragraph', 'list', 'paragraph']);
// Code inside bold is read by whoever draws the bold words. VI: Mã nằm trong chữ đậm được đọc bởi nơi vẽ chữ đậm.
const spans = (line) => spansOf(line).map(({ kind, text, to }) => [kind, text, to].filter(Boolean).join(':'));
assert.deepEqual(spans('**`total()`** is `a*b` and *so* [`x`](http://y)'), ['bold:`total()`', 'text: is ', 'code:a*b', 'text: and ', 'italic:so', 'text: ', 'link:`x`:http://y']);
assert.deepEqual(spans('`total()`'), ['code:total()']);
assert.deepEqual(spans('**a `b*c` d**'), ['bold:a `b*c` d']);
assert.deepEqual(spans('2 * 3 ** 4 `open'), ['text:2 * 3 ** 4 `open']);
console.log('ok: blocks');

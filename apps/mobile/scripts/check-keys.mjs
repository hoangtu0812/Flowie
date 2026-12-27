// Checks src/keys.ts: what the terminal's keys send. VI: Kiểm tra src/keys.ts: các phím của terminal gửi gì.
import assert from 'node:assert/strict';
import { press, retyped, typedChar } from '../src/keys.ts';

assert.equal(press('Up'), '\x1b[A');
assert.equal(press('Up', {}, true), '\x1bOA');
assert.equal(press('Right', { ctrl: true }, true), '\x1b[1;5C');
assert.equal(press('Left', { alt: true }), '\x1b[1;3D');
assert.equal(press('PgUp'), '\x1b[5~');
assert.equal(press('PgDn', { ctrl: true }), '\x1b[6;5~');
assert.equal(press('Tab', { shift: true }), '\x1b[Z');
assert.equal(press('c', { ctrl: true }), '\x03');
assert.equal(press(' ', { ctrl: true }), '\0');
assert.equal(press('[', { ctrl: true }), '\x1b');
assert.equal(press('1', { ctrl: true }), '1');
assert.equal(press('b', { alt: true }), '\x1bb');
assert.equal(press('d', { alt: true, ctrl: true }), '\x1b\x04');

assert.equal(typedChar('', 'c'), 'c');
assert.equal(typedChar('ac', 'abc'), 'b');
assert.equal(typedChar('aa', 'aaa'), 'a');
assert.equal(typedChar('ab', 'xyz'), undefined);
assert.equal(typedChar('', 'npm'), undefined);
assert.equal(typedChar('abc', 'ab'), undefined);

// As a Vietnamese keyboard fills the box, letter by letter. VI: Như bàn phím tiếng Việt điền ô, từng chữ một.
let box = '', line = [];
for (const now of ['t', 'ti', 'tie', 'tiê', 'tiêng', 'tiếng', 'tiếng ', 'tiếng V', 'tiếng', 'tiê\u0301ng', 'tiếng 👍', 'tiếng ', 'xiếng ', '']) {
   for (const char of retyped(box, now)) char === '\x7f' ? line.pop() : line.push(char);
   box = now;
   assert.equal(line.join(''), now.normalize('NFC'));
}
assert.equal(retyped('tiê', 'tiế'), '\x7fế');
assert.equal(press('Delete'), '\x1b[3~');
assert.equal(retyped('ls', 'ls'), '');
console.log('ok: keys');

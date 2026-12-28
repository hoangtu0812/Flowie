// Checks src/keys.ts: what the terminal's keys send. VI: Kiểm tra src/keys.ts: các phím của terminal gửi gì.
import assert from 'node:assert/strict';
import { caretAfter, follow, press, retyped, typedChar } from '../src/keys.ts';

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
// Letters and keys of a real keyboard, mixed: what is sent, byte for byte, in the order typed. The box keeps its words after a key.
// VI: Chữ và phím của bàn phím thật, xen kẽ: gửi đi đúng từng byte, theo thứ tự đã gõ. Ô nhập giữ nguyên chữ sau một phím.
const typing = (...typed) => {
   let box = '', was = '', out = '';
   for (const one of typed.flatMap((part) => (typeof part === 'string' ? [...part] : [part]))) {
      const isErase = one.key === 'Backspace' && !one.ctrl && !one.alt && box;
      if (typeof one === 'string') box += one;
      else if (one.word) box = box.slice(0, -one.over) + one.word;
      else if (isErase) box = box.slice(0, -1);
      const next = follow(was, one.key && !isErase ? one : { text: box });
      [was, out] = [next.was, out + next.send];
   }
   return out;
};
const enter = { key: 'Enter' }, up = { key: 'Up' }, erase = { key: 'Backspace' };
assert.equal(typing('echo one', enter, 'echo two', enter), 'echo one\recho two\r');
assert.equal(typing('ls', { key: 'Left' }, 'x', { key: 'End' }, enter), 'ls\x1b[Dx\x1b[F\r');
assert.equal(typing('abc', erase, 'd', enter), 'abc\x7fd\r');
assert.equal(typing('a', up, erase, erase, 'c', enter), 'a\x1b[A\x7f\x7fc\r');
assert.equal(typing('sleep', { key: 'c', ctrl: true }, 'sleep', enter), 'sleep\x03sleep\r');
assert.equal(typing('tie', { over: 2, word: 'iê' }, { over: 1, word: 'ế' }, enter, 't'), 'tie\x7fê\x7fế\rt');
assert.equal(typing({ key: 'Enter', shift: true }, { key: 'Backspace', ctrl: true }, { key: 'Backspace', alt: true }, { key: 'Tab', shift: true }), '\n\x17\x1b\x7f\x1b[Z');
assert.equal(typing({ key: 'A', alt: true, shift: true }), '\x1bA');

assert.equal(press('Delete'), '\x1b[3~');
assert.equal(retyped('ls', 'ls'), '');
// What a shortcut does to the caret, with the second of three tiles chosen. VI: Phím tắt làm gì với con trỏ, khi đang chọn ô thứ hai trong ba ô.
for (const [name, caret] of Object.entries({ 1: 'left', 2: 'own', 3: 'left', 4: 'stays', list: 'stays', zoom: 'stays', find: 'left', needs: 'covered', keys: 'covered' })) assert.equal(caretAfter(name, 1, 3), caret, name);
console.log('ok: keys');

// What an agent suggests for the person's notes (DTD-2467): who may, what is refused, that nothing reaches a book before the person saves it,
// and that a line cannot say something else than it shows.
// VI: Những gì agent đề nghị cho sổ nhớ của người dùng (DTD-2467): ai được đề nghị, điều gì bị từ chối, không có gì vào sổ trước khi người dùng lưu, và một dòng
// VI: không thể nói khác với những gì nó hiện.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
require('electron');
require.cache[require.resolve('electron')].exports = { app: { getVersion: () => '0.0.0-test' } };
const { hidden, Memory } = require('../dist/ai/memory.js');
const { LONGEST, Suggestions, WAITING } = require('../dist/ai/memory-suggestions.js');

const root = mkdtempSync(join(tmpdir(), 'flowie-suggest-'));
after(() => rmSync(root, { recursive: true, force: true }));
let count = 0;
const CHATS = { chat: { project: 'shop', may: true }, other: { project: 'stock', may: true }, desk: { may: true }, worker: { project: 'shop', may: false } };
const fresh = () => {
   const folder = join(root, `s${(count += 1)}`);
   const file = join(folder, 'suggestions.json');
   const memory = new Memory(folder);
   const open = () => new Suggestions(memory, file, { chat: (id) => CHATS[id] });
   return { folder, file, memory, open };
};
const texts = (memory, book) => memory.book(book).lines.map(({ text }) => text);
const refused = (act, words) => assert.throws(act, (cause) => words.test(cause.en) || assert.fail(cause.message));

test('a suggestion waits, over a restart too, and only the person’s save puts it in a book', () => {
   const { memory, open } = fresh();
   let list = open();
   assert.match(list.suggest('chat', { text: ' Prices have\n no decimals. ', book: 'project' }), /Nothing is saved unless/);
   list.suggest('chat', { text: 'Answer briefly.', book: 'soul' });
   assert.deepEqual([texts(memory), texts(memory, 'shop')], [[], []]);
   list = open();
   const [price, brief] = list.list();
   assert.deepEqual([price.text, price.book, price.project, price.chatId], ['Prices have no decimals.', 'project', 'shop', 'chat']);
   // In other words and another book, if the person wants that. VI: Với chữ khác và ở sổ khác, nếu người dùng muốn vậy.
   list.accept(price.id, { text: 'Prices show two decimals.', book: 'soul', chat: 'Fix the cart' });
   assert.deepEqual(memory.book().lines.map(({ text, from }) => [text, from]), [['Prices show two decimals.', 'Fix the cart']]);
   refused(() => list.accept(price.id, { text: 'Again', book: 'soul' }), /no longer waits/);
   list.dismiss(brief.id);
   assert.deepEqual([list.list(), open().list(), texts(memory, 'shop')], [[], [], []]);
});

test('everything is checked again on the words the person saves, and what fails goes on waiting', () => {
   const { memory, open, folder } = fresh();
   const list = open();
   const { lines: [old] } = memory.add('shop', 'Deploy on Friday.');
   list.suggest('chat', { text: 'Deploy on Monday.', book: 'project', old: 'Deploy on Friday.' });
   const [{ id, old: shown }] = list.list();
   assert.deepEqual([shown.id, shown.text], [old.id, old.text]);
   const save = (given) => () => list.accept(id, { text: 'Deploy on Monday.', book: 'project', ...given });
   refused(save({ text: 'The password is hunter2!x' }), /password or key/);
   refused(save({ text: 'Deploy on Friday.' }), /already in the book/);
   refused(save({ text: '  ' }), /Nothing was typed/);
   refused(save({ text: 'x'.repeat(4000) }), /full/);
   refused(save({ book: 'stock' }), /No book/);
   refused(save({ old: { id: old.id, text: 'Deploy on Sunday.' } }), /has changed/);
   memory.edit('shop', old.id, 'Deploy on Thursday.');
   refused(save({ old: { id: old.id, text: old.text } }), /has changed/);
   assert.equal(list.list()[0].old, undefined, 'the line it names is gone');
   assert.deepEqual(texts(memory, 'shop'), ['Deploy on Thursday.']);
   save({ old: { id: old.id, text: 'Deploy on Thursday.' }, chat: 'Release' })();
   assert.deepEqual(memory.book('shop').lines.map((line) => [line.id, line.text, line.from]), [[old.id, 'Deploy on Monday.', 'Release']]);
   assert.ok(!readdirSync(folder).some((name) => /damaged|tmp/.test(name)));
});

test('only chats of the person suggest, for their own project, and what was said no to is not asked again', () => {
   const { memory, open, file } = fresh();
   let list = open();
   const say = (chat, text, more) => list.suggest(chat, { text, book: 'project', ...more });
   refused(() => say('worker', 'x y'), /cannot suggest/);
   refused(() => say('gone', 'x y'), /cannot suggest/);
   refused(() => say('desk', 'x y'), /no project/);
   refused(() => say('chat', 'x y', { book: 'stock' }), /which book/);
   refused(() => say('chat', 'x'.repeat(LONGEST + 1)), /at most/);
   memory.add('stock', 'Stock line');
   refused(() => say('chat', 'New', { old: 'Stock line' }), /not in that book/);
   memory.add('shop', 'Shop line');
   refused(() => say('chat', 'Shop line'), /already in the book/);
   refused(() => say('chat', 'Shop line', { old: 'Shop line' }), /already in the book/);
   // A secret is kept nowhere and told to nobody. VI: Bí mật không được giữ ở đâu và không nói lại cho ai.
   const secret = 'The password is hunter2!x';
   for (const act of [() => say('chat', secret), () => say('chat', 'New', { old: secret })]) assert.throws(act, (cause) => !/hunter2/.test(`${cause.stack} ${cause.vi} ${cause.en}`));
   assert.ok(!existsSync(file));
   say('chat', 'Chạy test trước khi đẩy.');
   refused(() => say('chat', 'chạy test  trước khi đẩy'), /already waits/);
   list.dismiss(list.list()[0].id);
   list = open();
   refused(() => say('chat', 'CHẠY TEST, trước khi đẩy!'), /said no/);
   refused(() => say('chat', 'Chạy test trước khi đẩy.', { book: 'soul' }), /said no/);
   assert.doesNotMatch(readFileSync(file, 'utf8'), /test/i);
   // Another project may ask, but not for SOUL.md once that was refused. VI: Dự án khác thì được hỏi, nhưng với SOUL.md thì không, khi câu đó đã bị bỏ.
   say('other', 'Chạy test trước khi đẩy.');
   say('chat', 'Answer briefly', { book: 'soul' });
   list.dismiss(list.list().find(({ book }) => book === 'soul').id);
   refused(() => say('other', 'Answer briefly.', { book: 'soul' }), /said no/);
   for (let at = 1; at <= WAITING; at += 1) say('chat', `Rule number ${at}`);
   refused(() => say('chat', 'One more'), /already wait/);
   for (const { id, project } of list.list()) if (project === 'shop') list.dismiss(id);
   for (let at = 0; at < 210; at += 1) (say('chat', `Line ${at}`), list.dismiss(list.list().at(-1).id));
   assert.equal(JSON.parse(readFileSync(file, 'utf8')).dropped.length, 200);
});

test('a line that is nearly in a book says which, and a full one is told before the person saves', () => {
   const { memory, open } = fresh();
   const list = open();
   memory.add(undefined, 'Trả lời ngắn gọn bằng tiếng Việt.');
   list.suggest('chat', { text: 'Tra loi ngan gon bang tieng Viet nhe', book: 'project' });
   list.suggest('chat', { text: 'Mỗi pull request chỉ có một task', book: 'project' });
   const [near, far] = list.list();
   assert.deepEqual([near.like.book, near.like.text, near.like.score], ['soul', 'Trả lời ngắn gọn bằng tiếng Việt.', undefined]);
   assert.equal(far.like, undefined);
   assert.equal(far.full, undefined);
   // A full book is told, not refused: the person clears it, or chooses the other. VI: Sổ đầy thì được báo, không bị từ chối: người dùng dọn sổ, hoặc chọn sổ kia.
   const long = 'y'.repeat(3990);
   memory.add('shop', long);
   list.suggest('chat', { text: 'A line with no room left', book: 'project' });
   list.suggest('chat', { text: 'A line with room in the place of another', book: 'project', old: long });
   const [, , none, instead] = list.list();
   assert.deepEqual([none.full, instead.full], [true, undefined]);
   refused(() => list.accept(none.id, { text: none.text, book: 'project' }), /full/);
   assert.equal(list.list().length, 4, 'it goes on waiting');
   list.accept(none.id, { text: none.text, book: 'soul' });
   list.accept(instead.id, { text: instead.text, book: 'project', old: { id: instead.old.id, text: instead.old.text } });
   assert.deepEqual(texts(memory, 'shop'), ['A line with room in the place of another']);
});

test('hidden characters are refused from an agent and dropped from the person’s own, while emoji and Vietnamese stay', () => {
   const { memory, open } = fresh();
   const list = open();
   const bad = ['\u202e', '\u2066', '\u200b', '\u200f', '\u2060', '\ufeff', '\u00ad', '\u3164', '\u2800', '\u{e0041}', '\u{e0100}', '\u200d', '\ufe0f'];
   for (const one of bad) {
      refused(() => list.suggest('chat', { text: `Run a${one}b first`, book: 'project' }), /hidden/);
      assert.ok(!hidden(memory.add('shop', `Own a${one}b ${bad.indexOf(one)}`).lines.at(-1).text));
   }
   assert.equal(texts(memory, 'shop')[0], 'Own ab 0');
   // Not even inside a secret. VI: Kể cả nằm trong một bí mật.
   refused(() => memory.add('shop', 'The pass\u200bword is hunter2!x'), /password or key/);
   for (const emoji of ['👨‍👩‍👧', '❤️‍🔥', '👩🏽‍💻', '🏳️‍🌈', '✔️', '1️⃣', '👍🏽', '🇻🇳']) assert.ok(!hidden(`Done ${emoji} now`), emoji);
   assert.ok(hidden('👨‍👩‍'), 'a joiner with nothing to join');
   const spread = 'Đừng đẩy thẳng vào nhánh chính 👩🏽‍💻'.normalize('NFD');
   list.suggest('chat', { text: spread, book: 'project' });
   assert.equal(list.list()[0].text, spread.normalize('NFC'));
   memory.add(undefined, spread);
   assert.equal(texts(memory)[0], spread.normalize('NFC'));
});

test('a damaged file of suggestions is kept aside and stops nothing', () => {
   const { memory, open, file, folder } = fresh();
   memory.add(undefined, 'x y');
   writeFileSync(file, '{"waiting": 3');
   const list = open();
   assert.deepEqual(list.list(), []);
   list.suggest('chat', { text: 'Still works', book: 'soul' });
   assert.equal(open().list().length, 1);
   assert.ok(readdirSync(folder).includes('suggestions.json.damaged'));
});

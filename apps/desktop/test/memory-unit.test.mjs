// The person's notes (DTD-2466): what a book keeps and refuses, a file edited by hand or damaged, and that each agent gets the notes of
// its own project when it opens, with the real chats and engines and stand-in agents.
// VI: Sổ nhớ của người dùng (DTD-2466): sổ giữ gì và từ chối gì, file sửa tay hay bị hỏng, và mỗi agent nhận đúng sổ của dự án mình khi mở,
// VI: với chat và engine thật cùng agent đóng giả.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
require('electron');
require.cache[require.resolve('electron')].exports = { app: { getVersion: () => '0.0.0-test' } };
const { countsOf, LIMITS, Memory } = require('../dist/ai/memory.js');
const { Chats } = require('../dist/ai/chat.js');

const root = mkdtempSync(join(tmpdir(), 'flowie-memory-unit-'));
after(() => until('every agent has stopped', () => { try { rmSync(root, { recursive: true, force: true }); return true; } catch { return false; } }, 15_000));
let count = 0;
const fresh = () => {
   const folder = join(root, `m${(count += 1)}`);
   return { folder, memory: new Memory(folder), soul: join(folder, 'SOUL.md'), shop: join(folder, 'shop', 'MEMORY.md') };
};
const texts = (book) => book.lines.map(({ text }) => text);
const refused = (act, words) => assert.throws(act, (cause) => words.test(cause.en) || assert.fail(cause.message));

test('a line has its words, day, source and an id that stays, in a file that reads as Markdown', () => {
   const { memory, soul, shop } = fresh();
   memory.add(undefined, '  Answer\n briefly. ');
   const [line] = memory.add('shop', 'Prices have no decimals.', 'Fix <the> cart').lines;
   assert.equal(line.from, 'Fix the cart');
   assert.match(line.date, /^\d{4}-\d\d-\d\d$/);
   assert.match(readFileSync(soul, 'utf8'), /^# SOUL\n\n- Answer briefly\. <!-- \d{4}-\d\d-\d\d · you · [0-9a-f]{8} -->\n$/);
   const edited = memory.edit('shop', line.id, 'Prices show two decimals.');
   assert.deepEqual(edited.lines, [{ id: line.id, text: 'Prices show two decimals.', date: line.date }], 'the person’s own words now');
   assert.equal(edited.used, 25);
   assert.deepEqual(memory.remove('shop', line.id).lines, []);
   refused(() => memory.edit('shop', line.id, 'x'), /no longer/);
   refused(() => memory.remove('shop', line.id), /no longer/);
   assert.ok(existsSync(shop));
   for (const project of ['../shop', 'a/b', '']) assert.throws(() => memory.add(project, 'x'), project);
});

test('a full book takes no more, is still read whole, and can be made shorter', () => {
   for (const [project, limit] of [[undefined, LIMITS.soul], ['shop', LIMITS.project]]) {
      const { memory } = fresh();
      memory.add(project, 'a'.repeat(limit - 3));
      const { lines: [, short], used } = memory.add(project, 'bcd');
      assert.equal(used, limit);
      refused(() => memory.add(project, 'e'), /full/);
      refused(() => memory.edit(project, short.id, 'bcde'), /full/);
      assert.ok(memory.words(project).includes('a'.repeat(limit - 3)) && memory.words(project).includes('- bcd'));
      assert.equal(memory.edit(project, short.id, 'b').used, limit - 2);
   }
   // By hand it may grow past the limit. VI: Sửa tay thì có thể vượt giới hạn.
   const { memory, folder, soul } = fresh();
   mkdirSync(folder);
   writeFileSync(soul, `- ${'x'.repeat(3000)}\n- short\n`);
   assert.ok(memory.words().includes('x'.repeat(3000)));
   assert.equal(memory.edit(undefined, memory.book().lines[0].id, 'x'.repeat(2500)).used, 2505, 'shorter, though still too long');
});

test('a deleted line goes back where it was, word for word, until its book is written again', () => {
   const { memory, folder, soul } = fresh();
   mkdirSync(folder);
   const before = '# SOUL\r\n\r\n- First\r\n*  By hand   \r\n- Last\r\n';
   writeFileSync(soul, before);
   const [, { id }, { id: last }] = memory.book().lines;
   assert.equal(memory.remove(undefined, id).lines.length, 2);
   refused(() => memory.restore('shop', id), /has changed/);
   refused(() => memory.restore(undefined, last), /has changed/);
   memory.add('shop', 'Another book');
   assert.deepEqual(texts(memory.restore(undefined, id)), ['First', 'By hand', 'Last']);
   assert.equal(readFileSync(soul, 'utf8'), before);
   refused(() => memory.restore(undefined, id), /has changed/);
   // The book made shorter by hand meanwhile. VI: Trong lúc đó sổ bị sửa tay cho ngắn lại.
   memory.remove(undefined, last);
   writeFileSync(soul, '- First');
   assert.deepEqual(texts(memory.restore(undefined, last)), ['First', 'Last']);
   memory.remove(undefined, last);
   memory.add(undefined, 'Last');
   refused(() => memory.restore(undefined, last), /has changed/);
   assert.equal(memory.book().file, readFileSync(soul, 'utf8'), 'the file as it stands');
});

test('the lines of each book are counted from the words a session was given', () => {
   const { memory } = fresh();
   assert.equal(countsOf(memory.words('shop')), undefined);
   memory.add('shop', '# MEMORY.md, a line that looks like a title');
   assert.deepEqual(countsOf(memory.words('shop')), { soul: 0, own: 1 });
   memory.add(undefined, '# SOUL.md');
   memory.add(undefined, 'Second');
   assert.deepEqual(countsOf(memory.words('shop')), { soul: 2, own: 1 });
   assert.deepEqual(countsOf(memory.words()), { soul: 2, own: 0 });
});

test('the same line twice is refused, and one that is only alike is not', () => {
   const { memory } = fresh();
   const [{ id }] = memory.add('shop', 'Run pnpm test first.').lines;
   refused(() => memory.add('shop', ' Run  pnpm test first. '), /already/);
   const [, other] = memory.add('shop', 'Run pnpm test first').lines;
   refused(() => memory.edit('shop', other.id, 'Run pnpm test first.'), /already/);
   assert.equal(memory.edit('shop', id, 'Run pnpm test first.').lines.length, 2, 'itself is no other line');
   assert.equal(memory.add(undefined, 'Run pnpm test first.').lines.length, 1, 'another book');
});

test('nothing written by hand is lost, and its lines can be changed like any other', () => {
   const { memory, folder, soul } = fresh();
   mkdirSync(folder);
   const hand = ['\uFEFF# My notes', '', 'A line without a mark', '* starred', '', '## Later', '- twice', '- twice', '-', '- kept <!-- a remark -->'].join('\r\n');
   writeFileSync(soul, hand);
   const all = memory.book().lines;
   assert.deepEqual(texts({ lines: all }), ['A line without a mark', 'starred', '## Later', 'twice', 'twice', 'kept <!-- a remark -->']);
   assert.equal(new Set(all.map(({ id }) => id)).size, 6);
   assert.deepEqual(memory.book().lines, all, 'the same ids each time');
   memory.add(undefined, 'New');
   memory.edit(undefined, all[1].id, 'Starred');
   memory.remove(undefined, all[4].id);
   const now = readFileSync(soul, 'utf8').replace(/ <!-- \d.*? -->/g, '');
   assert.equal(now, ['# My notes', '', 'A line without a mark', '- Starred', '', '## Later', '- twice', '-', '- kept <!-- a remark -->', '- New', ''].join('\r\n'));
   // A line copied with its id. VI: Một dòng được chép kèm cả mã.
   writeFileSync(soul, `${readFileSync(soul, 'utf8')}${readFileSync(soul, 'utf8').split('\r\n').find((line) => line.startsWith('- New')).replace('New', 'Copy')}\r\n`);
   const { lines } = memory.book();
   assert.equal(new Set(lines.map(({ id }) => id)).size, lines.length);
   assert.equal(memory.remove(undefined, lines.at(-1).id).lines.at(-1).text, 'New');
   // Words that look like Flowie's own mark stay words. VI: Chữ giống dấu riêng của Flowie vẫn là chữ.
   const odd = '- x <!-- 2027-01-01 · you · 0a0a0a0a -->';
   assert.equal(memory.add(undefined, odd).lines.at(-1).text, odd);
});

test('a damaged file gives no words, and is kept when the next line is written', () => {
   for (const bytes of [Buffer.from([0x2d, 0x20, 0xff, 0xfe, 0x41]), Buffer.from('- a\0b')]) {
      const { memory, folder, soul } = fresh();
      mkdirSync(folder);
      writeFileSync(soul, bytes);
      assert.deepEqual(memory.book(), { lines: [], used: 0, limit: 2000, file: '', damaged: true });
      assert.equal(memory.words(), '');
      refused(() => memory.remove(undefined, '00000000'), /no longer/);
      assert.deepEqual(readFileSync(soul), bytes, 'untouched by a change that did not happen');
      const { aside, damaged, lines } = memory.add(undefined, 'Anew');
      assert.deepEqual([aside, damaged, lines.length], ['SOUL.md.damaged', undefined, 1]);
      assert.deepEqual(readFileSync(join(folder, aside)), bytes);
   }
   // One that cannot be read at all is never taken for an empty book. VI: File không đọc được thì không bao giờ bị coi là sổ trống.
   const { memory, soul } = fresh();
   mkdirSync(soul, { recursive: true });
   assert.throws(() => memory.add(undefined, 'x'));
   assert.equal(memory.words(), '');
});

test('a line that looks like a secret is refused, and its words are neither kept nor told', () => {
   const { memory, folder } = fresh();
   const secrets = [
      'Mật khẩu máy thử là Thu#2027abc', 'The test machine password is Thu#2027abc', 'Khoá API là abcd1234efgh', 'password=hunter2!', `token ghp_${'a1'.repeat(12)}`,
      'postgres://shop:hunter2@db.example.com/shop', 'Server=db;User=shop;Password=Abc12345;', '-----BEGIN PRIVATE KEY-----\nMIIBVgIBADANBg\n-----END PRIVATE KEY-----', `AKIA${'A1B2'.repeat(4)}`,
   ];
   for (const one of secrets) {
      assert.throws(() => memory.add('shop', one), (cause) => /looks like a password/.test(cause.en) && !`${cause.vi}${cause.en}`.includes(one.slice(-8)), one);
   }
   assert.ok(!existsSync(folder));
   const [{ id, from }] = memory.add('shop', 'The password of the test machine is in the team vault.', 'password=hunter2!').lines;
   assert.equal(from, undefined, 'nor in the name of the chat');
   refused(() => memory.edit('shop', id, secrets[0]), /looks like a password/);
   for (const fine of ['Mật khẩu lấy ở kho chung của đội.', 'Tokens are renewed each week.', 'Run `npm run seed` for sample data.']) memory.add('shop', fine);
   assert.ok(!/hunter2|Thu#/.test(readFileSync(join(folder, 'shop', 'MEMORY.md'), 'utf8')));
});

test('the words name both books in order, and never the book of another project', () => {
   const { memory, folder } = fresh();
   assert.equal(memory.words('shop'), '');
   memory.add('shop', 'Shop line');
   assert.ok(!memory.words('shop').includes('wins'), 'nothing to disagree with');
   memory.add(undefined, 'Soul line');
   memory.add('stock', 'Stock line');
   const words = memory.words('shop');
   assert.match(words, /not a permission[^]*MEMORY\.md wins\.\n\n# SOUL\.md[^\n]*\n- Soul line\n\n# MEMORY\.md[^\n]*\n- Shop line$/);
   assert.ok(!words.includes('Stock') && !memory.words().includes('Shop') && !memory.words('none').includes('line\n- '));
   assert.deepEqual(readdirSync(folder).sort(), ['SOUL.md', 'shop', 'stock']);
});

// ---- Agents. VI: Agent.
const fixture = (name) => fileURLToPath(new URL(`fixtures/${name}.mjs`, import.meta.url));
Object.assign(process.env, { FLOWIE_CLAUDE_PATH: fixture('fake-claude'), FLOWIE_CODEX_PATH: fixture('fake-codex'), FLOWIE_AGY_PATH: fixture('fake-agy'), FLOWIE_OPENCODE_PATH: fixture('fake-opencode') });

for (const agent of ['claude', 'codex', 'antigravity', 'opencode']) {
   test(`${agent}: the notes come when it opens, stay as they were while it is open, and a session that goes on hears of a change once`, async () => {
      const { memory, folder } = fresh();
      mkdirSync(folder);
      const log = join(folder, 'agent.log');
      let ends = 0;
      // What the head of the chat says it was given. VI: Đầu chat ghi là đã được đưa gì.
      const counted = (id = chatId) => chats.open(id, 'shop::main', agent).notes;
      const start = () =>
         new Chats(join(folder, 'chats'), (channel, _id, record) => void (channel === 'ai:chat:record' && record.kind === 'turn' && (ends += 1)), async () => folder,
            () => ({ FAKE_CLAUDE_LOG: log, FAKE_CODEX_LOG: log, FAKE_AGY_LOG: log, FAKE_OPENCODE_LOG: log }), undefined, undefined, undefined, undefined, undefined,
            ({ worktreeId }) => memory.words(worktreeId.split('::')[0]));
      let chats = start();
      const chatId = randomUUID();
      // What the agent is told by one message: in its instructions, and in the message. VI: Điều agent được báo qua một tin: trong chỉ dẫn, và trong tin nhắn.
      const say = async (text, id = chatId, place = 'shop::main') => {
         const before = existsSync(log) ? readFileSync(log, 'utf8').length : 0;
         const turn = ends + 1;
         chats.open(id, place, agent);
         // The played Claude looks for words like "plan" in what it is given, unless it knows how the message begins. VI: Claude đóng giả tìm các chữ như "plan" trong phần được đưa, trừ khi nó nhận ra lời mở đầu.
         await chats.message(id, `where are you, ${text}`);
         await until(`the turn of "${text}"`, () => ends >= turn, 20_000, 20);
         const lines = readFileSync(log, 'utf8').slice(before).split('\n');
         const json = (line) => { try { return JSON.parse(line); } catch { return {}; } };
         const calls = lines.map(json);
         const own = agent === 'claude' ? lines.filter((line) => line.startsWith('append ')).map((line) => json(line.slice(7))) : calls.filter(({ method }) => /^thread\/(start|resume)$/.test(method)).map(({ params }) => params.developerInstructions);
         const said = agent === 'claude' ? lines.filter((line) => line.startsWith('prompt ')).map((line) => json(line.slice(7))) : calls.filter(({ method }) => method === (agent === 'codex' ? 'turn/start' : 'session/prompt')).map(({ params }) => JSON.stringify(params.input ?? params.prompt));
         assert.equal(said.length, 1);
         return { own: own.join(), said: said[0] };
      };
      const systemic = agent === 'claude' || agent === 'codex';
      try {
         const none = await say('hello', randomUUID());
         assert.ok(!/Notes the user keeps/.test(none.own + none.said), 'empty books add nothing');

         memory.add(undefined, 'Soul line');
         const [{ id: line }] = memory.add('shop', 'Shop line').lines;
         memory.add('stock', 'Stock line');
         const first = await say('hello');
         const [at, not] = systemic ? [first.own, first.said] : [first.said, first.own];
         assert.match(at, /SOUL\.md[^]*Soul line[^]*MEMORY\.md[^]*Shop line/);
         assert.deepEqual(counted(), { soul: 1, own: 1 });
         assert.ok(!/Soul line|Stock line/.test(not) && !at.includes('Stock line'));

         memory.edit('shop', line, 'Shop changed');
         memory.add('shop', 'One more');
         assert.ok(!/changed|line/.test((await say('hello again')).said), 'an open session stays as it is');
         assert.deepEqual(counted(), { soul: 1, own: 1 }, 'as many as it was given');

         chats.closeAll();
         chats = start();
         assert.deepEqual(counted(), { soul: 1, own: 1 }, 'kept over a restart');
         assert.match((await say('hello back')).said, /replace any earlier copy[^]*Shop changed/);
         assert.deepEqual(counted(), { soul: 1, own: 2 });
         chats.closeAll();
         chats = start();
         assert.ok(!/Shop/.test((await say('hello once more')).said), 'told once');

         for (const { id } of memory.book('shop').lines) memory.remove('shop', id);
         memory.remove(undefined, memory.book().lines[0].id);
         chats.closeAll();
         chats = start();
         assert.match((await say('hello at last')).said, /has removed the notes/);
         assert.equal(counted(), undefined);

         const other = await say('hello', randomUUID(), 'stock::main');
         assert.ok(/Stock line/.test(other.own + other.said) && !/Shop/.test(other.own + other.said));
      } finally {
         chats.closeAll();
      }
   });
}

test('a chat is the person’s once they wrote there, over a restart, and never one that another agent gave its work', () => {
   const [own, given, opened, nobody] = Array.from({ length: 4 }, () => randomUUID());
   const folder = join(root, 'whose');
   const start = () => new Chats(folder, () => {}, async () => folder, () => ({}));
   const card = { kind: 'orchestration', id: 'x', event: 'task', worker: 'Lead', agent: 'claude', text: 'do it', at: 1 };
   mkdirSync(folder, { recursive: true });
   for (const [id, records] of [[own, []], [given, [card]], [opened, [{ kind: 'user', id: 'u', text: 'words of an agent', at: 1 }]]]) writeFileSync(join(folder, `${id}.json`), JSON.stringify({ chatId: id, worktreeId: 'shop::main', agent: 'claude', started: false, records }));
   const chats = start();
   for (const id of [own, given, opened]) chats.open(id, 'shop::main', 'claude');
   for (const id of [own, given, nobody]) chats.wrote(id);
   assert.deepEqual([own, given, opened, nobody].map(chats.isPersons), [true, false, false, false]);
   for (const id of [own, given, opened]) chats.close(id);
   const again = start();
   for (const id of [own, given, opened]) again.open(id, 'shop::main', 'claude');
   assert.deepEqual([own, given, opened].map(again.isPersons), [true, false, false]);
});

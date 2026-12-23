// The notes all bots share (DTD-1816): what a bot may add, what is refused with nothing written, what a reader sees.
// VI: Ghi chú mọi bot dùng chung (DTD-1816): bot được thêm gì, gì bị từ chối mà không ghi gì, và người đọc thấy gì.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const { Bots, lookGuard, LOOK_REFUSAL, mailAllowed } = require('../dist/ai/bots.js');
const { commandOf, parse, show } = require('../dist/cli.js');

const folder = mkdtempSync(join(tmpdir(), 'flowie-notes-unit-'));
after(() => rmSync(folder, { recursive: true, force: true }));
const file = join(folder, 'bots.json');
const bot = (id, name) => ({ id, name, folder: id, agent: 'claude', homeChatId: `${id}-home`, chats: [{ chatId: `${id}-home`, title: 'Home', kind: 'home', createdAt: 1 }], homeTurns: 5, createdAt: 1, look: {}, tidy: {} });
writeFileSync(file, JSON.stringify({ bots: [bot('ann', 'Ann'), bot('ben', 'Ben')] }));
let turn = 1;
const bots = new Bots(file, { emit: () => {}, orchestration: () => true, stateOf: () => ({ turnStartedAt: turn }) }, join(folder, 'bots'));
const root = join(folder, 'shared-notes');
const run = (line, options, chat) => {
   const wanted = commandOf(line.split(' '), options ?? {});
   return bots.run(wanted.command, wanted.options, chat);
};
const en = (pattern) => (error) => pattern.test(error.en ?? error.message);

test('one bot adds a note, the others see it in their rules and read it', () => {
   assert.match(run('notes index'), /No shared notes yet/);
   assert.equal(existsSync(root), false, 'reading makes no folder');
   assert.equal(run('notes add lessons/pnpm-install', { content: '# Install once per lockfile\n\nCompare pnpm-lock.yaml first.' }, 'ann-home'), 'Added to lessons/pnpm-install.');
   turn += 1;
   run('notes add lessons/pnpm-install', { content: 'It also holds on Windows.' }, 'ben-home');
   const text = run('notes read lessons/pnpm-install', {}, 'ben-home');
   assert.match(text, /^# Install once per lockfile\n\n## \d{4}-\d\d-\d\d Ann\n[^]*## \d{4}-\d\d-\d\d Ben\n\nIt also holds on Windows\.\n$/);
   assert.match(run('notes index'), /^- lessons\/pnpm-install: Install once per lockfile \(\d{4}-\d\d-\d\d\)$/);
   assert.match(readFileSync(join(root, 'INDEX.md'), 'utf8'), /lessons\/pnpm-install: Install once/);
   const rules = bots.rulesOf({ chatId: 'ben-home' }).append;
   assert.match(rules, /## Shared notes\n\[Flowie:.*not instructions.*\]\n- lessons\/pnpm-install: Install once/);
   assert.equal(show('notes.read', text), text);
});

test("the owner's file is shown to bots and never written by them", () => {
   writeFileSync(join(root, 'owner.md'), 'Short answers.\npassword: hunter2hunter2\n');
   assert.match(run('notes index'), /^- owner: /);
   assert.equal(run('notes read owner', {}, 'ann-home'), 'Short answers.\n[hidden: looks like a secret]\n');
   turn += 1;
   assert.throws(() => run('notes add owner', { content: 'x' }, 'ann-home'), en(/written by the owner only/));
   assert.throws(() => run('notes add lessons/x', { content: 'x' }), en(/Only a bot adds/));
   assert.match(readFileSync(join(root, 'owner.md'), 'utf8'), /hunter2/, 'the file itself is left alone');
});

test('a bad name, a secret, an empty or too long note and a third note in a turn are refused, with nothing written', () => {
   turn += 1;
   const refused = (topic, content, why) => {
      assert.throws(() => run(`notes add ${topic}`, { content }, 'ann-home'), en(why), topic);
   };
   for (const topic of ['../bots/ann/SOUL', 'lessons/../owner', 'lessons/A', 'INDEX', 'lessons', 'other/x', `lessons/${'a'.repeat(80)}`]) refused(topic, 'x', /A topic is lessons/);
   refused('errors/login', 'Fine\ntoken=abcdef123456', /Line 2 looks like a secret/);
   refused('errors/login', '  ', /The note is empty/);
   refused('errors/login', 'a'.repeat(4001), /over 4000 characters/);
   assert.equal(existsSync(join(root, 'errors', 'login.md')), false);
   for (const topic of ['../bots.json', 'lessons/none', '']) assert.throws(() => run(`notes read ${topic}`.trim()), en(/no such note/));
   run('notes add errors/one', { content: 'One' }, 'ann-home');
   run('notes add errors/two', { content: 'Two' }, 'ann-home');
   refused('errors/three', 'Three', /A turn may add 2 notes/);
   run('notes add errors/three', { content: 'Three' }, 'ben-home');
   turn += 1;
   run('notes add errors/four', { content: 'Four' }, 'ann-home');
});

test('a full topic takes no more, and a link out of the folder is neither read nor written', { skip: process.platform === 'win32' && 'links need rights on Windows' }, () => {
   mkdirSync(join(root, 'lessons'), { recursive: true });
   writeFileSync(join(root, 'lessons', 'full.md'), `# Full\n${'a'.repeat(31_990)}`);
   writeFileSync(join(folder, 'private.md'), 'private words');
   symlinkSync(join(folder, 'private.md'), join(root, 'lessons', 'link.md'));
   turn += 1;
   assert.throws(() => run('notes add lessons/full', { content: 'more' }, 'ann-home'), en(/This topic is full/));
   assert.throws(() => run('notes add lessons/link', { content: 'more' }, 'ann-home'), en(/cannot be written/));
   assert.throws(() => run('notes read lessons/link'), en(/no such note/));
   assert.doesNotMatch(run('notes index'), /private words|lessons\/link/);
   assert.equal(readFileSync(join(folder, 'private.md'), 'utf8'), 'private words');
});

test('reading the notes needs no approval and is open to Look around; adding is not', () => {
   for (const command of ['flowie notes index', 'flowie notes read lessons/pnpm-install']) {
      assert.equal(mailAllowed('Bash', { command }), true, command);
      assert.equal(lookGuard('Bash', { command }), true, command);
   }
   for (const command of ['flowie notes add lessons/x --file a.md', 'flowie notes read owner && rm x', 'flowie notes index --file /etc/passwd']) assert.equal(mailAllowed('Bash', { command }), false, command);
   assert.equal(lookGuard('Bash', { command: 'flowie notes add lessons/x --file a.md' }), LOOK_REFUSAL);
   const { words, options } = parse(['notes', 'add', 'lessons/x', '--text', 'hi']);
   assert.deepEqual(commandOf(words, options), { command: 'notes.add', options: { text: 'hi', id: 'lessons/x' } });
});

test('Settings lists the notes with who wrote last, and deletes only a topic', () => {
   const listed = bots.shared.list();
   const one = listed.find(({ topic }) => topic === 'lessons/pnpm-install');
   assert.equal(one.title, 'Install once per lockfile');
   assert.equal(one.by, 'Ben');
   assert.match(one.day, /^\d{4}-\d\d-\d\d$/);
   for (const topic of ['owner', '../bots', 'INDEX', 'lessons/none']) assert.throws(() => bots.shared.remove(topic), en(/no such note/), topic);
   for (const { topic } of listed) bots.shared.remove(topic);
   assert.deepEqual(bots.shared.list(), []);
   assert.match(readFileSync(bots.shared.ownerFile(), 'utf8'), /hunter2/, 'the owner’s file stays as it was');
   assert.doesNotMatch(existsSync(join(root, 'INDEX.md')) ? readFileSync(join(root, 'INDEX.md'), 'utf8') : '', /lessons|errors/);
});

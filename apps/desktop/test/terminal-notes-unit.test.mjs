// The person's notes for agents in a terminal tile (DTD-2472): when a Claude Code session is given them and when not, the file OpenCode reads,
// and the hook command itself against a daemon that answers in pieces, or not at all.
// VI: Sổ nhớ của người dùng cho agent trong ô terminal (DTD-2472): khi nào phiên Claude Code được đưa và khi nào không, file mà OpenCode đọc, và chính lệnh
// VI: hook với một daemon trả lời thành nhiều mảnh, hoặc không trả lời.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
require('electron');
require.cache[require.resolve('electron')].exports = { app: { getVersion: () => '0.0.0-test' } };
const { DROPPED, Memory } = require('../dist/ai/memory.js');
const { TerminalNotes } = require('../dist/ai/terminal-notes.js');

delete process.env.OPENCODE_CONFIG_CONTENT;
const root = mkdtempSync(join(tmpdir(), 'flowie-terminal-notes-'));
after(() => rmSync(root, { recursive: true, force: true }));
let count = 0;
const fresh = () => {
   const home = join(root, `h${(count += 1)}`);
   const memory = new Memory(join(home, 'memory'));
   const open = () => new TerminalNotes(memory, join(home, 'notes'), (place) => (place === 'desk' ? undefined : place.split('::')[0]));
   return { memory, open, folder: join(home, 'notes') };
};
const start = (source, session_id = 'session-1') => ({ hook_event_name: 'SessionStart', source, session_id });

test('a session gets the notes of its own project when it starts, and again only when they may be missing', () => {
   const { memory, open, folder } = fresh();
   let notes = open();
   const ask = (source, { place = 'shop::C:/shop', session, at = Date.now() } = {}) => notes.claude(place, start(source, session), at);
   assert.equal(ask('startup'), '', 'empty books say nothing');
   memory.add(undefined, 'Soul line');
   memory.add('shop', 'Shop line');
   memory.add('stock', 'Stock line');
   assert.match(ask('startup'), /Soul line[^]*Shop line/);
   assert.doesNotMatch(ask('startup'), /Stock line/);
   assert.doesNotMatch(ask('startup', { place: 'desk', session: 'session-2' }), /Shop line|Stock line/);
   assert.equal(notes.claude('shop::C:/shop', { ...start('startup'), hook_event_name: 'Stop' }, Date.now()), '', 'only as a session starts');
   assert.equal(ask('resume'), '', 'it has them');
   // Known to the next daemon too, which keeps no word of them. VI: Daemon sau cũng biết, và không giữ chữ nào của sổ.
   notes = open();
   assert.equal(ask('resume'), '');
   assert.doesNotMatch(readFileSync(join(folder, 'given.json'), 'utf8'), /line/);
   for (const source of ['compact', 'clear', undefined, 'something new']) assert.match(ask(source), /Shop line/, String(source));
   assert.match(ask('resume', { session: 'session-3' }), /Shop line/, 'a session Flowie knows nothing of');
   memory.add('shop', 'Another line');
   assert.match(ask('resume'), /Another line/);
   assert.equal(ask('resume'), '');
   // An answer that came late may not have been heard. VI: Câu trả lời tới trễ có thể đã không được nghe.
   ask('compact', { at: Date.now() - 5000 });
   assert.match(ask('resume'), /Another line/);
   for (const book of [undefined, 'shop']) for (const { id } of memory.book(book).lines) memory.remove(book, id);
   assert.equal(ask('resume'), DROPPED);
   assert.equal(ask('resume'), '');
});

test('OpenCode is told where its project’s notes are, and a change in the app reaches that file', () => {
   const { memory, open, folder } = fresh();
   const notes = open();
   assert.deepEqual(notes.openCode('shop::C:/shop'), {}, 'empty books set nothing');
   const { lines: [{ id }] } = memory.add('shop', 'Shop line');
   memory.add('stock', 'Stock line');
   const given = notes.openCode('shop::C:/shop');
   assert.deepEqual(Object.keys(given), ['OPENCODE_CONFIG_CONTENT']);
   assert.doesNotMatch(given.OPENCODE_CONFIG_CONTENT, /line|\\/);
   const { instructions: [file], ...rest } = JSON.parse(given.OPENCODE_CONFIG_CONTENT);
   assert.deepEqual(rest, {});
   assert.match(readFileSync(file, 'utf8'), /Shop line/);
   assert.doesNotMatch(readFileSync(file, 'utf8'), /Stock line/);
   if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
   assert.notEqual(JSON.parse(notes.openCode('stock::C:/stock').OPENCODE_CONFIG_CONTENT).instructions[0], file);
   memory.remove('shop', id);
   notes.changed();
   assert.equal(readFileSync(file, 'utf8'), '', 'what was removed is in no copy');
   process.env.OPENCODE_CONFIG_CONTENT = '{}';
   try {
      assert.deepEqual(notes.openCode('stock::C:/stock'), {}, 'the person’s own stays');
   } finally {
      delete process.env.OPENCODE_CONFIG_CONTENT;
   }
   open();
   assert.deepEqual(readdirSync(folder), [], 'the next daemon clears them');
   assert.ok(!existsSync(file));
});

test('the hook prints the whole answer of the daemon, and nothing when there is none', async () => {
   const words = `Notes\n${'Dòng nhớ "welcome" '.repeat(600)}\nlast`;
   const run = async (name, answer) => {
      const home = mkdtempSync(join(root, `${name}-`));
      const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\flowie-notes-${process.pid}-${name}` : join(home, 'd.sock');
      const calls = [];
      const server = createServer((socket) => {
         socket.on('error', () => {});
         socket.setEncoding('utf8');
         socket.on('data', async (line) => {
            const message = JSON.parse(line);
            if (message.type === 'hello') return socket.write('{"type":"welcome"}\n');
            calls.push(message);
            if (answer === undefined) return;
            // In the middle of a letter of more than one byte too. VI: Kể cả giữa một chữ có nhiều hơn một byte.
            const bytes = Buffer.from(`${JSON.stringify({ type: 'result', id: 1, value: answer })}\n`);
            for (let at = 0; at < bytes.length; at += 4001) {
               socket.write(bytes.subarray(at, at + 4001));
               await new Promise((done) => setTimeout(done, 20));
            }
         });
      });
      await once(server.listen(pipe), 'listening');
      writeFileSync(join(home, 'daemon.json'), JSON.stringify({ pipe, token: 't' }));
      const hook = spawn(process.execPath, [fileURLToPath(new URL('../dist/cli.js', import.meta.url)), 'hook', 'claude'], { env: { ...process.env, FLOWIE_HOME: home, FLOWIE_PTY_ID: 'p' } });
      let said = '';
      hook.stdout.setEncoding('utf8').on('data', (text) => (said += text));
      hook.stderr.setEncoding('utf8').on('data', (text) => (said += text));
      const began = Date.now();
      hook.stdin.end(JSON.stringify(start('startup')));
      const [code] = await once(hook, 'close');
      server.close();
      assert.equal(code, 0);
      assert.ok(Math.abs(calls[0].args[1].askedAt - began) < 10_000);
      return { said, took: Date.now() - began };
   };
   const [whole, plain, silent] = await Promise.all([run('whole', words), run('plain', true), run('silent')]);
   assert.equal(whole.said, words);
   assert.equal(plain.said, '');
   assert.equal(silent.said, '');
   assert.ok(silent.took < 8000, `${silent.took} ms`);
});

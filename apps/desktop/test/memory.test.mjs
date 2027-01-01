// The person's notes in the real app (DTD-2466), with a played agent: a chat, a worktree and the PM of a project get SOUL.md and that
// project's book, another project only its own, and nothing but the app's window can read or change a book.
// VI: Sổ nhớ của người dùng trong app thật (DTD-2466), với agent đóng giả: chat, worktree và PM của một dự án nhận SOUL.md cùng sổ của dự án đó, dự
// VI: án khác chỉ nhận sổ của mình, và chỉ cửa sổ của app đọc hay đổi được sổ.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, claudeOnPath, deskOf, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, daemonInfo, until } from './wait.mjs';

let work, bin, log, stock;
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
// Asking Claude for its models opens it with no instructions, which is no chat. VI: Việc hỏi Claude có những model nào cũng mở nó, không kèm chỉ dẫn, và đó không phải chat.
const appended = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line.startsWith('append ')).map((line) => JSON.parse(line.slice(7))).filter(Boolean);
// What the agent that `begin` opens is given. VI: Điều mà agent do `begin` mở ra được đưa.
const given = async (begin) => {
   const before_ = (await appended()).length;
   await begin();
   return until('the agent opens', async () => (await appended())[before_], 60_000);
};
const chatAt = (place) => given(async () => {
   const chatId = randomUUID();
   await call('chat.open', chatId, place, 'claude', place.split('::')[1]);
   await call('chat.message', chatId, 'hello');
});

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-memory-'));
   log = join(bin, 'claude.log');
   await writeFile(join(bin, 'wish'), '');
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_CLAUDE_LOG: log, FAKE_FLOW_PM: join(bin, 'wish') },
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      projects: ['stock'],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   stock = deskOf(work.worktreeId, 'stock');
   await daemonInfo(work.profile);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('each project’s chats and its PM open with SOUL.md and the book of that project alone', async () => {
   assert.doesNotMatch(await chatAt(work.worktreeId), /Notes the user keeps/);
   await call('memory.add', 'soul', 'Soul line');
   await call('memory.add', work.worktreeId, 'Shop line', 'Fix the cart');
   await call('memory.add', stock, 'Stock line');
   const both = /# SOUL\.md[^]*- Soul line[^]*# MEMORY\.md[^]*- Shop line/;
   const own = await chatAt(work.worktreeId);
   assert.match(own, both);
   assert.doesNotMatch(own, /Stock line/);
   const other = await chatAt(stock);
   assert.match(other, /Soul line[^]*Stock line/);
   assert.doesNotMatch(other, /Shop line/);
   // Another worktree of the project has the same book. VI: Worktree khác của dự án dùng đúng sổ đó.
   assert.deepEqual((await call('memory.read', `${work.worktreeId}-branch`)).lines.map(({ text, from }) => [text, from]), [['Shop line', 'Fix the cart']]);
   const pm = await given(async () => {
      await call('pm.open', work.worktreeId);
      await call('pm.send', work.worktreeId, 'hello', []);
   });
   assert.match(pm, both);
   assert.doesNotMatch(pm, /Stock line/);
});

test('no command of an agent and no other client reads or changes a book', async () => {
   const { pipe, token } = await daemonInfo(work.profile);
   const asCli = (method, ...args) => new Promise((resolve, reject) => {
      const socket = connect(pipe);
      let rest = '';
      socket.setEncoding('utf8');
      socket.on('error', reject);
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token, role: 'app' })}\n`));
      socket.on('data', (chunk) => {
         rest += chunk;
         for (let end; (end = rest.indexOf('\n')) >= 0; ) {
            const message = JSON.parse(rest.slice(0, end));
            rest = rest.slice(end + 1);
            if (message.type === 'welcome') socket.write(`${JSON.stringify({ type: 'call', id: 1, method, args })}\n`);
            else if (message.type === 'error' || message.type === 'result') (socket.destroy(), resolve(message.error?.message));
         }
      });
   });
   const before_ = await call('memory.read', 'soul');
   for (const method of ['memory.read', 'memory.add', 'memory.edit', 'memory.remove']) assert.equal(await asCli(method, 'soul', before_.lines[0].id, 'x'), 'Unknown method.');
   assert.ok(await asCli('orch.run', 'memory.add', { text: 'x' }, {}), 'refused');
   const cli = await new Promise((done) => execFile(process.execPath, [join(APP, 'dist', 'cli.js'), 'memory', 'add', 'x'], { env: { ...process.env, FLOWIE_HOME: work.profile } }, (error) => done(error)));
   assert.ok(cli, 'there is no such command');
   assert.deepEqual(await call('memory.read', 'soul'), before_);
   for (const place of ['desk', 'gone::C:/x', '../stock::x', undefined]) await assert.rejects(call('memory.add', place, 'x'), String(place));
});

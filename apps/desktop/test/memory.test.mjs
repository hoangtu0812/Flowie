// The person's notes in the real app (DTD-2466), with a played agent: a chat, a worktree and the PM of a project get SOUL.md and that
// project's book, another project only its own, and nothing but the app's window can read or change a book.
// VI: Sổ nhớ của người dùng trong app thật (DTD-2466), với agent đóng giả: chat, worktree và PM của một dự án nhận SOUL.md cùng sổ của dự án đó, dự
// VI: án khác chỉ nhận sổ của mình, và chỉ cửa sổ của app đọc hay đổi được sổ.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
   // An OpenCode that only says what it was given. VI: Một OpenCode chỉ nói lại những gì nó được đưa.
   await writeFile(join(bin, 'opencode.mjs'), `import { appendFileSync, readFileSync } from 'node:fs';
const config = process.env.OPENCODE_CONFIG_CONTENT;
appendFileSync(process.env.FAKE_CLAUDE_LOG, \`opened \${JSON.stringify({ config, argv: process.argv.slice(2), said: config ? readFileSync(JSON.parse(config).instructions[0], 'utf8') : '' })}\\n\`);
`);
   if (process.platform === 'win32') await writeFile(join(bin, 'opencode.cmd'), `@node "${join(bin, 'opencode.mjs')}" %*\r\n`);
   else {
      await writeFile(join(bin, 'opencode'), `#!/bin/sh\nexec node "${join(bin, 'opencode.mjs')}" "$@"\n`);
      await chmod(join(bin, 'opencode'), 0o755);
   }
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_CLAUDE_LOG: log, FAKE_FLOW_PM: join(bin, 'wish') },
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      projects: ['stock'],
      // Suggested before the app opened, so every test here runs with them waiting. VI: Được đề nghị trước khi app mở, nên mọi bài test ở đây chạy khi chúng đang chờ.
      seed: async (profile) => {
         await mkdir(join(profile, 'memory'), { recursive: true });
         const one = { chatId: 'c', project: 'repo', book: 'project', at: 1 };
         await writeFile(join(profile, 'memory', 'suggestions.json'), JSON.stringify({ waiting: [{ ...one, id: 'yes', text: 'Suggested line' }, { ...one, id: 'no', text: 'Unwanted line' }], dropped: [] }));
      },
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
   for (const method of ['memory.read', 'memory.add', 'memory.edit', 'memory.remove', 'memory.restore', 'memory.suggestions', 'memory.accept', 'memory.dismiss']) assert.equal(await asCli(method, 'soul', before_.lines[0].id, 'x'), 'Unknown method.');
   assert.ok(await asCli('orch.run', 'memory.add', { text: 'x' }, {}), 'refused');
   const cli = await new Promise((done) => execFile(process.execPath, [join(APP, 'dist', 'cli.js'), 'memory', 'add', 'x'], { env: { ...process.env, FLOWIE_HOME: work.profile } }, (error) => done(error)));
   assert.ok(cli, 'there is no such command');
   assert.deepEqual(await call('memory.read', 'soul'), before_);
   for (const place of ['desk', 'gone::C:/x', '../stock::x', undefined]) await assert.rejects(call('memory.add', place, 'x'), String(place));
});

test('Claude Code and OpenCode that Flowie opens in a terminal have the same notes, and a claude the person runs has none', async () => {
   const told = async (word) => (await readFile(log, 'utf8')).split('\n').filter((line) => line.startsWith(`${word} `)).map((line) => JSON.parse(line.slice(word.length + 1)));
   const terminals = [];
   const open = async (place, command, agent) => {
      const word = agent === 'opencode' ? 'opened' : 'started';
      const before_ = (await told(word)).length;
      const { id } = await call('pty.spawn', { worktreeId: place, cwd: place.split('::')[1], paneKey: `${randomUUID()}:main`, cols: 120, rows: 30, command, agent });
      terminals.push(id);
      return until(`${command} opens`, async () => (await told(word))[before_], 60_000);
   };
   const [shop, other, own, code, otherCode] = [
      await open(work.worktreeId, 'claude', 'claude'),
      await open(stock, 'claude', 'claude'),
      await open(work.worktreeId, 'claude'),
      await open(work.worktreeId, 'opencode', 'opencode'),
      await open(stock, 'opencode', 'opencode'),
   ];
   for (const { said } of [shop, code]) {
      assert.match(said, /Soul line[^]*Shop line/);
      assert.doesNotMatch(said, /Stock line/);
   }
   for (const { said } of [other, otherCode]) {
      assert.match(said, /Soul line[^]*Stock line/);
      assert.doesNotMatch(said, /Shop line/);
   }
   assert.equal(own.said, '');
   // Resumed: nothing again until the notes change. VI: Mở lại: không đưa lại cho tới khi sổ đổi.
   const again = `claude --resume ${shop.sessionId}`;
   assert.equal((await open(work.worktreeId, again, 'claude')).said, '');
   await call('memory.add', work.worktreeId, 'Newer line');
   assert.match((await open(work.worktreeId, again, 'claude')).said, /Newer line/);
   assert.match(await readFile(JSON.parse(code.config).instructions[0], 'utf8'), /Newer line/);
   // The words are in no command, on no screen and in no project. VI: Chữ của sổ không có trong lệnh nào, màn hình nào hay dự án nào.
   for (const { argv, config } of [shop, other, code, otherCode]) assert.doesNotMatch(JSON.stringify([argv, config]), / line/);
   for (const id of terminals) assert.doesNotMatch(JSON.stringify(await call('pty.read', id, 200)), /(Soul|Shop|Stock|Newer) line/);
   for (const id of terminals) await call('pty.kill', id);
   for (const place of [work.worktreeId, stock]) assert.equal(execFileSync('git', ['status', '--porcelain', '--ignored'], { cwd: place.split('::')[1], encoding: 'utf8' }), '');
});

test('a suggested line waits for the person, and only what they save reaches the book and the agents', async () => {
   assert.deepEqual((await call('memory.suggestions')).map(({ id }) => id), ['yes', 'no']);
   assert.doesNotMatch(JSON.stringify(await call('memory.read', work.worktreeId)), /Suggested|Unwanted/);
   assert.doesNotMatch(await chatAt(work.worktreeId), /Suggested|Unwanted/);
   await call('memory.accept', 'yes', { text: 'Suggested line, as I want it', book: 'project', chat: 'Fix the cart' });
   await call('memory.dismiss', 'no');
   assert.deepEqual(await call('memory.suggestions'), []);
   assert.deepEqual((await call('memory.read', work.worktreeId)).lines.filter(({ text }) => /Suggested|Unwanted/.test(text)).map(({ text, from }) => [text, from]), [['Suggested line, as I want it', 'Fix the cart']]);
   assert.match(await chatAt(work.worktreeId), /- Suggested line, as I want it/);
   await assert.rejects(call('memory.accept', 'no', { text: 'Unwanted line', book: 'project' }), /no longer waits/);
});

test('the chat the person writes in is known as theirs, and one that its agent started is not, even when they write there too', async () => {
   const chatId = randomUUID();
   const persons = async (id) => JSON.parse(await readFile(join(work.profile, 'ai-chats', `${id}.json`), 'utf8').catch(() => '{}')).persons;
   await call('chat.open', chatId, work.worktreeId, 'claude', work.worktreeId.split('::')[1]);
   await call('chat.message', chatId, 'start a background worker helper');
   const helper = await until('the worker starts', async () => (await call('orch.workers')).find(({ name }) => name === 'helper'), 60_000);
   await call('chat.message', helper.chatId, 'hello');
   await until('the chat is kept', () => persons(chatId), 10_000);
   await until('the worker has the message', async () => /"hello"/.test(await readFile(join(work.profile, 'ai-chats', `${helper.chatId}.json`), 'utf8').catch(() => '')), 60_000);
   assert.equal(await persons(helper.chatId), undefined);
});

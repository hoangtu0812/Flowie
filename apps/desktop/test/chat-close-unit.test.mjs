// A chat closed while its agent is still starting (a worker stopped, its worktree removed) starts
// nothing afterwards: the folder is held back until after the close, and then no Claude Code or Codex
// process may run and no failure is reported. The same start without a close does run the agent, so the
// check proves something.
// VI: Chat bị đóng khi agent còn đang khởi động (worker bị dừng, worktree bị xoá) sau đó không khởi động gì: thư mục
// VI: được giữ lại tới sau khi đóng, rồi không được có tiến trình Claude Code hay Codex nào chạy và không báo lỗi. Cùng
// VI: lần khởi động mà không đóng thì agent có chạy, để phép kiểm tra có ý nghĩa.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url));
let folder;
let Chats;
let bundled;
const chats = [];

before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-chat-close-unit-')));
   process.env.FLOWIE_CLAUDE_PATH = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
   process.env.FLOWIE_CODEX_PATH = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
   process.env.FAKE_CLAUDE_LOG = join(folder, 'claude.log');
   process.env.FAKE_CODEX_LOG = join(folder, 'codex.log');
   // Bundled as CommonJS (the agents' modules read __dirname), with Electron standing in for the one thing
   // the engines ask it, the app version. VI: Đóng gói dạng CommonJS (module agent đọc __dirname), Electron được thay
   // VI: bằng bản giả cho điều duy nhất engine hỏi nó, phiên bản app.
   const electron = join(folder, 'electron.cjs');
   writeFileSync(electron, "exports.app = { getVersion: () => '0.0.0-test' };")
   // The Agent SDK stays outside the bundle and is found from the app's own node_modules, beside which
   // the bundle is written. VI: Agent SDK nằm ngoài bundle và được tìm từ node_modules của app, nơi bundle được ghi cạnh đó.
   const file = join(APP, 'node_modules', '.flowie-test', `chat-close-${process.pid}.cjs`);
   await build({
      entryPoints: [join(APP, 'src', 'ai', 'chat.ts')],
      bundle: true,
      format: 'cjs',
      platform: 'node',
      outfile: file,
      logLevel: 'silent',
      alias: { electron },
      external: ['@anthropic-ai/claude-agent-sdk'],
   });
   bundled = file;
   ({ Chats } = createRequire(import.meta.url)(file));
});
after(async () => {
   for (const one of chats) one.closeAll();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
   if (bundled) await rm(bundled, { force: true });
});

// Chats whose folder answer waits until `release` is called. VI: Chats có câu trả lời thư mục chờ tới khi gọi `release`.
function held() {
   let release;
   const folderGiven = new Promise((resolve) => (release = () => resolve(folder)));
   const sent = [];
   const one = new Chats(join(folder, 'journals'), (...event) => sent.push(event), () => folderGiven);
   chats.push(one);
   return { chats: one, release, sent };
}

// The chat's own turn, not the model list Chats also asks for: Claude Code got the message, Codex a thread.
// VI: Lượt của chính chat, không phải danh sách model mà Chats cũng hỏi: Claude Code nhận tin nhắn, Codex nhận thread.
const SIGN = { claude: 'in user', codex: 'thread/start' };
const ran = (agent) => {
   const log = join(folder, `${agent}.log`);
   return existsSync(log) && readFileSync(log, 'utf8').includes(SIGN[agent]);
};

for (const agent of ['claude', 'codex']) {
   test(`a ${agent} chat closed while starting never starts its agent`, async () => {
      const { chats: open, release, sent } = held();
      const chatId = crypto.randomUUID();
      open.open(chatId, 'wt', agent);
      const sending = open.message(chatId, 'hello');
      open.close(chatId);
      release();
      await sending;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      assert.equal(ran(agent), false, `${agent} ran after its chat closed`);
      const notices = sent.filter(([channel, , record]) => channel === 'ai:chat:record' && record?.kind === 'notice');
      assert.deepEqual(notices, []);
   });

   test(`the same ${agent} chat left open does start its agent`, async () => {
      const { chats: open, release } = held();
      const chatId = crypto.randomUUID();
      open.open(chatId, 'wt', agent);
      const sending = open.message(chatId, 'hello');
      release();
      await sending.catch(() => {});
      await until(`${agent} started`, async () => ran(agent));
      open.close(chatId);
   });
}

// `lower` takes a chat down and never up, open or closed, to the nearest mode its agent has. VI: `lower` chỉ hạ chứ không nâng chat, dù đang mở hay đã đóng, tới chế độ gần nhất agent của nó có.
test('a chat is taken down to a mode, open or closed, and is never raised', async () => {
   const { chats: open, sent } = held();
   for (const closed of [false, true]) {
      const [claude, codex] = [crypto.randomUUID(), crypto.randomUUID()];
      const now = async (chatId, agent, mode) => {
         if (closed) open.close(chatId);
         await open.lower(chatId, mode);
         open.open(chatId, 'wt', agent);
         return open.stateOf(chatId).permissionMode;
      };
      for (const [chatId, agent] of [[claude, 'claude'], [codex, 'codex']]) {
         open.open(chatId, 'wt', agent);
         await open.configure(chatId, { permissionMode: 'bypassPermissions' });
      }
      assert.equal(await now(claude, 'claude', 'auto'), 'auto');
      assert.equal(await now(claude, 'claude', 'default'), 'default');
      assert.equal(await now(claude, 'claude', 'bypassPermissions'), 'default');
      assert.equal(await now(codex, 'codex', 'auto'), 'default');
      if (!closed) assert.ok(sent.some(([channel, id, state]) => channel === 'ai:chat:state' && id === claude && state.permissionMode === 'default'));
      for (const chatId of [claude, codex]) open.close(chatId);
   }
});

// What was said is never written over because it could not be read: a journal that cannot be understood is kept under another name, and
// the chat says where; one that cannot be read now does not open. VI: Những gì đã nói không bao giờ bị ghi đè chỉ vì không đọc được: journal
// VI: không hiểu được thì được giữ dưới tên khác, và chat cho biết ở đâu; journal lúc này chưa đọc được thì chat không mở.
test('a damaged journal is kept aside before its chat writes one, whether the chat opens empty or takes over a group chat', async () => {
   const { chats: open } = held();
   const words = '{"chatId":"x","records":[{"kind":"user","text":"my own wo';
   const journals = join(folder, 'journals');
   const [opened, adopted, busy, empty] = [1, 2, 3, 4].map(() => crypto.randomUUID());
   const file = (id) => join(journals, `${id}.json`);
   for (const id of [opened, adopted]) writeFileSync(file(id), words);
   assert.match(open.open(opened, 'wt', 'claude').records.map(({ text }) => text).join(), /could not read what was saved[^]*\.damaged/);
   const { records } = open.adopt(adopted, 'desk', 'claude', undefined, [{ kind: 'user', id: 'u', text: 'the post' }], 'A group.', false, folder);
   assert.equal(records[0].text, 'the post');
   assert.match(records.at(-1).text, /\.damaged/);
   assert.equal(open.stateOf(adopted).folder, folder);
   for (const id of [opened, adopted]) assert.equal(readFileSync(`${file(id)}.damaged`, 'utf8'), words);
   // A folder in the file's place stands for one that cannot be read. VI: Thư mục nằm ở chỗ của file đại diện cho file không đọc được.
   mkdirSync(file(busy));
   assert.throws(() => open.open(busy, 'wt', 'claude'));
   assert.throws(() => open.adopt(busy, 'desk', 'claude', undefined, []));
   // One with no records is taken over as it is. VI: Journal không có record nào thì được thay luôn.
   writeFileSync(file(empty), '{"records":[]}');
   open.adopt(empty, 'desk', 'claude', undefined, [{ kind: 'user', id: 'u', text: 'the post' }]);
   assert.equal(existsSync(`${file(empty)}.damaged`), false);
   for (const id of [opened, adopted, empty]) open.close(id);
});

// A session that may still be open elsewhere goes on in a copy (DTD-2120): Claude Code copies it once, under the chat's own id, and
// then resumes the copy; and the chat's file tells which session it holds.
// VI: Phiên có thể vẫn đang mở ở nơi khác được làm tiếp trong bản sao (DTD-2120): Claude Code sao chép nó một lần, dưới id riêng của chat, rồi
// VI: resume bản sao; và file của chat cho biết nó giữ phiên nào.
test('a copy of a session is made once and then goes on as itself', async () => {
   const { chats: open, release, sent } = held();
   release();
   const [chatId, session] = [crypto.randomUUID(), crypto.randomUUID()];
   const starts = () => readFileSync(join(folder, 'claude.log'), 'utf8').split('\n').filter((line) => line.startsWith('argv') && line.includes('--resume')).map((line) => JSON.parse(line.slice(5)));
   const value = (argv, name) => argv.find((one) => one.startsWith(`${name}=`))?.slice(name.length + 1) ?? argv[argv.indexOf(name) + 1];
   const before = starts().length;
   open.adopt(chatId, 'wt', 'claude', session, [{ kind: 'user', id: 'u', text: 'sessionId":"not this one' }], 'A copy.', true);
   const copy = (await open.bySession()).entries().find(([, one]) => one.chatId === chatId)[0];
   assert.notEqual(copy, session);
   const answered = () => states(sent, chatId).filter(({ status }) => status === 'idle').length;
   await open.message(chatId, 'go on');
   await until('the first turn', async () => starts().length > before && answered() > 0 && open.stateOf(chatId).status === 'idle');
   open.close(chatId);
   open.open(chatId, 'wt', 'claude');
   await open.message(chatId, 'and on');
   await until('the second start', async () => starts().length > before + 1);
   const [first, second] = starts().slice(before);
   assert.deepEqual([value(first, '--resume'), first.includes('--fork-session'), value(first, '--session-id')], [session, true, copy]);
   assert.deepEqual([value(second, '--resume'), second.includes('--fork-session')], [copy, false]);
   assert.equal((await open.bySession()).get(copy).worktreeId, 'wt');
   open.close(chatId);
});

// A Claude chat's frames as orchestration reads them (DTD-1784). VI: Frame của chat Claude theo cách điều phối đọc (DTD-1784).
const states = (sent, chatId) => sent.filter(([channel, id]) => channel === 'ai:chat:state' && id === chatId).map(([, , state]) => state);

test('a subagent frame after the turn ended does not count as the agent opening a turn', async () => {
   const { chats: open, release, sent } = held();
   const chatId = crypto.randomUUID();
   open.open(chatId, 'wt', 'claude');
   release();
   await open.message(chatId, 'frames of a subagent');
   await until('the background list emptied while idle', async () =>
      states(sent, chatId).some(({ status, background }) => status === 'idle' && background?.length === 0)
   );
   await until('the subagent frames', async () => readFileSync(join(folder, 'claude.log'), 'utf8').includes('subagent frames sent'));
   await new Promise((resolve) => setTimeout(resolve, 300));
   assert.equal(open.stateOf(chatId).status, 'idle');
   open.close(chatId);
});

test("a long tool's heartbeat tells that the agent is alive", async () => {
   const { chats: open, release, sent } = held();
   const chatId = crypto.randomUUID();
   open.open(chatId, 'wt', 'claude');
   release();
   await open.message(chatId, 'report progress');
   await until('the turn', async () => states(sent, chatId).some(({ status }) => status === 'idle') && open.stateOf(chatId).status === 'idle');
   // Three tool heartbeats and one background progress frame. VI: Ba nhịp của tool và một frame tiến độ của việc nền.
   assert.equal(sent.filter(([channel, id]) => channel === 'ai:chat:alive' && id === chatId).length, 4);
   open.close(chatId);
});

const cardOf = (text) => ({ kind: 'orchestration', id: crypto.randomUUID(), event: 'update', worker: 'w', agent: 'claude', text, at: Date.now() });
const opened = () => {
   const { chats: open, release } = held();
   release();
   const chatId = crypto.randomUUID();
   open.open(chatId, 'wt', 'claude');
   const outcomes = [];
   const tell = (name) => (delivered) => outcomes.push([name, delivered]);
   return { open, chatId, outcomes, tell };
};

test('notify tells its sender the agent took the message only once the agent shows work, at once or after the queue', async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.notify(chatId, cardOf('first'), 'first', tell('first'));
   await until('the first taken', async () => outcomes.length === 1);
   assert.deepEqual(outcomes[0], ['first', true]);
   await open.notify(chatId, cardOf('second'), 'second', tell('second'));
   await until('the second taken after the queue', async () => outcomes.length === 2);
   assert.deepEqual(outcomes[1], ['second', true]);
   await until('idle', async () => open.stateOf(chatId).status === 'idle');
   await open.message(chatId, 'slow');
   await open.notify(chatId, cardOf('third'), 'third', tell('third'));
   open.close(chatId);
   assert.deepEqual(outcomes[2], ['third', false]);
});

test('a provider that dies before it takes the message has not taken it', async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.notify(chatId, cardOf('exit'), 'exit at once', tell('exit'));
   await until('the outcome', async () => outcomes.length === 1);
   assert.deepEqual(outcomes, [['exit', false]]);
   assert.equal(open.stateOf(chatId).status, 'failed');
   open.close(chatId);
});

test("a failed start gives orchestration's queued messages back and keeps the person's drafts", async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.message(chatId, 'exit at once');
   await open.notify(chatId, cardOf('report'), 'report', tell('report'));
   await open.message(chatId, 'my draft');
   await until('the release', async () => outcomes.length === 1);
   assert.deepEqual(outcomes, [['report', false]]);
   assert.deepEqual(open.stateOf(chatId).queued.map(({ text }) => text), ['my draft']);
   open.close(chatId);
});

test("Stop gives orchestration's queued messages back, and send-now on one while the agent works changes nothing", async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.message(chatId, 'slow');
   await open.notify(chatId, cardOf('report'), 'report', tell('report'));
   const [item] = open.stateOf(chatId).queued;
   await open.unqueue(chatId, item.id, true);
   assert.deepEqual(open.stateOf(chatId).queued.map(({ id }) => id), [item.id], 'still queued, same item');
   assert.deepEqual(outcomes, []);
   await open.stop(chatId);
   assert.deepEqual(outcomes, [['report', false]]);
   assert.deepEqual(open.stateOf(chatId).queued, []);
   open.close(chatId);
});

test("an earlier turn's subagent frames do not count as the agent taking a new message", async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.message(chatId, 'frames of a subagent later');
   await until('the turn ended', async () => open.stateOf(chatId).status === 'idle' && open.stateOf(chatId).background?.length === 1);
   // The subagent's frames arrive while this message waits for a provider that dies without taking it.
   // VI: Frame của subagent tới trong lúc tin này chờ một provider chết mà không nhận nó.
   await open.notify(chatId, cardOf('report'), 'exit slowly', tell('report'));
   await until('the outcome', async () => outcomes.length === 1);
   assert.ok(readFileSync(join(folder, 'claude.log'), 'utf8').includes('subagent frames sent'));
   assert.deepEqual(outcomes, [['report', false]]);
   open.close(chatId);
});

test('Stop on an agent that ignores it ends the turn, and its message counts as not taken', async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.notify(chatId, cardOf('report'), 'hang forever', tell('report'));
   await open.stop(chatId);
   await until('the outcome', async () => outcomes.length === 1, 10_000);
   assert.deepEqual(outcomes, [['report', false]]);
   assert.equal(open.stateOf(chatId).status, 'idle');
   open.close(chatId);
});

test('a message from orchestration that arrives while Stop interrupts the turn goes back to its sender', async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.message(chatId, 'slow');
   const stopping = open.stop(chatId);
   await open.notify(chatId, cardOf('report'), 'report', tell('report'));
   await stopping;
   await until('the stopped turn settled', async () => open.stateOf(chatId).status === 'idle' && outcomes.length === 1, 10_000);
   assert.deepEqual(outcomes, [['report', false]]);
   assert.deepEqual(open.stateOf(chatId).queued, []);
   open.close(chatId);
});

test('Stop drops what the running turn had not read, also with a Claude Code that would go on with it', async () => {
   for (const old of [undefined, '1']) {
      if (old) process.env.FAKE_CLAUDE_OLD = old;
      const { open, chatId } = opened();
      await open.message(chatId, 'slow');
      await until('the turn under way', async () => open.open(chatId, 'wt', 'claude').records.some(({ kind }) => kind === 'text'));
      await open.message(chatId, 'not read yet', [], true);
      assert.deepEqual(open.stateOf(chatId).queued, []);
      await open.stop(chatId);
      await until('the turn over', async () => open.stateOf(chatId).status === 'idle');
      await open.message(chatId, 'go on');
      const said = () => open.open(chatId, 'wt', 'claude').records.flatMap((one) => (one.kind === 'text' ? [one.text] : []));
      await until('the answer', async () => open.stateOf(chatId).status === 'idle' && said().some((text) => text.startsWith('Echo: go on')));
      assert.ok(!said().some((text) => /(Echo|Joined): not read yet/.test(text)));
      open.close(chatId);
      delete process.env.FAKE_CLAUDE_OLD;
   }
});

test('Stop pressed as the turn has just ended leaves the next turn alone', async () => {
   const { open, chatId } = opened();
   await open.message(chatId, 'hello');
   await until('the turn over', async () => open.stateOf(chatId).status === 'idle');
   await open.stop(chatId);
   await open.message(chatId, 'slow');
   await open.message(chatId, 'after it');
   await until('both turns over', async () => open.open(chatId, 'wt', 'claude').records.filter(({ kind }) => kind === 'turn').length === 3, 30_000);
   assert.ok(open.open(chatId, 'wt', 'claude').records.every((one) => one.kind !== 'turn' || !one.stopped));
   open.close(chatId);
});

test("after Stop's fallback the next turn's queue goes on as usual", async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.message(chatId, 'hang forever');
   await open.stop(chatId);
   await until('the fallback', async () => open.stateOf(chatId).status === 'idle', 10_000);
   await open.message(chatId, 'hello');
   await open.notify(chatId, cardOf('report'), 'report', tell('report'));
   await until('the report taken after the turn', async () => outcomes.length === 1, 20_000);
   assert.deepEqual(outcomes, [['report', true]]);
   open.close(chatId);
});

// The daemon ends without a word, as when it is killed: a new Chats reads what the old one left on disk.
// VI: Daemon dừng đột ngột, như khi bị kill: một Chats mới đọc những gì Chats cũ để lại trên đĩa.
const journal = (chatId) => JSON.parse(readFileSync(join(folder, 'journals', `${chatId}.json`), 'utf8'));

// A daemon that dies right after a turn must not leave it as one that never ended. VI: Daemon chết ngay sau một lượt không được để lượt đó như chưa hề kết thúc.
test('the end of a turn is on disk as soon as the chat says that it is over', async () => {
   const { chats: open, release, sent } = held();
   release();
   const chatId = crypto.randomUUID();
   open.open(chatId, 'wt', 'claude');
   let saved;
   sent.push = (event) => {
      const over = event[0] === 'ai:chat:state' && event[2].status === 'idle' && open.recordsOf(chatId).some(({ kind }) => kind === 'turn');
      if (over) setImmediate(() => (saved ??= existsSync(join(folder, 'journals', `${chatId}.json`)) ? journal(chatId) : {}));
      return Array.prototype.push.call(sent, event);
   };
   await open.message(chatId, 'hello');
   await until('the end', () => saved, 20_000);
   assert.equal(saved.turnStartedAt, undefined);
   assert.equal(saved.records?.at(-1).kind, 'turn');
   open.close(chatId);
});

test('queued messages survive a closed tab and a new daemon with their cards; mail stays with its sender', async () => {
   const { open, chatId, outcomes, tell } = opened();
   await open.message(chatId, 'slow');
   await open.message(chatId, 'my draft');
   const automation = cardOf('automation');
   await open.notify(chatId, automation, 'run the report');
   await open.notify(chatId, cardOf('report'), 'report', tell('report'), ['m-1']);
   open.close(chatId);
   assert.deepEqual(outcomes, [['report', false]]);
   assert.deepEqual(journal(chatId).queued.map(({ text }) => text), ['my draft', 'run the report']);
   const { chats: next, release } = held();
   release();
   assert.deepEqual(next.open(chatId, 'wt', 'claude').queued.map(({ text }) => text), ['my draft', 'run the report']);
   // They wait, as after Stop, and go on after the next turn; the automation still shows as its card.
   // VI: Chúng chờ, như sau Stop, và chạy tiếp sau lượt kế; automation vẫn hiện thành thẻ của nó.
   await next.message(chatId, 'hello');
   await until('the queue ran', async () => !next.stateOf(chatId).queued.length && next.stateOf(chatId).status === 'idle', 20_000);
   const records = next.recordsOf(chatId);
   assert.ok(records.some((record) => record.kind === 'user' && record.text === 'my draft'));
   assert.ok(records.some((record) => record.id === automation.id));
   next.close(chatId);
   assert.deepEqual(journal(chatId).queued, []);
});

test('mail is noted in the journal before the agent has it, and its session then tells whether it got it', async () => {
   const { open, chatId, tell } = opened();
   await open.notify(chatId, cardOf('mail'), 'hang forever', tell('mail'), ['m-held']);
   await until('noted', async () => existsSync(join(folder, 'journals', `${chatId}.json`)) && journal(chatId).sent.includes('m-held'));
   const { sessionId } = journal(chatId);
   // Killed here: nothing told the old daemon that the agent took it. VI: Bị kill tại đây: chưa gì báo cho daemon cũ rằng agent đã nhận.
   const { chats: next } = held();
   next.open(chatId, 'wt', 'claude');
   process.env.FLOWIE_HISTORY_HOME = join(folder, 'history');
   try {
      assert.equal(next.fate(chatId, 'm-other'), 'new', 'never given');
      const project = join(folder, 'history', '.claude', 'projects', '-wt');
      mkdirSync(project, { recursive: true });
      const file = join(project, `${sessionId}.jsonl`);
      const line = (type) => `${JSON.stringify({ type, message: { content: 'hang forever (Flowie mail m-held)' } })}\n`;
      writeFileSync(file, line('queue-operation'));
      assert.equal(next.fate(chatId, 'm-held'), 'new', 'only waiting inside Claude Code, which a resumed session drops');
      appendFileSync(file, line('user'));
      assert.equal(next.fate(chatId, 'm-held'), 'seen');
   } finally {
      delete process.env.FLOWIE_HISTORY_HOME;
   }
   open.close(chatId);
   next.close(chatId);
});

test('a reply cut short when the daemon died keeps its words, and the next reply is not written over it', async () => {
   const { open, chatId } = opened();
   await open.message(chatId, 'slow');
   const cut = (all) => all.find(({ kind, text }) => kind === 'text' && text);
   await until('half a reply on disk', async () => existsSync(join(folder, 'journals', `${chatId}.json`)) && cut(journal(chatId).records));
   const { id, text, done } = cut(journal(chatId).records);
   assert.ok(!done, 'cut in the middle');
   const { chats: next, release } = held();
   release();
   next.open(chatId, 'wt', 'claude');
   await next.message(chatId, 'after the crash');
   await until('the reply', async () => next.stateOf(chatId).status === 'idle' && next.recordsOf(chatId).some((record) => /^Echo: after the crash/.test(record.text)));
   const replies = next.recordsOf(chatId).filter(({ kind }) => kind === 'text');
   assert.equal(replies.find((record) => record.id === id).text, text);
   assert.equal(replies.filter((record) => /^Echo: after the crash/.test(record.text)).length, 1);
   next.close(chatId);
   open.close(chatId);
});

// Windows has no pkill. VI: Windows không có pkill.
test('a reply cut short when its agent died is closed too', { skip: process.platform === 'win32' }, async () => {
   const { open, chatId } = opened();
   const cut = () => open.recordsOf(chatId).find(({ kind, text }) => kind === 'text' && text);
   await open.message(chatId, 'slow');
   await until('half a reply', async () => cut());
   execFileSync('pkill', ['-9', '-P', String(process.pid), '-f', 'fake-claude']);
   await until('failed', async () => open.stateOf(chatId).status === 'failed');
   assert.equal(cut().done, true);
   open.close(chatId);
});

test('a caller token shown by the agent is never written to the journal', async () => {
   const { open, chatId } = opened();
   const token = `flowie-caller-${'a1'.repeat(32)}`;
   open.note(chatId, { ...cardOf('env'), text: `FLOWIE_CALLER_TOKEN=${token}` });
   open.close(chatId);
   const text = readFileSync(join(folder, 'journals', `${chatId}.json`), 'utf8');
   assert.ok(!text.includes(token));
   assert.match(text, /flowie-caller-\*\*\*/);
});

test('a request that ends without an answer keeps why it ended', async () => {
   const endings = {
      aborted: (open, chatId) => open.stop(chatId),
      dismissed: (open, chatId) => open.close(chatId),
      restarted: (open) => open.closeAll(),
      // Windows has no pkill. VI: Windows không có pkill.
      ...(process.platform !== 'win32' && {
         agentEnded: async (open, chatId) => {
            execFileSync('pkill', ['-9', '-P', String(process.pid), '-f', 'fake-claude']);
            await until('failed', async () => open.stateOf(chatId).status === 'failed');
         },
      }),
   };
   for (const [reason, end] of Object.entries(endings)) {
      const { open, chatId } = opened();
      const asked = () => open.recordsOf(chatId).find(({ kind }) => kind === 'approval');
      await open.message(chatId, 'You are a dispatched worker: hold for approval');
      await until('the request', async () => asked()?.state === 'pending');
      const record = asked();
      // The step that asked was never done, so it does not read as done. VI: Bước đang hỏi chưa hề được làm, nên không hiện như đã làm.
      const undone = (records) => records.find(({ kind }) => kind === 'tool');
      await end(open, chatId);
      if (reason === 'restarted') {
         const { chats: next } = held();
         next.open(chatId, 'wt', 'claude');
         assert.equal(next.recordsOf(chatId).find(({ kind }) => kind === 'approval').reason, reason);
         assert.equal(undone(next.recordsOf(chatId)).isError, true);
         next.close(chatId);
      } else {
         assert.deepEqual([record.state, record.reason], ['cancelled', reason]);
         if (reason !== 'dismissed') {
            await until('the step ended', async () => undone(open.recordsOf(chatId)).done);
            assert.equal(undone(open.recordsOf(chatId)).isError, true);
            open.close(chatId);
         }
      }
   }
});

// Read at the very moment the window is told, so the speed of the computer does not matter (DTD-2182).
// VI: Đọc đúng lúc cửa sổ được báo, nên máy nhanh hay chậm không ảnh hưởng (DTD-2182).
test('a question is on disk by the time the chat says it waits', async () => {
   const chatId = crypto.randomUUID();
   const kept = [];
   const open = new Chats(
      join(folder, 'journals'),
      (channel, id, state) => {
         if (channel === 'ai:chat:state' && id === chatId && state.status === 'waiting') kept.push(JSON.parse(readFileSync(join(folder, 'journals', `${chatId}.json`), 'utf8')).records.map(({ kind }) => kind));
      },
      async () => folder
   );
   chats.push(open);
   open.open(chatId, 'wt', 'claude');
   await open.message(chatId, 'You are a dispatched worker: hold for approval');
   await until('the question', async () => kept.length > 0);
   assert.ok(kept[0].includes('approval'), `on disk then: ${kept[0]}`);
   open.close(chatId);
});

// A message whose task is still being read belongs to nobody yet (DTD-2132). VI: Tin có task còn đang được đọc thì chưa thuộc về ai (DTD-2132).
function briefed() {
   let answer;
   const brief = new Promise((resolve) => (answer = () => resolve({ text: 'the brief', note: 'Brief added.' })));
   const open = new Chats(join(folder, 'journals'), () => {}, async () => folder, undefined, undefined, () => brief);
   chats.push(open);
   const chatId = crypto.randomUUID();
   open.open(chatId, 'wt', 'claude');
   const said = () => open.recordsOf(chatId).flatMap(({ kind, text }) => (kind === 'text' ? [text] : []));
   return { open, chatId, answer, said };
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 1500));

test('Stop while a task is read ends the turn at once, and the agent never gets it', async () => {
   const { open, chatId, answer, said } = briefed();
   const sending = open.message(chatId, 'do A-1', [], false, 'A-1');
   assert.equal(open.stateOf(chatId).tasks[0].state, 'working');
   await open.stop(chatId);
   assert.equal(open.stateOf(chatId).status, 'idle');
   assert.deepEqual(open.stateOf(chatId).tasks.map(({ id, state }) => [id, state]), [['A-1', 'stopped']]);
   answer();
   await sending;
   await quiet();
   assert.deepEqual([said(), open.roots().length], [[], 0]);
   // The next message tells the agent what the stopped one said. VI: Tin kế tiếp cho agent biết tin bị dừng nói gì.
   await open.message(chatId, 'go on');
   await until('the next answer', async () => said().some((text) => /do A-1[^]*go on/.test(text)), 20_000);
});

test('a turn of the agent’s own that ends after Stop does not send the queue on', async () => {
   const { open, chatId, answer, said } = briefed();
   const sending = open.message(chatId, 'do A-1', [], false, 'A-1');
   await open.message(chatId, 'later');
   await open.stop(chatId);
   open.all.get(chatId).room.ended({ ms: 1, isError: true });
   answer();
   await sending;
   await quiet();
   assert.deepEqual([open.stateOf(chatId).queued.map(({ text }) => text), said()], [['later'], []]);
   assert.equal(open.recordsOf(chatId).filter(({ kind }) => kind === 'turn').length, 1);
});

test('a chat closed while a task is read starts no agent', async () => {
   const { open, chatId, answer } = briefed();
   const sending = open.message(chatId, 'do A-1', [], false, 'A-1');
   open.close(chatId);
   answer();
   await sending;
   await quiet();
   assert.equal(open.roots().length, 0);
   assert.ok(!readFileSync(process.env.FAKE_CLAUDE_LOG, 'utf8').includes(chatId));
});

test('words sent now while a task is read wait behind it, also with the agent already running', async () => {
   const { open, chatId, answer, said } = briefed();
   answer();
   await open.message(chatId, 'first', [], false, 'A-0');
   await until('the first answer', async () => open.stateOf(chatId).status === 'idle' && said().length, 20_000);
   let release;
   open.briefOf = () => new Promise((resolve) => (release = () => resolve({ text: 'the brief', note: 'Brief added.' })));
   const sending = open.message(chatId, 'do A-1', [], false, 'A-1');
   await open.message(chatId, 'and this', [], true);
   assert.deepEqual(open.stateOf(chatId).queued.map(({ text }) => text), ['and this']);
   release();
   await sending;
   await until('both are answered in order', async () => open.stateOf(chatId).status === 'idle' && said().length === 3, 20_000);
   assert.match(said()[1], /Echo: do A-1\n\nthe brief/);
   assert.match(said()[2], /Echo: and this/);
});

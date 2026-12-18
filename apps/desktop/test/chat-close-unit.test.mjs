// A chat closed while its agent is still starting (a worker stopped, its worktree removed) starts
// nothing afterwards: the folder is held back until after the close, and then no Claude Code or Codex
// process may run and no failure is reported. The same start without a close does run the agent, so the
// check proves something.
// VI: Chat bị đóng khi agent còn đang khởi động (worker bị dừng, worktree bị xoá) sau đó không khởi động gì: thư mục
// VI: được giữ lại tới sau khi đóng, rồi không được có tiến trình Claude Code hay Codex nào chạy và không báo lỗi. Cùng
// VI: lần khởi động mà không đóng thì agent có chạy, để phép kiểm tra có ý nghĩa.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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

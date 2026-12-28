// Full access of the chats that speak ACP (DTD-2214), with the real engines and stand-in agents: Flowie answers the requests itself, only
// while the chat is on Full access, so a change of the mode counts at once in both directions. What is no request for permission stays the person's.
// VI: Full access của các chat nói ACP (DTD-2214), với engine thật và agent giả: Flowie tự trả lời yêu cầu, chỉ khi chat đang ở Full access,
// VI: nên đổi chế độ theo chiều nào cũng có tác dụng ngay. Thứ gì không phải xin quyền thì vẫn dành cho người dùng.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
// Under Node `electron` is only a path; the engines ask it for the version of the app. VI: Dưới Node, `electron` chỉ là một đường dẫn; engine hỏi nó phiên bản của app.
require('electron');
require.cache[require.resolve('electron')].exports = { app: { getVersion: () => '0.0.0-test' } };
const { AntigravityEngine } = require('../dist/ai/chat-antigravity.js');
const { OpenCodeEngine } = require('../dist/ai/chat-opencode.js');
const { customDialect } = require('../dist/ai/chat-acp.js');

const fixture = (name) => fileURLToPath(new URL(`fixtures/${name}.mjs`, import.meta.url));
process.env.FLOWIE_AGY_PATH = fixture('fake-agy');
process.env.FLOWIE_OPENCODE_PATH = fixture('fake-opencode');
const root = mkdtempSync(join(tmpdir(), 'flowie-full-'));
const open = [];
// A folder an agent still works in cannot be removed on Windows. VI: Trên Windows không xoá được thư mục mà agent còn đang làm việc trong đó.
afterEach(() => Promise.all(open.splice(0).map((engine) => {
   const gone = engine.child && new Promise((done) => engine.child.once('exit', done));
   engine.close();
   return gone;
})));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

// What a chat gives its engine, without the app. VI: Những gì một chat đưa cho engine của nó, không cần app.
function chat(agent, permissionMode) {
   const file = join(root, `${open.length}-${Math.random()}.log`);
   const records = [];
   const state = { permissionMode, model: 'default', models: [], queued: [], status: 'idle' };
   const settle = (id, now) => (records.find((one) => one.id === id && one.state === 'pending').state = now);
   const room = {
      state, records, session: { started: false }, ends: 0,
      cwd: async () => root,
      env: () => ({ FAKE_AGY_LOG: file, FAKE_OPENCODE_LOG: file }),
      rules: () => ({}),
      add: (record) => records.push(record),
      find: (id) => records.find((one) => one.id === id),
      status: (status) => (state.status = status),
      settle, cancel: (id) => settle(id, 'cancelled'),
      ended: () => room.ends++,
      failed: (cause) => { throw cause; },
      changed() {}, models() {}, save() {}, publish() {}, alive() {}, say() {},
   };
   const engine =
      agent === 'opencode' ? new OpenCodeEngine(room)
      : agent === 'agy' ? new AntigravityEngine(room)
      : new AntigravityEngine(room, customDialect({ id: 'acp-x', name: 'X', command: `"${process.execPath}" "${fixture('fake-agy')}" acp` }));
   open.push(engine);
   const cards = (now) => records.filter((one) => one.kind === 'approval' && (!now || one.state === now)).map(({ title }) => title);
   return {
      engine, state, room, cards,
      log: () => readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)),
      set: (mode) => { state.permissionMode = mode; return engine.configure({ permissionMode: mode }); },
      card: (title) => until(title, () => cards('pending').includes(title), 10_000, 20),
      ended: () => until('the end of the turn', () => room.ends > 0, 10_000, 20),
      allow: () => engine.answer(records.find((one) => one.state === 'pending').id, { decision: 'allow' }),
   };
}

for (const agent of ['agy', 'opencode', 'custom']) {
   test(`${agent}: on Full access nothing is asked, also when the agent goes on asking`, async () => {
      const one = chat(agent, 'bypassPermissions');
      await one.engine.send('insist steps', 'm1');
      await one.ended();
      assert.deepEqual(one.cards(), []);
      // Never "always", which would outlive Full access. VI: Không bao giờ chọn "luôn cho phép", vì nó còn hiệu lực sau Full access.
      const picked = one.log().filter(({ id, method }) => id !== undefined && !method).map(({ result }) => result.outcome.optionId);
      assert.deepEqual(picked, Array(3).fill(agent === 'opencode' ? 'once' : 'allow-once'));
   });

   test(`${agent}: Full access picked in a turn allows the open card and what follows`, async () => {
      const one = chat(agent, 'default');
      await one.engine.send('steps', 'm1');
      await one.card('Run step 1');
      await one.set('bypassPermissions');
      await one.ended();
      assert.deepEqual([one.cards('allowed'), one.cards('pending')], [['Run step 1'], []]);
   });

   test(`${agent}: back from Full access in a turn, the next command is asked for`, async () => {
      const one = chat(agent, 'bypassPermissions');
      await one.engine.send('steps', 'm1');
      await until('the first step', () => one.log().some(({ step }) => step === 1), 10_000, 5);
      await one.set('default');
      await until('a card', () => one.cards('pending').length === 1, 5_000, 20);
   });

   test(`${agent}: the other modes ask as before`, async () => {
      for (const mode of ['default', 'acceptEdits', 'auto', 'plan']) {
         const one = chat(agent, mode);
         await one.engine.send('steps', 'm1');
         await one.card('Run step 1');
      }
   });
}

test('a question with several answers stays for the person on Full access', async () => {
   const one = chat('agy', 'default');
   await one.engine.send('insist choose', 'm1');
   await one.card('Which colour?');
   await one.set('bypassPermissions');
   assert.deepEqual(one.cards('pending'), ['Which colour?']);
   assert.equal(one.state.status, 'waiting');
   const other = chat('agy', 'bypassPermissions');
   await other.engine.send('insist choose', 'm1');
   await other.card('Which colour?');
});

test('Full access picked for the agent the chat changes to next is not for the one at work', async () => {
   const one = chat('agy', 'default');
   await one.engine.send('steps', 'm1');
   await one.card('Run step 1');
   // As chat.ts does while a change of agent waits: the chat has the mode, the engine is not told. VI: Như chat.ts làm khi đang chờ đổi agent: chat có chế độ mới, engine không được báo.
   one.state.permissionMode = 'bypassPermissions';
   one.allow();
   await one.card('Run step 2');
});

test('a request that comes after Stop is refused, not allowed', async () => {
   const one = chat('custom', 'bypassPermissions');
   await one.engine.send('steps', 'm1');
   await until('the first step', () => one.log().some(({ step }) => step === 1), 10_000, 5);
   // The agent has not heard of it yet when it asks again. VI: Agent chưa biết đã bị dừng khi nó hỏi tiếp.
   one.engine.connection.notify = () => {};
   await one.engine.stop();
   await one.ended();
   assert.deepEqual(one.log().filter(({ step }) => step > 1).map(({ outcome }) => outcome.outcome), ['cancelled', 'cancelled']);
});

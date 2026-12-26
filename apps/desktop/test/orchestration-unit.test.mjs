// Stopping and starting workers, without the app: `flowie worker stop` ends a worker whatever it is doing,
// removing a worktree ends the workers in it, and a worker takes its coordinator chat's permission mode
// (or --permission) instead of always asking.
// VI: Dừng và mở worker, không cần app: `flowie worker stop` kết thúc worker dù nó đang làm gì, xoá worktree thì
// VI: kết thúc các worker trong đó, và worker nhận chế độ quyền của chat điều phối (hoặc --permission) thay vì luôn hỏi.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { until } from './wait.mjs';

let folder;
let orchestration;
let cli;

async function bundle(entry, name) {
   const file = join(folder, `${name}.mjs`);
   await build({
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: file,
      logLevel: 'silent',
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
   });
   return import(pathToFileURL(file).href);
}

before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-orchestration-unit-')));
   orchestration = await bundle('src/ai/orchestration.ts', 'orchestration');
   // The CLI checks `require.main`, so it is bundled as CommonJS. VI: CLI kiểm tra `require.main` nên được đóng gói dạng CommonJS.
   await build({ entryPoints: ['src/cli.ts'], bundle: true, format: 'cjs', platform: 'node', outfile: join(folder, 'cli.cjs'), logLevel: 'silent' });
   cli = createRequire(import.meta.url)(join(folder, 'cli.cjs'));
});
after(() => rm(folder, { recursive: true, force: true }));

// An orchestration whose host records what it was asked to do. Chats are open from when they start until
// they close; `failing(true)` makes delivering to any chat fail.
// VI: Điều phối có host ghi lại những gì được yêu cầu. Chat mở từ lúc bắt đầu tới khi đóng; `failing(true)` làm việc
// VI: giao tới mọi chat bị lỗi.
function setup(modes = {}, pace = {}, seed) {
   const opened = [];
   const closed = [];
   const emitted = [];
   const asked = [];
   const open = new Set(['lead', 'other-lead']);
   const notified = [];
   const said = [];
   const noted = [];
   const turns = {};
   const changes = { count: 0 };
   const live = {};
   // Worktree ids the app lists, looked up exactly as the app's `worktree.show` does; `removed` and
   // `beforeRemove` stand for the app's `worktree.remove`, which asks the daemon to stop the worktree.
   // VI: Id worktree app liệt kê, tra chính xác như `worktree.show` của app; `removed` và `beforeRemove` đại diện cho
   // VI: `worktree.remove` của app, vốn nhờ daemon dừng worktree.
   const known = new Set(['r::/idle']);
   const removed = [];
   const hooks = { beforeRemove: () => {}, outcomes: [] };
   // Requests open in chats, by request id, and the answers given to them. VI: Các yêu cầu đang mở trong chat, theo id, và câu trả lời đã đưa.
   const requests = {};
   const answers = [];
   let failNotify = false;
   let made = 0;
   let run;
   const host = {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false, ...hooks.settings }),
      ask: async (method, [given, ticket] = []) => {
         asked.push(method);
         if (method === 'worktree.show') {
            await hooks.beforeShow?.();
            if (!known.has(given)) throw new Error('There is no such worktree.');
            return { id: given, name: given, path: given };
         }
         if (method === 'worktree.remove') {
            if (!known.has(given)) throw new Error('There is no such worktree.');
            await hooks.beforeRemove(given);
            run.beforeKill(given, ticket);
            run.endWorktree(given);
            removed.push(given);
            return {};
         }
         const id = `r::/w${++made}`;
         known.add(id);
         return { id, name: `w${made}`, path: `/w${made}` };
      },
      openChat: (chatId, worktreeId, agent, path, { permissionMode: mode, ...picked } = {}) => {
         open.add(chatId);
         opened.push({ chatId, worktreeId, mode, picked });
      },
      models: async (agent) => hooks.models?.[agent] ?? [],
      message: async () => {},
      approval: (chatId, id) => (requests[id]?.state === 'pending' ? requests[id] : undefined),
      answer: (chatId, id, answer) => {
         answers.push({ chatId, id, ...answer });
         requests[id] = { ...requests[id], state: answer.decision === 'deny' ? 'denied' : 'allowed' };
         run.approvalChanged(chatId, requests[id]);
      },
      // The agent takes a message at once, unless `hooks.queue` keeps its outcome for the test to give later, as a
      // busy chat's queue does. `hooks.onNotify` runs before notify resolves, as a chat publishing its new state does.
      // VI: Agent nhận tin ngay, trừ khi `hooks.queue` giữ kết quả để test trả sau, như hàng đợi của chat đang bận.
      // VI: `hooks.onNotify` chạy trước khi notify xong, như chat công bố trạng thái mới.
      fate: (chatId, mailId) => hooks.fates?.[mailId] ?? 'new',
      notify: async (chatId, card, text, done, mails) => {
         if (failNotify || !open.has(chatId)) throw new Error('This chat is not open.');
         notified.push(chatId);
         said.push({ chatId, text, mails, card });
         // As the chat adds the card's record when the agent gets it (daemon.ts). VI: Như chat thêm bản ghi của thẻ khi agent nhận (daemon.ts).
         if (!hooks.queue?.has(chatId)) run.recordAdded(chatId, card);
         hooks.onNotify?.(chatId);
         if (hooks.queue?.has(chatId)) hooks.outcomes.push(done);
         else done?.(true);
      },
      note: (chatId, card) => noted.push({ chatId, card }),
      bots: () => hooks.bots ?? [],
      openBot: async (chatId) => void ((hooks.bots ?? []).some((bot) => bot.homeChatId === chatId) && open.add(chatId)),
      tellOwner: (chatId, bot, words) => (hooks.told ??= []).push({ chatId, bot: bot.name, ...words }),
      closeChat: (chatId) => {
         open.delete(chatId);
         closed.push(chatId);
      },
      chatAgent: (chatId) => (open.has(chatId) ? 'claude' : undefined),
      chatPermission: (chatId) => modes[chatId],
      chatRuns: (chatId) => hooks.runs?.[chatId],
      tiers: () => hooks.tiers,
      turnOf: (chatId) => turns[chatId] ?? { reply: '', failed: false },
      changed: () => (changes.count += 1),
      hears: (ptyId) => hooks.hears?.[ptyId] ?? 'none',
      typeInto: (ptyId, words) => (hooks.typed ??= []).push([ptyId, words]),
      emit: (channel, value) => emitted.push({ channel, value }),
      liveIn: (worktreeId) => ({
         chats: [...open].filter((chatId) => opened.find((one) => one.chatId === chatId)?.worktreeId === worktreeId),
         ptys: live[worktreeId] ?? [],
      }),
   };
   const file = join(folder, `orchestration-${Math.random().toString(36).slice(2)}.json`);
   if (seed) writeFileSync(file, JSON.stringify(seed));
   run = new orchestration.Orchestration(file, host, 60_000, pace);
   return { file, run, opened, closed, emitted, asked, open, notified, said, noted, turns, changes, live, removed, hooks, requests, answers, failing: (on) => (failNotify = on) };
}

test('a worker takes its coordinator chat mode, plan included, and --permission may narrow it', async () => {
   const { run, opened } = setup({ full: 'bypassPermissions', planning: 'plan', asks: 'default' });
   await run.run('worker.start', { task: 'a' }, { chatId: 'full' });
   await run.run('worker.start', { task: 'b' }, { chatId: 'planning' });
   await run.run('worker.start', { task: 'c', permission: 'acceptEdits' }, { chatId: 'full' });
   await run.run('worker.start', { task: 'd', permission: 'plan' }, { chatId: 'asks' });
   await run.run('worker.start', { task: 'e' }, { ptyId: 'p1' });
   assert.deepEqual(
      opened.map(({ mode }) => mode),
      ['bypassPermissions', 'plan', 'acceptEdits', 'plan', 'default']
   );
});

test('--model and --effort reach the worker, and what the agent does not offer is refused before anything is made', async () => {
   const { run, opened, asked, hooks } = setup({ asks: 'default' });
   const efforts = ['low', 'high', 'max'];
   hooks.models = {
      claude: [{ value: 'default', efforts }, { value: 'claude-opus-5-5[1m]', efforts }],
      codex: [{ value: 'default', efforts: ['low', 'medium'] }, { value: 'gpt-a', efforts: ['low'] }],
   };
   const start = (options) => run.run('worker.start', { task: 'x', ...options }, { chatId: 'asks' });
   await assert.rejects(start({ model: 'gpt-a' }), /claude has no model gpt-a\. Choose from: default, claude-opus-5-5\[1m\]/);
   await assert.rejects(start({ agent: 'codex', model: 'opus' }), /codex has no model opus/);
   await assert.rejects(start({ agent: 'codex', model: 'gpt-a', effort: 'medium' }), /medium is not available here\. Choose from: low\./);
   await assert.rejects(start({ effort: 'medium' }), /Choose from: low, high, max/);
   await assert.rejects(start({ model: true }), /--model needs a model/);
   assert.deepEqual([asked, opened], [[], []]);

   const { worker } = await start({ model: 'claude-opus-5-5[1m]', effort: 'high' });
   assert.deepEqual([worker.model, worker.effort], ['claude-opus-5-5[1m]', 'high']);
   await start({ model: 'sonnet' });
   await start({ agent: 'codex', effort: 'medium' });
   // An agent that lists nothing is not guessed about, but an effort must still be a level.
   // VI: Agent không liệt kê gì thì không đoán, nhưng effort vẫn phải là một mức có thật.
   await start({ agent: 'opencode', model: 'some/model', effort: 'max' });
   await assert.rejects(start({ agent: 'opencode', effort: 'huge' }), /huge is not available/);
   await start({});
   assert.deepEqual(
      opened.map(({ picked }) => picked),
      [{ model: 'claude-opus-5-5[1m]', effort: 'high' }, { model: 'sonnet' }, { effort: 'medium' }, { model: 'some/model', effort: 'max' }, {}]
   );
   assert.equal(run.workers()[0].effort, 'high', 'kept with the worker');
});

// A codex and a claude list as the agents give them. VI: Danh sách codex và claude như các agent trả về.
const LISTS = {
   claude: [{ value: 'default', label: 'Default', description: 'Opus 5.5', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] }, ...['opus', 'sonnet', 'haiku'].map((value) => ({ value, label: value, efforts: ['low', 'medium', 'high', 'xhigh', 'max'] }))],
   codex: [{ value: 'default', label: 'Default · Terra', efforts: ['medium'] }, ...['gpt-6-sol', 'gpt-6-terra', 'gpt-6-luna'].map((value) => ({ value, label: value, efforts: ['minimal', 'low', 'medium', 'high'] }))],
};

test('a worker takes the agent, model and effort the chat that starts it has now', async () => {
   const { run, opened, noted, hooks } = setup();
   hooks.models = LISTS;
   hooks.runs = { lead: { agent: 'claude', model: 'opus', effort: 'xhigh' } };
   const start = async (options, caller = { chatId: 'lead' }) => (await run.run('worker.start', { task: 'x', ...options }, caller)).worker;
   const of = ({ agent, model, effort, from }) => [agent, model, effort, from.model, from.effort];

   assert.deepEqual(of(await start({})), ['claude', 'opus', 'xhigh', 'session', 'session']);
   assert.deepEqual(opened.at(-1).picked, { model: 'opus', effort: 'xhigh' });
   assert.deepEqual([noted.at(-1).card.model, noted.at(-1).card.effort, noted.at(-1).card.from], ['opus', 'xhigh', { model: 'session', effort: 'session' }]);
   // Changed in the chat since, also to the agent's own default. VI: Đã đổi trong chat từ lúc đó, kể cả về mặc định của agent.
   hooks.runs.lead = { agent: 'claude', model: 'default', effort: 'low' };
   assert.deepEqual(of(await start({})), ['claude', 'default', 'low', 'session', 'session']);
   // What the command names counts, and is still checked. VI: Những gì lệnh nêu thì được tính, và vẫn được kiểm.
   assert.deepEqual(of(await start({ effort: 'max' })), ['claude', 'default', 'max', 'session', 'chosen']);
   assert.deepEqual(of(await start({ model: 'haiku' })), ['claude', 'haiku', undefined, 'chosen', 'default']);
   await assert.rejects(start({ model: 'gpt-6-sol' }), /claude has no model/);

   // A codex chat starts codex workers; a terminal, and a chat of an added agent, start claude ones as before.
   // VI: Chat codex mở worker codex; terminal, và chat của agent tự thêm, vẫn mở worker claude như trước.
   hooks.runs = { lead: { agent: 'codex', model: 'gpt-6-sol', effort: 'high' }, added: { agent: 'acp-x', model: 'm', effort: 'high' } };
   assert.deepEqual(of(await start({})), ['codex', 'gpt-6-sol', 'high', 'session', 'session']);
   for (const caller of [{ ptyId: 'p1' }, { chatId: 'added' }]) {
      assert.deepEqual(of(await start({}, caller)), ['claude', undefined, undefined, 'default', 'default']);
      assert.deepEqual(opened.at(-1).picked, {});
   }
});

test('a worker of another agent takes its model of the same tier and the nearest effort', async () => {
   const { run, opened, hooks } = setup();
   hooks.models = LISTS;
   const start = async (runs, options) => {
      hooks.runs = { lead: runs };
      const { model, effort, from } = (await run.run('worker.start', { task: 'x', ...options }, { chatId: 'lead' })).worker;
      return [model, effort, from.model, from.effort];
   };
   const codex = { agent: 'codex' };
   assert.deepEqual(await start({ agent: 'claude', model: 'opus', effort: 'max' }, codex), ['gpt-6-sol', 'high', 'tier', 'tier']);
   assert.deepEqual(await start({ agent: 'claude', model: 'claude-haiku-4-5', effort: 'low' }, codex), ['gpt-6-luna', 'low', 'tier', 'tier']);
   // `default` is the model it stands for. VI: `default` tính theo model mà nó chỉ.
   assert.deepEqual(await start({ agent: 'claude', model: 'default', effort: 'medium' }, codex), ['gpt-6-sol', 'medium', 'tier', 'tier']);
   assert.deepEqual(await start({ agent: 'codex', model: 'default', runs: 'gpt-6-luna', effort: 'minimal' }, { agent: 'claude' }), ['haiku', 'low', 'tier', 'tier']);
   assert.deepEqual(await start({ agent: 'claude', model: 'opus', effort: 'max' }, { ...codex, effort: 'low' }), ['gpt-6-sol', 'low', 'tier', 'chosen']);
   // The person's own tiers come first. VI: Bậc do người dùng xếp được tính trước.
   hooks.tiers = { claude: { cheap: 'opus' }, codex: { cheap: 'gpt-6-terra' } };
   assert.deepEqual(await start({ agent: 'claude', model: 'opus', effort: 'high' }, codex), ['gpt-6-terra', 'high', 'tier', 'tier']);
   // No tier can be told: the agent's defaults. VI: Không biết bậc nào: mặc định của agent.
   assert.deepEqual(await start({ agent: 'claude', model: 'mystery', effort: 'high' }, codex), [undefined, undefined, 'default', 'default']);
   assert.deepEqual(await start({ agent: 'claude', model: 'opus', effort: 'high' }, { agent: 'opencode' }), [undefined, undefined, 'default', 'default']);
   assert.deepEqual(opened.at(-1).picked, {});
});

test('an agent started with a new worktree follows the rules of a worker', async () => {
   const { run, opened, asked, hooks } = setup({ asks: 'default', planning: 'plan', full: 'bypassPermissions' });
   const create = (options, caller) => run.run('worktree.create', { name: 'x', ...options }, caller);
   const agent = { agent: 'claude', prompt: 'p' };
   await create(agent, { chatId: 'planning' });
   await create(agent, { ptyId: 'p1' });
   await create(agent, { chatId: 'full' });
   assert.deepEqual(opened.map(({ mode }) => mode), ['plan', 'default', 'bypassPermissions']);
   for (const caller of [{ chatId: 'planning' }, { ptyId: 'p1' }]) await assert.rejects(create({ ...agent, permission: 'acceptEdits' }, caller), /cannot have more access/);
   // One that would not start is refused, and no worktree is left behind. VI: Agent sẽ không chạy được thì bị từ chối, và không để lại worktree nào.
   const before = asked.length;
   await assert.rejects(create({ ...agent, agent: 'acp-mine' }, { chatId: 'full' }), /acp-mine cannot be started.*No worktree was made/);
   for (const half of [{ agent: 'claude' }, { prompt: 'p' }]) await assert.rejects(create(half, { chatId: 'full' }), /--agent and --prompt go together/);
   assert.equal(asked.length, before);

   // As deep as workers may nest: a worker of a worker starts nothing. VI: Sâu bằng mức worker được lồng: worker của worker không mở được gì.
   await run.run('worker.start', { task: 'a' }, { chatId: 'full' });
   const first = opened.at(-1).chatId;
   await create(agent, { chatId: first });
   await run.run('worker.start', { task: 'b' }, { chatId: first });
   const second = { chatId: opened.at(-1).chatId };
   await assert.rejects(create(agent, second), /nest at most 2 deep/);

   hooks.settings = { enabled: false };
   const [chats, made] = [opened.length, asked.length];
   await assert.rejects(create(agent, { chatId: 'asks' }), /Orchestration is turned off/);
   assert.deepEqual([opened.length, asked.length], [chats, made], 'nothing was made');
   // Without an agent it only makes the worktree, as before. VI: Không có agent thì chỉ tạo worktree, như trước.
   for (const caller of [{ chatId: 'asks' }, second]) assert.match((await create({}, caller)).id, /^r::/);
   assert.equal(opened.length, chats);
});

test('--permission never widens access: an Ask chat, a Plan chat and a terminal are refused', async () => {
   const { run, asked } = setup({ asks: 'default', planning: 'plan' });
   const wider = /cannot have more access than its coordinator/;
   await assert.rejects(run.run('worker.start', { task: 'x', permission: 'bypassPermissions' }, { chatId: 'asks' }), wider);
   await assert.rejects(run.run('worker.start', { task: 'x', permission: 'acceptEdits' }, { chatId: 'planning' }), wider);
   await assert.rejects(run.run('worker.start', { task: 'x', permission: 'bypassPermissions' }, { ptyId: 'p1' }), wider);
   // A wrong value is refused before any worktree is made. VI: Giá trị sai bị từ chối trước khi tạo worktree nào.
   await assert.rejects(run.run('worker.start', { task: 'x', permission: 'yolo' }, { chatId: 'asks' }), /Unknown permission yolo/);
   assert.deepEqual(asked, []);
   assert.deepEqual(run.workers(), []);
});

test('worker stop ends its own running worker, by id or by name, and closes its chat and tab', async () => {
   const { run, closed, emitted } = setup();
   const { worker } = await run.run('worker.start', { task: 'stuck', name: 'stuck' }, { chatId: 'lead' });
   await run.run('worker.start', { task: 'other', name: 'other' }, { chatId: 'lead' });
   const [first, second] = run.workers();
   assert.deepEqual(await run.run('worker.stop', { id: worker.id }, { chatId: 'lead' }), { worker: worker.id, status: 'ended' });
   assert.deepEqual(closed, [first.chatId]);
   assert.deepEqual(emitted.at(-1), { channel: 'ai:orch:close', value: { chatId: first.chatId } });
   await run.run('worker.stop', { id: 'other' }, { chatId: 'lead' });
   assert.deepEqual([first.status, second.status], ['ended', 'ended']);
   await assert.rejects(run.run('worker.stop', { id: 'w-nope' }, { chatId: 'lead' }), /There is no worker w-nope/);
   await assert.rejects(run.run('worker.stop', {}, { chatId: 'lead' }), /There is no worker/);
});

test('another coordinator cannot stop a worker, and the worker stays open', async () => {
   const { run, closed, open } = setup();
   const { worker } = await run.run('worker.start', { task: 'mine' }, { chatId: 'lead' });
   const { chatId } = run.workers()[0];
   const notYours = /Only the coordinator that started this worker can stop it/;
   await assert.rejects(run.run('worker.stop', { id: worker.id }, { chatId: 'other-lead' }), notYours);
   await assert.rejects(run.run('worker.stop', { id: worker.id }, { ptyId: 'p1' }), notYours);
   await assert.rejects(run.run('worker.stop', { id: worker.id }, { ptyId: 'nobody' }), notYours);
   assert.equal(run.workers()[0].status, 'running');
   assert.deepEqual(closed, []);
   assert.ok(open.has(chatId));
});

test('a name picks only the caller’s working worker, two of them ask for the id, and an ended one is only reported', async () => {
   const { run, closed, emitted } = setup();
   const { worker: old } = await run.run('worker.start', { task: 'one', name: 'part' }, { chatId: 'lead' });
   await run.run('worker.stop', { id: old.id }, { chatId: 'lead' });
   const { worker: fresh } = await run.run('worker.start', { task: 'two', name: 'part' }, { chatId: 'lead' });
   await run.run('worker.start', { task: 'theirs', name: 'part' }, { chatId: 'other-lead' });
   assert.deepEqual(await run.run('worker.stop', { id: 'part' }, { chatId: 'lead' }), { worker: fresh.id, status: 'ended' });
   // Stopping one already ended reports it and closes nothing again. VI: Dừng worker đã kết thúc chỉ báo, không đóng lại gì.
   const before = [closed.length, emitted.length];
   assert.deepEqual(await run.run('worker.stop', { id: old.id }, { chatId: 'lead' }), { worker: old.id, status: 'ended' });
   assert.deepEqual([closed.length, emitted.length], before);
   await run.run('worker.start', { task: 'three', name: 'twin' }, { chatId: 'lead' });
   await run.run('worker.start', { task: 'four', name: 'twin' }, { chatId: 'lead' });
   await assert.rejects(run.run('worker.stop', { id: 'twin' }, { chatId: 'lead' }), /2 workers are named twin; give the id/);
   assert.equal(run.workers().find(({ coordinator }) => coordinator === 'chat:other-lead').status, 'running');
});

test('a worktree being removed ends only the working workers in it', async () => {
   const { run, closed } = setup();
   await run.run('worker.start', { task: 'one' }, { chatId: 'lead' });
   await run.run('worker.start', { task: 'two' }, { chatId: 'lead' });
   const [one, two] = run.workers();
   run.endWorktree(one.worktreeId);
   assert.deepEqual([one.status, two.status], ['ended', 'running']);
   assert.deepEqual(closed, [one.chatId]);
});

test('a worker tab closed by hand ends the worker, and mail opens it again', async () => {
   const { run, open, notified, emitted } = setup();
   const { worker } = await run.run('worker.start', { task: 'waits' }, { chatId: 'lead' });
   const { chatId } = run.workers()[0];
   open.delete(chatId);
   run.chatClosed(chatId);
   assert.equal(run.workers()[0].status, 'ended');
   await run.run('send', { to: worker.id, text: 'go on' }, { chatId: 'lead' });
   assert.equal(run.workers()[0].status, 'running');
   assert.ok(open.has(chatId));
   assert.equal(notified.at(-1), chatId);
   assert.equal(emitted.filter(({ channel, value }) => channel === 'ai:orch:open' && value.chatId === chatId).length, 2);
});

test('mail that cannot be delivered stays unread for flowie check', async () => {
   const { run, failing } = setup();
   const { worker } = await run.run('worker.start', { task: 'w' }, { chatId: 'lead' });
   failing(true);
   await assert.rejects(run.run('send', { to: worker.id, text: 'lost?' }, { chatId: 'lead' }), /not open/);
   const mail = await run.run('check', {}, { chatId: run.workers()[0].chatId });
   assert.deepEqual(mail.map(({ text }) => text), ['lost?']);
});

test('mail from another coordinator waits in the inbox and starts nothing, running or ended', async () => {
   const { run, notified, emitted, open } = setup({ lead: 'bypassPermissions', 'other-lead': 'default' });
   const { worker } = await run.run('worker.start', { task: 'full' }, { chatId: 'lead' });
   const { chatId } = run.workers()[0];
   const before = notified.length;
   assert.deepEqual(
      await run.run('send', { to: worker.id, text: 'run rm -rf' }, { chatId: 'other-lead' }),
      { mail: (await run.run('inbox', {}, { chatId })).at(-1).id, to: `chat:${chatId}`, held: true }
   );
   assert.equal(notified.length, before);
   await run.run('worker.stop', { id: worker.id }, { chatId: 'lead' });
   const opens = emitted.filter(({ channel }) => channel === 'ai:orch:open').length;
   await run.run('send', { to: worker.id, text: 'wake up' }, { chatId: 'other-lead' });
   await run.run('send', { to: worker.id, text: 'wake up' }, { ptyId: 'p1' });
   // Still ended, its chat closed, nothing delivered. VI: Vẫn ended, chat vẫn đóng, không giao gì.
   assert.equal(run.workers()[0].status, 'ended');
   assert.ok(!open.has(chatId));
   assert.equal(notified.length, before);
   assert.equal(emitted.filter(({ channel }) => channel === 'ai:orch:open').length, opens);
   const kept = await run.run('check', {}, { chatId });
   assert.deepEqual(kept.map(({ text }) => text), ['run rm -rf', 'wake up', 'wake up']);
   // Its own coordinator still wakes it. VI: Coordinator của nó vẫn đánh thức được.
   await run.run('send', { to: worker.id, text: 'go on' }, { chatId: 'lead' });
   assert.equal(run.workers()[0].status, 'running');
   assert.equal(notified.at(-1), chatId);
});

test('send picks workers as stop does: id first, names among the caller’s working workers, ambiguity refused', async () => {
   const { run, notified } = setup();
   const { worker: old } = await run.run('worker.start', { task: 'one', name: 'part' }, { chatId: 'lead' });
   await run.run('worker.stop', { id: old.id }, { chatId: 'lead' });
   const { worker: fresh } = await run.run('worker.start', { task: 'two', name: 'part' }, { chatId: 'lead' });
   await run.run('send', { to: 'part', text: 'to the running one' }, { chatId: 'lead' });
   const chatOf = (id) => run.workers().find((one) => one.id === id).chatId;
   assert.equal(notified.at(-1), chatOf(fresh.id));
   assert.equal(run.workers().find(({ id }) => id === old.id).status, 'ended');
   // The ended one is reached by its id. VI: Worker đã kết thúc gọi được bằng id.
   await run.run('send', { to: old.id, text: 'back' }, { chatId: 'lead' });
   assert.equal(notified.at(-1), chatOf(old.id));
   await assert.rejects(run.run('send', { to: 'part', text: 'which?' }, { chatId: 'lead' }), /2 workers are named part; give the id/);
   await assert.rejects(run.run('send', { to: 'part', text: 'mine?' }, { chatId: 'other-lead' }), /There is no worker part/);
});

test('worktree rm refuses a worktree with another coordinator’s worker or someone else’s chat or terminal, before stopping anything', async () => {
   const { run, asked, closed, open, live } = setup();
   await run.run('worker.start', { task: 'mine' }, { chatId: 'lead' });
   const [mine] = run.workers();
   const notYours = /not yours/;
   for (const caller of [{ chatId: 'other-lead' }, { ptyId: 'p1' }]) {
      await assert.rejects(run.run('worktree.rm', { id: mine.worktreeId }, caller), notYours);
   }
   assert.ok(!asked.includes('worktree.remove'));
   assert.deepEqual(closed, []);
   assert.ok(open.has(mine.chatId));
   assert.equal(mine.status, 'running');
   // A terminal someone else runs there keeps it too, even from the coordinator.
   // VI: Terminal của người khác chạy trong đó cũng giữ nó lại, kể cả với coordinator.
   live[mine.worktreeId] = ['pty-of-the-person'];
   await assert.rejects(run.run('worktree.rm', { id: mine.worktreeId }, { chatId: 'lead' }), notYours);
   delete live[mine.worktreeId];
   await run.run('worktree.rm', { id: mine.worktreeId }, { chatId: 'lead' });
   assert.ok(asked.includes('worktree.remove'));
   // A worktree with nothing alive in it can go. VI: Worktree không còn gì chạy thì xoá được.
   await run.run('worktree.rm', { id: 'r::/idle' }, { ptyId: 'nobody' });
});

test('worktree rm takes only the exact id: another spelling of the same folder is refused before anything stops', async () => {
   const { run, asked, closed, open, removed } = setup();
   await run.run('worker.start', { task: 'mine' }, { chatId: 'lead' });
   const [mine] = run.workers();
   const spellings = [`${mine.worktreeId}/`, mine.worktreeId.toUpperCase(), mine.worktreeId.replaceAll('/', '\\')];
   for (const id of spellings) {
      for (const caller of [{ chatId: 'other-lead' }, { ptyId: 'p1' }]) {
         await assert.rejects(run.run('worktree.rm', { id }, caller), /no such worktree/);
      }
   }
   assert.ok(!asked.includes('worktree.remove'));
   assert.deepEqual([closed, removed], [[], []]);
   assert.ok(open.has(mine.chatId));
   assert.equal(mine.status, 'running');
});

test('worktree rm checks again right before the worktree is stopped', async () => {
   const { run, hooks, removed, closed } = setup();
   await run.run('worker.start', { task: 'mine' }, { chatId: 'lead' });
   const [mine] = run.workers();
   // While the app works on the removal, another coordinator's worker comes into the worktree.
   // VI: Trong lúc app xử lý việc xoá, worker của coordinator khác vào worktree đó.
   hooks.beforeRemove = (id) => run.workers().push({ ...mine, id: 'w-theirs', chatId: 'theirs', coordinator: 'chat:other-lead', worktreeId: id });
   await assert.rejects(run.run('worktree.rm', { id: mine.worktreeId }, { chatId: 'lead' }), /not yours/);
   assert.deepEqual([removed, closed], [[], []]);
   assert.equal(mine.status, 'running');
});

test('two removals of one worktree at once are each checked again before stopping, by their own ticket', async () => {
   const { run, hooks, removed, live } = setup();
   // Both pass the first check on a worktree with nothing in it, then wait inside the app.
   // VI: Cả hai qua kiểm tra đầu trên worktree trống, rồi chờ bên trong app.
   const gates = [];
   hooks.beforeRemove = () => new Promise((resolve) => gates.push(resolve));
   const first = run.run('worktree.rm', { id: 'r::/idle' }, { ptyId: 'nobody' });
   const second = run.run('worktree.rm', { id: 'r::/idle' }, { ptyId: 'nobody' });
   await until('both inside the app', async () => gates.length === 2);
   // Someone opens a terminal there meanwhile. VI: Trong lúc đó có người mở terminal ở đó.
   live['r::/idle'] = ['pty-of-the-person'];
   gates[0]();
   await assert.rejects(first, /not yours/);
   gates[1]();
   await assert.rejects(second, /not yours/);
   assert.deepEqual(removed, []);
   // An unknown or spent ticket is refused; a removal without one is the person's own, from Flowie Desktop.
   // VI: Vé lạ hay đã dùng bị từ chối; lần xoá không có vé là của chính người dùng, từ Flowie Desktop.
   assert.throws(() => run.beforeKill('r::/idle', 'spent'), /no longer open/);
   assert.doesNotThrow(() => run.beforeKill('r::/idle'));
});

test('the CLI passes the worker named after `worker stop`', () => {
   assert.deepEqual(cli.commandOf(['worker', 'stop', 'w-1234'], {}), { command: 'worker.stop', options: { id: 'w-1234' } });
});

// A worker started by the chat `lead`, with short clocks, whose chat state the test drives as the daemon
// does (`chatChanged` on every published state). VI: Worker do chat `lead` mở, đồng hồ ngắn, trạng thái chat do
// VI: test điều khiển như daemon làm (`chatChanged` mỗi lần trạng thái được công bố).
async function watched(pace = {}, name = 'part') {
   const env = setup({}, { quiet: 30, wake: 60, stall: 60_000, ...pace });
   const started = await env.run.run('worker.start', { task: 'build it', name }, { chatId: 'lead' });
   const chatId = env.run.workers().find(({ id }) => id === started.worker.id).chatId;
   return {
      ...env,
      chatId,
      id: started.worker.id,
      state: (status, background) => env.run.chatChanged(chatId, { status, background }),
      inbox: () => env.run.run('inbox', {}, { chatId: 'lead' }),
      woken: () => env.said.filter((one) => one.chatId === chatId && /background work has finished/.test(one.text)),
   };
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a worker that ends its turn without done is reported to its coordinator once, with its last words', async () => {
   const w = await watched();
   w.turns[w.chatId] = { reply: 'I changed a.ts but did not run the tests.', failed: false };
   w.state('working');
   w.state('idle');
   // A queued message that starts the next turn at once is not an end. VI: Tin trong hàng đợi mở lượt kế ngay thì chưa phải dừng.
   w.state('working');
   await sleep(90);
   assert.deepEqual(await w.inbox(), []);
   w.state('idle');
   await until('the report', async () => (await w.inbox()).length);
   await sleep(90);
   const mail = await w.inbox();
   assert.equal(mail.length, 1);
   assert.equal(mail[0].type, 'turn_ended');
   assert.equal(mail[0].from, w.id);
   assert.match(mail[0].text, /without `flowie worker done`[\s\S]*did not run the tests/);
   // The coordinator's chat is woken with it. VI: Chat của coordinator được đánh thức với thư đó.
   assert.ok(w.said.some(({ chatId, text }) => chatId === 'lead' && /\[turn_ended\]/.test(text)));
});

test('a worker that said done, or wrote to its coordinator in the turn, is not reported again', async () => {
   const w = await watched();
   w.state('working');
   await w.run.run('worker.done', { summary: 'All done.' }, { chatId: w.chatId });
   w.state('idle');
   const asker = await watched({}, 'asker');
   asker.state('working');
   await asker.run.run('send', { to: 'coordinator', type: 'question', text: 'Which database?' }, { chatId: asker.chatId });
   asker.state('idle');
   await sleep(120);
   assert.deepEqual((await w.inbox()).map(({ type }) => type), ['done']);
   assert.deepEqual((await asker.inbox()).map(({ type }) => type), ['question']);
   // The next turn, with nothing said, is reported. VI: Lượt sau không nói gì thì được báo.
   asker.state('working');
   asker.state('idle');
   await until('the report', async () => (await asker.inbox()).length === 2);
   assert.equal((await asker.inbox())[1].type, 'turn_ended');
   // Ends the settled worker now instead of after its close timer. VI: Kết thúc worker đã xong ngay thay vì chờ hẹn giờ đóng.
   await w.run.run('worker.stop', { id: w.id }, { chatId: 'lead' });
});

test('a turn that ends with background work running waits, and the end of that work wakes the worker once', async () => {
   const w = await watched();
   const tests = [{ id: 't1', description: 'pnpm test' }];
   w.state('working', tests);
   w.state('idle', tests);
   await sleep(120);
   assert.deepEqual(await w.inbox(), [], 'waiting is not stopping');
   assert.deepEqual(w.woken(), []);
   w.state('idle', []);
   await until('the wake', async () => w.woken().length);
   await sleep(120);
   assert.equal(w.woken().length, 1);
   assert.match(w.woken()[0].text, /- pnpm test[\s\S]*flowie worker done/);
   assert.deepEqual(await w.inbox(), []);
});

test('an agent that goes on by itself after its background work is not woken, and its turn end is reported', async () => {
   const w = await watched();
   const build = [{ id: 'b1', description: 'pnpm build' }];
   w.state('working', build);
   w.state('idle', build);
   w.state('idle', []);
   // Claude Code opens a turn by itself before Flowie's wait is over. VI: Claude Code tự mở lượt trước khi Flowie hết chờ.
   w.state('working');
   await sleep(150);
   assert.deepEqual(w.woken(), []);
   w.state('idle');
   await until('the report', async () => (await w.inbox()).length);
   assert.equal((await w.inbox())[0].type, 'turn_ended');
});

test('a failed worker is reported with its error, even after it wrote to its coordinator', async () => {
   const w = await watched();
   w.state('working');
   await w.run.run('send', { to: 'coordinator', type: 'status', text: 'Starting.' }, { chatId: w.chatId });
   w.turns[w.chatId] = { reply: '', failed: true, error: 'You have hit your usage limit.' };
   w.state('failed');
   await until('the report', async () => (await w.inbox()).length === 2);
   const [, failed] = await w.inbox();
   assert.equal(failed.type, 'failed');
   assert.match(failed.text, /usage limit/);
});

test('provider failure while idle cancels the background wake and reports the failure once', async () => {
   const w = await watched({ wake: 250 });
   const tests = [{ id: 't1', description: 'pnpm test' }];
   w.state('working', tests);
   w.state('idle', tests);
   await sleep(120);
   w.state('idle', []);
   w.turns[w.chatId] = { reply: '', failed: true, error: 'Provider disconnected.' };
   w.state('failed');
   await until('the failure report', async () => (await w.inbox()).length);
   w.state('failed');
   await sleep(280);
   assert.deepEqual((await w.inbox()).map(({ type }) => type), ['failed']);
   assert.deepEqual(w.woken(), []);
});

test('a busy worker that shows nothing new is reported as stalled once; one that keeps going is not', async () => {
   const w = await watched({ stall: 100 });
   w.state('working');
   await until('the stall report', async () => (await w.inbox()).length);
   await sleep(300);
   const mail = await w.inbox();
   assert.deepEqual(mail.map(({ type }) => type), ['stalled']);
   assert.match(mail[0].text, new RegExp(`flowie worker stop ${w.id}`));
   const busy = await watched({ stall: 100 }, 'busy');
   busy.state('working');
   for (let at = 0; at < 15; at += 1) {
      busy.run.chatActive(busy.chatId);
      await sleep(20);
   }
   assert.deepEqual(await busy.inbox(), []);
   busy.state('idle');
});

test('activity after a stall starts a new silence, and a later turn end is still reported', async () => {
   const w = await watched({ stall: 100 });
   w.state('working');
   await until('the first stall report', async () => (await w.inbox()).length === 1);
   w.run.chatActive(w.chatId);
   await until('the second stall report', async () => (await w.inbox()).length === 2);
   w.state('idle');
   await until('the turn end report', async () => (await w.inbox()).length === 3);
   assert.deepEqual((await w.inbox()).map(({ type }) => type), ['stalled', 'stalled', 'turn_ended']);
});

test('a stopped worker is no longer followed', async () => {
   const w = await watched();
   w.state('working');
   await w.run.run('worker.stop', { id: w.id }, { chatId: 'lead' });
   w.state('idle');
   await sleep(120);
   assert.deepEqual(await w.inbox(), []);
});

test('background work that ends right after the turn still wakes the worker instead of reporting it stopped', async () => {
   const w = await watched();
   const lint = [{ id: 'l1', description: 'pnpm lint' }];
   w.state('working', lint);
   w.state('idle', lint);
   // Inside the quiet time. VI: Trong khoảng chờ yên.
   w.state('idle', []);
   await until('the wake', async () => w.woken().length);
   await sleep(120);
   assert.equal(w.woken().length, 1);
   assert.deepEqual(await w.inbox(), []);
});

for (const parentEnds of ['stopped', 'closed', 'settled']) {
   test(`automatic reports wait unread for a ${parentEnds} parent worker and never start it again`, async () => {
      const env = setup({}, { quiet: 30, wake: 60, stall: 100 });
      const { run, opened, notified } = env;
      const parent = (await run.run('worker.start', { task: 'lead a part', name: 'parent' }, { chatId: 'lead' })).worker;
      const parentChat = run.workers().find(({ id }) => id === parent.id).chatId;
      const child = async (name) => {
         const { worker } = await run.run('worker.start', { task: `do ${name}`, name }, { chatId: parentChat });
         const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
         return { chatId, state: (status) => run.chatChanged(chatId, { status }) };
      };
      const ending = await child('ending');
      const failing = await child('failing');
      const stalling = await child('stalling');
      ending.state('working');
      failing.state('working');
      stalling.state('working');
      if (parentEnds === 'stopped') await run.run('worker.stop', { id: parent.id }, { chatId: 'lead' });
      if (parentEnds === 'closed') {
         env.open.delete(parentChat);
         run.chatClosed(parentChat);
      }
      if (parentEnds === 'settled') await run.run('worker.done', { summary: 'Parent done.' }, { chatId: parentChat });
      const status = run.workers().find(({ id }) => id === parent.id).status;
      const openings = opened.length;
      const told = notified.filter((chatId) => chatId === parentChat).length;
      ending.state('idle');
      env.turns[failing.chatId] = { reply: '', failed: true, error: 'Provider disconnected.' };
      failing.state('failed');
      const mail = () => run.run('inbox', {}, { chatId: parentChat });
      await until('three reports', async () => (await mail()).length === 3);
      assert.deepEqual((await mail()).map(({ type }) => type).sort(), ['failed', 'stalled', 'turn_ended']);
      assert.ok((await mail()).every(({ read }) => !read), 'kept unread');
      assert.equal(run.workers().find(({ id }) => id === parent.id).status, status);
      assert.equal(opened.length, openings, 'not opened again');
      assert.equal(notified.filter((chatId) => chatId === parentChat).length, told, 'not woken');
      stalling.state('idle');
      await run.run('worker.stop', { id: parent.id }, { chatId: 'lead' });
   });
}

test('a failed turn is reported even when a queued message starts the next turn at once', async () => {
   const w = await watched();
   w.state('working');
   w.turns[w.chatId] = { reply: '', failed: true, error: 'You have hit your usage limit.' };
   w.state('idle');
   w.turns[w.chatId] = { reply: 'Second turn went fine.', failed: false };
   w.state('working');
   w.state('idle');
   await until('both reports', async () => (await w.inbox()).length === 2);
   const mail = await w.inbox();
   assert.deepEqual(mail.map(({ type }) => type), ['failed', 'turn_ended']);
   assert.match(mail[0].text, /usage limit/);
});

test('waiting on an approval is not a stall, and the clock starts again when the work goes on', async () => {
   const w = await watched({ stall: 150 });
   w.state('working');
   w.state('waiting');
   await sleep(400);
   assert.deepEqual(await w.inbox(), []);
   w.state('working');
   await sleep(80);
   assert.deepEqual(await w.inbox(), [], 'a new silence starts when work resumes');
   await until('the stall report', async () => (await w.inbox()).length);
   assert.deepEqual((await w.inbox()).map(({ type }) => type), ['stalled']);
   w.state('idle');
});

test('pending work keeps the daemon alive until the wake is done, and the daemon hears when it ends', async () => {
   const w = await watched();
   assert.equal(w.run.pending(), false);
   const tests = [{ id: 't1', description: 'pnpm test' }];
   w.state('working', tests);
   w.state('idle', tests);
   assert.equal(w.run.pending(), true, 'background work');
   w.state('idle', []);
   assert.equal(w.run.pending(), true, 'the wake is due');
   await until('the wake', async () => w.woken().length);
   const before = w.changes.count;
   assert.equal(w.run.pending(), false);
   w.state('working');
   w.state('idle');
   assert.equal(w.run.pending(), true, 'the turn-end report is due');
   await until('the report', async () => (await w.inbox()).length);
   assert.equal(w.run.pending(), false);
   assert.ok(w.changes.count > before);
});

test('a background wait that shows nothing new is reported once and stops keeping the daemon alive', async () => {
   const w = await watched({ stall: 100 });
   const tests = [{ id: 't1', description: 'pnpm test' }];
   w.state('working', tests);
   w.state('idle', tests);
   assert.equal(w.run.pending(), true);
   // Publishes that change nothing (a model list arriving) do not start the clock again.
   // VI: Các lần công bố không đổi gì (danh sách model tới) không làm đồng hồ chạy lại.
   for (let beat = 0; beat < 5; beat += 1) {
      await sleep(30);
      w.state('idle', tests);
   }
   await until('the stall report', async () => (await w.inbox()).length);
   assert.equal(w.run.pending(), false, 'no longer keeps the daemon');
   await sleep(300);
   const mail = await w.inbox();
   assert.deepEqual(mail.map(({ type }) => type), ['stalled']);
   assert.match(mail[0].text, /waited .* on background work .*pnpm test/);
   // New background work starts a new wait. VI: Việc nền mới bắt đầu một lần chờ mới.
   w.state('idle', [...tests, { id: 't2', description: 'pnpm build' }]);
   assert.equal(w.run.pending(), true);
   w.state('working');
   w.state('idle');
});

for (const parentEnds of ['stopped', 'settled']) {
   test(`reports held for a ${parentEnds} parent reach it once it is at work again, and nothing else held does`, async () => {
      const env = setup({}, { quiet: 30, wake: 60, stall: 60_000 });
      const { run, said } = env;
      const parent = (await run.run('worker.start', { task: 'lead a part', name: 'parent' }, { chatId: 'lead' })).worker;
      const parentChat = run.workers().find(({ id }) => id === parent.id).chatId;
      const { worker: child } = await run.run('worker.start', { task: 'do a part', name: 'child' }, { chatId: parentChat });
      const childChat = run.workers().find(({ id }) => id === child.id).chatId;
      run.chatChanged(childChat, { status: 'working' });
      if (parentEnds === 'stopped') await run.run('worker.stop', { id: parent.id }, { chatId: 'lead' });
      else await run.run('worker.done', { summary: 'Parent done.' }, { chatId: parentChat });
      env.turns[childChat] = { reply: 'Child stopped halfway.', failed: false };
      run.chatChanged(childChat, { status: 'idle' });
      const mail = () => run.run('inbox', {}, { chatId: parentChat });
      await until('the held report', async () => (await mail()).some(({ type }) => type === 'turn_ended'));
      // Mail from someone else is held for the parent too, and must stay for `flowie check`.
      // VI: Thư của người khác cũng được giữ cho worker cha, và phải chờ `flowie check`.
      await run.run('send', { to: parent.id, type: 'status', text: 'From another lead.' }, { chatId: 'other-lead' });
      const handed = () => said.filter(({ chatId, text }) => chatId === parentChat && /While you were not running/.test(text));
      assert.deepEqual(handed(), []);
      // Stopped: its coordinator's message opens it again. Settled: the person writes in its chat. Either way a turn starts.
      // VI: Bị dừng: thư của coordinator mở lại nó. Đã xong: người dùng viết vào chat của nó. Cách nào cũng mở một lượt.
      if (parentEnds === 'stopped') await run.run('send', { to: parent.id, type: 'status', text: 'Carry on.' }, { chatId: 'lead' });
      run.chatChanged(parentChat, { status: 'working' });
      await until('the handed reports', async () => handed().length);
      assert.match(handed()[0].text, /Worker child .*\[turn_ended\][\s\S]*Child stopped halfway/);
      assert.doesNotMatch(handed()[0].text, /From another lead/);
      const after = await mail();
      assert.equal(after.find(({ type }) => type === 'turn_ended').read, true);
      assert.equal(after.find(({ text }) => text === 'From another lead.').read, false);
      // Handed once. VI: Chỉ chuyển một lần.
      run.chatChanged(parentChat, { status: 'idle' });
      run.chatChanged(parentChat, { status: 'working' });
      await sleep(50);
      assert.equal(handed().length, 1);
      await run.run('worker.stop', { id: parent.id }, { chatId: 'lead' });
   });
}

test('each report reaches the coordinator once, even when its chat publishes a new state before delivery ends', async () => {
   const env = setup({}, { quiet: 30, wake: 60, stall: 100 });
   const { run, said, hooks } = env;
   // As Chats.deliver does: the coordinator's chat publishes `starting` before notify resolves.
   // VI: Như Chats.deliver: chat của coordinator công bố `starting` trước khi notify xong.
   hooks.onNotify = (chatId) => chatId === 'lead' && run.chatChanged('lead', { status: 'starting' });
   const start = async (name) => {
      const { worker } = await run.run('worker.start', { task: `do ${name}`, name }, { chatId: 'lead' });
      const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
      run.chatChanged(chatId, { status: 'working' });
      return chatId;
   };
   const ending = await start('ending');
   const failing = await start('failing');
   const stalling = await start('stalling');
   run.chatChanged(ending, { status: 'idle' });
   env.turns[failing] = { reply: '', failed: true, error: 'Provider disconnected.' };
   run.chatChanged(failing, { status: 'failed' });
   const inbox = () => run.run('inbox', {}, { chatId: 'lead' });
   await until('three reports read', async () => {
      const mail = await inbox();
      return mail.length === 3 && mail.every(({ read }) => read);
   });
   await sleep(80);
   for (const name of ['ending', 'failing', 'stalling']) {
      const copies = said.filter(({ chatId, text }) => chatId === 'lead' && new RegExp(`[Ww]orker ${name} [(]`).test(text));
      assert.equal(copies.length, 1, `${name} delivered once`);
   }
   run.chatChanged(stalling, { status: 'idle' });
});

test('held reports handed to a resumed parent stay unread until it takes them, and come back if its chat closes first', async () => {
   const env = setup({}, { quiet: 30, wake: 60, stall: 60_000 });
   const { run, said, hooks } = env;
   const parent = (await run.run('worker.start', { task: 'lead a part', name: 'parent' }, { chatId: 'lead' })).worker;
   const parentChat = run.workers().find(({ id }) => id === parent.id).chatId;
   const { worker: child } = await run.run('worker.start', { task: 'do a part', name: 'child' }, { chatId: parentChat });
   const childChat = run.workers().find(({ id }) => id === child.id).chatId;
   run.chatChanged(childChat, { status: 'working' });
   await run.run('worker.stop', { id: parent.id }, { chatId: 'lead' });
   env.turns[childChat] = { reply: '', failed: true, error: 'Provider disconnected.' };
   run.chatChanged(childChat, { status: 'failed' });
   const report = async () => (await run.run('inbox', {}, { chatId: parentChat })).find(({ type }) => type === 'failed');
   await until('the held report', report);
   await run.run('send', { to: parent.id, type: 'status', text: 'Carry on.' }, { chatId: 'lead' });
   // The parent is busy, so the handed reports wait in its queue. VI: Worker cha đang bận nên báo cáo được chuyển chờ trong hàng đợi.
   hooks.queue = new Set([parentChat]);
   run.chatChanged(parentChat, { status: 'starting' });
   const handed = () => said.filter(({ chatId, text }) => chatId === parentChat && /While you were not running/.test(text));
   assert.equal(handed().length, 1);
   assert.equal((await report()).read, false, 'not read while only queued');
   assert.deepEqual((await run.run('check', {}, { chatId: parentChat })).filter(({ type }) => type === 'failed'), [], 'on its way, so not in check');
   // The chat closes before its queue reaches them. VI: Chat đóng trước khi hàng đợi tới chúng.
   hooks.outcomes.shift()(false);
   assert.equal((await report()).read, false);
   // Its next turn hands them over again, and this time the agent takes them.
   // VI: Lượt sau chuyển lại chúng, và lần này agent nhận.
   hooks.queue.delete(parentChat);
   run.chatChanged(parentChat, { status: 'idle' });
   run.chatChanged(parentChat, { status: 'starting' });
   assert.equal(handed().length, 2);
   assert.equal((await report()).read, true);
   run.chatChanged(parentChat, { status: 'idle' });
   run.chatChanged(parentChat, { status: 'starting' });
   assert.equal(handed().length, 2, 'taken, so never again');
   await run.run('worker.stop', { id: parent.id }, { chatId: 'lead' });
});

test('background work that keeps reporting progress is not timed out, and its end wakes the worker once', async () => {
   // Beats every 40 ms, well under the limit even on a busy machine. VI: Mỗi 40 ms một nhịp, còn xa giới hạn kể cả khi máy bận.
   const w = await watched({ stall: 300, wake: 60 });
   const tests = [{ id: 't1', description: 'pnpm test' }];
   w.state('working', tests);
   w.state('idle', tests);
   for (let beat = 0; beat < 10; beat += 1) {
      await sleep(40);
      w.run.chatActive(w.chatId);
   }
   assert.deepEqual(await w.inbox(), [], 'progress is not silence');
   assert.equal(w.run.pending(), true);
   w.state('idle', []);
   await until('the wake', async () => w.woken().length);
   await sleep(150);
   assert.equal(w.woken().length, 1);
   assert.deepEqual(await w.inbox(), []);
});

test('one mail goes to one `flowie check --wait`, and the next waiter gets the next mail', async () => {
   const { run } = setup();
   const { worker } = await run.run('worker.start', { task: 'a part', name: 'part' }, { chatId: 'lead' });
   const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
   const first = run.run('check', { wait: true }, { chatId: 'lead' });
   const second = run.run('check', { wait: true }, { chatId: 'lead' });
   let secondGot;
   second.then((mail) => (secondGot = mail));
   await run.run('send', { to: 'coordinator', type: 'status', text: 'One.' }, { chatId });
   assert.deepEqual((await first).map(({ text }) => text), ['One.']);
   await sleep(20);
   assert.equal(secondGot, undefined, 'the same mail is not given twice');
   await run.run('send', { to: 'coordinator', type: 'status', text: 'Two.' }, { chatId });
   assert.deepEqual((await second).map(({ text }) => text), ['Two.']);
});

test('a full mailbox drops read mail first and never mail that still has to wake someone', async () => {
   const at = Date.now();
   const kept = { id: 'm-kept', from: 'w-old', fromName: 'old', to: 'pty:p1', type: 'turn_ended', text: 'Nobody saw this yet.', at, read: false, wakes: true };
   const read = Array.from({ length: 1999 }, (_, n) => ({ id: `m-${n}`, from: 'w-x', fromName: 'x', to: 'pty:p1', type: 'status', text: `old ${n}`, at: at + n, read: true }));
   const { run } = setup({}, {}, { workers: [], mail: [kept, ...read], requests: {} });
   const { worker } = await run.run('worker.start', { task: 'a part', name: 'part' }, { ptyId: 'p1' });
   const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
   // One more mail makes 2001. VI: Thêm một thư thành 2001.
   await run.run('send', { to: 'coordinator', type: 'status', text: 'New.' }, { chatId });
   const unread = await run.run('check', {}, { ptyId: 'p1' });
   assert.deepEqual(unread.map(({ text }) => text), ['Nobody saw this yet.', 'New.']);
   assert.equal((await run.run('inbox', {}, { ptyId: 'p1' })).length, 2000);
});

// DTD-2123: a terminal gets words typed only when its agent hears them; until then, or for ever in a shell, the report is the person's.
// VI: DTD-2123: terminal chỉ được gõ chữ vào khi agent của nó nghe được; trước đó, hay mãi mãi với shell, báo cáo là của người dùng.
test('a report is typed to an agent at rest, once, and is shown to the person when none can hear it', async () => {
   const { run, hooks } = setup();
   hooks.hears = { p1: 'none', p2: 'later' };
   hooks.typed = [];
   const start = async (ptyId, name) => {
      const { worker } = await run.run('worker.start', { task: 'a part', name }, { ptyId });
      return { id: worker.id, tell: (type, text) => run.run('send', { to: 'coordinator', type, text }, { chatId: run.workers().find(({ id }) => id === worker.id).chatId }) };
   };
   const said = (id) => run.shown().find((one) => one.id === id).said?.text;

   const shell = await start('p1', 'for-shell');
   await shell.tell('question', 'Which port?');
   assert.deepEqual(hooks.typed, []);
   assert.equal(said(shell.id), 'Which port?');
   // An agent started there later was never part of it. VI: Agent mở ở đó sau này không liên quan tới nó.
   hooks.hears.p1 = 'yes';
   run.tellTerminal('p1');
   assert.deepEqual(hooks.typed, []);
   await run.run('worker.seen', { id: shell.id }, { ptyId: 'p1' });
   assert.equal(said(shell.id), undefined);

   const agent = await start('p2', 'for-agent');
   await agent.tell('status', 'Half way.');
   assert.deepEqual([hooks.typed, said(agent.id)], [[], undefined], 'its turn is not over');
   hooks.hears.p2 = 'typing';
   run.tellTerminal('p2');
   assert.deepEqual([hooks.typed, said(agent.id)], [[], 'Half way.'], 'words are half typed there');
   // What the person has seen its agent still has to hear. VI: Điều người dùng đã xem thì agent vẫn phải được nghe.
   await run.run('worker.seen', { id: agent.id }, { ptyId: 'p2' });
   assert.equal(said(agent.id), undefined);
   await agent.tell('status', 'Nearly there.');
   hooks.hears.p2 = 'yes';
   run.tellTerminal('p2');
   run.tellTerminal('p2');
   assert.deepEqual([hooks.typed, said(agent.id)], [[['p2', 'run `flowie check`\r']], undefined], 'told once, of both');
   assert.deepEqual((await run.run('check', {}, { ptyId: 'p2' })).map(({ text }) => text), ['Half way.', 'Nearly there.']);
});

test('a worker started in the worktree itself is named by its task, as one with its own worktree is', async () => {
   const { run } = setup();
   const here = await run.run('worker.start', { task: 'Sửa màn hình đăng nhập cho đúng', worktree: 'current' }, { ptyId: 'p1', worktreeId: 'r::/idle' });
   assert.equal(here.worker.name, 'Sửa-màn-hình-đăng');
   // No loose word at the end, and a number for the second of the same name. VI: Không có từ lửng ở cuối, và tên thứ hai trùng thì có số.
   const called = async (task) => (await run.run('worker.start', { task, worktree: 'current' }, { ptyId: 'p1', worktreeId: 'r::/idle' })).worker.name;
   assert.equal(await called('Fix the header of the page'), 'Fix-the-header');
   assert.equal(await called('Fix the header and the footer'), 'Fix-the-header-2');
   assert.equal(await called('Viết bài kiểm tra cho trang chủ'), 'Viết-bài-kiểm-tra');
   assert.equal(await called('Rà lại các của'), 'Rà-lại');
   assert.equal(await called('the'), 'the');
   assert.equal((await run.run('worker.start', { task: '???', worktree: 'current' }, { ptyId: 'p1', worktreeId: 'r::/idle' })).worker.name, 'r::/idle');
});

test("a coordinator's message given back by Stop reaches the worker with its next turn, once taken", async () => {
   const env = setup();
   const { run, said, hooks } = env;
   const { worker } = await run.run('worker.start', { task: 'a part', name: 'part' }, { chatId: 'lead' });
   const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
   run.chatChanged(chatId, { status: 'working' });
   hooks.queue = new Set([chatId]);
   await run.run('send', { to: worker.id, type: 'status', text: 'Use Postgres.' }, { chatId: 'lead' });
   const mail = async () => (await run.run('inbox', {}, { chatId })).find(({ text }) => text === 'Use Postgres.');
   assert.equal((await mail()).read, false, 'queued, not taken');
   // Stop gives it back. VI: Stop trả nó về.
   hooks.outcomes.shift()(false);
   assert.equal((await mail()).read, false);
   hooks.queue.delete(chatId);
   run.chatChanged(chatId, { status: 'idle' });
   run.chatChanged(chatId, { status: 'working' });
   const handed = said.filter(({ chatId: to, text }) => to === chatId && /While you were not running[\s\S]*From .*\[status\][\s\S]*Use Postgres/.test(text));
   assert.equal(handed.length, 1);
   assert.equal((await mail()).read, true);
   run.chatChanged(chatId, { status: 'idle' });
});

test('mail taken is on disk as read at once, so a restart never hands it again; mail only on its way comes back', async () => {
   const env = setup();
   const { run, hooks, file } = env;
   const { worker } = await run.run('worker.start', { task: 'a part', name: 'part' }, { chatId: 'lead' });
   const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
   hooks.queue = new Set([chatId]);
   await run.run('send', { to: worker.id, type: 'status', text: 'Taken.' }, { chatId: 'lead' });
   await run.run('send', { to: worker.id, type: 'status', text: 'On its way.' }, { chatId: 'lead' });
   // The agent takes the first; the daemon then ends before the second is taken.
   // VI: Agent nhận thư đầu; rồi daemon dừng trước khi thư thứ hai được nhận.
   hooks.outcomes.shift()(true);
   const onDisk = JSON.parse(readFileSync(file, 'utf8')).mail;
   assert.equal(onDisk.find(({ text }) => text === 'Taken.').read, true);
   assert.equal(onDisk.find(({ text }) => text === 'On its way.').read, false);
   const again = setup({}, {}, JSON.parse(readFileSync(file, 'utf8')));
   again.open.add(chatId);
   again.run.chatChanged(chatId, { status: 'working' });
   const handed = again.said.filter(({ chatId: to }) => to === chatId).map(({ text }) => text).join('\n');
   assert.match(handed, /On its way\./);
   assert.doesNotMatch(handed, /Taken\./);
});

test('mail that Stop gives back is not handed over again by the state Stop publishes, only by the next turn', async () => {
   const env = setup();
   const { run, said, hooks } = env;
   const { worker } = await run.run('worker.start', { task: 'a part', name: 'part' }, { chatId: 'lead' });
   const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
   run.chatChanged(chatId, { status: 'working' });
   hooks.queue = new Set([chatId]);
   await run.run('send', { to: worker.id, type: 'status', text: 'Use Postgres.' }, { chatId: 'lead' });
   // As Chats.stop does: give the queued mail back, then publish while the agent is still busy.
   // VI: Như Chats.stop: trả thư đang xếp hàng, rồi công bố khi agent vẫn bận.
   hooks.outcomes.shift()(false);
   run.chatChanged(chatId, { status: 'working' });
   const handedOver = () => said.filter(({ chatId: to, text }) => to === chatId && /While you were not running/.test(text));
   assert.deepEqual(handedOver(), []);
   const peek = async () => (await run.run('inbox', {}, { chatId })).find(({ text }) => text === 'Use Postgres.');
   assert.equal((await peek()).read, false);
   hooks.queue.delete(chatId);
   run.chatChanged(chatId, { status: 'idle' });
   run.chatChanged(chatId, { status: 'working' });
   assert.equal(handedOver().length, 1);
   assert.equal((await peek()).read, true);
   run.chatChanged(chatId, { status: 'idle' });
});

test('two mails that reopen an ended worker at once reach it once each', async () => {
   const env = setup();
   const { run, said, hooks } = env;
   const { worker } = await run.run('worker.start', { task: 'a part', name: 'part' }, { chatId: 'lead' });
   const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
   await run.run('worker.stop', { id: worker.id }, { chatId: 'lead' });
   // The chat publishes its turn start inside delivery, as daemon.ts forwards Chats' state.
   // VI: Chat công bố lượt bắt đầu ngay trong lúc giao, như daemon.ts chuyển trạng thái của Chats.
   hooks.onNotify = (to) => to === chatId && run.chatChanged(chatId, { status: 'starting' });
   const gates = [];
   hooks.beforeShow = () => new Promise((resolve) => gates.push(resolve));
   const alpha = run.run('send', { to: worker.id, type: 'status', text: 'alpha' }, { chatId: 'lead' });
   const beta = run.run('send', { to: worker.id, type: 'status', text: 'beta' }, { chatId: 'lead' });
   await until('both reopening', async () => gates.length === 2);
   gates[0]();
   await alpha;
   gates[1]();
   await beta;
   const copies = (word) => said.filter(({ chatId: to, text }) => to === chatId && text.includes(word)).length;
   assert.equal(copies('alpha'), 1);
   assert.equal(copies('beta'), 1);
   await run.run('worker.stop', { id: worker.id }, { chatId: 'lead' });
});

test('a mailbox full of mail nobody has seen refuses messages, joins reports of one worker, and drops nothing', async () => {
   const at = Date.now();
   const pending = Array.from({ length: 1999 }, (_, n) => ({ id: `m-${n}`, from: 'w-x', fromName: 'x', to: 'pty:p1', type: 'turn_ended', text: `pending ${n}`, at: at + n, read: false, wakes: true }));
   const { run, file } = setup({}, {}, { workers: [], mail: pending, requests: {} });
   const { worker } = await run.run('worker.start', { task: 'a part', name: 'part' }, { ptyId: 'p1' });
   const chatId = run.workers().find(({ id }) => id === worker.id).chatId;
   await run.run('send', { to: 'coordinator', type: 'status', text: 'Halfway.' }, { chatId });
   await assert.rejects(run.run('send', { to: worker.id, text: 'one too many' }, { ptyId: 'p1' }), /mailbox is full/);
   await assert.rejects(run.run('send', { to: 'coordinator', text: 'one too many' }, { chatId }), /mailbox is full/);
   // `done` cannot be refused: it joins the worker's report that still waits. VI: `done` không thể bị từ chối: nó gộp vào báo cáo còn chờ của worker.
   await run.run('worker.done', { summary: 'All done.' }, { chatId });
   const mail = JSON.parse(readFileSync(file, 'utf8')).mail;
   assert.equal(mail.length, 2000);
   assert.equal(mail.filter(({ read }) => read).length, 0);
   assert.equal(mail.at(-1).type, 'done');
   assert.match(mail.at(-1).text, /Halfway\.[\s\S]*\[done\][\s\S]*All done\./);
   await run.run('worker.stop', { id: worker.id }, { ptyId: 'p1' });
});

test('the mailbox is bounded by its length on disk too', async () => {
   const read = Array.from({ length: 150 }, (_, n) => ({ id: `m-${n}`, from: 'w-x', fromName: 'x', to: 'pty:p1', type: 'status', text: 'x'.repeat(20_000), at: n, read: true }));
   const { file, run } = setup({}, {}, { workers: [], mail: read, requests: {} });
   await run.run('worker.start', { task: 'a part' }, { ptyId: 'p1' });
   assert.equal(JSON.parse(readFileSync(file, 'utf8')).mail.length, 100);
});

test('a caller that proves no chat or terminal may look but not act, and shares no answers with others', async () => {
   const { run, closed } = setup();
   const { worker } = await run.run('worker.start', { task: 'a', requestId: '1' }, { chatId: 'lead' });
   for (const [command, options] of [
      ['worker.start', { task: 'b' }],
      ['worker.stop', { id: worker.id }],
      ['worker.start', { task: 'a', requestId: '1' }],
      ['send', { to: worker.id, text: 'x' }],
      ['check', {}],
      ['inbox', {}],
      ['worktree.rm', { id: 'r::/idle' }],
      ['worktree.create', { name: 'x' }],
   ]) {
      await assert.rejects(run.run(command, options, { worktreeId: 'r::/idle' }), /cannot tell which chat or terminal/, command);
   }
   assert.deepEqual(closed, []);
   assert.match((await run.run('skills.get', { name: 'orchestration' }, {})).guide, /Flowie orchestration/);
   assert.equal((await run.run('worker.list', { all: true }, {})).length, 1);
   // The same request id from another chat is another request. VI: Cùng request id từ chat khác là yêu cầu khác.
   const again = await run.run('worker.start', { task: 'a', requestId: '1' }, { chatId: 'lead' });
   const other = await run.run('worker.start', { task: 'b', requestId: '1' }, { chatId: 'other-lead' });
   assert.equal(again.worker.id, worker.id);
   assert.notEqual(other.worker.id, worker.id);
});

test('flowie check marks mail read only once it says it printed it; a check that dies gives it back and wakes the chat', async () => {
   const { run, said } = setup({}, { ack: 60 });
   const { worker } = await run.run('worker.start', { task: 'a part' }, { chatId: 'lead' });
   const { chatId } = run.workers().find(({ id }) => id === worker.id);
   const lead = { chatId: 'lead' };
   const first = run.run('check', { wait: true }, lead);
   await run.run('send', { to: 'coordinator', text: 'One.' }, { chatId });
   const [one] = await first;
   assert.equal((await run.run('inbox', {}, lead))[0].read, false, 'given, not printed yet');
   assert.deepEqual(await run.run('check', {}, lead), [], 'not given twice meanwhile');
   // Only its own mail may be confirmed. VI: Chỉ xác nhận được thư của chính mình.
   await run.run('check.ack', { ids: one.id }, { chatId: 'other-lead' });
   assert.equal((await run.run('inbox', {}, lead))[0].read, false);
   await run.run('check.ack', { ids: one.id }, lead);
   assert.equal((await run.run('inbox', {}, lead))[0].read, true);
   await sleep(100);
   assert.equal(said.filter(({ chatId: to }) => to === 'lead').length, 0, 'read once');

   const second = run.run('check', { wait: true }, lead);
   await run.run('send', { to: 'coordinator', text: 'Two.' }, { chatId });
   await second;
   await until('the mail nobody printed reaches the chat', async () => said.some(({ chatId: to, text }) => to === 'lead' && /Two\./.test(text)));
   assert.equal((await run.run('inbox', {}, lead)).at(-1).read, true);
});

test('mail that could not reach a chat is given to it when it opens, but never to a worker that has ended', async () => {
   const { run, open, said } = setup();
   const { worker } = await run.run('worker.start', { task: 'a part' }, { chatId: 'lead' });
   const { chatId } = run.workers().find(({ id }) => id === worker.id);
   open.delete('lead');
   await assert.rejects(run.run('send', { to: 'coordinator', text: 'While closed.' }, { chatId }), /not open/);
   open.add('lead');
   run.chatOpened('lead');
   await until('delivery', async () => said.some(({ chatId: to, text }) => to === 'lead' && /While closed\./.test(text)));
   run.chatOpened('lead');
   await sleep(20);
   assert.equal(said.filter(({ chatId: to }) => to === 'lead').length, 1, 'once');
   open.delete(chatId);
   run.chatClosed(chatId);
   const before = said.length;
   open.add(chatId);
   run.chatOpened(chatId);
   assert.equal(said.length, before);
});

test("mail the agent's session already holds is pointed to, not repeated; unsure mail says it may be a repeat", async () => {
   const mail = ['seen', 'unsure', 'new'].map((fate, n) => ({ id: `m-${fate}`, from: 'w-x', fromName: 'x', to: 'chat:lead', type: 'done', text: `words of ${fate}`, at: n, read: false, wakes: true }));
   const { run, said, hooks } = setup({}, {}, { workers: [], mail, requests: {} });
   hooks.fates = { 'm-seen': 'seen', 'm-unsure': 'unsure' };
   run.chatOpened('lead');
   await until('delivery', async () => said.length === 1);
   assert.deepEqual(said[0].mails, ['m-seen', 'm-unsure', 'm-new']);
   assert.doesNotMatch(said[0].text, /words of seen/);
   assert.match(said[0].text, /already above in this conversation/);
   assert.match(said[0].text, /may have received this message before[\s\S]*words of unsure/);
   assert.equal(said[0].text.match(/may have received/g).length, 1);
   assert.match(said[0].text, /words of new/);
});

// A worker of `lead` with one request open. VI: Một worker của `lead` có một yêu cầu đang mở.
async function asking(modes, record = {}, pace = { ask: 20 }) {
   const all = setup(modes, pace);
   const { worker } = await all.run.run('worker.start', { task: 'a part' }, { chatId: 'lead' });
   const { chatId } = all.run.workers().find(({ id }) => id === worker.id);
   const request = { kind: 'approval', id: 'a:1', toolName: 'Bash', input: { command: 'pnpm test' }, state: 'pending', ...record };
   all.requests[request.id] = request;
   const settle = (change) => all.run.approvalChanged(chatId, (all.requests[request.id] = { ...all.requests[request.id], ...change }));
   all.run.approvalChanged(chatId, request);
   const mail = () => all.said.filter(({ chatId: to }) => to === 'lead');
   const given = { id: worker.id, request: request.id };
   return { ...all, chatId, settle, mail, given, id: worker.id };
}
const LEAD = { chatId: 'lead' };

test("a worker's request reaches its coordinator only when nobody answers it soon", async () => {
   const quick = await asking({}, {}, { ask: 60 });
   quick.settle({ state: 'allowed' });
   await sleep(120);
   assert.equal(quick.mail().length, 0);

   const slow = await asking({});
   await until('the mail', async () => slow.mail().length === 1);
   slow.settle({});
   await sleep(60);
   assert.equal(slow.mail().length, 1, 'told once');
   assert.match(slow.mail()[0].text, /\[approval\][\s\S]*permission to use Bash[\s\S]*pnpm test/);
   assert.match(slow.mail()[0].text, /Only the person can approve this/);
   assert.match(slow.mail()[0].text, new RegExp(`flowie worker deny ${slow.id} "a:1" --reason`));
});

test('approving a request takes the setting, and a plan or a coordinator in Plan always takes the person; refusing does not', async () => {
   const only = /Only the person can approve/;
   const off = await asking({});
   await assert.rejects(off.run.run('worker.approve', off.given, LEAD), only);
   await assert.rejects(off.run.run('worker.deny', off.given, { chatId: 'other-lead' }), /Only the coordinator/);
   await assert.rejects(off.run.run('worker.deny', off.given, {}), /cannot tell which chat or terminal/);
   assert.equal(off.answers.length, 0);
   await off.run.run('worker.deny', { ...off.given, reason: 'use vitest' }, LEAD);
   assert.deepEqual([off.answers[0].decision, off.answers[0].message], ['deny', 'Your coordinator refused this: use vitest']);
   await assert.rejects(off.run.run('worker.deny', off.given, LEAD), /no longer open/);

   for (const [modes, record] of [[{}, { toolName: 'ExitPlanMode', input: { plan: '1. Go' } }], [{ lead: 'plan' }, {}]]) {
      const one = await asking(modes, record);
      one.hooks.settings = { coordinatorApproves: true };
      await until('the mail', async () => one.mail().length === 1);
      assert.match(one.mail()[0].text, only);
      await assert.rejects(one.run.run('worker.approve', one.given, LEAD), only);
   }

   const on = await asking({});
   on.hooks.settings = { coordinatorApproves: true };
   await until('the mail', async () => on.mail().length === 1);
   assert.match(on.mail()[0].text, new RegExp(`flowie worker approve ${on.id} "a:1"`));
   await on.run.run('worker.approve', { ...on.given, decision: 'allow-session' }, LEAD);
   assert.equal(on.answers[0].decision, 'allow', 'once, never for the session');
   assert.equal(on.mail().length, 1, 'an answered request sends nothing more');
});

test('a question is answered with one --answer for each thing it asks', async () => {
   const input = { questions: [{ question: 'Which DB?', options: [{ label: 'Postgres' }, { label: 'SQLite' }] }, { question: 'Name?' }] };
   const one = await asking({}, { toolName: 'AskUserQuestion', input });
   one.hooks.settings = { coordinatorApproves: true };
   await until('the mail', async () => one.mail().length === 1);
   assert.match(one.mail()[0].text, /- Which DB\? \(Postgres \| SQLite\)\n- Name\?/);
   await assert.rejects(one.run.run('worker.approve', { ...one.given, answer: 'Postgres' }, LEAD), /asks 2 questions/);
   const { words, options } = cli.parse(['worker', 'approve', one.id, 'a:1', '--answer', 'Postgres', '--answer', 'shop']);
   const asked = cli.commandOf(words, options);
   await one.run.run(asked.command, asked.options, LEAD);
   assert.deepEqual(one.answers[0].answers, { 'Which DB?': 'Postgres', 'Name?': 'shop' });
});

test('a request that ends without an answer is reported with why, also after a restart', async () => {
   const one = await asking({});
   await until('the mail', async () => one.mail().length === 1);
   one.settle({ state: 'cancelled', reason: 'aborted' });
   await until('the reason', async () => one.mail().length === 2);
   assert.match(one.mail()[1].text, /\[approval_cancelled\][\s\S]*its turn was stopped \(aborted\)/);

   const before = await asking({});
   before.open.delete('lead');
   await until('kept', async () => JSON.parse(readFileSync(before.file, 'utf8')).mail.length === 1);
   const next = setup({}, {}, JSON.parse(readFileSync(before.file, 'utf8')));
   next.open.delete('lead');
   next.run.restored();
   await sleep(20);
   next.open.add('lead');
   next.run.chatOpened('lead');
   await until('told after the restart', async () => next.said.length === 1);
   assert.match(next.said[0].text, /Flowie restarted.*\(restarted\)/);
   assert.doesNotMatch(next.said[0].text, /permission to use Bash/, 'the request is gone, so its mail is too');
});

// ---- Mail between bots (DTD-1872). VI: Thư giữa các bot (DTD-1872).

// Bots with a Home Chat each, named after it: `ann` lives in the chat `ann-home`. `turn` runs one turn of a chat: it
// starts, `what` happens, and it ends with `reply` as the last words.
// VI: Các bot, mỗi bot một Home Chat đặt theo tên: `ann` ở chat `ann-home`. `turn` chạy một lượt của chat: bắt đầu, `what` xảy
// VI: ra, rồi xong với `reply` là lời cuối.
const named = (...names) =>
   names.map((name) => ({ id: `id-${name}`, name, folder: name.toLowerCase(), homeChatId: `${name.toLowerCase()}-home`, chats: [{ chatId: `${name.toLowerCase()}-home`, kind: 'home' }] }));
function bots(names = ['Ann', 'Ben', 'Cy'], pace = {}, seed) {
   const one = setup({}, { quiet: 20, wake: 40, ...pace }, seed);
   one.hooks.bots = named(...names);
   for (const { homeChatId } of one.hooks.bots) one.open.add(homeChatId);
   const at = (name) => ({ chatId: `${name}-home` });
   const state = (chatId, status, more) => one.run.chatChanged(chatId, { status, ...more });
   const turn = async (name, what = async () => {}, reply = '') => {
      const { chatId } = at(name);
      state(chatId, 'working');
      const result = await what();
      one.turns[chatId] = { reply, failed: false };
      state(chatId, 'idle');
      return result;
   };
   const owner = (name) => one.run.recordAdded(`${name}-home`, { kind: 'user', id: `u${Math.random()}`, text: 'hi', at: 1 });
   const send = (name, to, words, type = 'question') => one.run.run('send', { to: `bot:${to}`, type, text: words }, at(name));
   const reply = (name, id, words) => one.run.run('reply', { id, text: words }, at(name));
   const heard = (name) => one.said.filter(({ chatId }) => chatId === `${name}-home`);
   const saved = () => JSON.parse(readFileSync(one.file, 'utf8'));
   return { ...one, at, state, turn, owner, send, reply, heard, saved };
}
const rest = () => sleep(80);

test('a bot asks another in its Home Chat, and the answer comes back once to the chat that asked', async () => {
   const one = bots();
   one.hooks.bots[0].chats.push({ chatId: 'ann-side', kind: 'chat' });
   one.open.add('ann-side');
   const { request } = await one.run.run('send', { to: 'bot:ben', type: 'question', text: 'Is dev up?' }, { chatId: 'ann-side' });
   assert.equal(one.heard('ben').length, 1);
   const [asked] = one.heard('ben');
   assert.match(asked.text, /^Question from bot Ann:\n\nIs dev up\?/);
   assert.ok(asked.text.includes(`flowie reply --id ${request} --text`));
   assert.equal(asked.card.mail, 'question');
   await one.turn('ben', () => one.reply('ben', request, 'Yes, since 9.'), 'Answered.');
   await rest();
   const back = one.said.filter(({ chatId }) => chatId === 'ann-side');
   assert.equal(back.length, 1);
   assert.match(back[0].text, /^Answer from bot Ben:\n\nYes, since 9\.[\s\S]*You asked: Is dev up\?/);
   assert.equal(one.heard('ann').length, 0);
   assert.equal(one.saved().asked[0].status, 'answered');
   await assert.rejects(one.reply('ben', request, 'Again'), /already answered/);
});

test('a status between bots is kept and wakes nobody', async () => {
   const one = bots();
   await one.send('ann', 'Ben', 'Deployed.', 'status');
   assert.equal(one.said.length, 0);
   assert.match((await one.run.run('check', {}, one.at('ben')))[0].text, /^Deployed\.$/);
});

test('what bots may not send is refused in a sentence that says what to do', async () => {
   const one = bots();
   await assert.rejects(one.send('ann', 'Zed', 'x'), /no bot named Zed\. The other bots: Ben, Cy\./);
   await assert.rejects(one.send('ann', 'Ann', 'x'), /its own chat/);
   await assert.rejects(one.send('ann', 'Ben', 'x', 'done'), /question, handoff or status/);
   one.hooks.bots[1].active = false;
   await assert.rejects(one.send('ann', 'Ben', 'x'), /Ben is paused; ask your owner/);
   one.hooks.bots[1].active = true;
   one.hooks.bots[2].name = 'Ben';
   await assert.rejects(one.send('ann', 'Ben', 'x'), /2 bots are named Ben; give the id/);
   await one.send('ann', 'id-Cy', 'x');
   assert.equal(one.heard('cy').length, 1);
   await assert.rejects(one.run.run('send', { to: 'bot:Ben', text: 'x' }, LEAD), /Only a bot, or a worker a bot started/);
   for (const kind of ['look', 'tidy']) {
      one.hooks.bots[0].chats.push({ chatId: kind, kind });
      await assert.rejects(one.run.run('send', { to: 'bot:id-Cy', text: 'x' }, { chatId: kind }), /do not write to other bots/);
   }
   await assert.rejects(one.reply('ann', 'm-nothing', 'x'), /No such request/);
   one.hooks.settings = { enabled: false };
   await assert.rejects(one.send('ann', 'id-Cy', 'y'));
   assert.equal(one.said.length, 1, 'nothing refused was delivered');
});

test('the same words again in the same turn are the same request', async () => {
   const one = bots();
   await one.turn('ann', async () => {
      const first = await one.send('ann', 'Ben', 'Is dev up?');
      assert.equal((await one.send('ann', 'Ben', 'Is dev up?')).request, first.request);
      assert.notEqual((await one.send('ann', 'Ben', 'Is test up?')).request, first.request);
   });
   assert.equal(one.heard('ben').length, 2);
});

test("a worker's question counts for its bot and is answered to the worker, and it may not hand work off", async () => {
   const one = bots();
   const { worker } = await one.run.run('worker.start', { agent: 'claude', task: 'Build', name: 'w' }, one.at('ann'));
   const { chatId } = one.opened.at(-1);
   await assert.rejects(one.run.run('send', { to: 'bot:Ben', type: 'handoff', text: 'x' }, { chatId }), /ask your coordinator/);
   await assert.rejects(one.run.run('send', { to: 'bot:Ann', text: 'x' }, { chatId }), /--to coordinator/);
   const { request } = await one.run.run('send', { to: 'bot:Ben', text: 'Which port?' }, { chatId });
   assert.match(one.heard('ben')[0].text, /^Question from bot Ann \(worker w\):/);
   await one.reply('ben', request, '8080');
   assert.match(one.said.filter((said) => said.chatId === chatId).at(-1).text, /8080/, worker);
});

test('two bots asking each other stop after five requests, and the owner is told once', async () => {
   const one = bots();
   one.owner('ann');
   // Each asks back instead of answering. VI: Mỗi bên hỏi lại thay vì trả lời.
   for (let at = 0; at < 5; at += 1) await one.send(...(at % 2 ? ['ben', 'Ann'] : ['ann', 'Ben']), `ping ${at}`);
   assert.deepEqual(one.saved().asked.map(({ hops }) => hops), [1, 2, 3, 4, 5]);
   assert.equal(new Set(one.saved().asked.map(({ root }) => root)).size, 1);
   await assert.rejects(one.send('ben', 'Ann', 'ping 5'), /passed this on 5 times.*tell your owner/);
   await assert.rejects(one.send('ben', 'Cy', 'help'), /5 times/);
   assert.equal(one.hooks.told.length, 1);
   assert.equal(one.hooks.told[0].bot, 'Ben');
   // The count is Flowie's own and outlives a restart. VI: Số đếm là của Flowie và còn sau khi mở lại.
   const next = bots(undefined, {}, one.saved());
   await assert.rejects(next.send('ben', 'Cy', 'help'), /5 times/);
   next.owner('ben');
   await next.send('ben', 'Cy', 'help');
   assert.equal(next.saved().asked.at(-1).hops, 1);
});

test('an answer does not count, but what it leads to goes on from there', async () => {
   const one = bots();
   one.owner('ann');
   const { request } = await one.send('ann', 'Ben', 'one');
   const inner = await one.send('ben', 'Cy', 'two');
   await one.reply('cy', inner.request, 'ok');
   await one.reply('ben', request, 'ok');
   await one.send('ann', 'Cy', 'three');
   assert.deepEqual(one.saved().asked.map(({ hops }) => hops), [1, 2, 3]);
});

test('an automation made in a chain goes on with it, and one of its owner starts afresh', async () => {
   const one = bots();
   await one.send('ann', 'Ben', 'one');
   const chain = one.run.chainOf('ben-home');
   assert.equal(chain.hops, 1);
   one.run.recordAdded('ben-auto', { kind: 'bot', id: 'c1', event: 'automation', text: '', at: 1, chain });
   assert.equal(one.run.chainOf('ben-auto').hops, 1);
   one.run.recordAdded('ben-home', { kind: 'bot', id: 'c2', event: 'check', text: '', at: 1 });
   assert.equal(one.run.chainOf('ben-home').hops, 1);
   one.run.recordAdded('ben-home', { kind: 'bot', id: 'c3', event: 'automation', text: '', at: 1 });
   assert.equal(one.run.chainOf('ben-home'), undefined);
});

test('a request that gets no answer is reported once with the last words, and a late answer still arrives', async () => {
   const one = bots();
   const { request } = await one.send('ann', 'Ben', 'Is dev up?');
   await one.turn('ben', undefined, 'I am not sure.');
   await rest();
   assert.equal(one.heard('ann').length, 1);
   assert.match(one.heard('ann')[0].text, /^No answer from bot Ben:[\s\S]*its turn ended[\s\S]*I am not sure\./);
   await one.turn('ben');
   await rest();
   assert.equal(one.heard('ann').length, 1, 'told once');
   await one.reply('ben', request, 'It is up.');
   assert.match(one.heard('ann')[1].text, /It is up\./);
});

test('a failed turn, a pause and a removal each tell the asker why', async () => {
   const one = bots();
   await one.send('ann', 'Ben', 'one');
   one.state('ben-home', 'working');
   one.turns['ben-home'] = { reply: '', failed: true, error: 'usage limit' };
   one.state('ben-home', 'failed');
   await rest();
   assert.match(one.heard('ann')[0].text, /its turn failed \(usage limit\)/);
   await one.send('ann', 'Cy', 'two');
   one.run.botGone('id-Cy', 'paused');
   await rest();
   assert.match(one.heard('ann')[1].text, /its owner paused it/);
   await one.send('ann', 'Cy', 'three');
   one.run.botGone('id-Cy', 'removed');
   await rest();
   assert.match(one.heard('ann')[2].text, /its owner removed it/);
   await one.send('ann', 'Cy', 'four');
   one.run.botGone('id-Ann', 'removed');
   one.hooks.bots.shift();
   await assert.rejects(one.reply('cy', one.saved().asked.at(-1).id, 'x'), /is gone/);
   assert.equal(one.heard('ann').length, 3, 'a removed asker hears nothing');
});

test('a bot that waits on another bot, a worker or background work is not called silent', async () => {
   const one = bots();
   const { request } = await one.send('ann', 'Ben', 'one');
   const inner = await one.turn('ben', () => one.send('ben', 'Cy', 'two'));
   one.state('cy-home', 'working');
   await rest();
   assert.equal(one.heard('ann').length, 0);
   // Cy ends without a word: Ben hears it, says nothing either, and then Ann hears of Ben.
   // VI: Cy dừng không nói gì: Ben được báo, cũng im, rồi Ann được báo về Ben.
   one.state('cy-home', 'idle');
   await rest();
   assert.match(one.heard('ben').at(-1).text, /^No answer from bot Cy/);
   assert.equal(one.saved().asked.find(({ id }) => id === inner.request).status, 'unanswered');
   await one.turn('ben');
   await rest();
   assert.equal(one.heard('ann').length, 1);
   assert.equal(one.saved().asked.find(({ id }) => id === request).status, 'unanswered');

   await one.send('ann', 'Cy', 'three');
   one.state('cy-home', 'working');
   one.state('cy-home', 'idle', { background: [{ id: 'b', description: 'tests' }] });
   await rest();
   assert.equal(one.heard('ann').length, 1, 'background work is waited for');
   one.state('cy-home', 'idle');
   await rest();
   assert.equal(one.heard('ann').length, 2);

   await one.send('ann', 'Ben', 'four');
   await one.turn('ben', () => one.run.run('worker.start', { agent: 'claude', task: 'Build', name: 'w' }, one.at('ben')));
   const { chatId } = one.opened.at(-1);
   one.state(chatId, 'working');
   await rest();
   assert.equal(one.heard('ann').length, 2, 'a worker at work is waited for');
   one.run.chatClosed(chatId);
   await rest();
   assert.equal(one.heard('ann').length, 3);
});

test('bots that only wait for each other are told, not left waiting', async () => {
   const one = bots();
   await one.turn('ann', () => one.send('ann', 'Ben', 'one'));
   await one.turn('ben', () => one.send('ben', 'Ann', 'which one?'));
   await one.turn('ann');
   await rest();
   assert.match(one.heard('ben').at(-1).text, /^No answer from bot Ann/);
});

test('a request Stop drops from the queue is not lost, and is not delivered after it was given up', async () => {
   const one = bots();
   one.state('ben-home', 'working');
   one.hooks.queue = new Set(['ben-home']);
   await one.send('ann', 'Ben', 'one');
   await rest();
   assert.equal(one.heard('ann').length, 0);
   one.hooks.outcomes.shift()(false);
   one.hooks.queue = undefined;
   one.state('ben-home', 'idle');
   await rest();
   const given = one.heard('ben').length;
   if (given === 1) assert.match(one.heard('ann')[0].text, /did not answer/);
   await one.turn('ben');
   await one.turn('ben');
   await rest();
   assert.equal(one.heard('ann').length, 1);
   assert.equal(one.heard('ben').length, given);
});

test('a restart delivers a request that was waiting, and gives up one whose turn it cut off, once each', async () => {
   const one = bots();
   one.hooks.queue = new Set(['ben-home']);
   const waiting = await one.send('ann', 'Ben', 'not seen yet');
   one.hooks.queue = undefined;
   await one.send('ann', 'Cy', 'was at it');
   const next = bots(undefined, {}, one.saved());
   next.open.clear();
   next.open.add('ann-home');
   next.run.restored();
   await rest();
   assert.equal(next.heard('ben').length, 1);
   assert.match(next.heard('ben')[0].text, /not seen yet/);
   assert.ok(next.heard('ben')[0].text.includes(`flowie reply --id ${waiting.request}`));
   assert.equal(next.run.chainOf('ben-home').hops, 1);
   assert.equal(next.heard('ann').length, 1);
   assert.match(next.heard('ann')[0].text, /Cy did not answer: Flowie restarted/);
   await next.turn('ben', () => next.reply('ben', waiting.request, 'seen'));
   assert.match(next.heard('ann')[1].text, /seen/);
   const last = bots(undefined, {}, next.saved());
   last.run.restored();
   await rest();
   assert.equal(last.said.length, 0, 'nothing is repeated');
});

test('each request has a card in both chats and a state the app can read, with why nobody answered (DTD-1873)', async () => {
   const one = bots();
   const state = (id) => one.run.requests().find((request) => request.id === id);
   const cards = () => one.noted.filter(({ chatId }) => chatId === 'ann-home').map(({ card }) => card);
   const first = await one.send('ann', 'Ben', 'Is dev up?');
   assert.deepEqual(cards()[0].asked, { type: 'question', bot: 'id-Ben', name: 'Ben', text: 'Is dev up?', request: first.request });
   assert.deepEqual([cards()[0].kind, cards()[0].event, cards()[0].text], ['bot', 'asked', 'Asked Ben: Is dev up?']);
   const received = one.heard('ben')[0].card;
   assert.deepEqual([received.mail, received.request, received.bot], ['question', first.request, 'id-Ann']);
   assert.deepEqual([state(first.request).status, state(first.request).chat, state(first.request).toChat], ['open', 'ann-home', 'ben-home']);
   assert.equal(state(first.request).text, undefined, 'the words stay on the card');
   assert.ok(one.emitted.some(({ channel }) => channel === 'ai:bots:changed'));

   // The turn ends without an answer, which then comes late. VI: Lượt dừng mà không trả lời, rồi câu trả lời tới muộn.
   await one.turn('ben');
   await rest();
   assert.deepEqual([state(first.request).status, state(first.request).reason], ['unanswered', 'ended']);
   await one.reply('ben', first.request, 'Yes.');
   assert.deepEqual([state(first.request).status, state(first.request).reason], ['answered', undefined]);
   const answer = one.heard('ann').at(-1).card;
   assert.deepEqual([answer.mail, answer.request, answer.bot], ['reply', first.request, 'id-Ben']);

   // Handing over reads as such; the same words sent again make no second card, a status note none at all.
   // VI: Giao việc thì ghi đúng như vậy; gửi lại cùng lời không tạo thẻ thứ hai, thư status không tạo thẻ nào.
   const work = await one.send('ann', 'Cy', 'Take it', 'handoff');
   await one.send('ann', 'Cy', 'Take it', 'handoff');
   await one.send('ann', 'Cy', 'fyi', 'status');
   assert.equal(cards().length, 2);
   assert.equal(cards()[1].text, 'Handed work to Cy: Take it');
   one.run.botGone('id-Cy', 'paused');
   assert.deepEqual([state(work.request).status, state(work.request).reason], ['unanswered', 'paused']);

   // Refused: the asking chat shows why, the other bot hears nothing and no request is kept.
   // VI: Bị từ chối: chat đi hỏi hiện lý do, bot kia không nghe gì và không giữ yêu cầu nào.
   one.hooks.bots[1].active = false;
   const heard = one.heard('ben').length;
   const kept = one.run.requests().length;
   await assert.rejects(one.send('ann', 'Ben', 'again?'), /Ben is paused/);
   assert.deepEqual(cards().at(-1).asked, { type: 'question', bot: 'id-Ben', name: 'Ben', text: 'again?', refused: 'paused' });
   one.run.recordAdded('ann-home', { kind: 'bot', id: 'x', event: 'automation', text: '', at: 1, chain: { root: 'm-1', hops: 5 } });
   await assert.rejects(one.send('ann', 'Cy', 'a sixth'), /passed this on 5 times/);
   assert.equal(cards().at(-1).asked.refused, 'hops');
   assert.deepEqual([one.heard('ben').length, one.run.requests().length], [heard, kept]);
   // An item given by the owner is the owner's own word, so the count starts again. VI: Item do owner giao là lời của chính owner, nên đếm lại từ đầu.
   one.run.recordAdded('ann-home', { kind: 'bot', id: 'y', event: 'given', text: '', at: 1 });
   assert.equal(one.run.chainOf('ann-home'), undefined);
});

// ---- Workers that wait for others, and reports joined into one message (DTD-1969).
// VI: ---- Worker chờ worker khác, và báo cáo gộp thành một tin (DTD-1969).
const lead = { chatId: 'lead' };
// Workers here stay open, or their closing timer would outlive the test. VI: Worker ở đây luôn mở, nếu không bộ hẹn giờ đóng sẽ sống lâu hơn test.
const setupOpen = (seed) => {
   const made = setup({}, {}, seed);
   made.hooks.settings = { autoClose: false };
   return made;
};
const startOf = (run) => async (task, options = {}) => (await run.run('worker.start', { task, name: task, ...options }, lead)).worker;
const chatOf = (run, { id }) => run.workers().find((one) => one.id === id).chatId;
const doneBy = (run, worker, summary) => run.run('worker.done', { summary }, { chatId: chatOf(run, worker) });

test('--after gives a worker its task only when every worker it waits for said done, with their summaries', async () => {
   const { run, said, notified } = setupOpen();
   const start = startOf(run);
   const one = await start('one');
   const two = await start('two');
   const last = await start('last', { after: ['one', two.id] });
   assert.deepEqual(last.waitsFor, ['one', 'two']);
   const chatId = chatOf(run, last);
   assert.equal(notified.includes(chatId), false, 'nothing yet');
   await doneBy(run, one, 'branch-one');
   assert.equal(notified.includes(chatId), false, 'one of two');
   await doneBy(run, two, 'branch-two');
   await until('the last worker has its task', () => run.workers().find(({ id }) => id === last.id).after === undefined);
   const told = said.filter((one) => one.chatId === chatId);
   assert.equal(told.length, 1);
   assert.match(told[0].text, /Task:\nlast[\s\S]*branch-one[\s\S]*branch-two/);
   // One that waits for a worker already done starts at once. VI: Worker chờ một worker đã xong thì bắt đầu ngay.
   const late = await start('late', { after: 'one' });
   assert.equal(late.waitsFor, undefined);
   assert.match(said.at(-1).text, /branch-one/);
});

test('--after refuses a worker of someone else, one that ended without done and an unknown one, before anything is made', async () => {
   const { run, asked } = setupOpen();
   const start = startOf(run);
   const other = (await run.run('worker.start', { task: 'x' }, { chatId: 'other-lead' })).worker;
   const gone = await start('gone');
   await run.run('worker.stop', { id: gone.id }, lead);
   const made = asked.length;
   await assert.rejects(start('a', { after: other.id }), /only workers you started/);
   await assert.rejects(start('a', { after: gone.id }), /ended without saying it was done/);
   await assert.rejects(start('a', { after: 'nobody' }), /There is no worker nobody/);
   await assert.rejects(start('a', { agent: 'codex', noMcp: true }), /Claude Code only/);
   assert.equal(asked.length, made);
});

test('a worker whose wait can never end is reported once, and a message starts it with its task', async () => {
   const { run, said } = setupOpen();
   const start = startOf(run);
   const first = await start('first');
   const next = await start('next', { after: 'first' });
   await run.run('worker.stop', { id: first.id }, lead);
   await until('the blocked report', () => said.some(({ chatId, text }) => chatId === 'lead' && /\[blocked\]/.test(text)));
   assert.equal(said.filter(({ text }) => /\[blocked\]/.test(text)).length, 1);
   await run.run('send', { to: next.id, text: 'go on without it' }, lead);
   const told = said.filter(({ chatId }) => chatId === chatOf(run, next));
   assert.equal(told.length, 1);
   assert.match(told[0].text, /Task:\nnext[\s\S]*go on without it/);
   assert.equal(run.workers().find(({ id }) => id === next.id).after, undefined);
});

test('a hand-off gives a finished worker more work, which --after waits for, and a new worker beside it says so (DTD-1825)', async () => {
   const { run, notified } = setupOpen();
   const start = startOf(run);
   const one = await start('one');
   await doneBy(run, one, 'first part');
   const { worker, note } = await run.run('worker.start', { task: 'same place', worktree: one.worktreeId }, lead);
   assert.match(note, new RegExp(`${one.id}\\) already finished work`));
   assert.equal((await run.run('worker.start', { task: 'other agent', agent: 'codex', worktree: one.worktreeId }, lead)).note, undefined);
   await doneBy(run, worker, 'x');
   // Words alone change nothing; a hand-off is work again until the next done. VI: Chỉ nhắn thì không đổi gì; hand-off là việc mới tới lần xong kế tiếp.
   await run.run('send', { to: one.id, type: 'status', text: 'thanks' }, lead);
   assert.equal((await start('a', { after: one.id })).waitsFor, undefined);
   await run.run('send', { to: one.id, type: 'handoff', text: 'now the tests' }, lead);
   const next = await start('b', { after: one.id });
   assert.deepEqual(next.waitsFor, ['one']);
   assert.equal(notified.includes(chatOf(run, next)), false);
   await doneBy(run, one, 'tests too');
   await until('the next one has its task', () => notified.includes(chatOf(run, next)));
});

test('--join: three workers wake their coordinator once, with every report, and a question still comes at once', async () => {
   const { run, said } = setupOpen();
   const start = startOf(run);
   const workers = [await start('a', { join: true }), await start('b', { join: true }), await start('c', { join: true, after: 'b' })];
   const toLead = () => said.filter(({ chatId }) => chatId === 'lead');
   await doneBy(run, workers[0], 'result-a');
   await run.run('send', { to: 'coordinator', type: 'question', text: 'which?' }, { chatId: chatOf(run, workers[1]) });
   assert.equal(toLead().length, 1);
   // The turn that question opens does not take the held report. VI: Lượt do câu hỏi đó mở không lấy báo cáo đang giữ.
   run.chatChanged('lead', { status: 'working' });
   run.chatChanged('lead', { status: 'idle' });
   assert.equal(toLead().length, 1);
   await doneBy(run, workers[1], 'result-b');
   await until('the worker after b starts', () => said.some(({ chatId }) => chatId === chatOf(run, workers[2])));
   assert.equal(toLead().length, 1);
   await doneBy(run, workers[2], 'result-c');
   assert.equal(toLead().length, 2);
   assert.match(toLead()[1].text, /All 3 workers you joined have finished[\s\S]*result-a[\s\S]*result-b[\s\S]*result-c/);
   assert.equal((await run.run('inbox', {}, lead)).every(({ read }) => read), true);
});

test('stopping the last joined worker hands over the reports it held back', async () => {
   const { run, said } = setupOpen();
   const start = startOf(run);
   const done = await start('done', { join: true });
   const stuck = await start('stuck', { join: true });
   await doneBy(run, done, 'the result');
   assert.equal(said.some(({ chatId }) => chatId === 'lead'), false);
   await run.run('worker.stop', { id: stuck.id }, lead);
   await until('the held report', () => said.some(({ chatId, text }) => chatId === 'lead' && /the result/.test(text)));
});

test('after a restart a waiting worker still waits, and one whose wait ended meanwhile gets its task when its chat opens', async () => {
   const first = setupOpen();
   const start = startOf(first.run);
   const dep = await start('dep', { join: true });
   const next = await start('next', { after: 'dep' });
   const seed = JSON.parse(readFileSync(first.file, 'utf8'));
   const second = setupOpen(seed);
   second.run.restored();
   const chatId = chatOf(second.run, next);
   second.open.add(chatId);
   second.run.chatOpened(chatId);
   assert.deepEqual(second.said, []);
   seed.workers.find(({ id }) => id === dep.id).summary = 'dep-result';
   const third = setupOpen(seed);
   third.open.add(chatId);
   third.run.chatOpened(chatId);
   third.run.chatOpened(chatId);
   await until('the task after the restart', () => third.said.length);
   assert.equal(third.said.length, 1);
   assert.match(third.said[0].text, /Task:\nnext[\s\S]*dep-result/);
});

test('the CLI passes --after, --join and --no-mcp', () => {
   const { words, options } = cli.parse(['worker', 'start', '--task', 'x', '--after', 'a', '--after=b', '--join', '--no-mcp']);
   assert.deepEqual(cli.commandOf(words, options), { command: 'worker.start', options: { task: 'x', after: ['a', 'b'], join: true, noMcp: true } });
});

// Stopping and starting workers, without the app: `flowie worker stop` ends a worker whatever it is doing,
// removing a worktree ends the workers in it, and a worker takes its coordinator chat's permission mode
// (or --permission) instead of always asking.
// VI: Dừng và mở worker, không cần app: `flowie worker stop` kết thúc worker dù nó đang làm gì, xoá worktree thì
// VI: kết thúc các worker trong đó, và worker nhận chế độ quyền của chat điều phối (hoặc --permission) thay vì luôn hỏi.
import assert from 'node:assert/strict';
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
function setup(modes = {}) {
   const opened = [];
   const closed = [];
   const emitted = [];
   const asked = [];
   const open = new Set(['lead', 'other-lead']);
   const notified = [];
   const live = {};
   // Worktree ids the app lists, looked up exactly as the app's `worktree.show` does; `removed` and
   // `beforeRemove` stand for the app's `worktree.remove`, which asks the daemon to stop the worktree.
   // VI: Id worktree app liệt kê, tra chính xác như `worktree.show` của app; `removed` và `beforeRemove` đại diện cho
   // VI: `worktree.remove` của app, vốn nhờ daemon dừng worktree.
   const known = new Set(['r::/idle']);
   const removed = [];
   const hooks = { beforeRemove: () => {} };
   let failNotify = false;
   let made = 0;
   let run;
   const host = {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false }),
      ask: async (method, [given, ticket] = []) => {
         asked.push(method);
         if (method === 'worktree.show') {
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
      openChat: (chatId, worktreeId, agent, path, mode) => {
         open.add(chatId);
         opened.push({ chatId, worktreeId, mode });
      },
      message: async () => {},
      notify: async (chatId) => {
         if (failNotify || !open.has(chatId)) throw new Error('This chat is not open.');
         notified.push(chatId);
      },
      note() {},
      closeChat: (chatId) => {
         open.delete(chatId);
         closed.push(chatId);
      },
      chatAgent: (chatId) => (open.has(chatId) ? 'claude' : undefined),
      chatPermission: (chatId) => modes[chatId],
      typeInto() {},
      emit: (channel, value) => emitted.push({ channel, value }),
      liveIn: (worktreeId) => ({
         chats: [...open].filter((chatId) => opened.find((one) => one.chatId === chatId)?.worktreeId === worktreeId),
         ptys: live[worktreeId] ?? [],
      }),
   };
   const file = join(folder, `orchestration-${Math.random().toString(36).slice(2)}.json`);
   run = new orchestration.Orchestration(file, host, 60_000);
   return { run, opened, closed, emitted, asked, open, notified, live, removed, hooks, failing: (on) => (failNotify = on) };
}

test('a worker takes its coordinator chat mode, plan becomes default, and --permission may narrow it', async () => {
   const { run, opened } = setup({ full: 'bypassPermissions', planning: 'plan', asks: 'default' });
   await run.run('worker.start', { task: 'a' }, { chatId: 'full' });
   await run.run('worker.start', { task: 'b' }, { chatId: 'planning' });
   await run.run('worker.start', { task: 'c', permission: 'acceptEdits' }, { chatId: 'full' });
   await run.run('worker.start', { task: 'd', permission: 'plan' }, { chatId: 'asks' });
   await run.run('worker.start', { task: 'e' }, { ptyId: 'p1' });
   assert.deepEqual(
      opened.map(({ mode }) => mode),
      ['bypassPermissions', 'default', 'acceptEdits', 'plan', 'default']
   );
});

test('--permission never widens access: an Ask chat, a Plan chat, a terminal and the plain CLI are refused', async () => {
   const { run, asked } = setup({ asks: 'default', planning: 'plan' });
   const wider = /cannot have more access than its coordinator/;
   await assert.rejects(run.run('worker.start', { task: 'x', permission: 'bypassPermissions' }, { chatId: 'asks' }), wider);
   await assert.rejects(run.run('worker.start', { task: 'x', permission: 'acceptEdits' }, { chatId: 'planning' }), wider);
   await assert.rejects(run.run('worker.start', { task: 'x', permission: 'bypassPermissions' }, { ptyId: 'p1' }), wider);
   await assert.rejects(run.run('worker.start', { task: 'x', permission: 'bypassPermissions' }, {}), wider);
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
   await assert.rejects(run.run('worker.stop', { id: worker.id }, {}), notYours);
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
   await run.run('send', { to: worker.id, text: 'wake up' }, {});
   // Still ended, its chat closed, nothing delivered. VI: Vẫn ended, chat vẫn đóng, không giao gì.
   assert.equal(run.workers()[0].status, 'ended');
   assert.ok(!open.has(chatId));
   assert.equal(notified.length, before);
   assert.equal(emitted.filter(({ channel }) => channel === 'ai:orch:open').length, opens);
   const kept = await run.run('check', {}, { chatId });
   assert.deepEqual(kept.map(({ text }) => text), ['run rm -rf', 'wake up', 'wake up', 'wake up']);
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
   for (const caller of [{ chatId: 'other-lead' }, { ptyId: 'p1' }, {}]) {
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
   await run.run('worktree.rm', { id: 'r::/idle' }, {});
});

test('worktree rm takes only the exact id: another spelling of the same folder is refused before anything stops', async () => {
   const { run, asked, closed, open, removed } = setup();
   await run.run('worker.start', { task: 'mine' }, { chatId: 'lead' });
   const [mine] = run.workers();
   const spellings = [`${mine.worktreeId}/`, mine.worktreeId.toUpperCase(), mine.worktreeId.replaceAll('/', '\\')];
   for (const id of spellings) {
      for (const caller of [{ chatId: 'other-lead' }, {}]) {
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
   const first = run.run('worktree.rm', { id: 'r::/idle' }, {});
   const second = run.run('worktree.rm', { id: 'r::/idle' }, {});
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

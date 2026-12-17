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
   let failNotify = false;
   let made = 0;
   const host = {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false }),
      ask: async (method) => {
         asked.push(method);
         return { id: `r::/w${++made}`, name: `w${made}`, path: `/w${made}` };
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
   };
   const file = join(folder, `orchestration-${Math.random().toString(36).slice(2)}.json`);
   const run = new orchestration.Orchestration(file, host, 60_000);
   return { run, opened, closed, emitted, asked, open, notified, failing: (on) => (failNotify = on) };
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

test('the CLI passes the worker named after `worker stop`', () => {
   assert.deepEqual(cli.commandOf(['worker', 'stop', 'w-1234'], {}), { command: 'worker.stop', options: { id: 'w-1234' } });
});

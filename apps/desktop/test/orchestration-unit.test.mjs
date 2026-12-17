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

// An orchestration whose host records what it was asked to do. VI: Điều phối có host ghi lại những gì được yêu cầu.
function setup(modes = {}) {
   const opened = [];
   const closed = [];
   const emitted = [];
   let made = 0;
   const host = {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false }),
      ask: async () => ({ id: `r::/w${++made}`, name: `w${made}`, path: `/w${made}` }),
      openChat: (chatId, worktreeId, agent, path, mode) => opened.push({ chatId, worktreeId, mode }),
      message: async () => {},
      notify: async () => {},
      note() {},
      closeChat: (chatId) => closed.push(chatId),
      chatAgent: () => 'claude',
      chatPermission: (chatId) => modes[chatId],
      typeInto() {},
      emit: (channel, value) => emitted.push({ channel, value }),
   };
   const file = join(folder, `orchestration-${Math.random().toString(36).slice(2)}.json`);
   return { run: new orchestration.Orchestration(file, host, 60_000), opened, closed, emitted };
}

test('a worker takes its coordinator chat mode, but not plan, and --permission wins', async () => {
   const { run, opened } = setup({ full: 'bypassPermissions', planning: 'plan' });
   await run.run('worker.start', { task: 'a' }, { chatId: 'full' });
   await run.run('worker.start', { task: 'b' }, { chatId: 'planning' });
   await run.run('worker.start', { task: 'c', permission: 'acceptEdits' }, { chatId: 'full' });
   await run.run('worker.start', { task: 'd' }, { ptyId: 'p1' });
   assert.deepEqual(
      opened.map(({ mode }) => mode),
      ['bypassPermissions', undefined, 'acceptEdits', undefined]
   );
   await assert.rejects(run.run('worker.start', { task: 'e', permission: 'yolo' }, { chatId: 'full' }), /Unknown permission yolo/);
});

test('worker stop ends a running worker, closes its chat and its tab, by id or name', async () => {
   const { run, closed, emitted } = setup();
   const { worker } = await run.run('worker.start', { task: 'stuck', name: 'stuck' }, { chatId: 'lead' });
   const { worker: other } = await run.run('worker.start', { task: 'other', name: 'other' }, { chatId: 'lead' });
   const chatOf = (id) => run.workers().find((one) => one.id === id).chatId;
   assert.deepEqual(await run.run('worker.stop', { id: worker.id }, {}), { worker: worker.id, status: 'ended' });
   assert.deepEqual(closed, [chatOf(worker.id)]);
   assert.deepEqual(emitted.at(-1), { channel: 'ai:orch:close', value: { chatId: chatOf(worker.id) } });
   await run.run('worker.stop', { id: 'other' }, { chatId: 'lead' });
   assert.deepEqual(
      run.workers().map(({ status }) => status),
      ['ended', 'ended']
   );
   assert.equal(other.name, 'other');
   await assert.rejects(run.run('worker.stop', { id: 'w-nope' }, {}), /There is no worker w-nope/);
   await assert.rejects(run.run('worker.stop', {}, {}), /There is no worker/);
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

test('the CLI passes the worker named after `worker stop`', () => {
   assert.deepEqual(cli.commandOf(['worker', 'stop', 'w-1234'], {}), { command: 'worker.stop', options: { id: 'w-1234' } });
});

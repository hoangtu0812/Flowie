// A bot's workers, without the app (DTD-1735): which project a bot's worktree is made in (the worktree
// it ran in, then --parent, then the project attached to the bot, otherwise a clear error), a worktree
// kept hidden coming back for one worker only, and which workers the sidebar lists under a chat.
// VI: Worker của bot, không cần app (DTD-1735): bot tạo worktree trong dự án nào (worktree nơi lệnh chạy, rồi
// VI: --parent, rồi dự án gắn với bot, không có thì báo lỗi rõ), worktree giữ ẩn quay lại chỉ cho một worker,
// VI: và sidebar liệt kê worker nào dưới một chat.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let workspaces;
let orchestration;
let bots, tree;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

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
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-bot-workers-unit-')));
   workspaces = await bundle('src/ai/workspaces.ts', 'workspaces');
   orchestration = await bundle('src/ai/orchestration.ts', 'orchestration');
   bots = await bundle('src/ai-ui/bot-workers.ts', 'bot-workers');
   tree = await bundle('src/ai-ui/worker-tree.ts', 'worker-tree');
});
after(() => rm(folder, { recursive: true, force: true }));

const repos = [
   { id: 'r1', displayName: 'Flowie', path: '/code/flowie' },
   { id: 'r2', displayName: 'Other', path: '/code/other' },
];
const known = [
   { id: 'r1::/code/flowie', repoId: 'r1' },
   { id: 'r2::/code/other', repoId: 'r2' },
];

test('a command from a worktree makes its worktree in that project, before --parent or the bot project', () => {
   const repoId = workspaces.originRepo(known, repos, {
      from: 'r2::/code/other',
      parent: 'r1::/code/flowie',
      project: 'Flowie',
   });
   assert.equal(repoId, 'r2');
});

test('a bot command uses --parent when it names a worktree, even though the bot home is in no project', () => {
   const repoId = workspaces.originRepo(known, repos, {
      from: 'bot::alice',
      parent: 'r2::/code/other',
      project: 'Flowie',
   });
   assert.equal(repoId, 'r2');
});

test('a bot command without --parent uses the project attached to the bot, by name or folder', () => {
   const given = { from: 'bot::alice', parent: 'bot::alice' };
   assert.equal(workspaces.originRepo(known, repos, { ...given, project: 'flowie' }), 'r1');
   assert.equal(workspaces.originRepo(known, repos, { ...given, project: '/code/other' }), 'r2');
});

test('a bot command never picks one of two projects sharing the saved name, and prefers the exact spelling (DTD-1805)', () => {
   const given = { from: 'bot::alice', parent: 'bot::alice' };
   const twins = [
      { id: 'a', displayName: 'api', path: '/a/api' },
      { id: 'b', displayName: 'api', path: '/b/api' },
   ];
   assert.equal(workspaces.originRepo(known, twins, { ...given, project: 'api' }), undefined);
   assert.equal(workspaces.originRepo(known, twins, { ...given, project: '/b/api/' }), 'b');
   const cased = [
      { id: 'A', displayName: 'API', path: '/a/API' },
      { id: 'b', displayName: 'api', path: '/b/api' },
   ];
   assert.equal(workspaces.originRepo(known, cased, { ...given, project: 'api' }), 'b');
});

test('no project to be found is no repo, so the app can say how to fix it', () => {
   assert.equal(workspaces.originRepo(known, repos, { from: 'bot::alice', parent: 'bot::alice' }), undefined);
   assert.equal(workspaces.originRepo(known, repos, { from: 'bot::alice', project: 'Gone' }), undefined);
});

test('the orchestration tells the app where a bot command ran, what --parent named and the bot project', async () => {
   const asked = [];
   const host = {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false }),
      ask: async (method, args) => {
         asked.push({ method, args });
         return { id: 'r1::/code/flowie/w', name: 'w', path: '/code/flowie/w' };
      },
      projectOf: (id) => (id === 'bot::alice' ? 'Flowie' : undefined),
      openChat() {},
      message: async () => {},
      notify: async () => {},
      note() {},
      closeChat() {},
      chatAgent: () => 'claude',
      typeInto() {},
      emit() {},
   };
   const run = new orchestration.Orchestration(join(folder, 'orchestration.json'), host, 60_000);
   const caller = { chatId: 'c1', worktreeId: 'bot::alice' };
   await run.run('worktree.create', { name: 'one' }, caller);
   await run.run('worktree.create', { name: 'two', parent: 'r2::/code/other' }, caller);
   await run.run('worker.start', { task: 'do it', worktree: 'new-child' }, caller);
   await run.run('worker.start', { task: 'again', parent: 'r2::/code/other' }, caller);
   assert.deepEqual(
      asked.map(({ args: [one] }) => ({ from: one.from, parent: one.parent, project: one.project })),
      [
         { from: 'bot::alice', parent: 'bot::alice', project: 'Flowie' },
         { from: 'bot::alice', parent: 'r2::/code/other', project: 'Flowie' },
         { from: 'bot::alice', parent: 'bot::alice', project: 'Flowie' },
         { from: 'bot::alice', parent: 'r2::/code/other', project: 'Flowie' },
      ]
   );
});

test('a worktree kept hidden comes back alone, and the others stay hidden', async () => {
   const repoPath = join(folder, 'repo');
   git(folder, 'init', '-q', '-b', 'main', repoPath);
   git(repoPath, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'first');
   const one = join(folder, 'one');
   const two = join(folder, 'two');
   git(repoPath, 'worktree', 'add', '-q', '-b', 'one', one);
   git(repoPath, 'worktree', 'add', '-q', '-b', 'two', two);
   const state = {
      repos: [{ id: 'r', path: repoPath, displayName: 'repo', kind: 'git', hiddenWorktreePaths: [one, two] }],
      worktreeMeta: {},
      worktreeLineageById: {},
   };
   const store = { get: () => state, update: (change) => change(state) };
   const listed = new workspaces.Workspaces(store);
   const names = async () => (await listed.list())[0].worktrees.map(({ path }) => basename(path)).sort();
   assert.deepEqual(await names(), ['repo']);
   listed.reveal(`r::${one}`);
   assert.deepEqual(await names(), ['one', 'repo']);
   assert.deepEqual(state.repos[0].hiddenWorktreePaths, [two]);
   // A worktree that was not hidden is left as it is. VI: Worktree không bị ẩn thì giữ nguyên.
   listed.reveal(`r::${one}`);
   assert.deepEqual(state.repos[0].hiddenWorktreePaths, [two]);
});

test('the sidebar lists the workers a chat started that are working or just done', () => {
   const worker = (id, coordinator, status) => ({ id, coordinator, status });
   const all = [
      worker('a', 'chat:home', 'running'),
      worker('b', 'chat:home', 'settled'),
      worker('c', 'chat:home', 'ended'),
      worker('d', 'chat:home', 'destroyed'),
      worker('e', 'chat:other', 'running'),
      worker('f', 'pty:p1', 'running'),
   ];
   assert.deepEqual(tree.workersUnder(all, 'home').map(({ id }) => id), ['a', 'b']);
   assert.deepEqual(tree.workersUnder(all, 'other').map(({ id }) => id), ['e']);
   assert.deepEqual(tree.workersUnder(all, 'none'), []);
});

test("the Chats tab lists every worker a chat started, newest first, and search narrows chats and workers", () => {
   const worker = (id, coordinator, status, startedAt, task = '') => ({ id, name: `w-${id}`, task, coordinator, status, startedAt });
   const all = [
      worker('a', 'chat:home', 'ended', 1, 'Deploy dev'),
      worker('b', 'chat:home', 'running', 3),
      worker('c', 'chat:home', 'destroyed', 2),
      worker('d', 'chat:two', 'settled', 1, 'Review UI'),
      worker('e', 'pty:p1', 'running', 5),
   ];
   const chats = [
      { chatId: 'home', title: 'Home Chat', preview: 'Orca has no table' },
      { chatId: 'two', title: 'Chat' },
      { chatId: 'empty', title: 'Notes' },
   ];
   const ids = (groups) => groups.map(({ chat, workers }) => [chat.chatId, workers.map(({ id }) => id)]);
   assert.deepEqual(ids(bots.chatGroups(chats, all, '')), [
      ['home', ['b', 'c', 'a']],
      ['two', ['d']],
      ['empty', []],
   ]);
   // A chat matching by its preview keeps all its workers. VI: Chat khớp theo dòng xem trước giữ mọi worker.
   assert.deepEqual(ids(bots.chatGroups(chats, all, 'orca')), [['home', ['b', 'c', 'a']]]);
   // A worker matching by name or task brings its chat with only the matching workers.
   // VI: Worker khớp theo tên hoặc task kéo theo chat của nó, chỉ với các worker khớp.
   assert.deepEqual(ids(bots.chatGroups(chats, all, ' DEPLOY ')), [['home', ['a']]]);
   assert.deepEqual(ids(bots.chatGroups(chats, all, 'w-d')), [['two', ['d']]]);
   assert.deepEqual(bots.chatGroups(chats, all, 'nothing'), []);
});

test('a worker runs to now while running, even with an old doneAt, and to doneAt once stopped', () => {
   const now = 100_000;
   // Mail woke a settled worker: it runs again with the doneAt of its first finish. VI: Thư đánh thức worker đã xong: nó chạy lại với doneAt của lần xong đầu.
   assert.equal(tree.ranFor({ status: 'running', startedAt: 10_000, doneAt: 20_000 }, now), 90_000);
   assert.equal(tree.ranFor({ status: 'running', startedAt: 10_000 }, now), 90_000);
   for (const status of ['settled', 'ended', 'destroyed']) {
      assert.equal(tree.ranFor({ status, startedAt: 10_000, doneAt: 25_000 }, now), 15_000, status);
      // Stopped without doneAt: no known end, so no time. VI: Dừng mà không có doneAt: không biết lúc kết thúc, nên không có thời gian.
      assert.equal(tree.ranFor({ status, startedAt: 10_000 }, now), undefined, status);
   }
});

test("an item's chips are the workers its bot's chats started with --item, and its timeline adds when they finished", () => {
   const worker = (id, coordinator, item, status, startedAt, doneAt, summary) => ({ id, name: id, coordinator, item, status, startedAt, doneAt, summary });
   const all = [
      worker('late', 'chat:home', 4, 'running', 30),
      worker('early', 'chat:old', 4, 'settled', 10, 25, 'Backlog review written'),
      worker('other-item', 'chat:home', 5, 'settled', 5, 6),
      worker('other-bot', 'chat:elsewhere', 4, 'settled', 5, 6),
      worker('no-item', 'chat:home', undefined, 'running', 1),
      // Mail woke it again: running with the doneAt of its first finish, so no finished card yet.
      // VI: Thư đánh thức lại: đang chạy với doneAt của lần xong đầu, nên chưa có thẻ xong.
      worker('woken', 'chat:home', 4, 'running', 12, 20),
      worker('gone', 'chat:home', 4, 'destroyed', 13),
   ];
   const linked = bots.itemWorkers(all, ['home', 'old'], 4);
   assert.deepEqual(linked.map(({ id }) => id), ['early', 'woken', 'gone', 'late']);
   const comments = [
      { at: 20, by: 'bot', text: 'Started.' },
      { at: 25, by: 'owner', text: 'Thanks.' },
   ];
   assert.deepEqual(
      bots.itemTimeline(comments, linked).map(({ at, by, text, worker: one }) => [at, by, text, one?.id]),
      [
         [20, 'bot', 'Started.', undefined],
         [25, 'owner', 'Thanks.', undefined],
         [25, 'bot', 'Backlog review written', 'early'],
      ]
   );
});

test('worker start --item links the worker to an item of the calling bot and refuses any other number', async () => {
   const host = {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false }),
      ask: async () => ({ id: 'r1::/code/flowie/w', name: 'w', path: '/code/flowie/w' }),
      // Item 4 is Alice's, and Alice's chat is c1; the claimed worktree must not name another bot.
      // VI: Item 4 là của Alice, chat của Alice là c1; worktree tự khai không được chỉ bot khác.
      hasItem: (chatId, worktreeId, number) => chatId === 'c1' && (!worktreeId || worktreeId === 'bot::alice') && number === 4,
      openChat() {},
      message: async () => {},
      notify: async () => {},
      note() {},
      closeChat() {},
      chatAgent: () => 'claude',
      typeInto() {},
      emit() {},
   };
   const run = new orchestration.Orchestration(join(folder, 'orchestration-item.json'), host, 60_000);
   const alice = { chatId: 'c1', worktreeId: 'bot::alice' };
   await run.run('worker.start', { task: 'review', item: '4' }, alice);
   await run.run('worker.start', { task: 'plain' }, alice);
   // Bob's chat claiming Alice's worktree, a terminal or the plain CLI with Alice's worktree: all refused.
   // VI: Chat của Bob tự khai worktree của Alice, terminal hay CLI thường với worktree của Alice: đều bị từ chối.
   const spoofed = [
      ['4', { chatId: 'c2', worktreeId: 'bot::alice' }],
      ['4', { chatId: 'c2', worktreeId: 'bot::bob' }],
      ['4', { ptyId: 'p1', worktreeId: 'bot::alice' }],
      ['4', { worktreeId: 'bot::alice' }],
      ['4', { chatId: 'c1', worktreeId: 'bot::bob' }],
   ];
   for (const [item, caller] of [['5', alice], ['0', alice], ['four', alice], [true, alice], ...spoofed]) {
      await assert.rejects(run.run('worker.start', { task: 'x', item }, caller), /--item takes the number|cannot tell which chat/, String(item));
   }
   assert.deepEqual(run.workers().map(({ task, item }) => [task, item]), [['review', 4], ['plain', undefined]]);
});

test('an item given from bot to bot keeps the workers of every bot that had it (DTD-1873)', () => {
   const worker = (id, chat, item) => ({ id, coordinator: `chat:${chat}`, item, status: 'running', startedAt: Number(id.slice(1)) });
   const workers = [worker('w1', 'a', 7), worker('w2', 'b', 2), worker('w3', 'c', 1), worker('w4', 'b', 7)];
   const all = [
      { id: 'A', chats: [{ chatId: 'a' }], items: [{ number: 7 }] },
      { id: 'B', chats: [{ chatId: 'b' }], items: [{ number: 2, from: { botId: 'A', number: 7 } }] },
      { id: 'C', chats: [{ chatId: 'c' }], items: [{ number: 1, from: { botId: 'B', number: 2 } }] },
   ];
   const ids = (list) => bots.givenWorkers(workers, list, 'C', all[2].items[0]).map(({ id }) => id);
   assert.deepEqual(ids(all), ['w1', 'w2', 'w3']);
   assert.deepEqual(ids([all[0], all[2]]), ['w3'], 'a bot that was removed takes its part with it');
});

test('a worker started with --after waits for those that have not said done, by name', () => {
   const build = { id: 'w-1', name: 'build', status: 'running' };
   const schema = { id: 'w-2', name: 'schema', status: 'settled', summary: 'Done.' };
   const next = { id: 'w-3', name: 'next', status: 'running', after: ['w-1', 'w-2'] };
   assert.deepEqual(tree.waitsFor(next, [build, schema, next]), ['build']);
   assert.deepEqual(tree.waitsFor(next, [build, { ...schema, again: true }, next]), ['build', 'schema']);
   assert.deepEqual(tree.waitsFor({ ...next, status: 'ended' }, [build, schema]), []);
   assert.deepEqual(tree.waitsFor(build, [build, schema]), []);
});

// In the list a worker stands under the tab that gave it work, a worker's worker too; with that tab closed it stays in its own place.
// VI: Trong danh sách, worker nằm dưới tab đã giao việc cho nó, kể cả worker của worker; khi tab đó không mở thì worker ở lại chỗ cũ.
test('the list puts a live worker under the tab of its coordinator, and leaves it where it is without one', () => {
   const tabs = [
      { id: 't1', contentType: 'agent-session', chatId: 'main' },
      { id: 't2', contentType: 'agent-session', chatId: 'a' },
      { id: 't3', contentType: 'agent-session', chatId: 'b' },
      { id: 't4', contentType: 'terminal' },
      { id: 't5', contentType: 'agent-session', chatId: 'c' },
      { id: 't6', contentType: 'agent-session', chatId: 'd' },
      { id: 't7', contentType: 'bot', path: 'main' },
   ];
   const workers = [
      { id: 'w2', chatId: 'b', coordinator: 'chat:a', status: 'settled', startedAt: 2 },
      { id: 'w1', chatId: 'a', coordinator: 'chat:main', status: 'running', startedAt: 1 },
      { id: 'w3', chatId: 'c', coordinator: 'pty:p1', status: 'running', startedAt: 3 },
      { id: 'w4', chatId: 'd', coordinator: 'chat:closed', status: 'running', startedAt: 4 },
      { id: 'w5', chatId: 'gone', coordinator: 'chat:main', status: 'ended', startedAt: 5 },
   ];
   const { under, nested } = tree.nestedTabs(tabs, workers, { t4: 'p1' });
   assert.deepEqual(Object.fromEntries([...under].map(([id, kids]) => [id, kids.map(({ tab }) => tab.id)])), { t1: ['t2'], t2: ['t3'], t4: ['t5'] });
   assert.deepEqual([...nested].sort(), ['t2', 't3', 't5']);
   // A row with those under it folded away stands for one that waits, however deep. VI: Dòng đang thu gọn đại diện cho worker đang chờ, dù nằm sâu bao nhiêu.
   const waits = (id, waiting) => tree.waitsUnder(id, under, (tab) => (tab.id === waiting ? 'waiting' : 'done'));
   assert.deepEqual([waits('t1', 't3'), waits('t1', 't2'), waits('t1', 't1'), waits('t3', 't2')], [true, true, false, false]);
   const order = (first) => tree.treeOf(workers, 'chat:main', first).map(({ worker, depth }) => [worker.id, depth]);
   assert.deepEqual(order(), [['w1', 0], ['w2', 1], ['w5', 0]]);
   assert.deepEqual(order(['w5']), [['w5', 0], ['w1', 0], ['w2', 1]], 'one that needs the person comes first');
   // Its own coordinator is closed, the one above it is not. VI: Coordinator của nó đã đóng, cái phía trên thì chưa.
   const closed = tree.nestedTabs(tabs.filter(({ id }) => id !== 't2'), workers, {});
   assert.deepEqual(closed.under.get('t1').map(({ tab }) => tab.id), ['t3']);
});

test('a worker has one state, and one that waits for a stopped worker is known to be stuck', () => {
   const [stopped, next] = [{ id: 'a', name: 'build', status: 'ended' }, { id: 'b', name: 'next', status: 'running', after: ['a'] }];
   assert.deepEqual(tree.stuckOn(next, [stopped, next]), ['build']);
   assert.deepEqual(tree.stuckOn(next, [{ ...stopped, status: 'running' }, next]), []);
   assert.deepEqual(tree.stuckOn(next, [{ ...stopped, summary: 'ok' }, next]), []);
   assert.equal(tree.ownWords({ said: { type: 'question', text: 'Which port?' } }), 'Which port?');
   assert.equal(tree.ownWords({ said: { type: 'turn_ended', text: 'The worker ended its turn without `flowie worker done`.' } }), undefined);
   assert.equal(tree.ownWords({ said: { type: 'turn_ended', text: 'The worker ended its turn.', own: 'Half way.' } }), 'Half way.');
   const state = (worker, live) => tree.workerState({ status: 'running', ...worker }, live, []);
   assert.equal(state({}, 'done'), 'inactive', 'a turn that ended is not a job done');
   assert.equal(state({ summary: 'ok' }, 'done'), 'done');
   assert.equal(state({ summary: 'ok', again: true }, 'done'), 'inactive');
   assert.equal(state({ summary: 'ok' }, 'blocked'), 'blocked');
   assert.equal(state({ said: { type: 'question' } }, 'done'), 'waiting');
   assert.equal(state({ status: 'ended' }), 'inactive');
});

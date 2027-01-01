// Workers, without the app: which project a worktree made by a command goes in (the worktree it ran in, then --parent), a
// worktree kept hidden coming back for one worker only, and how the app draws who works for whom (worker-tree.ts).
// VI: Worker, không cần app: worktree do lệnh tạo nằm trong dự án nào (worktree nơi lệnh chạy, rồi --parent), worktree giữ ẩn
// VI: quay lại chỉ cho một worker, và app vẽ ai làm cho ai (worker-tree.ts).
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
let tree;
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
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-worker-tree-unit-')));
   workspaces = await bundle('src/ai/workspaces.ts', 'workspaces');
   tree = await bundle('src/ai-ui/worker-tree.ts', 'worker-tree');
});
after(() => rm(folder, { recursive: true, force: true }));

const known = [
   { id: 'r1::/code/flowie', repoId: 'r1' },
   { id: 'r2::/code/other', repoId: 'r2' },
];

test('a command makes its worktree in the project it ran in, before the one --parent names, and in none it cannot tell', () => {
   const repo = (from, parent) => workspaces.originRepo(known, { from, parent });
   assert.equal(repo('r2::/code/other', 'r1::/code/flowie'), 'r2');
   assert.equal(repo('desk', 'r2::/code/other'), 'r2');
   assert.equal(repo('desk', 'desk'), undefined);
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

test('a worker started with --after waits for those that have not said done, by name', () => {
   const build = { id: 'w-1', name: 'build', status: 'running' };
   const schema = { id: 'w-2', name: 'schema', status: 'settled', summary: 'Done.' };
   const next = { id: 'w-3', name: 'next', status: 'running', after: ['w-1', 'w-2'] };
   assert.deepEqual(tree.waitsFor(next, [build, schema, next]), ['build']);
   assert.deepEqual(tree.waitsFor(next, [build, { ...schema, again: true }, next]), ['build', 'schema']);
   assert.deepEqual(tree.waitsFor({ ...next, status: 'ended' }, [build, schema]), []);
   assert.deepEqual(tree.waitsFor(build, [build, schema]), []);
   // Its worktree counts too, and one that could not be prepared leaves it stuck. VI: Worktree của nó cũng tính, và worktree chuẩn bị lỗi thì nó kẹt lại.
   assert.deepEqual(tree.waitsFor({ ...next, setup: 'running' }, [build, schema]), ['build', 'worktree setup']);
   assert.deepEqual(tree.stuckOn({ ...build, setup: 'running' }, [build]), []);
   assert.deepEqual(tree.stuckOn({ ...build, setup: 'failed' }, [build]), ['worktree setup']);
   assert.equal(tree.workerState({ ...build, setup: 'running' }, 'idle', []), 'inactive');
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

test('a desk says that work goes on before it says that work is done', () => {
   assert.equal(tree.loudest(['done', undefined, 'working']), 'working');
   assert.equal(tree.loudest(['done', 'working', 'failed']), 'failed');
   assert.equal(tree.loudest(['working', 'failed', 'waiting']), 'waiting');
   assert.deepEqual([tree.loudest([undefined, 'done']), tree.loudest([undefined])], ['done', undefined]);
});

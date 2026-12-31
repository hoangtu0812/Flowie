// Where a tab shows, apart from the worktree it works in (DTD-2195), and which tile gives way to a worker.
// VI: Một tab hiện ở đâu, tách khỏi worktree mà nó làm việc (DTD-2195), và ô nào nhường chỗ cho worker.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

function load(file) {
   const built = buildSync({ entryPoints: [fileURLToPath(new URL(`../src/ai-ui/${file}`, import.meta.url))], bundle: true, format: 'cjs', write: false }).outputFiles[0].text;
   const module = { exports: {} };
   new Function('module', 'exports', 'require', built)(module, module.exports, createRequire(import.meta.url));
   return module.exports;
}
const { deskFor, deskOf, isAway, landing, shownAt, stillShown, tabsByDesk } = load('desk-of.ts');
const { grid, leaves, showNear } = load('tiles.ts');
const { leadOf } = load('worker-tree.ts');

const tab = (id, worktreeId, more) => ({ id, worktreeId, contentType: 'agent-session', chatId: `chat-${id}`, ...more });
const lead = tab('lead', 'main');
const worker = tab('worker', 'side');
const git = tab('git', 'side', { contentType: 'git', chatId: undefined });
const tiles = (...ids) => ({ root: grid(ids), active: ids[0] });
const state = (more) => ({ activeWorktreeId: 'main', tabsByWorktree: { main: [lead], side: [worker] }, shownOn: {}, deskOfRepo: {}, tiles: { main: tiles('lead'), side: tiles('worker') }, activeTabByWorktree: { main: 'lead', side: 'worker' }, ...more });

test('with nothing shown elsewhere the desks are the worktrees themselves', () => {
   const now = state();
   assert.equal(tabsByDesk(now), now.tabsByWorktree);
   assert.equal(deskOf(now, worker), 'side');
});

test('a worker shown at another desk leaves its own, and works where it did', () => {
   const before = state();
   const now = { ...before, ...shownAt(before, [worker], 'main') };
   assert.deepEqual(tabsByDesk(now), { main: [lead, worker], side: [] });
   assert.equal(tabsByDesk(now), tabsByDesk({ ...now }), 'the same one while nothing changes');
   assert.equal(now.tabsByWorktree, before.tabsByWorktree);
   assert.equal(now.tiles.side, undefined, 'no tile is left behind');
   assert.equal(now.activeTabByWorktree.side, null);
   // With another tab at its desk, that one keeps its tile. VI: Còn tab khác ở bàn cũ thì tab đó giữ ô của mình.
   const two = state({ tabsByWorktree: { main: [lead], side: [worker, git] }, tiles: { side: tiles('worker', 'git') } });
   const after = shownAt(two, [worker], 'main');
   assert.deepEqual([leaves(after.tiles.side.root), after.activeTabByWorktree.side], [['git'], 'git']);
});

test('what is opened from a worker shows beside it', () => {
   const away = { ...state(), shownOn: { worker: 'main' } };
   assert.equal(landing(away, 'side'), 'main');
   assert.equal(landing({ ...away, activeWorktreeId: 'other' }, 'side'), 'main', 'also from a desk in between, as when an agent opens a page');
   assert.equal(landing({ ...away, activeWorktreeId: 'side' }, 'side'), 'side', 'the person is at that desk');
   assert.equal(landing({ ...away, activeWorktreeId: 'other', tabsByWorktree: { side: [worker, git] } }, 'side'), 'side', 'something is still at its own desk');
   assert.equal(landing(state(), 'side'), 'side');
   assert.equal(landing(state({ activeWorktreeId: null }), 'empty'), 'empty');
});

test('a desk of its own is kept, and coming home without asking for one is not', () => {
   const away = { ...state(), shownOn: { worker: 'main' } };
   assert.deepEqual(shownAt(away, [worker], 'side', true).shownOn, { worker: 'side' });
   assert.deepEqual(shownAt(away, [worker], 'side').shownOn, {});
   // The one that came last is last. VI: Tab tới sau cùng đứng cuối.
   assert.deepEqual(Object.keys(shownAt({ ...away, shownOn: { worker: 'main', git: 'main' } }, [worker], 'main').shownOn), ['git', 'worker']);
});

test('what is read back leaves out tabs and desks that are gone', () => {
   const tabsByWorktree = { side: [worker, git] };
   assert.deepEqual(stillShown({ tabsByWorktree, shownOn: { worker: 'main', git: 'gone', closed: 'main' } }, (id) => id === 'main'), { worker: 'main' });
});

// The worktrees of one repository at one desk, that of its main folder. VI: Các worktree của một repository ở chung một bàn, bàn của thư mục chính.
const [MAIN, SIDE, OTHER] = ['r1::C:\\app', 'r1::C:\\app side', 'r2::/home/me/lib'];
const [chat, branch, helper] = [tab('chat', MAIN), tab('branch', SIDE), tab('helper', OTHER)];
const project = (more) => state({ activeWorktreeId: MAIN, deskOfRepo: { r1: MAIN }, tabsByWorktree: { [MAIN]: [chat], [SIDE]: [branch], [OTHER]: [helper] }, tiles: { [MAIN]: tiles('chat', 'branch'), [OTHER]: tiles('helper') }, activeTabByWorktree: { [MAIN]: 'chat', [OTHER]: 'helper' }, ...more });

test('a shared desk has the tabs of every worktree of its repository, which work where they did', () => {
   const now = project();
   assert.deepEqual([MAIN, SIDE, 'r1::gone', OTHER, 'desk'].map((id) => deskFor(now, id)), [MAIN, MAIN, MAIN, OTHER, 'desk']);
   assert.deepEqual(tabsByDesk(now), { [MAIN]: [chat, branch], [SIDE]: [], [OTHER]: [helper] });
   assert.equal(tabsByDesk(now), tabsByDesk({ ...now }), 'the same one while nothing changes');
   assert.deepEqual(tabsByDesk({ ...now, deskOfRepo: {} }), now.tabsByWorktree, 'and made again when the desks change');
   assert.equal(isAway(now, branch), false, 'at home: another branch is not another desk');
   assert.equal(isAway({ ...now, shownOn: { helper: MAIN } }, helper), true);
});

test('what is opened for any worktree of the repository lands at the shared desk', () => {
   assert.equal(landing(project(), SIDE), MAIN);
   assert.equal(landing(project({ activeWorktreeId: OTHER }), SIDE), MAIN);
   assert.equal(landing(project({ activeWorktreeId: null, tabsByWorktree: {} }), SIDE), MAIN);
   assert.equal(landing(project({ activeWorktreeId: OTHER, shownOn: { branch: OTHER } }), SIDE), OTHER, 'its only tab is beside the chat in sight');
});

test('a tab leaves the shared desk and comes back to it, and a desk of its own is that one', () => {
   const before = project();
   const away = { ...before, ...shownAt(before, [branch], OTHER) };
   assert.deepEqual([away.shownOn, leaves(away.tiles[MAIN].root)], [{ branch: OTHER }, ['chat']]);
   assert.deepEqual(shownAt(away, [branch], MAIN).shownOn, {}, 'nothing to keep: it is home');
   assert.deepEqual(shownAt(away, [branch], MAIN, true).shownOn, { branch: MAIN });
});

const box = { left: 0, top: 0, width: 1400, height: 900 };
test('a worker comes beside the chat that gave it work, and never in its place', () => {
   const one = showNear(tiles('lead'), 'w1', 'lead', [], box);
   assert.deepEqual([leaves(one.root), one.active], [['lead', 'w1'], 'w1']);
   // The second takes its room from the first, so the chat stays as wide. VI: Worker thứ hai lấy chỗ của worker thứ nhất, nên chat giữ nguyên bề rộng.
   const two = showNear(one, 'w2', 'lead', ['w1'], box);
   assert.deepEqual(leaves(two.root), ['lead', 'w1', 'w2']);
   assert.equal(two.root.first.id, 'lead');
   const full = tiles('lead', 'a', 'b', 'w1', 'w2', 'c');
   assert.deepEqual(leaves(showNear(full, 'w3', 'lead', ['w1', 'w2'], box).root), ['lead', 'a', 'b', 'w1', 'w3', 'c'], 'the last worker to come');
   assert.deepEqual(leaves(showNear({ ...full, active: 'w1' }, 'w3', 'lead', ['w1', 'w2'], box).root), ['lead', 'a', 'b', 'w3', 'w2', 'c'], 'the worker in front');
   assert.deepEqual(leaves(showNear(full, 'w3', 'lead', [], box).root), ['lead', 'a', 'b', 'w1', 'w2', 'w3'], 'no worker yet: not the chat, though it is in front');
   assert.equal(showNear(full, 'w1', 'lead', ['w1'], box).active, 'w1');
   // Too low for two: the only other tile gives way, and a chat alone is still not covered. VI: Quá thấp cho hai ô: ô còn lại nhường chỗ, và chat đứng một mình vẫn không bị che.
   const low = { ...box, width: 640, height: 300 };
   assert.deepEqual(leaves(showNear(tiles('a', 'lead'), 'w1', 'lead', [], low).root), ['w1', 'lead']);
   assert.ok(leaves(showNear(tiles('lead'), 'w1', 'lead', [], { ...low, width: 300 }).root).includes('lead'));
});

test('the lead is the open tab at the top, for a worker that ended too', () => {
   const mid = tab('mid', 'side');
   const shell = tab('shell', 'main', { contentType: 'terminal', chatId: undefined });
   const workers = [
      { chatId: 'chat-mid', coordinator: 'chat:chat-lead', status: 'running' },
      { chatId: 'chat-low', coordinator: 'chat:chat-mid', status: 'ended' },
      { chatId: 'chat-other', coordinator: 'pty:p1', status: 'running' },
   ];
   assert.equal(leadOf('chat-low', [lead, mid], workers, {})?.id, 'lead');
   assert.equal(leadOf('chat-low', [mid], workers, {})?.id, 'mid');
   assert.equal(leadOf('chat-low', [], workers, {}), undefined);
   assert.equal(leadOf('chat-other', [shell], workers, { shell: 'p1' })?.id, 'shell');
   assert.equal(leadOf('chat-lead', [lead], workers, {}), undefined, 'nobody gave it work');
});

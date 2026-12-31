// Layouts saved with a desk for each worktree become one desk for each project (project-desks.ts).
// VI: Bố cục lưu theo kiểu mỗi worktree một bàn trở thành mỗi dự án một bàn (project-desks.ts).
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
const { desksOfRepos, forOlder, leftProject, projectsOf, roomOfDesk, toProjectDesks } = load('project-desks.ts');
const { deskOf, tabsByDesk, workedIn } = load('desk-of.ts');
const { grid, leaves } = load('tiles.ts');

const [MAIN, SIDE, GONE, LIB] = ['app::C:\\code\\app', 'app::C:\\code\\app-login', 'app::C:\\code\\app-deleted', 'lib::/home/me/lib'];
const deskOfRepo = desksOfRepos([{ id: 'app', path: 'C:\\code\\app' }, { id: 'lib', path: '/home/me/lib' }]);
const tab = (id, worktreeId, createdAt, contentType = 'agent-session') => ({ id, worktreeId, createdAt, contentType, label: id });
const tiles = (...ids) => ({ root: grid(ids), active: ids[0] });
const shown = (now, desk) => leaves(now.tiles[desk].root);
const ids = (tabs) => tabs.map(({ id }) => id).toSorted();
const every = ({ tabsByWorktree }) => ids(Object.values(tabsByWorktree).flat());
const saved = (more) => ({
   deskOfRepo,
   activeWorktreeId: SIDE,
   tabsByWorktree: { desk: [tab('note', 'desk', 1)], [MAIN]: [tab('chat', MAIN, 2), tab('git', MAIN, 3, 'git')], [SIDE]: [tab('login', SIDE, 4), tab('shell', SIDE, 5, 'terminal'), tab('put-away', SIDE, 6)], [GONE]: [tab('lost', GONE, 7)], [LIB]: [tab('helper', LIB, 8)] },
   shownOn: {},
   tiles: { desk: tiles('note'), [MAIN]: tiles('chat', 'git'), [SIDE]: tiles('shell', 'login'), [GONE]: tiles('lost') },
   activeTabByWorktree: { desk: 'note', [MAIN]: 'chat', [SIDE]: 'shell', [GONE]: 'lost' },
   ...more,
});

test('the desk in sight keeps its tiles, and the tabs of the others are open on the shelf', () => {
   const before = saved();
   const now = toProjectDesks(before);
   assert.equal(now.changed, true);
   assert.equal(now.activeWorktreeId, MAIN);
   assert.deepEqual(now.tiles[MAIN], before.tiles[SIDE], 'the same tiles, the same one in front');
   assert.equal(now.activeTabByWorktree[MAIN], 'shell');
   assert.deepEqual(Object.keys(now.tiles).toSorted(), [MAIN, 'desk'].toSorted());
   assert.deepEqual(ids(tabsByDesk(now)[MAIN]), ids([...before.tabsByWorktree[MAIN], ...before.tabsByWorktree[SIDE], ...before.tabsByWorktree[GONE]]), 'also those of a worktree that was deleted');
   for (const [worktreeId, tabs] of Object.entries(before.tabsByWorktree)) assert.deepEqual(now.tabsByWorktree[worktreeId], tabs, 'each works where it did');
});

test('from another project the tiles of the main folder stay, and without any those of the newest tab', () => {
   assert.deepEqual(shown(toProjectDesks(saved({ activeWorktreeId: LIB })), MAIN), ['chat', 'git']);
   const { [MAIN]: _main, ...rest } = saved().tiles;
   assert.deepEqual(shown(toProjectDesks(saved({ activeWorktreeId: null, tiles: rest })), MAIN), ['lost']);
   // Tiles whose tabs are all closed, or that are all empty, are nothing to keep. VI: Các ô mà mọi tab đã đóng, hoặc đều trống, thì không có gì để giữ.
   assert.deepEqual(shown(toProjectDesks(saved({ tiles: { ...saved().tiles, [SIDE]: tiles('empty:1') } })), MAIN), ['chat', 'git']);
   assert.deepEqual(shown(toProjectDesks(saved({ tiles: { ...saved().tiles, [SIDE]: tiles('closed') } })), MAIN), ['chat', 'git']);
});

test('a worker of the project is simply at home, and one of another project stays where it was shown', () => {
   const now = toProjectDesks(saved({ activeWorktreeId: MAIN, shownOn: { login: MAIN, helper: SIDE, shell: SIDE }, tiles: { [MAIN]: tiles('chat', 'login'), [SIDE]: tiles('helper') } }));
   assert.deepEqual(now.shownOn, { helper: MAIN, shell: MAIN }, 'the one sent to its own desk keeps that mark');
   assert.deepEqual(shown(now, MAIN), ['chat', 'login']);
   assert.deepEqual(tabsByDesk(now)[LIB], []);
   // Sent to its own desk by the person, in another project. VI: Người dùng đã đưa về bàn riêng, ở dự án khác.
   assert.deepEqual(toProjectDesks(saved({ shownOn: { helper: LIB } })).shownOn, { helper: LIB });
});

test('one tab of the team stays for a project, the one in a tile, and it is about the whole project', () => {
   const team = (id, worktreeId, at) => tab(id, worktreeId, at, 'flow');
   const before = saved();
   before.tabsByWorktree = { ...before.tabsByWorktree, [MAIN]: [team('t1', MAIN, 20)], [SIDE]: [...before.tabsByWorktree[SIDE], team('t2', SIDE, 10)], [LIB]: [team('t3', LIB, 5)] };
   before.tiles = { ...before.tiles, [SIDE]: tiles('login', 't2') };
   const now = toProjectDesks(before);
   assert.deepEqual(Object.values(now.tabsByWorktree).flat().filter(({ contentType }) => contentType === 'flow').map(({ id, worktreeId }) => [id, worktreeId]).toSorted(), [['t2', MAIN], ['t3', LIB]].toSorted());
   assert.deepEqual(shown(now, MAIN), ['login', 't2']);
   assert.deepEqual(every(now), every(before).filter((id) => id !== 't1'), 'no other tab is closed');
   // Both in tiles of the desk that stays: the tile of the one that goes closes up. VI: Cả hai đều nằm trong ô của bàn được giữ: ô của tab bị bỏ khép lại.
   const both = toProjectDesks({ ...before, shownOn: { t1: SIDE }, tiles: { [SIDE]: tiles('t2', 'login', 't1') } });
   assert.deepEqual([shown(both, MAIN), both.activeTabByWorktree[MAIN]], [['login', 't1'], 'login']);
});

test('done twice it changes nothing, and with nothing by worktree it does nothing', () => {
   const { changed: _changed, ...once } = toProjectDesks(saved({ shownOn: { helper: MAIN } }));
   assert.deepEqual(toProjectDesks(once, { again: true, marked: true }), { ...once, changed: false });
   const plain = saved({ activeWorktreeId: MAIN, tiles: { [MAIN]: tiles('chat') }, activeTabByWorktree: { [MAIN]: 'chat' } });
   assert.deepEqual(toProjectDesks(plain), { ...plain, changed: false });
   assert.equal(toProjectDesks({ ...saved(), deskOfRepo: {} }).changed, false, 'no repository is known');
});

test('an older version shows the same desk, and what it adds joins the project when this one is back', () => {
   const { changed: _changed, ...now } = toProjectDesks(saved({ shownOn: { helper: SIDE } }));
   // How 0.57.0 answers where a tab shows. VI: Cách bản 0.57.0 trả lời tab hiện ở đâu.
   const older = forOlder(now);
   const at0570 = (one) => older[one.id] ?? one.worktreeId;
   for (const [desk, tabs] of Object.entries(tabsByDesk(now))) for (const one of tabs) assert.equal(at0570(one), desk);
   assert.equal(Object.keys(older).at(-1), 'helper', 'the tab that came from elsewhere is still the last to come');
   // There a chat was opened in the branch, at the desk that version gives it. VI: Ở đó một chat được mở trong nhánh, tại bàn mà bản ấy dành cho nhánh.
   const added = tab('added', SIDE, 30);
   const back = toProjectDesks({ ...now, shownOn: older, activeWorktreeId: SIDE, tabsByWorktree: { ...now.tabsByWorktree, [SIDE]: [...now.tabsByWorktree[SIDE], added] }, tiles: { ...now.tiles, [SIDE]: tiles('added') }, activeTabByWorktree: { ...now.activeTabByWorktree, [SIDE]: 'added' } }, { again: true });
   assert.deepEqual(back.tiles, now.tiles, 'the desk as it was laid out');
   assert.deepEqual(back.shownOn, now.shownOn);
   assert.ok(tabsByDesk(back)[MAIN].includes(added));
   // It was only opened there, and nothing was added. VI: Bản đó chỉ được mở lên, không thêm gì.
   const { shownOn, changed } = toProjectDesks({ ...now, shownOn: older }, { again: true });
   assert.deepEqual([shownOn, changed], [now.shownOn, false]);
});

test('repositories go by one, and never in a circle or by one that is gone', () => {
   const repo = (id, project) => ({ id, path: `/${id}`, ...(project && { project }) });
   assert.deepEqual(desksOfRepos([repo('a'), repo('b', 'a'), repo('c', 'gone'), repo('d', 'd')]), { a: 'a::/a', b: 'a::/a', c: 'c::/c', d: 'd::/d' });
   assert.deepEqual(desksOfRepos([repo('a', 'b'), repo('b', 'a')]), { a: 'a::/a', b: 'b::/b' });
   assert.deepEqual(desksOfRepos([repo('a'), repo('b', 'a'), repo('c', 'b')]), { a: 'a::/a', b: 'a::/a', c: 'c::/c' });
   // Two projects become one: the desk in sight keeps its tiles. VI: Hai dự án thành một: bàn đang xem giữ các ô.
   const joined = toProjectDesks(saved({ activeWorktreeId: LIB, tiles: { ...saved().tiles, [LIB]: tiles('helper') }, deskOfRepo: { app: MAIN, lib: MAIN } }));
   assert.deepEqual([shown(joined, MAIN), joined.activeWorktreeId, every(joined)], [['helper'], MAIN, every(saved())]);
});

// Three repositories in one project, each with a tab in a tile and one on the shelf. VI: Ba repository trong một dự án, mỗi cái có một tab trong ô và một tab trong khay.
const repos = (...given) => given.map(([id, project]) => ({ id, path: `/${id}`, displayName: id, ...(project && { project }) }));
const together = () => {
   const deskOfRepo = desksOfRepos(repos(['a'], ['b', 'a'], ['c', 'a']));
   const of = (id) => [tab(`${id}1`, `${id}::/${id}`, 1), tab(`${id}2`, `${id}::/${id}`, 2)];
   return { deskOfRepo, activeWorktreeId: 'a::/a', tabsByWorktree: { 'a::/a': of('a'), 'b::/b': of('b'), 'c::/c': of('c'), 'x::/x': [tab('guest', 'x::/x', 3)] }, shownOn: { guest: 'a::/a' }, tiles: { 'a::/a': { root: grid(['a1', 'b1', 'c1', 'guest']), active: 'b1' } }, activeTabByWorktree: { 'a::/a': 'b1' } };
};

test('a repository taken out of a project takes the tiles of its own tabs along', () => {
   const before = together();
   const now = leftProject({ ...before, deskOfRepo: desksOfRepos(repos(['a'], ['b'], ['c', 'a'])) }, before.deskOfRepo);
   assert.deepEqual(shown(now, 'a::/a'), ['a1', 'c1', 'guest']);
   assert.deepEqual([shown(now, 'b::/b'), now.tiles['b::/b'].active, now.activeTabByWorktree['b::/b']], [['b1'], 'b1', 'b1']);
   assert.equal(now.activeWorktreeId, 'a::/a');
   assert.deepEqual(every(now), every(before));
});

test('the repository a project goes by can leave or be removed: the next one has the desk', () => {
   const before = together();
   const out = leftProject({ ...before, deskOfRepo: desksOfRepos(repos(['a'], ['b'], ['c', 'b'])) }, before.deskOfRepo);
   assert.deepEqual([shown(out, 'a::/a'), shown(out, 'b::/b')], [['a1', 'guest'], ['b1', 'c1']]);
   const removed = leftProject({ ...before, deskOfRepo: desksOfRepos(repos(['b'], ['c', 'b'])) }, before.deskOfRepo);
   assert.deepEqual(Object.keys(removed.tiles), ['b::/b']);
   assert.deepEqual([shown(removed, 'b::/b'), removed.activeWorktreeId, removed.shownOn], [['b1', 'c1', 'guest'], 'b::/b', { guest: 'b::/b' }]);
   assert.equal(leftProject(before, before.deskOfRepo), before, 'nothing changed');
});

test('a repository that joins a project brings its tabs, on the shelf', () => {
   const before = { ...together(), deskOfRepo: desksOfRepos(repos(['a'], ['b'], ['c'])), tiles: { 'a::/a': tiles('a1'), 'b::/b': tiles('b1') } };
   const deskOfRepo = desksOfRepos(repos(['a'], ['b', 'a'], ['c']));
   const now = toProjectDesks(leftProject({ ...before, deskOfRepo }, before.deskOfRepo), { again: true, marked: true });
   assert.deepEqual([shown(now, 'a::/a'), now.tiles['b::/b']], [['a1'], undefined]);
   assert.deepEqual(ids(tabsByDesk(now)['a::/a']), ['a1', 'a2', 'b1', 'b2', 'guest']);
});

test('projects are listed with the repository they go by first', () => {
   const listings = repos(['b', 'a'], ['c'], ['a'], ['lost', 'nowhere']).map((repo) => ({ repo, worktrees: [] }));
   assert.deepEqual(projectsOf(listings).map(({ id, name, repos: all }) => [id, name, all.map(({ repo }) => repo.id)]), [['a::/a', 'a', ['a', 'b']], ['c::/c', 'c', ['c']], ['lost::/lost', 'lost', ['lost']]]);
   assert.equal(projectsOf(listings), projectsOf(listings));
});

test('a tab that works elsewhere from now on stays where it shows', () => {
   const state = saved({ shownOn: { helper: MAIN, login: MAIN } });
   const at = (now, id, place) => [Object.entries(now.tabsByWorktree).filter(([, tabs]) => tabs.some((one) => one.id === id)).map(([key]) => key), deskOf({ ...state, ...now }, { id, worktreeId: place })];
   // In the project; into another project; back into the project it shows at; one the person sent to its own desk keeps that mark.
   // VI: Trong cùng dự án; sang dự án khác; trở lại dự án đang hiện nó; tab người dùng đã đưa về bàn của nó thì giữ dấu đó.
   assert.deepEqual(at(workedIn(state, 'chat', SIDE), 'chat', SIDE), [[SIDE], MAIN]);
   assert.deepEqual(workedIn(state, 'chat', SIDE).shownOn, state.shownOn);
   assert.deepEqual(at(workedIn(state, 'chat', LIB), 'chat', LIB), [[LIB], MAIN]);
   assert.deepEqual(at(workedIn(state, 'helper', SIDE), 'helper', SIDE), [[SIDE], MAIN]);
   assert.equal(workedIn(state, 'login', MAIN).shownOn.login, MAIN);
   assert.deepEqual(every(workedIn(state, 'chat', LIB)), every(state));
   assert.equal(workedIn(state, 'nothing', SIDE).tabsByWorktree, state.tabsByWorktree);
});

test('who a repository goes by is kept with it, also when the one it went by is removed', () => {
   const { Workspaces } = createRequire(import.meta.url)('../dist/ai/workspaces.js');
   const saved = { repos: repos(['a'], ['b'], ['c'], ['d']) };
   const workspaces = new Workspaces({ get: () => saved, update: (change) => void change(saved) });
   const now = () => saved.repos.map(({ id, project }) => (project ? `${id}>${project}` : id)).join(' ');
   const steps = [
      [() => workspaces.setProject('b', 'a'), 'a b>a c d'],
      // Named by one that goes by another itself, it goes by the same one. VI: Nêu một repository vốn đang theo repository khác thì theo đúng repository đó.
      [() => workspaces.setProject('c', 'b'), 'a b>a c>a d'],
      [() => workspaces.setProject('a', 'b'), 'a b>a c>a d'],
      [() => workspaces.setProject('a', 'd'), 'a>d b>d c>d d'],
      [() => workspaces.setProject('b'), 'a>d b c>d d'],
      [() => workspaces.setProject('d'), 'a b c>a d'],
      [() => workspaces.removeRepo('a'), 'b c d'],
      [() => workspaces.setProject('b'), 'b c d'],
   ];
   for (const [step, wanted] of steps) assert.equal((step(), now()), wanted);
   assert.throws(() => workspaces.setProject('b', 'nobody'));
});

test('what waits in the rooms an older daemon has for each worktree shows at the desk of the project', () => {
   const deskOf = (id) => ({ r: 'r::/main', other: 'other::/o' })[id.split('::')[0]] ?? id;
   const waits = (id, at) => ({ id, at, task: { title: id }, flow: 'f', worktreeId: 'x' });
   const rooms = [
      { desk: 'r::/main', most: 2, queue: [waits('a', 1), waits('c', 3)], done: [{ id: 'd1', endedAt: 5 }] },
      { desk: 'r::/side', most: 3, held: 'stopped', queue: [waits('b', 2)], done: [{ id: 'd2', endedAt: 9 }] },
      { desk: 'r::/empty', most: 1, held: 'broken', queue: [], done: [] },
      { desk: 'other::/o', most: 1, queue: [waits('z', 0)], done: [] },
   ];
   const all = roomOfDesk(rooms, 'r::/main', deskOf);
   assert.deepEqual([all.most, all.held, all.heldAt, all.queue.map(({ id, desk }) => [id, desk]), all.done.map(({ id }) => id)],
      [2, 'stopped', ['r::/side'], [['a', 'r::/main'], ['b', 'r::/side'], ['c', 'r::/main']], ['d2', 'd1']]);
   assert.deepEqual(roomOfDesk([], 'r::/main', deskOf), { most: 2, held: undefined, queue: [], done: [], rooms: [], heldAt: [] });
});

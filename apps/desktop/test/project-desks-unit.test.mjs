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
const { desksOfRepos, forOlder, toProjectDesks } = load('project-desks.ts');
const { tabsByDesk } = load('desk-of.ts');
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

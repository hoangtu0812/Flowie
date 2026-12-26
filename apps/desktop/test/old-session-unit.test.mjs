// What a session saved up to 0.39.0 becomes (old-session.ts). VI: Phiên lưu tới bản 0.39.0 trở thành gì (old-session.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const built = buildSync({ entryPoints: [fileURLToPath(new URL('../src/ai-ui/old-session.ts', import.meta.url))], bundle: true, format: 'cjs', write: false }).outputFiles[0].text;
const module = { exports: {} };
new Function('module', 'exports', built)(module, module.exports);
const { readSession } = module.exports;

const leaf = (id) => ({ type: 'leaf', id });
const split = (direction, first, second, ratio = 0.5) => ({ type: 'split', direction, first, second, ratio });
const leaves = (node) => (node.type === 'leaf' ? [node.id] : [...leaves(node.first), ...leaves(node.second)]);
const tabs = (worktreeId, ...ids) => ids.map((id, index) => ({ id, worktreeId, groupId: 'old', contentType: 'terminal', label: id, customLabel: null, createdAt: index }));
const group = (id, activeTabId) => ({ id, worktreeId: 'w', activeTabId, tabOrder: [] });
const old = (one) => ({ activeWorktreeId: 'w', pendingStartupByTabId: {}, ptyIdByTabId: { a: 'pty-a' }, ...one });
const inW = (ids, groups, layout, active) => old({ tabsByWorktree: { w: tabs('w', ...ids) }, groupsByWorktree: { w: groups }, layoutByWorktree: { w: layout }, activeGroupIdByWorktree: { w: active } });

test('each group becomes the tile of its tab in front, in the same place, and the newest others take the room left', () => {
   const session = inW(['a', 'b', 'c', 'd'], [group('g1', 'a'), group('g2', 'c')], split('vertical', leaf('g1'), leaf('g2'), 0.3), 'g2');
   const { tiles, activeTabByWorktree, tabsByWorktree, ptyIdByTabId, ...rest } = readSession(session, {});
   const { root, active } = tiles.w;
   assert.equal(active, 'c');
   assert.equal(activeTabByWorktree.w, 'c');
   assert.deepEqual([root.direction, root.ratio], ['vertical', 0.3]);
   assert.equal(leaves(root.first)[0], 'a');
   assert.ok(leaves(root.second).includes('c'));
   assert.deepEqual(leaves(root).toSorted(), ['a', 'b', 'c', 'd']);
   assert.deepEqual(tabsByWorktree, session.tabsByWorktree, 'the tabs are the same ones');
   assert.deepEqual(ptyIdByTabId, { a: 'pty-a' });
   assert.deepEqual(Object.keys(rest).toSorted(), ['activeWorktreeId', 'pendingStartupByTabId'], 'nothing is left of the groups');
});

test('at most six tiles: the others stay open, and the tab in front is never one of them', () => {
   const ids = Array.from({ length: 9 }, (_one, index) => `t${index}`);
   const { tiles, tabsByWorktree } = readSession(inW(ids, [group('g', 't0')], leaf('g'), 'g'), {});
   assert.deepEqual(leaves(tiles.w.root).toSorted(), ['t0', 't4', 't5', 't6', 't7', 't8']);
   assert.equal(tiles.w.active, 't0');
   assert.equal(tabsByWorktree.w.length, 9);
   // Three abreast at most, so the list keeps its place. VI: Nhiều nhất ba ô nằm ngang, để danh sách giữ được chỗ.
   const abreast = (node) => (node.type === 'leaf' ? 1 : node.direction === 'horizontal' ? abreast(node.first) + abreast(node.second) : Math.max(abreast(node.first), abreast(node.second)));
   for (const layout of [split('horizontal', leaf('g1'), leaf('g2')), split('horizontal', leaf('g1'), split('vertical', leaf('g2'), leaf('g3')))]) {
      const groups = [group('g1', 't0'), group('g2', 't1'), group('g3', 't2')].slice(0, leaves(layout).length);
      const three = readSession(inW(ids, groups, layout, 'g1'), {}).tiles.w.root;
      assert.ok(abreast(three) <= 3 && leaves(three).length > groups.length, JSON.stringify(three));
   }
   // Four groups abreast, as narrow as they come: three even tiles, and the rest on the shelf. VI: Bốn nhóm nằm ngang, hẹp tới đâu cũng vậy: ba ô đều nhau, phần còn lại vào khay.
   const four = readSession(inW(ids.slice(0, 4), ids.slice(0, 4).map((id) => group(`g-${id}`, id)), split('horizontal', leaf('g-t0'), split('horizontal', leaf('g-t1'), split('horizontal', leaf('g-t2'), leaf('g-t3'), 0.5), 0.3), 0.7), 'g-t3'), {});
   assert.equal(abreast(four.tiles.w.root), 3);
   assert.equal(four.tiles.w.active, 't3');
   assert.deepEqual([four.tiles.w.root.ratio, four.tiles.w.root.second.ratio].map((ratio) => ratio.toFixed(2)), ['0.33', '0.50']);
   assert.equal(four.tabsByWorktree.w.length, 4);
   // Eight groups side by side. VI: Tám nhóm nằm cạnh nhau.
   const layout = ids.slice(0, 8).reduce((node, id) => (node ? split('horizontal', node, leaf(`g-${id}`)) : leaf(`g-${id}`)), undefined);
   const many = readSession(inW(ids, ids.slice(0, 8).map((id) => group(`g-${id}`, id)), layout, 'g-t7'), {});
   assert.equal(abreast(many.tiles.w.root), 3);
   assert.equal(many.tiles.w.active, 't7');
   assert.ok(leaves(many.tiles.w.root).includes('t7'));
});

test('an empty group, a tab that is gone and a worktree with nothing open leave no tile behind', () => {
   const session = inW(['a'], [group('g1', null), group('g2', 'gone'), group('g3', 'a')], split('horizontal', leaf('g1'), split('vertical', leaf('g2'), leaf('g3'))), 'g1');
   assert.deepEqual(readSession(session, {}).tiles, { w: { root: leaf('a'), active: 'a' } });
   const { tiles, activeTabByWorktree } = readSession(inW([], [group('g', null)], leaf('g'), 'g'), {});
   assert.deepEqual([tiles, activeTabByWorktree], [{}, { w: null }]);
});

test('tiles the person already has stay, and the tab of the one in front is the tab in front', () => {
   const kept = { w: { root: split('horizontal', leaf('b'), leaf('empty:1')), active: 'b' } };
   const session = inW(['a', 'b'], [group('g', 'a')], leaf('g'), 'g');
   const { tiles, activeTabByWorktree } = readSession(session, kept);
   assert.equal(tiles.w, kept.w);
   assert.equal(activeTabByWorktree.w, 'b');
   assert.equal(readSession(session, { w: { ...kept.w, active: 'empty:1' } }).activeTabByWorktree.w, null);
});

test('a bot’s own terminals get no tiles, and the one it showed stays shown', () => {
   const id = 'bot::nunu';
   const session = old({ tabsByWorktree: { [id]: tabs(id, 'a', 'b') }, groupsByWorktree: { [id]: [group('g', 'b')] }, layoutByWorktree: { [id]: leaf('g') }, activeGroupIdByWorktree: { [id]: 'g' } });
   const { tiles, activeTabByWorktree } = readSession(session, {});
   assert.deepEqual([tiles, activeTabByWorktree], [{}, { [id]: 'b' }]);
});

test('a session of this version comes back as it is', () => {
   const session = old({ tabsByWorktree: { w: tabs('w', 'a') }, activeTabByWorktree: { w: 'a' } });
   assert.deepEqual(readSession(session, {}), { ...session, tiles: {} });
});

test('what is damaged is left out and every tab that can be read is still open', () => {
   const whole = () => inW(['a', 'b'], [group('g1', 'a'), group('g2', 'b')], split('horizontal', leaf('g1'), leaf('g2')), 'g2');
   const shown = (change) => {
      const session = JSON.parse(JSON.stringify(whole()));
      change(session);
      const { tiles, tabsByWorktree } = readSession(session, {});
      assert.ok(leaves(tiles.w.root).includes(tiles.w.active));
      return [leaves(tiles.w.root).toSorted().join(), (tabsByWorktree.w ?? []).map(({ id }) => id).join()];
   };
   // Half a tree, and trees that are none. VI: Nửa cái cây, và những thứ không phải cây.
   assert.deepEqual(shown((one) => delete one.layoutByWorktree.w.second), ['a,b', 'a,b']);
   assert.deepEqual(shown((one) => (one.layoutByWorktree.w.first = null)), ['a,b', 'a,b']);
   assert.deepEqual(shown((one) => (one.layoutByWorktree.w = { type: 'split' })), ['a,b', 'a,b']);
   assert.deepEqual(shown((one) => (one.layoutByWorktree = null)), ['a,b', 'a,b']);
   // Groups. VI: Các nhóm.
   assert.deepEqual(shown((one) => (one.groupsByWorktree.w[0] = null)), ['a,b', 'a,b']);
   assert.deepEqual(shown((one) => (one.groupsByWorktree.w = [null, 7])), ['a,b', 'a,b']);
   assert.deepEqual(shown((one) => (one.groupsByWorktree.w = null)), ['a,b', 'a,b']);
   assert.deepEqual(shown((one) => (one.activeGroupIdByWorktree = null)), ['a,b', 'a,b']);
   // Tabs. VI: Các tab.
   assert.deepEqual(shown((one) => (one.tabsByWorktree.w[0] = null)), ['b', 'b']);
   assert.deepEqual(shown((one) => delete one.tabsByWorktree.w[0].id), ['b', 'b']);
   assert.deepEqual(shown((one) => (one.tabsByWorktree.w[0] = { id: 'a', contentType: 'file' })), ['b', 'b']);
   assert.deepEqual(shown((one) => (one.tabsByWorktree.x = null)), ['a,b', 'a,b']);
   assert.deepEqual(shown((one) => (one.tabsByWorktree.x = [{ id: 'a', contentType: 'terminal' }])), ['a,b', 'a,b']);
   for (const nothing of [null, 'text', [], {}, { tabsByWorktree: null }, { groupsByWorktree: { w: [{}] } }]) {
      const read = readSession(nothing, {});
      assert.deepEqual([read.tiles, read.activeWorktreeId, read.ptyIdByTabId], [{}, null, {}]);
   }
});

test('a session with any one part broken never throws', () => {
   const paths = (value, at = []) => (value && typeof value === 'object' ? Object.entries(value).flatMap(([key, one]) => [[...at, key], ...paths(one, [...at, key])]) : []);
   const whole = old({
      tabsByWorktree: { w: tabs('w', 'a', 'b'), 'bot::n': tabs('bot::n', 'c') },
      groupsByWorktree: { w: [group('g1', 'a'), group('g2', 'b')], 'bot::n': [group('g3', 'c')] },
      layoutByWorktree: { w: split('horizontal', leaf('g1'), leaf('g2')) },
      activeGroupIdByWorktree: { w: 'g1' },
      activeTabByWorktree: { w: 'a' },
   });
   for (const path of paths(whole)) {
      for (const wrong of [null, undefined, 0, 'text', [], {}, [null]]) {
         const session = JSON.parse(JSON.stringify(whole));
         path.slice(0, -1).reduce((value, key) => value[key], session)[path.at(-1)] = wrong;
         assert.doesNotThrow(() => readSession(session, {}), `${path.join('.')} = ${JSON.stringify(wrong)}`);
      }
   }
});

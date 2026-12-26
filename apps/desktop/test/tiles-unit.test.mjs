// The layout of the tiles (DTD-2021). VI: Cách xếp các ô (DTD-2021).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const built = buildSync({ entryPoints: [fileURLToPath(new URL('../src/ai-ui/tiles.ts', import.meta.url))], bundle: true, format: 'cjs', write: false }).outputFiles[0].text;
const module = { exports: {} };
new Function('module', 'exports', 'require', built)(module, module.exports, createRequire(import.meta.url));
const { across, beside, dropAt, grid, leaves, MOST_TILES, moveLeaf, placed, renameLeaves, show, splitLeaf, without, withRatio } = module.exports;

const box = { left: 0, top: 0, width: 1208, height: 808 };
const isDocument = (id) => id.startsWith('doc');
const tiles = (...ids) => ({ root: grid(ids), active: ids[0] });

test('a grid fills the box and no tile lies over another', () => {
   for (let count = 1; count <= MOST_TILES; count++) {
      const { tiles: rects, seams } = placed(grid(Array.from({ length: count }, (_one, index) => `t${index}`)), box);
      assert.equal(rects.size, count);
      assert.equal(seams.length, count - 1);
      const all = [...rects.values()];
      for (const [index, a] of all.entries()) {
         assert.ok(a.left >= 0 && a.top >= 0 && a.left + a.width <= box.width && a.top + a.height <= box.height);
         for (const b of all.slice(index + 1)) {
            assert.ok(a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top, `${count} tiles`);
         }
      }
      const widths = all.map(({ width }) => width);
      if (count < 4) assert.ok(Math.max(...widths) - Math.min(...widths) <= 6, `even: ${widths}`);
   }
});

test('the widest row says how much room the tiles need', () => {
   assert.deepEqual([1, 2, 3, 4, 6].map((count) => across(grid(Array.from({ length: count }, (_one, index) => `t${index}`)))), [1, 2, 3, 2, 3]);
});

test('a tab already shown is only given the focus', () => {
   const before = tiles('a', 'b');
   const after = show(before, 'b', { isDocument, box });
   assert.equal(after.active, 'b');
   assert.equal(after.root, before.root);
});

test('a new tab splits the tile in front along its longer side until there are six, then takes its place', () => {
   let now = tiles('a');
   now = show(now, 'b', { isDocument, box });
   assert.equal(now.root.direction, 'horizontal');
   now = show(now, 'c', { isDocument, box });
   assert.equal(now.root.second.direction, 'vertical');
   for (const id of ['d', 'e', 'f']) now = show(now, id, { isDocument, box });
   assert.equal(leaves(now.root).length, 6);
   now = show(now, 'g', { isDocument, box });
   assert.equal(leaves(now.root).length, 6);
   assert.ok(!leaves(now.root).includes('f'));
});

test('a tile made by itself never needs more room abreast than there is', () => {
   const row = (first, second, ratio) => ({ type: 'split', direction: 'horizontal', first, second, ratio });
   const leaf = (id) => ({ type: 'leaf', id });
   const room = { left: 0, top: 0, width: 1000, height: 500 };
   // The front tile is the largest, and wide: cut in two it would be the fourth. VI: Ô ở trước là lớn nhất và rộng: cắt đôi nó thì thành ô thứ tư.
   const three = { root: row(leaf('a'), row(leaf('b'), leaf('c'), 0.5), 0.6), active: 'a' };
   const four = show(three, 'd', { isDocument, box: room });
   assert.deepEqual([across(four.root), leaves(four.root).length, four.active], [3, 4, 'd']);
   assert.equal(across(show(three, 'd', { isDocument, box: { ...room, width: 1300 } }).root), 4, 'where four fit');
   // Three flat ones: the tab takes the place of the front one. VI: Ba ô dẹt: tab chiếm chỗ của ô ở trước.
   assert.deepEqual(leaves(show(three, 'd', { isDocument, box: { ...room, height: 150 } }).root), ['d', 'b', 'c']);
});

test('an empty tile, the tile asked for and another document are filled before a new tile is made', () => {
   const empty = { root: splitLeaf(grid(['a']), 'a', 'vertical', 'empty:1'), active: 'empty:1' };
   assert.deepEqual(leaves(show(empty, 'b', { isDocument, box }).root), ['a', 'b']);
   assert.deepEqual(leaves(show(tiles('a', 'b', 'c'), 'd', { into: 'b', isDocument, box }).root), ['a', 'd', 'c']);
   assert.deepEqual(leaves(show(tiles('git', 'doc1'), 'doc2', { isDocument, box }).root), ['git', 'doc2']);
   assert.deepEqual(leaves(show({ ...tiles('git', 'doc1'), active: 'doc1' }, 'doc2', { isDocument, box }).root), ['git', 'doc1', 'doc2']);
});

test('a closed tab gives its room to its neighbour and the focus to a tile that is left', () => {
   const now = without({ ...tiles('a', 'b', 'c'), active: 'c', zoom: true }, new Set(['a', 'b']));
   assert.deepEqual(leaves(now.root), ['a', 'b']);
   assert.equal(now.active, 'b');
   assert.equal(now.zoom, undefined);
   assert.equal(without(tiles('a'), new Set()), undefined);
   const same = tiles('a', 'b');
   assert.equal(without(same, new Set(['a', 'b', 'hidden'])), same);
});

test('arrow keys go to the nearest tile on that side, and a seam moves only its own split', () => {
   const { tiles: rects } = placed(grid(['a', 'b', 'c', 'd', 'e', 'f']), box);
   assert.equal(beside(rects, 'a', 'ArrowRight'), 'b');
   assert.equal(beside(rects, 'b', 'ArrowDown'), 'e');
   assert.equal(beside(rects, 'f', 'ArrowLeft'), 'e');
   assert.equal(beside(rects, 'a', 'ArrowUp'), undefined);
   const moved = withRatio(grid(['a', 'b', 'c', 'd']), '1', 0.99);
   assert.equal(moved.ratio, 0.5);
   assert.equal(moved.second.ratio, 0.85);
   assert.equal(moved.first.ratio, 0.5);
});

test('a tile dropped on the middle of another changes places with it, on an edge it goes to that side', () => {
   const from = { ...tiles('a', 'b', 'c'), active: 'c' };
   const at = (now) => Object.fromEntries([...placed(now.root, box).tiles].map(([id, { left, top }]) => [id, [left, top]]));
   const swapped = moveLeaf(from, 'a', 'b', 'middle');
   assert.deepEqual([at(swapped).a, at(swapped).b, at(swapped).c], [at(from).b, at(from).a, at(from).c]);
   assert.equal(swapped.active, 'a');
   for (const [side, first] of [['left', 'a'], ['right', 'b'], ['top', 'a'], ['bottom', 'b']]) {
      const now = moveLeaf(from, 'a', 'b', side);
      assert.deepEqual(leaves(now.root).toSorted(), ['a', 'b', 'c'], side);
      const [index, other] = [side === 'left' || side === 'right' ? 0 : 1, side === 'left' || side === 'right' ? 1 : 0];
      assert.equal(at(now).a[other], at(now).b[other], `${side}: side by side`);
      assert.equal(at(now).a[index] < at(now).b[index], first === 'a', side);
   }
   assert.equal(moveLeaf(from, 'a', 'a', 'left'), from);
   assert.equal(moveLeaf(from, 'a', 'gone', 'left'), from);

   const rect = { left: 100, top: 100, width: 400, height: 200 };
   assert.deepEqual(['middle', 'left', 'right', 'top', 'bottom'], [[300, 200], [110, 200], [490, 200], [300, 110], [300, 290]].map(([x, y]) => dropAt(rect, x, y).side));
   assert.deepEqual(dropAt(rect, 490, 200).part, { left: 300, top: 100, width: 200, height: 200 });
});

test('a desk copied to another keeps the places of the tiles that have a name there', () => {
   const copy = renameLeaves(grid(['a', 'b', 'c', 'd']), (id) => ({ a: 'x', c: 'y', d: 'z' })[id]);
   assert.deepEqual(leaves(copy).toSorted(), ['x', 'y', 'z']);
   assert.equal(renameLeaves(grid(['a']), () => undefined), undefined);
});

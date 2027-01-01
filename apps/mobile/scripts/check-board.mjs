// Checks src/board.ts with Node's TypeScript stripping (Node 22.18+): where the tiles of a desk lie on a tablet, what gives way to the
// keyboard, which pages take all the room and what is read back from the device.
// VI: Kiểm tra src/board.ts bằng chế độ bỏ kiểu TypeScript của Node (Node 22.18+): các ô của bàn nằm ở đâu trên máy tính bảng, ô nào nhường chỗ cho
// VI: bàn phím, trang nào dùng hết chỗ và những gì được đọc lại từ thiết bị.
import assert from 'node:assert/strict';
import { barsOf, BESIDE_FROM, boxesOf, EVEN, fills, GAP, hasBeside, isColumn, isSide, isTablet, keptFrom, keptOf, LEAST_TILE, listIn, listWidth, newestKept, overKeyboard, PAD, sameTab, settled, sized, splitBy, tileAt, unshown } from '../src/board.ts';

assert.equal(isTablet({ width: 900, height: 411 }), false, 'a phone on its side is no tablet');
const tiles = [{ name: 'home' }, { name: 'session' }];
const withList = [{ name: 'home' }, { name: 'session' }, { name: 'changes' }, { name: 'diff' }];
assert.equal(isTablet({ width: 820, height: 1180 }) && !hasBeside({ width: 820, height: 1180 }, tiles, 1), true, 'upright the list is a drawer');
assert.equal([1, 2, 3, 4].every((count) => hasBeside({ width: 1180, height: 820 }, tiles, count) && hasBeside({ width: 1180, height: 820 }, withList, count)), true);
// The inner screen of a phone that folds, by the size of its letters and of its kind. VI: Màn trong của điện thoại gập, theo mức thu phóng và theo loại máy.
for (const [width, height] of [[932, 696], [816, 609], [832, 750], [970, 875]]) {
   assert.equal(hasBeside({ width, height }, tiles, 1) && hasBeside({ width, height }, tiles, 2), true, `${width} on its side: the list beside the tiles`);
   assert.equal(hasBeside({ width, height }, [...tiles, { name: 'room' }], 1), false, `${width}: the room of a PM has lists of its own`);
   assert.equal(hasBeside({ width, height }, withList, 1), false, `${width}: the list makes way for Git beside its diff`);
   assert.ok(width - 16 >= BESIDE_FROM, 'which then has room');
   assert.equal(hasBeside({ width: height, height: width }, tiles, 1), height >= 840, `${height} upright: a drawer unless as wide as before`);
}
// Both halves of a split fold use a phone's layout; only a real phone on its side puts the header in one row.
// VI: Cả hai nửa khi chia đôi màn hình máy gập dùng bố cục điện thoại; chỉ điện thoại thật nằm ngang mới dồn đầu trang vào một hàng.
for (const [width, height] of [[609, 400], [400, 609]]) assert.ok(!isSide({ width, height }) && !isTablet({ width, height }));
for (const [width, height] of [[640, 360], [740, 360], [915, 412]]) assert.ok(isSide({ width, height }));

// Three tiles or more, with two side by side: the list stays only while those keep the room for the keys of a terminal, as the tiles really lie.
// VI: Từ ba ô, có hai ô nằm cạnh nhau: danh sách chỉ ở lại khi hai ô đó còn đủ chỗ cho hàng phím terminal, tính theo cách các ô thật sự nằm.
for (const [width, height, stays] of [[932, 696, true], [816, 609, false], [832, 750, false], [970, 875, true]]) {
   for (const count of [3, 4]) {
      const narrowest = Math.min(...boxesOf(count, { width: width - listWidth({ width, height }) - 2 * PAD, height: height - 100 }, EVEN).map((box) => box.width));
      assert.equal(hasBeside({ width, height }, tiles, count), stays, `${width}, ${count} tiles`);
      assert.equal(narrowest >= LEAST_TILE, stays, `${width}: ${narrowest} each`);
   }
}
assert.deepEqual([[816, 609], [932, 696], [1024, 768], [820, 1180]].map(([width, height]) => listWidth({ width, height })), [340, 340, 360, 360]);
for (const size of [{ width: 416, height: 657 }, { width: 475, height: 751 }]) assert.equal(isTablet(size), false, 'the outer screen is a phone');
assert.equal(isTablet({ width: 725, height: 542 }) && !hasBeside({ width: 725, height: 542 }, tiles, 1), true, 'with everything drawn larger the list has no room beside');
// Part of an iPad on its side, as wide but higher, and one that is wider: as before. VI: Một phần của iPad nằm ngang, rộng bằng nhưng cao hơn, và máy rộng hơn: như trước.
assert.deepEqual([[795, 834], [748, 744], [981, 1024], [1024, 768]].map(([width, height]) => hasBeside({ width, height }, withList, 4)), [false, false, true, true]);

// The tiles and the gaps fill the room exactly and never lie over one another, however many and whichever way.
// VI: Các ô và khe hở lấp vừa khít chỗ và không bao giờ đè lên nhau, dù bao nhiêu ô và theo chiều nào.
for (const room of [{ width: 800, height: 760 }, { width: 800, height: 1000 }]) {
   for (const split of [EVEN, { x: 0.25, y: 0.75 }, { x: 0.61, y: 0.33 }]) {
      for (let count = 1; count <= 4; count += 1) {
         const boxes = boxesOf(count, room, split);
         assert.equal(boxes.length, count);
         const bars = barsOf(count, room, split).map(({ box }) => box);
         const area = (all) => all.reduce((sum, { width, height }) => sum + width * height, 0);
         assert.equal(area(boxes) + area(bars) - (count === 4 ? GAP * GAP : 0), room.width * room.height);
         for (const [index, one] of boxes.entries()) {
            assert.ok(one.left >= 0 && one.top >= 0 && one.left + one.width <= room.width && one.top + one.height <= room.height);
            assert.equal(tileAt(boxes, one.left + one.width / 2, one.top + one.height / 2), index);
         }
      }
   }
}
const room = { width: 800, height: 760 };
const three = boxesOf(3, room, EVEN);
assert.deepEqual([three[0].height, three[1].left, three[2].left], [760, 404, 404], 'a large tile beside two');
assert.equal(tileAt(three, 400, 10), undefined, 'the bar is no tile');

assert.deepEqual(splitBy(EVEN, 'x', 9999, room), { x: 0.75, y: 0.5 }, 'no tile is dragged away');
assert.ok(sized(3, 0, room, EVEN, 0.1).x > 0.5 && sized(3, 0, room, EVEN, 0.1).y === 0.5);
const larger = sized(3, 2, room, EVEN, 0.1);
assert.ok(larger.x < 0.5 && larger.y < 0.5, 'a tile in the corner grows both ways');
assert.deepEqual(sized(1, 0, room, EVEN, 0.1), EVEN);

// Typing in the lowest tile: it takes its column, the large one beside it stays. VI: Gõ ở ô dưới cùng: nó lấy cả cột, ô lớn bên cạnh giữ nguyên.
assert.deepEqual(overKeyboard(three, 2, room, 300), { box: { left: 404, width: 396, top: 0, height: 460 }, hidden: [1] });
assert.deepEqual(overKeyboard(three, 0, room, 300).hidden, []);

const host = { name: 'home', hostId: 'h' };
const chat = { name: 'session', hostId: 'h', worktreeId: 'w', tabId: 'c' };
const git = { name: 'changes', hostId: 'h', worktreeId: 'w' };
const diff = { name: 'diff', hostId: 'h', worktreeId: 'w', file: { path: 'a' }, staged: false };
assert.deepEqual([[host, chat], [host, git, diff], [host, chat, git], [host, { name: 'settings' }]].map(fills), [false, false, true, true]);
assert.deepEqual(settled([host, chat, git, diff]), [host, chat], 'a tile that is left shows its tab again');
assert.deepEqual(settled([host, git, diff]), [host, git, diff]);
assert.equal(listIn([host, chat, git, diff]), 2);
assert.equal(listIn([host, chat]), -1);
assert.equal(listIn([host, git, diff, { name: 'settings' }]), -1, 'Settings takes all the room');
const [checks, run, log] = ['tile', 'run', 'log'].map((name) => ({ name }));
assert.equal(listIn([host, checks, run]), 1, 'a run stands beside the list it was picked in');
assert.equal(listIn([host, checks, run, log]), 2, 'and a log beside its run');
assert.deepEqual(['pair', 'settings', 'task', 'home', 'session', 'changes', 'files', 'diff'].map((name) => isColumn({ name })), [true, true, true, false, false, false, false, false]);
assert.ok(['people-info', 'people-find', 'people-new', 'people-task'].every((name) => isColumn({ name })) && !['people', 'talk'].some((name) => isColumn({ name })), 'what is opened over a talk is one column; the talk keeps its own');
assert.equal(sameTab({ name: 'terminal', hostId: 'h', ptyId: 'p', title: 'a' }, { name: 'terminal', hostId: 'h', ptyId: 'p', title: 'b' }), true);
assert.equal(sameTab(chat, { ...chat, tabId: 'd' }), false);
assert.deepEqual([sameTab(chat, { ...chat, worktreeId: 'other' }), sameTab({ ...chat, tabId: undefined }, { ...chat, tabId: undefined, worktreeId: 'other' })], [true, false], 'a chat is the same one after it went to another branch');
assert.deepEqual([[host, { name: 'project' }], [host, chat, { name: 'new' }]].map(fills), [true, true]);
assert.deepEqual(settled([host, chat, { name: 'new' }]), [host, chat]);
assert.deepEqual(unshown([chat, git, { ...git }, { ...chat, tabId: 'd' }], [{ stack: [host, chat] }]), [git, { ...chat, tabId: 'd' }], 'no page fills two tiles');

assert.deepEqual(keptFrom({ a: { tabs: ['1', 2, null, '4', '5'], at: 9, split: { x: 'no', y: 7 }, used: 3 }, b: null, c: { tabs: [] } }), { a: { tabs: ['1', null, null, '4'], at: 3, split: { x: 0.5, y: 0.75 }, used: 3 } });
assert.deepEqual(keptFrom(null), {});
// A desk by project takes over the newest of the boards its worktrees had. VI: Bàn theo dự án nhận bố cục mới nhất trong các worktree của nó.
const olds = Object.fromEntries([['h:r::/a', 1], ['h:r::/b', 3], ['h:q::/c', 9], ['k:r::/a', 8]].map(([key, used]) => [key, { tabs: [key], at: 0, split: EVEN, used }]));
assert.equal(keptOf(olds, 'h', (id) => id.startsWith('r::')).tabs[0], 'h:r::/b');
assert.equal(keptOf(olds, 'h', (id) => id === 'none'), undefined);
const many = Object.fromEntries(Array.from({ length: 40 }, (_, used) => [String(used), { tabs: ['1'], at: 0, split: EVEN, used }]));
assert.deepEqual([Object.keys(newestKept(many)).length, '39' in newestKept(many), '9' in newestKept(many)], [30, true, false]);
console.log('board ok');

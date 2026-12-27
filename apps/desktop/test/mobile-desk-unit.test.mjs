// What the first screen of a phone is made of (DTD-2120), without the app: the last lines of a terminal, the folders that are gone, and
// the sessions of this computer with how each goes on.
// VI: Những gì làm nên màn đầu tiên của điện thoại (DTD-2120), không cần app: các dòng cuối của terminal, các thư mục đã mất, và các phiên của
// VI: máy cùng cách làm tiếp từng phiên.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { continueOf, GoneFolders, lastLines, phoneSaid, phoneSessions } = require('../dist/mobile/desk.js');

test('the last lines of a terminal are what its screen shows, without colours or lines written over', () => {
   assert.deepEqual(lastLines('one\r\ntwo\r\n\r\n$ '), ['one', 'two', '$']);
   assert.deepEqual(lastLines('\x1b]0;title\x07\x1b[32mok\x1b[0m 12 tests\r\n'), ['ok 12 tests']);
   assert.deepEqual(lastLines(' 10%\r 55%\r100%\r\ndone'), ['100%', 'done']);
   assert.deepEqual(lastLines('long line\rshort\x1b[K'), ['short']);
   assert.deepEqual(lastLines(Array.from({ length: 40 }, (_, n) => `line ${n}`).join('\r\n')), ['line 35', 'line 36', 'line 37', 'line 38', 'line 39']);
   // A cursor moved up writes over what was there, as a build's list of steps does. VI: Con trỏ đi lên thì ghi đè lên chữ cũ, như danh sách bước của một bản build.
   assert.deepEqual(lastLines('step a\r\nstep b\r\n\x1b[2A\x1b[Kdone a\r\n\x1b[Kdone b\r\n'), ['done a', 'done b']);
   // Windows draws a screen again from its corner. VI: Windows vẽ lại màn hình từ góc.
   assert.deepEqual(lastLines('old words\r\n\x1b[2J\x1b[HPS> dir\x1b[3;1Hfile.txt'), ['PS> dir', 'file.txt']);
   assert.deepEqual(lastLines(`${'x\r\n'.repeat(30)}\x1b[24;1Hlast\x1b[1;1Hfirst`, 24, 1), ['last']);
   assert.deepEqual(lastLines('$ vim\r\n\x1b[?1049h~\r\n~'), [], 'an editor took the screen');
   assert.deepEqual(lastLines('$ vim\r\n\x1b[?1049h~\x1b[?1049l$ '), ['$ vim', '~$']);
   assert.deepEqual(lastLines(''), []);
   assert.ok(lastLines('w'.repeat(5000))[0].length <= 200);
});

test('a deleted folder is gone, one whose drive is away is not, and one that comes back is there again', async () => {
   let changes = 0;
   const root = process.platform === 'win32' ? 'C:\\' : '/';
   const there = new Set([root, join(root, 'kept')]);
   const gone = new GoneFolders(() => changes++, async (path) => there.has(path));
   await gone.look([join(root, 'kept'), join(root, 'deleted')]);
   assert.deepEqual([gone.has(join(root, 'kept')), gone.has(join(root, 'deleted')), gone.has('never asked')], [false, true, false]);
   assert.equal(changes, 1);
   // Asked again within half a minute, the disk is left alone. VI: Hỏi lại trong nửa phút thì không đụng tới đĩa.
   there.add(join(root, 'deleted'));
   await gone.look([join(root, 'deleted')]);
   assert.equal(changes, 1);
   const away = new GoneFolders(() => changes++, async () => false);
   await away.look([join(root, 'on a drive that is away')]);
   assert.equal(away.has(join(root, 'on a drive that is away')), false);
   // A slow disk keeps nobody waiting. VI: Đĩa chậm không bắt ai chờ.
   const slow = new GoneFolders(() => {}, () => new Promise(() => {}));
   const from = Date.now();
   await slow.look(['/slow']);
   assert.ok(Date.now() - from < 2000);
});

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const session = (over) => ({ key: 'claude:s1', agent: 'claude', sessionId: 's1', title: 'Fix the VAT', lastText: 'Done.', cwd: 'D:\\work\\shop', updatedAt: NOW - HOUR, search: 'fix the vat done.', ...over });
const places = (over) => ({
   worktrees: [{ id: 'r::D:/work/shop', path: 'D:/work/shop', name: 'shop · main' }, { id: 'r::D:/work/shop-2', path: 'D:/work/shop-2', name: 'shop · two' }],
   oldRoot: 'C:\\Users\\someone\\.flowie\\bots',
   open: new Map(),
   chats: new Map(),
   ...over,
});
const go = (one, at = places()) => {
   const { how, live, place, chatId } = continueOf(one, at, NOW);
   return { how, live, place, chatId };
};

test('a session goes on as itself only from its own folder and only when nothing else may be writing it', () => {
   const shop = 'r::D:/work/shop';
   assert.deepEqual(go(session()), { how: 'same', live: false, place: shop, chatId: undefined });
   // Windows writes a folder in either case. VI: Windows viết tên thư mục hoa hay thường đều được.
   assert.equal(go(session({ cwd: 'd:/Work/Shop/' })).how, 'same');
   // A folder inside the worktree, or one Flowie does not know: Claude Code would not find the session there.
   // VI: Thư mục bên trong worktree, hoặc thư mục Flowie không biết: Claude Code sẽ không tìm thấy phiên ở đó.
   assert.deepEqual(go(session({ cwd: 'D:\\work\\shop\\api' })), { how: 'new', live: false, place: shop, chatId: undefined });
   assert.equal(go(session({ cwd: 'D:\\work\\shop-2' })).place, 'r::D:/work/shop-2');
   assert.deepEqual(go(session({ cwd: 'D:\\elsewhere' })), { how: 'new', live: false, place: 'desk', chatId: undefined });
   // Written a moment ago by something Flowie does not hold. VI: Vừa được ghi bởi thứ Flowie không giữ.
   const fresh = { updatedAt: NOW - 60_000 };
   assert.deepEqual(go(session(fresh)), { how: 'copy', live: true, place: shop, chatId: undefined });
   assert.equal(go(session({ ...fresh, agent: 'codex' })).how, 'new');
   // The chat Flowie saved for it comes back, also when that chat wrote it just now. VI: Chat Flowie đã lưu của nó trở lại, cả khi chính chat đó vừa ghi.
   const chats = new Map([['s1', { chatId: 'c1', worktreeId: 'r::D:/work/shop', at: NOW - 60_000 }]]);
   assert.deepEqual(go(session(fresh), places({ chats })), { how: 'same', live: false, place: shop, chatId: 'c1' });
   assert.equal(go(session({ updatedAt: NOW - 1000 }), places({ chats })).how, 'copy', 'a terminal went on with it after the chat closed');
   // Its worktree is gone, so it goes on in a new chat on the shared desk. VI: Worktree của nó đã mất nên làm tiếp trong chat mới trên bàn chung.
   assert.deepEqual(go(session(), places({ chats, worktrees: [] })), { how: 'new', live: false, place: 'desk', chatId: undefined });
});

test('a phone gets no path of this computer in the list of sessions, and knows which folders are not Flowie’s', () => {
   const all = [
      session(),
      session({ key: 'claude:s2', sessionId: 's2', cwd: 'E:\\private\\diary', title: 'Diary' }),
      session({ key: 'claude:s3', sessionId: 's3', cwd: 'C:\\Users\\someone\\.flowie\\bots\\nunu', title: 'An old bot chat' }),
   ];
   const open = new Map([['s1', { worktreeId: 'r::D:/work/shop', chatId: 'c1' }]]);
   const listed = phoneSessions(all, places({ open }), '');
   assert.deepEqual(listed.map(({ place, from, known }) => [place, from, known]), [['shop · main', 'outside', true], ['diary', 'outside', false], ['nunu', 'flowie', true]]);
   assert.deepEqual(listed[0].open, { worktreeId: 'r::D:/work/shop', chatId: 'c1' });
   assert.doesNotMatch(JSON.stringify(listed), /private|someone|cwd/);
   assert.deepEqual(phoneSessions(all, places(), 'vat FIX').length, 3, 'every one of these holds both words');
   assert.deepEqual(phoneSessions(all, places(), 'diary').map(({ title }) => title), ['Diary']);
   // With or without the accents, whichever side has them. VI: Có hay không có dấu, dù bên nào có dấu.
   const rounding = [session({ title: 'Làm tròn VAT', search: 'làm tròn vat đơn hàng' }), ...all];
   for (const query of ['lam tron', 'LÀM tròn', 'don hang', 'tron SHOP']) assert.deepEqual(phoneSessions(rounding, places(), query).map(({ title }) => title), ['Làm tròn VAT'], query);
   assert.deepEqual(phoneSaid([{ kind: 'user', id: '1', text: 'Hi' }, { kind: 'step', id: '2' }, { kind: 'text', id: '3', text: 'Hello' }]), [{ me: true, text: 'Hi' }, { me: false, text: 'Hello' }]);
});

test('worktrees learn their branch first, then each pull request on its own, and worktrees added mid-pass', async () => {
   const { WorktreePulls } = require('../dist/mobile/machine.js');
   let told = 0;
   const reads = [];
   let release;
   const slow = new Promise((done) => (release = done));
   const pulls = new WorktreePulls(
      () => told++,
      async (path) => {
         reads.push('branch ' + path);
         if (path === '/broken') throw new Error('not git');
         return 'claude/x';
      },
      async (path) => {
         reads.push('pr ' + path);
         if (path === '/slow') await slow;
         return { number: path === '/slow' ? 2 : 468, state: 'open' };
      }
   );
   assert.equal(pulls.get('r::/a'), undefined);
   pulls.update([{ id: 'r::/slow', path: '/slow' }, { id: 'r::/a', path: '/a' }, { id: 'r::/broken', path: '/broken' }]);
   await new Promise((done) => setTimeout(done, 20));
   // Branches are known before any pull request answers. VI: Nhánh được biết trước khi pull request nào trả lời.
   assert.deepEqual(pulls.get('r::/a'), { branch: 'claude/x', pr: undefined });
   assert.deepEqual(pulls.get('r::/broken'), { branch: undefined, pr: undefined });
   assert.equal(told, 1);
   // A worktree added while the slow repository waits gets its own pass afterwards. VI: Worktree thêm vào khi repository chậm đang chờ có lượt riêng sau đó.
   pulls.update([{ id: 'r::/slow', path: '/slow' }, { id: 'r::/a', path: '/a' }, { id: 'r::/new', path: '/new' }]);
   release();
   await new Promise((done) => setTimeout(done, 20));
   assert.deepEqual(pulls.get('r::/slow'), { branch: 'claude/x', pr: { number: 2, state: 'open' } });
   assert.deepEqual(pulls.get('r::/a'), { branch: 'claude/x', pr: { number: 468, state: 'open' } });
   assert.deepEqual(pulls.get('r::/new'), { branch: 'claude/x', pr: { number: 468, state: 'open' } });
   assert.ok(told >= 4);
   // Fresh worktrees are not asked again. VI: Worktree còn mới không bị hỏi lại.
   const before = reads.length;
   pulls.update([{ id: 'r::/a', path: '/a' }]);
   await new Promise((done) => setTimeout(done, 20));
   assert.equal(reads.length, before);
   // What a phone read itself counts at once, unless it is of another branch. VI: Điều điện thoại tự đọc được tính ngay, trừ khi là của nhánh khác.
   const heard = told;
   pulls.learn('r::/a', 'claude/x', { number: 468, state: 'open' });
   pulls.learn('r::/a', 'claude/y', { number: 9, state: 'open' });
   assert.equal(told, heard);
   pulls.learn('r::/a', 'claude/x', { number: 468, state: 'merged' });
   assert.deepEqual([told, pulls.get('r::/a').pr.state], [heard + 1, 'merged']);
});

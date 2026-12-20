// What the Home column shows without the app (DTD-1738, DTD-1776): a Waiting item's note, the item groups, a
// project's two letters and a next run written short.
// VI: Cột Home hiện gì mà không cần app (DTD-1738, DTD-1776): note của việc Waiting, các nhóm việc, hai chữ của dự
// VI: án và lần chạy tới viết ngắn.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let items;
let types;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-items-unit-'));
   const file = join(folder, 'bot-items.mjs');
   await build({ entryPoints: ['src/ai-ui/bot-items.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
   items = await import(pathToFileURL(file).href);
   const shared = join(folder, 'bot-types.mjs');
   await build({ entryPoints: ['src/ai/bot-types.ts'], bundle: true, format: 'esm', outfile: shared, logLevel: 'silent' });
   types = await import(pathToFileURL(shared).href);
});
after(() => rm(folder, { recursive: true, force: true }));

test('what a waiting item waits for is the first line of its note, without markdown marks', () => {
   assert.equal(items.waitingOn('PR #12 to be merged\nthen deploy'), 'PR #12 to be merged');
   assert.equal(items.waitingOn('\n\n- **CI** on `main`'), 'CI on main');
   assert.equal(items.waitingOn('> https://example.com/pull/7'), 'https://example.com/pull/7');
});

test('no note, or a note of blanks, says nothing; a long line is cut with an ellipsis', () => {
   assert.equal(items.waitingOn(undefined), '');
   assert.equal(items.waitingOn('  \n * \n'), '');
   const cut = items.waitingOn('a'.repeat(100), 20);
   assert.equal(cut.length, 20);
   assert.ok(cut.endsWith('…'));
});

// The Home column's groups, a project's two letters and a next run written short (DTD-1776).
// VI: Các nhóm của cột Home, hai chữ của dự án và lần chạy tới viết ngắn (DTD-1776).
test('items split into Needs you, open in order, and closed newest first by when they closed', () => {
   const item = (number, status, updatedAt, closedAt) => ({ number, status, updatedAt, closedAt });
   const { needsYou, open, closed } = items.partitionBotItems([
      item(1, 'done', 50, 10),
      item(2, 'needs_you', 1),
      item(3, 'waiting', 2),
      item(4, 'canceled', 30),
      item(5, 'planned', 3),
      item(6, 'done', 5, 40),
      item(7, 'working', 4),
   ]);
   assert.deepEqual(needsYou.map(({ number }) => number), [2]);
   assert.deepEqual(open.map(({ number }) => number), [3, 5, 7]);
   assert.deepEqual(closed.map(({ number }) => number), [6, 4, 1]);
});

test('a project tile takes the first letters of two words, or two letters of one word', () => {
   assert.equal(items.projectMonogram('AI-Platform'), 'AP');
   assert.equal(items.projectMonogram('acme-web'), 'AW');
   assert.equal(items.projectMonogram('Flowie'), 'FL');
   assert.equal(items.projectMonogram('  đội  vận hành '), 'ĐV');
   assert.equal(items.projectMonogram('x'), 'X');
   assert.equal(items.projectMonogram(' - '), '?');
});

test('a next run reads as the time today, the weekday this week, and the date further out', () => {
   const now = new Date(2026, 11, 17, 9).getTime(); // Thursday. VI: Thứ năm.
   assert.equal(items.shortSchedule(undefined, now), '');
   assert.equal(items.shortSchedule(new Date(2026, 11, 17, 12).getTime(), now), '12 PM');
   assert.equal(items.shortSchedule(new Date(2026, 11, 17, 15, 30).getTime(), now), '3:30 PM');
   assert.equal(items.shortSchedule(new Date(2026, 11, 18, 8).getTime(), now), 'Fri 8 AM');
   assert.equal(items.shortSchedule(new Date(2026, 11, 23, 8).getTime(), now), 'Wed 8 AM');
   assert.equal(items.shortSchedule(new Date(2026, 11, 24, 8).getTime(), now), 'Dec 24');
   assert.equal(items.shortSchedule(new Date(2026, 11, 16, 8).getTime(), now), 'Dec 16');
});

test("a link in an item opens a file of the bot's home only, made relative, never one out of it", () => {
   const home = 'C:\\Users\\tu\\.flowie\\bots\\nunu';
   assert.equal(items.botFileOf(home, 'SOUL.md'), 'SOUL.md');
   assert.equal(items.botFileOf(home, './memory/a.md#top'), 'memory/a.md');
   assert.equal(items.botFileOf(home, 'reports/backlog%20review.md'), 'reports/backlog review.md');
   // An absolute path inside the home, with either slash and any case, becomes relative.
   // VI: Đường dẫn tuyệt đối trong nhà, dấu gạch nào và hoa thường nào, đều thành tương đối.
   assert.equal(items.botFileOf(home, 'C:\\Users\\tu\\.flowie\\bots\\nunu\\memory\\a.md'), 'memory/a.md');
   assert.equal(items.botFileOf(home, 'c:/users/TU/.flowie/bots/nunu/SOUL.md'), 'SOUL.md');
   assert.equal(items.botFileOf('/home/tu/.flowie/bots/nunu', '/home/tu/.flowie/bots/nunu/SOUL.md'), 'SOUL.md');
   // Out of the home, another bot's home, a sibling with the same prefix, or not a file: nothing.
   // VI: Ngoài nhà, nhà bot khác, thư mục cạnh có cùng tiền tố, hay không phải file: không có gì.
   for (const href of [
      '../other/SOUL.md',
      'memory/../../other/SOUL.md',
      'C:\\Users\\tu\\.flowie\\bots\\other\\SOUL.md',
      'C:\\Users\\tu\\.flowie\\bots\\nunu-two\\SOUL.md',
      '/etc/passwd',
      'D:/SOUL.md',
      'mailto:tu@example.com',
      '%E0%A4%A',
      '',
      '.',
   ]) {
      assert.equal(items.botFileOf(home, href), undefined, href);
   }
   assert.equal(items.botFileOf('/home/tu/bots/nunu', '/home/tu/bots/nunu-two/a.md'), undefined);
});

test('a Needs you item lists its questions, and an older one written as ask and options is one question', () => {
   const questions = [{ text: 'A?', options: ['x'] }, { text: 'B?' }];
   assert.deepEqual(items.questionsOf({ ask: 'A?', options: ['x'], questions }), questions);
   assert.deepEqual(items.questionsOf({ ask: 'Deploy now?', options: ['Yes', 'Later'], recommended: 1 }), [
      { text: 'Deploy now?', options: ['Yes', 'Later'], recommended: 1 },
   ]);
   assert.deepEqual(items.questionsOf({ ask: 'Deploy now?', questions: [] }), [{ text: 'Deploy now?', options: undefined, recommended: undefined }]);
   assert.deepEqual(items.questionsOf({}), []);
});

test("a bot's saved project finds its repo by path in any slash and trailing slash, case only on Windows, or by a unique name (DTD-1805)", () => {
   const repos = [{ displayName: 'Flowie', path: 'C:/Users/Hoang Tu/Desktop/BSR/1. Source Code/Flowie' }, { displayName: 'acme', path: '/home/tu/acme' }];
   for (const saved of ['C:/Users/Hoang Tu/Desktop/BSR/1. Source Code/Flowie', 'c:\\users\\hoang tu\\desktop\\bsr\\1. source code\\flowie\\', 'flowie', ' Flowie ']) {
      assert.equal(types.boundRepo(repos, saved, true)?.displayName, 'Flowie', saved);
   }
   assert.equal(types.boundRepo(repos, 'C:\\Users\\Hoang Tu\\Desktop\\BSR\\1. Source Code\\Flowie\\', false)?.displayName, 'Flowie');
   assert.equal(types.boundRepo(repos, '/home/tu/acme/', false)?.displayName, 'acme');
   assert.equal(types.boundRepo(repos, 'D:/elsewhere/Flowie', true), undefined);
   assert.equal(types.boundRepo(repos, '', true), undefined);
   assert.equal(types.boundRepo(repos, undefined, true), undefined);
});

test('on a case-sensitive file system a saved path never lands on a checkout spelled differently (DTD-1805)', () => {
   const repos = [{ displayName: 'app', path: '/src/app' }];
   assert.equal(types.boundRepo(repos, '/src/App', false), undefined);
   assert.equal(types.boundRepo(repos, '/src/App', true)?.path, '/src/app');
});

test('an older bot\'s project name picks a repo only when exactly one has it, preferring the exact spelling (DTD-1805)', () => {
   const cased = [{ displayName: 'API', path: '/a/API' }, { displayName: 'api', path: '/b/api' }];
   assert.equal(types.boundRepo(cased, 'api', false)?.path, '/b/api');
   assert.equal(types.boundRepo([...cased].reverse(), 'api', false)?.path, '/b/api');
   assert.equal(types.boundRepo(cased, 'Api', false), 'ambiguous');
   const twins = [{ displayName: 'api', path: '/a/api' }, { displayName: 'api', path: '/b/api' }];
   assert.equal(types.boundRepo(twins, 'api', true), 'ambiguous');
   assert.equal(types.boundRepo([...twins].reverse(), 'api', true), 'ambiguous');
   assert.equal(types.boundRepo(twins, '/b/api', false)?.path, '/b/api');
   // Two checkouts with one name show their paths. VI: Hai checkout cùng tên hiện đường dẫn.
   assert.deepEqual(twins.map((repo) => items.repoLabel(twins, repo)), ['api (/a/api)', 'api (/b/api)']);
   assert.equal(items.repoLabel(cased, cased[0]), 'API');
});

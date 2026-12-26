import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mobileBots } from '../dist/mobile/bot-summary.js';
import { isBotImage, PROTOCOL_VERSION } from '../dist/mobile/protocol.js';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const bot = { id: 'demo', folder: 'inventory', name: 'Mochi', home: '/private/example', suggestions: [], chats: [], waiting: 1 };

test('mobile v1 projects only public picture data and works with absent pictures', () => {
   assert.equal(PROTOCOL_VERSION, 1);
   const [plain, current] = mobileBots([bot, { ...bot, pictureUrl: png, picture: { color: '#abcdef', mascot: 2, file: bot.home } }], []);
   assert.equal(plain.pictureUrl, undefined);
   assert.deepEqual(plain.picture, { mascot: 0, color: '#cfe3f7' });
   assert.equal(current.waiting, 1);
   assert.equal(current.pictureUrl, png);
   assert.deepEqual(current.picture, { color: '#abcdef', mascot: 2 });
   assert.ok(!JSON.stringify([plain, current]).includes(bot.home));
});

test('an image goes only to a phone that asks, and only once', () => {
   const bots = [{ ...bot, pictureUrl: png }];
   const [older] = mobileBots(bots);
   assert.equal(older.pictureUrl, undefined);
   assert.equal(older.pictureId, undefined);
   const [first] = mobileBots(bots, []);
   assert.equal(first.pictureUrl, png);
   const [again] = mobileBots(bots, [first.pictureId]);
   assert.equal(again.pictureUrl, undefined);
   assert.equal(again.pictureId, first.pictureId);
});

test('reject paths, network sources, large PNG dimensions and excess image data', () => {
   for (const value of [
      'file:///private/avatar.png',
      '/tmp/avatar.png',
      'https://example.org/avatar.png',
      png.slice(0, 46),
      png + 'A'.repeat(400000),
   ]) {
      assert.equal(isBotImage(value), false);
   }
   const data = Buffer.from(png.split(',')[1], 'base64');
   data.writeUInt32BE(513, 16);
   assert.equal(isBotImage('data:image/png;base64,' + data.toString('base64')), false);
   const pictureUrl = png.replace(/=+$/, '') + 'A'.repeat(300000);
   const list = mobileBots(Array.from({ length: 5 }, () => ({ ...bot, pictureUrl })), []);
   assert.equal(list.filter((x) => x.pictureUrl).length, 3);
});

test('a bot tells its mood: waiting first, then the running turn, then how its Home Chat ended', () => {
   const moodOf = (mood) => (chatId) => (assert.equal(chatId, 'home'), mood);
   const told = (counts, mood) => mobileBots([{ ...bot, homeChatId: 'home', needsYou: 0, waiting: 0, working: 0, ...counts }], [], moodOf(mood))[0].mood;
   assert.equal(told({ needsYou: 1 }, 'done'), 'waiting');
   assert.equal(told({ working: 1 }, 'thinking'), 'thinking');
   // Another chat of the bot runs while its Home Chat has ended. VI: Chat khác của bot đang chạy khi Home Chat đã xong.
   assert.equal(told({ working: 1 }, 'done'), 'working');
   for (const mood of ['done', 'failed', 'idle']) assert.equal(told({}, mood), mood);
});

test("a bot lists its open chats and their running workers, as Desktop's sidebar does", () => {
   const chats = [
      { chatId: 'home', title: 'Home', kind: 'home', createdAt: 1 },
      { chatId: 'talk', title: 'Fix login', kind: 'chat', createdAt: 2 },
      { chatId: 'old', title: 'Old', kind: 'chat', createdAt: 3, ended: true },
      { chatId: 'look', title: 'Look', kind: 'look', createdAt: 4 },
   ];
   const worker = { id: 'w1', name: 'api', agent: 'codex', worktreeId: 'repo::/x', chatId: 'wchat', coordinator: 'chat:home', status: 'running', startedAt: 5 };
   const workers = [worker, { ...worker, id: 'w2', status: 'ended' }, { ...worker, id: 'w3', chatId: 'w3chat', coordinator: 'chat:talk', status: 'settled', doneAt: 9 }];
   const [summary] = mobileBots([{ ...bot, homeChatId: 'home', agent: 'claude', chats }], [], () => 'working', workers);
   assert.deepEqual(summary.sessions, [
      { chatId: 'wchat', worktreeId: 'repo::/x', title: 'api', agent: 'codex', state: 'working', at: 5, worker: true },
      { chatId: 'talk', worktreeId: 'bot::inventory', title: 'Fix login', agent: 'claude', state: 'working', at: 2 },
      { chatId: 'w3chat', worktreeId: 'repo::/x', title: 'api', agent: 'codex', state: 'done', at: 9, worker: true },
   ]);
});

test('a bot sends its open items, its twenty latest closed ones, its automations and when it last looked', () => {
   const item = (number, status, at) => ({ number, title: `#${number}`, status, updatedAt: at, closedAt: status === 'done' ? at : undefined, comments: [] });
   const items = [item(1, 'needs_you', 5), ...Array.from({ length: 25 }, (_, index) => item(index + 2, 'done', index))];
   const automations = [{ id: 'a1', name: 'Morning', prompt: 'secret prompt', describe: { vi: 'Mỗi ngày', en: 'Every day at 08:00' }, enabled: true, nextRunAt: 7, runs: [], agent: 'codex', project: 'C:\\src\\web' }];
   const suggestions = [{ id: 's1', title: 'Fix', why: 'Because', link: 'https://dev.azure.com/x', ask: 'internal' }];
   const [summary] = mobileBots([{ ...bot, items, automations, suggestions, look: { lastRunAt: 3 } }], []);
   assert.equal(summary.items.length, 21);
   assert.deepEqual(summary.items[0], { number: 1, title: '#1', status: 'needs_you', at: 5 });
   assert.deepEqual(summary.items.slice(1, 3).map(({ number }) => number), [26, 25]);
   assert.deepEqual(summary.automations, [{ id: 'a1', name: 'Morning', describe: 'Every day at 08:00', describeVi: 'Mỗi ngày', enabled: true, nextRunAt: 7, lastRunAt: undefined, agent: 'codex', place: 'web' }]);
   assert.ok(!JSON.stringify(summary).includes('secret prompt'));
   assert.deepEqual(summary.suggestions, [{ id: 's1', title: 'Fix', why: 'Because', link: 'https://dev.azure.com/x' }]);
   assert.equal(summary.lookedAt, 3);
   // An older bot record without these fields still projects. VI: Bản ghi bot cũ không có các trường này vẫn chiếu được.
   const [plain] = mobileBots([bot], []);
   assert.deepEqual([plain.items, plain.automations, plain.lookedAt], [[], [], undefined]);
});

test('worktrees learn their branch first, then each pull request on its own, and worktrees added mid-pass', async () => {
   const { WorktreePulls } = await import('../dist/mobile/machine.js');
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
});

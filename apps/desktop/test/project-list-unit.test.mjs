// What the list by project works out (DTD-2401): the name of a branch, what a filter finds, which chats are put away as finished, which are at
// work in one place, and when a chat that was not opened came to rest.
// VI: Những gì danh sách theo dự án tính ra (DTD-2401): tên nhánh, bộ lọc tìm ra gì, chat nào được cất vì đã xong, chat nào đang làm cùng một chỗ, và
// VI: chat chưa mở đã nghỉ từ lúc nào.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const require = createRequire(import.meta.url);
function load(file) {
   const built = buildSync({ entryPoints: [fileURLToPath(new URL(`../src/${file}`, import.meta.url))], bundle: true, format: 'cjs', platform: 'node', write: false }).outputFiles[0].text;
   const module = { exports: {} };
   new Function('module', 'exports', 'require', built)(module, module.exports, createRequire(import.meta.url));
   return module.exports;
}
const { labelOf } = load('ai-ui/branch-label.ts');
const { crowded, DAY, isFinished, matches } = load('ai-ui/list-filter.ts');
const { isAtRest, restsOf } = load('ai/chat-rest.ts');

const tree = (repoId, path, more) => ({ id: `${repoId}::${path}`, repoId, path, name: path.split('/').pop(), branch: path.split('/').pop(), isMainWorktree: false, ...more });
const repo = (id, more) => ({ id, path: `/${id}`, displayName: id, ...more });
const listing = (one, ...trees) => ({ repo: one, worktrees: [tree(one.id, one.path, { branch: 'main', isMainWorktree: true }), ...trees] });

test('a branch is named alone in a project with one repository, and after its repository in one with more', () => {
   const one = [listing(repo('shop'), tree('shop', '/w/fees', { displayName: 'Fee table' }))];
   assert.deepEqual(labelOf(one, 'shop::/shop'), { text: 'main', branch: 'main', repo: undefined, main: true, gone: false, names: ['shop'] });
   assert.equal(labelOf(one, 'shop::/w/fees').text, 'fees');
   assert.deepEqual(labelOf(one, 'shop::/w/fees').names, ['fees', 'Fee table'], 'the name its desk had still finds it');
   assert.equal(labelOf(one, 'shop::/w/fees'), labelOf(one, 'shop::/w/fees'), 'the same object, so nothing is drawn again');
   const two = [listing(repo('api')), listing(repo('web', { project: 'api' }))];
   assert.deepEqual(two.map(({ repo }) => labelOf(two, `${repo.id}::/${repo.id}`).text), ['api · main', 'web · main']);
});

test('a worktree that is gone is said to be, but not when its repository could not be read', () => {
   const listings = [listing(repo('shop'))];
   assert.deepEqual(labelOf(listings, 'shop::C:\\w\\old-banner'), { text: 'old-banner', branch: 'old-banner', repo: undefined, main: false, gone: true, names: ['old-banner'] });
   assert.equal(labelOf([{ ...listings[0], error: 'offline' }], 'shop::/w/old'), undefined);
   assert.equal(labelOf(listings, 'desk'), undefined);
   assert.equal(labelOf([listing(repo('shop'), tree('shop', '/w/x', { branch: '', head: '0123456789ab' }))], 'shop::/w/x').text, '01234567');
   assert.equal(labelOf([{ repo: repo('notes'), worktrees: [tree('notes', '/notes', { branch: '', isMainWorktree: true })] }], 'notes::/notes'), undefined, 'a plain folder has no branch');
});

test('the filter finds a chat by its name, branch, old desk name, task or the title of the task', () => {
   const label = labelOf([listing(repo('shop'), tree('shop', '/w/fees', { displayName: 'Bảng phí' }))], 'shop::/w/fees');
   const chat = { name: 'Đổi phí giao hàng', label, tasks: [{ id: 'KV-140', title: 'Shipping by region' }] };
   for (const words of ['', 'doi phi', 'FEES', 'bang phi', 'kv-140', 'region']) assert.ok(matches(words, chat), words);
   assert.ok(!matches('kv-14x', chat));
});

test('a chat is finished a day after its last turn, and only when nothing needs it in sight', () => {
   const now = 10 * DAY;
   const old = { state: 'done', stateStartedAt: now - DAY - 1 };
   const of = (more, tab = { chatId: 'c' }) => isFinished(tab, { status: old, shown: false, leads: false, now, ...more });
   assert.ok(of({}));
   assert.ok(!of({ status: { ...old, stateStartedAt: now - DAY } }), 'not before the day is over');
   for (const state of ['working', 'waiting', 'blocked', 'failed']) assert.ok(!of({ status: { ...old, state } }), state);
   for (const more of [{ shown: true }, { leads: true }, ...[{ queued: [{}] }, { next: { to: 'x' } }, { stuck: { to: 'x', held: true } }, { stuck: { to: 'x', files: [{}] } }, { moving: true }].map((chat) => ({ chat: { queued: [], ...chat } }))]) assert.ok(!of(more), JSON.stringify(more));
   assert.ok(of({ chat: { queued: [] } }), 'one that is open and waits for nothing');
   assert.ok(!of({}, { chatId: undefined }), 'a terminal is never put away');
   assert.ok(of({ status: undefined, rest: now - 2 * DAY }), 'one not opened since the start goes by its journal');
   assert.ok(!of({ status: undefined }), 'one nothing is known of stays');
});

test('two agents at work in one place are pointed out, a worker beside its lead is not', () => {
   const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id, worktreeId: id === 'c' ? 'other' : 'main' }));
   assert.deepEqual([...crowded([a, b, c], new Map())], ['a', 'b']);
   assert.deepEqual([...crowded([a, b], new Map([['a', [{ tab: b }]]]))], []);
});

test('a chat is at rest only with a turn behind it, none under way and nothing queued', async () => {
   const kept = (head, records) => `{"id":"x",${head}"records":${JSON.stringify(records)}}`;
   const turn = [{ kind: 'user', text: 'hi' }, { kind: 'turn' }];
   assert.ok(isAtRest(kept('"queued":[],', turn)));
   assert.ok(!isAtRest(kept('"queued":[],', [{ kind: 'user' }])), 'never answered');
   assert.ok(!isAtRest(kept('"turnStartedAt":17,', turn)), 'cut off');
   assert.ok(!isAtRest(kept('"queued":[{"text":"next"}],', turn)), 'a message waits');
   assert.ok(isAtRest(kept('', [{ kind: 'user', text: '"queued":[1' }, { kind: 'turn' }])), 'words of a message are not its state');
   assert.ok(!isAtRest(''));
   const failed = { kind: 'turn', id: 't', ms: 1, isError: true, error: 'No credit' };
   assert.ok(!isAtRest(kept('', [...turn, { kind: 'user', text: 'again' }, failed])), 'the last turn failed');
   assert.ok(isAtRest(kept('', [{ kind: 'user' }, failed, { kind: 'user' }, { kind: 'turn', id: 'u', isError: false }, { kind: 'tool', id: 'x', isError: true }])), 'one before it failed');
   assert.ok(!isAtRest(kept('', [...turn, { kind: 'user', text: 'never got its turn' }])), 'said something since');
   assert.ok(!isAtRest(kept('"next":{"to":"x"},', turn)), 'waits to change its branch');
   assert.ok(isAtRest(kept('"next":null,', turn)));
   const folder = await mkdtemp(join(tmpdir(), 'flowie-rest-'));
   try {
      await writeFile(join(folder, 'one.json'), kept('', turn));
      await utimes(join(folder, 'one.json'), 1000, 1000);
      // A long one: only its two ends are read. VI: Một journal dài: chỉ đọc hai đầu.
      const long = Array.from({ length: 4000 }, (_, id) => ({ kind: 'assistant', id: String(id), text: 'ệ'.repeat(100) }));
      for (const [name, last] of [['long', { kind: 'turn', isError: false }], ['broken', { kind: 'turn', isError: true }]]) {
         await writeFile(join(folder, `${name}.json`), kept('', [{ kind: 'user' }, ...long, last]));
         await utimes(join(folder, `${name}.json`), 2000, 2000);
      }
      assert.deepEqual(await restsOf(['one', 'long', 'broken', 'none'].map((id) => ({ id, file: join(folder, `${id}.json`) }))), { one: 1_000_000, long: 2_000_000 });
      // A move of it is still to be put back, or is over. VI: Một lần chuyển của nó còn phải trả lại, hoặc đã xong.
      for (const [words, found] of [['{"step":"moving"}', []], ['{"step":"undoing"}', []], ['{"st', []], ['{"step":"done"}', ['one']]]) {
         await writeFile(join(folder, 'move.json'), words);
         assert.deepEqual(Object.keys(await restsOf([{ id: 'one', file: join(folder, 'one.json'), move: join(folder, 'move.json') }])), found, words);
      }
      assert.deepEqual(Object.keys(await restsOf([{ id: 'one', file: join(folder, 'one.json'), move: join(folder, 'none.json') }])), ['one'], 'never moved');
   } finally {
      await rm(folder, { recursive: true, force: true });
   }
});

// The branch a new chat is told of is the branch it gets, from the project's own default branch, and a git server that does not answer or is
// not there holds it up no longer than its limit, and no other worktree of the project at all.
// VI: Nhánh báo trước cho chat mới đúng là nhánh nó nhận, tạo từ nhánh mặc định của chính dự án; máy chủ git treo hoặc không có thì chỉ giữ nó tới
// VI: giới hạn, và không giữ worktree nào khác của dự án.
test('a branch of its own starts at the newest default branch, or at what is here when that cannot be fetched', async () => {
   const { Workspaces } = require('../dist/ai/workspaces.js');
   const { Store } = require('../dist/ai/store.js');
   const home = realpathSync.native(await mkdtemp(join(tmpdir(), 'dtd2401-fresh-')));
   const git = (folder, ...args) => execFileSync('git', ['-C', join(home, folder), '-c', 'user.name=M', '-c', 'user.email=m@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', windowsHide: true }).trim();
   let store;
   const silent = createServer(() => {});
   const sockets = new Set();
   silent.on('connection', (socket) => sockets.add(socket.on('error', () => {})));
   try {
      git('.', 'init', '-q', '-b', 'develop', 'server');
      git('server', 'commit', '-q', '--allow-empty', '-m', 'first');
      git('.', 'clone', '-q', 'server', 'shop');
      const before = git('shop', 'rev-parse', 'HEAD');
      git('server', 'commit', '-q', '--allow-empty', '-m', 'second');
      const newest = git('server', 'rev-parse', 'HEAD');
      mkdirSync(join(home, 'worktrees'));
      store = new Store(join(home, 'state.json'));
      store.update(({ settings }) => void Object.assign(settings, { workspaceDir: join(home, 'worktrees'), branchPrefix: 'custom', branchPrefixCustom: 'mai' }));
      const workspaces = new Workspaces(store);
      const { id: repoId } = await workspaces.addRepo(join(home, 'shop'));
      const head = (made) => execFileSync('git', ['-C', made.path, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim();

      assert.deepEqual(await workspaces.planned(repoId, 'gift cards'), { branch: 'mai/gift-cards', base: 'develop' });
      const made = await workspaces.create({ repoId, name: 'gift cards', fresh: true });
      assert.equal(made.branch, 'mai/gift-cards');
      assert.equal(head(made), newest);
      assert.equal(made.behind, undefined);
      assert.equal((await workspaces.planned(repoId, 'gift cards')).branch, 'mai/gift-cards-2', 'that name is taken now');

      git('shop', 'update-ref', 'refs/remotes/origin/develop', before);
      git('shop', 'remote', 'set-url', 'origin', join(home, 'nothing here'));
      const offline = await workspaces.create({ repoId, name: 'offline', fresh: true });
      assert.equal(head(offline), before);
      assert.equal(offline.behind, 'develop');

      await new Promise((done) => silent.listen(0, '127.0.0.1', done));
      git('shop', 'remote', 'set-url', 'origin', `git://127.0.0.1:${silent.address().port}/shop`);
      workspaces.fetchWait = 5000;
      let over = false;
      const waiting = workspaces.create({ repoId, name: 'hangs', fresh: true }).finally(() => (over = true));
      await workspaces.create({ repoId, name: 'beside' });
      assert.equal(over, false, 'another worktree is made while that one waits');
      assert.equal((await waiting).behind, 'develop');
   } finally {
      // Its late write goes now, while the folder is there. VI: Lần ghi trễ của nó làm ngay, khi thư mục còn đó.
      store?.flush();
      for (const socket of sockets) socket.destroy();
      silent.close();
      await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
   }
});

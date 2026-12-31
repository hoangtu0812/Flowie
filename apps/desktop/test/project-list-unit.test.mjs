// What the list by project works out (DTD-2401): the name of a branch, what a filter finds, which chats are put away as finished, which are at
// work in one place, and when a chat that was not opened came to rest.
// VI: Những gì danh sách theo dự án tính ra (DTD-2401): tên nhánh, bộ lọc tìm ra gì, chat nào được cất vì đã xong, chat nào đang làm cùng một chỗ, và
// VI: chat chưa mở đã nghỉ từ lúc nào.
import assert from 'node:assert/strict';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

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
   const of = (more, tab = { chatId: 'c' }) => isFinished(tab, { status: old, shown: false, queued: false, leads: false, now, ...more });
   assert.ok(of({}));
   assert.ok(!of({ status: { ...old, stateStartedAt: now - DAY } }), 'not before the day is over');
   for (const state of ['working', 'waiting', 'blocked', 'failed']) assert.ok(!of({ status: { ...old, state } }), state);
   for (const more of [{ shown: true }, { queued: true }, { leads: true }]) assert.ok(!of(more), JSON.stringify(more));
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
   const folder = await mkdtemp(join(tmpdir(), 'flowie-rest-'));
   try {
      await writeFile(join(folder, 'one.json'), kept('', turn));
      await utimes(join(folder, 'one.json'), 1000, 1000);
      assert.deepEqual(await restsOf([{ id: 'one', file: join(folder, 'one.json') }, { id: 'none', file: join(folder, 'none.json') }]), { one: 1_000_000 });
   } finally {
      await rm(folder, { recursive: true, force: true });
   }
});

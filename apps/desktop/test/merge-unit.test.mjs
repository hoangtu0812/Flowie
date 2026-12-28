// Conflicts on real repositories (DTD-2274): what is in progress and which files are in conflict, taking a side place by place or for a
// whole file, finishing, giving up, and refusing where something would be lost.
// VI: Xung đột trên repository thật (DTD-2274): việc gì đang dở và file nào xung đột, chọn bên từng chỗ hay cả file, hoàn tất, huỷ, và
// VI: từ chối khi có thứ sẽ bị mất.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const load = createRequire(import.meta.url);
const { abortMerge, bringIn, clashesIn, conflictOf, finishMerge, mergeOf, resolveConflict } = load('../dist/ai/merge.js');
const folder = mkdtempSync(join(tmpdir(), 'flowie-merge-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

let made = 0;
// `mine` and `its` change the files of `start` on the branch `work` and on `main`, which is then pushed. VI: `mine` và `its` sửa các file của `start` trên nhánh `work` và trên `main`, rồi `main` được push.
function repository({ start = {}, mine = {}, its = {}, config = [] }) {
   const root = join(folder, `repo-${++made}`);
   mkdirSync(root);
   const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
   git('init', '-q', '-b', 'main');
   for (const [key, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['core.autocrlf', 'false'], ...config]) git('config', key, value);
   const put = (files) => {
      for (const [file, text] of Object.entries(files)) {
         if (text === null) rmSync(join(root, file));
         else writeFileSync(join(root, file), text);
      }
   };
   const save = (files, message) => (put(files), git('add', '-A'), git('commit', '-q', '--allow-empty', '-m', message));
   save(start, 'start');
   git('switch', '-q', '-c', 'work');
   save(mine, 'mine');
   git('switch', '-q', 'main');
   save(its, 'its');
   git('clone', '-q', '--bare', root, `${root}.git`);
   git('remote', 'add', 'origin', `${root}.git`);
   git('fetch', '-q', 'origin');
   git('switch', '-q', 'work');
   const read = (file, encoding = 'utf8') => readFileSync(join(root, file), encoding);
   // The branch, the index and every file, byte for byte. VI: Nhánh, index và mọi file, đúng từng byte.
   const picture = () => ({
      head: git('rev-parse', 'HEAD'),
      branch: git('branch', '--show-current'),
      index: git('ls-files', '-s'),
      status: git('status', '--porcelain'),
      files: Object.fromEntries(readdirSync(root).filter((name) => name !== '.git').map((name) => [name, read(name, 'latin1')])),
   });
   return { root, git, put, read, save, picture };
}
const take = async (root, file, side, part) => resolveConflict(root, file, side, (await conflictOf(root, file)).version, part);
const refuses = (work, words) => assert.rejects(work, (error) => words.test(error.message) || assert.fail(error.message));

const TWO = {
   start: { 'a.txt': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n', 'b.txt': 'start\n', 'c.txt': 'same\n' },
   mine: { 'a.txt': 'ONE mine\ntwo\nthree\nfour\nfive\nsix\nSEVEN mine\n', 'b.txt': 'b mine\n' },
   its: { 'a.txt': 'ONE its\ntwo\nthree\nfour its\nfive\nsix\nSEVEN its\n', 'b.txt': 'b its\n', 'c.txt': 'same, longer\n' },
};

test('a merge with two files in conflict is put right place by place and finished', async () => {
   const { root, git, read } = repository(TWO);
   assert.equal(await mergeOf(root), undefined);
   await bringIn(root, 'main');
   const state = await mergeOf(root);
   assert.deepEqual([state.kind, state.ours, state.theirs, state.files.map(({ path }) => path)], ['merge', 'work', 'origin/main', ['a.txt', 'b.txt']]);
   await refuses(finishMerge(root), /2 files are still in conflict/);
   const { parts } = await conflictOf(root, 'a.txt');
   assert.deepEqual(parts, [{ line: 1, ours: 'ONE mine\n', theirs: 'ONE its\n' }, { line: 11, ours: 'SEVEN mine\n', theirs: 'SEVEN its\n' }]);
   await take(root, 'a.txt', 'both', 1);
   assert.equal((await conflictOf(root, 'a.txt')).parts.length, 1);
   await take(root, 'a.txt', 'theirs', 0);
   // What only the other side changed stays. VI: Chỗ chỉ bên kia sửa thì vẫn còn.
   assert.equal(read('a.txt'), 'ONE its\ntwo\nthree\nfour its\nfive\nsix\nSEVEN mine\nSEVEN its\n');
   assert.equal(git('show', ':a.txt'), read('a.txt'));
   assert.deepEqual((await mergeOf(root)).files.map(({ path }) => path), ['b.txt']);
   await take(root, 'b.txt', 'ours', 0);
   await finishMerge(root);
   assert.equal(await mergeOf(root), undefined);
   assert.equal(git('status', '--porcelain'), '');
   assert.equal(git('log', '-1', '--format=%P').trim().split(' ').length, 2);
   assert.equal(git('log', '-1', '--format=%B').trim(), "Merge remote-tracking branch 'origin/main' into work");
   assert.equal(read('b.txt') + read('c.txt'), 'b mine\nsame, longer\n');
});

test('giving up brings back the branch, the index and every file, also after work on the merge', async () => {
   const { root, git, put, read, picture } = repository(TWO);
   put({ 'note.txt': 'not followed\n' });
   const before = picture();
   await bringIn(root, 'main');
   await abortMerge(root);
   assert.deepEqual(picture(), before);
   await bringIn(root, 'main');
   await take(root, 'a.txt', 'theirs', 0);
   await take(root, 'b.txt', 'theirs', 0);
   // Staged, then edited again: git alone refuses this one. VI: Đã stage rồi lại sửa: riêng git thì từ chối trường hợp này.
   put({ 'b.txt': 'edited after it was staged\n' });
   await abortMerge(root);
   assert.deepEqual(picture(), before);
   assert.equal(read('note.txt'), 'not followed\n');
   await refuses(abortMerge(root), /No merge is in progress/);
   await refuses(finishMerge(root), /No merge is in progress/);
   // A change made before a merge begun in a terminal stays. VI: Thay đổi có trước một merge bắt đầu trong terminal thì vẫn còn.
   put({ 'd.txt': 'd\n' });
   git('add', 'd.txt');
   git('commit', '-q', '-m', 'd');
   put({ 'd.txt': 'd changed\n' });
   assert.throws(() => git('merge', '-q', 'main'));
   await abortMerge(root);
   assert.equal(read('d.txt'), 'd changed\n');
});

test('nothing is merged over changes not committed, or while something else is in progress', async () => {
   const { root, git, put, picture } = repository(TWO);
   put({ 'c.txt': 'not committed\n' });
   const before = picture();
   await refuses(bringIn(root, 'main'), /1 file is not committed/);
   assert.deepEqual(picture(), before);
   git('checkout', '-q', '--', 'c.txt');
   await refuses(bringIn(root, '--upload-pack=x'), /Not a valid branch name/);
   await refuses(bringIn(root, 'nowhere'), /nowhere/);
   await bringIn(root, 'main');
   await refuses(bringIn(root, 'main'), /A merge is in progress/);
});

test('a branch that already has the other one is told so, and one without conflicts is merged at once', async () => {
   const { root, git } = repository({ start: { 'a.txt': 'a\n' }, mine: { 'b.txt': 'b\n' }, its: { 'c.txt': 'c\n' } });
   await bringIn(root, 'main');
   assert.equal(await mergeOf(root), undefined);
   assert.ok(existsSync(join(root, 'c.txt')));
   const head = git('rev-parse', 'HEAD');
   await refuses(bringIn(root, 'main'), /already has the newest main/);
   assert.equal(git('rev-parse', 'HEAD'), head);
});

test('a merge begun in a terminal is seen, with a name that reads as a pattern', async () => {
   const { root, git } = repository({ start: { '[id].tsx': 'one\n', 'i.tsx': 'one\n' }, mine: { '[id].tsx': 'mine\n', 'i.tsx': 'mine\n' }, its: { '[id].tsx': 'its\n', 'i.tsx': 'its\n' } });
   assert.throws(() => git('merge', '-q', 'main'));
   const state = await mergeOf(root);
   assert.deepEqual([state.kind, state.theirs, state.files.length], ['merge', 'main', 2]);
   await take(root, '[id].tsx', 'theirs', 0);
   assert.deepEqual((await mergeOf(root)).files.map(({ path }) => path), ['i.tsx']);
});

test('a file shown before it changed is left alone', async () => {
   const { root, put, read } = repository(TWO);
   await bringIn(root, 'main');
   const { version } = await conflictOf(root, 'b.txt');
   const newer = `${read('b.txt')}typed since\n`;
   put({ 'b.txt': newer });
   await refuses(resolveConflict(root, 'b.txt', 'ours', version, 0), /has changed since it was shown/);
   assert.equal(read('b.txt'), newer);
});

test('a file put right by hand is marked, and one with marks left is not finished', async () => {
   const { root, git, put } = repository(TWO);
   await bringIn(root, 'main');
   await refuses(take(root, 'a.txt', 'done'), /still has conflicts/);
   put({ 'a.txt': 'by hand\n' });
   assert.deepEqual((await conflictOf(root, 'a.txt')).parts, []);
   await take(root, 'a.txt', 'done');
   // An agent may stage a file as it is. VI: Agent có thể stage file nguyên như vậy.
   git('add', 'b.txt');
   assert.equal((await mergeOf(root)).files.length, 0);
   await refuses(finishMerge(root), /Conflict marks are still in b\.txt/);
   put({ 'b.txt': 'by hand\n' });
   git('add', 'b.txt');
   await finishMerge(root);
   assert.equal(git('show', 'HEAD:a.txt') + git('show', 'HEAD:b.txt'), 'by hand\nby hand\n');
});

test('a sample file that holds such marks on one side does not stop the merge', async () => {
   const { root } = repository({ ...TWO, its: { ...TWO.its, 'sample.txt': '<<<<<<< ours\na\n=======\nb\n>>>>>>> theirs\n' } });
   await bringIn(root, 'main');
   await take(root, 'a.txt', 'ours', 0);
   await take(root, 'a.txt', 'ours', 0);
   await take(root, 'b.txt', 'ours', 0);
   await finishMerge(root);
   assert.equal(await mergeOf(root), undefined);
});

test('deleted on one side and changed on the other: keep the file or delete it', async () => {
   const { root, read } = repository({
      start: { 'mine-gone.txt': 'one\n', 'its-gone.txt': 'one\n', 'keep.txt': 'one\n' },
      mine: { 'mine-gone.txt': null, 'its-gone.txt': 'mine\n', 'keep.txt': 'mine\n' },
      its: { 'mine-gone.txt': 'its\n', 'its-gone.txt': null, 'keep.txt': null },
   });
   await bringIn(root, 'main');
   assert.deepEqual((await mergeOf(root)).files.map(({ path, ours, theirs }) => [path, ours, theirs]), [['its-gone.txt', true, false], ['keep.txt', true, false], ['mine-gone.txt', false, true]]);
   assert.equal((await conflictOf(root, 'its-gone.txt')).why, 'gone');
   await take(root, 'its-gone.txt', 'theirs');
   await take(root, 'keep.txt', 'ours');
   await take(root, 'mine-gone.txt', 'theirs');
   assert.deepEqual([existsSync(join(root, 'its-gone.txt')), read('keep.txt'), read('mine-gone.txt')], [false, 'mine\n', 'its\n']);
   await finishMerge(root);
});

test('a binary file comes whole from one side', async () => {
   const bytes = (...some) => Buffer.from([0, 255, 13, 10, ...some]);
   const { root } = repository({ start: { 'a.bin': bytes(1) }, mine: { 'a.bin': bytes(2) }, its: { 'a.bin': bytes(3) } });
   await bringIn(root, 'main');
   const { why, parts } = await conflictOf(root, 'a.bin');
   assert.deepEqual([why, parts], ['binary', undefined]);
   await refuses(take(root, 'a.bin', 'both'), /only come from one side/);
   await take(root, 'a.bin', 'theirs');
   assert.deepEqual(readFileSync(join(root, 'a.bin')), bytes(3));
   await finishMerge(root);
});

test('line endings, letters and the diff3 style stay as they are', async () => {
   const { root, read } = repository({
      config: [['merge.conflictStyle', 'diff3']],
      start: { 'a.txt': Buffer.from('tiếng Việt\r\ngiữa\r\n\xe9\r\n', 'utf8'), 'l.txt': Buffer.from([0xe9, 10, 0x61, 10]) },
      mine: { 'a.txt': 'của tôi\r\ngiữa\r\n\xe9\r\n', 'l.txt': Buffer.from([0xe9, 10, 0xe8, 10]) },
      its: { 'a.txt': 'bên kia\r\ngiữa\r\n\xe9\r\n', 'l.txt': Buffer.from([0xe9, 10, 0xea, 10]) },
   });
   await bringIn(root, 'main');
   assert.match(read('a.txt'), /\|{7}/);
   assert.deepEqual((await conflictOf(root, 'a.txt')).parts, [{ line: 1, ours: 'của tôi\r\n', theirs: 'bên kia\r\n' }]);
   await take(root, 'a.txt', 'both', 0);
   assert.equal(read('a.txt'), 'của tôi\r\nbên kia\r\ngiữa\r\n\xe9\r\n');
   await take(root, 'l.txt', 'theirs', 0);
   assert.deepEqual([...readFileSync(join(root, 'l.txt'))], [0xe9, 10, 0xea, 10]);
});

test('marks that do not pair up are not split', () => {
   const whole = '<<<<<<< a\nx\n=======\ny\n>>>>>>> b\n';
   assert.equal(clashesIn(`head\n${whole}`).length, 2);
   assert.equal(clashesIn('a\n=======\nb\n').length, 3);
   for (const text of ['<<<<<<< a\nx\n', '<<<<<<< a\nx\n=======\ny\n=======\nz\n>>>>>>> b\n', `<<<<<<< a\n${whole}`, 'x\n>>>>>>> b\n']) assert.equal(clashesIn(text), undefined);
});

test('rebase, cherry-pick, revert and a stash are told apart, and no side is taken there', async () => {
   const { root, git, put, picture } = repository(TWO);
   assert.throws(() => git('rebase', 'main'));
   assert.equal((await mergeOf(root)).kind, 'rebase');
   assert.equal((await mergeOf(root)).files.length, 2);
   const during = picture();
   await refuses(take(root, 'b.txt', 'ours', 0), /only during a merge/);
   await refuses(finishMerge(root), /No merge is in progress/);
   await refuses(abortMerge(root), /No merge is in progress/);
   await refuses(bringIn(root, 'main'), /A rebase is in progress/);
   assert.deepEqual(picture(), during);
   git('rebase', '--abort');
   assert.throws(() => git('cherry-pick', 'main'));
   assert.equal((await mergeOf(root)).kind, 'cherry-pick');
   git('cherry-pick', '--abort');
   put({ 'b.txt': 'later\n' });
   git('commit', '-qam', 'later');
   assert.throws(() => git('revert', '--no-edit', 'HEAD~1'));
   assert.equal((await mergeOf(root)).kind, 'revert');
   git('revert', '--abort');
   put({ 'b.txt': 'stashed\n' });
   git('stash', '-q');
   put({ 'b.txt': 'and later\n' });
   git('commit', '-qam', 'and later');
   assert.throws(() => git('stash', 'pop', '-q'));
   assert.deepEqual([(await mergeOf(root)).kind, (await mergeOf(root)).files.length], ['other', 1]);
});

test('a merge in a linked worktree is its own', async () => {
   const { root, git } = repository(TWO);
   const linked = `${root}-linked`;
   git('worktree', 'add', '-q', '-b', 'other', linked, 'work');
   await bringIn(linked, 'main');
   assert.equal((await mergeOf(linked)).ours, 'other');
   assert.equal(await mergeOf(root), undefined);
   await abortMerge(linked);
   assert.equal(await mergeOf(linked), undefined);
});

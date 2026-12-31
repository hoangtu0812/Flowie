// Files that are not committed go with a chat to another worktree (DTD-2402): new, deleted, renamed, binary and partly staged ones
// arrive as they were, what does not fit changes nothing on either side, and a move cut short at any step is put back whole.
// VI: File chưa commit đi theo chat sang worktree khác (DTD-2402): file mới, đã xoá, đổi tên, nhị phân và stage một phần tới nơi đúng như
// VI: cũ; thứ không khớp thì không đổi gì ở cả hai bên; và lần chuyển bị cắt ở bất kỳ bước nào cũng được trả lại nguyên vẹn.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const load = createRequire(import.meta.url);
const { carryOut, commitOnly, plan, putBack, takeBack, uncommitted } = load('../dist/ai/carry.js');
const disk = load('../dist/ai/disk.js');
const { undoLast } = load('../dist/ai/undo.js');
const folder = mkdtempSync(join(tmpdir(), 'flowie-carry-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

function place(root) {
   const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
   const put = (file, text) => (mkdirSync(dirname(join(root, file)), { recursive: true }), writeFileSync(join(root, file), text));
   const read = (file) => readFileSync(join(root, file), 'utf8');
   return { root, git, put, read, there: (file) => existsSync(join(root, file)), save: (message) => (git('add', '-A'), git('commit', '-q', '-m', message)) };
}
let made = 0;
// A repository on `main` with a second worktree on `side`. VI: Repository ở `main` với worktree thứ hai ở `side`.
function pair({ autocrlf = 'false', side } = {}) {
   const one = join(folder, `one ${++made}`);
   mkdirSync(one);
   const from = place(one);
   from.git('init', '-q', '-b', 'main');
   for (const [key, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['core.autocrlf', autocrlf]]) from.git('config', key, value);
   from.put('a.txt', 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n');
   from.put('gone.txt', 'to delete\n');
   from.put('old name.txt', 'the same words\nin a file\nwith a new name\n');
   from.put('part.txt', '1\n2\n3\n4\n5\n6\n7\n8\n');
   from.put('pic.bin', Buffer.from([0, 1, 2, 255, 0, 13, 10]));
   from.save('first');
   from.git('worktree', 'add', '-q', '-b', 'side', join(folder, `two ${made}`));
   const to = place(join(folder, `two ${made}`));
   if (side) (side(to), to.save('side'));
   return { from, to };
}
// Every kind of change at once. VI: Mọi loại thay đổi cùng lúc.
function change({ put, git, root }) {
   put('a.txt', 'one\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n');
   rmSync(join(root, 'gone.txt'));
   git('mv', 'old name.txt', 'new name.txt');
   put('part.txt', '1\nSTAGED\n3\n4\n5\n6\n7\n8\n');
   git('add', 'part.txt');
   put('part.txt', '1\nSTAGED\n3\n4\n5\n6\n7\nNOT STAGED\n');
   put('pic.bin', Buffer.from([0, 9, 9, 13, 10, 0]));
   put('deep/er/new [x].txt', 'brand new\r\nwith both ends\n');
   put('staged new.txt', 'staged\n');
   git('add', 'staged new.txt');
   put('stays.txt', 'not chosen\n');
}
const CHOSEN = ['a.txt', 'gone.txt', 'new name.txt', 'part.txt', 'pic.bin', 'deep/er/new [x].txt', 'staged new.txt'];
const filesOf = (root, at = '') =>
   readdirSync(join(root, at), { withFileTypes: true }).flatMap((one) => (one.name === '.git' ? [] : one.isDirectory() ? filesOf(root, `${at}${one.name}/`) : [`${at}${one.name}`]));
// All that could be lost: every file byte for byte, what is staged, and the commit. VI: Mọi thứ có thể mất: từng file đúng từng byte, phần đã stage, và commit.
const stateOf = ({ root, git }) => ({
   head: git('rev-parse', 'HEAD'),
   index: git('ls-files', '-s'),
   files: filesOf(root).sort().map((file) => [file, readFileSync(join(root, file)).toString('hex')]),
});
const carry = async (from, to, files = CHOSEN) => {
   const { carry, misfits } = await plan(from.root, to.root, files);
   assert.deepEqual(misfits, []);
   return JSON.parse(JSON.stringify(carry));
};

test('every kind of change arrives as it was, and what was not chosen stays', async () => {
   const { from, to } = pair();
   change(from);
   const [bytes, index] = [CHOSEN.map((file) => from.there(file) && from.read(file)), from.git('diff', '--cached', '--name-status', '--no-renames')];
   await carryOut(await carry(from, to));
   assert.deepEqual(CHOSEN.map((file) => to.there(file) && to.read(file)), bytes);
   assert.equal(to.git('diff', '--cached', '--name-status', '--no-renames'), index);
   assert.equal(to.git('show', ':part.txt'), '1\nSTAGED\n3\n4\n5\n6\n7\n8\n');
   assert.equal(to.there('old name.txt'), false);
   assert.equal(from.git('status', '--porcelain'), '?? stays.txt\n');
   assert.equal(from.read('stays.txt'), 'not chosen\n');
   assert.equal(from.read('gone.txt'), 'to delete\n');
});

test('a new file of which only the name was staged arrives with its contents, and is as it was after an undo', async () => {
   const { from, to } = pair();
   from.put('named.txt', 'words\n');
   from.put('empty.txt', '');
   from.git('add', '-N', 'named.txt', 'empty.txt');
   const before = from.git('status', '--porcelain');
   const taken = await carry(from, to, ['named.txt', 'empty.txt']);
   await carryOut(taken);
   assert.deepEqual([from.git('status', '--porcelain'), to.git('status', '--porcelain')], ['', '?? empty.txt\n?? named.txt\n']);
   assert.deepEqual([to.read('named.txt'), to.read('empty.txt')], ['words\n', '']);
   assert.deepEqual(await takeBack(taken, () => {}), []);
   assert.deepEqual([from.git('status', '--porcelain'), to.git('status', '--porcelain'), from.read('named.txt')], [before, '', 'words\n']);
});

test('a branch that went on keeps its own work, and both changes stand in the file', async () => {
   const { from, to } = pair({ side: ({ put }) => put('a.txt', 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n') });
   change(from);
   await carryOut(await carry(from, to));
   assert.equal(to.read('a.txt'), 'ONE\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n');
   assert.equal(to.git('diff', '--cached', '--name-only').includes('a.txt'), false);
   assert.equal(from.read('a.txt'), 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n');
});

test('line ends of Windows are kept', async () => {
   const { from, to } = pair({ autocrlf: 'true', side: ({ put }) => put('a.txt', 'ONE\r\ntwo\r\nthree\r\nfour\r\nfive\r\nsix\r\nseven\r\n') });
   from.put('a.txt', 'one\r\ntwo\r\nthree\r\nfour\r\nfive\r\nsix\r\nSEVEN\r\n');
   from.put('new.txt', 'x\r\ny\n');
   await carryOut(await carry(from, to, ['a.txt', 'new.txt']));
   assert.equal(to.read('a.txt'), 'ONE\r\ntwo\r\nthree\r\nfour\r\nfive\r\nsix\r\nSEVEN\r\n');
   assert.equal(to.read('new.txt'), 'x\r\ny\n');
   assert.equal(from.git('status', '--porcelain'), '');
   assert.equal(to.git('status', '--porcelain'), ' M a.txt\n?? new.txt\n');
});

test('one file that does not fit is named, and nothing changes on either side', async () => {
   const { from, to } = pair({ side: ({ put }) => (put('a.txt', 'one\ntwo\nthree\nfour\nfive\nsix\nother\n'), put('pic.bin', Buffer.from([0, 7])), put('new name.txt', 'mine\n')) });
   change(from);
   to.put('gone.txt', 'being written here\n');
   to.put('staged new.txt', 'not in git here\n');
   const before = [stateOf(from), stateOf(to)];
   const { misfits } = await plan(from.root, to.root, CHOSEN);
   assert.deepEqual(misfits.sort((a, b) => a.path.localeCompare(b.path)), [
      { path: 'a.txt', why: 'conflict' },
      { path: 'gone.txt', why: 'dirty' },
      { path: 'new name.txt', why: 'conflict' },
      { path: 'pic.bin', why: 'conflict' },
      { path: 'staged new.txt', why: 'taken' },
   ]);
   assert.deepEqual([stateOf(from), stateOf(to)], before);
});

test('a folder where the file would go, a repository inside and a merge in progress are refused', async () => {
   const { from, to } = pair();
   from.put('name', 'a file\n');
   to.put('name/inside.txt', 'x');
   mkdirSync(join(from.root, 'inner'));
   execFileSync('git', ['init', '-q', join(from.root, 'inner')]);
   from.put('inner/x.txt', 'x');
   const { misfits } = await plan(from.root, to.root, ['name', 'inner/']);
   assert.deepEqual(misfits.map(({ path, why }) => `${path} ${why}`).sort(), ['inner/ kind', 'name taken']);
   writeFileSync(from.git('rev-parse', '--path-format=absolute', '--git-path', 'MERGE_HEAD').trim(), from.git('rev-parse', 'HEAD'));
   await assert.rejects(plan(from.root, to.root, ['name']), /middle of a merge/);
});

test('a link is not followed: neither one that is the file nor one that is a folder on the way', { skip: process.platform === 'win32' && 'links need a permission on Windows' }, async () => {
   const { from, to } = pair();
   const away = join(folder, `away ${made}`);
   mkdirSync(away);
   symlinkSync(away, join(from.root, 'link'));
   symlinkSync(away, join(to.root, 'dir'));
   from.put('dir/x.txt', 'x\n');
   const { misfits } = await plan(from.root, to.root, ['link', 'dir/x.txt']);
   assert.deepEqual(misfits.map(({ path, why }) => `${path} ${why}`).sort(), ['dir/x.txt taken', 'link kind']);
   assert.deepEqual(readdirSync(away), []);
});

test('the permission to run goes along', { skip: process.platform === 'win32' && 'Windows has none' }, async () => {
   const { from, to } = pair();
   from.put('run.sh', '#!/bin/sh\n');
   chmodSync(join(from.root, 'run.sh'), 0o700);
   chmodSync(join(from.root, 'a.txt'), 0o755);
   const moved = await carry(from, to, ['run.sh', 'a.txt']);
   await carryOut(moved);
   assert.deepEqual([statSync(join(to.root, 'run.sh')).mode & 0o777, statSync(join(to.root, 'a.txt')).mode & 0o100], [0o700, 0o100]);
   assert.equal(from.git('status', '--porcelain'), '');
   assert.deepEqual(await takeBack(moved, () => {}), []);
   assert.equal(statSync(join(from.root, 'run.sh')).mode & 0o777, 0o700);
});

test('undo puts both sides back, and does nothing once a file or the branch went on', async () => {
   const { from, to } = pair({ side: ({ put }) => put('a.txt', 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n') });
   change(from);
   const before = [stateOf(from), stateOf(to)];
   const first = await carry(from, to);
   await carryOut(first);
   assert.deepEqual(await takeBack(first, () => {}), []);
   assert.deepEqual([stateOf(from), stateOf(to)], before);
   for (const [name, more] of [['the file here', () => to.put('a.txt', 'written since\n')], ['the file there', () => from.put('gone.txt', 'again\n')], ['a commit', () => to.git('commit', '-q', '--allow-empty', '-m', 'x')]]) {
      const moved = await carry(from, to);
      await carryOut(moved);
      const undoTo = [stateOf(from), stateOf(to)];
      more();
      const now = [stateOf(from), stateOf(to)];
      let begun = false;
      await assert.rejects(takeBack(moved, () => (begun = true)), /no longer undone/, name);
      assert.deepEqual([begun, stateOf(from), stateOf(to)], [false, ...now], name);
      if (name === 'a commit') break;
      to.put('a.txt', Buffer.from(undoTo[1].files.find(([file]) => file === 'a.txt')[1], 'hex'));
      from.put('gone.txt', 'to delete\n');
      assert.deepEqual(await takeBack(moved, () => {}), []);
   }
});

test('a file written to while it is moved stops the move, and what was written stays', async () => {
   const { from, to } = pair();
   change(from);
   const there = stateOf(to);
   const moved = await carry(from, to);
   const real = disk.setMode;
   // Another program writes to a file that is still to leave, right after the first file has left.
   // VI: Chương trình khác ghi vào một file chưa rời đi, ngay sau khi file đầu tiên đã rời.
   disk.setMode = async (root, ...rest) => {
      await real(root, ...rest);
      if (root === from.root) from.put('part.txt', 'an agent wrote this\n');
   };
   try {
      await assert.rejects(carryOut(moved), /part\.txt changed while/);
   } finally {
      disk.setMode = real;
   }
   assert.equal(from.read('part.txt'), 'an agent wrote this\n');
   assert.equal(from.read('a.txt'), 'one\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n');
   assert.equal(from.read('new name.txt'), 'the same words\nin a file\nwith a new name\n');
   assert.deepEqual(stateOf(to), there);
});

const dies = (journal, way, step) =>
   new Promise((done) => execFile(process.execPath, [fileURLToPath(new URL('./fixtures/carry-dies.cjs', import.meta.url)), journal, way, String(step)], (error, _, words) => done(error ? error.code : 0, words)));
test('cut short at any step, and again while it is put back, nothing is lost', { timeout: 300_000 }, async () => {
   let ended = 0;
   // Five at once, each with a repository of its own. VI: Năm lượt cùng lúc, mỗi lượt có repository riêng.
   const run = async (step, back) => {
      const { from, to } = pair({ side: ({ put }) => put('a.txt', 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n') });
      change(from);
      const before = [stateOf(from), stateOf(to)];
      const journal = join(folder, `journal-${step}-${back}.json`);
      const moved = await carry(from, to, ['a.txt', 'gone.txt', 'part.txt', 'deep/er/new [x].txt']);
      writeFileSync(journal, JSON.stringify(moved));
      const code = await dies(journal, 'do', step);
      if (code === 0) return false;
      assert.equal(code, 9);
      if (back) assert.ok([0, 9].includes(await dies(journal, 'undo', back)));
      assert.deepEqual(await putBack(moved), [], `step ${step}, then ${back}`);
      assert.deepEqual([stateOf(from), stateOf(to)], before, `step ${step}, then ${back}`);
      ended += 1;
      return true;
   };
   for (let step = 1, more = true; more; step += 5) more = (await Promise.all([0, 1, 2, 3, 4].map((at) => run(step + at, 0)))).every(Boolean);
   assert.ok(ended >= 10, `${ended} steps`);
   await Promise.all([1, 3, 5, 8].map((back) => run(ended - 1, back)));
});

test('after it was cut short, a file someone went on with stays on both sides and is named', async () => {
   const { from, to } = pair();
   change(from);
   const moved = await carry(from, to);
   await carryOut(moved);
   from.put('a.txt', 'someone went on here\n');
   to.put('pic.bin', 'and here');
   assert.deepEqual((await putBack(moved)).sort(), ['a.txt', 'pic.bin']);
   assert.equal(from.read('a.txt'), 'someone went on here\n');
   assert.equal(to.read('a.txt'), 'one\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n');
   assert.equal(to.read('pic.bin'), 'and here');
   assert.deepEqual([...readFileSync(join(from.root, 'pic.bin'))], [0, 9, 9, 13, 10, 0]);
   assert.equal(from.read('part.txt'), '1\nSTAGED\n3\n4\n5\n6\n7\nNOT STAGED\n');
   assert.equal(to.there('deep/er/new [x].txt'), false);
});

test('a worktree that is gone: files at the other side are left alone', async () => {
   const { from, to } = pair();
   change(from);
   const moved = await carry(from, to);
   await carryOut(moved);
   const there = stateOf(to);
   from.git('worktree', 'list');
   assert.equal((await putBack({ ...moved, from: join(folder, 'no such place') })).length, moved.files.length);
   assert.deepEqual(stateOf(to), there);
});

test('only the chosen files are committed, and what was staged stays staged', async () => {
   const { from } = pair();
   change(from);
   const before = stateOf(from);
   await commitOnly(from.root, ['a.txt', 'gone.txt', 'new name.txt', 'deep/er/new [x].txt'], 'My chat');
   assert.equal(from.git('log', '-1', '--format=%s'), 'My chat\n');
   assert.deepEqual(from.git('show', '--name-status', '--no-renames', '--format=').trim().split('\n'), ['M\ta.txt', 'A\tdeep/er/new [x].txt', 'D\tgone.txt', 'A\tnew name.txt', 'D\told name.txt']);
   assert.deepEqual(from.git('status', '--porcelain').trim().split('\n'), ['MM part.txt', ' M pic.bin', 'A  "staged new.txt"', '?? stays.txt']);
   await undoLast(from.root, { kind: 'commit', what: 'My chat' });
   assert.deepEqual(stateOf(from), before);
   const hook = from.git('rev-parse', '--path-format=absolute', '--git-path', 'hooks/pre-commit').trim();
   mkdirSync(dirname(hook), { recursive: true });
   writeFileSync(hook, '#!/bin/sh\necho no >&2\nexit 1\n', { mode: 0o755 });
   await assert.rejects(commitOnly(from.root, ['a.txt', 'deep/er/new [x].txt'], 'My chat'), /no/);
   assert.deepEqual(stateOf(from), before);
});

test('the list says what each file is and what a renamed one was', async () => {
   const { from } = pair();
   change(from);
   assert.deepEqual((await uncommitted(from.root)).map(({ path, status, was }) => [status, path, was].filter(Boolean).join(' ')).sort(), [
      '? deep/er/new [x].txt', '? stays.txt', 'A staged new.txt', 'D gone.txt', 'M a.txt', 'M part.txt', 'M pic.bin', 'R new name.txt old name.txt',
   ]);
});

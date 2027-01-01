// Partial staging, the history, pulling and undo on real repositories (DTD-2012): the rest of a file is never lost, a stale
// choice does nothing, and undo never goes over newer work.
// VI: Stage một phần, lịch sử, pull và hoàn tác trên repository thật (DTD-2012): phần còn lại của file không bao giờ mất, lựa
// VI: chọn đã cũ thì không làm gì, và hoàn tác không bao giờ đè lên việc mới hơn.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, utimesSync, existsSync, statSync, chmodSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const load = createRequire(import.meta.url);
const { applyRows, openDiff } = load('../dist/ai/patch.js');
const { branchesOf, commitDetails, commitDiff, history, pull, switchBranch } = load('../dist/ai/history.js');
const { undoable, undoLast, undoOf } = load('../dist/ai/undo.js');
const { changesOf, commit, discard, headOf, stage, sourceStatus } = load('../dist/ai/source.js');
const folder = mkdtempSync(join(tmpdir(), 'flowie-git-work-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

let made = 0;
function repository(name = `repo-${++made}`) {
   const root = join(folder, name);
   mkdirSync(root);
   const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
   git('init', '-q', '-b', 'main');
   for (const [key, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', key, value);
   const put = (file, text) => writeFileSync(join(root, file), text);
   const read = (file) => readFileSync(join(root, file), 'utf8');
   const save = (message) => (git('add', '-A'), git('commit', '-q', '-m', message, '--allow-empty'));
   return { root, git, put, read, save };
}
// The rows of the diff whose text is one of `texts`. VI: Các dòng của diff có chữ nằm trong `texts`.
const rowsOf = (diff, ...texts) => diff.text.split('\n').flatMap((line, index) => (texts.includes(line) ? [index] : []));

test('one line of a change is staged, unstaged and discarded; the others stay', async () => {
   const { root, git, put, read, save } = repository();
   put('a.txt', 'one\ntwo\nthree\nfour\n');
   save('first');
   put('a.txt', 'ONE\ntwo\nadded\nthree\nFOUR\n');
   let diff = await openDiff(root, 'a.txt', false);
   await applyRows(root, 'a.txt', 'stage', diff.version, rowsOf(diff, '+added'));
   assert.equal(git('show', ':a.txt'), 'one\ntwo\nadded\nthree\nfour\n');
   assert.equal(read('a.txt'), 'ONE\ntwo\nadded\nthree\nFOUR\n');
   diff = await openDiff(root, 'a.txt', false);
   await applyRows(root, 'a.txt', 'stage', diff.version, rowsOf(diff, '-four', '+FOUR'));
   assert.equal(git('show', ':a.txt'), 'one\ntwo\nadded\nthree\nFOUR\n');
   diff = await openDiff(root, 'a.txt', true);
   await applyRows(root, 'a.txt', 'unstage', diff.version, rowsOf(diff, '+added'));
   assert.equal(git('show', ':a.txt'), 'one\ntwo\nthree\nFOUR\n');
   diff = await openDiff(root, 'a.txt', false);
   await applyRows(root, 'a.txt', 'discard', diff.version, rowsOf(diff, '-one', '+ONE'));
   assert.equal(read('a.txt'), 'one\ntwo\nadded\nthree\nFOUR\n');
   assert.equal(git('show', ':a.txt'), 'one\ntwo\nthree\nFOUR\n');
});

test('a file whose name reads as a pattern takes no other file with it', async () => {
   const { root, git, put, read, save } = repository();
   for (const name of ['[id].tsx', 'i.tsx']) put(name, 'one\n');
   save('first');
   for (const name of ['[id].tsx', 'i.tsx']) put(name, 'two\n');
   await stage(root, ['[id].tsx']);
   assert.equal(git('diff', '--cached', '--name-only').trim(), '[id].tsx');
   git('reset', '-q');
   await discard(root, ['[id].tsx']);
   assert.deepEqual([read('[id].tsx'), read('i.tsx')], ['one\n', 'two\n']);
});

test('a choice made on an older diff does nothing', async () => {
   const { root, git, put, read, save } = repository();
   put('a.txt', 'one\n');
   save('first');
   put('a.txt', 'two\n');
   const diff = await openDiff(root, 'a.txt', false);
   put('a.txt', 'an agent\n');
   await assert.rejects(applyRows(root, 'a.txt', 'discard', diff.version, [5, 6]), /changed while you were looking/);
   assert.equal(read('a.txt'), 'an agent\n');
   assert.equal(git('show', ':a.txt'), 'one\n');
});

test('a file written while its diff is read gets the mark of the text shown, and one that never rests is still shown', async (t) => {
   const { root, put, save } = repository();
   put('a.txt', 'one\n');
   save('first');
   put('a.txt', 'two\n');
   // Written right after the first look at it, as an agent would in the middle. VI: Ghi ngay sau lần nhìn đầu, như agent ghi giữa chừng.
   const disk = load('node:fs/promises');
   const { stat } = disk;
   let [writes, most] = [0, 1];
   const mocked = t.mock.method(disk, 'stat', async (...all) => {
      const seen = await stat(...all);
      if (String(all[0]).endsWith('a.txt') && writes < most) put('a.txt', `two\n${'more\n'.repeat(++writes)}`);
      return seen;
   });
   const diff = await openDiff(root, 'a.txt', false);
   assert.equal(writes, 1);
   assert.match(diff.text, /^\+more$/m);
   [writes, most] = [0, Infinity];
   assert.match((await openDiff(root, 'a.txt', false)).text, /^\+more$/m);
   mocked.mock.restore();
   put('a.txt', 'two\nmore\n');
   const calm = await openDiff(root, 'a.txt', false);
   assert.equal(calm.text, diff.text);
   assert.equal(calm.mark.split(':')[1], diff.mark.split(':')[1]);
});

test('new, deleted, CRLF, other-encoding and oddly named files', async () => {
   const { root, git, put, read, save } = repository();
   put('gone.txt', 'a\nb\nc\n');
   put('win.txt', 'a\r\nb\r\n');
   put('latin.txt', Buffer.from('caf\xe9\nx\n', 'latin1'));
   save('first');

   // Windows has no file names with a star. VI: Windows không cho dấu sao trong tên file.
   const odd = process.platform === 'win32' ? 'mới [1].txt' : 'mới [1] *.txt';
   put(odd, 'a\nb\nc\n');
   let diff = await openDiff(root, odd, false);
   await applyRows(root, odd, 'stage', diff.version, rowsOf(diff, '+b'));
   assert.equal(git('--literal-pathspecs', 'show', `:${odd}`), 'b\n');
   diff = await openDiff(root, odd, false);
   await applyRows(root, odd, 'stage', diff.version, rowsOf(diff, '+a', '+c'));
   diff = await openDiff(root, odd, true);
   await applyRows(root, odd, 'unstage', diff.version, rowsOf(diff, '+a'));
   assert.equal(git('--literal-pathspecs', 'show', `:${odd}`), 'b\nc\n');
   assert.equal(read(odd), 'a\nb\nc\n');

   put('loose.txt', 'a\nb\n');
   diff = await openDiff(root, 'loose.txt', false);
   await applyRows(root, 'loose.txt', 'discard', diff.version, rowsOf(diff, '+a'));
   assert.equal(read('loose.txt'), 'b\n');

   rmSync(join(root, 'gone.txt'));
   diff = await openDiff(root, 'gone.txt', false);
   await applyRows(root, 'gone.txt', 'stage', diff.version, rowsOf(diff, '-b'));
   assert.equal(git('show', ':gone.txt'), 'a\nc\n');
   diff = await openDiff(root, 'gone.txt', false);
   await applyRows(root, 'gone.txt', 'discard', diff.version, rowsOf(diff, '-c'));
   assert.equal(read('gone.txt'), 'c\n');

   put('win.txt', 'a\r\nnew\r\nb\r\nnewer\r\n');
   diff = await openDiff(root, 'win.txt', false);
   await applyRows(root, 'win.txt', 'stage', diff.version, rowsOf(diff, '+newer\r'));
   assert.equal(git('show', ':win.txt'), 'a\r\nb\r\nnewer\r\n');

   put('latin.txt', Buffer.from('caf\xe9\ny\xe8\nx\n', 'latin1'));
   diff = await openDiff(root, 'latin.txt', false);
   const row = diff.text.split('\n').findIndex((line) => line.startsWith('+y'));
   await applyRows(root, 'latin.txt', 'stage', diff.version, [row]);
   assert.deepEqual(execFileSync('git', ['-C', root, 'show', ':latin.txt']), Buffer.from('caf\xe9\ny\xe8\nx\n', 'latin1'));
});

test('a last line without a line break is never glued to the next one', async () => {
   const { root, git, put, save } = repository();
   put('a.txt', 'one\nlast');
   save('first');
   put('a.txt', 'one\nlast\nmore\n');
   const diff = await openDiff(root, 'a.txt', false);
   await assert.rejects(applyRows(root, 'a.txt', 'stage', diff.version, rowsOf(diff, '+more')), /no line break/);
   assert.equal(git('show', ':a.txt'), 'one\nlast');
   await applyRows(root, 'a.txt', 'stage', diff.version, rowsOf(diff, '-last', '+last', '+more'));
   assert.equal(git('show', ':a.txt'), 'one\nlast\nmore\n');
});

test('random choices: what is staged is the old file with exactly the chosen lines changed', async () => {
   const { root, git, put, save } = repository();
   let seed = 7;
   const random = (most) => (seed = (seed * 48271) % 2147483647) % most;
   for (let round = 0; round < 25; round++) {
      const old = Array.from({ length: 30 }, () => `line ${random(6)}`);
      put('a.txt', `${old.join('\n')}\n`);
      save(`round ${round}`);
      const now = old.flatMap((line) => (random(5) === 0 ? [] : random(5) === 0 ? [line, `extra ${random(9)}`] : random(6) === 0 ? [`changed ${random(9)}`] : [line]));
      put('a.txt', `${now.join('\n')}\n`);
      const diff = await openDiff(root, 'a.txt', false);
      const lines = diff.text.split('\n');
      const changed = lines.flatMap((line, index) => (index > 4 && /^[+-]/.test(line) ? [index] : []));
      if (!changed.length) continue;
      const chosen = changed.filter(() => random(2));
      if (!chosen.length) chosen.push(changed[0]);
      // Worked out by hand from the diff. VI: Tự tính tay từ diff.
      const want = [];
      let at = 0;
      lines.forEach((line, index) => {
         const hunk = /^@@ -(\d+)(?:,(\d+))?/.exec(line);
         if (hunk) while (at < Number(hunk[1]) - (hunk[2] === '0' ? 0 : 1)) want.push(old[at++]);
         else if (index < 5 || !line) return;
         else if (line[0] === '+') chosen.includes(index) && want.push(line.slice(1));
         else {
            at++;
            if (line[0] === ' ' || !chosen.includes(index)) want.push(line.slice(1));
         }
      });
      want.push(...old.slice(at));
      await applyRows(root, 'a.txt', 'stage', diff.version, chosen);
      assert.equal(git('show', ':a.txt'), `${want.join('\n')}\n`, `round ${round}`);
      const back = await openDiff(root, 'a.txt', true);
      const all = back.text.split('\n').flatMap((line, index) => (index > 4 && /^[+-]/.test(line) ? [index] : []));
      if (all.length) await applyRows(root, 'a.txt', 'unstage', back.version, all);
      assert.equal(git('show', ':a.txt'), `${old.join('\n')}\n`);
   }
});

test('the history has the order, parents and names git log shows, and says when nothing changed', async () => {
   const { root, git, put, save } = repository();
   assert.deepEqual((await history(root, 10)).commits, []);
   put('a.txt', 'one\n');
   save('first, with | odd');
   git('tag', 'v1');
   git('checkout', '-q', '-b', 'side');
   put('b.txt', 'b\n');
   save('side work');
   git('checkout', '-q', 'main');
   git('mv', 'a.txt', 'renamed é.txt');
   save('rename');
   git('merge', '-q', '--no-ff', '-m', 'merge side', 'side');
   const read = await history(root, 10);
   assert.deepEqual(read.commits.map(({ hash }) => hash), git('log', '--graph', '--all', '--format=%H').match(/[\da-f]{40}/g));
   assert.deepEqual(read.commits[0].refs, [{ name: 'main', kind: 'head' }]);
   assert.equal(read.commits[0].parents.length, 2);
   assert.deepEqual(read.commits.at(-1).refs, [{ name: 'v1', kind: 'tag' }]);
   assert.equal((await history(root, 10, read.version)).commits, undefined);
   const short = await history(root, 2);
   assert.equal(short.commits.length, 2);
   assert.equal(short.more, true);

   const merge = await commitDetails(root, read.commits[0].hash);
   assert.deepEqual(merge.files, [{ status: 'A', path: 'b.txt', added: 1, removed: 0 }]);
   const rename = await commitDetails(root, read.commits.find(({ subject }) => subject === 'rename').hash);
   assert.deepEqual(rename.files, [{ status: 'R', path: 'renamed é.txt', from: 'a.txt', added: 0, removed: 0 }]);
   assert.equal((await commitDetails(root, read.commits.at(-1).hash)).files.length, 1);
   assert.match(await commitDiff(root, read.commits[0].hash, 'b.txt'), /\+b/);
   await assert.rejects(commitDetails(root, '--all'), /Not a commit/);
});

test('undo brings back a commit, a stage and a discard, and refuses once something else changed', async () => {
   const { root, git, put, read, save } = repository();
   put('a.txt', 'one\n');
   save('first');
   put('a.txt', 'two\n');
   put('new.sh', 'echo\n');
   chmodSync(join(root, 'new.sh'), 0o755);

   await undoable(root, { kind: 'discard', what: '2 files' }, ['a.txt', 'new.sh'], () => discard(root, ['a.txt', 'new.sh']));
   assert.equal(existsSync(join(root, 'new.sh')), false);
   assert.deepEqual(await undoOf(root), { kind: 'discard', what: '2 files' });
   await undoLast(root, await undoOf(root));
   assert.equal(read('a.txt'), 'two\n');
   assert.equal(read('new.sh'), 'echo\n');
   if (process.platform !== 'win32') assert.equal(statSync(join(root, 'new.sh')).mode & 0o777, 0o755);
   assert.equal(await undoOf(root), undefined);

   await undoable(root, { kind: 'stage', what: 'a.txt' }, [], () => stage(root, ['a.txt']));
   await undoLast(root, await undoOf(root));
   assert.equal(git('diff', '--cached', '--name-only'), '');

   await stage(root, ['a.txt']);
   const before = git('rev-parse', 'HEAD');
   await undoable(root, { kind: 'commit', what: 'second' }, [], () => commit(root, 'second'));
   // Only what the person was asked about is undone, and work since stays. VI: Chỉ hoàn tác đúng điều đã hỏi người dùng, và việc làm sau đó giữ nguyên.
   put('a.txt', 'three\n');
   await assert.rejects(undoLast(root, { kind: 'stage', what: 'a.txt' }), /nothing to undo/);
   await undoLast(root, await undoOf(root));
   assert.equal(read('a.txt'), 'three\n');
   assert.equal(git('rev-parse', 'HEAD'), before);
   assert.equal(git('diff', '--cached', '--name-only'), 'a.txt\n');

   await undoable(root, { kind: 'discard', what: 'new.sh' }, ['new.sh'], () => discard(root, ['new.sh']));
   put('new.sh', 'an agent\n');
   await assert.rejects(undoLast(root, await undoOf(root)), /Something else changed/);
   assert.equal(read('new.sh'), 'an agent\n');
});

test('no undo for a commit that ends a merge or a cherry-pick, nor once a commit was made elsewhere', async () => {
   const { root, git, put } = repository();
   put('a.txt', 'one\n');
   git('add', '-A');
   git('commit', '-q', '-m', 'first');
   const main = git('branch', '--show-current').trim();
   git('checkout', '-q', '-b', 'side');
   put('b.txt', 'side\n');
   git('add', '-A');
   git('commit', '-q', '-m', 'side');
   git('checkout', '-q', main);
   put('a.txt', 'two\n');
   git('commit', '-qam', 'second');
   git('merge', '-q', '--no-commit', '--no-ff', 'side');
   await undoable(root, { kind: 'commit', what: 'merged' }, [], () => commit(root, 'merged'));
   assert.equal(git('rev-list', '--parents', '-1', 'HEAD').trim().split(' ').length, 3);
   assert.equal(await undoOf(root), undefined);

   git('checkout', '-q', '-b', 'other', 'HEAD~1');
   put('c.txt', 'c\n');
   git('add', '-A');
   git('commit', '-q', '-m', 'picked');
   git('checkout', '-q', main);
   put('c.txt', 'mine\n');
   git('add', '-A');
   git('commit', '-q', '-m', 'mine');
   assert.throws(() => git('cherry-pick', 'other'));
   put('c.txt', 'both\n');
   git('add', '-A');
   await undoable(root, { kind: 'commit', what: 'picked' }, [], () => commit(root, 'picked'));
   assert.equal(await undoOf(root), undefined);

   put('a.txt', 'three\n');
   await undoable(root, { kind: 'stage', what: 'a.txt' }, [], () => stage(root, ['a.txt']));
   assert.ok(await undoOf(root));
   git('commit', '-q', '-m', 'from a terminal');
   assert.equal(await undoOf(root), undefined);
});

test('pull only goes forward, and a pushed commit is not undone', async () => {
   const one = repository('one');
   one.put('a.txt', 'one\n');
   one.save('first');
   execFileSync('git', ['clone', '-q', '--bare', one.root, join(folder, 'origin.git')]);
   one.git('remote', 'add', 'origin', join(folder, 'origin.git'));
   await assert.rejects(pull(one.root), /no remote branch/);
   one.git('push', '-q', '-u', 'origin', 'main');
   execFileSync('git', ['clone', '-q', '-c', 'core.autocrlf=false', join(folder, 'origin.git'), join(folder, 'two')]);
   one.put('a.txt', 'two\n');
   one.save('second');
   one.git('push', '-q');
   const two = join(folder, 'two');
   const head = () => execFileSync('git', ['-C', two, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim();
   await undoable(two, { kind: 'pull', what: '' }, [], () => pull(two));
   assert.equal(head(), 'second');
   // A file changed since that the pull changed too: said in plain words, and it can be undone after. VI: File sửa sau đó mà lần pull cũng đã đổi: nói bằng lời dễ hiểu, và sau đó vẫn hoàn tác được.
   writeFileSync(join(two, 'a.txt'), 'mine\n');
   await assert.rejects(undoLast(two, await undoOf(two)), /The pull was not undone: you have since changed a file/);
   assert.equal(readFileSync(join(two, 'a.txt'), 'utf8'), 'mine\n');
   // Put back as it was, but with another time: that is no change. VI: Trả lại như cũ nhưng giờ khác: đó không phải là thay đổi.
   writeFileSync(join(two, 'a.txt'), 'two\n');
   utimesSync(join(two, 'a.txt'), new Date(2020, 1, 1), new Date(2020, 1, 1));
   await undoLast(two, await undoOf(two));
   assert.equal(head(), 'first');
   assert.equal(readFileSync(join(two, 'a.txt'), 'utf8'), 'one\n');
   execFileSync('git', ['-C', two, '-c', 'user.name=T', '-c', 'user.email=t@e', 'commit', '-q', '--allow-empty', '-m', 'mine']);
   await assert.rejects(pull(two), /cannot be fast-forwarded/);
   assert.equal(head(), 'mine');

   one.put('a.txt', 'three\n');
   await stage(one.root, ['a.txt']);
   await undoable(one.root, { kind: 'commit', what: 'third' }, [], () => commit(one.root, 'third'));
   one.git('push', '-q');
   await assert.rejects(undoLast(one.root, await undoOf(one.root)), /has been pushed/);
   assert.equal(one.git('log', '-1', '--format=%s').trim(), 'third');
});

test('the mark of a change moves with its content', async () => {
   const { root, put, save } = repository();
   put('a.txt', 'one\n');
   save('first');
   put('a.txt', 'two\n');
   const mark = async () => (await sourceStatus(root, 'main')).unstaged[0].mark;
   const first = await mark();
   assert.equal(await mark(), first);
   put('a.txt', 'three\n');
   assert.notEqual(await mark(), first);
   await stage(root, ['a.txt']);
   assert.ok((await sourceStatus(root, 'main')).staged[0].mark);
});

test('the branch and the counts read alone are those of the whole state', async () => {
   const { root, git, put, save } = repository('head');
   assert.deepEqual(await headOf(root), { branch: 'main', ahead: 0, behind: 0, changed: 0 });
   for (const name of ['a.txt', 'b.txt', 'c.txt']) put(name, `${name}\n`.repeat(20));
   save('first');
   git('clone', '-q', '--bare', '.', join(folder, 'head-origin.git'));
   git('remote', 'add', 'origin', join(folder, 'head-origin.git'));
   save('theirs');
   git('push', '-q', '-u', 'origin', 'main');
   git('reset', '-q', '--hard', 'HEAD~1');
   save('mine');
   save('mine too');
   // Staged and changed again is one file, and a rename is one. VI: File đã stage rồi sửa tiếp là một file, và đổi tên cũng là một.
   put('a.txt', 'staged\n');
   git('add', 'a.txt');
   put('a.txt', 'staged, then more\n');
   git('mv', 'b.txt', '1 renamed.txt');
   mkdirSync(join(root, 'new'));
   for (const name of ['new/một.txt', 'new/2 two.txt']) put(name, 'new\n');
   const { branch, ahead, behind, staged, unstaged } = await sourceStatus(root, 'main');
   // The table of git status asks for the changes alone, and for the lines of new files. VI: Bảng git status chỉ hỏi các thay đổi, kèm số dòng của file mới.
   const counted = await changesOf(root, true);
   assert.deepEqual(counted.unstaged.filter(({ status }) => status === '?').map(({ lines }) => lines), [1, 1]);
   assert.deepEqual({ staged: counted.staged, unstaged: counted.unstaged.map(({ lines, ...one }) => one) }, { staged, unstaged });
   const head = await headOf(root);
   assert.deepEqual(head, { branch: 'main', ahead: 2, behind: 1, changed: 4 });
   assert.deepEqual(head, { branch, ahead, behind, changed: new Set([...staged, ...unstaged].map(({ path }) => path)).size });
   git('checkout', '-q', '--detach');
   assert.deepEqual(await headOf(root), { branch: '', ahead: 0, behind: 0, changed: 4 });
});

test('switching goes to the newest main branch, another branch or a new one, and never with changes not committed', async () => {
   const one = repository('switch');
   one.put('a.txt', 'one\n');
   one.save('first');
   const origin = join(folder, 'switch-origin.git');
   execFileSync('git', ['clone', '-q', '--bare', one.root, origin]);
   one.git('remote', 'add', 'origin', origin);
   one.git('push', '-q', '-u', 'origin', 'main');
   one.git('switch', '-q', '-c', 'old');
   // Main moves on elsewhere. VI: Nhánh chính đi tiếp ở nơi khác.
   const other = join(folder, 'switch-other');
   execFileSync('git', ['clone', '-q', origin, other]);
   writeFileSync(join(other, 'b.txt'), 'two\n');
   for (const args of [['config', 'user.name', 'Test'], ['config', 'user.email', 't@example.com'], ['add', '-A'], ['commit', '-q', '-m', 'second'], ['push', '-q']]) execFileSync('git', ['-C', other, ...args]);
   const at = () => [one.git('branch', '--show-current').trim(), one.git('log', '-1', '--format=%s').trim()];
   assert.deepEqual({ ...(await branchesOf(one.root, 'origin/main')), names: [] }, { base: 'origin/main', main: 'main', names: [] });
   assert.deepEqual((await branchesOf(one.root, 'main')).main, 'main');

   one.put('a.txt', 'mine\n');
   await assert.rejects(switchBranch(one.root, 'main', 'origin/main', false), /1 file is not committed/);
   assert.deepEqual([at(), one.read('a.txt')], [['old', 'first'], 'mine\n']);
   one.git('checkout', '-q', '--', 'a.txt');
   one.put('notes.txt', 'not in Git\n');

   await switchBranch(one.root, 'fresh', 'origin/main', true);
   assert.deepEqual(at(), ['fresh', 'second']);
   await assert.rejects(switchBranch(one.root, 'old', 'origin/main', true), /already exists/);
   await assert.rejects(switchBranch(one.root, '--detach', 'origin/main', false), /Not a valid branch name/);
   await switchBranch(one.root, 'old', 'origin/main', false);
   assert.deepEqual(at(), ['old', 'first']);
   await switchBranch(one.root, 'main', 'origin/main', false);
   assert.deepEqual(at(), ['main', 'second']);
   assert.equal(one.read('notes.txt'), 'not in Git\n');
});

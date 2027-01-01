// The merge of a job on this computer, on real repositories (DTD-2460): each reason it is refused for, that the folder of the project is byte for
// byte as before then, also when git breaks off in the middle, and that nothing is ever pushed.
// VI: Việc gộp ngay trên máy này, trên repository thật (DTD-2460): từng lý do bị từ chối, khi đó thư mục của dự án giống hệt như trước đến từng byte,
// VI: kể cả khi git hỏng giữa chừng, và không bao giờ đẩy gì đi.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, test } from 'node:test';

const { mergeHere } = createRequire(import.meta.url)('../dist/ai/merge-here.js');
const folder = mkdtempSync(join(tmpdir(), 'flowie-merge-here-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

let made = 0;
// A project on main, with an origin Flowie knows no service for, and the finished work of a job on its branch. VI: Một dự án ở nhánh main, có origin không thuộc dịch vụ nào Flowie biết, và phần việc đã xong nằm trên nhánh của nó.
function project(change = (put) => (put('a.txt', 'one\nTWO\nthree\n'), put('new/deep/b.txt', 'new\n'))) {
   const [root, far] = [join(folder, `repo-${++made}`), join(folder, `far-${made}.git`)];
   mkdirSync(root);
   const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
   const put = (file, text) => (mkdirSync(join(root, file, '..'), { recursive: true }), writeFileSync(join(root, file), text));
   const save = (message) => (git('add', '-A'), git('commit', '-q', '-m', message));
   git('init', '-q', '-b', 'main');
   for (const [key, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', key, value);
   put('a.txt', 'one\ntwo\nthree\n');
   put('old.txt', 'old\n');
   put('.gitignore', '*.env\n');
   save('first');
   execFileSync('git', ['init', '-q', '--bare', '-b', 'main', far]);
   git('remote', 'add', 'origin', far);
   git('push', '-q', 'origin', 'main');
   git('switch', '-q', '-c', 'job');
   change(put, git, root);
   save('the work');
   const work = git('rev-parse', 'HEAD');
   git('switch', '-q', 'main');
   return { root, git, put, save, work, press: (main = 'main') => mergeHere(root, main, work, 'Merge KV-1: change'), far: () => execFileSync('git', ['-C', far, 'for-each-ref'], { encoding: 'utf8' }) };
}
// Every file with its text, the index, the branch and its commit. VI: Mọi file kèm nội dung, index, nhánh và commit của nhánh.
const whole = ({ root, git }) => {
   const files = (dir) => readdirSync(dir).filter((name) => name !== '.git').flatMap((name) => (statSync(join(dir, name)).isDirectory() ? [`${relative(root, join(dir, name))}/`, ...files(join(dir, name))] : [`${relative(root, join(dir, name))}: ${readFileSync(join(dir, name), 'utf8')}`]));
   return { files: files(root), head: git('rev-parse', 'HEAD'), on: git('rev-parse', '--abbrev-ref', 'HEAD'), index: git('ls-files', '-s'), status: git('status', '--porcelain') };
};
const refused = async (one, words, press = one.press) => {
   const [was, far] = [whole(one), one.far()];
   await assert.rejects(press(), ({ en, vi }) => (assert.match(en ?? '', words), assert.match(en, /^Nothing was merged\./), assert.match(vi, /^Chưa gộp gì\./), true));
   assert.deepEqual([whole(one), one.far()], [was, far]);
};

test('the work goes into main by one merge commit, and nothing is pushed', async () => {
   const one = project();
   const [first, far] = [one.git('rev-parse', 'HEAD'), one.far()];
   const commit = await one.press();
   assert.deepEqual([one.git('rev-parse', 'HEAD'), one.git('log', '-1', '--format=%P %s')], [commit, `${first} ${one.work} Merge KV-1: change`]);
   assert.deepEqual([readFileSync(join(one.root, 'a.txt'), 'utf8'), one.git('status', '--porcelain'), one.far()], ['one\nTWO\nthree\n', '', far]);
   // Pressed again, or merged by hand before: it is in, and no second commit is made. VI: Bấm lại, hoặc đã tự gộp từ trước: phần việc đã nằm trong đó, không tạo commit thứ hai.
   assert.equal(await one.press(), commit);
});

test('main has gone on: what fits is joined, and what does not is named before a file is touched', async () => {
   const fits = project();
   fits.put('other.txt', 'mine\n');
   fits.save('mine');
   await fits.press();
   assert.deepEqual([existsSync(join(fits.root, 'other.txt')), readFileSync(join(fits.root, 'new/deep/b.txt'), 'utf8')], [true, 'new\n']);
   const clash = project();
   clash.put('a.txt', 'one\nmine\nthree\n');
   clash.save('mine');
   await refused(clash, /main changed the same lines as this job in a\.txt\./);
});

test('a folder with changes is left alone: changed, staged, deleted or new files', async () => {
   for (const [change, name] of [
      [(one) => one.put('old.txt', 'mine\n'), 'old.txt'],
      [(one) => (one.put('a.txt', 'mine\n'), one.git('add', 'a.txt')), 'a.txt'],
      [(one) => rmSync(join(one.root, 'old.txt')), 'old.txt'],
      [(one) => (one.git('config', 'status.showUntrackedFiles', 'no'), one.put('notes/mine.txt', 'mine\n')), 'notes/mine.txt'],
   ]) {
      const one = project();
      change(one);
      await refused(one, new RegExp(`changes that are not committed: ${name}\\.`));
   }
});

test('another branch, no branch and a merge that is still open are refused', async () => {
   const other = project();
   other.git('switch', '-q', '-c', 'mine');
   await refused(other, /is on the branch mine\. Switch to main/);
   const none = project();
   none.git('switch', '-q', '--detach');
   await refused(none, /is on no branch/);
   const open = project();
   open.git('merge', '-q', '--no-ff', '--no-commit', '-s', 'ours', 'job');
   await refused(open, /A merge is still open/);
   const gone = project();
   await refused(gone, /commit of this job is no longer there/, () => mergeHere(gone.root, 'main', '0'.repeat(39) + '1', 'x'));
});

test('a file git ignores here is never written over', async () => {
   const one = project((put, git) => (put('local.env', 'from the bot\n'), git('add', '-f', 'local.env')));
   one.put('local.env', 'my own secret\n');
   await refused(one, /already has local\.env, which is not in git/);
   assert.equal(readFileSync(join(one.root, 'local.env'), 'utf8'), 'my own secret\n');
});

// A filter that fails stops git after it has written the files before it. VI: Một filter bị lỗi làm git dừng khi đã ghi các file đứng trước nó.
const broken = (more = () => {}) => {
   const one = project((put, git) => (rmSync(join(git('rev-parse', '--show-toplevel'), 'old.txt')), put('.gitattributes', 'z.bin filter=bad\n'), put('a.txt', 'one\nTWO\n'), put('new/deep/b.txt', 'new\n'), put('z.bin', 'z\n')));
   one.git('config', 'filter.bad.required', 'true');
   one.git('config', 'filter.bad.clean', 'cat');
   one.git('config', 'filter.bad.smudge', 'false');
   more(one);
   return one;
};
test('git breaks off in the middle: the folder is as it was, and it can be pressed again', async () => {
   const one = broken();
   await refused(one, /The folder of the project is as it was\. Git said: /);
   one.git('config', 'filter.bad.smudge', 'cat');
   await one.press();
   assert.deepEqual([existsSync(join(one.root, 'old.txt')), readFileSync(join(one.root, 'z.bin'), 'utf8'), one.git('status', '--porcelain')], [false, 'z\n', '']);
});

// Git writes CRLF here while it stores LF, as on most Windows computers. VI: Ở đây git ghi CRLF nhưng lưu LF, như trên đa số máy Windows.
test('git breaks off where it changes the line ends: the folder is as it was', async () => {
   const one = broken(({ git, root }) => {
      git('config', 'core.autocrlf', 'true');
      for (const file of ['a.txt', 'old.txt', '.gitignore']) rmSync(join(root, file));
      git('checkout', '-q', '--', '.');
      assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'one\r\ntwo\r\nthree\r\n');
      assert.equal(git('status', '--porcelain'), '');
   });
   await refused(one, /The folder of the project is as it was\./);
});

test('links and a submodule: what the merge made is taken back, and where a link leads is never touched', async () => {
   const one = broken();
   const { root, git } = one;
   // Made in the index, as a computer may not let a test make links. VI: Tạo trong index, vì có máy không cho bài thử tạo liên kết.
   git('config', 'filter.bad.smudge', 'cat');
   git('switch', '-q', 'job');
   const to = execFileSync('git', ['-C', root, 'hash-object', '-w', '--stdin'], { input: 'notes/keep.txt', encoding: 'utf8' }).trim();
   git('update-index', '--add', '--cacheinfo', `120000,${to},link`, '--cacheinfo', `160000,${one.work},part`);
   git('commit', '-q', '-m', 'links');
   const work = git('rev-parse', 'HEAD');
   git('reset', '-q', '--hard');
   git('switch', '-q', 'main');
   one.put('notes/keep.txt', 'mine\n');
   one.save('notes');
   git('config', 'filter.bad.smudge', 'false');
   await refused(one, /The folder of the project is as it was\./, () => mergeHere(root, 'main', work, 'x'));
   assert.equal(readFileSync(join(root, 'notes/keep.txt'), 'utf8'), 'mine\n');
});

test('what the person writes while it merges is theirs: it is not taken back', async () => {
   // The filter stands for the person, who saves a file just before git stops. VI: Filter đóng vai người dùng, lưu một file ngay trước khi git dừng.
   const one = broken(({ git, root }) => git('config', 'filter.bad.smudge', `sh -c 'echo mine > "${join(root, 'a.txt').replaceAll('\\', '/')}"; exit 1'`));
   await assert.rejects(one.press(), ({ en }) => (assert.match(en, /still differs in: a\.txt\. Look at those files/), true));
   assert.equal(readFileSync(join(one.root, 'a.txt'), 'utf8'), 'mine\n');
   assert.deepEqual([one.git('status', '--porcelain'), existsSync(join(one.root, 'old.txt')), existsSync(join(one.root, 'new'))], ['M a.txt', true, false]);
});

test('a hook that fails after the merge does not undo it', async () => {
   const one = project();
   writeFileSync(join(one.root, '.git/hooks/post-merge'), '#!/bin/sh\nexit 1\n');
   chmodSync(join(one.root, '.git/hooks/post-merge'), 0o755);
   const commit = await one.press();
   assert.deepEqual([one.git('rev-parse', 'HEAD'), one.git('status', '--porcelain')], [commit, '']);
});

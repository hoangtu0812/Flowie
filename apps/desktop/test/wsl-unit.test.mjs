// Projects inside WSL run the git of their Linux (DTD-2301), here through a stand-in for wsl.exe.
// VI: Dự án trong WSL chạy git của bản Linux chứa nó (DTD-2301), ở đây qua một wsl.exe giả.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const load = createRequire(import.meta.url);
const linux = realpathSync.native(mkdtempSync(join(tmpdir(), 'flowie-wsl-')));
process.env.FLOWIE_WSL_PATH = fileURLToPath(new URL('./fake-wsl.mjs', import.meta.url));
process.env.FAKE_LINUX = linux;
const { commonDir, git, gitBytes, gitPaths, listWorktrees, mergedHead, NoLinux, removeWorktree, unsavedWork } = load('../dist/ai/git.js');
const { searchFiles } = load('../dist/ai/search.js');
const { fileInChatRoot } = load('../dist/ai/chat-file.js');
const { isFile, modesOf, programsIn, setMode } = load('../dist/ai/disk.js');
const { switchBranch } = load('../dist/ai/history.js');
const { pullEvents, pullNumberOf } = load('../dist/ai/hosting.js');
const { applyRows, openDiff } = load('../dist/ai/patch.js');
const { openFile, saveFile } = load('../dist/ai/file-edit.js');
const { conflictOf } = load('../dist/ai/merge.js');
const { commit, discard, push, readWorktreeFile, stage, unstage } = load('../dist/ai/source.js');
const { undoable, undoOf } = load('../dist/ai/undo.js');
const { linuxPath, windowsPath } = load('../dist/ai/wsl.js');
const { isRunning } = load('../dist/ai/wsl-program.js');
const { Workspaces } = load('../dist/ai/workspaces.js');
const { WorktreePulls } = load('../dist/mobile/machine.js');

const HOST = '//wsl.localhost/Test';
const ROOT = `${HOST}/a b/-dự án`;
const real = join(linux, 'a b', '-dự án');
const state = ({ on = true, ...how } = {}) => {
   writeFileSync(join(linux, 'state.json'), JSON.stringify(how));
   if (on) writeFileSync(join(linux, 'on'), '');
   else rmSync(join(linux, 'on'), { force: true });
};
const calls = () => readFileSync(join(linux, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const forget = () => writeFileSync(join(linux, 'calls.jsonl'), '');
const reads = () => calls().filter(({ args }) => args.includes('--exec'));
const inside = (...args) => execFileSync('git', ['-C', real, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

mkdirSync(real, { recursive: true });
inside('init', '-q', '-b', 'main');
for (const [key, value] of [['user.name', 'M'], ['user.email', 'm@example.com'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) inside('config', key, value);
writeFileSync(join(real, 'one.txt'), 'one\n');
writeFileSync(join(real, 'run.sh'), '#!/bin/sh\n');
inside('add', '-A');
inside('commit', '-qm', 'first');
beforeEach(() => (state(), forget()));
after(() => rmSync(linux, { recursive: true, force: true, maxRetries: 5 }));

test('every argument reaches the git in Linux as it is, with only what Flowie means to pass on', async () => {
   const odd = ['a b', '-x', '$HOME', '`id`', '"q"', "it's", 'a\\b', '*', 'Tiếng Việt', '; ls', ''];
   await git(ROOT, 'log', '--format=%s', ...odd).catch(() => {});
   const [{ args, env }] = calls();
   assert.deepEqual(args, ['-d', 'Test', '--cd', '/', '--exec', 'git', '-c', 'gc.worktreePruneExpire=never', '-C', '/a b/-dự án', 'log', '--format=%s', ...odd]);
   // Nothing in there may wait for an answer. VI: Không gì trong đó được chờ câu trả lời.
   assert.deepEqual(env, { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', SSH_ASKPASS: '/bin/false', SSH_ASKPASS_REQUIRE: 'force' });
});

test('paths are turned round both ways, and a worktree keeps its id whichever way the host is written', async () => {
   for (const [folder, path] of [[ROOT, '/a b/-dự án'], ['\\\\wsl$\\Test\\home\\me', '/home/me'], [HOST, '/'], ['C:/work/app', 'C:/work/app']]) assert.equal(linuxPath(folder), path);
   assert.equal(windowsPath('\\\\wsl$\\Test\\home', '/home/me'), '//wsl$/Test/home/me');
   assert.equal(windowsPath('C:/work', '/home/me'), '/home/me');
   assert.equal(windowsPath(ROOT, '/a b/x/.git/worktrees/one/C:/Users/me/one'), 'C:/Users/me/one', 'a worktree that Windows made');
   assert.equal(await commonDir(ROOT), `${ROOT}/.git`);
   assert.deepEqual((await listWorktrees(ROOT)).map(({ path }) => path), [ROOT]);
   assert.match((await gitPaths(ROOT, 'index'))[0].replaceAll('\\', '/'), /\/wsl\.localhost\/Test\/a b\/-dự án\/\.git\/index$/);
});

test('bytes, staging in folders, commits and searching go through the same git', async () => {
   mkdirSync(join(real, 'sub'), { recursive: true });
   writeFileSync(join(real, 'sub', 'mới.txt'), 'tìm tôi\r\n');
   await stage(ROOT, ['sub/mới.txt']);
   await commit(ROOT, 'second');
   assert.deepEqual(await gitBytes(ROOT, ['show', 'HEAD:sub/mới.txt']), Buffer.from('tìm tôi\r\n'));
   assert.deepEqual((await searchFiles(ROOT, 'tìm')).lines.map(({ path, line }) => [path, line]), [['sub/mới.txt', 1]]);
   assert.ok(reads().every(({ args }) => args[1] === 'Test'));
});

test('a Linux that is gone, has no git, or cannot sign in is told in the words of the person', async () => {
   for (const utf16 of [false, true]) {
      state({ utf16 });
      // Only on Windows can a program end with the code wsl.exe has for its own failures; elsewhere 255 is left of it, which ssh uses too.
      // VI: Chỉ trên Windows chương trình mới thoát được bằng mã mà wsl.exe dùng cho lỗi của chính nó; nơi khác chỉ còn 255, mã mà ssh cũng dùng.
      if (process.platform === 'win32') await assert.rejects(git('//wsl.localhost/Mất/home', 'status'), (cause) => cause instanceof NoLinux && cause.vi === 'WSL không mở được Mất: Không có bản phân phối nào với tên đã cho.');
      assert.equal(await isRunning('test'), true);
   }
   state({ noGit: true });
   await assert.rejects(git(ROOT, 'status'), (cause) => cause instanceof NoLinux && /Test chưa có git/.test(cause.vi));
   // Such a folder must not be added as one without git. VI: Thư mục như vậy không được thêm vào như thư mục không có git.
   const store = { get: () => ({ repos: [] }), update: () => assert.fail('it was added') };
   await assert.rejects(new Workspaces(store).addRepo(ROOT), NoLinux);
   state();
   inside('remote', 'add', 'origin', 'https://khong-co.invalid/x.git');
   await assert.rejects(push(ROOT), (cause) => /^Chưa lấy về hay đẩy lên được gì.*DNS trong Test, không phải Flowie/.test(cause.vi) && /khong-co\.invalid/.test(cause.vi));
   inside('remote', 'remove', 'origin');
});

test('what a removal would lose is seen as git in Linux sees it, and a check that fails refuses', async (t) => {
   const clean = await unsavedWork(ROOT);
   assert.equal(clean.files, 0);
   const seen = async (what, change, back) => {
      change();
      assert.equal((await unsavedWork(ROOT)).files, 1, what);
      back();
      assert.equal((await unsavedWork(ROOT)).files, 0, `${what}, put back`);
   };
   await seen('a file git does not follow', () => writeFileSync(join(real, 'new'), ''), () => unlinkSync(join(real, 'new')));
   await t.test('run permission and links', { skip: process.platform === 'win32' && 'Windows has no run permission to change; tried by hand in Ubuntu' }, async () => {
      await seen('a run permission', () => chmodSync(join(real, 'run.sh'), 0o755), () => chmodSync(join(real, 'run.sh'), 0o644));
      symlinkSync('one.txt', join(real, 'link'));
      inside('add', 'link');
      inside('commit', '-qm', 'link');
      const point = (to) => (unlinkSync(join(real, 'link')), symlinkSync(to, join(real, 'link')));
      await seen('a link that points elsewhere', () => point('run.sh'), () => point('one.txt'));
   });
   assert.equal((await unsavedWork(ROOT)).commits, Number(inside('rev-list', '--count', 'HEAD')), 'commits pushed nowhere');
   assert.equal(await mergedHead(ROOT, 'main', 'main'), undefined);
   state({ noGit: true });
   await assert.rejects(unsavedWork(ROOT), NoLinux);
});

test('a worktree is removed by the git in Linux, without forcing it', async () => {
   inside('worktree', 'add', '-q', '-b', 'side', join(linux, 'side'));
   const path = `${HOST}/side`;
   writeFileSync(join(linux, 'side', 'new'), '');
   await assert.rejects(removeWorktree(ROOT, path, false), /modified or untracked/);
   assert.ok((await listWorktrees(ROOT)).some((one) => one.path === path));
   unlinkSync(join(linux, 'side', 'new'));
   await removeWorktree(ROOT, path, false);
   assert.ok(!(await listWorktrees(ROOT)).some((one) => one.path === path));
});

test('discarding, switching branch and pulling go through the git in Linux, and new files are removed there', async (t) => {
   const upstream = join(linux, 'upstream.git');
   execFileSync('git', ['clone', '-q', '--bare', real, upstream]);
   inside('remote', 'add', 'origin', upstream);
   t.after(() => inside('remote', 'remove', 'origin'));
   inside('fetch', '-q');
   inside('branch', '-q', '-u', 'origin/main');
   writeFileSync(join(real, 'one.txt'), 'changed\n');
   mkdirSync(join(real, 'thư mục', 'con'), { recursive: true });
   writeFileSync(join(real, 'thư mục', 'con', '-x'), '');
   assert.deepEqual([...(await modesOf(ROOT, ['one.txt', 'thư mục', 'none']))].map(([file, mode]) => [file, isFile(mode)]), [['one.txt', true], ['thư mục', false]]);
   await discard(ROOT, ['one.txt', 'thư mục/con/-x', 'thư mục']);
   assert.equal(inside('status', '--porcelain'), '');
   assert.equal(existsSync(join(real, 'thư mục')), false);

   writeFileSync(join(real, 'one.txt'), 'zero\none\n');
   const { text, version } = await openDiff(ROOT, 'one.txt', false);
   await applyRows(ROOT, 'one.txt', 'discard', version, [text.split('\n').indexOf('+zero')]);
   assert.equal(inside('status', '--porcelain'), '');
   await setMode(ROOT, 'one.txt', 0o444);
   assert.equal(statSync(join(real, 'one.txt')).mode & 0o222, 0);
   await setMode(ROOT, 'one.txt', 0o644);

   await switchBranch(ROOT, 'việc', 'origin/main', true);
   assert.equal(inside('branch', '--show-current'), 'việc');
   inside('commit', '-q', '--allow-empty', '-m', 'from elsewhere');
   inside('push', '-q', 'origin', 'HEAD:main');
   await switchBranch(ROOT, 'main', 'origin/main', false);
   assert.equal(inside('log', '-1', '--format=%s'), 'from elsewhere', 'the main branch at its newest');
   inside('branch', '-q', '--unset-upstream');
});

test('a name with a backslash is one file in Linux: it is refused, and the file Windows would take it for is left alone', async () => {
   mkdirSync(join(real, 'a'));
   writeFileSync(join(real, 'a', 'b'), 'kept\n');
   inside('add', 'a/b');
   inside('commit', '-qm', 'a/b');
   writeFileSync(join(real, 'a', 'b'), 'work\n');
   writeFileSync(join(real, 'one.txt'), 'work\n');
   if (process.platform !== 'win32') writeFileSync(join(real, 'a\\b'), 'new\n');
   const before = inside('status', '--porcelain');
   forget();
   const refused = (cause) => /a\\b/.test(cause.vi) && /terminal Test/.test(cause.vi) && /nothing was done.*Test terminal/.test(cause.en);
   const at = { kind: 'discard', what: 'x' };
   // The good name comes first: nothing is done by halves. VI: Tên hợp lệ đứng trước: không làm nửa chừng.
   for (const act of [discard, stage, unstage]) await assert.rejects(async () => act(ROOT, ['one.txt', 'a\\b']), refused);
   for (const act of [() => openDiff(ROOT, 'a\\b', false), () => applyRows(ROOT, 'a\\b', 'discard', '', [0]), () => conflictOf(ROOT, 'a\\b'), () => openFile(ROOT, 'a\\b'), () => readWorktreeFile(ROOT, 'a\\b'), () => saveFile(ROOT, 'a\\b', 'x', '')]) await assert.rejects(async () => act(), refused);
   assert.deepEqual(calls(), [], 'refused before Linux is asked for anything');
   await assert.rejects(undoable(ROOT, at, ['a\\b'], () => discard(ROOT, ['a\\b'])), refused);
   assert.equal(inside('status', '--porcelain'), before);
   assert.equal(readFileSync(join(real, 'a', 'b'), 'utf8'), 'work\n');
   if (process.platform !== 'win32') {
      assert.equal(readFileSync(join(real, 'a\\b'), 'utf8'), 'new\n');
      unlinkSync(join(real, 'a\\b'));
      writeFileSync(join(real, 'q?x:y'), 'new\n');
      await undoable(ROOT, at, ['q?x:y'], () => discard(ROOT, ['q?x:y']));
      assert.equal(await undoOf(ROOT), undefined, 'Windows could not write it back');
   }
   inside('checkout', '-q', '--', '.');
});

test('a file of a project inside WSL is inside it, by the letters Linux goes by', () => {
   const root = '\\\\wsl.localhost\\Test\\home\\app';
   assert.equal(fileInChatRoot(root, `${root}\\src\\Một.ts`), 'src/Một.ts');
   for (const file of [root, `${root}-other\\x`, root.replace('app', 'APP') + '\\x']) assert.equal(fileInChatRoot(root, file), undefined);
});

test('programs in Linux that use a folder are named before it is removed', async () => {
   state({ find: '/proc/12\n/proc/12\n/proc/7\n', grep: '/proc/12/comm:node\n/proc/7/comm:my: app\n' });
   assert.deepEqual(await programsIn(`${HOST}/a [b]*/c`), ['node (12)', 'my: app (7)']);
   const [{ args }] = calls();
   assert.deepEqual(args.filter((_, index) => args[index - 1] === '-lname'), ['/a \\[b\\]\\*/c', '/a \\[b\\]\\*/c/*']);
   state();
   assert.deepEqual(await programsIn(ROOT), []);
});

test('a worktree that the git of Windows made inside WSL is told how to be put right, and nothing is written', async () => {
   state({ says: `fatal: not a git repository: ${ROOT}/.git/worktrees/one\n` });
   await assert.rejects(git(`${HOST}/it's`, 'status'), (cause) => cause.en.endsWith("git -C '/a b/-dự án' worktree repair '/it'\\''s'"));
   assert.equal(calls().length, 1);
});

test('a script of a repository made in Linux keeps its run permission in a commit made on Windows', { skip: process.platform !== 'win32' && 'permissions are seen here' }, async () => {
   const folder = join(linux, 'drive');
   execFileSync('git', ['clone', '-q', real, folder]);
   for (const line of [['config', 'core.fileMode', 'true'], ['config', 'user.name', 'M'], ['config', 'user.email', 'm@example.com'], ['update-index', '--chmod=+x', 'run.sh'], ['commit', '-qm', 'run']]) execFileSync('git', ['-C', folder, ...line]);
   writeFileSync(join(folder, 'run.sh'), '#!/bin/sh\necho\n');
   await stage(folder, ['run.sh']);
   await commit(folder, 'changed');
   assert.match(await git(folder, 'ls-tree', 'HEAD', 'run.sh'), /^100755 /);
});

test('gh is asked from a folder that holds the remotes alone, without the sign-in in an address', async () => {
   const gh = join(linux, 'gh.mjs');
   writeFileSync(gh, `import { execFileSync } from 'node:child_process'; import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(join(linux, 'gh.log'))}, JSON.stringify([process.cwd(), execFileSync('git', ['config', '--get-regexp', '^remote']).toString().trim()]) + '\\n');
console.log(JSON.stringify([{ number: 7, state: 'OPEN', isDraft: false }]));`);
   process.env.FLOWIE_GH_PATH = gh;
   inside('remote', 'add', 'origin', 'https://me:s3cret@github.com/our/app.git');
   try {
      const found = await Promise.all([pullNumberOf(ROOT, 'main'), pullNumberOf(ROOT, 'main')]);
      assert.deepEqual(found.map((one) => one?.number), [7, 7]);
      for (const line of readFileSync(join(linux, 'gh.log'), 'utf8').trim().split('\n')) {
         const [folder, remotes] = JSON.parse(line);
         assert.ok(!folder.includes('wsl.localhost'));
         assert.equal(remotes, 'remote.origin.url https://github.com/our/app.git');
      }
   } finally {
      delete process.env.FLOWIE_GH_PATH;
      inside('remote', 'remove', 'origin');
   }
});

test('reading for something else never starts a Linux that is off, nor keeps one running', async () => {
   const repo = { id: 'linux', path: ROOT, displayName: 'app', kind: 'git' };
   const folder = { id: 'windows', path: linux, displayName: 'other', kind: 'folder' };
   const store = { get: () => ({ repos: [repo, folder], worktreeMeta: {}, worktreeLineageById: {}, settings: {} }), update: () => {} };
   const workspaces = new Workspaces(store);
   const paths = async (wanted) => (await workspaces.list(wanted)).flatMap(({ worktrees }) => worktrees.map(({ path }) => path));
   const all = [ROOT, linux];
   state({ on: false });
   assert.deepEqual(await paths(), all, 'the first look reads it');
   state({ on: false });
   forget();
   assert.deepEqual(await paths(), all, 'the window came to the front');
   assert.deepEqual(await workspaces.merged(), []);
   await assert.rejects(pullEvents(ROOT, 'pr'), /that Linux is off/);
   assert.deepEqual(reads(), []);
   state({ on: true });
   forget();
   assert.deepEqual(await paths(`windows::${linux}`), all, 'work on another project');
   assert.deepEqual(calls(), [], 'it is not even asked about');
   await paths();
   assert.ok(reads().length, 'read again while it runs anyway');
   state({ on: false });
   forget();
   assert.deepEqual(await paths(`linux::${ROOT}`), all, 'work on this very project');
   assert.ok(reads().length);

   // One that cannot be read is not tried again for other work either. VI: Dự án không đọc được cũng không bị thử lại vì việc khác.
   state({ noGit: true });
   forget();
   const broken = new Workspaces(store);
   assert.match((await broken.list())[0].errorVi, /chưa có git/);
   // The answer comes with the first of its two calls. VI: Câu trả lời có ngay từ lời gọi đầu trong hai lời gọi của nó.
   for (let tries = 0; reads().length < 2 && tries < 200; tries++) await new Promise((done) => setTimeout(done, 25));
   state({ on: false });
   forget();
   assert.match((await broken.list(`windows::${linux}`))[0].errorVi, /chưa có git/);
   assert.match((await broken.list())[0].errorVi, /chưa có git/);
   assert.deepEqual(await broken.merged(), []);
   assert.deepEqual(reads(), []);
   state();
   assert.equal((await broken.list())[0].worktrees.length, 1, 'read again once the person has that Linux open');

   state({ on: false });
   forget();
   const asked = [];
   const pulls = new WorktreePulls(() => {}, async (path) => (asked.push(path), 'main'), async () => undefined);
   pulls.update([{ id: 'a', path: ROOT }, { id: 'b', path: linux }]);
   for (let tries = 0; !pulls.get('b') && tries < 200; tries++) await new Promise((done) => setTimeout(done, 25));
   assert.deepEqual([asked, reads()], [[linux], []], 'a phone asking for the list');
});

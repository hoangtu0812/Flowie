// Reading a repository leaves it to the person (DTD-2301): no read holds index.lock, so a commit made meanwhile goes through; folders
// inside WSL are compared the short way; git's refusal of another account's folder says what to run; and a slow read is never doubled.
// VI: Việc đọc nhường repository cho người dùng (DTD-2301): không lần đọc nào giữ index.lock, nên commit lúc đó vẫn thành; thư mục trong WSL
// VI: được so theo cách ngắn; khi git từ chối thư mục của tài khoản khác thì nêu lệnh cần chạy; và lần đọc chậm không bao giờ bị chồng đôi.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const load = createRequire(import.meta.url);
const { asLinux, looking, NotOwned } = load('../dist/ai/git.js');
const { pull, switchBranch } = load('../dist/ai/history.js');
const { abortMerge, bringIn, resolveConflict } = load('../dist/ai/merge.js');
const { applyRows, openDiff } = load('../dist/ai/patch.js');
const { diffToCommit } = load('../dist/ai/commit-message.js');
const { discard, headOf, sourceStatus } = load('../dist/ai/source.js');
const { Workspaces } = load('../dist/ai/workspaces.js');
const { linuxOf } = load('../dist/ai/wsl.js');
const folder = mkdtempSync(join(tmpdir(), 'flowie-git-reads-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

const root = join(folder, 'repo');
mkdirSync(root);
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const FILES = ['a.txt', 'b.txt', 'c.txt'];
git('init', '-q', '-b', 'main');
for (const [key, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', key, value);
for (const name of FILES) writeFileSync(join(root, name), `${name}\n`);
writeFileSync(join(root, 'edited.md'), 'one\n');
writeFileSync(join(root, '.gitattributes'), '*.txt filter=slow\n');
git('add', '-A');
git('commit', '-q', '-m', 'first');
writeFileSync(join(root, 'edited.md'), 'two\n');
// Each file whose time changed takes git a tenth of a second to compare, as on a slow disk. VI: Mỗi file đổi giờ sửa khiến git mất một phần mười giây để so, như trên ổ đĩa chậm.
git('config', 'filter.slow.clean', 'sleep 0.1; cat');
let day = 0;
// Files whose time changed and whose content did not, as all of them look to git on the other side of WSL.
// VI: File đổi giờ sửa mà nội dung vẫn vậy, giống như mọi file trong mắt git ở phía bên kia của WSL.
const touch = () => (day++, FILES.forEach((name) => utimesSync(join(root, name), 1e9 + day * 86_400, 1e9 + day * 86_400)));
const run = (...args) => new Promise((done) => execFile('git', ['-C', root, ...args], (error, _out, said) => done({ ok: !error, said })));
const lock = join(root, '.git', 'index.lock');
async function heldBy(reading) {
   let ended = false, held = false;
   void reading.finally(() => (ended = true)).catch(() => {});
   while (!ended && !(held ||= existsSync(lock))) await sleep(5);
   return held;
}
const READS = {
   'the whole state': () => sourceStatus(root, 'main'),
   'the branch and the counts': () => headOf(root),
   'the diff of a file that only has a new time': () => openDiff(root, 'a.txt', false),
   'the diff for a commit message': () => diffToCommit(root),
};

test('a plain git diff holds index.lock, and a commit made meanwhile is refused', async () => {
   touch();
   const reading = run('--no-optional-locks', 'diff', '--numstat');
   assert.equal(await heldBy(reading), true);
   const { ok, said } = await run('commit', '-q', '--allow-empty', '-m', 'refused');
   assert.equal(ok, false);
   assert.match(said, /index\.lock/);
   await reading;
});
for (const [name, read] of Object.entries(READS))
   test(`${name} is read without index.lock, and a commit made meanwhile goes through`, async () => {
      touch();
      assert.equal(await heldBy(read()), false);
      touch();
      const reading = read();
      await sleep(100);
      const { ok, said } = await run('commit', '-q', '--allow-empty', '-m', name);
      assert.equal(ok, true, said);
      await reading;
   });
test('files with only a new time are not listed as changed', async () => {
   touch();
   const { unstaged, staged } = await sourceStatus(root, 'main');
   assert.deepEqual([staged, unstaged.map(({ path, added, removed }) => [path, added, removed])], [[], [['edited.md', 1, 1]]]);
   assert.equal((await openDiff(root, 'a.txt', false)).text.trim(), '');
});

test('only a folder inside WSL is compared by size and whole seconds, and keeps run permissions and line endings', () => {
   const linux = ['core.fileMode=false', 'core.autocrlf=false'];
   const short = (path) => {
      const is = asLinux(path).length > 0;
      for (const one of linux) assert.equal(asLinux(path).includes(one), is);
      for (const one of ['core.checkStat=minimal', 'core.trustctime=false', ...linux]) assert.equal(looking(path).includes(one), is);
      return is;
   };
   for (const path of ['\\\\wsl.localhost\\Ubuntu\\home\\me\\app', '//wsl.localhost/Ubuntu-24.04/home/me/app', '\\\\wsl$\\Debian\\srv', '//WSL.LOCALHOST/Ubuntu/x']) assert.equal(short(path), true, path);
   assert.equal(linuxOf('\\\\wsl.localhost\\Ubuntu-24.04\\home\\me'), 'Ubuntu-24.04');
   for (const path of ['C:/work/app', '\\\\server\\wsl$\\app', '//wsl.localhost.example.com/share/app', '/home/me/wsl.localhost/app']) assert.equal(short(path), false, path);
});

test('inside WSL nothing that writes files or makes a worktree runs, and it says where to do it', async () => {
   const inside = '//wsl.localhost/Ubuntu-26.04/home/me/app';
   const state = { repos: [{ id: 'w', path: inside, kind: 'git', displayName: 'app' }], settings: {} };
   const refused = (cause) => [cause.vi, cause.en].every((said) => /WSL.*Ubuntu-26\.04/.test(said ?? ''));
   for (const [what, act] of Object.entries({
      'discard': () => discard(inside, ['a.txt']),
      'discard of lines': () => applyRows(inside, 'a.txt', 'discard', '', [1]),
      'switch': () => switchBranch(inside, 'main', 'origin/main', false),
      'pull': () => pull(inside),
      'merge': () => bringIn(inside, 'main'),
      'a side of a conflict': () => resolveConflict(inside, 'a.txt', 'ours', ''),
      'giving up a merge': () => abortMerge(inside),
      'a new worktree': () => new Workspaces({ get: () => state, update: (change) => change(state) }).create({ repoId: 'w', name: 'x' }),
   }))
      await assert.rejects(act, refused, what);
});

test('a folder of another account says which command opens it, and is not added as one without git', async () => {
   const state = { repos: [], settings: {} };
   const workspaces = new Workspaces({ get: () => state, update: (change) => change(state) });
   const { id } = await workspaces.addRepo(root);
   // Git's own switch for its tests, and settings of its own: a build machine may trust every folder (`safe.directory = *`).
   // VI: Công tắc của chính git dành cho test của nó, và thiết lập riêng: máy build có thể tin mọi thư mục (`safe.directory = *`).
   const before = { ...process.env };
   writeFileSync(join(folder, 'no.gitconfig'), '');
   Object.assign(process.env, { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1', GIT_CONFIG_GLOBAL: join(folder, 'no.gitconfig'), GIT_CONFIG_SYSTEM: join(folder, 'no.gitconfig') });
   try {
      const refused = (cause) => cause instanceof NotOwned && [cause.vi, cause.en].every((said) => /git config --global --add safe\.directory .*repo/.test(said));
      await assert.rejects(headOf(root), refused);
      state.repos = [];
      await assert.rejects(workspaces.addRepo(root), refused);
      assert.deepEqual(state.repos, []);
      state.repos = [{ id, path: root, kind: 'git', displayName: 'repo' }];
      const [listed] = await workspaces.list();
      assert.match(listed.error, /belongs to another account.*safe\.directory/);
      assert.match(listed.errorVi, /thuộc về một tài khoản khác.*safe\.directory/);
   } finally {
      for (const name of ['GIT_TEST_ASSUME_DIFFERENT_OWNER', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM']) {
         if (before[name] === undefined) delete process.env[name];
         else process.env[name] = before[name];
      }
   }
});

test('a read is never doubled: calls share the one running, and an action gets exactly one more after it', async () => {
   const out = join(folder, 'once.mjs');
   await build({ entryPoints: ['src/ai-ui/once.ts'], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
   const { isReading, once } = await import(pathToFileURL(out).href);
   let reads = 0, now = 0, most = 0;
   const ends = [];
   const read = () => {
      most = Math.max(most, ++now);
      const mine = ++reads;
      return new Promise((done, fail) => ends.push({ done: () => (now--, done(mine)), fail: () => (now--, fail(new Error(`read ${mine}`))) }));
   };
   const polls = [once('a', false, read), once('a', false, read)];
   const asked = [once('a', true, read), once('a', true, read)];
   assert.equal(reads, 1);
   ends[0].done();
   assert.deepEqual(await Promise.all(polls), [1, 1]);
   await sleep(0);
   assert.equal(reads, 2);
   ends[1].done();
   assert.deepEqual(await Promise.all(asked), [2, 2]);
   assert.equal(isReading('a'), false);
   // A read that failed is not kept, and does not stop the one after it. VI: Lần đọc hỏng không bị giữ lại, và không chặn lần sau nó.
   const broken = assert.rejects(once('a', false, read), /read 3/);
   const later = once('a', true, read);
   ends[2].fail();
   await broken;
   await sleep(0);
   ends[3].done();
   assert.equal(await later, 4);
   assert.equal(most, 1);
});

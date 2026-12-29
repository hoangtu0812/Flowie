// Getting a new worktree ready (DTD-2275), without the app: which files are copied and which are refused, how the command ends,
// and that a copied file does not keep a merged worktree from being cleaned up.
// VI: Chuẩn bị worktree mới (DTD-2275), không cần app: file nào được chép và file nào bị từ chối, lệnh kết thúc ra sao, và file đã chép
// VI: không cản việc dọn một worktree đã merge.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
const { Store } = require('../dist/ai/store.js');
const { Workspaces } = require('../dist/ai/workspaces.js');
const { checkedPrepare, copyFiles, stepsOf } = require('../dist/ai/prepare.js');
const WINDOWS = process.platform === 'win32';
// The same class with a limit of one second, for the one test of the limit: a command of the others may be slow on a busy computer.
// VI: Cùng lớp đó với giới hạn một giây, chỉ cho test về giới hạn: lệnh của các test khác có thể chậm trên máy đang bận.
const hurried = () => {
   const paths = ['prepare', 'workspaces'].map((name) => require.resolve(`../dist/ai/${name}.js`));
   const kept = paths.map((path) => require.cache[path]);
   for (const path of paths) delete require.cache[path];
   process.env.FLOWIE_PREPARE_MS = '1000';
   try {
      return require(paths[1]).Workspaces;
   } finally {
      delete process.env.FLOWIE_PREPARE_MS;
      paths.forEach((path, index) => (require.cache[path] = kept[index]));
   }
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let home;
let made = 0;
before(async () => void (home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-prepare-')))));
// The stores write a moment after a change. VI: Store ghi sau khi đổi một lúc.
after(() => new Promise((resolve) => setTimeout(resolve, 600)).then(() => rm(home, { recursive: true, force: true, maxRetries: 5 })));

// A folder link: a junction on Windows, which needs no rights. VI: Liên kết thư mục: junction trên Windows, không cần quyền.
const link = (target, path) => symlinkSync(target, path, WINDOWS ? 'junction' : 'dir');
// A script the command runs, so it is the same on every system. VI: Một script để lệnh chạy, để giống nhau trên mọi hệ.
const script = (at, name, words) => {
   writeFileSync(join(at, name), words);
   return `node "${join(at, name)}"`;
};

async function project() {
   const at = join(home, `p${(made += 1)}`);
   const [origin, repo] = [join(at, 'origin.git'), join(at, 'repo')];
   mkdirSync(join(at, 'worktrees'), { recursive: true });
   git(at, 'init', '-q', '--bare', '-b', 'main', origin);
   git(at, 'clone', '-q', origin, repo);
   git(repo, 'config', 'user.name', 'T');
   git(repo, 'config', 'user.email', 't@e.com');
   git(repo, 'checkout', '-q', '-B', 'main');
   writeFileSync(join(repo, '.gitignore'), '.env\nnode_modules/\n*.local\n');
   writeFileSync(join(repo, 'a.txt'), 'a\n');
   git(repo, 'add', '.');
   git(repo, 'commit', '-q', '-m', 'first');
   git(repo, 'push', '-q', '-u', 'origin', 'main');
   git(repo, 'remote', 'set-head', 'origin', 'main');
   const store = new Store(join(at, 'state.json'));
   store.update((state) => {
      state.settings.workspaceDir = join(at, 'worktrees');
      state.settings.branchPrefix = 'none';
   });
   const workspaces = new Workspaces(store);
   const news = [];
   workspaces.preparing.changed = (id, setup) => news.push({ id, ...setup });
   const { id: repoId } = await workspaces.addRepo(repo);
   const prepared = (id) => store.get().worktreeMeta[id]?.prepared;
   const over = async (id) => {
      for (const until = Date.now() + 20_000; prepared(id)?.state === 'running'; await new Promise((resolve) => setTimeout(resolve, 50))) assert.ok(Date.now() < until, 'the command ends');
      return prepared(id);
   };
   return { at, repo, store, workspaces, repoId, news, prepared, over };
}

test('a path is taken only when it stays in the project', () => {
   for (const good of ['.env', 'config/app.local', './a/b', 'a//b', '..env', '.a.']) assert.ok(stepsOf(good), good);
   for (const bad of ['', '.', '..', '../a', 'a/../../b', '/etc/passwd', 'a/.. /b', 'a/.../b', ...(WINDOWS ? ['C:/a', 'C:a', '\\\\server\\a', 'a\\..\\..\\b', 'a.txt:stream'] : [])]) assert.equal(stepsOf(bad), undefined, bad);
   assert.deepEqual(checkedPrepare([' .env ', '', '.env', './config/a'], ' pnpm install '), { files: ['.env', 'config/a'], command: 'pnpm install' });
   assert.equal(checkedPrepare(['', ' '], ' '), undefined, 'nothing named turns it off');
   assert.throws(() => checkedPrepare(['../secret'], ''), /\.\.\/secret is outside the project/);
   assert.throws(() => checkedPrepare([], 'one\ntwo'), /single command line/);
});

test('files are copied to the same place; links, folders and what is there already are left alone', async () => {
   const at = join(home, 'copy');
   const [from, to, outside] = ['from', 'to', 'outside'].map((name) => join(at, name));
   for (const folder of [join(from, 'config'), join(from, 'web'), to, outside]) mkdirSync(folder, { recursive: true });
   writeFileSync(join(from, '.env'), 'KEY=main');
   writeFileSync(join(from, 'config', 'a.local'), 'a');
   writeFileSync(join(from, 'web', 'b.local'), 'b');
   writeFileSync(join(from, 'kept'), 'from main');
   writeFileSync(join(to, 'kept'), 'from the branch');
   writeFileSync(join(outside, 'secret'), 'secret');
   link(outside, join(from, 'linked'));
   // The branch has a link where the file's folder should be. VI: Nhánh có một liên kết ở chỗ đáng lẽ là thư mục của file.
   link(outside, join(to, 'web'));
   const skipped = await copyFiles(from, to, ['.env', 'config/a.local', 'kept', 'linked/secret', 'web/b.local', 'config', 'none', '../outside/secret']);
   assert.equal(readFileSync(join(to, '.env'), 'utf8'), 'KEY=main');
   assert.equal(readFileSync(join(to, 'config', 'a.local'), 'utf8'), 'a');
   assert.equal(readFileSync(join(to, 'kept'), 'utf8'), 'from the branch');
   assert.equal(existsSync(join(outside, 'b.local')), false, 'nothing is written through a link');
   assert.deepEqual(skipped.map(({ file, en }) => `${file} ${en}`), [
      'linked/secret goes through a link',
      'web/b.local goes through a link',
      'config is not a file',
      'none is not in the main worktree',
      '../outside/secret is outside the project',
   ]);
   assert.ok(!JSON.stringify(skipped).includes('KEY='), 'never what is in a file');
});

test('a new worktree gets the files and the command; one of a project without a setup is as before', async () => {
   const { at, repo, workspaces, repoId, news, over, prepared } = await project();
   const plain = await workspaces.create({ repoId, name: 'plain' });
   assert.equal(prepared(plain.id), undefined);
   assert.deepEqual(news, []);
   writeFileSync(join(repo, '.env'), 'KEY=main');
   workspaces.setPrepare(repoId, ['.env'], script(at, 'install.mjs', "import { readFileSync, writeFileSync } from 'node:fs'; console.log('installing'); writeFileSync('made.local', readFileSync('.env'));"));
   const one = await workspaces.create({ repoId, name: 'one', agent: 'claude', prompt: 'Go.' });
   assert.equal(one.prepared.state, 'running', 'the worktree is there while the command runs');
   assert.equal((await over(one.id)).state, 'done');
   assert.equal(readFileSync(join(one.path, 'made.local'), 'utf8'), 'KEY=main', 'the command ran in it, after the copy');
   assert.match(workspaces.preparing.output(one.id), /installing/);
   assert.deepEqual(news.map(({ state }) => state), ['running', 'done']);
   assert.deepEqual(workspaces.preparing.takeAgent(one.id), { agent: 'claude', prompt: 'Go.' });
   assert.equal(workspaces.preparing.takeAgent(one.id), undefined, 'handed out once');
   assert.equal(existsSync(join(plain.path, '.env')), false);
   // Nothing the repository says is run. VI: Không gì trong kho mã được chạy.
   workspaces.setPrepare(repoId, [], '');
   assert.equal((await workspaces.create({ repoId, name: 'two' })).prepared, undefined);
});

test('the worktree of a step of a flow is prepared at the commit it starts from', async () => {
   const { at, repo, workspaces, repoId, over } = await project();
   const start = git(repo, 'rev-parse', 'HEAD');
   writeFileSync(join(repo, 'a.txt'), 'later\n');
   git(repo, 'commit', '-qam', 'later');
   git(repo, 'push', '-q');
   writeFileSync(join(repo, '.env'), 'KEY=main');
   workspaces.setPrepare(repoId, ['.env'], script(at, 'seen.mjs', "import { execSync } from 'node:child_process'; import { existsSync, readFileSync, writeFileSync } from 'node:fs'; writeFileSync('seen.local', [execSync('git rev-parse HEAD').toString().trim(), readFileSync('a.txt', 'utf8').trim(), existsSync('.env')].join(' '));"));
   const step = await workspaces.create({ repoId, name: 'step', start });
   assert.equal((await over(step.id)).state, 'done');
   assert.equal(readFileSync(join(step.path, 'seen.local'), 'utf8'), `${start} a true`);
});

test('a command that fails keeps the worktree and says why; run again, it can end well', async () => {
   const { at, workspaces, repoId, news, over } = await project();
   const flag = join(at, 'ready');
   workspaces.setPrepare(repoId, [], script(at, 'install.mjs', `import { existsSync } from 'node:fs'; if (!existsSync(${JSON.stringify(flag)})) { console.error('no registry'); process.exit(3); }`));
   const { id, path } = await workspaces.create({ repoId, name: 'one' });
   const failed = await over(id);
   assert.deepEqual([failed.state, failed.code], ['failed', 3]);
   assert.ok(existsSync(join(path, 'a.txt')), 'the worktree is still there');
   assert.match(news.at(-1).why, /failed \(exit code 3\)[^]*no registry/);
   writeFileSync(flag, '');
   await Promise.all([workspaces.prepareAgain(id), workspaces.prepareAgain(id)]);
   assert.equal((await over(id)).state, 'done');
   assert.deepEqual(news.map(({ state }) => state), ['running', 'failed', 'running', 'done'], 'pressed twice, it ran once');
   workspaces.preparing.close(id);
   await assert.rejects(workspaces.prepareAgain(id), /no longer has anything set up/);
   const { id: main } = (await workspaces.list())[0].worktrees.find(({ isMainWorktree }) => isMainWorktree);
   await assert.rejects(workspaces.prepareAgain(main), /worktree is gone/, 'never in the main worktree');
});

test('a long command can be stopped, ends at the limit, and does not outlive its worktree', async () => {
   const { at, workspaces, repoId, store, over, prepared } = await project();
   workspaces.setPrepare(repoId, [], script(at, 'wait.mjs', "import { spawn } from 'node:child_process'; spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); console.log('waiting'); setInterval(() => {}, 1000);"));
   const one = await workspaces.create({ repoId, name: 'one' });
   for (; !workspaces.preparing.output(one.id).includes('waiting'); ) await new Promise((resolve) => setTimeout(resolve, 50));
   await workspaces.preparing.stop(one.id);
   assert.equal(prepared(one.id).state, 'stopped');
   await new (hurried())(store).prepareAgain(one.id);
   assert.equal((await over(one.id)).state, 'late');
   await workspaces.prepareAgain(one.id);
   await workspaces.remove(one.id, false);
   assert.equal(existsSync(one.path), false);
   assert.equal(store.get().worktreeMeta[one.id], undefined, 'nothing is written about a worktree that is gone');
});

test('a command cut off by a crash is over when Flowie opens again, and the others are told again', async () => {
   const { store, workspaces, news } = await project();
   store.update((state) => {
      state.worktreeMeta.cut = { prepared: { state: 'running', command: 'x', skipped: [], startedAt: 1, then: { agent: 'claude', prompt: 'Go.' } } };
      state.worktreeMeta.done = { prepared: { state: 'done', command: 'x', skipped: [], startedAt: 1, endedAt: 2 } };
   });
   workspaces.preparing.recover();
   assert.equal(store.get().worktreeMeta.cut.prepared.state, 'stopped');
   assert.deepEqual(store.get().worktreeMeta.cut.prepared.then, { agent: 'claude', prompt: 'Go.' }, 'what the agent was asked is kept');
   assert.deepEqual(news.map(({ id, state }) => `${id} ${state}`), ['cut failed', 'done done']);
});

test('a copied file that is still the same does not keep a merged worktree; a changed one does', async () => {
   const { repo, store, workspaces, repoId } = await project();
   writeFileSync(join(repo, '.env'), 'KEY=main');
   workspaces.setPrepare(repoId, ['.env'], '');
   const one = await workspaces.create({ repoId, name: 'one' });
   writeFileSync(join(one.path, 'work.txt'), 'work');
   git(one.path, 'add', '.');
   git(one.path, 'commit', '-q', '-m', 'work');
   git(repo, 'merge', '-q', '--no-ff', '-m', 'Merge one', 'one');
   git(repo, 'push', '-q', 'origin', 'main');
   assert.equal(readFileSync(join(one.path, '.env'), 'utf8'), 'KEY=main');
   assert.equal(await workspaces.isMerged(one.id), true);
   writeFileSync(join(one.path, '.env'), 'KEY=mine');
   assert.equal(await workspaces.isMerged(one.id), false);
   writeFileSync(join(one.path, '.env'), 'KEY=main');
   writeFileSync(join(one.path, 'other.local'), 'x');
   assert.equal(await workspaces.isMerged(one.id), false, 'any other ignored file still counts');
   await rm(join(one.path, 'other.local'));
   assert.equal(await workspaces.isMerged(one.id), true);
   store.update((state) => void (state.worktreeMeta[one.id].prepared.state = 'running'));
   assert.equal(await workspaces.isMerged(one.id), false, 'nor is one being set up offered');
});

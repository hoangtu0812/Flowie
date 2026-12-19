// Cleaning up merged worktrees (DTD-1792), without the app: which worktrees count as merged and safe to remove
// (not dirty, untracked, unpushed, never used or the primary one), removal that deletes the folder before git
// forgets it, long paths and running programs on Windows, and `flowie worktree prune --merged` skipping
// worktrees a worker runs in.
// VI: Dọn worktree đã merge (DTD-1792), không cần app: worktree nào được tính là đã merge và xoá an toàn (không bẩn,
// VI: không có file chưa theo dõi, không có commit chưa push, đã từng dùng, không phải worktree chính), việc xoá thư
// VI: mục trước khi git quên worktree, đường dẫn dài và chương trình đang chạy trên Windows, và
// VI: `flowie worktree prune --merged` bỏ qua worktree còn worker chạy.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, openSync, closeSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { Store } = require('../dist/ai/store.js');
const { Workspaces } = require('../dist/ai/workspaces.js');
const { removeFolder } = require('../dist/ai/remove-folder.js');
const { commandOf, parse } = require('../dist/cli.js');
const WINDOWS = process.platform === 'win32';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let home;

before(async () => {
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-cleanup-')));
});
after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));

// A folder nested until its path is longer than Windows' MAX_PATH. VI: Thư mục lồng tới khi đường dẫn dài hơn MAX_PATH.
function deep(root) {
   let folder = root;
   while (folder.length < 320) folder = join(folder, '.pnpm_some-package@1.2.3_node_modules');
   mkdirSync(folder, { recursive: true });
   writeFileSync(join(folder, 'index.js'), 'module.exports = 1;\n');
   return folder;
}

test('only a worktree merged into origin/main with nothing to lose is offered, and removing it deletes a long-path folder before git forgets it', async () => {
   const seed = join(home, 'seed');
   const origin = join(home, 'origin.git');
   const repo = join(home, 'repo');
   git(home, 'init', '-q', '--bare', '-b', 'main', origin);
   git(home, 'init', '-q', '-b', 'main', seed);
   git(seed, 'config', 'user.name', 'T');
   git(seed, 'config', 'user.email', 't@e.com');
   writeFileSync(join(seed, '.gitignore'), 'node_modules/\n');
   writeFileSync(join(seed, 'a.txt'), 'a\n');
   git(seed, 'add', '.');
   git(seed, 'commit', '-q', '-m', 'first');
   git(seed, 'push', '-q', origin, 'main');
   git(home, 'clone', '-q', origin, repo);
   git(repo, 'config', 'user.name', 'T');
   git(repo, 'config', 'user.email', 't@e.com');

   const store = new Store(join(home, 'state.json'));
   store.update((state) => {
      state.settings.workspaceDir = join(home, 'worktrees');
      state.settings.branchPrefix = 'none';
   });
   const workspaces = new Workspaces(store);
   const { id: repoId } = await workspaces.addRepo(repo);
   const made = {};
   for (const name of ['merged', 'dirty', 'untracked', 'unpushed', 'fresh']) {
      made[name] = await workspaces.create({ repoId, name });
   }
   // Work of its own, merged into main with a merge commit as a pull request is.
   // VI: Có việc riêng, được merge vào main bằng merge commit như một pull request.
   for (const name of ['merged', 'dirty', 'untracked', 'unpushed']) {
      writeFileSync(join(made[name].path, `${name}.txt`), `${name}\n`);
      git(made[name].path, 'add', '.');
      git(made[name].path, 'commit', '-q', '-m', name);
      git(repo, 'merge', '-q', '--no-ff', '-m', `Merge ${name}`, name);
   }
   git(repo, 'push', '-q', 'origin', 'main');
   writeFileSync(join(made.dirty.path, 'a.txt'), 'changed\n');
   writeFileSync(join(made.untracked.path, 'new.txt'), 'new\n');
   writeFileSync(join(made.unpushed.path, 'more.txt'), 'more\n');
   git(made.unpushed.path, 'add', '.');
   git(made.unpushed.path, 'commit', '-q', '-m', 'not pushed');
   // Ignored files do not hold a worktree back, however long their paths.
   // VI: File bị ignore không giữ worktree lại, dù đường dẫn dài tới đâu.
   const long = deep(join(made.merged.path, 'node_modules'));

   const merged = await workspaces.merged();
   assert.deepEqual(merged.map(({ name }) => name), ['merged']);
   for (const name of ['dirty', 'untracked', 'unpushed', 'fresh']) {
      assert.equal(await workspaces.isMerged(made[name].id), false, name);
   }
   const primary = (await workspaces.list())[0].worktrees.find(({ isMainWorktree }) => isMainWorktree);
   assert.equal(await workspaces.isMerged(primary.id), false);
   await assert.rejects(workspaces.remove(primary.id, false), /main worktree/);

   assert.ok(existsSync(long));
   const { branchKept } = await workspaces.remove(made.merged.id, false);
   assert.equal(branchKept, undefined);
   assert.equal(existsSync(made.merged.path), false);
   assert.doesNotMatch(git(repo, 'worktree', 'list'), /[\\/]merged\s/);
   assert.equal(git(repo, 'branch', '--list', 'merged'), '');
   assert.match(git(origin, 'branch', '--list', 'main'), /main/);

   // A worktree with uncommitted files is refused whole: folder and registration stay.
   // VI: Worktree có file chưa commit bị từ chối trọn vẹn: thư mục và đăng ký vẫn còn.
   await assert.rejects(workspaces.remove(made.dirty.id, false), /uncommitted/);
   assert.ok(existsSync(join(made.dirty.path, 'a.txt')));
   assert.match(git(repo, 'worktree', 'list'), /[\\/]dirty\s/);
});

test('Windows: removal stops only programs inside the folder, deletes long paths, and leaves a junction’s target alone', { skip: !WINDOWS }, async () => {
   const folder = join(home, 'program');
   const outside = join(home, 'outside');
   mkdirSync(outside, { recursive: true });
   writeFileSync(join(outside, 'keep.txt'), 'keep\n');
   const bin = join(folder, 'node_modules', 'electron', 'dist');
   mkdirSync(bin, { recursive: true });
   copyFileSync(join(process.env.SystemRoot, 'System32', 'PING.EXE'), join(bin, 'ping.exe'));
   symlinkSync(outside, join(folder, 'node_modules', 'linked'), 'junction');
   deep(join(folder, 'node_modules'));
   writeFileSync(join(folder, '.git'), 'gitdir: elsewhere\n');
   const inside = spawn(join(bin, 'ping.exe'), ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
   const ended = new Promise((resolve) => inside.once('exit', resolve));
   // A program outside the folder with the same name keeps running. VI: Chương trình cùng tên ngoài thư mục vẫn chạy.
   const bystander = spawn('ping', ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
   try {
      await removeFolder(folder);
      await ended;
      assert.equal(existsSync(folder), false);
      assert.ok(existsSync(join(outside, 'keep.txt')));
      assert.equal(bystander.exitCode, null);
   } finally {
      inside.kill();
      bystander.kill();
   }
});

test('Windows: a file another program holds stops the removal with that program named, and the .git file stays', { skip: !WINDOWS }, async () => {
   const folder = join(home, 'held');
   mkdirSync(folder, { recursive: true });
   const file = join(folder, 'locked.txt');
   writeFileSync(file, 'x\n');
   writeFileSync(join(folder, '.git'), 'gitdir: elsewhere\n');
   const holder = spawn(
      'powershell.exe',
      ['-NoProfile', '-Command', "$f = [IO.File]::Open($env:HELD, 'Open', 'Read', 'None'); Start-Sleep 60"],
      { env: { ...process.env, HELD: file }, stdio: 'ignore', windowsHide: true }
   );
   try {
      // Opened by the holder once this process can no longer open it. VI: Holder đã mở khi tiến trình này không mở được nữa.
      for (let tries = 0; ; tries += 1) {
         try {
            closeSync(openSync(file, 'r'));
         } catch {
            break;
         }
         assert.ok(tries < 100, 'the holder never opened the file');
         await new Promise((resolve) => setTimeout(resolve, 100));
      }
      await assert.rejects(removeFolder(folder), (error) => {
         assert.match(error.en, /held by .*PowerShell.*\(\d+\)/i);
         assert.match(error.en, /still registered with git/);
         return true;
      });
      assert.ok(existsSync(join(folder, '.git')));
   } finally {
      holder.kill();
   }
});

test('worktree prune --merged skips the caller’s worktree and any a worker runs in, and checks again before stopping', async () => {
   const file = join(home, 'orchestration.mjs');
   await build({
      entryPoints: ['src/ai/orchestration.ts'],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: file,
      logLevel: 'silent',
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
   });
   const { Orchestration } = await import(pathToFileURL(file).href);
   const busy = new Set(['r::/busy']);
   const removed = [];
   let run;
   const host = {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false }),
      busyIn: (id) => busy.has(id),
      liveIn: () => ({ chats: [], ptys: [] }),
      emit: () => {},
      changed: () => {},
      ask: async (method, [id, ticket, onlyMerged] = []) => {
         if (method === 'worktree.merged') {
            return ['r::/a', 'r::/b', 'r::/busy', 'r::/own'].map((one) => ({ id: one, name: one, path: one }));
         }
         if (method === 'worktree.remove') {
            assert.equal(onlyMerged, true);
            run.beforeKill(id, ticket);
            removed.push(id);
            return {};
         }
         throw new Error(`unexpected ${method}`);
      },
   };
   run = new Orchestration(join(home, 'orchestration.json'), host);
   const caller = { chatId: 'lead', worktreeId: 'r::/own' };
   const ids = (list) => list.map(({ id }) => id);

   await assert.rejects(run.run('worktree.prune', {}, caller), /--merged/);
   const plan = await run.run('worktree.prune', { merged: true, dryRun: true }, caller);
   assert.deepEqual(ids(plan.wouldRemove), ['r::/a', 'r::/b']);
   assert.deepEqual(ids(plan.skipped), ['r::/busy', 'r::/own']);
   assert.deepEqual(removed, []);

   // A worker starts in b after the listing: b is kept and reported. VI: Worker bắt đầu ở b sau khi liệt kê: b được giữ và báo lại.
   const ask = host.ask;
   host.ask = async (method, args) => {
      if (method === 'worktree.remove' && args[0] === 'r::/b') busy.add('r::/b');
      return ask(method, args);
   };
   const done = await run.run('worktree.prune', { merged: true }, caller);
   assert.deepEqual(ids(done.removed), ['r::/a']);
   assert.deepEqual(ids(done.failed), ['r::/b']);
   assert.match(done.failed[0].error, /worker started/);
   assert.deepEqual(removed, ['r::/a']);

   assert.deepEqual(commandOf(...Object.values(parse(['worktree', 'prune', '--merged', '--dry-run']))), {
      command: 'worktree.prune',
      options: { merged: true, dryRun: true },
   });
});

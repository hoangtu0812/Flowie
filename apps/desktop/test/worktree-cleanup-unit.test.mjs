// Cleaning up merged worktrees (DTD-1792), without the app: which worktrees count as merged and safe to remove,
// removal that proves the folder is the registered worktree, moves it aside and checks it again before deleting,
// long paths and running programs on Windows, and `flowie worktree prune --merged` refusing anything it is not
// sure of. Each "review N" test reproduces a point of the review of #514 and must stay refused.
// VI: Dọn worktree đã merge (DTD-1792), không cần app: worktree nào được tính là đã merge và xoá an toàn, việc xoá chứng
// VI: minh thư mục đúng là worktree đã đăng ký, dời nó sang bên và kiểm tra lại trước khi xoá, đường dẫn dài và chương
// VI: trình đang chạy trên Windows, và `flowie worktree prune --merged` từ chối mọi thứ nó không chắc. Mỗi test "review N"
// VI: tái hiện một điểm trong review của #514 và phải luôn bị từ chối.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
   closeSync,
   copyFileSync,
   existsSync,
   mkdirSync,
   openSync,
   renameSync,
   symlinkSync,
   writeFileSync,
} from 'node:fs';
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
const { removeWorktreeFolder, programsIn, stopPrograms } = require('../dist/ai/remove-folder.js');
const { commandOf, parse } = require('../dist/cli.js');
const WINDOWS = process.platform === 'win32';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let home;
let made = 0;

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

// A project with a bare origin and Flowie's Workspaces over it; `worktree(name, merge)` makes a worktree with a
// commit of its own, merged into origin/main with a merge commit as a pull request is when `merge` is set.
// VI: Một dự án có origin bare và Workspaces của Flowie bên trên; `worktree(name, merge)` tạo worktree có commit riêng, được
// VI: merge vào origin/main bằng merge commit như pull request khi `merge` bật.
async function project() {
   const at = join(home, `p${(made += 1)}`);
   const origin = join(at, 'origin.git');
   const seed = join(at, 'seed');
   const repo = join(at, 'repo');
   mkdirSync(at);
   git(at, 'init', '-q', '--bare', '-b', 'main', origin);
   git(at, 'init', '-q', '-b', 'main', seed);
   writeFileSync(join(seed, '.gitignore'), 'node_modules/\ndist/\nbuild/\n.env\nvendor/\n');
   writeFileSync(join(seed, 'a.txt'), 'a\n');
   git(seed, 'add', '.');
   git(seed, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '-m', 'first');
   git(seed, 'push', '-q', origin, 'main');
   git(at, 'clone', '-q', origin, repo);
   git(repo, 'config', 'user.name', 'T');
   git(repo, 'config', 'user.email', 't@e.com');
   const store = new Store(join(at, 'state.json'));
   store.update((state) => {
      state.settings.workspaceDir = join(at, 'worktrees');
      state.settings.branchPrefix = 'none';
   });
   const workspaces = new Workspaces(store);
   const { id: repoId } = await workspaces.addRepo(repo);
   const worktree = async (name, merge = true) => {
      const one = await workspaces.create({ repoId, name });
      writeFileSync(join(one.path, `${name}.txt`), `${name}\n`);
      git(one.path, 'add', '.');
      git(one.path, 'commit', '-q', '-m', name);
      if (merge) {
         git(repo, 'merge', '-q', '--no-ff', '-m', `Merge ${name}`, name);
         git(repo, 'push', '-q', 'origin', 'main');
      }
      return one;
   };
   return { at, origin, repo, workspaces, worktree, listed: () => git(repo, 'worktree', 'list') };
}

const names = async (workspaces) => (await workspaces.merged()).map(({ name }) => name).sort();

test('only a worktree merged into origin/main with nothing to lose is offered, and removing it deletes a long-path folder before git forgets it', async () => {
   const { origin, repo, workspaces, worktree, listed } = await project();
   const merged = await worktree('merged');
   const dirty = await worktree('dirty');
   const untracked = await worktree('untracked');
   const unpushed = await worktree('unpushed');
   const fresh = await workspaces.create({ repoId: merged.repoId, name: 'fresh' });
   writeFileSync(join(dirty.path, 'a.txt'), 'changed\n');
   writeFileSync(join(untracked.path, 'new.txt'), 'new\n');
   writeFileSync(join(unpushed.path, 'more.txt'), 'more\n');
   git(unpushed.path, 'add', '.');
   git(unpushed.path, 'commit', '-q', '-m', 'not pushed');
   // Rebuildable outputs do not hold a worktree back, however long their paths.
   // VI: Thư mục build tạo lại được không giữ worktree lại, dù đường dẫn dài tới đâu.
   const long = deep(join(merged.path, 'node_modules'));
   mkdirSync(join(merged.path, 'dist'));
   writeFileSync(join(merged.path, 'dist', 'app.js'), '1\n');

   assert.deepEqual(await names(workspaces), ['merged']);
   for (const one of [dirty, untracked, unpushed, fresh]) assert.equal(await workspaces.isMerged(one.id), false, one.name);
   const primary = (await workspaces.list())[0].worktrees.find(({ isMainWorktree }) => isMainWorktree);
   assert.equal(await workspaces.isMerged(primary.id), false);
   await assert.rejects(workspaces.remove(primary.id, false, { merged: true }), /main worktree/);
   await assert.rejects(workspaces.remove(dirty.id, false, { merged: true }), /no longer merged/);

   assert.ok(existsSync(long));
   const { branchKept } = await workspaces.remove(merged.id, false, { merged: true });
   assert.equal(branchKept, undefined);
   assert.equal(existsSync(merged.path), false);
   assert.doesNotMatch(listed(), /[\\/]merged\s/);
   assert.equal(git(repo, 'branch', '--list', 'merged'), '');
   assert.match(git(origin, 'branch', '--list', 'main'), /main/);

   // A worktree with uncommitted files is refused whole: folder and registration stay.
   // VI: Worktree có file chưa commit bị từ chối trọn vẹn: thư mục và đăng ký vẫn còn.
   await assert.rejects(workspaces.remove(dirty.id, false), /uncommitted/);
   assert.ok(existsSync(join(dirty.path, 'a.txt')));
   assert.match(listed(), /[\\/]dirty\s/);
});

test('review 1: a malformed or unknown prune option never removes anything', async () => {
   assert.deepEqual(commandOf(...Object.values(parse(['worktree', 'prune', '--merged', '--dry-run=true']))), {
      command: 'worktree.prune',
      options: { merged: true, dryRun: true },
   });
   const { Orchestration } = await orchestrationModule();
   const removed = [];
   const run = new Orchestration(join(home, 'review1.json'), {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false }),
      liveIn: () => ({ chats: [], ptys: [] }),
      emit: () => {},
      ask: async (method, args) => {
         if (method === 'worktree.merged') return [{ id: 'r::/a', name: 'a', path: '/a' }];
         removed.push(args[0]);
         return {};
      },
   });
   for (const argv of [
      ['worktree', 'prune', '--merged', '--dry-run=yes'],
      ['worktree', 'prune', '--merged', '--dry-run', 'false'],
      ['worktree', 'prune', '--merged', '--force'],
      ['worktree', 'prune', '--merged=no'],
      ['worktree', 'prune'],
   ]) {
      const { command, options } = commandOf(...Object.values(parse(argv)));
      await assert.rejects(run.run(command, options, {}), /Usage: flowie worktree prune/, argv.join(' '));
   }
   assert.deepEqual(removed, []);
});

test('review 2: a junction at the old path, a worktree outside the workspaces folder, or a folder standing at a prunable registration is never deleted', async () => {
   const { at, workspaces, worktree, listed } = await project();
   // Moved out of the workspaces folder, with a junction (a link elsewhere) left at its old path.
   // VI: Bị dời ra khỏi thư mục workspaces, để lại junction (liên kết ở nơi khác) tại đường dẫn cũ.
   const linked = await worktree('linked');
   const away = join(at, 'away-linked');
   renameSync(linked.path, away);
   symlinkSync(away, linked.path, WINDOWS ? 'junction' : 'dir');
   writeFileSync(join(away, 'keep.txt'), 'keep\n');
   assert.equal(await workspaces.isMerged(linked.id), false);
   await assert.rejects(workspaces.remove(linked.id, false, { merged: true }));
   await assert.rejects(workspaces.remove(linked.id, true), /not the worktree git registered/);
   assert.ok(existsSync(join(away, 'keep.txt')));
   assert.ok(existsSync(join(away, 'linked.txt')));

   // Moved away, and an ordinary folder put at the old path: git calls the registration prunable.
   // VI: Bị dời đi, và một thư mục thường được đặt ở đường dẫn cũ: git gọi đăng ký đó là prunable.
   const replaced = await worktree('replaced');
   renameSync(replaced.path, join(at, 'away-replaced'));
   mkdirSync(replaced.path);
   writeFileSync(join(replaced.path, 'sentinel.txt'), 'mine\n');
   await assert.rejects(workspaces.remove(replaced.id, false), /no longer the registered worktree/);
   await assert.rejects(workspaces.remove(replaced.id, true), /no longer the registered worktree/);
   assert.ok(existsSync(join(replaced.path, 'sentinel.txt')));

   // A merged worktree git registered outside the workspaces folder is not Flowie's to clean up.
   // VI: Worktree đã merge mà git đăng ký ngoài thư mục workspaces thì Flowie không dọn.
   // Its meta even says Flowie made it. VI: Meta của nó còn ghi là do Flowie tạo.
   const repo = join(at, 'repo');
   const outside = join(at, 'outside');
   git(repo, 'worktree', 'add', '-q', '-b', 'outside', outside, 'origin/main');
   git(outside, 'commit', '-q', '--allow-empty', '-m', 'outside');
   git(repo, 'merge', '-q', '--no-ff', '-m', 'Merge outside', 'outside');
   git(repo, 'push', '-q', 'origin', 'main');
   const found = (await workspaces.list())[0].worktrees.find(({ path }) => path.endsWith('/outside'));
   workspaces.updateMeta(found.id, { flowieCreatedAt: 1 });
   assert.equal(await workspaces.isMerged(found.id), false);
   await assert.rejects(workspaces.remove(found.id, false, { merged: true }), /no longer merged/);
   assert.deepEqual(await names(workspaces), []);
   assert.match(listed(), /[\\/]outside\s/);
});

test('review 3: ignored local files, nested repositories and initialized submodules keep a merged worktree', async () => {
   const { at, workspaces, worktree } = await project();
   const env = await worktree('env');
   writeFileSync(join(env.path, '.env'), 'SECRET=1\n');
   const vendor = await worktree('vendor');
   mkdirSync(join(vendor.path, 'vendor'));
   git(join(vendor.path, 'vendor'), 'init', '-q');
   const inBuild = await worktree('in-build');
   mkdirSync(join(inBuild.path, 'build'));
   git(join(inBuild.path, 'build'), 'init', '-q');
   const sub = await worktree('sub', false);
   const library = join(at, 'library');
   git(at, 'init', '-q', '-b', 'main', library);
   git(library, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'lib');
   git(sub.path, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', library, 'lib');
   git(sub.path, 'commit', '-q', '-m', 'add lib');
   git(join(at, 'repo'), 'merge', '-q', '--no-ff', '-m', 'Merge sub', 'sub');
   git(join(at, 'repo'), 'push', '-q', 'origin', 'main');
   const clean = await worktree('clean');

   assert.deepEqual(await names(workspaces), ['clean']);
   await assert.rejects(workspaces.remove(env.id, false, { merged: true }), /no longer merged/);
   assert.ok(existsSync(join(env.path, '.env')));
   assert.ok(existsSync(join(vendor.path, 'vendor', '.git')));
   assert.ok(existsSync(join(clean.path)));
});

test('review 4: without a real origin, a failed fetch, or a local branch named origin/main, nothing counts as merged', async () => {
   const { repo, workspaces, worktree } = await project();
   const local = await worktree('local', false);
   git(repo, 'merge', '-q', '--no-ff', '-m', 'Merge local', 'local');
   // Merged only locally, never pushed, origin gone, and a local branch spelled like the remote one.
   // VI: Chỉ merge ở local, chưa push, origin đã mất, và một nhánh local đặt tên giống nhánh remote.
   const url = git(repo, 'remote', 'get-url', 'origin');
   git(repo, 'remote', 'remove', 'origin');
   git(repo, 'branch', 'origin/main', 'main');
   assert.deepEqual(await names(workspaces), []);
   assert.equal(await workspaces.isMerged(local.id), false);
   // Origin back but unreachable: the fetch fails, so even the old ref is not trusted.
   // VI: Origin trở lại nhưng không tới được: fetch thất bại, nên ref cũ cũng không được tin.
   git(repo, 'remote', 'add', 'origin', `${url}-missing`);
   git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
   assert.equal(await workspaces.isMerged(local.id), false);
   await assert.rejects(workspaces.remove(local.id, false, { merged: true }), /no longer merged/);
   assert.ok(existsSync(local.path));
});

test('review 5: the folder is moved aside and checked again; a change found there puts it back untouched', async () => {
   const folder = join(home, 'recheck');
   mkdirSync(folder);
   writeFileSync(join(folder, 'late.txt'), 'written after the first check\n');
   await assert.rejects(
      removeWorktreeFolder(folder, {
         recheck: async (moved) => {
            assert.notEqual(moved, folder);
            assert.equal(existsSync(folder), false);
            throw new Error('changed');
         },
      }),
      /changed/
   );
   assert.ok(existsSync(join(folder, 'late.txt')));
});

test('review 5: a new commit on a merged worktree after it was listed stops the cleanup before anything is deleted', async () => {
   const { workspaces, worktree } = await project();
   const late = await worktree('late');
   assert.deepEqual(await names(workspaces), ['late']);
   git(late.path, 'commit', '-q', '--allow-empty', '-m', 'after the listing');
   await assert.rejects(workspaces.remove(late.id, false, { merged: true }), /no longer merged/);
   assert.ok(existsSync(join(late.path, 'late.txt')));
});

let orchestration;
async function orchestrationModule() {
   if (orchestration) return orchestration;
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
   return (orchestration = await import(pathToFileURL(file).href));
}

test('review 6: prune skips the caller’s own worktree however it is known, any a worker runs in, and any holding someone else’s chat', async () => {
   const { Orchestration } = await orchestrationModule();
   const busy = new Set(['r::/busy']);
   const removed = [];
   let run;
   const host = {
      settings: () => ({ enabled: true, depth: 2, autoClose: true, coordinatorApproves: false }),
      busyIn: (id) => busy.has(id),
      placeOf: ({ chatId }) => (chatId === 'lead' ? 'r::/verified' : undefined),
      liveIn: (id) => ({ chats: id === 'r::/foreign' ? ['someone-else'] : [], ptys: [] }),
      emit: () => {},
      changed: () => {},
      ask: async (method, [id, ticket, onlyMerged] = []) => {
         if (method === 'worktree.merged') {
            return ['a', 'b', 'busy', 'own', 'verified', 'foreign', 'here'].map((one) => ({
               id: `r::/${one}`,
               name: one,
               path: join(home, 'trees', one),
            }));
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
   run = new Orchestration(join(home, 'review6.json'), host);
   // The claimed id, the verified chat's worktree and the folder the command runs in all count as the caller's.
   // VI: Id tự khai, worktree của chat đã xác thực và thư mục nơi lệnh chạy đều tính là của người gọi.
   const caller = { chatId: 'lead', worktreeId: 'r::/own', cwd: join(home, 'trees', 'here', 'src') };
   const ids = (list) => list.map(({ id }) => id);

   const plan = await run.run('worktree.prune', { merged: true, dryRun: true }, caller);
   assert.deepEqual(ids(plan.wouldRemove), ['r::/a', 'r::/b']);
   assert.deepEqual(ids(plan.skipped), ['r::/busy', 'r::/own', 'r::/verified', 'r::/foreign', 'r::/here']);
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
});

test('Windows: removal stops only programs inside the folder, however their path is spelled, deletes long paths, and leaves a junction’s target alone', { skip: !WINDOWS }, async () => {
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
   // review 7: started through its 8.3 short name and in other letter case where the volume has short names.
   // VI: review 7: mở qua tên ngắn 8.3 và chữ hoa thường khác ở ổ đĩa có tên ngắn.
   const short = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', '(New-Object -ComObject Scripting.FileSystemObject).GetFile($env:EXE).ShortPath'],
      { env: { ...process.env, EXE: join(bin, 'ping.exe') } }
   ).toString().trim();
   const inside = spawn(short.toUpperCase(), ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
   const ended = new Promise((resolve) => inside.once('exit', resolve));
   // A program outside the folder with the same name keeps running. VI: Chương trình cùng tên ngoài thư mục vẫn chạy.
   const bystander = spawn('ping', ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
   try {
      await removeWorktreeFolder(folder, { recheck: async () => {} });
      await ended;
      assert.equal(existsSync(folder), false);
      assert.ok(existsSync(join(outside, 'keep.txt')));
      assert.equal(bystander.exitCode, null);
   } finally {
      inside.kill();
      bystander.kill();
   }
});

test('review 7 (Windows): a spared process inside (the daemon) is not stopped and stops the removal, named; a stale start time stops nothing', { skip: !WINDOWS }, async () => {
   const folder = join(home, 'daemon-inside');
   const bin = join(folder, 'node_modules', '.bin');
   mkdirSync(bin, { recursive: true });
   copyFileSync(join(process.env.SystemRoot, 'System32', 'PING.EXE'), join(bin, 'daemon.exe'));
   writeFileSync(join(folder, '.git'), 'gitdir: elsewhere\n');
   const daemon = spawn(join(bin, 'daemon.exe'), ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
   try {
      for (let tries = 0; !(await programsIn(folder)).length; tries += 1) assert.ok(tries < 50, 'never listed');
      const [listed] = await programsIn(folder);
      assert.equal(listed.pid, daemon.pid);
      assert.deepEqual(await stopPrograms([{ ...listed, started: String(Number(listed.started) - 10_000_000) }]), []);
      assert.equal(daemon.exitCode, null);
      await assert.rejects(removeWorktreeFolder(folder, { spare: [daemon.pid], recheck: async () => {} }), (error) => {
         assert.match(error.en, new RegExp(`daemon\\.exe \\(${daemon.pid}\\) runs from inside`, 'i'));
         assert.match(error.en, /intact and still registered/);
         return true;
      });
      assert.equal(daemon.exitCode, null);
      assert.ok(existsSync(join(folder, '.git')));
   } finally {
      daemon.kill();
   }
});

test('Windows: a file another program holds stops the removal with that program named, and the folder stays whole', { skip: !WINDOWS }, async () => {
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
      await assert.rejects(removeWorktreeFolder(folder, { recheck: async () => {} }), (error) => {
         assert.match(error.en, /held by .*PowerShell.*\(\d+\)/i);
         assert.match(error.en, /still registered with git/);
         return true;
      });
      assert.ok(existsSync(file));
      assert.ok(existsSync(join(folder, '.git')));
   } finally {
      holder.kill();
   }
});

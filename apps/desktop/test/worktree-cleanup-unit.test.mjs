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
   copyFileSync,
   existsSync,
   mkdirSync,
   readFileSync,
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
// A folder found in use is checked again quickly here. VI: Ở đây thư mục đang bị dùng được kiểm tra lại nhanh.
process.env.FLOWIE_HOLDER_RETRY_MS = '50';
process.env.FLOWIE_MERGED_RETRY_MS = '50';
const { Store } = require('../dist/ai/store.js');
const { Workspaces } = require('../dist/ai/workspaces.js');
const { commandOf, parse } = require('../dist/cli.js');
const holders = require('../dist/ai/holders.js');
const WINDOWS = process.platform === 'win32';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let home;
let made = 0;

before(async () => {
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-cleanup-')));
});
// The stores write a moment after a change. VI: Store ghi sau khi đổi một lúc.
after(() => new Promise((resolve) => setTimeout(resolve, 600)).then(() => rm(home, { recursive: true, force: true, maxRetries: 5 })));

// A PowerShell that holds `file` open, sharing it as `share` says, once it said so itself; otherwise the test fails with what it said.
// Whether this process can still open the file does not tell: on CI, where these tests are started from Git Bash when run by
// themselves, Node went on opening a file that was held and shared nothing.
// VI: Một PowerShell đang giữ `file` mở, chia sẻ theo `share`, sau khi chính nó báo đã giữ; không thì test hỏng kèm điều nó nói. Tiến trình
// VI: này còn mở được file hay không thì không nói lên gì: trên CI, nơi các test này được mở từ Git Bash khi chạy riêng, Node vẫn mở được
// VI: file đang bị giữ và không chia sẻ gì.
function holding(file, share) {
   const script = `while (!$f) { try { $f = [IO.File]::Open($env:HELD, 'Open', 'Read', '${share}') } catch { [Console]::Out.WriteLine($_); Start-Sleep -Milliseconds 100 } }; [Console]::Out.WriteLine('it is held'); Start-Sleep 60`;
   const holder = spawn('powershell.exe', ['-NoProfile', '-Command', script], { env: { ...process.env, HELD: file }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
   return new Promise((resolve, reject) => {
      let said = '';
      const failed = (why) => {
         clearTimeout(timer);
         holder.kill();
         reject(new Error(`the holder ${why}; it said: ${said.trim() || 'nothing'}`));
      };
      const timer = setTimeout(() => failed('did not open the file in 30 s'), 30_000);
      holder.on('error', (cause) => failed(`did not start (${cause.message})`));
      holder.on('exit', (code) => failed(`ended with ${code}`));
      for (const out of [holder.stdout, holder.stderr]) {
         out.on('data', (text) => {
            said += text;
            if (!/^it is held\r?$/m.test(said)) return;
            clearTimeout(timer);
            resolve(holder);
         });
      }
   });
}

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
   // The workspaces folder exists, as one chosen in Settings would. VI: Thư mục workspaces có sẵn, như thư mục chọn trong Settings.
   mkdirSync(join(at, 'worktrees'), { recursive: true });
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

test('only a worktree merged into origin/main with nothing to lose is offered, and git removes it, long paths included', async () => {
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
   await assert.rejects(workspaces.remove(dirty.id, false), /modified or untracked/);
   assert.ok(existsSync(join(dirty.path, 'a.txt')));
   assert.match(listed(), /[\\/]dirty\s/);
});

test('the merged worktrees of a project share one fetch, so none misses its mark when main has moved', async () => {
   const { at, origin, repo, workspaces, worktree } = await project();
   const wanted = ['one', 'two', 'three', 'four'];
   const branches = [];
   for (const name of wanted) branches.push(await worktree(name));
   // Main moves on origin, as after a merge there. VI: Main trên origin có commit mới, như sau một lần gộp ở đó.
   const other = join(at, 'other');
   git(at, 'clone', '-q', origin, other);
   git(other, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'elsewhere');
   git(other, 'push', '-q', 'origin', 'main');
   const fetches = join(at, 'fetches').replaceAll('\\', '/');
   git(repo, 'config', 'remote.origin.uploadpack', `echo one >> '${fetches}'; git-upload-pack`);
   const count = () => readFileSync(fetches, 'utf8').trim().split('\n').length;
   assert.deepEqual(await names(workspaces), wanted.toSorted());
   assert.equal(count(), 1);
   // A removal never trusts that one. VI: Việc xoá không bao giờ tin lần đó.
   assert.equal(await workspaces.isMerged(branches[0].id), true);
   assert.equal(count(), 2);
});

test('a fetch that gave nothing is not kept for the next check, and is told by its kind alone, once', async () => {
   const { repo, workspaces, worktree } = await project();
   await worktree('first');
   const told = [];
   workspaces.unchecked = (kind) => told.push(kind);
   git(repo, 'config', 'remote.origin.uploadpack', 'false');
   assert.deepEqual(await names(workspaces), []);
   assert.deepEqual(await names(workspaces), []);
   assert.deepEqual(told, ['NO_REMOTE']);
   git(repo, 'config', '--unset', 'remote.origin.uploadpack');
   assert.deepEqual(await names(workspaces), ['first']);
   // No origin for a while is no failure, and is not kept either. VI: Vắng origin một lúc không phải là lỗi, và cũng không được giữ.
   const later = new Workspaces(workspaces.store);
   git(repo, 'remote', 'rename', 'origin', 'away');
   assert.deepEqual(await names(later), []);
   git(repo, 'remote', 'rename', 'away', 'origin');
   assert.deepEqual(await names(later), ['first']);
   // "No" is an answer, not a failure. VI: "Không" là một câu trả lời, không phải lỗi.
   await worktree('open', false);
   assert.deepEqual(await names(workspaces), ['first']);
   assert.equal(told.length, 1);
});

test('a removal asked for during the shared fetch waits for it and fetches itself, so it sees what main is now', async () => {
   const { at, origin, repo, workspaces, worktree, listed } = await project();
   const before = git(origin, 'rev-parse', 'main');
   const one = await worktree('taken-back');
   const told = [];
   workspaces.unchecked = (kind) => told.push(kind);
   const log = join(at, 'fetches').replaceAll('\\', '/');
   writeFileSync(log, '');
   const steps = () => readFileSync(log, 'utf8').trim().split(/\s+/).join(' ');
   git(repo, 'config', 'remote.origin.uploadpack', `f() { git-upload-pack "$1"; echo read >> '${log}'; sleep 2; echo end >> '${log}'; }; f`);
   const marks = names(workspaces);
   for (let turn = 0; steps() !== 'read' && turn < 200; turn += 1) await new Promise((next) => setTimeout(next, 25));
   assert.equal(steps(), 'read');
   // The merge is taken back on origin after the shared fetch read it. VI: Lần gộp bị rút lại trên origin sau khi fetch chung đã đọc.
   git(origin, 'update-ref', 'refs/heads/main', before);
   await assert.rejects(workspaces.remove(one.id, false, { merged: true }), /no longer merged/);
   await marks;
   assert.equal(steps(), 'read end read end');
   assert.deepEqual(told, []);
   assert.ok(existsSync(join(one.path, 'taken-back.txt')));
   assert.match(listed(), /taken-back/);
});

test('a merged mark that could not be checked is asked for once more, and the failure is told by its kind alone, once', async () => {
   const { at, repo, workspaces, worktree } = await project();
   await worktree('first');
   const told = [];
   workspaces.unchecked = (kind) => told.push(kind);
   const log = join(at, 'fetches').replaceAll('\\', '/');
   const fetches = () => readFileSync(log, 'utf8').trim().split('\n').length;
   // Only the first fetch fails. VI: Chỉ lần fetch đầu bị lỗi.
   git(repo, 'config', 'remote.origin.uploadpack', `echo one >> '${log}'; [ $(wc -l < '${log}') -gt 1 ] && git-upload-pack`);
   assert.deepEqual(await names(workspaces), ['first']);
   assert.equal(fetches(), 2);
   assert.deepEqual(told, ['NO_REMOTE']);
   // One that keeps failing is asked twice and no more. VI: Lần nào cũng lỗi thì chỉ hỏi hai lần.
   const again = new Workspaces(workspaces.store);
   again.unchecked = (kind) => told.push(kind);
   writeFileSync(log, '');
   git(repo, 'config', 'remote.origin.uploadpack', `echo one >> '${log}'; false`);
   assert.deepEqual(await names(again), []);
   await new Promise((next) => setTimeout(next, 300));
   assert.equal(fetches(), 2);
   assert.deepEqual(told, ['NO_REMOTE', 'NO_REMOTE']);
   // "No" is an answer: nothing is asked again or told. VI: "Không" là một câu trả lời: không hỏi lại, không báo gì.
   const other = await project();
   await other.worktree('open', false);
   other.workspaces.unchecked = (kind) => told.push(kind);
   assert.deepEqual(await names(other.workspaces), []);
   assert.equal(told.length, 2);
});

test('a worktree that cannot be checked is never deleted', async () => {
   const { at, repo, workspaces, worktree, listed } = await project();
   const one = await worktree('kept');
   assert.deepEqual(await names(workspaces), ['kept']);
   const log = join(at, 'fetches').replaceAll('\\', '/');
   const refused = async () => {
      assert.equal(await workspaces.isMerged(one.id), false);
      await assert.rejects(workspaces.remove(one.id, false, { merged: true }), /no longer merged/);
      assert.ok(existsSync(join(one.path, 'kept.txt')));
      assert.match(listed(), /kept/);
   };
   git(repo, 'config', 'remote.origin.uploadpack', `echo one >> '${log}'; false`);
   await refused();
   assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 2, 'one fetch for each of the two questions');
   git(repo, 'config', '--unset', 'remote.origin.uploadpack');
   // The fetch works and the worktree itself cannot be read. VI: Fetch được nhưng không đọc được chính worktree.
   const index = join(git(one.path, 'rev-parse', '--absolute-git-dir'), 'index');
   const whole = readFileSync(index);
   writeFileSync(index, 'not an index');
   await refused();
   writeFileSync(index, whole);
   assert.equal(await workspaces.isMerged(one.id), true);
});

test('a cleanup stopped at any step before git leaves the worktree whole (DTD-2319)', async () => {
   const { workspaces, worktree } = await project();
   const one = await worktree('stopped');
   let steps = 0;
   for (let at = 1; ; at += 1) {
      steps = 0;
      const goOn = () => {
         steps += 1;
         if (steps === at) throw new Error('stopped');
      };
      const removed = await workspaces.remove(one.id, false, { merged: true, goOn }).then(() => true, (error) => assert.equal(error.message, 'stopped'));
      if (removed) break;
      assert.ok(existsSync(join(one.path, 'stopped.txt')), `whole after step ${at}`);
   }
   // Each check and the one right before git. VI: Từng lần kiểm tra và lần ngay trước git.
   assert.ok(steps >= 4, `${steps} steps`);
   assert.equal(existsSync(one.path), false);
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
      await assert.rejects(run.run(command, options, { ptyId: 'p1' }), /Usage: flowie worktree prune/, argv.join(' '));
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
   assert.ok(existsSync(join(away, 'keep.txt')));
   assert.ok(existsSync(join(away, 'linked.txt')));

   // Moved away, and an ordinary folder put at the old path: git calls the registration prunable.
   // VI: Bị dời đi, và một thư mục thường được đặt ở đường dẫn cũ: git gọi đăng ký đó là prunable.
   const replaced = await worktree('replaced');
   renameSync(replaced.path, join(at, 'away-replaced'));
   mkdirSync(replaced.path);
   writeFileSync(join(replaced.path, 'sentinel.txt'), 'mine\n');
   await assert.rejects(workspaces.remove(replaced.id, false, { merged: true }), /no longer merged/);
   await assert.rejects(workspaces.remove(replaced.id, false), /Git could not remove/);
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

test('review 3: ignored local files, nested repositories at any depth, hidden index edits and initialized submodules keep a merged worktree', async () => {
   const { at, workspaces, worktree } = await project();
   const env = await worktree('env');
   writeFileSync(join(env.path, '.env'), 'SECRET=1\n');
   const vendor = await worktree('vendor');
   mkdirSync(join(vendor.path, 'vendor'));
   git(join(vendor.path, 'vendor'), 'init', '-q');
   // A repository deep inside an allowed build folder. VI: Repository nằm sâu trong thư mục build được phép.
   const inBuild = await worktree('in-build');
   mkdirSync(join(inBuild.path, 'build', 'nested'), { recursive: true });
   git(join(inBuild.path, 'build', 'nested'), 'init', '-q');
   writeFileSync(join(inBuild.path, 'build', 'nested', 'private.txt'), 'mine\n');
   // Edits status does not show: assume-unchanged and skip-worktree. VI: Thay đổi mà status không hiện.
   const assumed = await worktree('assumed');
   git(assumed.path, 'update-index', '--assume-unchanged', 'a.txt');
   writeFileSync(join(assumed.path, 'a.txt'), 'hidden edit\n');
   const skipped = await worktree('skipped');
   git(skipped.path, 'update-index', '--skip-worktree', 'a.txt');
   writeFileSync(join(skipped.path, 'a.txt'), 'hidden edit\n');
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
   await assert.rejects(workspaces.remove(inBuild.id, false, { merged: true }), /no longer merged/);
   await assert.rejects(workspaces.remove(assumed.id, false, { merged: true }), /no longer merged/);
   assert.ok(existsSync(join(vendor.path, 'vendor', '.git')));
   assert.ok(existsSync(join(inBuild.path, 'build', 'nested', 'private.txt')));
   assert.match(readFileSync(join(assumed.path, 'a.txt'), 'utf8'), /hidden edit/);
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

test('review 4: a graft or replace ref cannot make an unpushed branch look merged, and the branch is kept', async () => {
   const { repo, workspaces, worktree } = await project();
   await worktree('published');
   const local = await worktree('local', false);
   git(repo, 'fetch', '-q', 'origin');
   git(repo, 'replace', '--graft', 'origin/main', 'origin/main^', 'local');
   assert.equal(await workspaces.isMerged(local.id), false);
   await assert.rejects(workspaces.remove(local.id, false, { merged: true }), /no longer merged/);
   assert.ok(existsSync(local.path));
   assert.match(git(repo, 'branch', '--list', 'local'), /local/);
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
   mkdirSync(join(home, 'trees', 'here', 'src'), { recursive: true });
   symlinkSync(join(home, 'trees', 'here'), join(home, 'alias-here'), WINDOWS ? 'junction' : 'dir');
   // The folder the command runs in, reached through a junction. VI: Thư mục nơi lệnh chạy, tới qua một junction.
   const caller = { chatId: 'lead', worktreeId: 'r::/own', cwd: join(home, 'alias-here', 'src') };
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

test('review 7 (Windows): a program running from inside a merged worktree is never stopped; the cleanup is refused, naming it', { skip: !WINDOWS }, async () => {
   const { workspaces, worktree, listed } = await project();
   const merged = await worktree('running');
   const bin = join(merged.path, 'node_modules', 'electron', 'dist');
   mkdirSync(bin, { recursive: true });
   copyFileSync(join(process.env.SystemRoot, 'System32', 'PING.EXE'), join(bin, 'electron.exe'));
   const inside = spawn(join(bin, 'electron.exe'), ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
   try {
      assert.equal(await workspaces.isMerged(merged.id), true);
      await assert.rejects(workspaces.remove(merged.id, false, { merged: true }), (error) => {
         assert.match(error.en, new RegExp(`electron\\.exe \\(${inside.pid}\\).* is in use`, 'i'));
         assert.match(error.en, /the worktree is intact/);
         return true;
      });
      assert.equal(inside.exitCode, null);
      assert.ok(existsSync(join(merged.path, 'running.txt')));
      assert.match(listed(), /[\\/]running\s/);
   } finally {
      inside.kill();
   }
});

test('Windows: a file another program holds refuses the cleanup with that program named, and nothing is deleted', { skip: !WINDOWS }, async () => {
   const { workspaces, worktree, listed } = await project();
   const merged = await worktree('held');
   const file = join(merged.path, 'a.txt');
   // The index is written well after a.txt, so status trusts its timestamps and never has to open it.
   // VI: Index được ghi sau a.txt đủ lâu, để status tin dấu thời gian và không cần mở file.
   await new Promise((resolve) => setTimeout(resolve, 1500));
   git(merged.path, 'update-index', '--really-refresh');
   const holder = await holding(file, 'None');
   try {
      await assert.rejects(workspaces.remove(merged.id, false, { merged: true }), (error) => {
         assert.match(error.en, /PowerShell.*\(\d+\).* is in use/i);
         return true;
      });
      assert.ok(existsSync(join(merged.path, 'held.txt')));
      assert.match(listed(), /[\\/]held\s/);
   } finally {
      holder.kill();
   }
});

test('round 3, 1: a bare repository inside an allowed build folder keeps a merged worktree', async () => {
   const { workspaces, worktree } = await project();
   const merged = await worktree('bare');
   const bare = join(merged.path, 'build', 'private.git');
   git(merged.path, 'init', '-q', '--bare', '-b', 'main', bare);
   const tree = execFileSync('git', ['mktree'], { cwd: bare, input: '' }).toString().trim();
   const commit = git(bare, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit-tree', tree, '-m', 'private');
   git(bare, 'update-ref', 'refs/heads/main', commit);
   assert.equal(await workspaces.isMerged(merged.id), false);
   await assert.rejects(workspaces.remove(merged.id, false, { merged: true }), /no longer merged/);
   assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), commit);
});

test('round 3, 2 (Windows): a file in node_modules held without delete sharing refuses the cleanup; git keeps the worktree', { skip: !WINDOWS }, async () => {
   const { workspaces, worktree, listed } = await project();
   const merged = await worktree('locked');
   mkdirSync(join(merged.path, 'node_modules'));
   const file = join(merged.path, 'node_modules', 'locked.txt');
   writeFileSync(file, 'x\n');
   const holder = await holding(file, 'Read');
   try {
      assert.equal(await workspaces.isMerged(merged.id), true);
      await assert.rejects(workspaces.remove(merged.id, false, { merged: true }), (error) => {
         assert.match(error.en, /locked\.txt.* is in use/);
         return true;
      });
      assert.ok(existsSync(join(merged.path, '.git')));
      assert.match(listed(), /[\\/]locked\s/);
   } finally {
      holder.kill();
   }
});

test('round 3, 3: a checkout made again at the same path is not the one Flowie made', async () => {
   const { repo, workspaces, worktree } = await project();
   const merged = await worktree('again');
   git(repo, 'worktree', 'remove', merged.path);
   git(repo, 'worktree', 'add', '-q', '--detach', merged.path, 'again');
   assert.equal(await workspaces.isMerged(merged.id), false);
   await assert.rejects(workspaces.remove(merged.id, false, { merged: true }), /no longer merged/);
   assert.ok(existsSync(join(merged.path, 'again.txt')));
});

test('round 3, 4: a commit left behind in the reflog, or a moved ancestor folder, keeps a merged worktree', async () => {
   const { at, workspaces, worktree } = await project();
   const left = await worktree('left');
   git(left.path, 'checkout', '-q', '--detach');
   git(left.path, 'commit', '-q', '--allow-empty', '-m', 'private');
   git(left.path, 'checkout', '-q', 'left');
   assert.equal(await workspaces.isMerged(left.id), false);

   // Every folder between the workspaces folder and the worktree must be real: the project folder is moved
   // out and a junction put in its place. VI: Mọi thư mục giữa thư mục workspaces và worktree phải là thật: thư mục dự án
   // VI: bị dời ra ngoài và một junction được đặt vào chỗ đó.
   const moved = await worktree('moved');
   const parent = join(at, 'worktrees', 'repo');
   const outside = join(at, 'elsewhere');
   renameSync(parent, outside);
   symlinkSync(outside, parent, WINDOWS ? 'junction' : 'dir');
   assert.equal(await workspaces.isMerged(moved.id), false);
   await assert.rejects(workspaces.remove(moved.id, false, { merged: true }), /no longer merged/);
   assert.ok(existsSync(join(outside, 'moved', 'moved.txt')));
});

test('round 3, 4: changes made while the holders are scanned are caught by the check right before git', async () => {
   const { at, workspaces, worktree } = await project();
   const late = await worktree('late-env');
   const detached = await worktree('late-commit');
   const swapped = await worktree('late-swap');
   const scan = holders.whoHolds;
   const during = new Map([
      [late.path, () => writeFileSync(join(late.path, '.env'), 'SECRET=1\n')],
      [detached.path, () => {
         git(detached.path, 'checkout', '-q', '--detach');
         git(detached.path, 'commit', '-q', '--allow-empty', '-m', 'private');
      }],
      [swapped.path, () => {
         renameSync(join(at, 'worktrees', 'repo'), join(at, 'away'));
         symlinkSync(join(at, 'away'), join(at, 'worktrees', 'repo'), WINDOWS ? 'junction' : 'dir');
      }],
   ]);
   holders.whoHolds = async (folder) => {
      const answer = await scan(folder);
      for (const [path, change] of during) if (folder.toLowerCase() === path.toLowerCase()) change();
      return answer;
   };
   try {
      await assert.rejects(workspaces.remove(late.id, false, { merged: true }), /no longer merged/);
      assert.ok(existsSync(join(late.path, '.env')));
      await assert.rejects(workspaces.remove(detached.id, false, { merged: true }), /no longer merged/);
      assert.ok(existsSync(join(detached.path, 'late-commit.txt')));
      await assert.rejects(workspaces.remove(swapped.id, false, { merged: true }), /no longer merged/);
      assert.ok(existsSync(join(at, 'away', 'late-swap', 'late-swap.txt')));
   } finally {
      holders.whoHolds = scan;
   }
});

test('a folder in use only for a moment (a terminal just stopped) is removed on the first try; one that stays in use is refused', async () => {
   const { workspaces, worktree, listed } = await project();
   const brief = await worktree('brief');
   const stays = await worktree('stays');
   const scan = holders.whoHolds;
   let asked = 0;
   holders.whoHolds = async (folder) => {
      const answer = await scan(folder);
      asked += 1;
      if (folder.toLowerCase() === stays.path.toLowerCase() || asked === 1) {
         return { ...answer, busy: [join(folder, 'shell-cwd')] };
      }
      return answer;
   };
   try {
      await workspaces.remove(brief.id, false, { merged: true });
      assert.equal(existsSync(brief.path), false);
      assert.ok(asked >= 2);
      await assert.rejects(workspaces.remove(stays.id, false, { merged: true }), /shell-cwd.* is in use/);
      assert.ok(existsSync(join(stays.path, 'stays.txt')));
      assert.match(listed(), /[\\/]stays\s/);
   } finally {
      holders.whoHolds = scan;
   }
});

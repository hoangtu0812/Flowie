// The folder kept for a project is the one the app lists as its main worktree, letter for letter, however the project was added: it is where
// its files, chats and terminals open, and its id is made from it.
// VI: Thư mục đã lưu cho dự án trùng từng chữ với worktree chính mà app liệt kê, dù dự án được thêm theo cách nào: đó là nơi file, chat và
// VI: terminal của nó mở ra, và mã của nó được tạo từ đường dẫn này.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';

const load = createRequire(import.meta.url);
const { Workspaces } = load('../dist/ai/workspaces.js');
const { listWorktrees } = load('../dist/ai/git.js');
const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'flowie main-')));
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
const git = (folder, ...args) => execFileSync('git', ['-C', join(home, folder), '-c', 'user.name=M', '-c', 'user.email=m@example.com', '-c', 'commit.gpgsign=false', '-c', 'protocol.file.allow=always', '-c', 'init.defaultBranch=main', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
const commit = (folder) => git(folder, 'commit', '-q', '--allow-empty', '-m', 'first');
git('.', 'init', '-q', 'app');
commit('app');
git('app', 'worktree', 'add', '-q', '../app side', '-b', 'side');

async function added(folder) {
   const saved = { repos: [], worktreeMeta: {}, worktreeLineageById: {}, retiredWorktreeNamesByRepo: {}, settings: { workspaceDir: join(home, 'never'), nestWorkspaces: true, branchPrefix: 'none' } };
   const workspaces = new Workspaces({ get: () => saved, update: (change) => void change(saved) });
   const repo = await workspaces.addRepo(join(home, folder));
   const [{ worktrees }] = await workspaces.list();
   return { repo, worktrees, main: worktrees.find(({ id }) => id === `${repo.id}::${repo.path}`) };
}

test('a project added by another of its worktrees, or through a link, still goes by its main folder', async () => {
   symlinkSync(join(home, 'app'), join(home, 'link'), 'junction');
   for (const folder of ['app', 'app side', 'link']) {
      const { repo, worktrees, main } = await added(folder);
      assert.equal(resolve(repo.path), join(home, 'app'), folder);
      assert.equal(main?.isMainWorktree, true, folder);
      assert.equal(worktrees.length, 2);
   }
});

test('a submodule and a repository whose own files are elsewhere work in their folder, not among those files', async () => {
   git('app', 'submodule', '--quiet', 'add', join(home, 'app side'), 'part');
   git('.', 'init', '-q', '--separate-git-dir', join(home, 'files of git'), 'apart');
   commit('apart');
   for (const folder of ['app/part', 'apart']) {
      const { repo, main } = await added(folder);
      assert.equal(resolve(repo.path), join(home, folder));
      assert.equal(main?.isMainWorktree, true, folder);
   }
});

test('asked through a link to another worktree, the main one is still there', async () => {
   symlinkSync(join(home, 'app side'), join(home, 'link to side'), 'junction');
   const listed = async (folder) => (await listWorktrees(join(home, folder))).map(({ path }) => resolve(path));
   assert.deepEqual(await listed('link to side'), [join(home, 'app'), join(home, 'app side')]);
   // Where the main one is cannot be told from here, and this folder is not it. VI: Từ đây không biết được worktree chính ở đâu, và thư mục này không phải nó.
   git('apart', 'worktree', 'add', '-q', '../apart side', '-b', 'side');
   symlinkSync(join(home, 'apart side'), join(home, 'link to apart side'), 'junction');
   for (const folder of ['apart side', 'link to apart side']) assert.deepEqual(await listed(folder), [join(home, 'files of git'), join(home, 'apart side')]);
   symlinkSync(join(home, 'apart'), join(home, 'link to apart'), 'junction');
   for (const folder of ['apart', 'link to apart']) assert.deepEqual(await listed(folder), [join(home, 'apart'), join(home, 'apart side')]);
});

test('a main worktree that was moved, and has a file called HEAD, is not taken for git’s own folder', async () => {
   git('.', 'init', '-q', 'moved');
   commit('moved');
   git('moved', 'worktree', 'add', '-q', '../left behind', '-b', 'side');
   renameSync(join(home, 'moved'), join(home, 'elsewhere'));
   git('elsewhere', 'worktree', 'repair', join(home, 'left behind'));
   writeFileSync(join(home, 'elsewhere', 'HEAD'), 'a file of the project');
   assert.deepEqual((await listWorktrees(join(home, 'left behind'))).map(({ path }) => resolve(path)), [join(home, 'elsewhere'), join(home, 'left behind')]);
});

test('a worktree of a bare repository is a project of its own folder', async () => {
   git('.', 'clone', '-q', '--bare', 'app', 'bare.git');
   git('bare.git', 'worktree', 'add', '-q', '../out of bare', 'main');
   const { repo, worktrees, main } = await added('out of bare');
   assert.equal(resolve(repo.path), join(home, 'out of bare'));
   assert.deepEqual(worktrees, [main]);
});

// The strip of a chat whose folder is gone offers its branch again. VI: Dải báo của chat bị mất thư mục cho tạo lại nhánh.
test('a branch whose folder was removed, or deleted by hand, gets it back at the same place with what was committed', async () => {
   mkdirSync(join(home, 'made'));
   const saved = { repos: [], worktreeMeta: {}, worktreeLineageById: {}, retiredWorktreeNamesByRepo: {}, settings: { workspaceDir: join(home, 'made'), nestWorkspaces: true, branchPrefix: 'none' } };
   const workspaces = new Workspaces({ get: () => saved, update: (change) => void change(saved) });
   const repo = await workspaces.addRepo(join(home, 'app'));
   const again = (branch) => workspaces.create({ repoId: repo.id, name: branch, branch, branchMode: 'existing' });
   await workspaces.create({ repoId: repo.id, name: 'other' });
   for (const how of ['removed', 'deleted']) {
      const made = await workspaces.create({ repoId: repo.id, name: how });
      execFileSync('git', ['-C', made.path, '-c', 'user.name=M', '-c', 'user.email=m@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', how]);
      // One that is still there is not taken from who works in it. VI: Thư mục còn đó thì không bị lấy khỏi bên đang làm trong nó.
      await assert.rejects(again(how));
      assert.ok(existsSync(made.path));
      if (how === 'removed') git('app', 'worktree', 'remove', made.path);
      else rmSync(made.path, { recursive: true, maxRetries: 5 });
      const back = await again(how);
      assert.deepEqual([back.id, back.branch], [made.id, how]);
      assert.equal(execFileSync('git', ['-C', back.path, 'log', '-1', '--format=%s']).toString().trim(), how);
   }
   // One made by hand elsewhere comes back where it was; not while the folder around it is away too. VI: Worktree tự tạo ở chỗ khác thì trở lại đúng chỗ
   // VI: cũ; nhưng thư mục chứa nó cũng không thấy thì chưa.
   mkdirSync(join(home, 'by hand'));
   git('app', 'worktree', 'add', '-q', '../by hand/place', '-b', 'hand');
   rmSync(join(home, 'by hand', 'place'), { recursive: true, maxRetries: 5 });
   renameSync(join(home, 'by hand'), join(home, 'away'));
   await assert.rejects(again('hand'));
   renameSync(join(home, 'away'), join(home, 'by hand'));
   assert.equal(resolve((await again('hand')).path), join(home, 'by hand', 'place'));
   const recorded = async (branch) => (await listWorktrees(join(home, 'app'))).filter((one) => one.branch === branch).length;
   const lose = (name) => rmSync(join(home, 'made', 'app', name), { recursive: true, maxRetries: 5 });
   // Another whose folder is not there keeps its record: it may be on a drive that is away. VI: Worktree khác không thấy thư mục thì vẫn giữ bản ghi: có
   // VI: thể nó nằm trên ổ đĩa chưa cắm.
   lose('other');
   lose('removed');
   await again('removed');
   assert.equal(await recorded('other'), 1);
   // A locked one is not replaced, and is told of. VI: Bản ghi bị khoá thì không bị thay, và được nói rõ.
   git('app', 'worktree', 'lock', join(home, 'made', 'app', 'removed'));
   lose('removed');
   await assert.rejects(again('removed'), /locked in git/);
   assert.equal(await recorded('removed'), 1);
   // Nor one that was left on another branch. VI: Bản ghi đang ở nhánh khác cũng vậy.
   execFileSync('git', ['-C', join(home, 'made', 'app', 'deleted'), 'switch', '-q', '-c', 'elsewhere']);
   lose('deleted');
   await assert.rejects(again('deleted'));
   assert.equal(await recorded('elsewhere'), 1);
});

// The folder kept for a project is the one the app lists as its main worktree, letter for letter, however the project was added: it is where
// its files, chats and terminals open, and its id is made from it.
// VI: Thư mục đã lưu cho dự án trùng từng chữ với worktree chính mà app liệt kê, dù dự án được thêm theo cách nào: đó là nơi file, chat và
// VI: terminal của nó mở ra, và mã của nó được tạo từ đường dẫn này.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';

const { Workspaces } = createRequire(import.meta.url)('../dist/ai/workspaces.js');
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

test('a worktree of a bare repository is a project of its own folder', async () => {
   git('.', 'clone', '-q', '--bare', 'app', 'bare.git');
   git('bare.git', 'worktree', 'add', '-q', '../out of bare', 'main');
   const { repo, worktrees, main } = await added('out of bare');
   assert.equal(resolve(repo.path), join(home, 'out of bare'));
   assert.deepEqual(worktrees, [main]);
});

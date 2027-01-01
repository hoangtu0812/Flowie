// A branch of a project whose own folder has no commit (DTD-2457), with real git: made when what it begins from is there, as after `git init` and
// `git fetch`, and otherwise refused in words that say what to do.
// VI: Nhánh của một dự án mà thư mục của nó chưa có commit (DTD-2457), với git thật: tạo được khi điểm bắt đầu đã có, như sau `git init` và
// VI: `git fetch`, còn không thì bị từ chối bằng lời nói rõ cần làm gì.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const { Workspaces } = createRequire(import.meta.url)('../dist/ai/workspaces.js');
const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'flowie-first-branch-')));
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
const git = (folder, ...args) => execFileSync('git', ['-C', join(home, folder), '-c', 'user.name=M', '-c', 'user.email=m@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const make = async (folder, more) => {
   mkdirSync(join(home, `${folder}-trees`), { recursive: true });
   const saved = { repos: [{ id: 'r', path: join(home, folder).replaceAll('\\', '/'), displayName: folder, kind: 'git' }], worktreeMeta: {}, worktreeLineageById: {}, retiredWorktreeNamesByRepo: {}, settings: { workspaceDir: join(home, `${folder}-trees`), nestWorkspaces: true, branchPrefix: 'none' } };
   return new Workspaces({ get: () => saved, update: (change) => void change(saved) }).create({ repoId: 'r', name: 'job', ...more });
};
git('.', 'init', '-q', 'origin');
git('origin', 'commit', '-q', '--allow-empty', '-m', 'first');
git('origin', 'branch', 'side');

test('a folder that only fetched its remote still gets a branch, from the remote or from a branch that is there', async () => {
   git('.', 'init', '-q', 'fetched');
   git('fetched', 'remote', 'add', 'origin', join(home, 'origin'));
   git('fetched', 'fetch', '-q');
   assert.throws(() => git('fetched', 'rev-parse', '--verify', '-q', 'HEAD'), 'its own folder has no commit');
   const { path } = await make('fetched');
   assert.equal(execFileSync('git', ['-C', path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), git('origin', 'rev-parse', 'main'));
   git('fetched', 'branch', 'side', 'origin/side');
   await make('fetched', { name: 'side', branch: 'side', branchMode: 'existing' });
});

test('a project without any commit is told to make the first one; a wrong start in one that has some stays what git says', async () => {
   git('.', 'init', '-q', 'empty');
   await assert.rejects(make('empty'), { en: 'The project has no commit yet, so no branch can begin from it. Make the first commit, then try again.' });
   await assert.rejects(make('origin', { baseRef: 'gone' }), (cause) => /gone/.test(cause.message) && !/no commit yet/.test(cause.message));
});

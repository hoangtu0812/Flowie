// Worktrees of a project inside WSL go beside it, in its Linux (DTD-2301), here through a stand-in for wsl.exe. Files under
// //wsl.localhost/Test are read from the folder that stands for that Linux, as Windows reads them from the real one.
// VI: Worktree của dự án trong WSL nằm cạnh dự án, trong bản Linux của nó (DTD-2301), ở đây qua một wsl.exe giả. File dưới
// VI: //wsl.localhost/Test được đọc từ thư mục đóng vai bản Linux đó, như Windows đọc từ bản thật.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const load = createRequire(import.meta.url);
const linux = realpathSync.native(mkdtempSync(join(tmpdir(), 'flowie-wslw-')));
process.env.FLOWIE_WSL_PATH = fileURLToPath(new URL('./fake-wsl.mjs', import.meta.url));
process.env.FAKE_LINUX = linux;
const HOST = '//wsl.localhost/Test';
const there = (path) => (typeof path === 'string' ? path.replace(/^(?:\\\\\?\\UNC\\|[\\/]{1,2})wsl\.localhost[\\/]Test/, () => linux) : path);
for (const [from, names] of [['node:fs', ['existsSync']], ['node:fs/promises', ['lstat', 'readdir', 'readFile', 'realpath', 'stat', 'writeFile']]]) {
   const real = load(from);
   for (const name of names) {
      const own = real[name];
      real[name] = (path, ...rest) => {
         const found = own(there(path), ...rest);
         return name === 'realpath' && there(path) !== path ? found.then((at) => resolve(at.replace(linux, () => HOST))) : found;
      };
   }
}
// Windows itself is asked for the programs using a folder, and there is no such folder. VI: Chính Windows được hỏi chương trình nào dùng thư mục, mà thư mục này thì không có.
load('../dist/ai/holders.js').whoHolds = async () => ({ programs: [], busy: [], holders: [] });
const { linuxOf } = load('../dist/ai/wsl.js');
const { Workspaces } = load('../dist/ai/workspaces.js');

const gitIn = (folder, ...args) => execFileSync('git', ['-C', join(linux, folder), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const state = (how = {}) => writeFileSync(join(linux, 'state.json'), JSON.stringify(how));
const calls = () => readFileSync(join(linux, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line).args);
const inHome = () => readdirSync(join(linux, 'nhà của tôi')).sort();
beforeEach(() => (state(), writeFileSync(join(linux, 'calls.jsonl'), '')));
after(() => rmSync(linux, { recursive: true, force: true, maxRetries: 5 }));

// A project with an origin, beside nothing else. VI: Một dự án có origin, cạnh nó không có gì.
function project(name = 'dự án') {
   rmSync(join(linux, 'nhà của tôi'), { recursive: true, force: true, maxRetries: 5 });
   rmSync(join(linux, 'origin.git'), { recursive: true, force: true, maxRetries: 5 });
   const folder = join('nhà của tôi', name);
   mkdirSync(join(linux, folder), { recursive: true });
   gitIn(folder, 'init', '-q', '-b', 'main');
   for (const [key, value] of [['user.name', 'M'], ['user.email', 'm@example.com'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) gitIn(folder, 'config', key, value);
   writeFileSync(join(linux, folder, '.gitignore'), '.env\n');
   gitIn(folder, 'add', '-A');
   gitIn(folder, 'commit', '-qm', 'first');
   gitIn('.', 'clone', '-q', '--bare', folder, 'origin.git');
   gitIn(folder, 'remote', 'add', 'origin', join(linux, 'origin.git'));
   gitIn(folder, 'fetch', '-q');
   gitIn(folder, 'remote', 'set-head', 'origin', 'main');
   const saved = {
      repos: [{ id: 'r', path: `${HOST}/nhà của tôi/${name}`, displayName: 'Another name', kind: 'git' }],
      worktreeMeta: {}, worktreeLineageById: {}, retiredWorktreeNamesByRepo: {},
      settings: { workspaceDir: join(linux, 'never'), nestWorkspaces: true, branchPrefix: 'none' },
   };
   const workspaces = new Workspaces({ get: () => saved, update: (change) => void change(saved) });
   return { saved, folder, workspaces, make: (name, more) => workspaces.create({ repoId: 'r', name, ...more }) };
}
const BESIDE = `${HOST}/nhà của tôi/dự án-worktrees`;

test('a worktree goes beside the project, made by the git in Linux, under a name Windows can write', async () => {
   const { saved, make } = project();
   const made = await make('Sửa lỗi');
   assert.equal(made.path, `${BESIDE}/Sửa-lỗi`);
   assert.equal(made.id, `r::${made.path}`);
   assert.ok(calls().some((args) => args.includes('add') && args.at(-2) === '/nhà của tôi/dự án-worktrees/Sửa-lỗi'), 'git in Linux made it');
   assert.equal(saved.settings.projectFolders.r, BESIDE);
   assert.equal((await make('Sửa lỗi', { branch: 'other' })).path, `${BESIDE}/Sửa-lỗi-2`, 'the same name again');
   assert.equal((await make('a\\b:c?*"<|>d')).path, `${BESIDE}/a-b-c-d`);
   assert.ok(!existsSync(join(linux, 'never')), 'the folder for projects on Windows is not touched');
});

test('what is there and not made by Flowie is left alone, whatever it is', async () => {
   const { folder, make } = project();
   const theirs = join(linux, `${folder}-worktrees`);
   mkdirSync(theirs);
   writeFileSync(`${theirs}-2`, 'a file');
   assert.equal((await make('one')).path, `${BESIDE}-3/one`);
   assert.deepEqual(readdirSync(theirs), []);
   assert.equal(readFileSync(`${theirs}-2`, 'utf8'), 'a file');
   rmSync(theirs, { recursive: true });
   assert.equal((await make('two')).path, `${BESIDE}-3/two`, 'the project stays where it began');
});

test('a place that cannot be used makes nothing and says why', async () => {
   const { saved, make, folder } = project();
   const refused = async (words) => {
      await assert.rejects(make('one', { branch: 'one' }), (cause) => words.test(cause.vi));
      assert.deepEqual([inHome(), gitIn(folder, 'branch', '--format=%(refname:short)')], [['dự án'], 'main']);
      assert.equal(saved.settings.projectFolders, undefined);
   };
   state({ readOnly: true });
   await refused(/\/nhà của tôi\/dự án-worktrees, nhưng chưa tạo được thư mục đó.*Permission denied/);
   state({ noGit: true });
   await refused(/Test chưa có git/);
   state();
   if (process.platform === 'win32') {
      saved.repos[0].path = '//wsl.localhost/Mất/app';
      await refused(/WSL không mở được Mất/);
      saved.repos[0].path = `${HOST}/nhà của tôi/dự án`;
   }
   gitIn('nhà của tôi', 'init', '-q');
   await assert.rejects(make('one'), (cause) => /thuộc một repository khác/.test(cause.vi));
   assert.deepEqual(inHome(), ['.git', 'dự án']);
});

test('a worktree git would not make leaves no empty folder behind', async () => {
   const { saved, make } = project();
   await assert.rejects(make('one', { branch: 'main', branchMode: 'existing' }), /main/);
   assert.deepEqual([inHome(), saved.settings.projectFolders], [['dự án'], {}]);
});

test('the clean-up takes only a merged worktree Flowie made, and its folder once that is empty', async () => {
   const { saved, folder, workspaces, make } = project();
   const ours = await make('ours');
   gitIn(`${folder}-worktrees/ours`, 'commit', '-q', '--allow-empty', '-m', 'work');
   gitIn(folder, 'merge', '-q', '--no-ff', '-m', 'merge', 'ours');
   gitIn(folder, 'push', '-q', 'origin', 'main');
   gitIn(folder, 'worktree', 'add', '-q', '-b', 'theirs', join(linux, `${folder}-worktrees`, 'theirs'));
   assert.deepEqual((await workspaces.merged()).map(({ name }) => name), ['ours']);
   const theirs = `r::${BESIDE}/theirs`;
   await assert.rejects(workspaces.remove(theirs, false, { merged: true }), /no longer merged/);
   writeFileSync(join(there(ours.path), 'new'), '');
   await assert.rejects(workspaces.remove(ours.id, false), /modified or untracked/);
   assert.deepEqual(await workspaces.merged(), []);
   rmSync(join(there(ours.path), 'new'));
   await workspaces.remove(ours.id, false, { merged: true });
   assert.ok(!calls().some((args) => args.includes('--force')));
   assert.deepEqual(readdirSync(join(linux, `${folder}-worktrees`)), ['theirs']);
   gitIn(folder, 'worktree', 'remove', join(linux, `${folder}-worktrees`, 'theirs'));
   await workspaces.remove((await make('last')).id, false);
   assert.deepEqual([inHome(), saved.settings.projectFolders], [['dự án'], {}]);
});

test('worktrees asked for at the same moment go in one folder, also while the last one before them is removed', async () => {
   const { saved, workspaces, make } = project();
   const first = await Promise.all([make('one'), make('two'), make('one')]);
   assert.deepEqual(first.map(({ path }) => path).sort(), [`${BESIDE}/one`, `${BESIDE}/one-2`, `${BESIDE}/two`]);
   const [next] = await Promise.all([make('three'), ...first.map(({ id }) => workspaces.remove(id, false))]);
   assert.equal(next.path, `${BESIDE}/three`);
   assert.deepEqual([inHome(), saved.settings.projectFolders], [['dự án', 'dự án-worktrees'], { r: BESIDE }]);
   await assert.rejects(make('four', { branch: 'main', branchMode: 'existing' }));
   assert.equal((await make('five')).path, `${BESIDE}/five`, 'one that failed holds up no other');
});

test('letter case tells two projects in Linux apart, and both ways to write the host are one', async () => {
   const { workspaces, saved } = project();
   saved.repos[0].path = `${HOST}/nhà của tôi/DỰ ÁN`;
   await workspaces.addRepo(`${HOST}/nhà của tôi/dự án`);
   assert.equal(saved.repos.length, 2);
   await workspaces.addRepo('\\\\wsl$\\Test\\nhà của tôi\\dự án');
   assert.equal(saved.repos.length, 2);
});

// Elsewhere `join` turns the // of such a path into one. VI: Ở hệ khác, `join` đổi // của đường dẫn kiểu này thành một dấu.
test('files are copied and the setup command is run in Linux, in the new worktree', { skip: process.platform !== 'win32' && 'WSL is only on Windows' }, async () => {
   const { saved, folder, workspaces, make } = project();
   writeFileSync(join(linux, folder, '.env'), 'KEY=1');
   saved.repos[0].prepare = { files: ['.env'], command: 'npm ci && echo "$HOME"' };
   const { id, path } = await make('one');
   for (let tries = 0; saved.worktreeMeta[id].prepared.state === 'running' && tries < 400; tries++) await new Promise((done) => setTimeout(done, 25));
   assert.deepEqual([saved.worktreeMeta[id].prepared.state, saved.worktreeMeta[id].prepared.skipped, workspaces.preparing.output(id)], ['done', [], 'ran in Linux\n']);
   assert.equal(readFileSync(join(there(path), '.env'), 'utf8'), 'KEY=1');
   const run = calls().find((args) => args.includes('bash'));
   assert.deepEqual([run[3], run.at(-1)], ['/nhà của tôi/dự án-worktrees/one', 'npm ci && echo "$HOME"']);
   assert.equal(linuxOf(path), 'Test');
});

test('a setup command that is stopped is ended in Linux as well, by a mark only it has', { skip: process.platform !== 'win32' && 'WSL is only on Windows' }, async () => {
   const { saved, workspaces, make } = project();
   saved.repos[0].prepare = { files: [], command: 'nohup npm ci' };
   state({ stays: true });
   const { id } = await make('one');
   const runs = () => readFileSync(join(linux, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter(({ args }) => args.includes('bash'));
   for (let tries = 0; !runs().length && tries < 400; tries++) await new Promise((done) => setTimeout(done, 25));
   await workspaces.preparing.stop(id);
   assert.equal(saved.worktreeMeta[id].prepared.state, 'stopped');
   const [started, ended] = runs();
   assert.match(started.env.FLOWIE_SETUP, /^[0-9a-f-]{36}$/);
   assert.equal(ended.args.at(-1), `FLOWIE_SETUP=${started.env.FLOWIE_SETUP}`);
});

test('a repository whose git files are elsewhere in Linux opens in its own folder', async () => {
   const { workspaces, saved } = project();
   gitIn('nhà của tôi', 'init', '-q', '-b', 'main', '--separate-git-dir', join(linux, 'nhà của tôi', 'file của git'), 'tách riêng');
   gitIn(join('nhà của tôi', 'tách riêng'), '-c', 'user.name=M', '-c', 'user.email=m@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'first');
   saved.repos = [];
   const repo = await workspaces.addRepo(`${HOST}/nhà của tôi/tách riêng`);
   assert.equal(repo.path, `${HOST}/nhà của tôi/tách riêng`);
   assert.deepEqual((await workspaces.list())[0].worktrees.map(({ path, isMainWorktree }) => [path, isMainWorktree]), [[repo.path, true]]);
});

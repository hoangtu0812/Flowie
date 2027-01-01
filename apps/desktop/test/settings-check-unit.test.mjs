// The checks every settings change passes in main before it is saved (src/ai/settings-check.ts): exact types and
// values only, nothing coerced, and a workspace folder that is a real, writable folder outside system folders and repos.
// VI: Các bước kiểm tra mọi thay đổi cài đặt phải qua trong main trước khi lưu (src/ai/settings-check.ts): chỉ đúng kiểu và
// VI: giá trị, không ép kiểu, và thư mục workspace là thư mục thật, ghi được, ngoài thư mục hệ thống và repo.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, parse, sep } from 'node:path';
import { after, before, test } from 'node:test';
import check from '../dist/ai/settings-check.js';
import gitModule from '../dist/ai/git.js';

const { checkSettingsChange, checkBranchPrefix, checkWorkspaceDir, isTaken, isWithin, worktreeParent } = check;
const current = {
   workspaceDir: '/x',
   nestWorkspaces: true,
   branchPrefix: 'git-username',
   branchPrefixCustom: '',
   defaultAgent: 'claude',
   usage: { claude: true, codex: true, antigravity: true, show: 'used' },
   orchestration: { enabled: true, depth: 2, autoClose: true, coordinatorApproves: false },
   updates: { behavior: 'install', delayDays: 0 },
};
let home;
const refused = (work, words) =>
   assert.rejects(work, (error) => {
      assert.ok(error.vi && error.en, 'a reason in both languages');
      if (words) assert.match(error.en, words);
      return true;
   });

before(async () => {
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-settings-check-')));
});
after(async () => {
   await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('only known settings, given whole, with their exact types', async () => {
   await refused(checkSettingsChange(null, current));
   await refused(checkSettingsChange([], current));
   await refused(checkSettingsChange({ theme: 'dark' }, current), /Unknown settings: theme/);
   await refused(checkSettingsChange({ nestWorkspaces: 'false' }, current), /Folder per project/);
   await refused(checkSettingsChange({ nestWorkspaces: 0 }, current));
   await refused(checkSettingsChange({ branchPrefix: 'Custom' }, current));
   assert.deepEqual(await checkSettingsChange({ nestWorkspaces: false }, current), { nestWorkspaces: false });
   assert.deepEqual(await checkSettingsChange({ branchPrefix: 'none' }, current), { branchPrefix: 'none' });
   // Settings that had their own setters before keep passing as they are. VI: Cài đặt đã có setter riêng vẫn đi qua như cũ.
   assert.deepEqual(await checkSettingsChange({ defaultAgent: 'codex' }, current), { defaultAgent: 'codex' });
   // Theme effects (DTD-1795): on or off, nothing else. VI: Hiệu ứng theme (DTD-1795): bật hoặc tắt, không gì khác.
   assert.deepEqual(await checkSettingsChange({ effects: false }, current), { effects: false });
   await refused(checkSettingsChange({ effects: 'off' }, current), /Theme effects/);
   const kept = { ...current, linkHosts: ['a.test', 'b.test'] };
   assert.deepEqual(await checkSettingsChange({ linkHosts: ['b.test'] }, kept), { linkHosts: ['b.test'] });
   for (const bad of [['c.test'], 'a.test', null]) await refused(checkSettingsChange({ linkHosts: bad }, kept), /only be removed/);
   const agents = { opens: 'chat', permission: 'default', each: { claude: { model: 'sonnet', effort: 'medium' } }, updates: 'remind', deleteChats: false, awake: 'agents', screen: false, hooks: true, nameTabs: true, cacheTimer: false, soundNeeds: false, soundDone: false, custom: [] };
   assert.deepEqual(await checkSettingsChange({ agents }, current), { agents });
   for (const bad of [null, {}, { ...agents, permission: 'bypassPermissions' }, { ...agents, each: { claude: { permission: 'bypassPermissions' } } }, { ...agents, each: { gemini: {} } }, { ...agents, each: null }, { ...agents, awake: 'on' }, { ...agents, soundDone: 'on' }, { ...agents, more: 1 }]) {
      await refused(checkSettingsChange({ agents: bad }, current), /agent settings/);
   }
   await refused(checkSettingsChange({ bots: { enabled: true } }, current), /Unknown settings: bots/);
});

test('update settings: Off, Check or Install, and a delay of 0, 1, 3 or 7 days, with nothing else', async () => {
   for (const behavior of ['off', 'check', 'install']) {
      for (const delayDays of [0, 1, 3, 7]) {
         assert.deepEqual(await checkSettingsChange({ updates: { behavior, delayDays } }, current), {
            updates: { behavior, delayDays },
         });
      }
   }
   for (const updates of [
      { behavior: 'auto', delayDays: 0 },
      { behavior: 'check', delayDays: 2 },
      { behavior: 'check', delayDays: '3' },
      { behavior: 'check' },
      { behavior: 'check', delayDays: 0, extra: true },
      'install',
      null,
   ]) {
      await refused(checkSettingsChange({ updates }, current), /Update settings/);
   }
});

test('a branch prefix: letters, digits, dot, dash and underscore, and none of the forms git refuses', async () => {
   for (const good of ['team', 'tu-pham', 'a', 'Team_2.x', 'x'.repeat(40)]) assert.equal(checkBranchPrefix(good), good);
   for (const bad of ['', 'bad prefix', 'team/x', '-team', '.team', 'team.', 'a..b', 'team.lock', 'x'.repeat(41), 'tê', 12, null]) {
      assert.throws(() => checkBranchPrefix(bad), /branch prefix/, String(bad));
   }
   assert.deepEqual(await checkSettingsChange({ branchPrefix: 'custom', branchPrefixCustom: 'team' }, current), {
      branchPrefix: 'custom',
      branchPrefixCustom: 'team',
   });
   // Custom needs its text, given now or already saved. VI: Tuỳ chỉnh cần chữ, gửi kèm hoặc đã lưu.
   await refused(checkSettingsChange({ branchPrefix: 'custom' }, current), /Type a branch prefix/);
   await refused(checkSettingsChange({ branchPrefix: 'custom', branchPrefixCustom: ' team' }, current));
   assert.ok(await checkSettingsChange({ branchPrefix: 'custom' }, { ...current, branchPrefixCustom: 'team' }));
});

test('a workspace folder that is real, writable, and outside system folders and repos is taken as given', async () => {
   const folder = join(home, 'workspaces');
   await mkdir(folder);
   assert.deepEqual(await checkSettingsChange({ workspaceDir: folder }, current), { workspaceDir: folder });
   assert.deepEqual(await readdir(folder), [], 'the write probe is gone');
});

test('a workspace folder is refused when relative, missing, a file, a link, a root, a system folder or in a repo', async () => {
   await refused(checkWorkspaceDir('workspaces'), /absolute/);
   await refused(checkWorkspaceDir(''), /absolute/);
   await refused(checkWorkspaceDir(42), /absolute/);
   // Not in its plain form: `..` is not resolved for the person. VI: Không ở dạng gọn: `..` không được tự giải.
   await refused(checkWorkspaceDir(`${home}${sep}workspaces${sep}..${sep}workspaces`), /absolute/);
   await refused(checkWorkspaceDir(join(home, 'missing')), /existing real folder/);
   const file = join(home, 'file.txt');
   await writeFile(file, '');
   await refused(checkWorkspaceDir(file), /existing real folder/);
   const target = join(home, 'target');
   await mkdir(target);
   const link = join(home, 'link');
   await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir');
   await refused(checkWorkspaceDir(link), /existing real folder/);
   await refused(checkWorkspaceDir(parse(home).root), /drive’s root, inside a system folder/);
   const system = process.platform === 'win32' ? process.env.SystemRoot : '/usr';
   await refused(checkWorkspaceDir(system), /system folder/);
   const repo = join(home, 'repo');
   await mkdir(join(repo, 'sub'), { recursive: true });
   execFileSync('git', ['init', '-q'], { cwd: repo });
   await refused(checkWorkspaceDir(repo), /git repository/);
   await refused(checkWorkspaceDir(join(repo, 'sub')), /git repository/);
});

test('a folder is inside another by whole path components: `..example` is a child, `..` is not', () => {
   const base = process.platform === 'win32' ? 'C:\\ProgramData' : '/Library';
   const mark = process.platform === 'win32' ? '\\' : '/';
   assert.equal(isWithin(base, base), true);
   assert.equal(isWithin(`${base}${mark}..example`, base), true);
   assert.equal(isWithin(`${base}${mark}x${mark}..y`, base), true);
   assert.equal(isWithin(`${base}..example`, base), false);
   assert.equal(isWithin(dirname(base), base), false);
   if (process.platform !== 'linux') assert.equal(isWithin(base.toUpperCase() + `${mark}x`, base), true);
});

test('the home folder itself, the folder of all homes and, on Windows, a share are refused', async () => {
   await refused(checkWorkspaceDir(await realpath(homedir())), /home folder itself/);
   await refused(checkWorkspaceDir(await realpath(dirname(homedir()))), /home folder itself|system folder/);
   if (process.platform === 'win32') {
      await refused(checkWorkspaceDir('\\\\server\\share\\workspaces'), /on this computer/);
      await refused(checkWorkspaceDir('\\\\?\\C:\\workspaces'), /on this computer/);
   }
});

test('where the next worktree goes: checked when it is made, before anything is created', async (t) => {
   const root = join(home, 'root');
   await mkdir(root);
   const elsewhere = join(home, 'elsewhere');
   await mkdir(elsewhere);
   // The project folder is made inside the root, and found again the next time.
   // VI: Thư mục dự án được tạo trong root, và lần sau vẫn dùng lại.
   assert.equal(await worktreeParent({ root: root, project: 'acme', defaultRoot: join(home, 'default'), taken: [] }), join(root, 'acme'));
   assert.equal(await worktreeParent({ root: root, project: 'acme', defaultRoot: join(home, 'default'), taken: [] }), join(root, 'acme'));
   assert.equal(await worktreeParent({ root: root, defaultRoot: join(home, 'default'), taken: [] }), root);
   // A link put in place of the project folder is refused, and nothing is made where it points.
   // VI: Link đặt vào chỗ thư mục dự án bị từ chối, và không tạo gì ở nơi nó trỏ tới.
   await symlink(elsewhere, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
   const logged = t.mock.method(console, 'error', () => {});
   await refused(worktreeParent({ root: root, project: 'linked', defaultRoot: join(home, 'default'), taken: [] }), /project folder linked is a link/);
   assert.deepEqual(await readdir(elsewhere), []);
   // A file in its place too. VI: File nằm ở chỗ đó cũng vậy.
   await writeFile(join(root, 'plain'), '');
   await refused(worktreeParent({ root: root, project: 'plain', defaultRoot: join(home, 'default'), taken: [] }), /project folder plain/);
   // The log says what each one was, both times it was looked at, and not where. VI: Log cho biết mỗi thứ là gì ở cả hai lần xem, và không nói ở đâu.
   const lines = logged.mock.calls.map(({ arguments: [line] }) => line);
   logged.mock.restore();
   assert.equal(lines.length, 2);
   assert.match(lines[0], /^\[worktree\] project folder refused: link, mode 12\d+; asked again: link, mode 12\d+$/);
   assert.match(lines[1], /^\[worktree\] project folder refused: file, mode 10\d+; asked again: file, mode 10\d+$/);
   // A chosen folder that is gone is not made again; only the default one is made on first use.
   // VI: Thư mục đã chọn mà mất thì không được tạo lại; chỉ thư mục mặc định được tạo ở lần dùng đầu.
   await refused(worktreeParent({ root: join(home, 'gone'), project: 'acme', defaultRoot: join(home, 'default'), taken: [] }), /workspace folder is gone/);
   assert.equal(await stat(join(home, 'gone')).catch(() => 'missing'), 'missing');
   const fresh = join(home, 'default');
   assert.equal(await worktreeParent({ root: fresh, project: 'acme', defaultRoot: fresh, taken: [] }), join(fresh, 'acme'));
   // A root that became a link or went inside a repository is refused as when it was chosen.
   // VI: Root đã thành link hay nằm trong repo bị từ chối như lúc chọn.
   const linkRoot = join(home, 'link-root');
   await symlink(elsewhere, linkRoot, process.platform === 'win32' ? 'junction' : 'dir');
   await refused(worktreeParent({ root: linkRoot, project: 'acme', defaultRoot: join(home, 'default'), taken: [] }), /existing real folder/);
   const repo = join(home, 'repo-root');
   await mkdir(join(repo, 'ws'), { recursive: true });
   execFileSync('git', ['init', '-q'], { cwd: repo });
   await refused(worktreeParent({ root: join(repo, 'ws'), project: 'acme', defaultRoot: join(home, 'default'), taken: [] }), /git repository/);
   assert.deepEqual(await readdir(join(repo, 'ws')), []);
});

test('a project folder name taken by a checkout or a folder of its own steps aside to `-2`, the same one each time', async () => {
   const root = join(home, 'root-taken');
   await mkdir(root);
   // A checkout (a flat worktree or a clone) named like the project. VI: Một checkout (worktree phẳng hay bản clone) trùng tên dự án.
   await mkdir(join(root, 'repo'));
   execFileSync('git', ['init', '-q'], { cwd: join(root, 'repo') });
   assert.equal(await worktreeParent({ root: root, project: 'repo', defaultRoot: join(home, 'default'), taken: [] }), join(root, 'repo-2'));
   assert.equal(await worktreeParent({ root: root, project: 'repo', defaultRoot: join(home, 'default'), taken: [] }), join(root, 'repo-2'));
   assert.deepEqual(await readdir(join(root, 'repo')), ['.git']);
   // A folder with things of its own. VI: Thư mục có nội dung riêng.
   await mkdir(join(root, 'docs'));
   await writeFile(join(root, 'docs', 'notes.txt'), '');
   assert.equal(await worktreeParent({ root: root, project: 'docs', defaultRoot: join(home, 'default'), taken: [] }), join(root, 'docs-2'));
   // A project folder Flowie made, holding worktrees, is used again. VI: Thư mục dự án Flowie tạo, chứa worktree, được dùng lại.
   await mkdir(join(root, 'acme', 'one'), { recursive: true });
   await writeFile(join(root, 'acme', 'one', '.git'), 'gitdir: elsewhere\n');
   assert.equal(await worktreeParent({ root: root, project: 'acme', defaultRoot: join(home, 'default'), taken: [] }), join(root, 'acme'));
});

test('a project folder, once chosen, is remembered: a cleanup that removes the checkout beside it changes nothing', async () => {
   const root = join(home, 'root-remembered');
   await mkdir(root);
   const place = (remembered) => ({ root, project: 'repo', defaultRoot: join(home, 'default'), remembered, taken: [] });
   // `repo` is a flat checkout, so the project's folder becomes `repo-2`. VI: `repo` là checkout phẳng, nên thư mục dự án thành `repo-2`.
   await mkdir(join(root, 'repo'));
   execFileSync('git', ['init', '-q'], { cwd: join(root, 'repo') });
   const chosen = await worktreeParent(place());
   assert.equal(chosen, join(root, 'repo-2'));
   // The checkout is cleaned up: the remembered folder stays, even though `repo` is free again.
   // VI: Checkout được dọn: thư mục đã nhớ vẫn giữ, dù `repo` lại trống.
   await rm(join(root, 'repo'), { recursive: true, force: true });
   assert.equal(await worktreeParent(place(chosen)), chosen);
   // A remembered folder that became a checkout is refused, not swapped for another.
   // VI: Thư mục đã nhớ mà thành checkout thì bị từ chối, không bị đổi sang thư mục khác.
   execFileSync('git', ['init', '-q'], { cwd: chosen });
   await refused(worktreeParent(place(chosen)), /is now a checkout/);
   // A remembered folder under another workspaces folder is not used: the choice is made again for this one.
   // VI: Thư mục đã nhớ thuộc thư mục workspaces khác thì không dùng: lựa chọn được làm lại cho thư mục này.
   assert.equal(await worktreeParent(place(join(home, 'old-root', 'repo'))), join(root, 'repo'));
});

test('every path git lists is taken, locked ones whose .git is missing too, and nothing is made inside them', async () => {
   const root = join(home, 'root-listed');
   await mkdir(root);
   // A locked worktree git still lists, its .git gone for now, read through git as Flowie reads it.
   // VI: Worktree bị khoá git vẫn liệt kê, tạm thời mất .git, đọc qua git như Flowie đọc.
   const main = join(home, 'locked-main');
   await mkdir(main);
   const run = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
   run(main, 'init', '-q', '-b', 'main');
   run(main, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'first');
   const locked = join(root, 'repo');
   run(main, 'worktree', 'add', '-q', '-b', 'locked', locked);
   run(main, 'worktree', 'lock', locked);
   await rm(join(locked, '.git'), { force: true });
   const taken = (await gitModule.listWorktrees(main)).map(({ path }) => path);
   assert.ok(taken.length === 2, 'git lists the main checkout and the locked worktree');
   assert.equal(isTaken(locked, taken), true);
   assert.equal(isTaken(join(locked, 'Inside'), taken), true);
   assert.equal(isTaken(join(root, 'repo-2'), taken), false);
   const place = { root, project: 'repo', defaultRoot: join(home, 'default'), taken };
   assert.equal(await worktreeParent(place), join(root, 'repo-2'));
   assert.equal(existsSync(join(locked, 'Inside')), false);
   await refused(worktreeParent({ ...place, remembered: locked }), /is now a checkout/);
});

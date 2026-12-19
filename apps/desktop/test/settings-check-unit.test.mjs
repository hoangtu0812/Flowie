// The checks every settings change passes in main before it is saved (src/ai/settings-check.ts): exact types and
// values only, nothing coerced, and a workspace folder that is a real, writable folder outside system folders and repos.
// VI: Các bước kiểm tra mọi thay đổi cài đặt phải qua trong main trước khi lưu (src/ai/settings-check.ts): chỉ đúng kiểu và
// VI: giá trị, không ép kiểu, và thư mục workspace là thư mục thật, ghi được, ngoài thư mục hệ thống và repo.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, parse, sep } from 'node:path';
import { after, before, test } from 'node:test';
import check from '../dist/ai/settings-check.js';

const { checkSettingsChange, checkBranchPrefix, checkWorkspaceDir } = check;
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
   await refused(checkWorkspaceDir(parse(home).root), /drive’s root or inside a system folder/);
   const system = process.platform === 'win32' ? process.env.SystemRoot : '/usr';
   await refused(checkWorkspaceDir(system), /system folder/);
   const repo = join(home, 'repo');
   await mkdir(join(repo, 'sub'), { recursive: true });
   execFileSync('git', ['init', '-q'], { cwd: repo });
   await refused(checkWorkspaceDir(repo), /git repository/);
   await refused(checkWorkspaceDir(join(repo, 'sub')), /git repository/);
});

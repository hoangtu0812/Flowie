// Settings › General: the update behaviour and delay, the workspace folder, a folder per project, the
// branch prefix and worktrees from other tools kept hidden. Each change is saved to ai-workspace.json only after main's
// checks, a refused one says why and changes nothing, and the next worktree is made with what was saved. Run as on a CI
// machine: no agent CLI (an empty home and bare PATH on Windows), and a 944×648 then a 760×600 window.
// VI: Settings › General: cách cập nhật và độ trễ, thư mục workspace, thư mục theo dự án, tiền tố nhánh và
// VI: worktree từ công cụ khác đang ẩn. Mỗi thay đổi chỉ được lưu vào ai-workspace.json sau bước kiểm tra của main, thay đổi
// VI: bị từ chối nêu lý do và không đổi gì, và worktree kế tiếp được tạo theo đúng cài đặt đã lưu. Chạy như máy CI: không có
// VI: agent CLI (home trống và PATH tối giản trên Windows), cửa sổ 944×648 rồi 760×600.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { newWorktree, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, repository, outside, app, pane, running;

const settings = () => pane.locator('[data-settings]');
const general = () => settings().locator('[data-settings-page="general"]');
const saved = async () => JSON.parse(await readFile(join(profile, 'ai-workspace.json'), 'utf8')).settings;
const openGeneral = async () => {
   // The chats of two branches stand side by side in this narrow window, and the list with the gear is a drawer then.
   // VI: Chat của hai nhánh đứng cạnh nhau trong cửa sổ hẹp này, nên danh sách cùng bánh răng là một ngăn kéo.
   const gear = pane.getByRole('button', { name: 'Settings menu' });
   if (!(await gear.count())) {
      // In a terminal the key belongs to the shell. VI: Trong terminal, phím này thuộc về shell.
      await pane.evaluate(() => document.activeElement?.blur());
      await pane.keyboard.press('Control+b');
   }
   await gear.click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await general().waitFor();
};
// The drawer with the list closes half a second after a choice in it, also when Settings is left before that. Whatever opens the gear's
// menu next must find it closed, or the menu goes with it. VI: Ngăn kéo chứa danh sách đóng sau nửa giây kể từ khi chọn một thứ trong đó, kể cả
// VI: khi rời Settings sớm hơn. Việc mở menu bánh răng tiếp theo phải thấy nó đã đóng, nếu không menu sẽ mất theo.
const closeSettings = async () => {
   await settings().getByRole('button', { name: 'Close' }).click();
   await pane.locator('[data-drawer]').waitFor({ state: 'detached' });
};
const resize = (width, height) =>
   app.evaluate(({ BaseWindow }, size) => BaseWindow.getAllWindows()[0].setSize(...size), [width, height]);
// What the folder picker answers next. VI: Câu trả lời kế tiếp của hộp chọn thư mục.
const pickerAnswers = (folder) =>
   app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
   }, folder);

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-general-')));
   const origin = join(home, 'origin');
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   git(origin, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'first');
   repository = join(home, 'acme-web');
   git(home, 'clone', '-q', origin, repository);
   git(repository, 'config', 'user.name', 'Tu Pham');
   git(repository, 'config', 'user.email', 't@e.com');
   // A worktree made by another tool, which the person chose to keep hidden. VI: Worktree do công cụ khác tạo, người dùng đã chọn giữ ẩn.
   outside = join(home, 'outside');
   git(repository, 'worktree', 'add', '-q', '-b', 'outside', outside);
   await mkdir(join(home, 'workspaces'));
   profile = join(home, 'profile');
   await mkdir(profile);
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({
         schemaVersion: 1,
         repos: [
            {
               id: 'acme',
               path: repository.replaceAll('\\', '/'),
               displayName: 'acme-web',
               badgeColor: '#3b82f6',
               addedAt: 1,
               kind: 'git',
               hiddenWorktreePaths: [outside],
            },
         ],
         settings: { workspaceDir: join(home, 'workspaces'), linkHosts: ['docs.test', 'wiki.test'] },
      })
   );
   // No agent CLI, as on the CI machines: on Windows an empty home and a PATH with only the system and git. macOS keeps
   // its home, where the login Keychain lives (the daemon's key needs it); its PATH comes from the login shell anyway.
   // VI: Không có agent CLI, như máy CI: trên Windows là home trống và PATH chỉ có hệ thống và git. macOS giữ home, nơi có
   // VI: Keychain đăng nhập (khoá của daemon cần nó); PATH ở đó vẫn lấy từ shell đăng nhập.
   const windows = process.platform === 'win32';
   const gitFolder = windows ? dirname(execFileSync('where', ['git']).toString().split(/\r?\n/)[0]) : '';
   const bare = windows
      ? { PATH: `${process.env.SystemRoot}\\System32;${gitFolder}`, HOME: home, USERPROFILE: home, LOCALAPPDATA: home }
      : {};
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         ...bare,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: '',
         FLOWIE_CODEX_PATH: '',
         FLOWIE_AGY_PATH: '',
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await resize(944, 648);
   await pane.locator('[data-title-bar]').waitFor();
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
});

// Create worktree, named and confirmed from the dialog's own field: a terminal that has just started may hold the
// keyboard focus, and a key pressed on the page would go to it instead. VI: Tạo worktree, đặt tên và xác nhận ngay trong ô
// của hộp thoại: terminal vừa mở có thể đang giữ focus bàn phím, và phím bấm trên trang sẽ đi vào terminal thay vì hộp thoại.
async function openCreate(name) {
   await newWorktree(pane);
   const dialog = pane.getByRole('dialog');
   await dialog.waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('');
   const field = pane.locator('[role=dialog] input').first();
   await field.fill(name);
   await field.press('Control+Enter');
   return dialog;
}
// A dialog that stays open says why in the failure. VI: Hộp thoại không đóng thì nói lý do trong thông báo lỗi.
async function create(name) {
   const dialog = await openCreate(name);
   await dialog.waitFor({ state: 'detached', timeout: 15_000 }).catch(async () => {
      const said = (await dialog.innerText().catch(() => '')).replace(/\s+/g, ' ');
      throw new Error(`Create worktree stayed open for ${name}: ${said}`);
   });
}
const closeDialogs = async () => {
   for (let turn = 0; turn < 3 && (await pane.getByRole('dialog').count()); turn++) {
      await pane.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click().catch(() => {});
   }
};

// A test that fails with Settings or a dialog open must not leave them for the next one.
// VI: Test hỏng khi Settings hay một hộp thoại còn mở không được để chúng lại cho test sau.
afterEach(async () => {
   await closeDialogs();
   if (await settings().count()) await closeSettings();
});

after(() => endApp({ profile, running, server, folder: home }));

test('the update behaviour and delay are saved as chosen, and Install with no delay is the default', async () => {
   await openGeneral();
   const behavior = general().getByRole('radiogroup', { name: 'Update behavior' });
   assert.equal(await behavior.getByRole('radio', { name: 'Install' }).getAttribute('aria-checked'), 'true');
   assert.equal(await general().getByLabel('Update delay').inputValue(), '0');
   await behavior.getByRole('radio', { name: 'Check' }).click();
   await until('Check saved', async () => (await saved()).updates?.behavior === 'check');
   await general().getByText('Checks in the background and tells you when an update is out').waitFor();
   await general().getByLabel('Update delay').selectOption('3');
   await until('the delay saved', async () => (await saved()).updates?.delayDays === 3);
   assert.deepEqual((await saved()).updates, { behavior: 'check', delayDays: 3 });
   await behavior.getByRole('radio', { name: 'Off' }).click();
   await until('Off saved', async () => (await saved()).updates?.behavior === 'off');
   // Check for Updates is the person's own request; it stays a button here, run from source it cannot run.
   // VI: Check for Updates là yêu cầu của chính người dùng; ở đây vẫn là nút, chạy từ mã nguồn thì không chạy được.
   assert.equal(await general().locator('[data-updates]').getByRole('button', { name: 'Check' }).isDisabled(), true);
});

test('a version Check mode found shows Download in General, the top bar and the gear menu', async () => {
   await openGeneral();
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:update', { version: '9.9.9', available: true });
   });
   await general().getByText('Flowie 9.9.9 is available.').waitFor();
   await general().locator('[data-updates]').getByRole('button', { name: 'Download' }).waitFor();
   await pane.locator('[data-title-bar]').getByRole('button', { name: 'Download Flowie 9.9.9' }).waitFor();
   await closeSettings();
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: /Download update/ }).waitFor();
   await pane.keyboard.press('Escape');
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:update', {});
   });
});

test('the workspace folder is checked before it is saved: a real folder is taken, one inside a repo is refused', async () => {
   await openGeneral();
   const chosen = join(home, 'elsewhere');
   await mkdir(chosen);
   await pickerAnswers(chosen);
   await general().getByRole('button', { name: 'Change…' }).click();
   await general().locator('[data-workspace-dir]').getByText(chosen, { exact: true }).waitFor();
   // The file is written within 300 ms of a change. VI: File được ghi trong vòng 300 ms sau thay đổi.
   await until('the folder saved', async () => (await saved()).workspaceDir === chosen);

   await mkdir(join(repository, 'inside'));
   await pickerAnswers(join(repository, 'inside'));
   await general().getByRole('button', { name: 'Change…' }).click();
   await general().getByRole('alert').getByText('The workspace folder cannot be inside a git repository.').waitFor();
   await new Promise((resolve) => setTimeout(resolve, 500));
   assert.equal((await saved()).workspaceDir, chosen);
   await general().locator('[data-workspace-dir]').getByText(chosen, { exact: true }).waitFor();
});

test('Folder per project and a custom branch prefix are saved; a prefix with a space is refused', async () => {
   await openGeneral();
   await general().getByRole('switch', { name: 'Folder per project' }).click();
   await until('Folder per project off', async () => (await saved()).nestWorkspaces === false);

   await general().getByLabel('Branch prefix').selectOption('custom');
   await general().getByLabel('Custom prefix').fill('bad prefix');
   await general().getByRole('button', { name: 'Save', exact: true }).click();
   await general().getByRole('alert').getByText(/A branch prefix holds only letters/).waitFor();
   await new Promise((resolve) => setTimeout(resolve, 500));
   assert.equal((await saved()).branchPrefix, 'git-username');

   await general().getByLabel('Custom prefix').fill('team');
   await general().getByRole('button', { name: 'Save', exact: true }).click();
   await until('the custom prefix', async () => {
      const now = await saved();
      return now.branchPrefix === 'custom' && now.branchPrefixCustom === 'team';
   });
   await general().getByRole('alert').waitFor({ state: 'detached' });
});

test('the next worktree is made with what was saved: the chosen folder, no project folder, the custom prefix', async () => {
   await create('Alpha');
   const folder = join(home, 'elsewhere', 'Alpha');
   await until('the folder', () => existsSync(folder));
   assert.equal(git(folder, 'branch', '--show-current'), 'team/Alpha');
});

test('a link put where the project folder goes stops the next worktree before git makes anything', async () => {
   await openGeneral();
   await general().getByRole('switch', { name: 'Folder per project' }).click();
   await until('Folder per project on', async () => (await saved()).nestWorkspaces === true);
   await closeSettings();
   const target = join(home, 'target');
   await mkdir(target);
   await symlink(target, join(home, 'elsewhere', 'acme-web'), process.platform === 'win32' ? 'junction' : 'dir');
   await openCreate('Beta');
   await pane.getByText('The project folder acme-web is a link or not a folder', { exact: false }).first().waitFor();
   assert.deepEqual(await readdir(target), []);
   assert.equal(git(repository, 'branch', '--list', 'team/Beta'), '');
   await closeDialogs();
   await rm(join(home, 'elsewhere', 'acme-web'), { recursive: false, force: true });
});

test('a flat worktree named like the project is not used as its folder: the next worktree goes beside it, never inside', async () => {
   const folderPerProject = async (on) => {
      await openGeneral();
      const toggle = general().getByRole('switch', { name: 'Folder per project' });
      if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
      await until('Folder per project saved', async () => (await saved()).nestWorkspaces === on);
      await closeSettings();
   };
   // A worktree made while Folder per project was off, named like the project. VI: Worktree tạo lúc tắt Thư mục theo dự án, trùng tên dự án.
   await folderPerProject(false);
   await create('acme-web');
   const flat = join(home, 'elsewhere', 'acme-web');
   await until('the flat worktree', () => existsSync(join(flat, '.git')));
   await folderPerProject(true);
   await create('Inside');
   const inside = join(home, 'elsewhere', 'acme-web-2', 'Inside');
   await until('the new worktree beside it', () => existsSync(inside));
   assert.equal(existsSync(join(flat, 'Inside')), false);
   assert.equal(git(flat, 'status', '--porcelain'), '');
   assert.equal(git(inside, 'branch', '--show-current'), 'team/Inside');
   // The project's folder is remembered in the settings a restart reads, and a cleanup that removes the flat checkout
   // does not move the project back to `acme-web`. VI: Thư mục của dự án được ghi nhớ trong cài đặt mà lần khởi động lại
   // VI: đọc, và việc dọn checkout phẳng không đưa dự án quay về `acme-web`.
   await until('the project folder remembered', async () =>
      (await saved()).projectFolders?.acme === join(home, 'elsewhere', 'acme-web-2')
   );
   git(repository, 'worktree', 'remove', '--force', flat);
   await create('Second');
   await until('the next worktree in the same folder', () => existsSync(join(home, 'elsewhere', 'acme-web-2', 'Second')));
   assert.equal(existsSync(join(home, 'elsewhere', 'acme-web', 'Second')), false);
});

test('worktrees from other tools kept hidden are counted and shown again', async () => {
   await openGeneral();
   const count = general().locator('[data-hidden-count]');
   await count.getByText('1 hidden.').waitFor();
   await general().getByRole('button', { name: 'Show them' }).click();
   await count.getByText('None hidden.').waitFor();
   assert.equal(await general().getByRole('button', { name: 'Show them' }).isDisabled(), true);
   await until('the hidden list cleared', async () => {
      const [repo] = JSON.parse(await readFile(join(profile, 'ai-workspace.json'), 'utf8')).repos;
      return !repo.hiddenWorktreePaths;
   });
});

test('a site that opens without asking can be taken off the list (DTD-1794)', async () => {
   await openGeneral();
   await general().getByRole('heading', { name: 'Links that open without asking' }).waitFor();
   await general().getByRole('button', { name: 'Remove docs.test' }).click();
   await general().locator('[data-link-host="docs.test"]').waitFor({ state: 'detached' });
   await until('the list saved', async () => (await saved()).linkHosts?.join() === 'wiki.test');
   if (process.env.FLOWIE_SHOTS) {
      await general().getByText('wiki.test').scrollIntoViewIfNeeded();
      await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'settings-links.png') });
   }
});

test('in a 760×600 window General stays on screen and still saves', async () => {
   await resize(760, 600);
   await until('the pane narrows', () => pane.evaluate(() => innerWidth <= 760));
   // The list folds away as the window narrows. VI: Danh sách tự gấp lại khi cửa sổ hẹp đi.
   await pane.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
   await until('the list folded away', async () => (await pane.getByRole('button', { name: 'Settings menu' }).count()) === 0);
   await openGeneral();
   assert.equal(
      await pane.evaluate(() => {
         const box = document.querySelector('[data-settings]').getBoundingClientRect();
         return document.documentElement.scrollWidth <= innerWidth && box.right <= innerWidth;
      }),
      true
   );
   await general().getByLabel('Branch prefix').selectOption('none');
   await until('no prefix', async () => (await saved()).branchPrefix === 'none');
   await general().getByRole('button', { name: 'Show them' }).scrollIntoViewIfNeeded();
   assert.equal(await general().getByRole('button', { name: 'Show them' }).isVisible(), true);
   await resize(944, 648);
});

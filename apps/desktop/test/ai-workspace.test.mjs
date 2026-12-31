import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { branchMenu, branchRow, openBranches, goToDesk, newWorktree, openMenu, openRight, tabRows, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, repository, app, pane, running;

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await pane.waitForLoadState('domcontentloaded');
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
}

async function quit() {
   // "Stop all and quit": these tests want every session to end with the app.
   // VI: "Dừng hết và thoát": các test này muốn mọi phiên kết thúc cùng app.
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-ai-')));
   const origin = join(home, 'origin');
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   git(
      origin,
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@e.com',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'first'
   );
   repository = join(home, 'acme-web');
   git(home, 'clone', '-q', origin, repository);
   git(repository, 'config', 'user.name', 'Tu Pham');
   git(repository, 'config', 'user.email', 't@e.com');
   // A worktree made outside the app is found but hidden until shown.
   // VI: Worktree tạo ngoài app được tìm thấy nhưng ẩn cho tới khi được hiện.
   git(repository, 'worktree', 'add', '-q', '-b', 'outside', join(home, 'outside'));
   profile = join(home, 'profile');
   await mkdir(profile);
   // The workspaces folder exists, as one chosen in Settings would. VI: Thư mục workspaces có sẵn, như thư mục chọn trong Settings.
   await mkdir(join(home, 'workspaces'), { recursive: true });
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
            },
         ],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
});

after(() => endApp({ profile, running, server, folder: home }));

test('a project lists its main worktree, and found worktrees stay folded until opened', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await openBranches(pane, 'acme-web');
   await branchRow(pane, 'main').waitFor();
   const found = pane.getByRole('button', { name: '1 worktree made by other tools' });
   await found.waitFor();
   assert.equal(await branchRow(pane, 'outside').count(), 0);
   await found.click();
   await branchRow(pane, 'outside').waitFor();
   await found.click();
   await until('folded again', async () => (await branchRow(pane, 'outside').count()) === 0);
   await pane.getByRole('button', { name: 'Keep hidden' }).click();
   await until('the line gone', async () => (await found.count()) === 0);
   await pane.keyboard.press('Escape');
   await pane.locator('[data-branches-of]').waitFor({ state: 'detached' });
});

test('Create worktree makes a branch and folder and opens a terminal in it', async () => {
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('');
   await pane.locator('[role=dialog] input').first().fill('Speed up checkout CI');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   const folder = join(home, 'workspaces', 'acme-web', 'Speed-up-checkout-CI');
   await until('the folder', () => existsSync(folder));
   assert.equal(git(folder, 'branch', '--show-current'), 'tu-pham/Speed-up-checkout-CI');
   await pane.locator('[data-tab-row] [data-branch="tu-pham/Speed-up-checkout-CI"]').waitFor();
   await until('the shell', async () =>
      /[>$#%❯] *$/m.test(await pane.locator('.xterm-rows').first().innerText())
   );
});

test('a second terminal gets a tile of its own, and both come back after a restart', async () => {
   await openMenu(pane);
   await pane.locator('[data-launcher] [data-card="terminal"]').click();
   await until('two terminals', async () => (await pane.locator('[data-tile] .xterm').count()) === 2);
   await quit();
   const saved = JSON.parse(await readFile(join(profile, 'ai-workspace.json'), 'utf8'));
   const [worktreeId] = Object.keys(saved.session.tabsByWorktree);
   assert.equal(saved.session.tabsByWorktree[worktreeId].length, 2);

   await launch();
   await until('both terminals again', async () => (await pane.locator('[data-tile] .xterm').count()) === 2);
});

test('the arrow of a project folds it and stays that way after a restart, its name goes there and folds nothing', async () => {
   const rows = () => tabRows(pane, 'terminal').count();
   const fold = () => pane.locator('[data-fold="acme"]');
   const name = () => pane.locator('[data-go-desk="acme"], [data-desk-section]:has([data-fold="acme"]) [data-go-desk]').first();
   await until('its terminals', async () => (await rows()) === 2);
   assert.equal(await fold().getAttribute('aria-label'), 'Fold acme-web');
   await fold().click();
   await until('folded', async () => (await rows()) === 0);
   assert.equal(await fold().getAttribute('aria-expanded'), 'false');
   assert.equal(await fold().getAttribute('aria-label'), 'Unfold acme-web');
   await pane.locator('[data-go-desk="desk"]').click();
   await until('the shared desk', async () => (await name().getAttribute('aria-current')) === null);
   await name().click();
   await until('at the project', async () => (await name().getAttribute('aria-current')) === 'true');
   assert.equal(await fold().getAttribute('aria-expanded'), 'false', 'its name leaves it folded');
   await quit();

   await launch();
   await until('still folded', async () => (await fold().getAttribute('aria-expanded')) === 'false');
   assert.equal(await rows(), 0);
   // Both by keyboard, one after the other. VI: Cả hai bằng bàn phím, nút này rồi tới nút kia.
   await fold().focus();
   await pane.keyboard.press('Tab');
   assert.equal(await pane.evaluate(() => document.activeElement.hasAttribute('data-go-desk')), true);
   await pane.keyboard.press('Shift+Tab');
   await pane.keyboard.press('Enter');
   await until('its terminals again', async () => (await rows()) === 2);
});

test('Source Control lists a change, commits it and shows the commit on the branch', async () => {
   const folder = join(home, 'workspaces', 'acme-web', 'Speed-up-checkout-CI');
   await goToDesk(pane, /Speed.up.checkout.CI/);
   await openRight(pane);
   await writeFile(join(folder, 'cache.md'), 'cache the checkout steps');
   await pane.getByText('cache.md').first().waitFor();
   await pane.getByText('cache.md').first().click();
   await pane.getByText('cache the checkout steps').waitFor();
   await pane.getByPlaceholder('Message (Ctrl+Enter to commit)').fill('Cache checkout steps');
   await pane.getByRole('button', { name: 'Commit all' }).click();
   await until(
      'the commit',
      () => git(folder, 'log', '-1', '--format=%s') === 'Cache checkout steps'
   );
   await pane.getByText('Committed on branch').waitFor();
   await pane.getByText('Cache checkout steps').waitFor();
});

// The next read of the Git column waits here; `globalThis.held` fails it. VI: Lần đọc kế tiếp của cột Git dừng ở đây; `globalThis.held` làm nó hỏng.
const holdRead = () =>
   app.evaluate(({ webContents }) => {
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      const own = handlers.get('git:status');
      globalThis.held = undefined;
      handlers.set('git:status', () => {
         handlers.set('git:status', own);
         return new Promise((_, fail) => (globalThis.held = () => fail(new Error('the folder cannot be read'))));
      });
   });
const readHeld = () => until('a read of the Git column', () => app.evaluate(() => !!globalThis.held));

test('deleting a worktree says what would be lost, and the main worktree cannot go', async () => {
   const folder = join(home, 'workspaces', 'acme-web', 'Speed-up-checkout-CI');
   // A worktree that is there and cannot be read is said. VI: Worktree còn đó mà không đọc được thì có báo.
   const unread = pane.locator('[data-problem]', { hasText: 'the folder cannot be read' });
   await holdRead();
   await readHeld();
   await app.evaluate(() => globalThis.held());
   await unread.getByRole('button', { name: 'Close' }).click();
   await holdRead();
   await readHeld();
   await writeFile(join(folder, 'notes.txt'), 'x');
   await openBranches(pane, 'acme-web');
   await branchMenu(pane, /Speed.up.checkout.CI/);
   await pane.getByRole('button', { name: 'Delete worktree…' }).click();
   await pane.getByText('1 uncommitted file(s) will be lost.').waitFor();
   await pane.getByText('running terminal(s) will be stopped.').waitFor();
   // One click, right after its terminals are stopped: their shells let go of the folder first, so it is
   // never refused as in use. VI: Một lần bấm, ngay sau khi dừng terminal: shell buông thư mục trước, nên không bao giờ bị
   // VI: từ chối vì đang được dùng.
   await pane.getByRole('button', { name: 'Delete', exact: true }).click();
   await until('the folder gone', () => !existsSync(folder));
   assert.equal(await pane.getByText('is in use').count(), 0);
   // The branch holds a commit that is nowhere else, so it is kept and said so.
   // VI: Nhánh có commit chưa nằm ở đâu khác nên được giữ lại và có báo.
   const kept = pane.locator('[data-problem]', { hasText: 'is not merged, so it was kept' });
   // Pointed at, it does not go by itself. A read that began before the deletion and fails after it says nothing over it.
   // VI: Đang được trỏ vào thì nó không tự mất. Lần đọc bắt đầu trước khi xoá và hỏng sau đó không được báo gì đè lên nó.
   await kept.hover();
   await app.evaluate(() => globalThis.held());
   await pane.waitForTimeout(1000);
   assert.equal(await unread.count(), 0);
   assert.equal(await kept.count(), 1);
   assert.match(git(repository, 'branch', '--list'), /Speed-up-checkout-CI/);

   await branchMenu(pane, 'main');
   await pane.getByRole('button', { name: 'Open folder' }).waitFor();
   assert.equal(await pane.getByRole('button', { name: 'Delete worktree…' }).count(), 0);
   await quit();
});

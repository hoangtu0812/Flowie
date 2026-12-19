import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, repository, app, pane, running;

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   await until('the pane', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   // On a screen under 1280px the right sidebar starts folded; these tests use it, so it is opened.
   // VI: Trên màn hình hẹp hơn 1280px, sidebar phải gập sẵn; các test này dùng nó nên mở ra.
   await pane.locator('aside').first().waitFor();
   if (await pane.evaluate(() => screen.availWidth < 1280)) await pane.keyboard.press('Control+l');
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

after(async () => {
   stopDaemon(profile);
   running?.kill('SIGKILL');
   server.closeAllConnections();
   server.close();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('a project lists its main worktree, and found worktrees stay folded until opened', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.getByText('primary').waitFor();
   await pane.getByText('Hiding 1 discovered worktree').waitFor();
   assert.equal(await pane.getByText('outside', { exact: true }).count(), 0);
   await pane.getByText('Hiding 1 discovered worktree').click();
   await pane.getByText('outside', { exact: true }).first().waitFor();
   await pane.getByText('Hiding 1 discovered worktree').click();
   await until(
      'folded again',
      async () => (await pane.getByText('outside', { exact: true }).count()) === 0
   );
   await pane.getByRole('button', { name: 'Keep hidden' }).click();
   await until('the line gone', async () => (await pane.getByText('Hiding 1').count()) === 0);
});

test('Create worktree makes a branch and folder as Orca does and opens a terminal in it', async () => {
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('');
   await pane.locator('[role=dialog] input').first().fill('Speed up checkout CI');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   const folder = join(home, 'workspaces', 'acme-web', 'Speed-up-checkout-CI');
   await until('the folder', () => existsSync(folder));
   assert.equal(git(folder, 'branch', '--show-current'), 'tu-pham/Speed-up-checkout-CI');
   await pane.getByText('tu-pham/Speed-up-checkout-CI').first().waitFor();
   await until('the shell', async () =>
      /[>$#%] *$/m.test(await pane.locator('.xterm-rows').first().innerText())
   );
});

test('a group splits into an empty pane with Orca’s launch card, and tabs come back after a restart', async () => {
   await pane.getByRole('button', { name: 'Pane actions' }).first().click();
   await pane.getByRole('button', { name: 'Split right' }).click();
   await pane.getByText('New Terminal').last().waitFor();
   await pane.getByText('New Terminal').last().click();
   await until('two terminals', async () => (await pane.locator('.xterm').count()) === 2);
   await quit();
   const saved = JSON.parse(await readFile(join(profile, 'ai-workspace.json'), 'utf8'));
   const [worktreeId] = Object.keys(saved.session.tabsByWorktree);
   assert.equal(saved.session.tabsByWorktree[worktreeId].length, 2);
   assert.equal(saved.session.groupsByWorktree[worktreeId].length, 2);

   await launch();
   await until('both terminals again', async () => (await pane.locator('.xterm').count()) === 2);
});

test('Bots, Projects and each project fold from their titles, as Orca’s, and stay folded after a restart', async () => {
   const cards = () => pane.locator('[data-current]').count();
   await until('the cards', async () => (await cards()) > 0);
   await pane.locator('[data-fold="acme"]').click();
   await until('the project folded', async () => (await cards()) === 0);
   assert.equal(await pane.locator('[data-fold="acme"]').getAttribute('aria-expanded'), 'false');
   await pane.locator('[data-fold="projects"]').click();
   await until('the projects folded', async () => (await pane.locator('[data-fold="acme"]').count()) === 0);
   await pane.locator('[data-fold="bots"]').click();
   await quit();

   await launch();
   await pane.locator('[data-fold="projects"][aria-expanded="false"]').waitFor();
   assert.equal(await pane.locator('[data-fold="bots"]').getAttribute('aria-expanded'), 'false');
   assert.equal(await pane.locator('[data-fold="acme"]').count(), 0);
   await pane.locator('[data-fold="projects"]').click();
   await pane.locator('[data-fold="acme"][aria-expanded="false"]').waitFor();
   assert.equal(await cards(), 0);
   await pane.locator('[data-fold="acme"]').click();
   await until('the cards again', async () => (await cards()) > 0);
   await pane.locator('[data-fold="bots"]').click();
});

test('Source Control lists a change, commits it and shows the commit on the branch', async () => {
   const folder = join(home, 'workspaces', 'acme-web', 'Speed-up-checkout-CI');
   await pane.locator('[data-current]', { hasText: 'Speed-up-checkout-CI' }).click();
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

test('deleting a worktree says what would be lost, and the main worktree cannot go', async () => {
   const folder = join(home, 'workspaces', 'acme-web', 'Speed-up-checkout-CI');
   await writeFile(join(folder, 'notes.txt'), 'x');
   const card = pane.locator('[data-current]', { hasText: 'Speed-up-checkout-CI' });
   await card.hover();
   await card.getByRole('button', { name: 'Worktree actions' }).click();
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
   await pane.getByText('is not merged, so it was kept').waitFor();
   assert.match(git(repository, 'branch', '--list'), /Speed-up-checkout-CI/);

   const main = pane.locator('[data-current]', { hasText: 'primary' });
   await main.hover();
   await main.getByRole('button', { name: 'Worktree actions' }).click();
   assert.equal(await pane.getByRole('button', { name: 'Delete worktree…' }).isDisabled(), true);
   await quit();
});

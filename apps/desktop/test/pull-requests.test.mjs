// Pull requests end to end with stand-ins for Claude Code and the GitHub CLI: Generate writes the commit
// message from the diff, Push & Create PR pushes the branch and opens its pull request into the base,
// the Checks panel lists the checks with their states, and the worktree card shows the pull request.
// VI: Pull request từ đầu tới cuối với bản giả của Claude Code và GitHub CLI: Generate viết commit message từ diff,
// VI: Push & Create PR đẩy nhánh và mở pull request vào nhánh gốc, panel Checks liệt kê các check cùng trạng thái,
// VI: và thẻ worktree hiện pull request.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { connect as pipeConnect } from 'node:net';
import { stopDaemon } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { appKeyOf } from './app-key.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

async function until(what, read) {
   for (let turn = 0; turn < 200; turn += 1) {
      if (await read()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   throw new Error(`not seen: ${what}`);
}

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: FAKE,
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
         FLOWIE_CODEX_PATH: join(APP, 'test', 'fixtures', 'fake-codex.mjs'),
         FAKE_CODEX_LOG: join(home, 'codex.log'),
         FLOWIE_GH_PATH: join(APP, 'test', 'fixtures', 'fake-gh.mjs'),
         FLOWIE_GIT_HOSTING: 'github',
         FAKE_GH_STATE: join(home, 'gh.json'),
         FAKE_GH_CHECKS: JSON.stringify([
            { name: 'build', conclusion: 'SUCCESS', status: 'COMPLETED', detailsUrl: 'https://ci.example/build' },
            { name: 'test', conclusion: 'FAILURE', status: 'COMPLETED' },
            { name: 'lint', status: 'IN_PROGRESS' },
         ]),
         FLOWIE_MOBILE_PORT: String(PORT),
         FLOWIE_BOTS_DIR: join(home, 'bots'),
         FLOWIE_BOT_TICK_MS: '1000',
         FLOWIE_NOTIFY_LOG: join(home, 'notices.log'),
         FLOWIE_NOTIFY_GATHER_MS: '300',
         FLOWIE_NOTIFY_FOCUS: 'test',
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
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
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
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

const chat = () => pane.locator('[data-chat]').first();
const input = () => pane.locator('[data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

before(async () => {
   PORT = await freePort();
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-pr-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   // Both stand-ins go on PATH, so a computer without the real Codex still finds one.
   // VI: Cả hai bản giả nằm trên PATH, để máy không có Codex thật vẫn tìm thấy.
   for (const [name, fake] of [
      ['claude', FAKE],
      ['codex', join(APP, 'test', 'fixtures', 'fake-codex.mjs')],
   ]) {
      if (process.platform === 'win32') {
         await writeFile(join(bin, `${name}.cmd`), `@node "${fake}" %*\r\n`);
      } else {
         await writeFile(join(bin, name), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
         await chmod(join(bin, name), 0o755);
      }
   }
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
   const repository = join(home, 'acme-web');
   git(home, 'clone', '-q', origin, repository);
   git(repository, 'config', 'user.name', 'Tu Pham');
   git(repository, 'config', 'user.email', 't@e.com');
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
            },
         ],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');
});

after(async () => {
   stopDaemon(profile);
   // On Windows a killed Electron leaves its agents running and holding the folder; the tree goes too.
   // VI: Trên Windows, Electron bị kill để lại agent đang chạy giữ thư mục; dừng cả cây tiến trình.
   if (process.platform === 'win32' && running?.pid && running.exitCode === null) {
      try {
         execFileSync('taskkill', ['/PID', String(running.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {}
   }
   running?.kill('SIGKILL');
   server.closeAllConnections();
   server.close();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// Calls the daemon as the app does, to turn mobile on and make pairing codes.
// VI: Gọi daemon như app, để bật mobile và tạo mã ghép đôi.
async function daemonCall(method, ...args) {
   const { pipe } = JSON.parse(await readFile(join(profile, 'daemon.json'), 'utf8'));
   const token = await appKeyOf(app);
   return new Promise((resolve, reject) => {
      const socket = pipeConnect(pipe);
      let rest = '';
      socket.setEncoding('utf8');
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token, role: 'app' })}\n`));
      socket.on('data', (chunk) => {
         rest += chunk;
         for (let end; (end = rest.indexOf('\n')) >= 0; ) {
            const message = JSON.parse(rest.slice(0, end));
            rest = rest.slice(end + 1);
            if (message.type === 'welcome') socket.write(`${JSON.stringify({ type: 'call', id: 1, method, args })}\n`);
            else if (message.type === 'result') (socket.destroy(), resolve(message.value));
            else if (message.type === 'error') (socket.destroy(), reject(new Error(message.error.message)));
         }
      });
   });
}




const scm = () => pane;
const commitBox = () => pane.getByPlaceholder(/Ctrl\+Enter/);

test('Generate writes the commit message from the diff, and the commit lands', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Promo VAT');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   const folder = join(home, 'workspaces', 'acme-web', 'Promo-VAT');
   await writeFile(join(folder, 'promo.ts'), 'export const vatFirst = true;\n');
   await pane.getByText('promo.ts', { exact: true }).first().waitFor();
   await scm().getByRole('button', { name: /^Generate/ }).click();
   await until('the message', async () => /Apply VAT before EU promo discounts/.test(await commitBox().inputValue()));
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /oneshot \["-p".*"--tools",""\] diff \d+ true/);
   await pane.getByRole('button', { name: /^Commit/ }).first().click();
   await pane.getByText('Apply VAT before EU promo discounts', { exact: true }).first().waitFor();
});

test('Push & Create PR pushes the branch and opens its pull request into the base', async () => {
   await scm().getByRole('button', { name: 'Push & Create PR' }).click();
   const dialog = pane.getByRole('dialog');
   await dialog.waitFor();
   assert.equal(await dialog.getByLabel('Title').inputValue(), 'Apply VAT before EU promo discounts');
   await dialog.getByLabel('Draft').check();
   await dialog.getByRole('button', { name: /Push & (create PR|tạo PR)/ }).click();
   await dialog.waitFor({ state: 'detached' });
   const { created } = JSON.parse(await readFile(join(home, 'gh.json'), 'utf8'));
   assert.equal(created.length, 1);
   assert.equal(created[0].title, 'Apply VAT before EU promo discounts');
   assert.equal(created[0].base, 'main');
   assert.equal(created[0].draft, true);
   assert.match(created[0].body, /- Apply VAT before EU promo discounts/);
   // The branch reached origin. VI: Nhánh đã lên origin.
   assert.match(execFileSync('git', ['-C', join(home, 'origin'), 'branch'], { encoding: 'utf8' }), new RegExp(created[0].head.replace(/[/]/g, '.')));
   await scm().locator('[data-pull-request="7"]').waitFor();
});

test('the Checks panel lists each check and the card shows the pull request', async () => {
   await pane.getByRole('button', { name: 'Checks', exact: true }).click();
   const checks = pane.locator('[data-checks]');
   for (const name of ['build', 'test', 'lint']) await checks.locator(`[data-check="${name}"]`).waitFor();
   assert.match(await checks.locator('[data-check="build"]').innerText(), /success/);
   assert.match(await checks.locator('[data-check="test"]').innerText(), /failure/);
   assert.match(await checks.locator('[data-check="lint"]').innerText(), /pending/);
   await pane.locator('[data-card-pr="7"]').waitFor();
   await quit();
});

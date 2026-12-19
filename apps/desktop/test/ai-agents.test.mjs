// Settings › Agents end to end, with stand-in `claude`, `codex` and `agy` on PATH: each agent shows
// its version, sign-in, plan and Flowie MCP state as the agent itself reports them; Antigravity says
// its sign-in is known once a chat runs; another agent made default moves the Default tag, is saved,
// and is what Create worktree offers first.
// VI: Settings › Agents từ đầu tới cuối, với `claude`, `codex` và `agy` giả trên PATH: mỗi agent hiện phiên
// VI: bản, đăng nhập, gói và trạng thái MCP Flowie theo đúng điều agent tự báo; Antigravity cho biết trạng thái
// VI: đăng nhập sẽ rõ khi chat chạy; chọn agent khác làm mặc định thì nhãn Default chuyển theo, được lưu, và
// VI: là lựa chọn đầu tiên trong Create worktree.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { readJson, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE_CODEX = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
const FAKE_CLAUDE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const FAKE_AGY = join(APP, 'test', 'fixtures', 'fake-agy.mjs');
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CODEX_PATH: FAKE_CODEX,
         FLOWIE_CLAUDE_PATH: FAKE_CLAUDE,
         FLOWIE_AGY_PATH: FAKE_AGY,
         FAKE_AGY_LOG: join(home, 'agy.log'),
         CODEX_HOME: join(home, 'codex-home'),
         FAKE_CODEX_LOG: join(home, 'codex.log'),
         FAKE_CLAUDE_LOG: join(home, 'claude.log'),
         // Agent detection and the forked terminal find the stand-ins first.
         // VI: Việc dò agent và terminal fork gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   await until('the pane', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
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

const chat = () => pane.locator('[data-chat]:visible').first();
const input = () => pane.locator('[data-chat]:visible [data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

async function createWorktree(name, agent) {
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption(agent);
   await pane.locator('[role=dialog] input').first().fill(name);
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-agents-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   for (const [name, fake] of [
      ['codex', FAKE_CODEX],
      ['claude', FAKE_CLAUDE],
      ['agy', FAKE_AGY],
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
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');
   // A Codex login whose ID token names the Pro plan. VI: Một lần đăng nhập Codex có ID token ghi gói Pro.
   const claims = Buffer.from(
      JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_plan_type: 'pro' } })
   ).toString('base64url');
   await mkdir(join(home, 'codex-home'));
   await writeFile(
      join(home, 'codex-home', 'auth.json'),
      JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: `e30.${claims}.sig` } })
   );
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

const row = (id) => pane.locator(`[data-settings] [data-agent="${id}"]`);

test('Settings lists each agent with what it reports about its version, sign-in, plan and MCP', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="agents"]').click();
   await row('claude').getByText('v9.9.9').waitFor();
   await row('claude').getByText('Signed in · Claude Max · Flowie MCP set up').waitFor();
   await row('claude').getByText('Default', { exact: true }).waitFor();
   await row('codex').getByText('Signed in · ChatGPT Pro · Flowie MCP set up').waitFor();
   await row('antigravity')
      .getByText('Sign-in: known once a chat runs · Flowie MCP not set up')
      .waitFor();
});

test('making Codex the default moves the tag, is saved, and is what Create worktree offers', async () => {
   await row('codex').hover();
   await row('codex').getByRole('button', { name: 'Make default' }).click();
   await row('codex').getByText('Default', { exact: true }).waitFor();
   assert.equal(await row('claude').getByText('Default', { exact: true }).count(), 0);
   await until('the saved setting', async () => (await readJson(join(profile, 'ai-workspace.json')))?.settings?.defaultAgent === 'codex');
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   assert.equal(await pane.locator('[role=dialog] select').nth(1).inputValue(), 'codex');
   await pane.keyboard.press('Escape');
   await quit();
});

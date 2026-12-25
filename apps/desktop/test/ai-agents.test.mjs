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
import { readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { chmod, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { deskLine, newWorktree, openMenu, readJson, tabRows, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE_CODEX = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
const FAKE_CLAUDE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const FAKE_AGY = join(APP, 'test', 'fixtures', 'fake-agy.mjs');
const server = flowieServer();
// The npm registry, with a newer Claude Code. VI: npm registry, có bản Claude Code mới hơn.
const registry = createServer((request, answer) => answer.end(JSON.stringify(request.url.includes('claude-code') ? { latest: '9.9.10', stable: '9.9.10' } : { latest: '0.0.0' })));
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
         FAKE_CLAUDE_VERSION_FILE: join(home, 'claude-version'),
         FLOWIE_NPM_REGISTRY: `http://127.0.0.1:${registry.address().port}`,
         // Agent detection and the forked terminal find the stand-ins first.
         // VI: Việc dò agent và terminal fork gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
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
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption(agent);
   await pane.locator('[role=dialog] input').first().fill(name);
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   registry.listen(0, '127.0.0.1');
   await once(registry, 'listening');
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
   registry.close();
   await endApp({ profile, running, server, folder: home });
});

const page = () => pane.locator('[data-settings-page="agents"]');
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
   await page().getByRole('combobox', { name: 'Default agent' }).selectOption('codex');
   await row('codex').getByText('Default', { exact: true }).waitFor();
   assert.equal(await row('claude').getByText('Default', { exact: true }).count(), 0);
   await until('the saved setting', async () => (await readJson(join(profile, 'ai-workspace.json')))?.settings?.defaultAgent === 'codex');
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await until('Codex offered', async () => (await pane.locator('[role=dialog] select').nth(1).inputValue()) === 'codex');
   await pane.keyboard.press('Escape');
});

const saved = async () => (await readJson(join(profile, 'ai-workspace.json')))?.settings?.agents;
const shot = async (name) => process.env.FLOWIE_SHOTS && pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `settings-agents-${name}.png`) });
const openPage = async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="agents"]').click();
   await row('claude').getByText(/^Signed in/).waitFor();
};
const closePage = () => pane.locator('[data-settings]').getByRole('button', { name: 'Close' }).click();

test('a newer Claude Code is found and installed with its own update command (DTD-1796)', async () => {
   if (!(await page().count())) await openPage();
   // Update runs whatever `claude` the app found, so only the stand-in may be there: never the CLI of the person's own.
   // VI: Update chạy đúng `claude` mà app tìm thấy, nên chỉ được là bản giả: không bao giờ là CLI thật của người dùng.
   assert.match(await row('claude').innerText(), /v9\.9\.9/, 'the stand-in claude is not first on PATH');
   await shot('top');
   await row('claude').getByRole('button', { name: 'Details Claude Code' }).click();
   await row('claude').getByRole('button', { name: 'Check for a new version' }).click();
   await row('claude').getByText('Version 9.9.10 is out').waitFor();
   assert.equal(await row('codex').locator('[data-agent-newer]').count(), 0);
   assert.equal(await row('claude').getByRole('combobox', { name: 'Model Claude Code' }).inputValue(), 'sonnet');
   assert.equal(await row('claude').getByRole('combobox', { name: 'Effort Claude Code' }).inputValue(), 'medium');
   await shot('details');
   await row('claude').getByRole('button', { name: 'Update', exact: true }).click();
   await row('claude').getByText('v9.9.10').waitFor();
   await row('claude').locator('[data-agent-newer]').waitFor({ state: 'detached' });
});

test('new chats start as Settings says, an agent can open in its terminal, and one turned off leaves the menus (DTD-1796, DTD-1826)', async () => {
   assert.deepEqual(await page().getByRole('combobox', { name: 'Default permissions' }).locator('option').allInnerTexts(), ['Ask for approval', 'Accept edits', 'Auto', 'Plan mode']);
   await page().getByRole('combobox', { name: 'Default permissions' }).selectOption('acceptEdits');
   await until('the permission is saved', async () => (await saved())?.permission === 'acceptEdits');
   await row('codex').getByRole('combobox', { name: 'Open as Codex' }).selectOption('terminal');
   await until('the way is saved', async () => (await saved())?.each.codex?.opens === 'terminal');
   await row('antigravity').getByRole('switch', { name: 'Use Antigravity' }).click();
   await until('the switch is saved', async () => (await saved())?.each.antigravity?.off === true);
   for (const name of ['Prompt cache timer', 'Delete chats with their workspace']) await page().getByRole('switch', { name }).click();
   await until('the switches are saved', async () => (await saved())?.deleteChats && (await saved())?.cacheTimer);
   await page().getByRole('switch', { name: 'Prompt cache timer' }).scrollIntoViewIfNeeded();
   await shot('bottom');
   await closePage();

   await createWorktree('Say hello', 'claude');
   await send('which start');
   await chat().getByText(/Echo: which start \| model sonnet \| mode acceptEdits \| effort medium/).waitFor();
   assert.match(await chat().locator('[data-cache-timer]').innerText(), /^cache (59|60)m$/);
   await shot('cache');

   // Under its own name; one that is off is not offered. VI: Theo tên của nó; agent bị tắt thì không được đưa ra.
   const card = (name) => pane.locator('[data-launcher]').getByRole('option', { name, exact: true });
   await openMenu(pane, 'Antigravity');
   await pane.getByText('Nothing matches.').waitFor();
   assert.equal(await card('New Antigravity agent').count(), 0);
   await pane.keyboard.press('Escape');
   await openMenu(pane, 'Codex');
   await card('Codex in a chat').waitFor();
   await card('New Codex agent').click();
   await tabRows(pane, 'terminal', 'Codex').waitFor();
});

test('a deleted worktree takes its saved chats along when Settings says so (DTD-1796)', async () => {
   const journals = () => readdirSync(join(profile, 'ai-chats')).filter((name) => name.endsWith('.json'));
   await until('the chat is saved', () => journals().length === 1);
   await tabRows(pane, 'terminal').getByRole('button', { name: /^Close/ }).click();
   const card = deskLine(pane, /Say.hello/);
   await card.hover();
   await card.getByRole('button', { name: 'Worktree actions' }).click();
   await pane.getByRole('button', { name: 'Delete worktree…' }).click();
   await pane.getByRole('button', { name: 'Delete', exact: true }).click();
   await until('the chat is gone', () => !journals().length, 30_000);
   await quit();
});

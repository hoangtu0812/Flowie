// AI Workspace themes end to end (DTD-1783): Settings › Appearance applies a built-in theme at once and goes back to
// the default; a JSON file imports as a custom theme; the real `flowie theme` CLI saves, applies, refuses a bad theme
// with its reasons and resets; the terminal takes the theme's ANSI colours; a hand edit of the theme in use shows
// without applying it again; and the theme in use is still there after a restart. FLOWIE_THEME_SHOTS, when set,
// is a folder for before/after screenshots.
// VI: Theme của AI Workspace từ đầu tới cuối (DTD-1783): Settings › Giao diện áp dụng ngay một theme dựng sẵn và quay lại
// VI: mặc định; một file JSON nhập vào thành theme tự tạo; CLI `flowie theme` thật lưu, áp dụng, từ chối theme sai kèm
// VI: lý do và về mặc định; terminal nhận màu ANSI của theme; sửa tay theme đang dùng hiện ra mà không cần áp dụng lại;
// VI: và theme đang dùng vẫn còn sau khi mở lại app. FLOWIE_THEME_SHOTS, nếu có, là thư mục cho ảnh trước/sau.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { readJson, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const SHOTS = process.env.FLOWIE_THEME_SHOTS;
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, themes, app, pane, running;

// The environment without any FLOWIE_* of a Flowie chat these tests may run in. VI: Môi trường bỏ mọi FLOWIE_* của chat Flowie đang chạy test.
const outside = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('FLOWIE_')));

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...outside(), FLOWIE_DESKTOP_URL: FLOWIE, FLOWIE_THEMES_DIR: themes },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   // A desktop-sized window, for the screenshots. VI: Cửa sổ cỡ máy bàn, cho ảnh chụp.
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setSize(1280, 800));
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
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

// What the pane paints with: the theme's background variable and whether it is dark.
// VI: Pane đang vẽ bằng gì: biến nền của theme và có đang tối không.
const painted = () =>
   pane.evaluate(() => ({
      background: document.documentElement.style.getPropertyValue('--background'),
      dark: document.documentElement.classList.contains('dark'),
   }));
const cli = (...args) =>
   spawnSync('node', [join(APP, 'dist', 'cli.js'), ...args], { encoding: 'utf8', env: { ...outside(), FLOWIE_HOME: profile } });
const shot = async (name) => SHOTS && pane.screenshot({ path: join(SHOTS, `${name}.png`) });
const row = (id) => pane.locator(`[data-settings] [data-theme-row="${id}"]`);
const defaultRow = () => pane.locator('[data-settings] [data-theme-default]');

const calm = {
   label: 'Calm Green',
   base: 'dark',
   colors: {
      background: '#1b2120',
      foreground: '#dfe7e2',
      card: '#222a28',
      primary: '#5fb87f',
      primaryForeground: '#0f1412',
      shellFrame: '#151a19',
      sidebarAccent: '#2a3431',
      muted: '#26302d',
      mutedForeground: '#9fb0a7',
      border: '#ffffff14',
      agentDone: '#5fb87f',
   },
   terminal: { green: '#5fb87f', red: '#ff7b72' },
   fonts: { size: 14, terminalSize: 16 },
   radius: 12,
};

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-themes-')));
   themes = join(home, 'themes');
   const origin = join(home, 'origin');
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   git(origin, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'first');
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
         repos: [{ id: 'acme', path: repository.replaceAll('\\', '/'), displayName: 'acme-web', badgeColor: '#3b82f6', addedAt: 1, kind: 'git' }],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
   if (SHOTS) await mkdir(SHOTS, { recursive: true });
});

after(async () => {
   stopDaemon(profile);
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

test('Settings › Appearance applies a built-in theme at once and goes back to the default', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   // A terminal with every ANSI colour, to see the theme reach it. VI: Một terminal có đủ màu ANSI, để thấy theme tới được nó.
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('');
   await pane.locator('[role=dialog] input').first().fill('Theme check');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await until('the shell', async () => /[>$#%] *$/m.test(await pane.locator('.xterm-rows').first().innerText()));
   await pane.locator('.xterm').first().click();
   await pane.keyboard.type(`node -e "for(let i=30;i<38;i++)process.stdout.write('\\x1b['+i+'m colour'+i+' ');console.log('\\x1b[0m')"`);
   await pane.keyboard.press('Enter');
   await until('coloured output', async () => (await pane.locator('.xterm-rows .xterm-fg-2').count()) > 0);
   assert.deepEqual(await painted(), { background: '', dark: true });
   await shot('1-default-dark');

   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="appearance"]').click();
   await row('nord').waitFor();
   await defaultRow().getByText('In use').waitFor();
   await shot('2-settings-default');
   await row('nord').getByRole('button', { name: 'Apply' }).click();
   await until('Nord painted', async () => (await painted()).background === '#2e3440');
   await row('nord').getByText('In use').waitFor();
   assert.deepEqual(await readJson(join(themes, 'active.json')), { id: 'nord' });
   await shot('3-settings-nord');
   await row('solarized-light').getByRole('button', { name: 'Apply' }).click();
   await until('a light theme in a dark page', async () => {
      const now = await painted();
      return now.background === '#fdf6e3' && !now.dark;
   });
   await shot('4-settings-solarized-light');
   await defaultRow().getByRole('button', { name: 'Use default' }).click();
   await until('the default again', async () => {
      const now = await painted();
      return now.background === '' && now.dark;
   });
   assert.equal(await readJson(join(themes, 'active.json')), undefined);
});

test('Settings exports and imports themes, previews their own colours and refuses invalid themes', async () => {
   const input = pane.locator('[data-theme-import]');
   const nord = row('nord');
   await app.evaluate(({ BaseWindow, webContents }) => {
      BaseWindow.getAllWindows()[0].focus();
      webContents.getAllWebContents().find((view) => view.getURL().endsWith('ai.html')).focus();
   });
   await nord.getByRole('button', { name: 'Copy JSON' }).click();
   const exported = await until('Nord JSON on the clipboard', () =>
      app.evaluate(async ({ clipboard }) => {
         const text = await clipboard.readText();
         return text.includes('"copy-nord"') ? text : undefined;
      })
   );
   const theme = JSON.parse(exported);
   assert.equal(theme.colors.background, '#2e3440');
   await input.setInputFiles({ name: 'nord.json', mimeType: 'application/json', buffer: Buffer.from(exported) });
   await row('copy-nord').getByRole('button', { name: 'Apply' }).click();
   await row('copy-nord').getByText('In use').waitFor();
   await until('imported Nord painted', async () => (await painted()).background === theme.colors.background);

   const good = join(home, 'calm-green.json');
   await writeFile(good, JSON.stringify(calm));
   await input.setInputFiles(good);
   await row('calm-green').getByText('Custom').waitFor();
   await row('calm-green').getByRole('button', { name: 'Apply' }).click();
   await row('calm-green').getByText('In use').waitFor();
   assert.equal(
      await row('dark').locator('.bg-agent-done').evaluate((swatch) => getComputedStyle(swatch).backgroundColor),
      'rgb(16, 185, 129)'
   );
   assert.equal(
      await row('calm-green').locator('.bg-agent-done').evaluate((swatch) => getComputedStyle(swatch).backgroundColor),
      'rgb(95, 184, 127)'
   );

   const bad = join(home, 'bad.json');
   await writeFile(bad, JSON.stringify({ id: 'bad', colors: { background: 'url(https://x)' } }));
   await input.setInputFiles(bad);
   await pane.getByText(/colors\.background must be a hex colour/).first().waitFor();
   assert.equal(await row('bad').count(), 0);
});

test('the flowie CLI saves, applies, refuses a bad theme and resets, and the terminal follows', async () => {
   const file = join(home, 'forest.json');
   await writeFile(file, JSON.stringify({ ...calm, label: 'Forest' }));
   const set = cli('theme', 'set', 'forest', '--file', file, '--apply');
   assert.equal(set.status, 0, set.stderr);
   await until('Forest painted', async () => (await painted()).background === '#1b2120');
   assert.match(cli('theme', 'list').stdout, /\* forest — Forest \(dark, custom\)/);
   assert.equal(await pane.evaluate(() => getComputedStyle(document.body).fontSize), '14px');
   // xterm draws green with the theme's colour. VI: xterm vẽ màu xanh lá bằng màu của theme.
   await pane.locator('[data-settings]').getByRole('button', { name: 'Close' }).click();
   await until('the terminal in green', async () =>
      pane.evaluate(() => {
         const green = document.querySelector('.xterm-rows .xterm-fg-2');
         return green && getComputedStyle(green).color === 'rgb(95, 184, 127)' && getComputedStyle(green).fontSize === '16px';
      })
   );
   await shot('5-cli-forest-terminal');

   const wrong = join(home, 'wrong.json');
   await writeFile(wrong, JSON.stringify({ colors: { background: 'red' }, css: 'body{}' }));
   const refused = cli('theme', 'set', 'wrong', '--file', wrong);
   assert.equal(refused.status, 1);
   assert.match(refused.stderr, /Unknown field "css"/);
   assert.match(refused.stderr, /colors\.background must be a hex colour/);
   assert.equal((await painted()).background, '#1b2120', 'a refused theme changes nothing');

   // A hand edit of the theme in use shows without applying it again. VI: Sửa tay theme đang dùng hiện ra mà không cần áp dụng lại.
   await writeFile(join(themes, 'forest.json'), JSON.stringify({ ...calm, colors: { ...calm.colors, background: '#102a1c' } }));
   await until('the edit painted', async () => (await painted()).background === '#102a1c');

   assert.equal(cli('theme', 'reset').status, 0);
   await until('the default again', async () => (await painted()).background === '');
   assert.match(cli('skills', 'get', 'theme').stdout, /flowie theme set <id> --file theme\.json/);
});

test('the theme in use is still applied after a restart', async () => {
   assert.equal(cli('theme', 'apply', 'dracula').status, 0);
   await until('Dracula painted', async () => (await painted()).background === '#282a36');
   await shot('6-cli-dracula-terminal');
   await quit();
   await launch();
   await until('Dracula again', async () => (await painted()).background === '#282a36');
   await quit();
});

// Theme effects end to end (DTD-1795) at the window size of GitHub's Windows machines, with a stand-in `claude`
// (fixtures/fake-claude.mjs) so no agent CLI is needed: the built-in Winter theme draws snow behind the chat and
// frosts the composer; neither takes a click; the frosted composer keeps text at WCAG AA in a light and a dark theme;
// the snow stops while the window is minimised and is not drawn under reduced motion; Settings › Appearance
// previews it and turns every effect off and on; a theme without effects draws none. FLOWIE_THEME_SHOTS, when set,
// is a folder for before/after screenshots; FLOWIE_EFFECTS_CPU=1 measures the pane's idle CPU with snow on and off.
// VI: Hiệu ứng theme từ đầu tới cuối (DTD-1795) ở cỡ cửa sổ của máy Windows trên GitHub, với `claude` giả
// VI: (fixtures/fake-claude.mjs) nên không cần CLI agent nào: theme Winter dựng sẵn vẽ tuyết sau chat và phủ kính mờ
// VI: khung nhập; cả hai không nhận click; khung nhập kính mờ giữ chữ đạt WCAG AA ở theme sáng và tối; tuyết dừng khi
// VI: cửa sổ thu nhỏ và không vẽ khi giảm chuyển động; Settings › Giao diện xem trước và tắt/bật mọi hiệu ứng; theme
// VI: không có hiệu ứng thì không vẽ gì. FLOWIE_THEME_SHOTS, nếu có, là thư mục cho ảnh trước/sau; FLOWIE_EFFECTS_CPU=1
// VI: đo CPU lúc rảnh của pane khi bật và tắt tuyết.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { readJson, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const SHOTS = process.env.FLOWIE_THEME_SHOTS;
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, themes, bin, app, pane, running;

const outside = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('FLOWIE_')));
const cli = (...args) =>
   spawnSync('node', [join(APP, 'dist', 'cli.js'), ...args], { encoding: 'utf8', env: { ...outside(), FLOWIE_HOME: profile } });
const shot = async (name) => SHOTS && pane.screenshot({ path: join(SHOTS, `${name}.png`) });
const chat = () => pane.locator('[data-chat]').first();
const snow = () => chat().locator('canvas[data-effects]');
const frost = () => chat().locator('[data-composer-frost]');
const effectsRow = () => pane.locator('[data-settings] [data-theme-effects]');
const waitForSnowPixels = () => until('snow sprites paint visible pixels', () => snow().evaluate((canvas) => {
   const { width, height } = canvas;
   const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
   return data.some((channel, index) => index % 4 === 3 && channel > 0);
}));

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-effects-')));
   themes = join(home, 'themes');
   bin = join(home, 'bin');
   await mkdir(bin);
   if (process.platform === 'win32') await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
   else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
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

// WCAG contrast of two [r, g, b] colours (0-255). VI: Độ tương phản WCAG của hai màu [r, g, b] (0-255).
const luminance = (rgb) =>
   rgb
      .map((value) => value / 255)
      .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a, b) => {
   const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
   return (light + 0.05) / (dark + 0.05);
};
// A computed CSS colour as [r, g, b, alpha]: rgb(), rgba() or color(srgb …). VI: Màu CSS đã tính thành [r, g, b, alpha].
const parse = (text) => {
   const numbers = text.match(/[\d.]+/g).map(Number);
   const [r, g, b, alpha = 1] = text.startsWith('color(') ? numbers.map((value, index) => (index < 3 ? value * 255 : value)) : numbers;
   return [r, g, b, alpha];
};
const over = ([r, g, b, alpha], under) => [r, g, b].map((value, index) => value * alpha + under[index] * (1 - alpha));

// The worst contrast of the composer's text and of its placeholder (the colour of its labels) on the frosted glass as
// the app paints it, with the chat background or snow behind and the corner frost and crystals on top.
// VI: Độ tương phản tệ nhất của chữ và placeholder (màu của các nhãn) trong khung nhập trên kính mờ đúng như app vẽ, với
// VI: nền chat hay tuyết phía sau và có lớp sương ở góc cùng bông tuyết phủ lên.
async function frostContrast(particleColor) {
   const read = await frost().evaluate((box) => {
      const style = getComputedStyle(box);
      const input = box.querySelector('textarea');
      const page = getComputedStyle(box.closest('[data-chat]'));
      return {
         glass: style.backgroundColor,
         tint: style.getPropertyValue('--frost'),
         crystalOpacity: Number(getComputedStyle(box.querySelector('[data-frost-crystals]')).opacity),
         particleOpacity: Number(getComputedStyle(box.closest('[data-chat]').querySelector('canvas[data-effects]')).opacity),
         texts: [getComputedStyle(input).color, getComputedStyle(input, '::placeholder').color],
         page: page.backgroundColor,
      };
   });
   const glass = parse(read.glass);
   assert.ok(glass[3] >= 0.85, `the glass is mostly opaque: ${read.glass}`);
   assert.notEqual(read.texts[0], read.texts[1], 'the placeholder colour was read');
   const tint = parse(read.tint);
   const page = parse(read.page).slice(0, 3);
   const flake = [...particleColor, read.particleOpacity];
   const crystal = [...tint.slice(0, 3), read.crystalOpacity];
   const surfaces = [page, over(flake, page)].flatMap((behind) => {
      const plain = over(glass, behind);
      const corner = over(tint, plain);
      return [plain, corner, over(crystal, corner)];
   });
   return Math.min(...read.texts.flatMap((text) => surfaces.map((under) => contrast(parse(text).slice(0, 3), under))));
}

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...outside(),
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_THEMES_DIR: themes,
         FLOWIE_CLAUDE_PATH: FAKE,
         ...(process.platform === 'win32' ? { HOME: home } : {}),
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
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().forEach((window) => window.setContentSize(944, 648)));
   await english();
}

// The stand-in Flowie page never says its language, so the pane is told English, also after a reload.
// VI: Trang Flowie giả không báo ngôn ngữ, nên pane được báo tiếng Anh, kể cả sau khi tải lại.
const english = () =>
   app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'light', lang: 'en' });
   });

async function quit() {
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

// The pane's renderer CPU, in percent of one core, averaged over `ms`. VI: CPU renderer của pane, tính theo % một lõi, trung bình trong `ms`.
async function paneCpu(ms) {
   const pid = await app.evaluate(({ webContents }) =>
      webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).getOSProcessId()
   );
   const sample = () => app.evaluate(({ app: electron }) => electron.getAppMetrics());
   await sample();
   await new Promise((resolve) => setTimeout(resolve, ms));
   const metrics = await sample();
   const renderer = metrics.find((one) => one.pid === pid)?.cpu.percentCPUUsage ?? NaN;
   const gpu = metrics.find((one) => one.type === 'GPU')?.cpu.percentCPUUsage ?? 0;
   return { renderer: Number(renderer.toFixed(2)), gpu: Number(gpu.toFixed(2)) };
}

test('Winter draws snow behind the chat and frosts the composer without taking a click', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Say hello');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await chat().getByText(/Echo: Say hello/).waitFor();
   const hideSidebar = pane.getByRole('button', { name: 'Hide right sidebar (Ctrl+L)' });
   if (await hideSidebar.isVisible()) await hideSidebar.click();
   assert.equal(await snow().count(), 0, 'no theme, no effects');
   await shot('effects-1-before-default');

   assert.equal(cli('theme', 'apply', 'flowie-winter').status, 0);
   await until('snow running', async () => (await snow().getAttribute('data-effects-state').catch(() => null)) === 'running');
   assert.equal(await snow().getAttribute('data-effects'), 'snow');
   await frost().waitFor();
   assert.equal(await snow().evaluate((canvas) => getComputedStyle(canvas).pointerEvents), 'none');
   assert.deepEqual(await pane.evaluate(() => [innerWidth, innerHeight]), [944, 648]);
   await waitForSnowPixels();
   for (const edge of ['top', 'bottom']) await frost().locator(`[data-frost-ledge="${edge}"]`).waitFor();
   const crystals = frost().locator('[data-frost-crystals]');
   assert.equal(await crystals.locator('[data-frost-crystal]').count(), 14);
   for (const cluster of await crystals.all()) {
      assert.equal(await cluster.isVisible(), true);
      assert.equal(await cluster.evaluate((svg) => getComputedStyle(svg).pointerEvents), 'none');
   }
   // What is under the middle of the chat and the composer is the page, never the canvas.
   // VI: Thứ nằm dưới giữa chat và khung nhập là trang, không bao giờ là canvas.
   const hits = await chat().evaluate((box) => {
      const area = box.getBoundingClientRect();
      const input = box.querySelector('[data-chat-input]').getBoundingClientRect();
      return [
         document.elementFromPoint(area.x + area.width / 2, area.y + area.height / 2)?.tagName,
         document.elementFromPoint(input.x + input.width / 2, input.y + input.height / 2)?.tagName,
      ];
   });
   assert.ok(!hits.includes('CANVAS'), hits.join());
   await pane.locator('[data-chat-input]').first().click();
   await pane.keyboard.type('typed through the snow');
   assert.equal(await pane.locator('[data-chat-input]').first().inputValue(), 'typed through the snow');
   await pane.locator('[data-chat-input]').first().fill('');
   // Frames are being drawn: the canvas changes. VI: Khung hình đang được vẽ: canvas thay đổi.
   const first = await snow().evaluate((canvas) => canvas.toDataURL());
   await until('the snow moves', async () => (await snow().evaluate((canvas) => canvas.toDataURL())) !== first);
   const light = await frostContrast([99, 143, 196]);
   assert.ok(light >= 4.5, `light frost contrast ${light.toFixed(2)}`);
   await shot('DTD-1806-tunable-winter');
});

test('set --apply reloads particle and glass parameters in the same active chat', async () => {
   const file = join(home, 'tunable-winter.json');
   const theme = JSON.parse(cli('theme', 'show', 'flowie-winter').stdout);
   theme.id = 'tunable-winter';
   theme.label = 'Tunable Winter';
   const save = async () => {
      await writeFile(file, JSON.stringify(theme));
      return cli('theme', 'set', theme.id, '--file', file, '--apply');
   };
   const count = async () => Number(await snow().getAttribute('data-effects-particles'));
   const ledge = (edge) => frost().locator(`[data-frost-ledge="${edge}"]`);
   const height = (edge) => ledge(edge).evaluate((edge) => edge.getBoundingClientRect().height);
   const chatId = await chat().getAttribute('data-chat');
   const appPid = running.pid;
   await pane.evaluate(() => { window.__winterReloadCheck = true; });
   theme.effects = {
      background: {
         kind: 'snow', density: 0.38, size: { min: 2, max: 8 }, opacity: { min: 0.15, max: 0.55 },
         speed: 0.6, shapes: ['dot', 'flake6'], color: '#7196c7', layers: 2,
      },
      composer: { kind: 'frost', ledgeTop: 12, ledgeBottom: 6, waviness: 0.35, crystals: 6, crystalSize: 6, glow: 0.3 },
   };
   const soft = await save();
   assert.equal(soft.status, 0, soft.stderr);
   await until('soft snow is applied', async () => await height('top') === 12);
   const softCount = await count();
   assert.ok(softCount > 0);
   assert.equal(await frost().locator('[data-frost-crystal]').count(), 6);
   await waitForSnowPixels();
   await shot('DTD-1806-soft-snow');

   theme.effects = {
      background: {
         kind: 'snow', density: 1, size: { min: 5, max: 20 }, opacity: { min: 0.3, max: 0.92 },
         speed: 2.1, wind: 0.65, sway: 0.8, rotation: 0.8, shapes: ['dot', 'star', 'crystal', 'flake6'], color: '#5c85b8', layers: 4,
      },
      composer: {
         kind: 'frost', ledgeTop: 24, ledgeBottom: 22, waviness: 0.92, ledgeColor: '#ffffff',
         glassOpacity: 0.96, crystals: 24, crystalSize: 11, glow: 0.88,
      },
   };
   const blizzard = await save();
   assert.equal(blizzard.status, 0, blizzard.stderr);
   await until('blizzard parameters applied', async () => await height('top') === 24 && await count() > softCount);
   assert.equal(await height('bottom'), 22);
   assert.ok(await count() <= 120);
   assert.equal(await frost().locator('[data-frost-crystal]').count(), 24);
   assert.equal(await chat().getAttribute('data-chat'), chatId);
   assert.equal(running.pid, appPid);
   assert.equal(await pane.evaluate(() => window.__winterReloadCheck), true);
   await waitForSnowPixels();
   await shot('DTD-1806-blizzard');

   const original = cli('theme', 'show').stdout;
   theme.effects.composer.ledgeTop = '12px';
   const rejected = await save();
   assert.equal(rejected.status, 1);
   assert.match(rejected.stderr, /effects\.composer\.ledgeTop/);
   assert.equal(cli('theme', 'show').stdout, original);
   assert.equal(await height('top'), 24);
});

test('a dark theme with frost keeps AA contrast, and a theme without effects draws none', async () => {
   const file = join(home, 'night-snow.json');
   await writeFile(
      file,
      JSON.stringify({
         label: 'Night Snow',
         base: 'dark',
         colors: { background: '#0f1724', foreground: '#e6eef8', card: '#172235', mutedForeground: '#9fb2c8' },
         effects: { background: 'snow', composer: 'frost', intensity: 1 },
      })
   );
   const set = cli('theme', 'set', 'night-snow', '--file', file, '--apply');
   assert.equal(set.status, 0, set.stderr);
   await until('dark snow', async () => pane.evaluate(() => document.documentElement.classList.contains('dark')));
   await frost().waitFor();
   const dark = await frostContrast([255, 255, 255]);
   assert.ok(dark >= 4.5, `dark frost contrast ${dark.toFixed(2)}`);
   await shot('effects-3-after-night-snow');

   // Labels that pass on the ordinary composer but not on the glass keep the ordinary composer, and Settings says why.
   // VI: Nhãn đạt ở khung nhập thường nhưng không đạt trên kính thì giữ khung nhập thường, và Settings nói lý do.
   const pale = join(home, 'pale-frost.json');
   await writeFile(
      pale,
      JSON.stringify({
         base: 'light',
         colors: { background: '#ffffff', foreground: '#1a1a1a', mutedForeground: '#767676' },
         effects: { background: 'snow', composer: 'frost' },
      })
   );
   assert.equal(cli('theme', 'set', 'pale-frost', '--file', pale, '--apply').status, 0);
   await until('pale snow', async () => pane.evaluate(() => document.documentElement.style.getPropertyValue('--muted-foreground') === '#767676'));
   await until('snow without frost', async () => (await snow().count()) === 1 && (await frost().count()) === 0);
   assert.equal(cli('theme', 'apply', 'night-snow').status, 0);
   await frost().waitFor();

   const wrong = join(home, 'wrong.json');
   await writeFile(wrong, JSON.stringify({ effects: { background: 'fireworks', intensity: 3, css: 'x' } }));
   const refused = cli('theme', 'set', 'wrong', '--file', wrong);
   assert.equal(refused.status, 1);
   assert.match(refused.stderr, /effects\.background/);
   assert.match(refused.stderr, /effects\.intensity/);
   assert.match(refused.stderr, /Unknown effects field "css"/);
   assert.equal(await frost().count(), 1, 'a refused theme changes nothing');

   assert.equal(cli('theme', 'apply', 'nord').status, 0);
   await until('no effects', async () => (await snow().count()) === 0 && (await frost().count()) === 0);
   assert.match(cli('skills', 'get', 'theme').stdout, /"effects": \{ "background": "snow", "composer": "frost"/);
});

test('full-opacity wallpapers with no opacity override can disable frost in Dracula and Winter', async () => {
   const file = join(home, 'wallpaper-contrast.json');
   for (const [preset, glassOpacity, color] of [['dracula', 0.9, '#fff'], ['flowie-winter', 0.56, '#000']]) {
      const image = await pane.evaluate((color) => {
         const canvas = document.createElement('canvas');
         canvas.width = canvas.height = 1;
         const context = canvas.getContext('2d');
         context.fillStyle = color;
         context.fillRect(0, 0, 1, 1);
         return canvas.toDataURL().split(',')[1];
      }, color);
      const filename = `${preset}.png`;
      await writeFile(join(themes, filename), Buffer.from(image, 'base64'));
      const wallpaperIsDrawn = () => chat().evaluate((box, image) => getComputedStyle(box).backgroundImage.includes(image), image);
      const theme = {
         ...JSON.parse(cli('theme', 'show', preset).stdout),
         id: 'wallpaper-contrast',
         effects: { background: 'snow', composer: { kind: 'frost', glassOpacity } },
         wallpaper: { file: filename, opacity: 0.2 },
      };
      await writeFile(file, JSON.stringify(theme));
      const veiled = cli('theme', 'set', theme.id, '--file', file, '--apply');
      assert.equal(veiled.status, 0, veiled.stderr);
      await until(`${preset} wallpaper drawn`, wallpaperIsDrawn);
      await frost().waitFor();

      delete theme.wallpaper.opacity;
      await writeFile(file, JSON.stringify(theme));
      const full = cli('theme', 'set', theme.id, '--file', file, '--apply');
      assert.equal(full.status, 0, full.stderr);
      await frost().waitFor({ state: 'detached' });
      assert.ok(await wallpaperIsDrawn());
      assert.equal(await snow().count(), 1);
   }
});

test('the snow stops while the window is minimised and is not drawn under reduced motion', async () => {
   assert.equal(cli('theme', 'apply', 'flowie-winter').status, 0);
   await until('snow running', async () => (await snow().getAttribute('data-effects-state').catch(() => null)) === 'running');
   if (process.env.FLOWIE_EFFECTS_CPU === '1') {
      const on = await paneCpu(8000);
      await pane.emulateMedia({ reducedMotion: 'reduce' });
      await until('snow gone', async () => (await snow().count()) === 0);
      const off = await paneCpu(8000);
      await pane.emulateMedia({ reducedMotion: 'no-preference' });
      console.log(`[effects cpu] snow on: renderer ${on.renderer}% gpu ${on.gpu}% · snow off: renderer ${off.renderer}% gpu ${off.gpu}%`);
      await until('snow back', async () => (await snow().getAttribute('data-effects-state').catch(() => null)) === 'running');
   }

   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].minimize());
   await until('snow paused', async () => (await snow().getAttribute('data-effects-state')) === 'paused');
   const still = await snow().evaluate((canvas) => canvas.toDataURL());
   await new Promise((resolve) => setTimeout(resolve, 400));
   assert.equal(await snow().evaluate((canvas) => canvas.toDataURL()), still, 'no frame is drawn while minimised');
   // A pane reloaded while minimised, as after a renderer crash, stays paused until the window is back.
   // VI: Pane tải lại khi đang thu nhỏ, như sau khi renderer sập, vẫn dừng cho tới khi cửa sổ trở lại.
   await pane.reload();
   await until('snow after the reload', async () => (await snow().count()) === 1);
   await english();
   await new Promise((resolve) => setTimeout(resolve, 500));
   assert.equal(await snow().getAttribute('data-effects-state'), 'paused');
   const reloaded = await snow().evaluate((canvas) => canvas.toDataURL());
   await new Promise((resolve) => setTimeout(resolve, 1500));
   assert.equal(await snow().evaluate((canvas) => canvas.toDataURL()), reloaded, 'no frame is drawn after a reload while minimised');
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].restore());
   await until('snow running again', async () => (await snow().getAttribute('data-effects-state')) === 'running');
   const moving = await snow().evaluate((canvas) => canvas.toDataURL());
   await until('the snow moves again', async () => (await snow().evaluate((canvas) => canvas.toDataURL())) !== moving);

   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await until('no snow under reduced motion', async () => (await snow().count()) === 0);
   assert.equal(await frost().count(), 1, 'the frosted composer does not move, so it stays');
   await pane.emulateMedia({ reducedMotion: 'no-preference' });
   await until('snow back', async () => (await snow().count()) === 1);
});

// Christmas draws its ornaments in lanes the chat leaves free: they take no click, the hat sits above the composer,
// and reduced motion removes the sleigh but keeps the still ornaments.
// VI: Giáng sinh vẽ đồ trang trí trong các dải chat chừa sẵn: chúng không nhận click, nón nằm trên khung nhập,
// VI: và giảm chuyển động bỏ xe tuần lộc nhưng giữ các món đứng yên.
test('Christmas decorates the chat without covering the composer, and reduced motion grounds the sleigh', async () => {
   assert.equal(cli('theme', 'apply', 'flowie-christmas').status, 0);
   const hat = chat().locator('[data-santa-hat]');
   await hat.waitFor();
   await until('snow running', async () => (await snow().getAttribute('data-effects-state').catch(() => null)) === 'running');
   assert.equal(await chat().locator('[data-seasonal-gifts] svg').count(), 3);
   await chat().locator('[data-seasonal-lights]').waitFor();
   const [hatBox, inputBox] = await Promise.all([hat.boundingBox(), chat().locator('[data-chat-input]').boundingBox()]);
   assert.ok(hatBox.y + hatBox.height <= inputBox.y + 1, 'the hat stays above the composer');
   const hit = await hat.evaluate((svg) => {
      const box = svg.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('[data-santa-hat]') === null;
   });
   assert.ok(hit, 'the hat takes no click');
   await pane.waitForFunction(() => {
      const sleigh = document.querySelector('[data-seasonal-sleigh]');
      return sleigh && Number(getComputedStyle(sleigh).opacity) === 1 && sleigh.getBoundingClientRect().left > innerWidth / 2;
   }, null, { timeout: 30_000 });
   await shot('DTD-1808-desktop-christmas');
   // A dialog wears the hat, and a click on the strip beside it closes the dialog like the rest of the overlay.
   // VI: Hộp thoại đội nón, và click vào dải cạnh nón đóng hộp thoại như phần còn lại của lớp phủ.
   await pane.keyboard.press('Control+n');
   const dialog = pane.getByRole('dialog');
   await dialog.waitFor();
   assert.equal(await pane.locator('[data-santa-hat]').count(), 2);
   const box = await dialog.boundingBox();
   await pane.mouse.click(box.x + 12, box.y - 16);
   await dialog.waitFor({ state: 'detached' });

   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await chat().locator('[data-seasonal-sleigh]').waitFor({ state: 'detached' });
   assert.equal(await hat.count(), 1);
   await pane.emulateMedia({ reducedMotion: 'no-preference' });
   assert.equal(cli('theme', 'apply', 'flowie-winter').status, 0);
   await until('Winter back', async () => (await chat().locator('[data-santa-hat]').count()) === 0);
});

test('Settings › Appearance previews the effects and turns them off and on, whatever the theme says', async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   // Search finds the effects in either language, under Appearance. VI: Ô tìm ra hiệu ứng ở cả hai ngôn ngữ, trong mục Giao diện.
   const search = pane.locator('[data-settings] nav[aria-label="Settings"] input');
   for (const query of ['snow', 'hiệu ứng']) {
      await search.fill(query);
      assert.deepEqual(await pane.locator('[data-settings] [data-settings-section]').allInnerTexts(), ['Appearance'], query);
   }
   await pane.locator('[data-settings-section="appearance"]').click();
   await search.fill('');
   await effectsRow().waitFor();
   await effectsRow().scrollIntoViewIfNeeded();
   const preview = effectsRow().locator('[data-effects-preview]');
   await until('the preview snows', async () => (await preview.locator('canvas').getAttribute('data-effects-state').catch(() => null)) === 'running');
   assert.equal(await preview.locator('.composer-frost').count(), 1);
   await pane.locator('[data-settings] [data-theme-row="flowie-winter"]').getByText(/snow · frost/).waitFor();
   await shot('effects-4-settings-on');

   const toggle = effectsRow().getByRole('switch', { name: 'Theme effects' });
   assert.equal(await toggle.getAttribute('aria-checked'), 'true');
   await toggle.click();
   await until('effects off', async () => (await toggle.getAttribute('aria-checked')) === 'false');
   assert.equal(await preview.locator('canvas').count(), 0);
   assert.equal(await preview.locator('.composer-frost').count(), 0);
   await until('off saved', async () => (await readJson(join(profile, 'ai-workspace.json')))?.settings.effects === false);
   await shot('effects-5-settings-off');
   await pane.locator('[data-settings]').getByRole('button', { name: 'Close' }).click();
   assert.equal(await snow().count(), 0);
   assert.equal(await frost().count(), 0);

   // Off is kept across a restart. VI: Tắt được giữ qua lần mở lại app.
   await quit();
   await launch();
   await chat().waitFor();
   await until('Winter colours restored', () => pane.evaluate(() => {
      const style = document.documentElement.style;
      return style.getPropertyValue('--background') === '#f9fcff' && style.getPropertyValue('--shell-frame') === '#eaf3fc';
   }));
   assert.equal(await snow().count(), 0);
   assert.equal(await frost().count(), 0);

   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="appearance"]').click();
   await effectsRow().getByRole('switch', { name: 'Theme effects' }).click();
   await until('on saved', async () => (await readJson(join(profile, 'ai-workspace.json')))?.settings.effects === true);
   await pane.locator('[data-settings]').getByRole('button', { name: 'Close' }).click();
   await until('snow back', async () => (await snow().getAttribute('data-effects-state').catch(() => null)) === 'running');
   await frost().waitFor();
   await quit();
});

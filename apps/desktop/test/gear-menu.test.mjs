import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { signedInServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { callDaemon, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const server = signedInServer();
let FLOWIE, profile, app, pane, running;

const gear = () => pane.getByRole('button', { name: 'Settings menu' });
const menu = () => pane.locator('[data-gear-menu]');
const pick = async (name) => {
   await gear().click();
   await menu().getByRole('menuitem', { name, exact: true }).click();
};
before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   profile = await mkdtemp(join(tmpdir(), 'flowie-gear-'));
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await gear().waitFor();
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
});

// A test that fails with the menu or a dialog open must not leave it for the next one.
// VI: Test hỏng khi menu hoặc hộp thoại còn mở không được để lại nó cho test sau.
afterEach(async () => {
   for (let turn = 0; turn < 2 && !pane.isClosed(); turn++) {
      const open = await pane.locator('[data-gear-menu], [role="dialog"]').count().catch(() => 0);
      if (!open) break;
      await pane.keyboard.press('Escape').catch(() => {});
   }
});

after(async () => {
   stopDaemon(profile);
   running?.kill('SIGKILL');
   server.closeAllConnections();
   server.close();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('the menu holds Orca’s items Flowie has, beside the rail, and closes on Escape or a click elsewhere', async () => {
   await gear().click();
   const items = await menu().getByRole('menuitem').allInnerTexts();
   assert.deepEqual(
      items.map((text) => text.split('\n')[0].trim()),
      [
         'Flowie account',
         'Settings',
         'Keyboard Shortcuts',
         'Send Feedback',
         'Docs',
         'Changelog',
         'GitHub',
         'Check for Updates',
         'Restart Flowie',
      ]
   );
   // Run from source, so there is nothing to update; the version is still shown.
   // VI: Chạy từ mã nguồn nên không có gì để cập nhật; phiên bản vẫn được hiện.
   const check = menu().getByRole('menuitem', { name: /Check for Updates/ });
   assert.equal(await check.isDisabled(), true);
   const { version } = JSON.parse(await readFile(join(APP, 'package.json'), 'utf8'));
   assert.match(await check.innerText(), new RegExp(`v${version.replaceAll('.', '\\.')}`));
   // Beside the rail and above the status bar. VI: Cạnh thanh dọc và phía trên thanh trạng thái.
   const box = await menu().boundingBox();
   const rail = await pane.locator('[data-rail]').boundingBox();
   const footer = await pane.locator('footer').last().boundingBox();
   assert.ok(box.x >= rail.x + rail.width, 'right of the rail');
   assert.ok(box.y + box.height <= footer.y, 'above the status bar');

   await pane.keyboard.press('Escape');
   await menu().waitFor({ state: 'detached' });
   await gear().click();
   await menu().waitFor();
   await pane.getByText('FLOWIE AI', { exact: true }).click();
   await menu().waitFor({ state: 'detached' });
   // A press on a disabled button (an agent that is not installed) is a press elsewhere too: Chromium sends it no
   // mousedown, only pointerdown.
   // VI: Nhấn vào nút bị vô hiệu (agent chưa cài) cũng là nhấn ra chỗ khác: Chromium không gửi mousedown, chỉ gửi
   // VI: pointerdown.
   await pane.evaluate(() => {
      const button = Object.assign(document.createElement('button'), { disabled: true, textContent: 'not installed' });
      button.dataset.disabledProbe = '';
      Object.assign(button.style, { position: 'fixed', right: '40px', top: '120px', zIndex: '30' });
      document.body.append(button);
   });
   await gear().click();
   await menu().waitFor();
   await pane.locator('[data-disabled-probe]').click({ force: true });
   await menu().waitFor({ state: 'detached', timeout: 5_000 });
   await pane.evaluate(() => document.querySelector('[data-disabled-probe]').remove());
   // A press elsewhere in the same moment the menu opens still closes it (a slow machine runs no timer in between).
   // VI: Cú nhấn ra chỗ khác ngay lúc menu vừa mở vẫn đóng được menu (máy chậm không chạy timer nào xen giữa).
   await pane.evaluate(async () => {
      document.querySelector('button[aria-label="Settings menu"]').click();
      // React commits the click in a microtask; only microtasks are awaited, so no timer can run.
      // VI: React commit cú click trong một microtask; chỉ chờ microtask, nên không timer nào chạy được.
      for (let turn = 0; turn < 100 && !document.querySelector('[data-gear-menu]'); turn++) await Promise.resolve();
      if (!document.querySelector('[data-gear-menu]')) throw new Error('the menu did not open');
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
   });
   await menu().waitFor({ state: 'detached', timeout: 5_000 });
});

test('the gear is a menu button: its own click closes it, the arrows move among items, Escape gives the focus back', async () => {
   const focused = () => pane.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.getAttribute('aria-label'));
   const expanded = () => gear().getAttribute('aria-expanded');
   await gear().click();
   assert.equal(await expanded(), 'true');
   await gear().click();
   await menu().waitFor({ state: 'detached' });
   assert.equal(await expanded(), 'false');

   await gear().focus();
   await pane.keyboard.press('Enter');
   await menu().waitFor();
   assert.equal(await focused(), 'Flowie account');
   await pane.keyboard.press('ArrowDown');
   assert.equal(await focused(), 'Settings');
   // Check for Updates cannot be used here, so the arrows pass it. VI: Check for Updates không dùng được ở đây, nên mũi tên bỏ qua nó.
   await pane.keyboard.press('ArrowUp');
   await pane.keyboard.press('ArrowUp');
   assert.equal(await focused(), 'Restart Flowie');
   await pane.keyboard.press('ArrowUp');
   assert.match(await focused(), /^GitHub/);
   await pane.keyboard.press('Home');
   assert.equal(await focused(), 'Flowie account');
   await pane.keyboard.press('Tab');
   await pane.keyboard.press('ArrowDown');
   assert.equal(await focused(), 'Keyboard Shortcuts');
   await pane.keyboard.press('Escape');
   await menu().waitFor({ state: 'detached' });
   assert.equal(await focused(), 'Settings menu');
});

test('Settings opens the Settings page and Keyboard Shortcuts a dialog', async () => {
   await pick('Settings');
   await pane.locator('[data-breadcrumb]').getByText('General', { exact: true }).waitFor();
   await pick('Keyboard Shortcuts');
   const dialog = pane.getByRole('dialog');
   await dialog.getByText('Toggle the sidebar', { exact: true }).waitFor();
   await pane.keyboard.press('Escape');
   await dialog.waitFor({ state: 'detached' });
});

test('Flowie pages and GitHub open in the system browser', async () => {
   await app.evaluate(({ shell }) => {
      globalThis.opened = [];
      shell.openExternal = async (url) => void globalThis.opened.push(url);
   });
   const pages = [
      ['GitHub', 'https://github.com/hoangtu0812/Flowie'],
      ['Flowie account', `${FLOWIE}/acme/settings/profile`],
      ['Docs', `${FLOWIE}/acme/inbox?help=guide`],
      ['Send Feedback', `${FLOWIE}/acme/inbox?create=issue`],
      ['Changelog', `${FLOWIE}/acme/inbox?help=updates`],
   ];
   for (const [index, [name, url]] of pages.entries()) {
      await pick(name);
      const opened = await until(name, () => app.evaluate((_electron, i) => globalThis.opened[i], index));
      assert.equal(opened, url);
   }
   assert.equal(app.windows().length, 1);
   assert.match(pane.url(), /ai\.html$/);
});

test('Restart Flowie goes through the usual quit: Stay keeps the app, then Stop all restarts it', async () => {
   const relaunched = join(profile, 'relaunched');
   const terminal = { worktreeId: 'gear', paneKey: 'gear', cwd: profile, cols: 80, rows: 24 };
   const { id } = await callDaemon(profile, app, 'pty.spawn', terminal);
   const alive = async () => (await callDaemon(profile, app, 'pty.spawn', { ...terminal, ptyId: id })).reattached;
   await app.evaluate(
      ({ app, dialog }, relaunched) => {
         app.relaunch = () => process.mainModule.require('node:fs').writeFileSync(relaunched, 'yes');
         dialog.showMessageBoxSync = () => 2;
      },
      relaunched
   );
   await pick('Restart Flowie');
   assert.equal(running.exitCode, null);
   assert.equal(await alive(), true);
   await assert.rejects(readFile(relaunched, 'utf8'));

   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const exited = once(running, 'exit');
   await pick('Restart Flowie').catch(() => {});
   await exited;
   assert.equal(await readFile(relaunched, 'utf8'), 'yes');
});

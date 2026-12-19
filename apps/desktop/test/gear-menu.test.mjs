// The gear menu at the foot of AI Workspace's rail, after Orca's: it opens beside the rail and closes on Escape or
// a click elsewhere, opens Settings and the keyboard shortcuts, opens Flowie's pages in the Flowie window and
// GitHub in the browser, cannot check for updates from source, and restarts through the usual quit, where Stay
// keeps the app running.
// VI: Menu bánh răng ở chân thanh dọc của AI Workspace, theo Orca: mở cạnh thanh dọc và đóng khi bấm Escape hoặc bấm
// VI: chỗ khác, mở Settings và phím tắt, mở trang Flowie trong cửa sổ Flowie và GitHub bằng trình duyệt, không tìm
// VI: bản mới khi chạy từ mã nguồn, và khởi động lại qua lần thoát thông thường, nơi chọn Ở lại thì app vẫn chạy.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
// `/hold` never answers: an image on the slow page that is still loading. VI: `/hold` không bao giờ trả lời: ảnh của trang chậm vẫn đang tải.
const server = createServer((request, response) => {
   if (request.url === '/hold') return;
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end(
      request.url.endsWith('/slow')
         ? '<title>Flowie</title><textarea></textarea><img src="/hold">'
         : '<title>Flowie</title><p>Flowie</p>'
   );
});
let FLOWIE, profile, app, page, pane, running;

const gear = () => pane.getByRole('button', { name: 'Settings menu' });
const menu = () => pane.locator('[data-gear-menu]');
const pick = async (name) => {
   await gear().click();
   await menu().getByRole('menuitem', { name, exact: true }).click();
};
const showPane = async () => {
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   await until('the pane', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   await gear().waitFor();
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
   page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await page.goto(`${FLOWIE}/acme/inbox`);
   await showPane();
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
   await dialog.getByText('Open or close AI Workspace').waitFor();
   await pane.keyboard.press('Escape');
   await dialog.waitFor({ state: 'detached' });
});

test('GitHub opens in the browser and Flowie pages in the Flowie window, in its workspace', async () => {
   await app.evaluate(({ shell }) => {
      globalThis.opened = [];
      shell.openExternal = async (url) => void globalThis.opened.push(url);
   });
   await pick('GitHub');
   assert.deepEqual(await until('GitHub opened', () => app.evaluate(() => globalThis.opened.length && globalThis.opened)), [
      'https://github.com/hoangtu0812/Flowie',
   ]);

   await pick('Send Feedback');
   await until('the feedback form', () => page.url() === `${FLOWIE}/acme/inbox?create=issue`);
   await showPane();
   await pick('Changelog');
   await until('what’s new', () => page.url() === `${FLOWIE}/acme/inbox?help=updates`);
   await showPane();
});

test('Restart Flowie goes through the usual quit: Stay keeps the app, a quit starts it again', async () => {
   const relaunched = join(profile, 'relaunched');
   await app.evaluate(
      ({ app, dialog }, relaunched) => {
         app.relaunch = () => process.mainModule.require('node:fs').writeFileSync(relaunched, 'yes');
         dialog.showMessageBoxSync = () => 1;
      },
      relaunched
   );
   // The Flowie page has unsaved changes and the person chooses Stay. VI: Trang Flowie còn thay đổi chưa lưu và người dùng chọn Ở lại.
   await page.evaluate(() => {
      window.keep = (event) => event.preventDefault();
      addEventListener('beforeunload', window.keep);
   });
   // The daemon is linked first, so Stay is seen to keep that link. VI: Daemon được nối trước, để thấy Ở lại giữ nguyên kết nối đó.
   await pick('Settings');
   await pane.locator('[data-settings-section="appearance"]').click();
   await pane.getByText('nord', { exact: true }).waitFor({ timeout: 30_000 });
   await page.mouse.click(5, 5);
   await pick('Restart Flowie');
   await new Promise((resolve) => setTimeout(resolve, 1000));
   assert.equal(running.exitCode, null);
   await assert.rejects(readFile(relaunched, 'utf8'));
   // Still linked to the session daemon: Settings reads the themes it keeps.
   // VI: Vẫn nối với daemon phiên: Settings đọc được các theme do daemon giữ.
   await pane.locator('[data-rail]').getByRole('button', { name: 'Workspaces' }).click();
   await pick('Settings');
   await pane.locator('[data-settings-section="appearance"]').click();
   await pane.getByText('nord', { exact: true }).waitFor({ timeout: 10_000 });

   // A live page with a draft that is still loading an image: it is asked like any page (Leave this page?), never
   // taken for a hung one, and Stay keeps the draft.
   // VI: Trang đang sống có bản nháp và còn đang tải ảnh: được hỏi như mọi trang (Rời trang này?), không bao giờ bị coi
   // VI: là trang treo, và Ở lại giữ bản nháp.
   const leave = 'Rời trang này? / Leave this page?';
   const stuck = 'Một cửa sổ Flowie không phản hồi. / A Flowie window is not responding.';
   const answer = (quit) =>
      app.evaluate(({ dialog }, { stuck, quit }) => {
         globalThis.asked = [];
         dialog.showMessageBoxSync = ({ message }) => (globalThis.asked.push(message), 1);
         dialog.showMessageBox = async (...args) => {
            const { message } = args.at(-1);
            globalThis.asked.push(message);
            return { response: message === stuck && quit ? 0 : 1 };
         };
      }, { stuck, quit });
   await page.evaluate(() => removeEventListener('beforeunload', window.keep));
   await page.goto(`${FLOWIE}/acme/slow`, { waitUntil: 'commit' });
   await page.locator('textarea').fill('draft');
   await page.evaluate(() => {
      window.veto = (event) => event.preventDefault();
      addEventListener('beforeunload', window.veto);
   });
   await answer(false);
   await pick('Restart Flowie');
   await until('the slow page asks', async () => (await app.evaluate(() => globalThis.asked)).includes(leave));
   await new Promise((resolve) => setTimeout(resolve, 2500));
   assert.deepEqual(await app.evaluate(() => globalThis.asked), [leave]);
   assert.equal(running.exitCode, null);
   assert.equal(await page.locator('textarea').inputValue(), 'draft');

   // The Flowie page hangs in its beforeunload, while a second window is only slow (its image never loads) and has
   // nothing unsaved. The app asks about the hung page alone, saying unsaved work there may be lost: Stay keeps
   // everything; Quit anyway quits and starts again within a bounded time, without waiting on that page.
   // VI: Trang Flowie bị treo trong beforeunload, còn cửa sổ thứ hai chỉ chậm (ảnh không bao giờ tải xong) và không có
   // VI: gì chưa lưu. App chỉ hỏi về trang bị treo, báo thay đổi chưa lưu ở đó có thể mất: Ở lại thì giữ nguyên mọi thứ;
   // VI: Vẫn thoát thì thoát và mở lại trong thời gian có giới hạn, không chờ trang đó.
   const opened = app.waitForEvent('window');
   await page.evaluate(() => void window.open(`${location.origin}/flowie/acme/slow`, '_blank'));
   const child = await opened;
   await child.locator('textarea').waitFor();
   await page.evaluate(() => {
      removeEventListener('beforeunload', window.veto);
      onbeforeunload = () => {
         for (;;);
      };
   });
   await answer(false);
   await pick('Restart Flowie');
   await until('the app asks about the page that does not answer', async () => (await app.evaluate(() => globalThis.asked)).includes(stuck));
   await new Promise((resolve) => setTimeout(resolve, 1000));
   assert.deepEqual(await app.evaluate(() => globalThis.asked), [stuck]);
   assert.equal(running.exitCode, null);
   await assert.rejects(readFile(relaunched, 'utf8'));

   await answer(true);
   const exited = once(running, 'exit');
   const started = Date.now();
   await pick('Restart Flowie').catch(() => {});
   await exited;
   assert.ok(Date.now() - started < 20_000, `quit took ${Date.now() - started} ms`);
   assert.equal(await readFile(relaunched, 'utf8'), 'yes');
});

// Update answers are shown in the app window (the Flowie page through bridge version 5, or AI Workspace) and
// fall back to the system dialog when no window is on screen; AI Workspace's status bar shows the download and
// then Restart to update, which installs through the usual quit.
// VI: Câu trả lời về cập nhật hiện trong cửa sổ app (trang Flowie qua bridge version 5, hoặc AI Workspace) và quay
// VI: về hộp thoại hệ thống khi không có cửa sổ nào trên màn hình; thanh trạng thái AI Workspace hiện tiến trình tải
// VI: rồi nút Khởi động lại để cập nhật, việc cài đi qua lần thoát thông thường.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { callDaemon, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const UPDATER = join(APP, 'node_modules', 'electron-updater');
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
let FLOWIE, profile, app, page, running;

// Check for updates from the Help menu; returns what the system dialog said, if anything.
// VI: Tìm bản mới từ menu Help; trả về những gì hộp thoại hệ thống đã nói, nếu có.
const check = (result) =>
   app.evaluate(
      async ({ Menu, dialog }, { result, updater }) => {
         process.mainModule.require(updater).autoUpdater.checkForUpdates = async () => result;
         let told = '';
         dialog.showMessageBox = async ({ message }) => ((told += `${message}\n`), { response: 1 });
         const help = Menu.getApplicationMenu().items.find((item) => item.role === 'help');
         help.submenu.items.find((item) => item.label.includes('Check for updates')).click();
         await new Promise((resolve) => setTimeout(resolve, 200));
         return told;
      },
      { result, updater: UPDATER }
   );
const emit = (event, value) =>
   app.evaluate(
      ({ Notification }, { event, value, updater }) => {
         Notification.prototype.show = () => {};
         process.mainModule.require(updater).autoUpdater.emit(event, value);
      },
      { event, value, updater: UPDATER }
   );
const UP_TO_DATE = { isUpdateAvailable: false };

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   profile = await mkdtemp(join(tmpdir(), 'flowie-updates-'));
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   running = app.process();
   page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
});

after(async () => {
   stopDaemon(profile);
   running?.kill('SIGKILL');
   server.closeAllConnections();
   server.close();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('a Flowie page that listens shows the answer; otherwise the system dialog does', async () => {
   await page.evaluate(() => {
      window.notices = [];
      window.stop = window.flowieDesktop.updates.onNotice((notice) => window.notices.push(notice));
   });
   await until('listening', async () => {
      await check(UP_TO_DATE);
      return (await page.evaluate(() => window.notices.length)) > 0;
   });
   const [notice] = await page.evaluate(() => window.notices);
   assert.equal(notice.title.en, 'Flowie is up to date.');
   assert.equal(await check(UP_TO_DATE), '');

   // Only the tray is left: the system dialog answers. VI: Chỉ còn khay: hộp thoại hệ thống trả lời.
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].hide());
   assert.match(await check(UP_TO_DATE), /Flowie is up to date\./);
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].show());

   // A page that stopped listening, like an older website, leaves it to the system dialog too.
   // VI: Trang đã thôi nghe, như website cũ hơn, cũng để hộp thoại hệ thống trả lời.
   await page.evaluate(() => window.stop());
   await until('not listening', async () => /up to date/.test(await check(UP_TO_DATE)));
});

test('AI Workspace shows the download, asks in its own dialog, and restarts through the usual quit', async () => {
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   await until('the pane', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   const pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   await pane.locator('footer').waitFor();
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });

   await emit('update-available', { version: '9.9.9' });
   await emit('download-progress', { percent: 42.5 });
   await pane.getByText('Downloading Flowie 9.9.9 · 42%').waitFor();
   assert.equal(await pane.getByRole('progressbar').getAttribute('aria-valuenow'), '42');

   await emit('update-downloaded', { version: '9.9.9' });
   if (process.platform === 'darwin') {
      await app.evaluate(({ autoUpdater }) => autoUpdater.emit('update-downloaded'));
   }
   const button = pane.getByRole('button', { name: 'Restart to update' });
   await button.waitFor();
   assert.equal(await pane.getByText('Downloading Flowie').count(), 0);

   // Asked again from the menu: the pane's dialog, not the system's; Later keeps the app.
   // VI: Hỏi lại từ menu: hộp thoại của pane, không phải của hệ thống; Để sau thì app vẫn mở.
   assert.equal(await check(UP_TO_DATE), '');
   const dialog = pane.getByRole('dialog');
   await dialog.getByText('Flowie 9.9.9 is ready.').waitFor();
   await dialog.getByRole('button', { name: 'Later' }).click();
   await dialog.waitFor({ state: 'detached' });

   // Restart Flowie from the gear menu with a terminal running: the update asks before it stops sessions, and
   // Stay leaves the terminal running and the window linked to the daemon.
   // VI: Restart Flowie từ menu bánh răng khi đang có terminal chạy: bản cập nhật hỏi trước khi dừng phiên, và Ở lại
   // VI: giữ terminal chạy và cửa sổ vẫn nối với daemon.
   const settings = async () => {
      await pane.getByRole('button', { name: 'Settings menu' }).click();
      await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
      await pane.locator('[data-settings-section="appearance"]').click();
      await pane.getByText('nord', { exact: true }).waitFor({ timeout: 30_000 });
   };
   await settings();
   const terminal = { worktreeId: 'gear', paneKey: 'gear', cwd: profile, cols: 80, rows: 24 };
   const { id } = await callDaemon(profile, app, 'pty.spawn', terminal);
   const question = 'Khởi động lại để cập nhật? / Restart to update?';
   await app.evaluate(({ dialog }) => {
      globalThis.asked = [];
      dialog.showMessageBoxSync = ({ message }) => (globalThis.asked.push(message), 1);
   });
   // Until the app has heard of the terminal the restart asks nothing, so the page's unsaved changes (Stay) hold it.
   // VI: Khi app chưa biết có terminal thì lần khởi động lại không hỏi gì, nên thay đổi chưa lưu của trang (Ở lại) giữ nó lại.
   await page.evaluate(() => {
      window.keep = (event) => event.preventDefault();
      addEventListener('beforeunload', window.keep);
   });
   await page.mouse.click(5, 5);
   await until('the restart asks about the running terminal', async () => {
      await pane.getByRole('button', { name: 'Settings menu' }).click();
      await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Restart Flowie', exact: true }).click();
      await new Promise((resolve) => setTimeout(resolve, 300));
      return (await app.evaluate(() => globalThis.asked)).includes(question);
   });
   const alive = async () => (await callDaemon(profile, app, 'pty.spawn', { ...terminal, ptyId: id })).reattached;
   assert.equal(running.exitCode, null);
   assert.equal(await alive(), true);

   // Stop all and restart, then Stay on the page's unsaved changes: nothing has been stopped yet, and the page is kept.
   // VI: Dừng hết và khởi động lại, rồi Ở lại ở câu hỏi thay đổi chưa lưu của trang: chưa có gì bị dừng, trang vẫn giữ.
   const leave = 'Rời trang này? / Leave this page?';
   await app.evaluate(({ dialog }, question) => {
      dialog.showMessageBoxSync = ({ message }) => (globalThis.asked.push(message), message === question ? 0 : 1);
   }, question);
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Restart Flowie', exact: true }).click();
   await until('the page asks about its unsaved changes', async () => (await app.evaluate(() => globalThis.asked)).includes(leave));
   await new Promise((resolve) => setTimeout(resolve, 500));
   assert.equal(running.exitCode, null);
   assert.equal(await alive(), true);
   assert.equal(page.url(), FLOWIE);
   await page.evaluate(() => removeEventListener('beforeunload', window.keep));
   await pane.locator('[data-rail]').getByRole('button', { name: 'Workspaces' }).click();
   await settings();

   // A second Flowie window holds a draft. Stop all, on the update restart and on a plain quit, then Stay in that
   // window: nothing is stopped or closed, the draft, the terminal, the Flowie page and the daemon link remain.
   // VI: Một cửa sổ Flowie thứ hai đang có bản nháp. Dừng hết, khi khởi động lại để cập nhật và khi thoát thường, rồi Ở
   // VI: lại ở cửa sổ đó: không gì bị dừng hay đóng, bản nháp, terminal, trang Flowie và kết nối daemon vẫn còn.
   const opened = app.waitForEvent('window');
   await page.evaluate(() => void window.open(`${location.href}?child`, '_blank'));
   const child = await opened;
   await child.waitForFunction(() => document.title === 'Flowie');
   await child.evaluate(() => {
      document.body.append(document.createElement('textarea'));
      onbeforeunload = (event) => event.preventDefault();
   });
   await child.locator('textarea').fill('draft');
   const restartFromMenu = async () => {
      await pane.getByRole('button', { name: 'Settings menu' }).click();
      await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Restart Flowie', exact: true }).click();
   };
   const quitFromTray = () => app.evaluate(({ app }) => void setTimeout(() => app.quit()));
   for (const [start, sessions, stopAll] of [
      [restartFromMenu, question, 0],
      [quitFromTray, 'Thoát Flowie? / Quit Flowie?', 1],
   ]) {
      await app.evaluate(
         ({ dialog }, { sessions, stopAll }) => {
            globalThis.asked = [];
            dialog.showMessageBoxSync = ({ message }) => (globalThis.asked.push(message), message === sessions ? stopAll : 1);
         },
         { sessions, stopAll }
      );
      await start();
      await until('the second window asks', async () => (await app.evaluate(() => globalThis.asked)).includes(leave));
      await new Promise((resolve) => setTimeout(resolve, 1000));
      assert.deepEqual(await app.evaluate(() => globalThis.asked), [sessions, leave]);
      assert.equal(running.exitCode, null);
      assert.equal(child.isClosed(), false);
      assert.equal(await child.locator('textarea').inputValue(), 'draft');
      assert.equal(page.url(), FLOWIE);
      assert.equal(await alive(), true);
      await pane.locator('[data-rail]').getByRole('button', { name: 'Workspaces' }).click();
      await settings();
   }
   await child.evaluate(() => (onbeforeunload = null));
   await child.close();
   await callDaemon(profile, app, 'pty.kill', id);

   const installed = join(profile, 'installed');
   await app.evaluate(
      (_electron, { installed, updater }) => {
         const require = process.mainModule.require;
         require(updater).autoUpdater.quitAndInstall = (...args) =>
            require('node:fs').writeFileSync(installed, JSON.stringify(args));
      },
      { installed, updater: UPDATER }
   );
   const exited = once(running, 'exit');
   await button.click({ noWaitAfter: true }).catch(() => {});
   await exited;
   assert.deepEqual(JSON.parse(await readFile(installed, 'utf8')), [true, true]);
});

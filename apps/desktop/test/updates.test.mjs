import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { callDaemon, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const UPDATER = join(APP, 'node_modules', 'electron-updater');
const server = flowieServer();
let FLOWIE, profile, app, pane, running;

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
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await pane.locator('footer').waitFor();
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
});

after(() => endApp({ profile, running, server, folder: profile }));

test('AI Workspace shows update notices and the system dialog answers when the window is hidden', async () => {
   assert.equal(await check(UP_TO_DATE), '');
   await pane.getByText('Flowie is up to date.', { exact: false }).waitFor();
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].hide());
   assert.match(await check(UP_TO_DATE), /Flowie is up to date/);
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].show());
});

test('AI Workspace shows the download, asks in its own dialog, and restarts through the usual quit', async () => {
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
   const asked = () => app.evaluate(() => globalThis.asked);
   await button.click();
   await until('the button asks about the running terminal', async () => (await asked()).length === 1);
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Restart Flowie', exact: true }).click();
   await until('the restart asks about the running terminal', async () => (await asked()).length === 2);
   assert.deepEqual(await asked(), [question, question]);
   assert.equal(running.exitCode, null);
   assert.equal((await callDaemon(profile, app, 'pty.spawn', { ...terminal, ptyId: id })).reattached, true);

   const installed = join(profile, 'installed');
   // The installer is called with the daemon already gone, or the macOS installer would wait for it (DTD-1818).
   // VI: Bộ cài được gọi khi daemon đã tắt, nếu không bộ cài macOS sẽ chờ nó (DTD-1818).
   await app.evaluate(
      (_electron, { installed, updater, daemon }) => {
         const require = process.mainModule.require;
         const { existsSync, writeFileSync } = require('node:fs');
         require(updater).autoUpdater.quitAndInstall = (...args) =>
            writeFileSync(installed, JSON.stringify({ args, daemon: existsSync(daemon) }));
      },
      { installed, updater: UPDATER, daemon: join(profile, 'daemon.json') }
   );
   // When agents finish: the person can take it back; else it restarts without another question, the terminal still open.
   // VI: Khi agent xong: người dùng rút lại được; nếu không thì khởi động lại mà không hỏi thêm, terminal vẫn đang mở.
   const tell = (channel) =>
      app.evaluate(({ webContents }, channel) => {
         webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc.emit(channel, {});
      }, channel);
   await tell('app:update-when-idle');
   await tell('app:update-keep-running');
   await new Promise((resolve) => setTimeout(resolve, 4500));
   assert.equal(running.exitCode, null);
   const exited = once(running, 'exit');
   await tell('app:update-when-idle');
   assert.equal((await asked()).length, 2);
   await exited;
   assert.deepEqual(JSON.parse(await readFile(installed, 'utf8')), { args: [true, true], daemon: false });
});

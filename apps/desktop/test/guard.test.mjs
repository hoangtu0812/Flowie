import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { killTree, stopDaemon } from './stop-daemon.mjs';

// Without a trailing separator: on Windows Playwright quotes this, and `\"` would escape the quote.
// VI: Không có dấu phân cách ở cuối: trên Windows Playwright bọc nháy chuỗi này, và `\"` sẽ làm hỏng dấu nháy.
const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const ELECTRON = createRequire(import.meta.url)('electron');

const listen = async (server, port = 0) => {
   server.listen(port, '127.0.0.1');
   await once(server, 'listening');
   return server.address().port;
};

const outside = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html');
   response.end('<title>Outside</title>');
});

const answer = (request, response) => {
   if (request.url === '/flowie/leave') {
      return response.writeHead(302, { Location: `${OUTSIDE}/redirected` }).end();
   }
   if (request.url === '/flowie/portal') {
      const leave = () => response.writeHead(302, { Location: OUTSIDE }).end();
      return void setTimeout(leave, 1500);
   }
   if (request.url === '/flowie/file') {
      response.setHeader('Content-Disposition', 'attachment; filename="note.txt"');
      return response.end('downloaded');
   }
   response.setHeader('Content-Type', 'text/html');
   response.end(`<title>Flowie ${request.url}</title>
      <a id="link" href="${OUTSIDE}/link">link</a>
      <a id="tab" target="_blank" rel="noreferrer" href="${OUTSIDE}/tab">tab</a>
      <a id="neighbour" href="/other-site">other site on the same server</a>
      <a id="lookalike" href="/flowie-fake">path that only starts like Flowie</a>
      <a id="mail" href="mailto:someone@example.com">mail</a>
      <a id="program" href="ssh://example.com">program</a>
      <a id="leave" href="/flowie/leave">redirect</a>
      <a id="leave-tab" target="_blank" rel="noreferrer" href="/flowie/leave">redirect tab</a>
      <a id="inside" href="/flowie/inside">inside</a>
      <a id="inside-tab" target="_blank" rel="noreferrer" href="/flowie/inside-tab">inside tab</a>
      <a id="file" target="_blank" rel="noreferrer" href="/flowie/file">file</a>`);
};

let flowie = createServer(answer);
let OUTSIDE, FLOWIE, port, profile, app, page;

const launch = async () => {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   page = await app.firstWindow();
   await page.waitForFunction(() => document.title.startsWith('Flowie'));
   await app.evaluate(({ shell, Tray }) => {
      globalThis.opened = [];
      shell.openExternal = async (url) => void globalThis.opened.push(url);
      const setToolTip = Tray.prototype.setToolTip;
      Tray.prototype.setToolTip = function (text) {
         globalThis.tray = this;
         globalThis.tooltip = text;
         return setToolTip.call(this, text);
      };
   });
   await page.reload();
};
const home = async () => {
   await page.goto(FLOWIE);
   await app.evaluate(() => void (globalThis.opened.length = 0));
};
const opened = () => app.evaluate(() => globalThis.opened);
const windows = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);
const settle = () => new Promise((resolve) => setTimeout(resolve, 700));
const visible = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].isVisible());
const closeWindow = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
// Opens the tray menu without drawing it, then clicks an item. Clicking one that is disabled does
// nothing, as on screen.
// VI: Mở menu khay mà không vẽ ra màn hình, rồi bấm một mục. Mục bị tắt thì bấm không có tác dụng.
const trayMenu = (label) =>
   app.evaluate(({ Tray }, name) => {
      Tray.prototype.popUpContextMenu = (menu) => void (globalThis.trayMenu = menu);
      globalThis.tray.emit('right-click');
      const item = globalThis.trayMenu.items.find((entry) => entry.label.includes(name));
      const { enabled, checked } = item;
      if (enabled) item.click();
      return { enabled, checked };
   }, label);
// Check for updates in the app's own Help menu, with every dialog answered "Later"; returns what they said.
// VI: Tìm bản mới trong menu Help của app, mọi hộp thoại được trả lời "Để sau"; trả về nội dung chúng hiện.
const checkFromMenu = () =>
   app.evaluate(async ({ Menu, dialog }) => {
      let told = '';
      dialog.showMessageBox = async ({ message }) => ((told += `${message}\n`), { response: 1 });
      const help = Menu.getApplicationMenu().items.find((item) => item.role === 'help');
      help.submenu.items.find((item) => item.label.includes('Check for updates')).click();
      await new Promise((resolve) => setTimeout(resolve, 100));
      return told;
   });
const menu = (label) =>
   app.evaluate(({ Menu, BaseWindow }, name) => {
      const view = Menu.getApplicationMenu().items.find((item) => item.label === 'View');
      const item = view.submenu.items.find((entry) => entry.label === name);
      item.click(undefined, BaseWindow.getAllWindows()[0]);
   }, label);

before(async () => {
   OUTSIDE = `http://127.0.0.1:${await listen(outside)}`;
   port = await listen(flowie);
   FLOWIE = `http://127.0.0.1:${port}/flowie`;
   profile = await mkdtemp(join(tmpdir(), 'flowie-desktop-'));
   await launch();
});

after(async () => {
   // A busy machine can keep the last close waiting; then the process tree is ended. Whatever happens to the app
   // here, the servers below must still close: an open server keeps this file from ever ending.
   // VI: Máy bận có thể làm lần đóng cuối phải chờ; khi đó cả cây tiến trình bị tắt. Dù app ra sao ở đây, các server bên
   // VI: dưới vẫn phải đóng: server còn mở làm file này không bao giờ kết thúc.
   try {
      // Asking an app that is already closed for its process throws, so the process is taken first and with care.
      // VI: Hỏi tiến trình của app đã đóng sẽ ném lỗi, nên lấy tiến trình trước và cẩn thận.
      const running = (() => {
         try {
            return app.process();
         } catch {
            return undefined;
         }
      })();
      const closed = await Promise.race([
         app.close().then(() => true, () => true),
         new Promise((resolve) => setTimeout(() => resolve(false), 15_000)),
      ]);
      if (running && !closed) killTree(running.pid);
   } catch {
      // The app has already gone. VI: App đã không còn.
   }
   // A daemon left running can hold the app's output open on Windows, so the test file never ends.
   // VI: Daemon còn chạy có thể giữ output của app mở trên Windows, khiến file test không bao giờ kết thúc.
   stopDaemon(profile);
   stopDaemon(join(profile, 'link'));
   for (const server of [outside, flowie]) {
      server.closeAllConnections();
      server.close();
   }
   await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {});
});

test('links that leave Flowie open in the system browser', async () => {
   const cases = {
      'link': [`${OUTSIDE}/link`],
      'tab': [`${OUTSIDE}/tab`],
      'neighbour': [`http://127.0.0.1:${port}/other-site`],
      'lookalike': [`http://127.0.0.1:${port}/flowie-fake`],
      'mail': ['mailto:someone@example.com'],
      'program': [],
      'leave': [`${OUTSIDE}/redirected`],
      'leave-tab': [`${OUTSIDE}/redirected`],
   };
   for (const [id, expected] of Object.entries(cases)) {
      await home();
      await page.click(`#${id}`, { noWaitAfter: true });
      await settle();
      assert.deepEqual(await opened(), expected, id);
      assert.equal(page.url(), FLOWIE, id);
      assert.equal(await windows(), 1, id);
   }
});

test('Flowie links stay in the app and the menu goes back and forward', async () => {
   await home();
   await page.click('#inside');
   await page.waitForURL(`${FLOWIE}/inside`);
   await menu('Back');
   await page.waitForURL(FLOWIE);
   await menu('Forward');
   await page.waitForURL(`${FLOWIE}/inside`);

   const [tab] = await Promise.all([app.waitForEvent('window'), page.click('#inside-tab')]);
   await tab.waitForURL(`${FLOWIE}/inside-tab`);
   assert.equal(await tab.evaluate(() => window.flowieDesktop.version), 4);
   await tab.click('#link', { noWaitAfter: true });
   await settle();
   assert.deepEqual(await opened(), [`${OUTSIDE}/link`]);
   await tab.close();
});

test('a file opened in a new tab downloads without leaving an empty window', async () => {
   await home();
   const target = join(profile, 'note.txt');
   const done = app.evaluate(
      ({ session }, path) =>
         new Promise((resolve) =>
            session.defaultSession.once('will-download', (_event, item) => {
               item.setSavePath(path);
               item.once('done', (_done, state) => resolve(state));
            })
         ),
      target
   );
   await page.click('#file', { noWaitAfter: true });
   assert.equal(await done, 'completed');
   assert.equal(await readFile(target, 'utf8'), 'downloaded');
   await settle();
   assert.equal(await windows(), 1);
});

test('a right click offers what browsers offer', async () => {
   await home();
   await app.evaluate(({ Menu }) => {
      globalThis.offered = [];
      Menu.prototype.popup = function () {
         globalThis.offered = this.items.map(({ label }) => label.split(' / ')[1]);
         globalThis.contextMenu = this;
      };
   });
   const offered = async (selector) => {
      await app.evaluate(() => void (globalThis.offered = []));
      await page.click(selector, { button: 'right' });
      await settle();
      return app.evaluate(() => globalThis.offered);
   };
   await page.evaluate(() => {
      document.body.insertAdjacentHTML(
         'beforeend',
         '<p id="own">own menu</p><p id="plain" style="height:40px"></p><input id="field" value="" />'
      );
      document
         .getElementById('own')
         .addEventListener('contextmenu', (event) => event.preventDefault());
   });
   assert.deepEqual(await offered('#field'), ['Cut', 'Copy', 'Paste']);
   assert.deepEqual(await offered('#own'), []);
   assert.deepEqual(await offered('#plain'), []);
   assert.ok((await offered('#inside')).includes('Copy link'));
   const copied = await app.evaluate(({ clipboard }) => {
      let text;
      clipboard.writeText = (value) => void (text = value);
      globalThis.contextMenu.items[0].click();
      return text;
   });
   assert.equal(copied, `${FLOWIE}/inside`);
});

test('find in page counts, steps both ways and gives the page back', async () => {
   await home();
   await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<p>Đường ống, đường ống, đường ống</p>');
   });
   const [bar] = await Promise.all([app.waitForEvent('window'), menu('Find in Page')]);
   const count = (expected) =>
      bar.waitForFunction(
         (text) => document.getElementById('count').textContent === text,
         expected
      );
   const shown = () =>
      app.evaluate(({ BaseWindow }) =>
         BaseWindow.getAllWindows()[0].contentView.children.find((view) => view.webContents?.getURL().endsWith('find.html')).getVisible()
      );
   await bar.locator('#text').pressSequentially('đường');
   await count('1/3');
   await bar.keyboard.press('Enter');
   await count('2/3');
   await bar.keyboard.press('Shift+Enter');
   await bar.keyboard.press('Shift+Enter');
   await count('3/3');
   await bar.click('#next');
   await count('1/3');
   await bar.locator('#text').fill('không có chữ này');
   await count('0/0');
   await bar.locator('#text').fill('');
   await count('');

   await bar.locator('#text').fill('đường');
   await count('1/3');
   await bar.keyboard.press('Escape');
   await settle();
   assert.equal(await shown(), false);
   assert.equal(await page.evaluate(() => String(getSelection()).toLowerCase()), 'đường');

   // The bar comes back with the last word, goes on from there, and leaves with the page.
   // VI: Thanh hiện lại với từ tìm lần trước, tìm tiếp từ đó, và biến mất cùng trang.
   await menu('Find in Page');
   await count('2/3');
   assert.equal(await shown(), true);
   await page.click('#inside');
   await page.waitForURL(`${FLOWIE}/inside`);
   await settle();
   assert.equal(await shown(), false);
});

test('a window opened by Flowie has its own find bar, which goes away with it', async () => {
   await home();
   const pages = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().length);
   const before = await pages();
   const [tab] = await Promise.all([app.waitForEvent('window'), page.click('#inside-tab')]);
   await tab.waitForURL(`${FLOWIE}/inside-tab`);
   const [bar] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate(({ Menu, BrowserWindow }) => {
         const view = Menu.getApplicationMenu().items.find((item) => item.label === 'View');
         const item = view.submenu.items.find((entry) => entry.label === 'Find in Page');
         const window = BrowserWindow.getAllWindows().find(
            (entry) => entry instanceof BrowserWindow && entry.webContents
         );
         item.click(undefined, window);
      }),
   ]);
   await bar.locator('#text').fill('inside tab');
   await bar.waitForFunction(() => document.getElementById('count').textContent === '1/1');
   await tab.close();
   await settle();
   assert.equal(await pages(), before);
});

test('print opens the system dialog for the page', async () => {
   await home();
   await app.evaluate(({ webContents }) => {
      for (const contents of webContents.getAllWebContents()) {
         contents.print = () => void (globalThis.printed = contents.getURL());
      }
   });
   await menu('Print…');
   assert.equal(await app.evaluate(() => globalThis.printed), FLOWIE);
});

test('only Flowie gets the bridge and permissions', async () => {
   const read = () =>
      page.evaluate(async () => ({
         bridge: window.flowieDesktop?.version,
         node: typeof window.require,
         notifications: Notification.permission,
         camera: (await navigator.permissions.query({ name: 'camera' })).state,
      }));
   await home();
   assert.deepEqual(await read(), {
      bridge: 4,
      node: 'undefined',
      notifications: 'granted',
      camera: 'denied',
   });
   // Loaded from the main process, because a page cannot get here by itself.
   // VI: Mở từ tiến trình chính, vì bản thân trang không tự tới được đây.
   await page.goto(OUTSIDE);
   const seen = await read();
   assert.equal(seen.bridge, undefined);
   assert.equal(seen.notifications, 'denied');
});

test('an unreachable server shows the retry page', async () => {
   await home();
   flowie.closeAllConnections();
   flowie.close();
   await menu('Reload');
   await page.waitForSelector('#retry');
   assert.equal(await page.textContent('#error'), 'ERR_CONNECTION_REFUSED');
   assert.equal(await page.evaluate(() => window.flowieDesktop), undefined);

   flowie = createServer(answer);
   await listen(flowie, port);
   await page.click('#retry');
   await page.waitForURL(FLOWIE);
});

test('the main window stays when the first page leads outside', async () => {
   const portal = await _electron.launch({
      args: [APP, `--user-data-dir=${join(profile, 'portal')}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: `${FLOWIE}/portal` },
   });
   await portal.evaluate(
      ({ shell }) => new Promise((resolve) => (shell.openExternal = async () => resolve()))
   );
   await settle();
   assert.equal(
      await portal.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]?.isVisible()),
      true
   );
   await portal.close();
});

test('closing hides the window and Flowie, the tray or a notification bring it back', async () => {
   await home();
   await page.evaluate(() => (window.alive = true));
   for (const bringBack of [
      () => trayMenu('Open Flowie'),
      () => page.evaluate(() => window.flowieDesktop.show()),
   ]) {
      await closeWindow();
      await settle();
      assert.equal(await visible(), false);
      assert.equal(await page.evaluate(() => window.alive), true);
      await bringBack();
      await settle();
      assert.equal(await visible(), true);
   }
});

test('the unread count follows Flowie and nobody else', async () => {
   const count = (value) => page.evaluate((n) => window.flowieDesktop.setUnreadCount(n), value);
   // Windows has no Dock number; the next test covers what it shows instead.
   // VI: Windows không có số trên Dock; test kế tiếp kiểm tra phần thay thế.
   const dock = (value) => (process.platform === 'win32' ? 0 : value);
   const shown = () =>
      app.evaluate(({ app }) => [app.getBadgeCount(), globalThis.tooltip.match(/\d+/)?.[0]]);
   await home();
   await count(3);
   await settle();
   assert.deepEqual(await shown(), [dock(3), '3']);
   await count('many');
   await settle();
   assert.deepEqual(await shown(), [dock(3), '3']);

   // A page outside Flowie has no bridge, so the message is sent for it.
   // VI: Trang ngoài Flowie không có bridge, nên test gửi hộ tin nhắn.
   await page.goto(OUTSIDE);
   await app.evaluate(({ BaseWindow, ipcMain }) => {
      const [window] = BaseWindow.getAllWindows();
      const sender = window.contentView.children[0].webContents;
      ipcMain.emit('unread', { sender, senderFrame: sender.mainFrame }, 9, '');
      window.hide();
      ipcMain.emit('show', { sender, senderFrame: sender.mainFrame });
   });
   await settle();
   assert.deepEqual(await shown(), [0, undefined]);
   assert.equal(await visible(), false);
   await trayMenu('Open Flowie');
});

test('Windows gets a drawn number on the taskbar', async () => {
   await home();
   await app.evaluate(({ BaseWindow }) => {
      globalThis.platform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32' });
      BaseWindow.prototype.setOverlayIcon = (image, text) =>
         void (globalThis.overlay = image && { size: image.getSize(), text });
   });
   try {
      await page.evaluate(() => window.flowieDesktop.setUnreadCount(12));
      await settle();
      const overlay = await app.evaluate(() => globalThis.overlay);
      assert.deepEqual(overlay.size, { width: 32, height: 32 });
      assert.match(overlay.text, /12/);
      await page.evaluate(() => window.flowieDesktop.setUnreadCount(0));
      await settle();
      assert.equal(await app.evaluate(() => globalThis.overlay), null);
   } finally {
      await app.evaluate(() =>
         Object.defineProperty(process, 'platform', { value: globalThis.platform })
      );
   }
});

test('start at login is off, and only an installed copy can turn it on', async () => {
   await app.evaluate(({ app }) => {
      globalThis.login = [];
      app.getLoginItemSettings = () => ({ openAtLogin: false });
      app.setLoginItemSettings = (settings) => void globalThis.login.push(settings);
   });
   const login = () => app.evaluate(() => globalThis.login);
   assert.deepEqual(await trayMenu('Open at login'), { enabled: false, checked: false });
   assert.deepEqual(await login(), []);
   await app.evaluate(({ app }) => Object.defineProperty(app, 'isPackaged', { value: true }));
   await trayMenu('Open at login');
   assert.deepEqual(await login(), [{ openAtLogin: true }]);
});

test('a second copy hands over to the first', async () => {
   await closeWindow();
   await settle();
   const second = spawnSync(ELECTRON, [APP, `--user-data-dir=${profile}`], {
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
      timeout: 15000,
   });
   // Running into the timeout means the second copy stayed open.
   // VI: Chạm thời hạn nghĩa là bản thứ hai vẫn mở.
   assert.equal(second.error, undefined);
   assert.equal(await windows(), 1);
   await settle();
   assert.equal(await visible(), true);
});

test('a flowie:// link that starts the app opens its page', async () => {
   const fresh = await _electron.launch({
      args: [APP, `--user-data-dir=${join(profile, 'link')}`, 'flowie://inside'],
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   await (await fresh.firstWindow()).waitForURL(`${FLOWIE}/inside`);
   // A quit that waits on a slow machine is bounded, then the process is ended.
   // VI: Việc thoát bị chờ trên máy chậm có giới hạn thời gian, sau đó tiến trình bị dừng.
   const running = fresh.process();
   await fresh.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   await Promise.race([fresh.close(), new Promise((resolve) => setTimeout(resolve, 15_000))]);
   if (running.exitCode === null) running.kill('SIGKILL');
});

test('a flowie:// link opens in the running app, even from the tray', async () => {
   const follow = {
      // Windows starts a second copy; macOS sends an event.
      // VI: Windows khởi động một bản thứ hai; macOS gửi sự kiện.
      windows: (link) =>
         spawnSync(ELECTRON, [APP, `--user-data-dir=${profile}`, '--', link], {
            env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
            timeout: 15000,
         }),
      mac: (link) =>
         app.evaluate(({ app }, url) => app.emit('open-url', { preventDefault() {} }, url), link),
   };
   for (const [system, open] of Object.entries(follow)) {
      await home();
      await closeWindow();
      await settle();
      await open('flowie://inside');
      await page.waitForURL(`${FLOWIE}/inside`);
      assert.equal(await visible(), true, system);

      await closeWindow();
      await settle();
      await open('flowie://../other-site');
      await settle();
      assert.equal(page.url(), `${FLOWIE}/inside`, system);
      assert.equal(await visible(), true, system);
      assert.deepEqual(await opened(), [], system);
   }
});

test('asking for a new version always gets an answer', async () => {
   await home();
   const ask = async (result) => {
      await app.evaluate(
         ({ dialog }, { result, updater }) => {
            const { autoUpdater } = process.mainModule.require(updater);
            autoUpdater.checkForUpdates = async () => {
               if (typeof result === 'string') throw new Error(result);
               return result;
            };
            globalThis.told = '';
            dialog.showMessageBox = async ({ message, detail }) => {
               globalThis.told += `${message} ${detail}\n`;
            };
         },
         { result, updater: join(APP, 'node_modules', 'electron-updater') }
      );
      await trayMenu('Check for updates');
      await settle();
      return app.evaluate(() => globalThis.told);
   };
   assert.match(await ask({ isUpdateAvailable: false }), /Flowie is up to date\. \d+\.\d+\.\d+\n$/);
   const found = { isUpdateAvailable: true, updateInfo: { version: '9.9.9' } };
   assert.match(await ask(found), /Downloading Flowie 9\.9\.9\..*taskbar/);
   assert.match(await ask('net::ERR_FAILED\nstack'), /did not work\. net::ERR_FAILED\n$/);

   // While it downloads, the tray and the answer say how far it is, and every window's taskbar button shows it.
   // VI: Trong lúc tải, khay và câu trả lời nói đã tải tới đâu, và nút taskbar của mọi cửa sổ hiện tiến trình.
   const progress = (event, value) =>
      app.evaluate(
         ({ BaseWindow }, { event, value, updater }) => {
            globalThis.bars = [];
            BaseWindow.prototype.setProgressBar = (fraction) => void globalThis.bars.push(fraction);
            process.mainModule.require(updater).autoUpdater.emit(event, value);
            return globalThis.bars;
         },
         { event, value, updater: join(APP, 'node_modules', 'electron-updater') }
      );
   assert.ok((await progress('download-progress', { percent: 42.5 })).includes(0.425));
   assert.equal((await trayMenu('Downloading 42%')).enabled, false);
   assert.match(await checkFromMenu(), /Downloading the new version: 42%\./);
   assert.ok((await progress('error', new Error('net::ERR_FAILED'))).includes(-1));
   assert.match(await ask({ isUpdateAvailable: false }), /Flowie is up to date\./);
});

test('a new version waits for the person, and unsaved changes stop the restart', async () => {
   await home();
   assert.equal((await trayMenu('Version')).enabled, false);
   const installed = join(profile, 'installed');
   await app.evaluate(
      ({ autoUpdater: system, dialog, Notification }, { installed, updater }) => {
         const require = process.mainModule.require;
         const { autoUpdater } = require(updater);
         autoUpdater.quitAndInstall = (...args) =>
            require('node:fs').writeFileSync(installed, JSON.stringify(args));
         globalThis.notices = 0;
         Notification.prototype.show = () => void (globalThis.notices += 1);
         dialog.showMessageBoxSync = () => 1;
         for (let check = 0; check < 2; check += 1) {
            autoUpdater.emit('update-downloaded', { version: '9.9.9' });
            // macOS has the last word. VI: macOS là bên quyết định cuối cùng.
            if (process.platform === 'darwin') {
               if (globalThis.notices > check) throw new Error('offered too early');
               system.emit('update-downloaded');
            }
         }
      },
      { installed, updater: join(APP, 'node_modules', 'electron-updater') }
   );
   assert.equal(await app.evaluate(() => globalThis.notices), 1);

   // Check for updates in the app's own menu asks to restart in a dialog, not only through the system
   // notification; Later keeps the app open.
   // VI: Tìm bản mới trong menu của app hỏi khởi động lại bằng hộp thoại, không chỉ qua thông báo hệ thống; Để sau
   // VI: thì app vẫn mở.
   assert.match(await checkFromMenu(), /Flowie 9\.9\.9 is ready\./);
   assert.equal(existsSync(installed), false);

   await page.evaluate(() =>
      window.addEventListener('beforeunload', (event) => event.preventDefault())
   );
   await page.mouse.click(5, 400);
   await trayMenu('Update to 9.9.9');
   await settle();
   assert.equal(await windows(), 1);
   assert.equal(existsSync(installed), false);

   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 0));
   const exited = once(app.process(), 'exit');
   await trayMenu('Update to 9.9.9').catch(() => {});
   await exited;
   assert.deepEqual(JSON.parse(await readFile(installed, 'utf8')), [true, true]);
   await launch();
});

test('unsaved changes are asked about, and the window reopens where it was', async () => {
   await home();
   await page.evaluate(() =>
      window.addEventListener('beforeunload', (event) => event.preventDefault())
   );
   // Browsers only honour beforeunload after the person has interacted with the page.
   // VI: Trình duyệt chỉ áp dụng beforeunload sau khi người dùng đã thao tác với trang.
   await page.mouse.click(5, 400);
   const bounds = { x: 120, y: 90, width: 800, height: 500 };
   const quit = (choice) =>
      app.evaluate(
         ({ app, BaseWindow, dialog }, { choice, bounds }) => {
            globalThis.asked = 0;
            dialog.showMessageBoxSync = () => ((globalThis.asked += 1), choice);
            const [window] = BaseWindow.getAllWindows();
            window.setBounds(bounds);
            setTimeout(() => app.quit(), 500);
         },
         { choice, bounds }
      );

   // A link from another program must not throw the draft away either.
   // VI: Link từ chương trình khác cũng không được làm mất bản nháp.
   await app.evaluate(({ app, dialog }) => {
      globalThis.asked = 0;
      dialog.showMessageBoxSync = () => ((globalThis.asked += 1), 1);
      app.emit('open-url', { preventDefault() {} }, 'flowie://inside');
   });
   await settle();
   assert.equal(await app.evaluate(() => globalThis.asked), 1);
   assert.equal(page.url(), FLOWIE);

   await quit(1);
   await settle();
   await settle();
   assert.equal(await app.evaluate(() => globalThis.asked), 1);
   assert.equal(await windows(), 1);

   // Staying cancels quitting, so closing hides the window again.
   // VI: Chọn ở lại là huỷ việc thoát, nên đóng cửa sổ lại chỉ ẩn nó đi.
   await closeWindow();
   await settle();
   assert.equal(await app.evaluate(() => globalThis.asked), 1);
   assert.equal(await visible(), false);
   await trayMenu('Open Flowie');

   const exited = once(app.process(), 'exit');
   await quit(0);
   await exited;

   await launch();
   assert.deepEqual(
      await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getBounds()),
      bounds
   );
});

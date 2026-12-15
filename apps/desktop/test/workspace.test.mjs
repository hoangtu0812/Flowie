import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { _electron } from '@playwright/test';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const PANE = pathToFileURL(join(APP, 'workspace.html')).href;
const asked = [];
const server = createServer((request, response) => {
   asked.push(request.url);
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end(`<title>Flowie ${request.url}</title><p>đường ống</p>`);
});
let FLOWIE, profile, app, page;

const launch = async () => {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   page = await app.firstWindow();
   await page.waitForFunction(() => document.title.startsWith('Flowie'));
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 700));
const menu = async (label) => {
   await app.evaluate(({ Menu, BaseWindow }, name) => {
      const view = Menu.getApplicationMenu().items.find((item) => item.label === 'View');
      const item = view.submenu.items.find((entry) => entry.label === name);
      item.click(undefined, BaseWindow.getAllWindows()[0]);
   }, label);
   await settle();
};
// Runs code in the pane's page, as if something hostile had got in there.
// VI: Chạy mã trong trang của pane, như thể có gì đó độc hại đã lọt vào đấy.
const inPane = (code) =>
   app.evaluate(
      ({ webContents }, { url, script }) =>
         webContents
            .getAllWebContents()
            .find((contents) => contents.getURL() === url)
            .executeJavaScript(script),
      { url: PANE, script: code }
   );
const sendToPane = async (...events) => {
   await app.evaluate(
      async ({ webContents }, { url, list }) => {
         const pane = webContents.getAllWebContents().find((entry) => entry.getURL() === url);
         for (const event of list) {
            pane.sendInputEvent(event);
            await new Promise((resolve) => setTimeout(resolve, 100));
         }
      },
      { url: PANE, list: events }
   );
   await settle();
};
const layout = () =>
   app.evaluate(({ BaseWindow }, url) => {
      const window = BaseWindow.getAllWindows()[0];
      const views = window.contentView.children;
      const pane = views.find((view) => view.webContents.getURL() === url);
      return {
         window: window.getContentSize()[0],
         page: views[0].getBounds(),
         pane: pane?.getVisible() ? pane.getBounds() : undefined,
      };
   }, PANE);
const width = async () => (await layout()).pane?.width;

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   profile = await mkdtemp(join(tmpdir(), 'flowie-workspace-'));
   await launch();
});

after(async () => {
   await app.close().catch(() => {});
   server.closeAllConnections();
   server.close();
   await rm(profile, { recursive: true, force: true });
});

test('the pane shares the window with Flowie and its width can be changed', async () => {
   assert.equal(await width(), undefined);
   await menu('AI Workspace');
   // The mouse hits nothing until the pane is drawn, which takes longer the first time.
   // VI: Chuột chưa trúng gì cho tới khi pane được vẽ, và lần đầu thì lâu hơn.
   await inPane('new Promise((done) => requestAnimationFrame(() => setTimeout(done, 100)))');
   const { window, page: left, pane } = await layout();
   assert.equal(pane.width, 480);
   assert.deepEqual([left.x, left.width, pane.x], [0, window - 480, window - 480]);

   const mouse = (type, x) => ({ type, x, y: 300, globalX: 800 + x, globalY: 300, button: 'left' });
   await sendToPane(
      mouse('mouseDown', 2),
      { ...mouse('mouseMove', -98), modifiers: ['leftButtonDown'] },
      mouse('mouseUp', -98),
      mouse('mouseMove', -200)
   );
   assert.equal(await width(), 580);
   await inPane(`document.getElementById('divider').focus()`);
   await sendToPane({ type: 'keyDown', keyCode: 'Right' }, { type: 'keyUp', keyCode: 'Right' });
   assert.equal(await width(), 556);

   // Whatever is asked for, both sides stay usable.
   // VI: Dù yêu cầu thế nào, cả hai bên vẫn dùng được.
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(700, 600));
   await settle();
   assert.equal(await width(), 490);
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 800));
   await settle();
   assert.equal(await width(), 556);
   await inPane(`document.getElementById('close').click()`);
   await settle();
   assert.equal(await width(), undefined);
   assert.equal((await layout()).page.width, 1280);
});

test('menus still act on Flowie, and the find bar stays on its side', async () => {
   await menu('AI Workspace');
   const [bar] = await Promise.all([app.waitForEvent('window'), menu('Find in Page')]);
   await bar.locator('#text').fill('đường');
   await bar.waitForFunction(() => document.getElementById('count').textContent === '1/1');
   const right = await app.evaluate(({ BaseWindow }) => {
      const views = BaseWindow.getAllWindows()[0].contentView.children;
      const { x, width } = views.at(-1).getBounds();
      return views[0].getBounds().width - x - width;
   });
   assert.equal(right, 16);
   await bar.keyboard.press('Escape');
   await page.evaluate(() => (window.old = true));
   await menu('Reload');
   assert.equal(await page.evaluate(() => window.old), undefined);
});

test('nothing Flowie sends reaches the pane, even with the app inside its page', async () => {
   // Gives the page what an attacker would have after breaking out of it.
   // VI: Cho trang những gì kẻ tấn công có được sau khi phá được lớp bảo vệ của trang.
   const broken = join(profile, 'broken.js');
   await writeFile(
      broken,
      `const { contextBridge, ipcRenderer } = require('electron');
      contextBridge.exposeInMainWorld('broken', {
         send: (...all) => ipcRenderer.send(...all),
         sendToHost: (...all) => ipcRenderer.sendToHost(...all),
         postMessage: (...all) => ipcRenderer.postMessage(...all),
         invoke: (...all) => ipcRenderer.invoke(...all).then(() => 'answered', () => 'refused'),
      });`
   );
   await app.evaluate(
      ({ session }, filePath) =>
         session.defaultSession.registerPreloadScript({ type: 'frame', filePath }),
      broken
   );
   await page.reload();
   const before = await width();
   const channels = [
      ['width', 333],
      ['close'],
      ['load'],
      ['add-repository'],
      ['forget-repository', '/'],
      ['create-workspace', { repository: '/', task: 'A-1', base: 'main', branch: 'x' }],
      ['open-folder', '/'],
      ['remove-workspace', '/'],
      ['open-terminal', { path: '/', cols: 80, rows: 24 }],
      ['what-is-missing', 'claude'],
      ['input', '/'],
      ['stop', '/'],
      ['link', 'https://example.com'],
      ['changes', '/'],
      ['diff', '/'],
      ['commit', '/'],
      ['push', '/'],
      ['find-pull-request', '/'],
      ['create-pull-request', '/'],
   ];
   const answers = await page.evaluate(async (channels) => {
      const results = [];
      for (const [channel, value] of channels) {
         for (const way of ['send', 'sendToHost', 'postMessage'])
            window.broken[way](channel, value);
         results.push(await window.broken.invoke(channel, value));
      }
      return results;
   }, channels);
   await settle();
   assert.deepEqual(
      answers,
      channels.map(() => 'refused')
   );
   assert.equal(await width(), before);

   // The same message from the pane itself does arrive.
   // VI: Cùng lời gọi đó nhưng từ chính pane thì tới nơi.
   await app.evaluate(({ webContents }, url) => {
      const pane = webContents.getAllWebContents().find((entry) => entry.getURL() === url);
      pane.ipc.emit('width', {}, 333);
   }, PANE);
   assert.equal(await width(), 333);
});

test('the pane takes the colours and language of Flowie, and nothing else', async () => {
   const look = () =>
      inPane(`(() => {
         const { backgroundColor, color } = getComputedStyle(document.body);
         const close = document.getElementById('close');
         return {
            background: backgroundColor, color, close: close.ariaLabel,
            scheme: getComputedStyle(document.documentElement).colorScheme,
            text: document.querySelector('main').innerText.split('\\n')[0],
            image: getComputedStyle(document.body).backgroundImage,
         };
      })()`);
   const onPage = async (change) => {
      await page.evaluate(change);
      await settle();
      return look();
   };
   await page.addStyleTag({
      content: `:root { --container: #fff; --foreground: oklch(0 0 0); color-scheme: light }
         .dark { --container: rgb(16 16 17); --foreground: #eee; color-scheme: dark }
         [data-app-theme='magic-blue'] { --container: #232236 }`,
   });
   const light = await onPage(() => {
      document.documentElement.lang = 'en';
   });
   assert.deepEqual(light, {
      background: 'rgb(255, 255, 255)',
      color: 'oklch(0 0 0)',
      close: 'Close',
      scheme: 'light',
      text: 'No repository yet',
      image: 'none',
   });
   const dark = await onPage(() => {
      document.documentElement.className = 'dark';
      document.documentElement.lang = 'vi';
   });
   assert.deepEqual(
      [dark.background, dark.color, dark.scheme, dark.close, dark.text],
      ['rgb(16, 16, 17)', 'rgb(238, 238, 238)', 'dark', 'Đóng', 'Chưa có repository nào']
   );
   const variant = await onPage(() => (document.documentElement.dataset.appTheme = 'magic-blue'));
   assert.equal(variant.background, 'rgb(35, 34, 54)');
   const own = await onPage(() =>
      document.documentElement.style.setProperty('--container', '#1c1a2b')
   );
   assert.equal(own.background, 'rgb(28, 26, 43)');

   // A pane that opens later starts with the same look.
   // VI: Pane tải lại sau đó cũng có ngay giao diện này.
   await app.evaluate(({ webContents }, url) => {
      webContents
         .getAllWebContents()
         .find((entry) => entry.getURL() === url)
         .reload();
   }, PANE);
   await settle();
   assert.deepEqual(await look(), own);

   // The page still has the bridge the test above gave it, so it can send anything.
   // VI: Trang vẫn còn cầu nối mà test ở trên cấp cho, nên gửi được bất cứ thứ gì.
   asked.length = 0;
   const sent = async (theme) => {
      await page.evaluate((value) => window.broken.send('theme', value), theme);
      await settle();
   };
   const values = [null, 'x', { colors: null }, { lang: {}, scheme: [], colors: { '--ring': {} } }];
   for (const value of values) await sent(value);
   await sent({
      lang: '"><img src=x>',
      scheme: 'dark; background: red',
      colors: {
         '--container': `url(${FLOWIE}/stolen)`,
         '--foreground': 'red; background-image: none',
         '--other': 'red',
         'display': 'none',
      },
   });
   const { background, color, ...rest } = await look();
   assert.ok(!`${background}${color}`.includes('255, 0, 0'));
   assert.deepEqual(rest, {
      close: 'Đóng',
      scheme: 'light',
      text: 'Chưa có repository nào',
      image: 'none',
   });
   assert.deepEqual(
      await inPane(`[...document.documentElement.style].sort().join()`),
      'color-scheme'
   );
   assert.deepEqual(asked, []);
});

test('Flowie can neither open nor read the pane', async () => {
   const pages = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().length);
   const before = await pages();
   await page.evaluate((url) => {
      window.open(url);
      document.body.append(Object.assign(document.createElement('iframe'), { src: url }));
      location.href = url;
   }, PANE);
   await settle();
   assert.equal(page.url(), FLOWIE);
   assert.equal(await pages(), before);
   assert.equal(await page.evaluate(() => localStorage.length), 0);
   const cookies = (partition) =>
      app.evaluate(
         async ({ session }, name) =>
            (await (name ? session.fromPartition(name) : session.defaultSession).cookies.get({}))
               .length,
         partition
      );
   await page.evaluate(() => (document.cookie = 'flowie=1'));
   assert.deepEqual([await cookies(), await cookies('persist:workspace')], [1, 0]);
});

test('the pane cannot leave its page or bring anything in', async () => {
   asked.length = 0;
   const result = await inPane(`(async () => {
      const url = ${JSON.stringify(FLOWIE)};
      const add = (tag, values) => document.body.append(Object.assign(document.createElement(tag), values));
      add('script', { textContent: 'window.ran = true' });
      add('script', { src: url });
      add('img', { src: url });
      add('iframe', { src: url });
      const opened = window.open(url);
      const loaded = await fetch(url).then(() => true, () => false);
      add('a', { href: url, id: 'out' });
      document.getElementById('out').click();
      location.href = url;
      await new Promise((resolve) => setTimeout(resolve, 500));
      return {
         ran: window.ran === true, opened, loaded, require: typeof require,
         notifications: Notification.permission,
      };
   })()`);
   assert.deepEqual(result, {
      ran: false,
      opened: null,
      loaded: false,
      require: 'undefined',
      notifications: 'denied',
   });
   await settle();
   assert.deepEqual(asked, []);
   assert.equal(await inPane('location.href'), PANE);
});

test('hiding, coming back and quitting work with the pane open, and its width is kept', async () => {
   const kept = (await width()) + 24;
   await inPane(`document.getElementById('divider').focus()`);
   await sendToPane({ type: 'keyDown', keyCode: 'Left' }, { type: 'keyUp', keyCode: 'Left' });
   assert.equal(await width(), kept);
   const visible = () =>
      app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].isVisible());
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
   await settle();
   assert.equal(await visible(), false);
   await app.evaluate(({ app: electron }) => void electron.emit('activate'));
   await settle();
   assert.equal(await visible(), true);
   assert.equal(await width(), kept);

   const ended = once(app.process(), 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   assert.deepEqual(await ended, [0, null]);

   await launch();
   assert.equal(await width(), undefined);
   await menu('AI Workspace');
   assert.equal(await width(), kept);
});

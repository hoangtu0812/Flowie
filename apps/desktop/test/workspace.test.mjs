import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';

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
      const [flowie] = views.filter((view) => view.webContents.getURL().startsWith('http'));
      const pane = views.find((view) => view.webContents.getURL() === url);
      const { width, height } = flowie.getBounds();
      return {
         size: window.getContentSize(),
         flowie: flowie.getVisible() && [width, height],
         pane: !!pane?.getVisible() && Object.values(pane.getBounds()),
      };
   }, PANE);
// A busy machine takes longer to draw. VI: Máy đang bận thì vẽ lâu hơn.
const looks = async (expected) => {
   for (let turn = 0; turn < 100; turn++) {
      if (isDeepStrictEqual(await layout(), expected)) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   assert.deepEqual(await layout(), expected);
};
const isOpen = async () => !!(await layout()).pane;
const projectsWidth = () => inPane(`document.getElementById('projects').offsetWidth`);

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   profile = await mkdtemp(join(tmpdir(), 'flowie-workspace-'));
   await launch();
});

after(async () => {
   await app.close().catch(() => {});
   stopDaemon(profile);
   server.closeAllConnections();
   server.close();
   await rm(profile, { recursive: true, force: true });
});

test('the workspace takes the whole window, and Flowie goes on behind it', async () => {
   assert.equal(await isOpen(), false);
   await page.evaluate(() => (window.old = true));
   await menu('AI Workspace');
   const { size } = await layout();
   await looks({ size, flowie: false, pane: [0, 0, ...size] });
   const smaller = [1000, 600];
   await app.evaluate(
      ({ BaseWindow }, size) => BaseWindow.getAllWindows()[0].setContentSize(...size),
      smaller
   );
   await looks({ size: smaller, flowie: false, pane: [0, 0, ...smaller] });

   // A page out of sight is left alone by the menu. VI: Menu không đụng tới trang đang bị che.
   await menu('Reload');
   await menu('Find in Page');
   assert.equal(await page.evaluate(() => window.old), true);

   await inPane(`document.getElementById('close').click()`);
   await looks({ size: smaller, flowie: smaller, pane: false });
   const [bar] = await Promise.all([app.waitForEvent('window'), menu('Find in Page')]);
   await bar.locator('#text').fill('đường');
   await bar.waitForFunction(() => document.getElementById('count').textContent === '1/1');
   // The workspace comes above a find bar left open. VI: Workspace nằm trên ô tìm đang mở.
   await menu('AI Workspace');
   const top = await app.evaluate(({ BaseWindow }) =>
      BaseWindow.getAllWindows()[0].contentView.children.at(-1).webContents.getURL()
   );
   assert.equal(top, PANE);
   await menu('AI Workspace');
   await menu('Reload');
   assert.equal(await page.evaluate(() => window.old), undefined);
   await menu('AI Workspace');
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
   const channels = [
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
      ['pull-request', '/'],
      ['summary', '/'],
      ['files', '/'],
      ['file', '/'],
      ['branches', '/'],
      ['tasks', {}],
      ['projects'],
      ['find-tasks', ['A-1']],
      ['link', `${FLOWIE}/phong-a/issue/A-1`],
      ['task-bounds', { x: 0, y: 0, width: 800, height: 600 }],
      ['task-close'],
      ['task-out'],
      ['summary', { repositories: [] }],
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
   assert.equal(await isOpen(), true);

   // The same message from the pane itself does arrive.
   // VI: Cùng lời gọi đó nhưng từ chính pane thì tới nơi.
   await app.evaluate(({ webContents }, url) => {
      const pane = webContents.getAllWebContents().find((entry) => entry.getURL() === url);
      pane.ipc.emit('close', {});
   }, PANE);
   assert.equal(await isOpen(), false);
   await menu('AI Workspace');
});

test('the pane takes the colours and language of Flowie, and nothing else', async () => {
   const look = () =>
      inPane(`(() => {
         const { backgroundColor, color } = getComputedStyle(document.body);
         const find = document.getElementById('find-task');
         return {
            background: backgroundColor, color, find: find.placeholder,
            scheme: getComputedStyle(document.documentElement).colorScheme,
            text: document.getElementById('close').ariaLabel,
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
      find: 'Search Flowie tasks…',
      scheme: 'light',
      text: 'Back to Flowie (sessions keep running)',
      image: 'none',
   });
   const dark = await onPage(() => {
      document.documentElement.className = 'dark';
      document.documentElement.lang = 'vi';
   });
   assert.deepEqual(
      [dark.background, dark.color, dark.scheme, dark.find, dark.text],
      [
         'rgb(16, 16, 17)',
         'rgb(238, 238, 238)',
         'dark',
         'Tìm task Flowie…',
         'Về Flowie (phiên vẫn chạy)',
      ]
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
      find: 'Tìm task Flowie…',
      scheme: 'light',
      text: 'Về Flowie (phiên vẫn chạy)',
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

test('hiding, coming back and quitting work, and the chosen widths are kept', async () => {
   const kept = (await projectsWidth()) + 24;
   // The divider sits after the rail. VI: Thanh chia nằm sau rail.
   const rail = await inPane(`document.getElementById('rail').offsetWidth`);
   await inPane(`document.getElementById('projects-divider').focus()`);
   await sendToPane({ type: 'keyDown', keyCode: 'Right' }, { type: 'keyUp', keyCode: 'Right' });
   assert.equal(await projectsWidth(), kept);
   const mouse = (type, x) => ({ type, x, y: 300, globalX: x, globalY: 300, button: 'left' });
   await sendToPane(
      mouse('mouseDown', rail + kept),
      { ...mouse('mouseMove', 900), modifiers: ['leftButtonDown'] },
      mouse('mouseUp', 900),
      mouse('mouseMove', 100)
   );
   assert.equal(await projectsWidth(), 480);
   const visible = () =>
      app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].isVisible());
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
   await settle();
   assert.equal(await visible(), false);
   await app.evaluate(({ app: electron }) => void electron.emit('activate'));
   await settle();
   assert.equal(await visible(), true);
   assert.equal(await isOpen(), true);

   const ended = once(app.process(), 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   assert.deepEqual(await ended, [0, null]);

   await launch();
   assert.equal(await isOpen(), false);
   await menu('AI Workspace');
   assert.equal(await projectsWidth(), 480);
});

test('a task opens beside the workspace, not in a window of its own', async () => {
   await inPane(`document.querySelector('dialog[open]')?.close()`);
   if (!(await isOpen())) await menu('AI Workspace');
   const task = `${FLOWIE}/phong-a/issue/DTD-7`;
   const fromPane = (channel, ...values) =>
      app.evaluate(
         ({ webContents }, { url, channel, values }) => {
            const pane = webContents.getAllWebContents().find((entry) => entry.getURL() === url);
            pane.ipc.emit(channel, {}, ...values);
         },
         { url: PANE, channel, values }
      );
   const taskView = () =>
      app.evaluate(({ BaseWindow }, task) => {
         const window = BaseWindow.getAllWindows()[0];
         const views = window.contentView.children;
         const view = views.find((entry) => entry.webContents.getURL() === task);
         return (
            view && {
               visible: view.getVisible(),
               bounds: view.getBounds(),
               top: views.at(-1) === view,
               windows: BaseWindow.getAllWindows().length,
            }
         );
      }, task);
   const slot = () =>
      inPane(`(() => {
         const { x, y, width, height } = document.getElementById('task-slot').getBoundingClientRect();
         return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height),
            code: document.getElementById('task-panel-code').textContent,
            hidden: document.getElementById('task-panel').hidden };
      })()`);
   const waitFor = async (check) => {
      for (let turn = 0; turn < 100; turn++) {
         if (await check()) return;
         await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.fail('timed out');
   };

   const windows = await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);
   await fromPane('link', task);
   await waitFor(async () => (await taskView())?.visible);
   const shown = await taskView();
   const { code, hidden, ...box } = await slot();
   assert.deepEqual([code, hidden], ['DTD-7', false]);
   assert.deepEqual(shown.bounds, box);
   assert.equal(shown.top, true);
   assert.equal(shown.windows, windows);
   assert.ok(box.width >= 300);

   // The page beside the workspace has no bridge, so it can neither steer the app nor reopen the pane.
   // VI: Trang cạnh workspace không có bridge, nên không điều khiển được app hay mở lại pane.
   const bridge = await app.evaluate(({ webContents }, task) => {
      const view = webContents.getAllWebContents().find((entry) => entry.getURL() === task);
      return view.executeJavaScript('typeof window.flowieDesktop');
   }, task);
   assert.equal(bridge, 'undefined');

   // A dialog of the pane is never covered. VI: Hộp thoại của pane không bao giờ bị che.
   await inPane(`document.getElementById('quick').showModal()`);
   await waitFor(async () => !(await taskView()).visible);
   await inPane(`document.getElementById('quick').close()`);
   await waitFor(async () => (await taskView()).visible);

   // Going back to Flowie hides it, and it is there again with the workspace.
   // VI: Về Flowie thì nó ẩn đi, mở lại workspace thì nó có lại.
   await menu('AI Workspace');
   assert.equal((await taskView()).visible, false);
   await menu('AI Workspace');
   await waitFor(async () => (await taskView()).visible);
   assert.equal((await taskView()).top, true);

   // Other Flowie pages still open in a window. VI: Trang Flowie khác vẫn mở trong cửa sổ.
   const [other] = await Promise.all([
      app.waitForEvent('window'),
      fromPane('link', `${FLOWIE}/phong-a/inbox`),
   ]);
   assert.equal(other.url(), `${FLOWIE}/phong-a/inbox`);
   await other.close();

   await inPane(`document.getElementById('task-panel-close').click()`);
   await waitFor(async () => !(await taskView()).visible);
   assert.equal((await slot()).hidden, true);

   // Open in Flowie puts the task in the main window. VI: Mở trong Flowie đưa task vào cửa sổ chính.
   await fromPane('link', task);
   await waitFor(async () => (await taskView())?.visible);
   await inPane(`document.getElementById('task-panel-out').click()`);
   await settle();
   assert.equal(await isOpen(), false);
   assert.equal(page.url(), task);
});

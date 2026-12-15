import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';

const APP = fileURLToPath(new URL('..', import.meta.url));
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
   await app.evaluate(({ shell }) => {
      globalThis.opened = [];
      shell.openExternal = async (url) => void globalThis.opened.push(url);
   });
};
const home = async () => {
   await page.goto(FLOWIE);
   await app.evaluate(() => void (globalThis.opened.length = 0));
};
const opened = () => app.evaluate(() => globalThis.opened);
const windows = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);
const settle = () => new Promise((resolve) => setTimeout(resolve, 700));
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
   await app.close().catch(() => {});
   for (const server of [outside, flowie]) {
      server.closeAllConnections();
      server.close();
   }
   await rm(profile, { recursive: true, force: true });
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
   assert.equal(await tab.evaluate(() => window.flowieDesktop.version), 1);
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

test('only Flowie gets the bridge and permissions', async () => {
   const read = () =>
      page.evaluate(async () => ({
         bridge: window.flowieDesktop,
         node: typeof window.require,
         notifications: Notification.permission,
         camera: (await navigator.permissions.query({ name: 'camera' })).state,
      }));
   await home();
   assert.deepEqual(await read(), {
      bridge: { version: 1 },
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

test('a second copy hands over to the first', async () => {
   const second = spawnSync(ELECTRON, [APP, `--user-data-dir=${profile}`], {
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
      timeout: 15000,
   });
   // Running into the timeout means the second copy stayed open.
   // VI: Chạm thời hạn nghĩa là bản thứ hai vẫn mở.
   assert.equal(second.error, undefined);
   assert.equal(await windows(), 1);
});

test('unsaved changes are asked about, and the window reopens where it was', async () => {
   await home();
   await page.evaluate(() =>
      window.addEventListener('beforeunload', (event) => event.preventDefault())
   );
   // Browsers only honour beforeunload after the person has interacted with the page.
   // VI: Trình duyệt chỉ áp dụng beforeunload sau khi người dùng đã thao tác với trang.
   await page.mouse.click(5, 400);
   const bounds = { x: 120, y: 90, width: 1000, height: 700 };
   const close = (choice) =>
      app.evaluate(
         ({ BaseWindow, dialog }, { choice, bounds }) => {
            globalThis.asked = 0;
            dialog.showMessageBoxSync = () => ((globalThis.asked += 1), choice);
            const [window] = BaseWindow.getAllWindows();
            window.setBounds(bounds);
            setTimeout(() => window.close(), 500);
         },
         { choice, bounds }
      );

   await close(1);
   await settle();
   await settle();
   assert.equal(await app.evaluate(() => globalThis.asked), 1);
   assert.equal(await windows(), 1);

   const exited = once(app.process(), 'exit');
   await close(0);
   await exited;

   await launch();
   assert.deepEqual(
      await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getBounds()),
      bounds
   );
});

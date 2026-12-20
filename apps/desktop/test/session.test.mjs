import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { killTree, stopDaemon } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const activity = 'flowie://ai-workspace/open?place=' + encodeURIComponent(JSON.stringify({ activity: true }));

test('sign-in opens AI Workspace and the same Electron profile restores an expired access session', async () => {
   const requests = [];
   const server = createServer((request, response) => {
      requests.push(request.url);
      const cookie = request.headers.cookie ?? '';
      const api = '/flowie/api/v1';
      if (request.url === api + '/users/me') {
         if (!cookie.includes('flowie_access=active')) return response.writeHead(401).end();
         return response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"data":{"id":"tester"}}');
      }
      if (request.url === api + '/auth/refresh') {
         if (!cookie.includes('flowie_refresh=existing')) return response.writeHead(401).end();
         response.setHeader('Set-Cookie', 'flowie_access=active; Path=/; HttpOnly');
         return response.writeHead(200).end();
      }
      if (request.url === '/flowie/auth/login' && request.method === 'GET') {
         return response.writeHead(200, { 'Content-Type': 'text/html' }).end(
            '<title>Sign in</title><form method="post"><button>Sign in</button></form>'
         );
      }
      if (request.url === '/flowie/auth/login' && request.method === 'POST') {
         return response.writeHead(302, {
            Location: '/flowie/',
            'Set-Cookie': [
               'flowie_refresh=existing; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax',
               'flowie_access=active; Path=/; HttpOnly',
            ],
         }).end();
      }
      response.writeHead(404).end();
   });
   await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
   const flowie = `http://127.0.0.1:${server.address().port}/flowie`;
   const profile = await mkdtemp(join(tmpdir(), 'flowie-desktop-session-'));
   const launch = (...args) => _electron.launch({
      args: [APP, `--user-data-dir=${profile}`, ...args],
      env: { ...process.env, FLOWIE_DESKTOP_URL: flowie },
   });
   let desktop, running;

   try {
      desktop = await launch(activity);
      running = desktop.process();
      const signIn = await desktop.firstWindow();
      await signIn.waitForURL('**/auth/login');
      assert.equal(await signIn.evaluate(() => window.flowieDesktop), undefined);
      assert.equal(desktop.windows().length, 1);
      const paneOpened = desktop.waitForEvent('window', { predicate: (page) => page.url().endsWith('ai.html') });
      await signIn.getByRole('button', { name: 'Sign in' }).click({ noWaitAfter: true });
      let pane = await paneOpened;
      await pane.locator('[data-activity]').waitFor();
      assert.ok(signIn.isClosed());
      assert.ok(!requests.includes('/flowie/'), 'the web destination was never requested');
      await desktop.evaluate(async ({ session }) => {
         const [access] = await session.defaultSession.cookies.get({ name: 'flowie_access' });
         await session.defaultSession.cookies.remove(`http://${access.domain}/`, access.name);
         await session.defaultSession.cookies.flushStore();
      });
      await desktop.close();

      requests.length = 0;
      desktop = await launch();
      running = desktop.process();
      pane = await desktop.firstWindow();
      await pane.waitForURL('**/ai.html');
      assert.deepEqual(requests.slice(0, 3), [
         '/flowie/api/v1/users/me', '/flowie/api/v1/auth/refresh', '/flowie/api/v1/users/me',
      ]);
      assert.ok(!requests.some((path) => path.startsWith('/flowie/auth/')));
      await desktop.evaluate(({ app, shell, webContents }, flowie) => {
         globalThis.opened = [];
         shell.openExternal = async (url) => void globalThis.opened.push(url);
         app.emit('second-instance', {}, ['flowie://acme/issue/DTD-1807']);
         app.emit('open-url', { preventDefault() {} }, 'flowie://example.com/unsafe');
         const contents = webContents.getAllWebContents().find((page) => page.getURL().endsWith('ai.html'));
         contents.ipc.emit('app:open-link', {}, flowie + '/acme/issue/DTD-1807?from=chat');
      }, flowie);
      const webUrls = await until('two links open externally', () => desktop.evaluate(() => globalThis.opened.length === 2 && globalThis.opened));
      assert.deepEqual(webUrls, [flowie + '/acme/issue/DTD-1807', flowie + '/acme/issue/DTD-1807?from=chat']);
      assert.equal(desktop.windows().length, 1);
      await desktop.close();
   } finally {
      if (running?.exitCode === null) killTree(running.pid);
      stopDaemon(profile);
      server.closeAllConnections();
      server.close();
      await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
   }
});

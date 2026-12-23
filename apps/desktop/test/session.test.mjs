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

// The server accepts connections and never answers, the worst an unreachable Flowie can do to a start that waits for it.
// VI: Server nhận kết nối mà không bao giờ trả lời, điều tệ nhất một Flowie không tới được gây ra cho lần mở có chờ nó.
test('the app opens AI Workspace without a sign-in and asks the Flowie server nothing', async () => {
   const requests = [];
   const server = createServer((request) => requests.push(request.url));
   await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
   const flowie = `http://127.0.0.1:${server.address().port}/flowie`;
   const profile = await mkdtemp(join(tmpdir(), 'flowie-desktop-session-'));
   let desktop, running;

   try {
      desktop = await _electron.launch({
         args: [APP, `--user-data-dir=${profile}`, activity],
         env: { ...process.env, FLOWIE_DESKTOP_URL: flowie },
      });
      running = desktop.process();
      const pane = await desktop.firstWindow();
      await pane.waitForURL('**/ai.html');
      // The link the app was started with still leads to Activity. VI: Link dùng để mở app vẫn dẫn tới Activity.
      await pane.locator('[data-activity]').waitFor();
      await until('the window shown', () =>
         desktop.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().some((window) => window.isVisible()))
      );
      // Vietnamese, the app's own language. VI: Tiếng Việt, ngôn ngữ của app.
      await pane.getByRole('button', { name: 'Settings menu' }).click();
      await pane.getByRole('menuitem', { name: 'Tài khoản Flowie' }).waitFor();
      await pane.keyboard.press('Escape');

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
      assert.deepEqual(requests, []);
      await desktop.close();
   } finally {
      if (running?.exitCode === null) killTree(running.pid);
      stopDaemon(profile);
      server.closeAllConnections();
      server.close();
      await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
   }
});

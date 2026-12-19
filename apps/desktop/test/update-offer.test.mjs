// A version Check mode offered (src/updates.ts) never turns into a download of something else: every background check
// replaces or takes away the offer, Download asks the update server again and fetches only the very version on screen
// while the settings still allow it, and Download waits out a check that is still running. Driven in the app's main
// process with the updater's server calls replaced.
// VI: Bản mà chế độ Check đã báo (src/updates.ts) không bao giờ thành việc tải một thứ khác: mỗi lần kiểm tra nền thay hoặc
// VI: gỡ lời mời, nút Tải hỏi lại server cập nhật và chỉ tải đúng bản đang hiện khi cài đặt vẫn cho phép, và nút Tải chờ
// VI: lần kiểm tra còn đang chạy. Chạy trong tiến trình chính của app, với các lời gọi server của bộ cập nhật được thay.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const UPDATER = join(APP, 'node_modules', 'electron-updater');
const DAY = 24 * 60 * 60 * 1000;
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
let home, profile, app, running;

// The next answers of the update server, and what was downloaded. VI: Các câu trả lời kế tiếp của server cập nhật, và những gì đã tải.
const found = (version, daysAgo) => ({
   isUpdateAvailable: true,
   updateInfo: { version, releaseDate: new Date(Date.now() - daysAgo * DAY).toISOString() },
});
const answers = (list) =>
   app.evaluate(
      (_electron, { updater, list }) => {
         const { autoUpdater } = process.mainModule.require(updater);
         globalThis.answers = [...list];
         globalThis.asked ??= 0;
         globalThis.downloads ??= 0;
         autoUpdater.checkForUpdates = async () => {
            globalThis.asked += 1;
            if (globalThis.hold) await globalThis.hold;
            return globalThis.answers.shift() ?? null;
         };
         autoUpdater.downloadUpdate = async () => {
            globalThis.downloads += 1;
            return [];
         };
      },
      { updater: UPDATER, list }
   );
const call = (name) =>
   app.evaluate(async (_electron, name) => {
      const updates = process.mainModule.require(globalThis.updatesPath);
      await updates[name]();
      return { status: updates.updateStatus(), asked: globalThis.asked, downloads: globalThis.downloads };
   }, name);

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-offer-')));
   profile = join(home, 'profile');
   await mkdir(profile);
   // Check mode with a one-day delay. VI: Chế độ Check, chờ một ngày.
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({ schemaVersion: 1, repos: [], settings: { updates: { behavior: 'check', delayDays: 1 } } })
   );
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie` },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   // The same file main.js loaded, so the same module and its state. VI: Đúng file main.js đã nạp, nên cùng module và trạng thái của nó.
   await app.evaluate((_electron, path) => void (globalThis.updatesPath = path), join(APP, 'dist', 'updates.js'));
});

after(async () => {
   stopDaemon(profile);
   if (process.platform === 'win32' && running?.pid && running.exitCode === null) {
      try {
         execFileSync('taskkill', ['/PID', String(running.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {}
   }
   running?.kill('SIGKILL');
   server.closeAllConnections();
   server.close();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('a later check that finds only a too-new version takes the offer away, and Download then fetches nothing', async () => {
   await answers([found('1.1.0', 2)]);
   assert.deepEqual((await call('backgroundCheck')).status, { version: '1.1.0', available: true });
   await answers([found('1.2.0', 0)]);
   const second = await call('backgroundCheck');
   assert.equal(second.status.available, undefined);
   const download = await call('downloadAvailable');
   assert.equal(download.downloads, 0);
   assert.equal(download.asked, second.asked, 'no offer, no new question to the server');
});

test('Download asks again: a different version replaces the offer instead of being fetched; the same one is fetched', async () => {
   await answers([found('1.1.0', 2)]);
   await call('backgroundCheck');
   // Meanwhile 1.2.0 came out and is past the delay too: it is shown, not downloaded.
   // VI: Trong lúc đó 1.2.0 ra mắt và cũng đã qua thời gian chờ: nó được hiện, không bị tải.
   await answers([found('1.2.0', 2)]);
   const replaced = await call('downloadAvailable');
   assert.deepEqual(replaced.status, { version: '1.2.0', available: true });
   assert.equal(replaced.downloads, 0);
   // The person presses Download again on 1.2.0, and the server still has 1.2.0: now it downloads.
   // VI: Người dùng bấm Tải lại trên 1.2.0, và server vẫn có 1.2.0: lúc này mới tải.
   await answers([found('1.2.0', 2)]);
   const fetched = await call('downloadAvailable');
   assert.equal(fetched.downloads, 1);
   assert.equal(fetched.status.available, undefined);
   assert.equal(fetched.status.percent, 0);
});

test('Download fetches nothing when the release it would get is still inside the delay, or when there is none', async () => {
   // The download started above ends, as a failed one would. VI: Lượt tải ở trên kết thúc, như một lượt tải hỏng.
   await app.evaluate((_electron, updater) => {
      process.mainModule.require(updater).autoUpdater.emit('error', new Error('test: end the download'));
   }, UPDATER);
   const before = (await call('updateStatus')).downloads;
   await answers([found('1.3.0', 3)]);
   await call('backgroundCheck');
   await answers([found('1.3.0', 0.5)]);
   const inside = await call('downloadAvailable');
   assert.equal(inside.downloads, before);
   assert.equal(inside.status.available, undefined);
   await answers([found('1.3.0', 3)]);
   await call('backgroundCheck');
   await answers([{ isUpdateAvailable: false }]);
   const none = await call('downloadAvailable');
   assert.equal(none.downloads, before);
   assert.equal(none.status.available, undefined);
});

test('Download waits out a check that is still running instead of racing it', async () => {
   await answers([found('1.4.0', 3)]);
   await call('backgroundCheck');
   const before = await call('updateStatus');
   await app.evaluate(() => {
      globalThis.hold = new Promise((resolve) => (globalThis.release = resolve));
   });
   await answers([found('1.5.0', 3)]);
   const checking = app.evaluate(() => process.mainModule.require(globalThis.updatesPath).backgroundCheck());
   await new Promise((resolve) => setTimeout(resolve, 200));
   const during = await call('downloadAvailable');
   assert.equal(during.downloads, before.downloads);
   assert.equal(during.asked, before.asked + 1, 'only the running check asked the server');
   await app.evaluate(() => {
      globalThis.hold = undefined;
      globalThis.release();
   });
   await checking;
   assert.deepEqual((await call('updateStatus')).status, { version: '1.5.0', available: true });
});

// Loaded into every test file's process by scripts/run-tests.mjs (`--import`). When a test fails it saves what
// the person who reads the CI run needs to see why: a screenshot of every window of the app, what those windows
// wrote to their console, what the app's main process printed, and what the session daemon printed. Passing
// tests save nothing. Test files do not change: this wraps `_electron.launch` and registers one root hook.
// VI: Được nạp vào tiến trình của mỗi file test bởi scripts/run-tests.mjs (`--import`). Khi một test hỏng, nó lưu
// VI: thứ người đọc lượt CI cần để biết vì sao: ảnh chụp mọi cửa sổ của app, log console của các cửa sổ đó, thứ
// VI: main process của app in ra, và thứ daemon phiên in ra. Test đạt thì không lưu gì. File test không phải
// VI: đổi: module này bọc `_electron.launch` và đăng ký một hook gốc.
//
// Nothing here may reach a public artifact but the test's own made-up data: no daemon.json (it holds the CLI's
// token), no daemon-key, no environment. Log text also has any long token-like run replaced.
// VI: Không gì ở đây được lên artifact công khai ngoài dữ liệu giả của chính test: không daemon.json (chứa token
// VI: của CLI), không daemon-key, không biến môi trường. Trong log, mọi chuỗi dài giống token cũng bị thay.
import { after, afterEach } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { killTree, stopDaemon } from './stop-daemon.mjs';

const OUT = process.env.FLOWIE_TEST_EVIDENCE;
// How long to give a window to produce its screenshot: a window that hangs must not hang the hook.
// VI: Cho một cửa sổ bao lâu để chụp ảnh: cửa sổ treo không được làm treo hook.
const SHOT_MS = 5000;
// Lines kept per log, the newest ones. VI: Số dòng giữ lại cho mỗi log, lấy dòng mới nhất.
const KEEP_LINES = 2000;

const scrub = (text) => text.replace(/[A-Za-z0-9_-]{32,}/g, '[redacted]');
const slug = (text) => text.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
const tail = (lines) => scrub(lines.slice(-KEEP_LINES).join('\n'));

// One entry per app a test file launched: the lines its windows and main process printed so far, and the file
// its daemon writes to.
// VI: Mỗi app mà file test đã mở có một mục: các dòng cửa sổ và main process đã in, và file daemon ghi vào.
const launched = [];

// A test file that never starts Electron (a unit test, or a checkout without the dev dependencies) has nothing to
// save, so a missing Playwright only switches this module off.
// VI: File test không mở Electron (test đơn vị, hoặc bản checkout thiếu devDependencies) thì không có gì để lưu, nên
// VI: thiếu Playwright chỉ làm module này tắt đi.
const _electron = OUT ? await import('@playwright/test').then((module) => module._electron, () => undefined) : undefined;

if (_electron) {
   const tmp = mkdtempSync(join(tmpdir(), 'flowie-evidence-'));
   const original = _electron.launch.bind(_electron);
   _electron.launch = async (options = {}) => {
      const profile = options.args?.find((arg) => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
      const mine = { profile, console: [], main: [], daemonLog: join(tmp, `daemon-${launched.length}.log`) };
      // The daemon's stdout and stderr go to this file instead of nowhere. VI: stdout và stderr của daemon vào file này thay vì bị bỏ.
      const app = await original({ ...options, env: { ...(options.env ?? process.env), FLOWIE_DAEMON_LOG: mine.daemonLog } });
      mine.app = app;
      const listen = (window) => {
         window.on('console', (message) => mine.console.push(`[${message.type()}] ${message.text()}`));
         window.on('pageerror', (error) => mine.console.push(`[pageerror] ${error.message}`));
      };
      app.windows().forEach(listen);
      app.on('window', listen);
      for (const stream of [app.process().stdout, app.process().stderr]) {
         stream?.on('data', (chunk) => mine.main.push(...String(chunk).split('\n')));
      }
      launched.push(mine);
      return app;
   };

   afterEach(async (context) => {
      if (context.passed) return;
      const where = join(OUT, `${slug(basename(process.argv[1]))}--${slug(context.name)}`);
      mkdirSync(where, { recursive: true });
      for (const [index, mine] of launched.entries()) {
         const windows = (() => {
            try {
               return mine.app.windows();
            } catch {
               return [];
            }
         })();
         await Promise.all(
            windows.map((window, number) =>
               Promise.race([
                  window.screenshot({ path: join(where, `app${index}-window${number}.png`) }),
                  new Promise((resolve) => setTimeout(resolve, SHOT_MS)),
               ]).catch(() => {
                  // A window that closed meanwhile has nothing to show. VI: Cửa sổ vừa đóng thì không có gì để chụp.
               })
            )
         );
         writeFileSync(join(where, `app${index}-windows-console.log`), tail(mine.console));
         writeFileSync(join(where, `app${index}-main.log`), tail(mine.main));
         let daemon = '(the daemon printed nothing)';
         try {
            daemon = tail(readFileSync(mine.daemonLog, 'utf8').split('\n'));
         } catch {
            // No daemon was started by this app. VI: App này chưa mở daemon.
         }
         writeFileSync(join(where, `app${index}-daemon.log`), daemon);
      }
   });

   // Whatever a test file leaves running is ended when the file's tests are done, with the daemon of each profile: on
   // Windows one such process keeps the file from ever ending, and the run then waits for the test timeout.
   // VI: Thứ gì file test còn để chạy thì bị dừng khi test của file xong, cùng daemon của từng profile: trên Windows
   // VI: một tiến trình như vậy làm file không bao giờ kết thúc, và lượt chạy phải chờ hết giờ của test.
   after(() => {
      for (const mine of launched) {
         const running = mine.app?.process();
         if (running && running.exitCode === null) killTree(running.pid);
         if (mine.profile) stopDaemon(mine.profile);
      }
   });

   // The temp folder only holds daemon logs, which the hook above has copied by now. VI: Thư mục tạm chỉ chứa log daemon, hook trên đã chép xong.
   process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
}

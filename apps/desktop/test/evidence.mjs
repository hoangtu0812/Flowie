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
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
      const mine = { profile, since: Date.now(), console: [], main: [], daemonLog: join(tmp, `daemon-${launched.length}.log`) };
      // The daemon's stdout and stderr go to this file instead of nowhere. VI: stdout và stderr của daemon vào file này thay vì bị bỏ.
      const app = await original({ ...options, env: { ...(options.env ?? process.env), FLOWIE_DAEMON_LOG: mine.daemonLog } });
      mine.app = app;
      // Kept now: asking a closed app for its process later throws. VI: Giữ ngay bây giờ: hỏi app đã đóng về tiến trình của nó sau này sẽ ném lỗi.
      mine.proc = app.process();
      const listen = (window) => {
         window.on('console', (message) => mine.console.push(`[${message.type()}] ${message.text()}`));
         window.on('pageerror', (error) => mine.console.push(`[pageerror] ${error.message}`));
      };
      app.windows().forEach(listen);
      app.on('window', listen);
      for (const stream of [mine.proc.stdout, mine.proc.stderr]) {
         stream?.on('data', (chunk) => mine.main.push(...String(chunk).split('\n')));
      }
      launched.push(mine);
      return app;
   };

   afterEach(async (context) => {
      if (context.passed) return;
      try {
         await saveEvidence(context);
      } catch (error) {
         // Saving evidence must never fail a test file. VI: Lưu bằng chứng không bao giờ được làm hỏng file test.
         console.log(`[evidence] could not save: ${error.message}`);
      }
   });

   const saveEvidence = async (context) => {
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
   };

   // Whatever a test file leaves running is ended when the file's tests are done, with the daemon of each profile: on
   // Windows one such process keeps the file from ever ending, and the run then waits for the test timeout. A
   // process found alive here is a finding, not just litter: the test asked the app to quit and it did not. So each
   // one is printed and added to `leftovers.log` first, with what it is and how old it is, and nothing else (no
   // arguments, no environment), and the runner puts that file in the run summary.
   // VI: Thứ gì file test còn để chạy thì bị dừng khi test của file xong, cùng daemon của từng profile: trên Windows
   // VI: một tiến trình như vậy làm file không bao giờ kết thúc, và lượt chạy phải chờ hết giờ của test. Tiến trình còn
   // VI: sống ở đây là một phát hiện, không chỉ là rác: test đã yêu cầu app thoát mà nó không thoát. Nên mỗi tiến trình
   // VI: được in và ghi vào `leftovers.log` trước, kèm nó là gì và tuổi bao nhiêu, không gì khác (không tham số, không
   // VI: biến môi trường), và bộ chạy đưa file đó vào phần tóm tắt của run.
   const endLeftovers = async () => {
      const alive = (pid) => {
         try {
            return process.kill(pid, 0);
         } catch {
            return false;
         }
      };
      // A process told to end a moment ago may not have gone yet, and is not a finding: give each up to 3 s.
      // VI: Tiến trình vừa được bảo thoát có thể chưa đi hẳn, và không phải một phát hiện: cho mỗi cái tối đa 3 giây.
      const gone = async (check) => {
         for (let turn = 0; turn < 30 && !check(); turn += 1) await new Promise((resolve) => setTimeout(resolve, 100));
         return check();
      };
      // On Windows, the title of the window a process still shows says what it is waiting on (a dialog, say). Only
      // asked for a process that is found alive. VI: Trên Windows, tiêu đề cửa sổ mà tiến trình còn hiện cho biết nó
      // VI: đang chờ gì (một hộp thoại chẳng hạn). Chỉ hỏi với tiến trình đã thấy còn sống.
      const windowTitle = (pid) => {
         if (process.platform !== 'win32') return '';
         try {
            const title = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${Number(pid)}).MainWindowTitle`], { encoding: 'utf8', timeout: 10_000 }).trim();
            return title ? `, window title "${title}"` : ', no window title';
         } catch {
            return ', window title unknown';
         }
      };
      const found = [];
      for (const mine of launched) {
         const running = mine.proc;
         if (running && !(await gone(() => running.exitCode !== null || running.signalCode !== null))) {
            found.push({ kind: 'app main process', name: basename(running.spawnfile ?? 'electron'), pid: running.pid, since: mine.since, extra: windowTitle(running.pid) });
         }
         try {
            const file = join(mine.profile, 'daemon.json');
            const { pid } = JSON.parse(readFileSync(file, 'utf8'));
            if (!(await gone(() => !alive(pid)))) found.push({ kind: 'session daemon', name: 'electron', pid, since: statSync(file).birthtimeMs || mine.since });
         } catch {
            // No daemon was started by this app. VI: App này chưa mở daemon.
         }
      }
      for (const one of found) {
         const line = `${basename(process.argv[1])}: ${one.kind} (${one.name}, pid ${one.pid}${one.extra ?? ''}) still running after the tests, ${Math.round((Date.now() - one.since) / 1000)} s after it started`;
         console.log(`[left running] ${line}`);
         mkdirSync(OUT, { recursive: true });
         appendFileSync(join(OUT, 'leftovers.log'), `${line}\n`);
      }
      for (const mine of launched) {
         const running = mine.proc;
         if (running && running.exitCode === null && running.signalCode === null) killTree(running.pid);
         if (mine.profile) stopDaemon(mine.profile);
      }
   };
   // A file whose tests are all done but whose process does not end (on Windows a handle left open does this, and the
   // run then waits for the 300 s test timeout) is ended after HANG_MS, with what it still held written down: the
   // kinds of handle, and for a child process its pid and program name, nothing else. The tests of the file have all
   // reported by then, so this changes no result; it makes the hang visible and short. The timer does not keep the
   // process alive by itself.
   // VI: File mà test đã xong hết nhưng tiến trình không kết thúc (trên Windows một handle còn mở gây ra điều này, và
   // VI: lượt chạy phải chờ hết 300 s của test) sẽ bị kết thúc sau HANG_MS, kèm ghi lại nó còn giữ gì: loại handle, và với
   // VI: tiến trình con thì pid và tên chương trình, không gì khác. Lúc đó mọi test của file đã báo kết quả, nên việc này
   // VI: không đổi kết quả nào; nó làm cho việc treo hiện ra và ngắn lại. Bộ đếm giờ tự nó không giữ tiến trình sống.
   const HANG_MS = 20_000;
   const watchEnd = () => {
      setTimeout(() => {
         const held = (process._getActiveHandles?.() ?? [])
            .map((handle) => (handle.pid ? `${handle.constructor.name}(${basename(handle.spawnfile ?? '?')}, pid ${handle.pid})` : handle.constructor.name))
            .filter((name) => name !== 'WriteStream' && name !== 'Timeout');
         const line = `${basename(process.argv[1])}: the process did not end by itself ${HANG_MS / 1000} s after its last test; it still held ${held.join(', ') || 'nothing that Node can name'}; ended by the runner`;
         console.log(`[left running] ${line}`);
         try {
            mkdirSync(OUT, { recursive: true });
            appendFileSync(join(OUT, 'leftovers.log'), `${line}\n`);
         } finally {
            process.exit(process.exitCode ?? 0);
         }
      }, HANG_MS).unref();
   };

   // Registered after the test file has run its own top level: hooks of one level run in the order they were
   // registered, and this one must come after the file's own `after`, which is what quits the app and stops its daemon.
   // VI: Đăng ký sau khi file test chạy xong phần đầu file của nó: hook cùng một cấp chạy theo thứ tự đăng ký, và hook này
   // VI: phải chạy sau `after` của chính file, thứ thoát app và dừng daemon của nó.
   setImmediate(() =>
      after(async () => {
         try {
            await endLeftovers();
         } catch (error) {
            // The clean-up must never fail a test file. VI: Việc dọn dẹp không bao giờ được làm hỏng file test.
            console.log(`[evidence] clean-up failed: ${error.message}`);
         }
         watchEnd();
      })
   );

   // The temp folder only holds daemon logs, which the hook above has copied by now. VI: Thư mục tạm chỉ chứa log daemon, hook trên đã chép xong.
   process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
}

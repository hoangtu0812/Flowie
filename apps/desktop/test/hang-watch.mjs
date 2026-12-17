// Loaded into every test file's process by scripts/run-tests.mjs (`--import`), after test/evidence.mjs. A test
// file whose tests are all done but whose process does not end (on Windows a child or a handle left open does
// this) otherwise holds the run until the 300 s test timeout, with nothing to say what it was waiting on. After
// HANG_MS this ends the process with exit code 1 and writes down what it still held: the kinds of handle, and
// for a child process its pid and program name, nothing else (no arguments, no environment). The hang is a
// failure, never a pass: the file fails and is run again by the runner like any failed file, and is named in the
// run summary, so a flaky hang stays visible. It only makes the failure quick and explained.
// VI: Được nạp vào tiến trình của mỗi file test bởi scripts/run-tests.mjs (`--import`), sau test/evidence.mjs. File
// VI: test mà mọi test đã xong nhưng tiến trình không kết thúc (trên Windows một tiến trình con hay handle còn mở gây ra
// VI: điều này) nếu không sẽ giữ lượt chạy tới hết 300 s của test, mà không nói nó đang chờ gì. Sau HANG_MS module này
// VI: kết thúc tiến trình với mã thoát 1 và ghi lại nó còn giữ gì: loại handle, và với tiến trình con thì pid và tên
// VI: chương trình, không gì khác (không tham số, không biến môi trường). Treo là một lỗi, không bao giờ là đạt: file
// VI: hỏng và được bộ chạy chạy lại như mọi file hỏng, và có tên trong phần tóm tắt của run, nên treo chập chờn vẫn
// VI: hiện ra. Module chỉ làm cho lỗi nhanh và có lời giải thích.
//
// shortcut: it is armed after the file's own top level has run, so a file whose tests all finish within one
// turn of the event loop is never watched; no file that starts an app is like that.
// VI: shortcut: nó được gài sau khi phần đầu file của chính file test đã chạy, nên file mà mọi test xong trong một vòng
// VI: lặp sự kiện thì không được canh; không file nào mở app lại như vậy.
import { after } from 'node:test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';

const OUT = process.env.FLOWIE_TEST_EVIDENCE;
const HANG_MS = Number(process.env.FLOWIE_TEST_HANG_MS ?? 20_000);

if (OUT) {
   // Registered after the file's own hooks, which quit its app and stop its daemon, so that those run first.
   // VI: Đăng ký sau các hook của chính file, thứ thoát app và dừng daemon của nó, để chúng chạy trước.
   setImmediate(() =>
      after(() => {
         setTimeout(() => {
            const held = (process._getActiveHandles?.() ?? [])
               .map((handle) => (handle.pid ? `${handle.constructor.name}(${basename(handle.spawnfile ?? '?')}, pid ${handle.pid})` : handle.constructor.name))
               .filter((name) => name !== 'WriteStream' && name !== 'Timeout');
            const line = `${basename(process.argv[1])}: the process did not end by itself ${HANG_MS / 1000} s after its last test; it still held ${held.join(', ') || 'nothing that Node can name'}; failed and ended by the runner`;
            console.log(`[hang] ${line}`);
            try {
               mkdirSync(OUT, { recursive: true });
               appendFileSync(join(OUT, 'hangs.log'), `${line}\n`);
            } finally {
               process.exit(1);
            }
         }, HANG_MS).unref();
      })
   );
}

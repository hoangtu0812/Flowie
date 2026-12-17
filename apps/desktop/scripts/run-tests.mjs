// Runs the desktop tests (`pnpm test`): every test/*.test.mjs, or the files named on the command line.
// A file with a failing test runs once more, alone. A file that passes the second time leaves the run green
// but is named in the run's summary as flaky; a file that fails twice fails the run. No test is skipped or
// turned off to get a green run.
// VI: Chạy test desktop (`pnpm test`): mọi test/*.test.mjs, hoặc các file ghi trên dòng lệnh. File có test hỏng
// VI: được chạy lại một lần, riêng một mình. File đạt ở lần hai thì lượt chạy vẫn đạt nhưng được nêu tên là chập
// VI: chờn trong phần tóm tắt của run; file hỏng cả hai lần thì lượt chạy hỏng. Không test nào bị bỏ hay tắt để
// VI: có lượt chạy đạt.
//
// This is a script and not `node --test --test-rerun-failures` because Node 22, which CI uses, has no such
// flag; `run()` and its `execArgv` option (Node 22.13 and later) are all it needs.
// VI: Đây là script chứ không phải `node --test --test-rerun-failures` vì Node 22, bản CI dùng, không có cờ đó;
// VI: chỉ cần `run()` và tuỳ chọn `execArgv` của nó (Node 22.13 trở lên).
//
// FLOWIE_TEST_CONCURRENCY: how many files run at once (default below).
// FLOWIE_TEST_EVIDENCE: where a failed test's screenshots and logs go (default apps/desktop/test-evidence).
// FLOWIE_TEST_RERUN=0: do not run failed files again, to measure how often a file fails on its own.
// GITHUB_STEP_SUMMARY: when set, the summary is appended to that file too.
// VI: FLOWIE_TEST_CONCURRENCY: số file chạy cùng lúc (mặc định ở dưới). FLOWIE_TEST_EVIDENCE: nơi đặt ảnh và log
// VI: của test hỏng (mặc định apps/desktop/test-evidence). GITHUB_STEP_SUMMARY: nếu có, phần tóm tắt cũng được
// VI: ghi thêm vào file đó. FLOWIE_TEST_RERUN=0: không chạy lại file hỏng, để đo file hỏng bao nhiêu lần tự nó.
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { finished } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

const root = fileURLToPath(new URL('..', import.meta.url));
const tests = join(root, 'test');
const evidence = process.env.FLOWIE_TEST_EVIDENCE ?? join(root, 'test-evidence');
process.env.FLOWIE_TEST_EVIDENCE = evidence;
const CONCURRENCY = Number(process.env.FLOWIE_TEST_CONCURRENCY ?? 3);
const files = process.argv.length > 2
   ? process.argv.slice(2)
   : readdirSync(tests).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => join(tests, name));

// Runs `files` with `concurrency` at a time and returns which of them had a failing test, with the names.
// VI: Chạy `files` với `concurrency` file một lúc, trả về file nào có test hỏng, kèm tên test.
async function pass(list, concurrency) {
   const failed = new Map();
   const stream = run({
      files: list,
      concurrency,
      timeout: 300_000,
      // Only the test processes get the evidence module: Electron, which the tests start, must not.
      // VI: Chỉ tiến trình test nhận module bằng chứng: Electron, do test mở, thì không.
      execArgv: ['--import', pathToFileURL(join(tests, 'evidence.mjs')).href, '--import', pathToFileURL(join(tests, 'hang-watch.mjs')).href],
   });
   stream.on('test:fail', (event) => {
      // A failure that names no file cannot be re-run on its own, so it counts against every file in the pass.
      // VI: Lỗi không nêu file thì không chạy lại riêng được, nên tính cho mọi file của lượt chạy.
      for (const file of event.file ? [event.file] : list) {
         const names = failed.get(file) ?? new Set();
         if (event.details?.type === 'test') names.add(event.name);
         failed.set(file, names);
      }
   });
   const report = stream.compose(spec);
   report.pipe(process.stdout);
   await finished(report);
   return failed;
}

const name = (file) => relative(root, file).replaceAll('\\', '/');
const started = Date.now();
rmSync(evidence, { recursive: true, force: true });
const first = await pass(files, CONCURRENCY);
const second = first.size && process.env.FLOWIE_TEST_RERUN !== '0' ? await pass([...first.keys()], 1) : new Map();
// Without a rerun every first failure is final. VI: Không chạy lại thì mọi lỗi lần đầu là lỗi cuối.
const rerun = process.env.FLOWIE_TEST_RERUN !== '0';
const flaky = rerun ? [...first].filter(([file]) => !second.has(file)) : [];
const broken = rerun ? [...second] : [...first];

const lines = [
   '## Desktop tests',
   '',
   `${files.length} files, ${CONCURRENCY} at a time, ${Math.round((Date.now() - started) / 1000)} s. ` +
      `Files run again: ${rerun ? first.size : 'rerun off'}. Flaky (failed, then passed): ${flaky.length}. Failed for good: ${broken.length}.`,
];
const list = (title, entries) => {
   if (!entries.length) return;
   lines.push('', `**${title}**`);
   for (const [file, names] of entries) lines.push(`- \`${name(file)}\`: ${[...names].join('; ') || '(the file itself)'}`);
};
list('Flaky: failed the first time, passed when run again', flaky);
list('Failed for good (both times, or once with the rerun off)', broken);
// What the tests left running, which test/evidence.mjs wrote down before ending it. VI: Thứ test để lại đang chạy, do test/evidence.mjs ghi lại trước khi dừng.
const leftovers = join(evidence, 'leftovers.log');
if (existsSync(leftovers)) {
   lines.push('', '**Processes still running after their tests asked the app to quit (ended by the runner)**');
   for (const line of readFileSync(leftovers, 'utf8').split('\n').filter(Boolean)) lines.push(`- ${line}`);
}
const hangs = join(evidence, 'hangs.log');
if (existsSync(hangs)) {
   lines.push('', '**Test files whose process did not end by itself after their last test (failed, ended by the runner)**');
   for (const line of readFileSync(hangs, 'utf8').split('\n').filter(Boolean)) lines.push(`- ${line}`);
}
const summary = lines.join('\n');
console.log(`\n${summary}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
for (const [file, names] of flaky) console.log(`::warning title=Flaky desktop test::${name(file)}: ${[...names].join('; ')}`);
process.exitCode = broken.length ? 1 : 0;

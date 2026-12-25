// The test runner's rerun rule (DTD-1746): a file that fails once and passes when run again keeps the run green
// and is named as flaky; a file that fails both times fails the run.
// VI: Quy tắc chạy lại của bộ chạy test (DTD-1746): file hỏng một lần rồi đạt khi chạy lại thì lượt chạy vẫn
// VI: đạt và file được nêu tên là chập chờn; file hỏng cả hai lần thì lượt chạy hỏng.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RUNNER = fileURLToPath(new URL('../scripts/run-tests.mjs', import.meta.url));
let dir;

before(async () => {
   dir = await mkdtemp(join(tmpdir(), 'flowie-runner-'));
   await writeFile(join(dir, 'ok.test.mjs'), "import { test } from 'node:test';\ntest('ok', () => {});\n");
   // Fails the first time it runs, passes after. VI: Hỏng lần chạy đầu, đạt từ lần sau.
   await writeFile(
      join(dir, 'flaky.test.mjs'),
      `import { test } from 'node:test';
import { existsSync, writeFileSync } from 'node:fs';
const seen = ${JSON.stringify(join(dir, 'seen'))};
test('flaky one', () => {
   if (!existsSync(seen)) { writeFileSync(seen, ''); throw new Error('first time'); }
});
`
   );
   // Tests that end, but leave a server open so the process never does. The wait keeps the file past the first turn
   // of the event loop, as a file that starts an app is. VI: Test xong nhưng còn mở một server nên tiến trình không bao giờ
   // VI: kết thúc. Chờ để file qua vòng lặp đầu, như file mở app.
   const hang = (body) => `import { test } from 'node:test';
import { createServer } from 'node:net';
createServer().listen(0);
test('leaves a server open', async () => { await new Promise((resolve) => setTimeout(resolve, 300)); ${body} });
`;
   await writeFile(join(dir, 'hang-pass.test.mjs'), hang(''));
   await writeFile(join(dir, 'hang-fail.test.mjs'), hang("throw new Error('failed before hanging');"));
   await writeFile(join(dir, 'broken.test.mjs'), "import { test } from 'node:test';\ntest('broken one', () => { throw new Error('always'); });\n");
});
after(() => rm(dir, { recursive: true, force: true }));

function runner(extra, ...names) {
   const summary = join(dir, 'summary.md');
   const env = { ...process.env, FLOWIE_TEST_EVIDENCE: join(dir, 'evidence'), GITHUB_STEP_SUMMARY: summary, FLOWIE_TEST_RERUN: '1', FLOWIE_TEST_PART: '', ...extra };
   // A runner started inside a test must not think it is one of that run's test files. VI: Bộ chạy mở trong test không được tưởng mình là file test của lượt đó.
   delete env.NODE_TEST_CONTEXT;
   const done = spawnSync(process.execPath, [RUNNER, ...names.map((name) => join(dir, `${name}.test.mjs`))], { env, encoding: 'utf8' });
   return { status: done.status, output: done.stdout, summary: existsSync(summary) ? readFile(summary, 'utf8') : '' };
}

test('a file that fails once and then passes keeps the run green and is named as flaky', async () => {
   await rm(join(dir, 'seen'), { force: true });
   const result = runner({}, 'ok', 'flaky');
   assert.equal(result.status, 0, result.output);
   const summary = await result.summary;
   assert.match(summary, /Flaky \(failed, then passed\): 1\. Failed for good: 0/);
   assert.match(summary, /flaky\.test\.mjs`: flaky one/);
   assert.match(result.output, /::warning title=Flaky desktop test::.*flaky\.test\.mjs/);
});

test('a file that fails both times fails the run', async () => {
   await rm(join(dir, 'seen'), { force: true });
   await rm(join(dir, 'summary.md'), { force: true });
   const result = runner({}, 'ok', 'flaky', 'broken');
   assert.equal(result.status, 1, result.output);
   const summary = await result.summary;
   assert.match(summary, /Flaky \(failed, then passed\): 1\. Failed for good: 1/);
   assert.match(summary, /broken\.test\.mjs`: broken one/);
});

test('the parts of a run hold every file once, and a part that does not exist is refused', async () => {
   await writeFile(join(dir, 'seen'), '');
   const part = (FLOWIE_TEST_PART) => runner({ FLOWIE_TEST_PART }, 'ok', 'broken', 'flaky');
   const [first, second] = [part('1/2'), part('2/2')];
   assert.match(first.output, /✔ ok[\s\S]*✔ flaky one[\s\S]*\n2 files/);
   assert.match(second.output, /✖ broken one[\s\S]*\n1 files/);
   assert.deepEqual([first.status, second.status, part('3/2').status], [0, 1, 1]);
});

test('with the rerun off a file that fails once fails the run', async () => {
   await rm(join(dir, 'seen'), { force: true });
   const result = runner({ FLOWIE_TEST_RERUN: '0' }, 'ok', 'flaky');
   assert.equal(result.status, 1, result.output);
   assert.match(await result.summary, /rerun off\. Flaky \(failed, then passed\): 0\. Failed for good: 1/);
});

test('a file that passes and then hangs fails the run quickly instead of waiting for the test timeout', async () => {
   const started = Date.now();
   const result = runner({ FLOWIE_TEST_RERUN: '0', FLOWIE_TEST_HANG_MS: '1000' }, 'hang-pass');
   assert.equal(result.status, 1, result.output);
   assert.ok(Date.now() - started < 60_000, 'ended long before the 300 s test timeout');
   assert.match(await result.summary, /did not end by itself 1 s after its last test; it still held .*Server/);
});

test('a file with a failing test that then hangs still ends with a failure code', async () => {
   const result = runner({ FLOWIE_TEST_RERUN: '0', FLOWIE_TEST_HANG_MS: '1000' }, 'hang-fail');
   assert.equal(result.status, 1, result.output);
   const summary = await result.summary;
   assert.match(summary, /Failed for good: 1/);
   assert.match(summary, /hang-fail\.test\.mjs: the process did not end by itself/);
});

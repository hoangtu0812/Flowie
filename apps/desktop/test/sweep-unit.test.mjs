// The sweeper of scripts/run-tests.mjs (test/sweep.mjs): nothing a test file started outlives the file or the runner,
// however either ends.
// VI: Phần dọn của scripts/run-tests.mjs (test/sweep.mjs): không gì file test đã mở sống lâu hơn file hay bộ chạy, dù bên nào
// VI: kết thúc bằng cách nào.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { within } from './stop-daemon.mjs';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'flowie-sweep-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const alive = (pid) => {
   try {
      return process.kill(pid, 0);
   } catch {
      return false;
   }
};
const until = async (what, check) => {
   for (const end = Date.now() + 45_000; Date.now() < end; await new Promise((done) => setTimeout(done, 100))) if (check()) return;
   assert.fail(`waited for ${what}`);
};

// A killed file is what a file over its time limit is too: the runner kills it. VI: File bị kill cũng chính là file quá giờ: bộ chạy kill nó.
for (const killed of ['the runner', 'the test file']) {
   test(`nothing is left running when ${killed} is killed`, { timeout: 120_000 }, async () => {
      const pids = join(folder, `${killed.replaceAll(' ', '-')}.json`);
      const env = { ...process.env, LEFT_PIDS: pids, FLOWIE_TEST_EVIDENCE: join(folder, 'evidence'), FLOWIE_TEST_RERUN: '0' };
      // Or Node takes the runner for a part of this file. VI: Nếu không Node coi bộ chạy là một phần của file này.
      delete env.NODE_TEST_CONTEXT;
      delete env.GITHUB_STEP_SUMMARY;
      const runner = spawn(process.execPath, [at('../scripts/run-tests.mjs'), at('./fixtures/leaves-processes.mjs')], { env, stdio: 'ignore' });
      try {
         await until('the fixture to start its processes', () => existsSync(pids));
         const { file, left, folder: temp } = JSON.parse(readFileSync(pids, 'utf8'));
         assert.ok([file, ...left].every(alive));
         if (killed === 'the runner') runner.kill('SIGKILL');
         else process.kill(file, 'SIGKILL');
         await until('every process to end', () => ![file, ...left].some(alive));
         await until('its temp folder to go', () => !existsSync(temp));
      } finally {
         runner.kill('SIGKILL');
      }
   });
}

test('a clean-up step that overruns fails with its name', async () => {
   await assert.rejects(within('deleting the test folder', 50, new Promise(() => {})), /deleting the test folder took over 0\.05 s/);
   assert.equal(await within('quick', 1000, Promise.resolve(1)), 1);
});

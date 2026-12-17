// What keeps talking to agy safe, with no app and no window: a line on an agent's output that is valid JSON
// but no message (null, a number, an array) is skipped and the answer after it still arrives, and an
// `agy usage` that hangs is stopped after its limit together with the process it started.
// VI: Những gì giữ việc nói chuyện với agy an toàn, không cần app hay cửa sổ: dòng trên đầu ra của agent là JSON hợp lệ
// VI: nhưng không phải tin nhắn (null, số, mảng) bị bỏ qua và câu trả lời sau nó vẫn tới, và một `agy usage` bị treo
// VI: được dừng sau thời hạn cùng với tiến trình nó đã mở.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
const { Connection } = require('../dist/ai/jsonrpc.js');
const { readAntigravityUsage } = require('../dist/ai/chat-antigravity.js');

const root = mkdtempSync(join(tmpdir(), 'flowie-agy-unit-'));
after(() => rmSync(root, { recursive: true, force: true }));

test('a JSON line that is no message is skipped, and the answer after it still arrives', async () => {
   const child = { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough() };
   const heard = [];
   const connection = new Connection(child, (method) => heard.push(method), () => {}, true);
   const answer = connection.request('session/new', {}, 5000);
   child.stdout.write('null\n42\n"text"\n[1,2]\n{broken\n{"method":"session/update","params":null}\n');
   child.stdout.write('{"jsonrpc":"2.0","id":1,"result":{"sessionId":"s1"}}\n');
   assert.deepEqual(await answer, { sessionId: 's1' });
   assert.deepEqual(heard, ['session/update']);
});

const alive = (pid) => {
   try {
      process.kill(pid, 0);
      return true;
   } catch {
      return false;
   }
};

test('an agy usage that hangs is stopped after its limit, with the process it started', async () => {
   const pids = join(root, 'pids');
   process.env.FLOWIE_AGY_PATH = fileURLToPath(new URL('fixtures/hang-agy.mjs', import.meta.url));
   process.env.HANG_PIDS = pids;
   await assert.rejects(readAntigravityUsage(3000), /did not answer in time/);
   const [agy, started] = readFileSync(pids, 'utf8').trim().split(' ').map(Number);
   assert.ok(agy && started);
   await until('both processes gone', () => !alive(agy) && !alive(started), 15_000);
});

// A session daemon that has decided to leave takes no more work: once its daemon.json is gone, its old pipe neither
// welcomes a client nor opens a chat, even while it still waits for its agents' trees to stop. Otherwise an app that
// starts a new daemon at that moment would have two daemons serving one profile (review 6408855434).
// VI: Daemon phiên đã quyết định rời đi thì không nhận thêm việc: khi daemon.json đã mất, pipe cũ của nó không chào
// VI: client nào và không mở chat nào, kể cả khi nó còn chờ cây của các agent dừng. Nếu không, app mở daemon mới đúng
// VI: lúc đó sẽ có hai daemon cùng phục vụ một profile (review 6408855434).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stopDaemon } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
const ELECTRON = require('electron');
const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE_CODEX = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
const home = realpathSync(mkdtempSync(join(tmpdir(), 'flowie-shutdown-')));
let daemon;
after(async () => {
   stopDaemon(home);
   if (daemon && daemon.exitCode === null && daemon.signalCode === null) {
      daemon.kill();
      await new Promise((done) => daemon.once('exit', done));
   }
   rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// One connection to the daemon as the app: `call` resolves with the answer, or rejects with the daemon's error, a
// refused connection or a pipe closed before answering.
// VI: Một kết nối tới daemon với vai trò app: `call` trả về câu trả lời, hoặc từ chối với lỗi của daemon, kết nối bị
// VI: từ chối hay pipe đóng trước khi trả lời.
function link(pipe, key) {
   const socket = connect(pipe);
   const waiting = new Map();
   let next = 1;
   let rest = '';
   const fail = (error) => {
      for (const [, wait] of waiting) wait.reject(error);
      waiting.clear();
   };
   const welcomed = new Promise((resolve, reject) => {
      socket.setEncoding('utf8');
      socket.on('error', (error) => (reject(error), fail(error)));
      socket.on('close', () => (reject(new Error('closed')), fail(new Error('closed'))));
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token: key })}\n`));
      socket.on('data', (chunk) => {
         rest += chunk;
         for (let end; (end = rest.indexOf('\n')) >= 0; ) {
            const message = JSON.parse(rest.slice(0, end));
            rest = rest.slice(end + 1);
            if (message.type === 'welcome') resolve();
            const wait = waiting.get(message.id);
            if (message.type === 'result' && wait) (waiting.delete(message.id), wait.resolve(message.value));
            if (message.type === 'error' && wait) (waiting.delete(message.id), wait.reject(new Error(message.error.message)));
         }
      });
   });
   welcomed.catch(() => {});
   return {
      welcomed,
      socket,
      call: async (method, ...args) => {
         await welcomed;
         const id = next++;
         return new Promise((resolve, reject) => {
            waiting.set(id, { resolve, reject });
            socket.write(`${JSON.stringify({ type: 'call', id, method, args })}\n`);
         });
      },
   };
}

test('a daemon that is leaving takes no more work on its old pipe', async () => {
   const key = randomBytes(32).toString('hex');
   daemon = spawn(ELECTRON, [APP, `--flowie-daemon=${home}`, `--user-data-dir=${join(home, 'daemon')}`], {
      env: { ...process.env, FLOWIE_DAEMON_KEY: key, FLOWIE_CODEX_PATH: FAKE_CODEX, FAKE_CODEX_LOG: join(home, 'codex.log') },
      stdio: 'ignore',
      windowsHide: true,
   });
   const file = join(home, 'daemon.json');
   await until('daemon.json', () => existsSync(file));
   const { pipe } = JSON.parse(readFileSync(file, 'utf8'));
   const app = link(pipe, key);
   // Six Codex chats, so leaving has agent trees to stop. VI: Sáu chat Codex, để việc rời đi có cây agent cần dừng.
   const ids = Array.from({ length: 6 }, () => randomUUID());
   for (const id of ids) await app.call('chat.open', id, 'work', 'codex', home);
   for (const id of ids) await app.call('chat.message', id, 'hello', []);
   void app.call('quit').catch(() => {});
   await until('daemon.json removed', () => !existsSync(file), 15_000, 10);
   // A client arriving now, as an app that found no daemon.json and started anew would, gets no work done here.
   // VI: Client tới lúc này, như app không thấy daemon.json và mở mới, không được làm việc gì ở đây.
   const late = link(pipe, key);
   await assert.rejects(late.call('chat.open', randomUUID(), 'work', 'codex', home));
   late.socket.destroy();
   await until('the daemon gone', () => daemon.exitCode !== null || daemon.signalCode !== null, 15_000);
});

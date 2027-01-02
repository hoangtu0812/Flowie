// A session daemon that has decided to leave takes no more work: once its daemon.json is gone, its old pipe neither
// welcomes a client nor opens a chat, even while it still waits for its agents' trees to stop. Otherwise an app that
// starts a new daemon at that moment would have two daemons serving one profile (review 6408855434).
// VI: Daemon phiên đã quyết định rời đi thì không nhận thêm việc: khi daemon.json đã mất, pipe cũ của nó không chào
// VI: client nào và không mở chat nào, kể cả khi nó còn chờ cây của các agent dừng. Nếu không, app mở daemon mới đúng
// VI: lúc đó sẽ có hai daemon cùng phục vụ một profile (review 6408855434).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { freePort } from './free-port.mjs';
import { phone } from './phone.mjs';
import { stopDaemon } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
const ELECTRON = require('electron');
const { decodeOffer } = require('../dist/mobile/protocol.js');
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
   const heard = [];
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
            heard.push(message);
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
      heard,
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

// A real daemon on the profile, with the port its phones would use. VI: Một daemon thật trên profile, kèm cổng điện thoại sẽ dùng.
const start = (key, env = {}) =>
   spawn(ELECTRON, [APP, `--flowie-daemon=${home}`, `--user-data-dir=${join(home, 'daemon')}`], {
      env: { ...process.env, FLOWIE_DAEMON_KEY: key, FLOWIE_CODEX_PATH: FAKE_CODEX, FAKE_CODEX_LOG: join(home, 'codex.log'), ...env },
      stdio: 'ignore',
      windowsHide: true,
   });
const over = (child) => child.exitCode !== null || child.signalCode !== null;

test('a second daemon leaves a new profile alone, and the one after the first is gone keeps its phone key', async () => {
   const key = randomBytes(32).toString('hex');
   const env = { FLOWIE_MOBILE_PORT: String(await freePort()) };
   const file = join(home, 'daemon.json');
   daemon = start(key, env);
   await until('daemon.json', () => existsSync(file));
   const first = link(JSON.parse(readFileSync(file, 'utf8')).pipe, key);
   await first.call('mobile.enable', true);
   const keyOf = async (one) => decodeOffer((await one.call('mobile.offer')).url).key;
   const phoneKey = await keyOf(first);
   const second = start(key, env);
   await until('the second gives up', () => over(second), 15_000);
   assert.equal(second.exitCode, 1);
   assert.equal(await keyOf(first), phoneKey, 'the first goes on');
   void first.call('quit').catch(() => {});
   await until('the first gone', () => over(daemon), 15_000);
   daemon = start(key, env);
   await until('daemon.json again', () => existsSync(file));
   const third = link(JSON.parse(readFileSync(file, 'utf8')).pipe, key);
   assert.equal((await third.call('mobile.status')).enabled, true);
   assert.equal(await keyOf(third), phoneKey);
   await third.call('mobile.enable', false);
   void third.call('quit').catch(() => {});
   await until('the third gone', () => over(daemon), 15_000);
});

// The window that would save the new place is closed, and the daemon has not opened the chat since it started (DTD-2403).
// VI: Cửa sổ, nơi sẽ lưu chỗ mới, đang đóng, và daemon chưa mở chat đó kể từ khi khởi động (DTD-2403).
test('without a window a phone finds a chat that moved where it works now', async () => {
   const key = randomBytes(32).toString('hex');
   const port = await freePort();
   const file = join(home, 'daemon.json');
   const [main, own] = ['shop', 'shop-own'].map((name) => (mkdirSync(join(home, name)), `r::${join(home, name)}`));
   const chatId = randomUUID();
   mkdirSync(join(home, 'ai-chats'), { recursive: true });
   writeFileSync(join(home, 'ai-chats', `${chatId}.json`), JSON.stringify({ chatId, worktreeId: own, agent: 'claude', records: [] }));
   writeFileSync(join(home, 'ai-workspace.json'), JSON.stringify({ schemaVersion: 1, repos: [{ id: 'r', path: join(home, 'shop'), displayName: 'Shop', kind: 'git' }], session: { tabsByWorktree: { [main]: [{ id: 'tab', chatId, contentType: 'chat', label: 'Moved' }] } } }));
   daemon = start(key, { FLOWIE_MOBILE_PORT: String(port) });
   await until('daemon.json', () => existsSync(file));
   const app = link(JSON.parse(readFileSync(file, 'utf8')).pipe, key);
   await app.call('mobile.enable', true);
   const mine = await phone(port, decodeOffer((await app.call('mobile.offer')).url));
   const { worktrees } = await mine.call('mobile.home', undefined, { desks: true, projects: true });
   assert.deepEqual(worktrees.filter(({ tabs }) => tabs.length).map(({ id }) => id), [own]);
   mine.socket.close();
   await app.call('mobile.enable', false);
   void app.call('quit').catch(() => {});
   await until('it is gone', () => over(daemon), 15_000);
   for (const name of ['ai-workspace.json', 'ai-chats']) rmSync(join(home, name), { recursive: true });
});

test('an app that reads too slowly is told to read again, and one that is gone or silent does not hold a question', async () => {
   const key = randomBytes(32).toString('hex');
   const file = join(home, 'daemon.json');
   daemon = start(key, { FLOWIE_MOST_UNREAD: '200000', FLOWIE_ASK_MS: '500' });
   await until('daemon.json', () => existsSync(file));
   const { pipe, token } = JSON.parse(readFileSync(file, 'utf8'));
   const slow = link(pipe, key);
   await slow.welcomed;
   const cli = link(pipe, token);
   const list = () => cli.call('orch.run', 'worktree.list', {}, {});
   await assert.rejects(list(), /did not answer in time/);
   assert.ok(slow.heard.some(({ type, method }) => type === 'ask' && method === 'worktree.list'));

   const busy = link(pipe, key);
   const chatId = randomUUID();
   await busy.call('chat.open', chatId, 'work', 'codex', home);
   slow.socket.pause();
   // Each publishes the chat's state, a few at a time: more at once would be more than even `busy` may leave unread.
   // VI: Mỗi lời gọi công bố trạng thái của chat, mỗi lần vài lời gọi: nhiều hơn thì vượt cả mức chưa đọc mà `busy` được phép.
   for (let turn = 0; turn < 200; turn += 1) {
      await Promise.all(Array.from({ length: 10 }, () => busy.call('chat.unqueue', chatId, 'none', false)));
   }
   slow.socket.resume();
   await until('the resync', () => slow.heard.some(({ type }) => type === 'resync'));
   const states = ({ heard }) => heard.filter(({ channel }) => channel === 'ai:chat:state').length;
   assert.ok(states(slow) < states(busy), `${states(slow)} of ${states(busy)} events`);
   const before = states(slow);
   await busy.call('chat.unqueue', chatId, 'none', false);
   await until('events again', () => states(slow) > before);
   assert.ok(!busy.heard.some(({ type }) => type === 'resync'), 'one that keeps up misses nothing');
   busy.socket.destroy();

   const asked = slow.heard.filter(({ type }) => type === 'ask').length;
   const held = assert.rejects(list(), /closed before it answered/);
   await until('the question', () => slow.heard.filter(({ type }) => type === 'ask').length > asked);
   slow.socket.destroy();
   await held;
   cli.socket.destroy();
   const last = link(pipe, key);
   void last.call('quit').catch(() => {});
   await until('the daemon gone', () => over(daemon), 15_000);
});

test('a daemon that is leaving takes no more work on its old pipe', async () => {
   const key = randomBytes(32).toString('hex');
   daemon = start(key);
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

test('a daemon that stood still longer than it waits for the app still greets whoever connected meanwhile (DTD-2473)', async () => {
   const file = join(home, 'daemon.json');
   rmSync(file, { force: true });
   // Stands still right after it says where it listens, as on a busy computer. VI: Đứng yên ngay sau khi báo nơi nó nghe, như trên máy đang bận.
   const still = join(home, 'still.cjs');
   writeFileSync(still, `const { readFileSync } = require('node:fs');
const look = setInterval(() => {
   try {
      if (JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8')).pid !== process.pid) return;
   } catch { return; }
   clearInterval(look);
   for (const end = Date.now() + 6500; Date.now() < end; );
}, 20);`);
   const key = randomBytes(32).toString('hex');
   daemon = start(key, { FLOWIE_MOBILE_PORT: String(await freePort()), NODE_OPTIONS: `--require "${still.replaceAll('\\', '/')}"` });
   await until('daemon.json', () => existsSync(file));
   await new Promise((next) => setTimeout(next, 500));
   const asked = Date.now();
   const app = link(JSON.parse(readFileSync(file, 'utf8')).pipe, key);
   await app.welcomed;
   assert.ok(Date.now() - asked > 3000, 'it stood still');
   assert.ok(Array.isArray(await app.call('pm.rooms')));
   // With nobody there it still leaves by itself. VI: Không còn ai thì nó vẫn tự rời đi.
   app.socket.destroy();
   await until('it leaves', () => over(daemon), 15_000);
});

// One that stays without listening keeps daemon.lock, and no app gets a daemon until a person ends it.
// VI: Daemon ở lại mà không nghe vẫn giữ daemon.lock, và không app nào có daemon cho tới khi có người kết thúc nó.
test('a daemon that cannot start, or cannot write as it leaves, still ends', async () => {
   const key = randomBytes(32).toString('hex');
   const file = join(home, 'daemon.json');
   mkdirSync(join(file, 'in-the-way'), { recursive: true });
   daemon = start(key);
   await until('the daemon that cannot write daemon.json gone', () => over(daemon), 15_000);
   assert.equal(daemon.exitCode, 1);
   rmSync(file, { recursive: true });

   daemon = start(key);
   await until('daemon.json', () => existsSync(file));
   const app = link(JSON.parse(readFileSync(file, 'utf8')).pipe, key);
   await app.welcomed;
   // A chat whose words are still to be written. VI: Một chat còn chữ chưa ghi xuống.
   const id = randomUUID();
   await app.call('chat.open', id, 'work', 'codex', home);
   rmSync(join(home, 'ai-chats'), { recursive: true, force: true });
   writeFileSync(join(home, 'ai-chats'), 'in the way');
   void app.call('chat.message', id, 'hello', []).catch(() => {});
   void app.call('quit').catch(() => {});
   await until('the daemon that cannot write its chats gone', () => over(daemon), 15_000);
   assert.equal(existsSync(file), false);
});

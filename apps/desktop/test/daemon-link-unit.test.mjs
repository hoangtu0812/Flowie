// One daemon for each profile, and the app's link to it (DTD-1786), without the app: the lock is taken over only from a
// process proven gone, and the real link talks to a stand-in daemon that misbehaves on request.
// VI: Mỗi profile một daemon, và kết nối của app tới nó (DTD-1786), không cần app: khoá chỉ bị lấy lại từ tiến trình đã được
// VI: chứng minh là không còn, và kết nối thật nói chuyện với một daemon giả biết làm sai theo yêu cầu.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { until } from './wait.mjs';

const FAKE = fileURLToPath(new URL('fixtures/fake-daemon.mjs', import.meta.url));
const require = createRequire(import.meta.url);
let folder;
let files;
let Daemon;
let profile;
let made = 0;
const pids = new Set();

before(async () => {
   // Short: a Unix socket's path may hold about 100 characters. VI: Ngắn: đường dẫn Unix socket chỉ chứa khoảng 100 ký tự.
   folder = await realpath(await mkdtemp(join(tmpdir(), 'fl-')));
   process.env.FLOWIE_DAEMON_SILENT_MS = '600';
   const electron = join(folder, 'electron.cjs');
   writeFileSync(
      electron,
      `exports.app = { getPath: () => globalThis.profile, getVersion: () => '1.0.0', getAppPath: () => ${JSON.stringify(FAKE)}, isPackaged: false };
       exports.safeStorage = { isEncryptionAvailable: () => false };`
   );
   const bundle = async (entry) => {
      const outfile = join(folder, `${entry}.cjs`);
      await build({
         entryPoints: [`src/${entry}.ts`],
         bundle: true,
         format: 'cjs',
         platform: 'node',
         outfile,
         logLevel: 'silent',
         alias: { electron },
      });
      return require(outfile);
   };
   files = await bundle('daemon-file');
   ({ Daemon } = await bundle('daemon-link'));
});
after(async () => {
   for (const pid of pids) {
      try {
         process.kill(pid, 'SIGKILL');
      } catch {}
   }
   await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// A new profile and what its daemons are to be. VI: Một profile mới và daemon của nó sẽ như thế nào.
function fresh(as = {}) {
   profile = join(folder, String(++made));
   mkdirSync(profile);
   globalThis.profile = profile;
   play(as);
   return profile;
}
const play = (as) => {
   process.env.FAKE_DAEMON = join(profile, 'fake.json');
   writeFileSync(
      process.env.FAKE_DAEMON,
      JSON.stringify({ version: '1.0.0', protocol: 2, state: { ptys: [], working: 0 }, ...as })
   );
};
const heard = () => {
   if (!existsSync(join(profile, 'fake.json.log'))) return [];
   const lines = readFileSync(join(profile, 'fake.json.log'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
   for (const { pid } of lines) pids.add(pid);
   return lines;
};
function link() {
   const events = [];
   const daemon = new Daemon((channel, values, order) =>
      events.push([channel, values, order?.seq])
   );
   return {
      daemon,
      events,
      resyncs: () =>
         events.filter(([channel]) => channel === 'ai:resync').map(([, [relinked]]) => relinked),
   };
}
const lock = () => join(profile, 'daemon.lock');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('one process takes a profile, also when many try to take over the lock of a dead one', async () => {
   fresh();
   assert.equal(await files.holderOf(profile), undefined);
   assert.equal(await files.claim(profile), true);
   assert.equal(await files.holderOf(profile), process.pid);
   assert.equal(await files.claim(profile), false, 'a live holder keeps it');

   const { pid } = spawnSync(process.execPath, ['-e', '']);
   for (let round = 0; round < 10; round += 1) {
      writeFileSync(lock(), JSON.stringify({ pid, at: Date.now(), nonce: `dead-${round}` }));
      const claims = await Promise.all(Array.from({ length: 6 }, () => files.claim(profile)));
      assert.equal(claims.filter(Boolean).length, 1);
      assert.equal(await files.holderOf(profile), process.pid);
   }
   assert.deepEqual(
      readdirSync(profile).filter((name) => name.startsWith('daemon.lock')),
      ['daemon.lock']
   );

   // Left half written by a crash. VI: Bị ghi dở vì sập.
   writeFileSync(lock(), '{"pid":');
   assert.equal(await files.claim(profile), true);
});

test(
   'a pid that went to another process does not hold the lock',
   { skip: process.platform === 'linux' },
   async () => {
      fresh();
      // Running, but younger than the lock. VI: Đang chạy, nhưng trẻ hơn khoá.
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
      writeFileSync(
         lock(),
         JSON.stringify({ pid: child.pid, at: Date.now() - 60_000, nonce: 'x' })
      );
      assert.equal(await files.holderOf(profile), undefined);
      writeFileSync(lock(), JSON.stringify({ pid: child.pid, at: Date.now(), nonce: 'x' }));
      assert.equal(await files.holderOf(profile), child.pid);
      child.kill('SIGKILL');
      await once(child, 'exit');
      assert.equal(await files.holderOf(profile), undefined);
   }
);

test(
   'a Unix socket somebody answers on is never removed',
   { skip: process.platform === 'win32' },
   async () => {
      fresh();
      const path = join(profile, 'daemon.sock');
      assert.equal(await files.clearSocket(path), true, 'none there');
      const server = createServer().listen(path);
      await once(server, 'listening');
      assert.equal(await files.clearSocket(path), false);
      assert.ok(existsSync(path));
      server.close();
      // What a killed daemon leaves behind. VI: Thứ daemon bị kill để lại.
      const child = spawn(process.execPath, [
         '-e',
         `require('net').createServer().listen(${JSON.stringify(path)}, () => console.log('up'))`,
      ]);
      await once(child.stdout, 'data');
      child.kill('SIGKILL');
      await once(child, 'exit');
      assert.ok(existsSync(path));
      assert.equal(await files.clearSocket(path), true);
      assert.equal(existsSync(path), false);
   }
);

test('a missing event, a resync and another link each tell the pane to read again; a broken line does not break the link', async () => {
   fresh();
   const { daemon, events, resyncs } = link();
   const event = (seq) =>
      JSON.stringify({ type: 'event', channel: 'x', values: [seq], order: { epoch: 'e', seq } });
   await daemon.call('burst', event(1), event(2), event(3));
   assert.deepEqual(resyncs(), []);
   await daemon.call('burst', '{broken', event(5), event(6));
   assert.deepEqual(resyncs(), [false], 'one gap, told once');
   await daemon.call('burst', JSON.stringify({ type: 'resync' }), event(9));
   assert.deepEqual(resyncs(), [false, false], 'the gap a resync explains is not told again');
   assert.deepEqual(
      events.filter(([channel]) => channel === 'x').map(([, [seq]]) => seq),
      [1, 2, 3, 5, 6, 9]
   );

   await assert.rejects(daemon.call('drop'), /stopped/);
   await daemon.call('burst');
   assert.deepEqual(resyncs(), [false, false, true]);
   assert.equal(heard().filter(({ started }) => started).length, 1, 'the same daemon');
   await daemon.quit();
});

test('chats open in this app are opened again before anything else after another link', async () => {
   fresh();
   const { daemon } = link();
   for (const id of ['a', 'b']) await daemon.call('chat.open', id, 'wt', 'claude', '/wt');
   await daemon.call('chat.close', 'b');
   await assert.rejects(daemon.call('drop'), /stopped/);
   const from = heard().length;
   await daemon.call('chat.message', 'a', 'hi');
   assert.deepEqual(
      heard()
         .slice(from)
         .map(({ method, args }) => [method, args?.[0]]),
      [
         ['hello', undefined],
         ['chat.open', 'a'],
         ['chat.message', 'a'],
      ]
   );
   await daemon.quit();
});

test('a long call to a live daemon is waited for; a daemon that says nothing fails it', async () => {
   fresh();
   const { daemon } = link();
   assert.equal(await daemon.call('slow', 1800), 'done');
   assert.ok(heard().some(({ method }) => method === 'ping'));
   const started = Date.now();
   await assert.rejects(daemon.call('mute'), /stopped/);
   assert.ok(Date.now() - started < 5000);
   daemon.disconnect();
});

test('a new daemon starts only once the old process is gone', async () => {
   for (const lockless of [false, true]) {
      fresh({ version: '0.9.0', leaveMs: 1500, lockless });
      // An idle daemon of another version, already running. VI: Daemon phiên bản khác đang rảnh, đã chạy sẵn.
      spawn(process.execPath, [FAKE, `--flowie-daemon=${profile}`], { stdio: 'ignore' });
      await until('the old daemon', async () => existsSync(join(profile, 'daemon.json')));
      play({});
      const { daemon } = link();
      await daemon.ready();
      const [first, second] = heard().filter(({ started }) => started);
      const ended = heard().find((line) => line.ended && line.pid === first.pid);
      assert.ok(ended, 'the old one ended');
      assert.ok(second.at >= ended.at, 'the new one came after');
      await daemon.quit();
   }
});

test('a busy daemon of another protocol is left alone, and "Stop all and quit" still reaches it', async () => {
   fresh({ protocol: 3, state: { ptys: [], working: 1 } });
   spawn(process.execPath, [FAKE, `--flowie-daemon=${profile}`], { stdio: 'ignore' });
   await until('the daemon', async () => existsSync(join(profile, 'daemon.json')));
   const { daemon } = link();
   await assert.rejects(daemon.ready(), /Another version of Flowie still runs/);
   await assert.rejects(daemon.call('pty.agents'), /Another version of Flowie still runs/);
   assert.equal(daemon.state.working, 1, 'the quit dialog counts its work');
   assert.ok(!heard().some(({ quitting }) => quitting));
   await daemon.quit();
   assert.ok(heard().some(({ quitting }) => quitting));
   assert.equal(heard().filter(({ started }) => started).length, 1);
});

test('a running daemon that does not answer is not doubled', async () => {
   fresh();
   const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
   await sleep(50);
   writeFileSync(lock(), JSON.stringify({ pid: child.pid, at: Date.now(), nonce: 'x' }));
   const { daemon } = link();
   await assert.rejects(
      daemon.ready(),
      new RegExp(`process ${child.pid}\\) still runs but does not answer`)
   );
   assert.equal(heard().length, 0);
   child.kill('SIGKILL');
   await once(child, 'exit');
   await daemon.ready();
   assert.equal(heard().filter(({ started }) => started).length, 1);
   await daemon.quit();
});

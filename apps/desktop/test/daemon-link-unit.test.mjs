// One daemon for each profile, and the app's link to it (DTD-1786), without the app: the lock is taken over only from a
// process proven gone, and the real link talks to a stand-in daemon that misbehaves on request.
// VI: Mỗi profile một daemon, và kết nối của app tới nó (DTD-1786), không cần app: khoá chỉ bị lấy lại từ tiến trình đã được
// VI: chứng minh là không còn, và kết nối thật nói chuyện với một daemon giả biết làm sai theo yêu cầu.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
import { killTree } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const exists = (pid) => {
   try {
      return process.kill(pid, 0);
   } catch {
      return false;
   }
};
const FAKE = fileURLToPath(new URL('fixtures/fake-daemon.mjs', import.meta.url));
const require = createRequire(import.meta.url);
let folder;
let files;
let Daemon, chatsOf, callsOf;
let profile;
let made = 0;
// A pretend Keychain, which answers at once unless a test makes it wait or refuse.
// VI: Keychain giả, trả lời ngay trừ khi test bắt nó chờ hoặc từ chối.
let allowed = () => Promise.resolve();
globalThis.keychain = {
   encryptStringAsync: async (text) => (await allowed(), Buffer.from(`sealed:${text}`)),
   decryptStringAsync: async (raw) => (await allowed(), { result: raw.toString().slice(7) }),
};
const pids = new Map();

before(async () => {
   // Short: a Unix socket's path may hold about 100 characters. VI: Ngắn: đường dẫn Unix socket chỉ chứa khoảng 100 ký tự.
   folder = await realpath(await mkdtemp(join(tmpdir(), 'fl-')));
   process.env.FLOWIE_DAEMON_SILENT_MS = '600';
   process.env.FLOWIE_DAEMON_START_MS = '1500';
   process.env.FLOWIE_DAEMON_AGAIN_MS = '6000';
   const electron = join(folder, 'electron.cjs');
   writeFileSync(
      electron,
      `exports.app = { getPath: () => globalThis.profile, getVersion: () => '1.0.0', getAppPath: () => ${JSON.stringify(FAKE)}, isPackaged: false };
       exports.safeStorage = globalThis.keychain;`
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
   ({ Daemon, chatsOf, callsOf } = await bundle('daemon-link'));
});
after(async () => {
   // By now most have ended and another program may have their number: only one still started for its profile is stopped.
   // VI: Tới lúc này phần lớn đã kết thúc và chương trình khác có thể mang số của chúng: chỉ dừng tiến trình vẫn là của profile đó.
   for (const [pid, of] of pids) if (exists(pid)) killTree(pid, of);
   await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// A new profile and what its daemons are to be. VI: Một profile mới và daemon của nó sẽ như thế nào.
function fresh(as = {}) {
   profile = join(folder, String(++made));
   mkdirSync(profile);
   globalThis.profile = profile;
   allowed = () => Promise.resolve();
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
   for (const { pid } of lines) pids.set(pid, profile);
   return lines;
};
function link() {
   const events = [];
   const asked = [];
   const daemon = new Daemon(
      (channel, values, order) => events.push([channel, values, order?.seq]),
      undefined,
      (state) => asked.push(state)
   );
   return {
      daemon,
      events,
      asked,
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

   for (let round = 0; round < 10; round += 1) {
      // No system gives out a pid this high; one of a process that did end soon goes to another, which may count as the holder.
      // VI: Không hệ thống nào cấp pid cao như vậy; pid của một tiến trình đã kết thúc thật sớm về tay tiến trình khác, có thể bị coi là đang giữ khoá.
      writeFileSync(lock(), JSON.stringify({ pid: 0x7ffffffc, at: Date.now(), nonce: `dead-${round}` }));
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

test('a daemon that ends by itself is told of once, without a call; the same one, or one that had nothing to lose, is not', async (t) => {
   const busy = { state: { ptys: [{ id: 'p', worktreeId: 'w', paneKey: 'k', alive: true }], working: 1 } };
   fresh(busy);
   const { daemon, events, resyncs } = link();
   const told = () => events.filter(([channel]) => channel === 'ai:sessions-gone').map(([, values]) => values);
   const starts = () => heard().filter(({ started }) => started);
   await daemon.ready();
   await assert.rejects(daemon.call('drop'), /stopped/);
   await until('linked again', () => resyncs().length === 1);
   assert.deepEqual(told(), [], 'the same daemon still has everything');
   await daemon.quit();
   assert.deepEqual(told(), [], 'the person stopped them');

   fresh(busy);
   const second = link();
   const toldNow = () => second.events.filter(([channel]) => channel === 'ai:sessions-gone').map(([, values]) => values);
   await second.daemon.ready();
   process.kill(starts()[0].pid, 'SIGKILL');
   await until('told', () => second.resyncs().length === 1);
   assert.deepEqual(toldNow(), [[]]);
   assert.ok(second.events.findIndex(([channel]) => channel === 'ai:sessions-gone') < second.events.findIndex(([channel]) => channel === 'ai:resync'), 'before the pane reads again');
   // Again too soon: said at once, and started when the time is over. VI: Lại chết quá sớm: báo ngay, và mở lại khi hết thời gian chờ.
   process.kill(starts()[1].pid, 'SIGKILL');
   await until('told of the second', () => toldNow().length === 2);
   assert.match(toldNow()[1][0].en, /twice within a minute/);
   assert.equal(starts().length, 2);
   // By the clock the time is not quite over when the timer fires, as happens by a millisecond. VI: Theo đồng hồ thì vẫn chưa hết giờ khi bộ hẹn giờ nổ, như vẫn xảy ra với một mili giây.
   const clock = Date.now;
   t.mock.method(Date, 'now', () => clock() - 50);
   await until('started by itself', () => second.resyncs().length === 2, 15_000);
   assert.deepEqual(toldNow()[2], []);
   // And once more: only the next call starts one. VI: Thêm lần nữa: chỉ lời gọi kế tiếp mới mở.
   process.kill(starts()[2].pid, 'SIGKILL');
   await until('told of the third', () => toldNow().length === 4);
   assert.match(toldNow()[3][0].en, /keep stopping/);
   await sleep(7000);
   assert.equal(starts().length, 3);
   await second.daemon.ready();
   assert.equal(starts().length, 4);
   await second.daemon.quit();

   fresh();
   const idle = link();
   await idle.daemon.ready();
   process.kill(starts()[0].pid, 'SIGKILL');
   await until('a new one', () => idle.resyncs().length === 1);
   assert.equal(idle.events.filter(([channel]) => channel === 'ai:sessions-gone').length, 0);
   await idle.daemon.quit();

   fresh({ ...busy, ends: 0 });
   const broken = link();
   await broken.daemon.ready();
   play({ ...busy, ends: 9 });
   process.kill(starts()[0].pid, 'SIGKILL');
   await until('the failure', () => broken.events.some(([channel]) => channel === 'ai:sessions-gone'), 15_000);
   assert.match(broken.events.find(([channel]) => channel === 'ai:sessions-gone')[1][0].en, /did not start/);
   broken.daemon.disconnect();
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

test('a daemon that starts slowly is waited for while its process runs; one that never listens is given up', async () => {
   fresh({ lateMs: 3000 });
   const slow = link();
   await slow.daemon.ready();
   assert.equal(heard().filter(({ started }) => started).length, 1, 'no second one');
   await slow.daemon.quit();

   fresh({ lateMs: 60_000 });
   await assert.rejects(link().daemon.ready(), /did not start/);
   heard();
});

test('a daemon that ends before it answers is started again; after three it says with which code', async () => {
   fresh({ ends: 2 });
   const third = link();
   await third.daemon.ready();
   assert.equal(heard().filter(({ started }) => started).length, 3);
   assert.match(readFileSync(join(profile, 'crashes.log'), 'utf8'), /ended before it answered, code 7/);
   await third.daemon.quit();

   fresh({ ends: 3 });
   const { daemon } = link();
   await assert.rejects(daemon.ready(), /did not start\. Its process ended by itself 3 times \(code 7\)/);
   // The next call, as "Try again" makes, starts once more. VI: Lời gọi sau, như của "Thử lại", mở thêm lần nữa.
   await daemon.ready();
   assert.equal(heard().filter(({ started }) => started).length, 4);
   await daemon.quit();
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

test('a busy daemon from before bots were taken out serves on, but gets no group chat and no new automation, which it would save wrongly', async () => {
   const TALK = '50000000-0000-4000-8000-000000000003';
   // 0.42.0 to 0.46.0 said it by another name. VI: 0.42.0 tới 0.46.0 báo điều đó bằng tên khác.
   for (const [says, passes] of [[{}, 0], [{ noBots: true }, 3], [{ ownAutomations: true }, 3]]) {
      fresh({ state: { ptys: [], working: 1, ...says }, answers: { 'chat.open': { records: [] } } });
      writeFileSync(join(profile, 'rooms.json'), JSON.stringify({ rooms: [{ id: 'team', name: 'Team', members: [], talks: [{ id: TALK, createdAt: 1, posts: [{ id: 'p', at: 1, text: 'hello' }] }] }] }));
      const { daemon } = link();
      const sent = (method) => heard().filter((one) => one.method === method).length;
      await chatsOf(daemon).open('50000000-0000-4000-8000-000000000001', 'desk', 'claude');
      assert.equal(sent('chat.open'), 1, 'an ordinary chat opens');
      const pane = callsOf(daemon);
      await pane.call('automations.update', ['a', { enabled: false }]);
      assert.equal(sent('automations.update'), 1, 'on and off mean the same to both');
      const [talk, ...automations] = await Promise.allSettled([chatsOf(daemon).open(TALK, 'desk', 'claude'), pane.call('automations.create', [{}]), pane.call('automations.update', ['a', { enabled: true, name: 'b' }]), pane.call('automations.editable', [])]);
      assert.equal(sent('chat.open') - 1 + sent('automations.create') + sent('automations.update') - 1, passes);
      assert.equal(sent('automations.editable'), 0, 'the app answers that itself');
      assert.equal(talk.status, passes ? 'fulfilled' : 'rejected');
      for (const { reason } of passes ? [] : [talk, ...automations]) assert.match(reason.en, /previous Flowie version still run/);
      if (!passes) assert.match(talk.reason.en, /Nothing in this group chat is lost/);
      await daemon.quit();
   }
});

test('a busy daemon that knows methods, events and records by their old names still works with this app', async () => {
   const CHAT = '50000000-0000-4000-8000-000000000001';
   const models = [{ agent: 'claude', models: [], effort: '' }];
   const [old, now] = ['bot', 'note'].map((kind) => ({ kind, id: 'n', event: 'automation', text: 'Report', at: 1 }));
   const user = { kind: 'user', id: 'u', text: 'hello', at: 1 };
   for (const method of ['bots.models', 'agents.models']) {
      fresh({ state: { ptys: [], working: 1, noBots: true }, answers: { [method]: models, 'chat.open': { state: { chatId: CHAT }, records: [user, old] } } });
      const { daemon, events } = link();
      assert.deepEqual(await callsOf(daemon).call('agents.models', ['claude']), models, method);
      assert.deepEqual(heard().filter((one) => one.method?.endsWith('.models')).map((one) => [one.method, one.args]), [['agents.models', ['claude']], ['bots.models', ['claude']]].slice(0, method === 'bots.models' ? 2 : 1));
      assert.deepEqual((await chatsOf(daemon).open(CHAT, 'desk', 'claude')).records, [user, now]);
      await daemon.call('burst', JSON.stringify({ type: 'event', channel: 'ai:bots:changed', values: [] }), JSON.stringify({ type: 'event', channel: 'ai:chat:record', values: [CHAT, old] }));
      assert.deepEqual(events.filter(([channel]) => /changed|record/.test(channel)).map(([channel, values]) => [channel, values]), [['ai:automations:changed', []], ['ai:chat:record', [CHAT, now]]]);
      await assert.rejects(callsOf(daemon).call('automations.nothing', []), /Unknown method/);
      await daemon.quit();
   }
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

// macOS asks before Flowie may use the Keychain, again after every update; nothing may wait for the answer (DTD-1881).
// VI: macOS hỏi trước khi Flowie được dùng Keychain, và hỏi lại sau mỗi bản cập nhật; không gì được đứng chờ câu trả lời (DTD-1881).
test('a new daemon works while the Keychain question is open, and its key is kept once it is allowed', async () => {
   fresh({ strict: true });
   const question = Promise.withResolvers();
   allowed = () => question.promise;
   const { daemon, asked } = link();
   assert.equal(await daemon.call('slow', 1200), 'done');
   assert.deepEqual(asked, ['asking']);
   assert.equal(daemon.unsaved, true);
   assert.equal(existsSync(join(profile, 'daemon-key')), false);
   question.resolve();
   await until('the key on disk', async () => existsSync(join(profile, 'daemon-key')));
   assert.equal(daemon.unsaved, false);
   assert.deepEqual(asked, ['asking', 'done']);
   assert.match(readFileSync(join(profile, 'daemon-key'), 'utf8'), /^sealed:[0-9a-f]{64}$/);
   await daemon.quit();
});

test('a refused Keychain leaves the app working and never writes the key plain', async () => {
   fresh({ strict: true });
   allowed = () => Promise.reject(new Error('Error while encrypting the text'));
   const { daemon, asked } = link();
   await daemon.call('burst');
   assert.deepEqual(asked, ['refused']);
   assert.equal(daemon.unsaved, true);
   assert.equal(existsSync(join(profile, 'daemon-key')), false);
   // A broken pipe is linked again with the key in memory. VI: Pipe đứt thì nối lại bằng khoá trong bộ nhớ.
   await assert.rejects(daemon.call('drop'), /stopped/);
   await daemon.call('burst');
   assert.equal(heard().filter(({ started }) => started).length, 1);
   await daemon.quit();
});

test('the next start waits as long as it takes for the key of a running daemon, and says so when refused', async () => {
   fresh({ strict: true });
   const first = link().daemon;
   await first.ready();
   await until('the key on disk', async () => existsSync(join(profile, 'daemon-key')));
   first.disconnect();

   allowed = () => Promise.reject(new Error('is temporarily unavailable'));
   await assert.rejects(link().daemon.ready(), /did not let Flowie read its key/);

   // Longer than the three seconds a daemon has to say hello. VI: Lâu hơn ba giây mà daemon có để chào.
   allowed = () => sleep(3500);
   const { daemon, asked } = link();
   await daemon.ready();
   assert.deepEqual(asked, ['asking', 'done']);
   assert.equal(heard().filter(({ started }) => started).length, 1, 'the same daemon');
   await daemon.quit();
});

test('an answer that comes after the old daemon left does not replace the key of the new one', async () => {
   fresh({ strict: true });
   const first = link().daemon;
   await first.ready();
   await until('the key on disk', async () => existsSync(join(profile, 'daemon-key')));
   const old = readFileSync(join(profile, 'daemon-key'), 'utf8');
   first.disconnect();
   const question = Promise.withResolvers();
   allowed = () => question.promise;
   const { daemon, asked } = link();
   const ready = daemon.ready();
   await until('the question', async () => asked.includes('asking'));
   process.kill(JSON.parse(readFileSync(join(profile, 'daemon.json'), 'utf8')).pid, 'SIGKILL');
   await ready;
   question.resolve();
   await until('the new key on disk', async () => !daemon.unsaved);
   assert.notEqual(readFileSync(join(profile, 'daemon-key'), 'utf8'), old);
   assert.equal(readFileSync(join(profile, 'daemon-key'), 'utf8'), `sealed:${daemon.key}`);
   await daemon.quit();
});

// The phone server without the app (DTD-1686): a slow phone's streams wait and it is told to read them
// again once it catches up, small events always go, and a key an older version kept plain is sealed
// while paired phones keep working.
// VI: Server điện thoại không cần app (DTD-1686): luồng dữ liệu của điện thoại chậm được tạm bỏ và điện thoại được báo
// VI: đọc lại khi theo kịp, sự kiện nhỏ luôn được gửi, và khoá bản cũ giữ dạng rõ được niêm mà điện thoại đã ghép đôi
// VI: vẫn dùng tiếp được.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os, { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { freePort } from './free-port.mjs';

// Its own port, not the one the person's own Flowie may hold. VI: Cổng riêng, không phải cổng mà Flowie của người dùng có thể đang giữ.
process.env.FLOWIE_MOBILE_PORT = String(await freePort());
process.env.FLOWIE_MOBILE_PING_MS = '150';
const require = createRequire(import.meta.url);
const { MobileServer, unplaced } = require('../dist/mobile/server.js');
const { phone } = await import('./phone.mjs');
const P = require('../dist/mobile/protocol.js');
let home;

// A pretend keychain: "sealed:" before the text. VI: Kho khoá giả: thêm "sealed:" trước chữ.
const keys = { seal: async (text) => `sealed:${text}`, open: async (sealed) => sealed.replace(/^sealed:/, '') };
const refuse = () => Promise.reject(new Error('safeStorage.decryptStringAsync is temporarily unavailable.'));
const savedFile = async () => JSON.parse(await readFile(join(home, 'mobile.json'), 'utf8'));

before(async () => {
   home = await mkdtemp(join(tmpdir(), 'flowie-mobile-unit-'));
});
after(() => rm(home, { recursive: true, force: true }));

test('a key kept plain by an older version is sealed, and stays the same key', async () => {
   const pair = P.newKeyPair();
   const plain = { enabled: false, secret: P.toBase64(pair.secret), public: P.toBase64(pair.public), devices: [{ id: 'a', name: 'Phone', key: 'k', pairedAt: 1 }] };
   await writeFile(join(home, 'mobile.json'), JSON.stringify(plain));
   await new MobileServer(home, { call: async () => null }, keys).unlock();
   const saved = JSON.parse(await readFile(join(home, 'mobile.json'), 'utf8'));
   assert.equal(saved.secret, undefined);
   assert.equal(saved.sealed, `sealed:${plain.secret}`);
   assert.equal(saved.public, plain.public);
   assert.equal(saved.devices.length, 1);
   // Read back, it opens to the same key. VI: Đọc lại thì mở ra đúng khoá cũ.
   const again = new MobileServer(home, { call: async () => null }, keys);
   await again.unlock();
   assert.equal(again.secret, plain.secret);
});

// The Keychain may ask the person, and they may say no (DTD-1881). VI: Keychain có thể hỏi người dùng, và họ có thể từ chối (DTD-1881).
test('a refused keychain pauses the phones and keeps the key and every device', async () => {
   const pair = P.newKeyPair();
   const paired = { enabled: true, sealed: `sealed:${P.toBase64(pair.secret)}`, public: P.toBase64(pair.public), devices: [{ id: 'a', name: 'Phone', key: 'k', pairedAt: 1 }, { id: 'b', name: 'Old', key: 'l', pairedAt: 1 }] };
   await writeFile(join(home, 'mobile.json'), JSON.stringify(paired));
   const server = new MobileServer(home, { call: async () => null }, { seal: refuse, open: refuse });
   assert.equal(server.status().paused, undefined, 'nothing is wrong while the question is open');
   await assert.rejects(server.offer(), /phone access is paused/);
   assert.match(server.status().paused.en, /paired phones are kept/);
   assert.equal(server.server, undefined, 'the port stays closed');
   assert.deepEqual(await savedFile(), paired);
   // A lost phone can still be revoked. VI: Vẫn thu hồi được điện thoại bị mất.
   assert.deepEqual(server.revoke('b').devices.map(({ id }) => id), ['a']);
   assert.deepEqual(await savedFile(), { ...paired, devices: [paired.devices[0]] });
   // Allowed at the next start, the same phone goes on. VI: Lần mở sau được cho phép thì vẫn điện thoại đó dùng tiếp.
   const next = new MobileServer(home, { call: async () => null }, keys);
   await next.unlock();
   assert.equal(next.secret, P.toBase64(pair.secret));
   assert.equal((await next.enable(false)).devices.length, 1);
});

test('the keychain is not asked while phones are off, and a key lost for good is replaced', async () => {
   let asked = 0;
   const counting = { seal: (text) => ((asked += 1), keys.seal(text)), open: () => ((asked += 1), Promise.resolve(undefined)) };
   const old = { enabled: false, sealed: 'broken', public: 'p', devices: [{ id: 'a', name: 'Phone', key: 'k', pairedAt: 1 }] };
   await writeFile(join(home, 'mobile.json'), JSON.stringify(old));
   const server = new MobileServer(home, { call: async () => null }, counting);
   assert.equal(server.status().devices.length, 1);
   assert.equal(asked, 0);
   assert.deepEqual(await savedFile(), old);
   await server.unlock();
   const saved = await savedFile();
   assert.deepEqual(saved.devices, []);
   assert.match(saved.sealed, /^sealed:/);
   assert.notEqual(saved.public, 'p');
});

// DTD-2289: paired with "Same network", a phone knew nothing else and was lost on any other network.
// VI: DTD-2289: ghép bằng "Cùng mạng" thì điện thoại không biết gì khác và mất kết nối ở mọi mạng khác.
test('a pairing code and the greeting carry every address, the chosen kind first', async (t) => {
   const card = (address, mac = '30:e3:a4:00:00:01', more) => [{ address, mac, family: 'IPv4', internal: false, ...more }];
   const [WIFI, TAIL, HYPER_V] = ['192.168.1.5', '100.101.102.103', '172.18.144.1'].map((one) => `ws://${one}:${process.env.FLOWIE_MOBILE_PORT}`);
   let cards = {
      'vEthernet (Default Switch)': card('172.18.144.1', '00:15:5d:01:02:03'),
      Unplugged: card('169.254.10.20'),
      'Wi-Fi': [...card('fe80::1', undefined, { family: 'IPv6' }), ...card('192.168.1.5')],
      Loopback: card('127.0.0.1', '00:00:00:00:00:00', { internal: true }),
      Tailscale: card('100.101.102.103', '00:00:00:00:00:00'),
   };
   t.mock.method(os, 'networkInterfaces', () => cards);
   const server = new MobileServer(await mkdtemp(join(tmpdir(), 'flowie-addresses-')), { call: async () => null }, keys);
   t.after(() => server.enable(false));
   const offered = async (tailscale) => P.decodeOffer((await server.offer(tailscale)).url);
   assert.deepEqual((await offered(false)).endpoints, [WIFI, TAIL, HYPER_V]);
   assert.deepEqual((await offered(true)).endpoints, [TAIL, WIFI, HYPER_V]);
   const offer = await offered();
   assert.deepEqual(offer.endpoints, [TAIL, WIFI, HYPER_V]);
   const first = await phone(process.env.FLOWIE_MOBILE_PORT, offer);
   assert.deepEqual(first.welcome.endpoints, [TAIL, WIFI, HYPER_V]);
   first.socket.close();
   // Many networks: the code stays small enough to scan, with the chosen kind in it. VI: Nhiều mạng: mã vẫn đủ nhỏ để quét, và có loại đã chọn.
   const usual = cards;
   cards = { ...Object.fromEntries(Array.from({ length: 30 }, (_, at) => [`VPN ${at}`, card(`10.0.${at}.1`)])), ...usual };
   const many = [(await offered(true)).endpoints, (await offered(false)).endpoints];
   assert.deepEqual(many.map((list) => [list.length, list[0]]), [[8, TAIL], [8, WIFI.replace('192.168.1.5', '10.0.0.1')]]);
   // Another Wi-Fi and Tailscale off: the next greeting says so. VI: Wi-Fi khác và Tailscale tắt: lời chào sau nói đúng như vậy.
   cards = { 'Wi-Fi': card('10.1.2.3') };
   const again = await phone(process.env.FLOWIE_MOBILE_PORT, offer, first.keys);
   assert.deepEqual(again.welcome.endpoints, [`ws://10.1.2.3:${process.env.FLOWIE_MOBILE_PORT}`]);
   again.socket.close();
});

test('a phone that keeps calling after it was taken off the list is written down once an hour', async (t) => {
   const at = await mkdtemp(join(tmpdir(), 'flowie-refusals-'));
   const server = new MobileServer(at, { call: async () => null }, keys);
   t.after(() => server.enable(false));
   const offer = P.decodeOffer((await server.offer()).url);
   const refused = async () => (await readFile(join(at, 'mobile-audit.log'), 'utf8')).split('\n').filter((line) => /"event":"refused"/.test(line)).length;
   const stranger = P.newKeyPair();
   for (let time = 0; time < 5; time++) assert.equal((await phone(process.env.FLOWIE_MOBILE_PORT, offer, stranger, { ticket: '' })).refused, 4000);
   assert.equal(await refused(), 1);
   const now = Date.now();
   t.mock.method(Date, 'now', () => now + 3_700_000);
   await phone(process.env.FLOWIE_MOBILE_PORT, offer, stranger, { ticket: '' });
   assert.equal(await refused(), 2);
});

test('a slow phone skips streams, gets small events, and is told to read again once caught up', () => {
   const server = new MobileServer(home, { call: async () => null }, keys);
   const sent = [];
   const socket = { OPEN: 1, readyState: 1, bufferedAmount: 0, send: (frame) => sent.push(frame) };
   const watching = { socket, channel: { seal: (message) => message }, device: { id: 'a' }, watch: new Set(['pty:p1']), tails: new Map(), dropped: new Set() };
   const older = { socket: { ...socket, send: () => sent.push('older') }, channel: { seal: (m) => m }, device: { id: 'b' }, tails: new Map(), dropped: new Set() };
   server.sessions.add(watching);
   server.event('ai:pty:data', ['p1', 'one']);
   server.event('ai:pty:data', ['p2', 'not watched']);
   server.event('ai:chat:record', ['c1', { kind: 'approval', id: 'x' }]);
   assert.deepEqual(sent.map(({ channel, values }) => [channel, values[0]]), [
      ['ai:pty:data', 'p1'],
      ['ai:chat:record', 'c1'],
   ]);
   sent.length = 0;
   socket.bufferedAmount = 3 * 1024 * 1024;
   server.event('ai:pty:data', ['p1', 'skipped']);
   server.event('ai:chat:state', ['c1', { status: 'working' }]);
   assert.deepEqual(sent.map(({ channel }) => channel), ['ai:chat:state']);
   sent.length = 0;
   socket.bufferedAmount = 0;
   server.event('ai:pty:data', ['p1', 'two']);
   assert.deepEqual(sent.map(({ channel, values }) => [channel, values[0]]), [
      ['mobile:resync', ['pty:p1']],
      ['ai:pty:data', 'p1'],
   ]);
   // A phone that never said what it watches gets everything, as before. VI: Điện thoại chưa từng báo đang xem gì nhận tất cả, như trước.
   server.sessions.clear();
   server.sessions.add(older);
   sent.length = 0;
   server.event('ai:pty:data', ['p9', 'x']);
   assert.deepEqual(sent, ['older']);
});

// The last lines on a phone's first screen (DTD-2120). VI: Các dòng cuối trên màn đầu tiên của điện thoại (DTD-2120).
test("a phone hears a terminal's last lines while it shows them, seldom, only when they differ, and that is written down", async () => {
   const at = await mkdtemp(join(tmpdir(), 'flowie-tails-'));
   let lines = ['one'];
   const server = new MobileServer(at, { call: async () => null, tail: () => lines }, keys);
   const sent = [];
   const session = { socket: { OPEN: 1, readyState: 1, bufferedAmount: 0, send: (one) => sent.push(one) }, channel: { seal: (one) => one }, device: { id: 'a', name: 'Phone' }, watch: new Set(), tails: new Map(), dropped: new Set() };
   server.sessions.add(session);
   const watch = (tails) => server.call(session, { type: 'call', id: 1, method: 'mobile.watch', args: [{ ptys: [], chats: [], tails }] });
   const heard = () => sent.filter(({ channel }) => channel === 'mobile:tail').map(({ values }) => values);
   const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
   server.event('ai:pty:data', ['p1', 'x']);
   await watch(['p1']);
   await later(100);
   assert.deepEqual(heard(), [['p1', ['one']]]);
   // Much printed at once is told once, and the same lines not at all. VI: In nhiều một lúc chỉ báo một lần, và các dòng y như cũ thì không báo.
   lines = ['two'];
   for (let n = 0; n < 50; n++) server.event('ai:pty:data', ['p1', 'x']);
   await later(1700);
   server.event('ai:pty:data', ['p1', 'x']);
   await later(1700);
   assert.deepEqual(heard().slice(1), [['p1', ['two']]]);
   await watch(['p1']);
   await watch([]);
   lines = ['three'];
   server.event('ai:pty:data', ['p1', 'x']);
   await later(1700);
   assert.equal(heard().length, 2);
   const log = (await readFile(join(at, 'mobile-audit.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
   assert.deepEqual(log.map(({ method, args }) => [method, args]), [['mobile.watch', [{ tails: ['p1'] }]]]);
});

test('a message a phone sends again with the same id is done once, unless it failed', async () => {
   const ran = [];
   const host = {
      call: async (method, [chat, text]) => {
         ran.push(text);
         if (text === 'fails') throw new Error('No.');
         return `${chat} got it`;
      },
   };
   const server = new MobileServer(await mkdtemp(join(tmpdir(), 'flowie-once-')), host, keys);
   const send = async (device, text, once) => {
      const answers = [];
      const socket = { readyState: 1, OPEN: 1, send: (answer) => answers.push(answer) };
      const session = { device: { id: device }, socket, channel: { seal: (body) => body } };
      server.sessions.add(session);
      await server.call(session, { type: 'call', id: 1, method: 'chat.message', args: ['c', text], once });
      return answers[0].value ?? answers[0].error.message;
   };
   assert.deepEqual(await Promise.all([send('a', 'one', 'x'), send('a', 'one', 'x')]), ['c got it', 'c got it']);
   assert.equal(await send('a', 'one', 'x'), 'c got it');
   assert.deepEqual(ran, ['one']);
   // Another phone, another id or none at all is another message. VI: Điện thoại khác, id khác hoặc không có id là tin khác.
   for (const [device, once] of [['b', 'x'], ['a', 'y'], ['a', undefined], ['a', undefined]]) await send(device, 'two', once);
   assert.deepEqual(ran, ['one', 'two', 'two', 'two', 'two']);
   assert.equal(await send('a', 'fails', 'z'), 'No.');
   assert.equal(await send('a', 'fails', 'z'), 'No.');
   assert.equal(ran.length, 7);
});

// A phone that lost its place, or a code that was replaced (DTD-2126). VI: Điện thoại đã mất quyền, hoặc mã đã bị thay (DTD-2126).
const introduce = (server, key, ticket) => {
   const told = [];
   server.authenticate({ on: () => {}, send: (frame) => told.push(frame), close: () => {}, terminate: () => {} }, { seal: (body) => body }, key, { t: 'auth', ticket, name: 'My\nphone\u202e' }, 'here', () => told.push('in'), (why) => told.push(why));
   return told[0];
};
test('only the newest code pairs a phone, none does once phones are off, and the computer is told of it', async () => {
   const paired = [];
   const server = new MobileServer(await mkdtemp(join(tmpdir(), 'flowie-code-')), { call: async () => null, paired: (name) => paired.push(name) }, keys);
   try {
      const ticketOf = async () => P.decodeOffer((await server.offer()).url).ticket;
      const [first, second] = [await ticketOf(), await ticketOf()];
      // Sealed, so the phone knows who says it; for any other reason it hears nothing of the kind. VI: Đã niêm nên điện thoại biết ai nói; vì lý do khác thì nó không nghe câu này.
      assert.deepEqual(introduce(server, P.randomBytes(32), first), { t: 'refused' });
      assert.equal(introduce(server, P.randomBytes(32), second), 'in');
      assert.deepEqual(paired, ['My phone']);
      const third = await ticketOf();
      await server.enable(false);
      assert.equal(introduce(server, P.randomBytes(32), third), 'no auth');
      await server.enable(true);
      assert.deepEqual(introduce(server, P.randomBytes(32), third), { t: 'refused' });
   } finally {
      server.close();
   }
});

test('a phone taken off the list is cut off at once, even when it does not hang up', async () => {
   const ran = [];
   const server = new MobileServer(await mkdtemp(join(tmpdir(), 'flowie-off-')), { call: async (method) => void ran.push(method) }, keys);
   let cut = 0;
   const socket = { OPEN: 1, readyState: 1, bufferedAmount: 0, send: () => {}, close: () => {}, terminate: () => (cut += 1) };
   const session = { socket, channel: { seal: (body) => body }, device: { id: 'a', name: 'Phone' }, dropped: new Set(), fitted: new Set() };
   server.sessions.add(session);
   const call = () => server.call(session, { type: 'call', id: 1, method: 'pty.write', args: ['p', 'x'] });
   await call();
   server.revoke('a');
   await call();
   assert.deepEqual(ran, ['pty.write']);
   await new Promise((done) => setTimeout(done, 1200));
   assert.equal(cut, 1);
});

// A phone that shows a terminal at its size (DTD-2139). VI: Điện thoại hiện terminal ở cỡ của nó (DTD-2139).
test('the size of a terminal goes back when the phone leaves it, is taken off the list, or falls silent', async () => {
   const asked = [];
   const server = new MobileServer(await mkdtemp(join(tmpdir(), 'flowie-fit-')), { call: async () => null, fit: (ptyId, { id, name }, size) => (asked.push([ptyId, id, name, size?.cols]), ptyId !== 'gone') }, keys);
   const join1 = (id, answers = true) => {
      const said = [];
      const socket = { OPEN: 1, readyState: 1, bufferedAmount: 0, send: (one) => said.push(one), close: () => {}, terminate: () => server.left(session), ping: () => answers && (session.pinged = false) };
      const session = { id, socket, channel: { seal: (body) => body }, device: { id, name: `Phone ${id}` }, dropped: new Set(), tails: new Map(), fitted: new Set(), pinged: false };
      server.sessions.add(session);
      return async (...args) => (await server.call(session, { type: 'call', id: 1, method: 'mobile.fitTerminal', args }), said.pop().value);
   };
   const a = join1('a');
   assert.equal(await a('p1', 48, 30), true);
   assert.equal(await a('gone', 48, 30), false);
   assert.equal(await a('p1'), false);
   assert.equal(await a('p1'), false);
   assert.deepEqual(asked.splice(0), [['p1', 'a', 'Phone a', 48], ['gone', 'a', 'Phone a', 48], ['p1', 'a', 'Phone a', undefined]], 'given back once');
   await a('p1', 48, 30);
   await a('p2', 48, 30);
   server.revoke('a');
   assert.deepEqual(asked.splice(0).slice(2).map(([ptyId, , , cols]) => [ptyId, cols]), [['p1', undefined], ['p2', undefined]]);
   // One answers, one lost its network. VI: Một máy trả lời, một máy mất mạng.
   await join1('b')('p1', 48, 30);
   await join1('c', false)('p2', 48, 30);
   await new Promise((done) => setTimeout(done, 700));
   assert.deepEqual(asked.splice(0).slice(2), [['p2', 'c', 'Phone c', undefined]]);
   assert.deepEqual([...server.sessions].map(({ id }) => id), ['b']);
   for (const session of [...server.sessions]) server.left(session);
});

test('an error tells a phone and the log no full path, and keeps what is needed to understand it', async () => {
   for (const [said, told] of [
      [`fatal: '${homedir()}/My work/1. Code/app' already exists`, "fatal: 'app' already exists"],
      [`cannot open ${homedir()}: denied`, 'cannot open ~: denied'],
      ['"D:\\a b\\c d.txt" is in use', '"c d.txt" is in use'],
      ['C:/work/x y/z.ts:12: bad', 'z.ts:12: bad'],
      ['/srv/app/hook.sh: line 3: tsc: not found', 'hook.sh: line 3: tsc: not found'],
      ['\\\\server\\share\\a.txt is gone', 'a.txt is gone'],
      ['To https://github.com/a/b.git', 'To https://github.com/a/b.git'],
      ['git@ssh.dev.azure.com:v3/a/b/c', 'git@ssh.dev.azure.com:v3/a/b/c'],
      ['src/a.ts is not on origin/main, run /login or 1/2', 'src/a.ts is not on origin/main, run /login or 1/2'],
   ]) assert.equal(unplaced(said), told);
   const folder = await mkdtemp(join(tmpdir(), 'flowie-paths-'));
   const host = { call: async () => { throw Object.assign(new Error(), { vi: `Hỏng ở ${folder}/hook.sh`, en: `Failed in ${folder}/hook.sh` }); } };
   const server = new MobileServer(folder, host, keys);
   const answers = [];
   const session = { device: { id: 'a', name: 'P' }, socket: { readyState: 1, OPEN: 1, send: (answer) => answers.push(answer) }, channel: { seal: (body) => body } };
   server.sessions.add(session);
   await server.call(session, { type: 'call', id: 1, method: 'mobile.pull', args: ['w', 'main', 'abc'] });
   assert.deepEqual(answers[0].error, { vi: 'Hỏng ở hook.sh', en: 'Failed in hook.sh', message: 'Failed in hook.sh' });
   const log = (await readFile(join(folder, 'mobile-audit.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
   assert.equal(log.at(-1).failed, 'Failed in hook.sh');
   await rm(folder, { recursive: true, force: true });
});

// Off until allowed, and asked here again however the phone calls (DTD-2306). VI: Tắt cho tới khi được phép, và luôn được kiểm lại ở đây dù điện thoại gọi cách nào (DTD-2306).
test('a phone stops a program only after the computer has let it, and every try is written down', async () => {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-stop-'));
   const ran = [];
   const server = new MobileServer(folder, { call: async (method, args) => void ran.push([method, ...args]) }, keys);
   const send = async (method, ...args) => {
      const answers = [];
      const session = { device: { id: 'a', name: 'P' }, socket: { readyState: 1, OPEN: 1, send: (answer) => answers.push(answer) }, channel: { seal: (body) => body } };
      server.sessions.add(session);
      await server.call(session, { type: 'call', id: 1, method, args });
      return answers[0].error?.message;
   };
   assert.equal(server.status().stop, false);
   assert.match(await send('mobile.stopProcess', 7, 'then', false), /does not let phones stop programs/);
   assert.match(await send('mobile.allowStop', true), /Not allowed/);
   // The person's notes are changed in the app alone (DTD-2466). VI: Sổ nhớ của người dùng chỉ đổi được trong app (DTD-2466).
   for (const method of ['memory.read', 'memory.add', 'memory.edit', 'memory.remove', 'memory.restore', 'memory.suggestions', 'memory.accept', 'memory.dismiss']) assert.match(await send(method, 'soul', 'x'), /Not allowed/, method);
   assert.deepEqual(ran, []);
   assert.equal(server.allowStop(true).stop, true);
   assert.equal(await send('mobile.stopProcess', 7, 'then', false), undefined);
   assert.equal(new MobileServer(folder, {}, keys).status().stop, true);
   assert.equal(server.allowStop(false).stop, false);
   assert.match(await send('mobile.stopProcess', 7, 'then', true), /does not let/);
   assert.deepEqual(ran, [['mobile.stopProcess', 7, 'then', false]]);
   const log = (await readFile(join(folder, 'mobile-audit.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line)).filter(({ event }) => event !== 'call');
   assert.deepEqual(log.map(({ event, why, done, allowed }) => [event, why ?? done ?? allowed]), [['refused', 'phones may not stop programs'], ['stop', true], ['result', true], ['stop', false], ['refused', 'phones may not stop programs']]);
   await rm(folder, { recursive: true, force: true });
});

test('a phone cannot push while the computer does not let it, even by calling it straight, and both are written down', async () => {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-push-'));
   const ran = [];
   const host = { call: async (method, args) => { ran.push(method); if (args[1] === 'bad') throw new Error('No.'); return 'ok'; } };
   const server = new MobileServer(folder, host, keys);
   const send = async (method, ...args) => {
      const answers = [];
      const session = { device: { id: 'a', name: 'P' }, socket: { readyState: 1, OPEN: 1, send: (answer) => answers.push(answer) }, channel: { seal: (body) => body } };
      server.sessions.add(session);
      await server.call(session, { type: 'call', id: 1, method, args });
      return answers[0].value ?? answers[0].error.message;
   };
   assert.equal(server.status().push, true);
   assert.equal(await send('mobile.push', 'w', 'main', 'abc'), 'ok');
   assert.equal(server.allowPush(false).push, false);
   assert.deepEqual([server.status().deploy, server.allowDeploy(false).deploy], [true, false]);
   assert.match(await send('mobile.push', 'w', 'main', 'abc'), /does not let phones push/);
   assert.equal(await send('mobile.pull', 'w', 'bad', 'abc'), 'No.');
   assert.deepEqual(ran, ['mobile.push', 'mobile.pull']);
   // Kept over a restart, and over a key that is lost. VI: Còn nguyên sau khi khởi động lại, và khi khoá bị mất.
   const again = new MobileServer(folder, host, keys).status();
   assert.deepEqual([again.push, again.deploy], [false, false]);
   const lost = new MobileServer(folder, host, { ...keys, open: async () => undefined });
   await lost.unlock();
   assert.deepEqual([lost.status().push, lost.status().deploy], [false, false]);
   const log = (await readFile(join(folder, 'mobile-audit.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line)).map(({ event, method, args, done, failed, allowed }) => [event, method, args, done ?? failed ?? allowed]);
   const args = ['w', 'main', 'abc'];
   assert.deepEqual(log, [
      ['call', 'mobile.push', args, undefined],
      ['result', 'mobile.push', args, true],
      ['push', undefined, undefined, false],
      ['deploy', undefined, undefined, false],
      ['call', 'mobile.push', args, undefined],
      ['refused', 'mobile.push', undefined, undefined],
      ['call', 'mobile.pull', ['w', 'bad', 'abc'], undefined],
      ['result', 'mobile.pull', ['w', 'bad', 'abc'], 'No.'],
   ]);
   await rm(folder, { recursive: true, force: true });
});

// A frame over the phone's limit cut the connection, and the phone asked for the same chat again, for ever (DTD-2396).
// VI: Khung vượt giới hạn của điện thoại làm đứt kết nối, rồi điện thoại lại mở đúng chat đó, lặp mãi (DTD-2396).
test('a long chat arrives with its newest records, and no answer is too large for the phone', async (t) => {
   const records = Array.from({ length: 3000 }, (_, id) => ({ id, kind: 'tool', output: 'ệ'.repeat(1500) }));
   const host = { call: async (method) => (method === 'chat.open' ? { model: 'm', records } : 'x'.repeat(P.MOST_FRAME)) };
   const server = new MobileServer(await mkdtemp(join(tmpdir(), 'flowie-large-')), host, keys);
   t.after(() => server.close());
   const offer = P.decodeOffer((await server.offer()).url);
   const client = await phone(Number(process.env.FLOWIE_MOBILE_PORT), offer);
   const chat = await client.call('chat.open', 'c', 'w', 'claude');
   assert.equal(chat.model, 'm');
   assert.ok(chat.records.length > 100 && chat.records.length < records.length);
   assert.deepEqual(chat.records.at(-1), records.at(-1));
   assert.equal(chat.records[0].id, records.length - chat.records.length);
   await assert.rejects(client.call('mobile.readFile', 'w', 'big'), /too large to send to the phone/);
   assert.equal((await client.call('chat.open', 'c', 'w', 'claude')).model, 'm', 'the connection goes on');
});

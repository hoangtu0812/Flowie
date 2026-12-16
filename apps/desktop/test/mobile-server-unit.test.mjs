// The phone server without the app (DTD-1686): a slow phone's streams wait and it is told to read them
// again once it catches up, small events always go, and a key an older version kept plain is sealed
// while paired phones keep working.
// VI: Server điện thoại không cần app (DTD-1686): luồng dữ liệu của điện thoại chậm được tạm bỏ và điện thoại được báo
// VI: đọc lại khi theo kịp, sự kiện nhỏ luôn được gửi, và khoá bản cũ giữ dạng rõ được niêm mà điện thoại đã ghép đôi
// VI: vẫn dùng tiếp được.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
const { MobileServer } = require('../dist/mobile/server.js');
const P = require('../dist/mobile/protocol.js');
let home;

// A pretend keychain: "sealed:" before the text. VI: Kho khoá giả: thêm "sealed:" trước chữ.
const keys = { seal: (text) => `sealed:${text}`, open: (sealed) => sealed.replace(/^sealed:/, '') };

before(async () => {
   home = await mkdtemp(join(tmpdir(), 'flowie-mobile-unit-'));
});
after(() => rm(home, { recursive: true, force: true }));

test('a key kept plain by an older version is sealed, and stays the same key', async () => {
   const pair = P.newKeyPair();
   const plain = { enabled: false, secret: P.toBase64(pair.secret), public: P.toBase64(pair.public), devices: [{ id: 'a', name: 'Phone', key: 'k', pairedAt: 1 }] };
   await writeFile(join(home, 'mobile.json'), JSON.stringify(plain));
   new MobileServer(home, { call: async () => null }, keys);
   const saved = JSON.parse(await readFile(join(home, 'mobile.json'), 'utf8'));
   assert.equal(saved.secret, undefined);
   assert.equal(saved.sealed, `sealed:${plain.secret}`);
   assert.equal(saved.public, plain.public);
   assert.equal(saved.devices.length, 1);
   // Read back, it opens to the same key. VI: Đọc lại thì mở ra đúng khoá cũ.
   const again = new MobileServer(home, { call: async () => null }, keys);
   assert.equal(again.secret, plain.secret);
});

test('a slow phone skips streams, gets small events, and is told to read again once caught up', () => {
   const server = new MobileServer(home, { call: async () => null }, keys);
   const sent = [];
   const socket = { OPEN: 1, readyState: 1, bufferedAmount: 0, send: (frame) => sent.push(frame) };
   const watching = { socket, channel: { seal: (message) => message }, device: { id: 'a' }, watch: new Set(['pty:p1']), dropped: new Set() };
   const older = { socket: { ...socket, send: () => sent.push('older') }, channel: { seal: (m) => m }, device: { id: 'b' }, dropped: new Set() };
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

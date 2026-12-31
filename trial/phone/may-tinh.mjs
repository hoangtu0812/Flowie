// The computer's side of the measurement on a real phone (DTD-2415). Run by hand: `node may-tinh.mjs`, or `node may-tinh.mjs --usb` to listen
// only inside this computer, for a cable with `adb reverse`. It opens one port, answers only a phone that knows the code shown here, serves only
// made-up data from memory, reads and writes no file, connects to nothing, and ends by itself.
// VI: Phía máy tính của lần đo trên điện thoại thật (DTD-2415). Tự chạy bằng tay: `node may-tinh.mjs`, hoặc `node may-tinh.mjs --usb` để chỉ nghe
// VI: bên trong máy này, dùng cáp với `adb reverse`. Script mở một cổng, chỉ trả lời điện thoại biết mã hiện ở đây, chỉ phục vụ dữ liệu giả từ bộ
// VI: nhớ, không đọc hay ghi file, không tự kết nối đi đâu, và tự kết thúc.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { createServer as createPage } from 'node:http';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { Duplex } from 'node:stream';

const PORT = 16780;
const usb = process.argv.includes('--usb');
const LIFE = Number(process.env.THU_MS) || 10 * 60_000;
const MOST_WRONG = 10;
// 80 random bits, without letters that look alike. VI: 80 bit ngẫu nhiên, không có chữ dễ nhầm.
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const code = Array.from({ length: 16 }, () => LETTERS[randomInt(32)]).join('');

const stop = (why) => {
   console.log(`\n${why} Cổng ${PORT} đã đóng.`);
   process.exit(0);
};

// ---- The made-up page. It is reached only through the sealed connection, never by a port of its own.
// ---- VI: Trang giả. Chỉ tới được qua kết nối đã mã hoá, không có cổng riêng.
const speed = `<!doctype html><meta charset="utf-8"><title>-</title>Đang tải<script>
addEventListener('load', async () => {
   const began = performance.now();
   const body = (await fetch('/big')).body.getReader();
   let size = 0;
   for (let part; performance.now() - began < 15000 && !(part = await body.read()).done; ) size += part.value.length;
   const seconds = (performance.now() - began) / 1000;
   body.cancel();
   document.title = 'done ' + size / 1048576 / seconds;
});
</script>`;
const checks = `<!doctype html><meta charset="utf-8"><title>-</title><script src="/a.js"></script>Đang thử<script>
const other = 'http://localhost:8123', failed = [];
const test = async (name, run) => {
   const good = await Promise.race([run(), new Promise((done) => setTimeout(done, 8000))]).catch(() => false);
   if (good !== true) failed.push(name);
};
const socket = (address) => new Promise((done) => {
   const one = new WebSocket(address);
   one.onopen = () => one.send('hello');
   one.onmessage = ({ data }) => { one.close(); done(data === 'hello'); };
   one.onerror = () => done(false);
});
const ok = (address, how) => fetch(address, how).then((got) => got.ok);
addEventListener('load', async () => {
   await test('script', async () => window.ran === true);
   await test('POST 200 KB', async () => (await (await fetch('/data', { method: 'POST', body: 'x'.repeat(200000) })).text()) === '200000');
   await test('chuyển hướng', async () => (await fetch('/go')).url.endsWith('/data'));
   await test('WebSocket', () => socket('ws://' + location.host + '/ws'));
   await test('EventSource', () => new Promise((done) => { const one = new EventSource('/events'); one.onmessage = () => (one.close(), done(true)); }));
   await test('Web Worker', () => new Promise((done) => { new Worker('/w.js').onmessage = ({ data }) => done(data); }));
   await test('cổng thứ hai', () => ok(other + '/data'));
   await test('cổng thứ hai, preflight', () => ok(other + '/data', { method: 'PUT', headers: { 'x-trial': '1' }, body: '{}' }));
   await test('cổng thứ hai, WebSocket', () => socket('ws://localhost:8123/ws'));
   await test('cookie Secure', async () => (await (await fetch('/cookies')).text()).includes('safe=1'));
   let across = false;
   await test('service worker', async () => {
      const taken = new Promise((done) => (navigator.serviceWorker.oncontrollerchange = done));
      const one = await navigator.serviceWorker.register('/s.js');
      await taken;
      const same = await ok('/data?by=service');
      across = await ok(other + '/data?by=service').catch(() => false);
      await one.unregister();
      return same;
   });
   if (!across) failed.push('service worker sang cổng thứ hai');
   document.title = 'done ' + (failed.join('; ') || 'không có');
});
</script>`;
const scripts = {
   '/a.js': 'window.ran = true;',
   '/w.js': `fetch('/data').then((got) => postMessage(got.ok), () => postMessage(false));`,
   '/s.js': `addEventListener('install', () => skipWaiting());
addEventListener('activate', (event) => event.waitUntil(clients.claim()));
addEventListener('fetch', (event) => event.request.url.includes('by=service') && event.respondWith(fetch(event.request.url)));`,
};
const BIG = 50 * 1024 * 1024;
const filler = randomBytes(64 * 1024);
const site = createPage((request, response) => {
   const path = request.url.split('?')[0];
   const { origin } = request.headers;
   if (origin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Headers', 'x-trial');
      response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT');
   }
   response.setHeader('Cache-Control', 'no-store');
   // One request to a connection, so the phone judges each of them. VI: Mỗi kết nối một yêu cầu, để điện thoại xét từng cái.
   response.setHeader('Connection', 'close');
   const send = (type, body) => response.setHeader('Content-Type', type).end(body);
   if (path === '/speed') return send('text/html', speed);
   if (path === '/checks') return response.setHeader('Set-Cookie', 'safe=1; Path=/; Secure'), send('text/html', checks);
   if (Object.hasOwn(scripts, path)) return send('text/javascript', scripts[path]);
   if (path === '/events') return send('text/event-stream', 'data: hi\n\n');
   if (path === '/cookies') return send('text/plain', request.headers.cookie ?? '');
   if (path === '/go') return response.writeHead(302, { Location: '/data' }).end();
   if (path === '/big') {
      response.setHeader('Content-Type', 'application/octet-stream');
      let left = BIG / filler.length;
      const more = () => {
         while (left-- > 0) if (!response.write(filler)) return void response.once('drain', more);
         response.end();
      };
      return more();
   }
   if (path !== '/data') return response.writeHead(404).end();
   let size = 0;
   request.on('data', (part) => (size += part.length)).on('end', () => send('text/plain', String(size)));
});
site.on('upgrade', (request, socket) => {
   const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
   socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
   socket.on('error', () => {});
   // Whatever the page says first is answered with the text "hello"; what comes next is its goodbye. VI: Trang nói gì trước cũng được đáp bằng chữ "hello"; tin sau đó là lời chào kết thúc.
   socket.once('data', () => (socket.write(Buffer.from('\x81\x05hello', 'latin1')), socket.once('data', () => socket.end())));
});
site.on('clientError', (_cause, socket) => socket.destroy());

// ---- The sealed connection: each side sends 32 random bytes, and the keys come from those and the code, which itself is never sent. After that
// ---- every frame is [length 4][AES-256-GCM of: kind 1, stream 4, data], counted, so none can be changed, repeated or left out.
// ---- VI: Kết nối đã mã hoá: mỗi bên gửi 32 byte ngẫu nhiên, khoá được suy ra từ đó và mã, còn bản thân mã không bao giờ được gửi. Sau đó mỗi khung là
// ---- VI: [độ dài 4][AES-256-GCM của: loại 1, luồng 4, dữ liệu], có đếm số, nên không khung nào bị sửa, lặp lại hay bỏ bớt được.
const HELLO = 0, OPEN = 1, OPENED = 2, DATA = 3, WINDOW = 4, CLOSE = 5, ECHO = 6;
const CREDIT = 256 * 1024, PART = 64 * 1024, MOST = PART + 5 + 16;
const nonce = (count) => {
   const bytes = Buffer.alloc(12);
   bytes.writeBigUInt64BE(BigInt(count), 4);
   return bytes;
};

// One connection of the page, handed to the web server above as if it were a socket. It sends no more than the phone has room for.
// VI: Một kết nối của trang, đưa cho web server ở trên như thể là socket. Nó không gửi quá phần điện thoại còn chỗ nhận.
class Stream extends Duplex {
   credit = CREDIT;
   constructor(send) {
      super();
      this.send = send;
      this.on('error', () => {});
   }
   _read() {}
   _write(part, _encoding, done) {
      if (!part.length) return done();
      this.waiting = { part, done };
      this.pass();
   }
   pass() {
      while (this.waiting && this.credit > 0) {
         const { part, done } = this.waiting;
         const now = part.subarray(0, Math.min(PART, this.credit));
         this.credit -= now.length;
         const last = now.length === part.length;
         this.waiting = last ? undefined : { part: part.subarray(now.length), done };
         // The page goes on once the socket took the last part, so a slow network holds it back.
         // VI: Trang chỉ đi tiếp khi socket đã nhận phần cuối, để mạng chậm thì trang phải chờ.
         this.send(DATA, now, last ? done : undefined);
      }
   }
   _final(done) {
      this.send(CLOSE);
      done();
   }
   _destroy(cause, done) {
      this.send(CLOSE);
      this.waiting?.done(cause);
      this.waiting = undefined;
      done(cause);
   }
}

let owner;
let wrong = 0;
let strangers = 0;
const gate = createServer((socket) => {
   socket.on('error', () => {});
   if (strangers >= 8) return socket.destroy();
   strangers += 1;
   let known = false;
   let gone = false;
   const settled = () => {
      if (!gone) strangers -= 1;
      gone = true;
   };
   const refuse = (why) => {
      console.log(`Từ chối một kết nối: ${why}.`);
      socket.destroy();
      if ((wrong += 1) >= MOST_WRONG) stop('Quá nhiều lần sai mã.');
   };
   const timer = setTimeout(() => !known && refuse('không chào trong 5 giây'), 5000);
   const mine = randomBytes(32);
   const streams = new Map();
   let keys, sent = 0, received = 0, rest = Buffer.alloc(0);
   socket.setNoDelay(true);
   const send = (kind, id, data = Buffer.alloc(0), done = undefined) => {
      if (socket.destroyed) return done?.();
      const head = Buffer.alloc(5);
      head[0] = kind;
      head.writeUInt32BE(id, 1);
      const seal = createCipheriv('aes-256-gcm', keys.down, nonce(sent++));
      const sealed = Buffer.concat([Buffer.alloc(4), seal.update(head), seal.update(data), seal.final(), seal.getAuthTag()]);
      sealed.writeUInt32BE(sealed.length - 4);
      socket.write(sealed, () => done?.());
   };
   const heard = (kind, id, data) => {
      if (!known) {
         if (kind !== HELLO || data.length !== 16) return refuse('lời chào không hợp lệ');
         // The code is for one phone: the first that knows it. VI: Mã chỉ dành cho một điện thoại: máy đầu tiên biết nó.
         owner ??= data.toString('hex');
         if (owner !== data.toString('hex')) return refuse('mã đã được một điện thoại khác dùng');
         known = true;
         settled();
         clearTimeout(timer);
         console.log('Điện thoại đã kết nối.');
         return send(HELLO, 0);
      }
      const stream = streams.get(id);
      if (kind === ECHO) send(ECHO, id);
      else if (kind === OPEN && !stream && streams.size < 64) {
         const made = new Stream((what, part, done) => send(what, id, part, done));
         streams.set(id, made);
         made.on('close', () => streams.delete(id));
         send(OPENED, id);
         site.emit('connection', made);
      } else if (kind === DATA && stream && !stream.readableEnded) {
         stream.push(data);
         const size = Buffer.alloc(4);
         size.writeUInt32BE(data.length);
         send(WINDOW, id, size);
      } else if (kind === WINDOW && stream && data.length === 4) {
         stream.credit += data.readUInt32BE();
         stream.pass();
      } else if (kind === CLOSE) stream?.destroy();
   };
   socket.on('close', () => {
      clearTimeout(timer);
      settled();
      for (const stream of streams.values()) stream.destroy();
   });
   socket.write(mine);
   socket.on('data', (part) => {
      rest = Buffer.concat([rest, part]);
      if (!keys) {
         if (rest.length < 32) return;
         const key = (way) => createHmac('sha256', code).update(rest.subarray(0, 32)).update(mine).update(way).digest();
         keys = { up: key('up'), down: key('down') };
         rest = rest.subarray(32);
      }
      while (rest.length >= 4 && !socket.destroyed) {
         const size = rest.readUInt32BE();
         if (size < 21 || size > MOST) return refuse('khung không hợp lệ');
         if (rest.length < 4 + size) return;
         const frame = rest.subarray(4, 4 + size);
         rest = rest.subarray(4 + size);
         let plain;
         try {
            const open = createDecipheriv('aes-256-gcm', keys.up, nonce(received++));
            open.setAuthTag(frame.subarray(-16));
            plain = Buffer.concat([open.update(frame.subarray(0, -16)), open.final()]);
         } catch {
            return refuse('sai mã');
         }
         heard(plain[0], plain.readUInt32BE(1), plain.subarray(5));
      }
   });
});

gate.on('error', (cause) => {
   console.log(cause.code === 'EADDRINUSE' ? `Cổng ${PORT} đang bị chương trình khác dùng.` : `Không mở được cổng ${PORT}: ${cause.message}.`);
   process.exit(1);
});
gate.listen(PORT, usb ? '127.0.0.1' : '0.0.0.0', () => {
   console.log(`\nMã (nhập trên điện thoại):  ${code.match(/.{4}/g).join('-')}\n`);
   if (usb) console.log(`Địa chỉ:  127.0.0.1   (chạy trước: adb reverse tcp:${PORT} tcp:${PORT})`);
   else {
      console.log('Địa chỉ (chọn cái cùng mạng với điện thoại):');
      for (const [name, list] of Object.entries(networkInterfaces())) {
         for (const { family, internal, address } of list) {
            if (family !== 'IPv4' || internal || address.startsWith('169.254.')) continue;
            const [a, b] = address.split('.').map(Number);
            console.log(`  ${address}   ${a === 100 && b >= 64 && b < 128 ? 'Tailscale' : name}`);
         }
      }
   }
   console.log(`\nScript tự tắt sau ${Math.round(LIFE / 60_000)} phút. Bấm Ctrl+C để tắt ngay.\n`);
   setTimeout(() => stop('Hết giờ.'), LIFE);
});

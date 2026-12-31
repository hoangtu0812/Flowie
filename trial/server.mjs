// The computer's side of the DTD-2415 trial: a page on one port, an API on another, the sealed link that carries their TCP
// streams, and an echo that stands for typing in a terminal. The page's servers are reached only through the link, on ports
// other than the ones the phone listens on, as the iOS simulator shares this computer's loopback. Everything a request
// carried is written down here, so what the phone sent is judged where it arrived.
// VI: Phía máy tính của bản thử DTD-2415: một trang ở một cổng, một API ở cổng khác, kết nối đã niêm chở các luồng TCP của
// VI: chúng, và một tiếng vọng thay cho việc gõ terminal. Server của trang chỉ tới được qua kết nối đó, ở cổng khác với cổng
// VI: điện thoại nghe, vì máy ảo iOS dùng chung loopback với máy tính này. Mọi thứ một yêu cầu mang theo được ghi lại ở đây,
// VI: để đánh giá điều điện thoại gửi tại đúng nơi nó đến.
import { createCipheriv, createDecipheriv } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { WebSocketServer } from 'ws';
import { page, service, speed, worker } from './page.mjs';

// What the phone names, and where it is here. VI: Cổng điện thoại nêu tên, và chỗ thật ở đây.
const PORTS = new Map([[3123, 13123], [8123, 18123]]);
const LINK = 16780;
const OUT = process.argv[2] ?? 'results.jsonl';
// A key of the trial only; the app derives new ones for each connection. VI: Khoá chỉ của bản thử; app tạo khoá mới cho từng kết nối.
const UP = Buffer.alloc(32, 1);
const DOWN = Buffer.alloc(32, 2);
const CREDIT = 256 * 1024;
const PART = 64 * 1024;

const write = (line) => {
   appendFileSync(OUT, `${JSON.stringify(line)}\n`);
   console.log(JSON.stringify(line).slice(0, 1500));
};

let now = { name: '-', token: '-' };
let seen = [];
const note = (port, request, kind = request.method) => {
   const { headers, url } = request;
   seen.push({
      port, kind, path: url.split('?')[0], host: headers.host, origin: headers.origin,
      ua: (headers['user-agent'] ?? '').includes(now.token), cookie: (headers.cookie ?? '').includes(now.token),
      plain: /\bplain=1/.test(headers.cookie ?? ''), secure: /\bsafe=1/.test(headers.cookie ?? ''),
   });
};

let main;
function answer(port) {
   const server = createServer((request, response) => {
      const url = new URL(request.url, 'http://x');
      const { origin } = request.headers;
      if (url.pathname === '/page') {
         now = { name: url.searchParams.get('case'), token: url.searchParams.get('token') };
         seen = [];
      }
      note(port, request);
      if (origin) {
         response.setHeader('Access-Control-Allow-Origin', origin);
         response.setHeader('Access-Control-Allow-Credentials', 'true');
         response.setHeader('Access-Control-Allow-Headers', 'content-type,x-trial');
         response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT');
      }
      response.setHeader('Cache-Control', 'no-store');
      // One request to a connection, so the phone's listener judges each of them. VI: Mỗi kết nối một yêu cầu, để listener trên điện thoại xét từng cái.
      response.setHeader('Connection', 'close');
      const send = (type, body) => response.setHeader('Content-Type', type).end(body);
      if (request.method === 'OPTIONS') return response.writeHead(204).end();
      if (url.pathname === '/page') {
         response.setHeader('Set-Cookie', ['plain=1; Path=/', 'safe=1; Path=/; Secure']);
         return send('text/html', page);
      }
      if (url.pathname === '/speed') return send('text/html', speed);
      if (url.pathname === '/a.js') return send('text/javascript', 'window.scriptRan = true;');
      if (url.pathname === '/m.js') return send('text/javascript', 'export const ran = true;');
      if (url.pathname === '/w.js') return send('text/javascript', worker);
      if (url.pathname === '/s.js') return send('text/javascript', service);
      if (url.pathname === '/a.css') return send('text/css', 'body { color: rgb(1, 2, 3); }');
      if (url.pathname === '/a.svg') return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="7"/>');
      if (url.pathname === '/frame') return send('text/html', '<p>frame');
      if (url.pathname === '/events') return send('text/event-stream', 'data: hi\n\n');
      if (url.pathname === '/go') return response.writeHead(302, { Location: '/data' }).end();
      if (url.pathname === '/big') {
         response.setHeader('Content-Type', 'application/octet-stream');
         let left = Number(url.searchParams.get('mb')) * 16;
         const part = Buffer.alloc(PART, 5);
         const more = () => {
            while (left-- > 0) if (!response.write(part)) return void response.once('drain', more);
            response.end();
         };
         return more();
      }
      let body = '';
      request.on('data', (part) => (body += part)).on('end', () => {
         if (url.pathname === '/done') {
            write({ case: now.name, page: JSON.parse(body), requests: seen });
            main?.send(JSON.stringify({ done: now.name }));
         }
         send('application/json', JSON.stringify({ method: request.method, length: body.length }));
      });
   });
   const sockets = new WebSocketServer({ noServer: true });
   server.on('upgrade', (request, socket, head) => {
      note(port, request, 'WEBSOCKET');
      sockets.handleUpgrade(request, socket, head, (one) => one.on('message', (data) => one.send(String(data))));
   });
   server.listen(PORTS.get(port), '127.0.0.1');
}
for (const port of PORTS.keys()) answer(port);

const nonce = (count) => {
   const bytes = Buffer.alloc(12);
   bytes.writeBigUInt64BE(BigInt(count), 4);
   return bytes;
};

// Frames: kind (1 byte), stream (4 bytes), then the data. VI: Khung: loại (1 byte), luồng (4 byte), rồi dữ liệu.
const OPEN = 1, OPENED = 2, DATA = 3, WINDOW = 4, CLOSE = 5;
function link(socket) {
   let sent = 0;
   let received = 0;
   const streams = new Map();
   const send = (kind, id, data = Buffer.alloc(0)) => {
      if (socket.readyState !== socket.OPEN) return;
      const head = Buffer.alloc(5);
      head[0] = kind;
      head.writeUInt32BE(id, 1);
      const seal = createCipheriv('aes-256-gcm', DOWN, nonce(sent++));
      socket.send(Buffer.concat([seal.update(head), seal.update(data), seal.final(), seal.getAuthTag()]));
   };
   socket.on('message', (frame) => {
      const open = createDecipheriv('aes-256-gcm', UP, nonce(received++));
      open.setAuthTag(frame.subarray(-16));
      const plain = Buffer.concat([open.update(frame.subarray(0, -16)), open.final()]);
      const [kind, id, data] = [plain[0], plain.readUInt32BE(1), plain.subarray(5)];
      const stream = streams.get(id);
      if (kind === OPEN) {
         const port = PORTS.get(data.length === 2 ? data.readUInt16BE() : 0);
         if (!port) return send(CLOSE, id);
         const made = { tcp: connect(port, '127.0.0.1'), credit: CREDIT, waiting: [] };
         streams.set(id, made);
         made.pass = () => {
            while (made.waiting.length && made.credit > 0) {
               const part = made.waiting[0].subarray(0, Math.min(PART, made.credit));
               made.waiting[0] = made.waiting[0].subarray(part.length);
               if (!made.waiting[0].length) made.waiting.shift();
               made.credit -= part.length;
               send(DATA, id, part);
            }
            if (made.waiting.length) made.tcp.pause();
            else if (made.ended) send(CLOSE, id), streams.delete(id);
            else made.tcp.resume();
         };
         made.tcp.on('connect', () => send(OPENED, id));
         made.tcp.on('data', (part) => (made.waiting.push(part), made.pass()));
         made.tcp.on('error', () => {});
         made.tcp.on('close', () => ((made.ended = true), made.pass()));
      } else if (kind === DATA && stream) stream.tcp.write(data, () => send(WINDOW, id, Buffer.from(Uint32Array.of(data.length).buffer).swap32()));
      else if (kind === WINDOW && stream) (stream.credit += data.readUInt32BE()), stream.pass();
      else if (kind === CLOSE && stream) stream.tcp.destroy(), streams.delete(id);
   });
   socket.on('close', () => streams.forEach(({ tcp }) => tcp.destroy()));
}

new WebSocketServer({ host: '127.0.0.1', port: LINK }).on('connection', (socket, request) => {
   socket.on('error', () => {});
   if (request.url === '/link') return link(socket);
   main = socket;
   socket.on('message', (data) => {
      const said = JSON.parse(String(data));
      if (said.log) write(said.log);
      else socket.send(String(data));
   });
});
console.log('ready');

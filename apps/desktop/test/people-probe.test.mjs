// Throwaway: what Electron does with a session's cookies (DTD-2419). VI: Bài thử tạm: Electron làm gì với cookie của phiên (DTD-2419).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { WebSocketServer } from 'ws';
import { openWorkspaceApp } from './workspace-app.mjs';

const seen = [];
let turn = 0;
let lose = false;
const jar = () => [`flowie_access=a${turn}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900`, `flowie_refresh=r${turn}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`];
const web = createServer(async (request, answer) => {
   const chunks = [];
   for await (const chunk of request) chunks.push(chunk);
   seen.push({ at: `${request.method} ${request.url}`, cookie: request.headers.cookie ?? '', type: request.headers['content-type'] ?? '', body: Buffer.concat(chunks).toString('latin1') });
   if (request.url === '/f/start') return answer.setHeader('content-type', 'text/html').end('<title>in</title><script>location.href="/f/api/callback"</script>');
   if (request.url === '/f/api/callback') return answer.writeHead(302, { location: '/f/', 'set-cookie': jar() }).end();
   if (request.url === '/f/api/refresh') {
      turn += 1;
      if (lose) return request.socket.destroy();
      return answer.setHeader('set-cookie', jar()).end('{}');
   }
   answer.end('{"data":1}');
});
const sockets = new WebSocketServer({ noServer: true });
web.on('upgrade', (request, socket, head) => {
   seen.push({ at: `WS ${request.url}`, cookie: request.headers.cookie ?? '', origin: request.headers.origin });
   sockets.handleUpgrade(request, socket, head, (one) => (one.send('{"type":"chat.read"}'), one.on('message', () => one.close(4401))));
});
let work, base;
before(async () => {
   await new Promise((done) => web.listen(0, '127.0.0.1', done));
   base = `http://127.0.0.1:${web.address().port}/f`;
   work = await openWorkspaceApp({ make: async (_repository, git) => void git('commit', '-q', '--allow-empty', '-m', 'first') });
});
after(async () => {
   await work?.end();
   web.closeAllConnections();
   web.close();
});

test('the cookies of a refused redirect are kept, and the page is never asked for', async () => {
   const names = await work.app.evaluate(async ({ BrowserWindow, session }, base) => {
      const pages = session.fromPartition('persist:probe');
      const window = new BrowserWindow({ show: false, webPreferences: { session: pages } });
      const stopped = new Promise((done) => window.webContents.on('will-redirect', (event) => event.url === `${base}/` && (event.preventDefault(), done())));
      void window.loadURL(`${base}/start`).catch(() => {});
      await stopped;
      const got = (await pages.cookies.get({ url: base })).map(({ name, value, expirationDate }) => [name, value, Math.round(expirationDate - Date.now() / 1000)]);
      window.destroy();
      return got;
   }, base);
   console.log('cookies', names);
   assert.deepEqual(names.map(([name, value]) => `${name}=${value}`).sort(), ['flowie_access=a0', 'flowie_refresh=r0']);
   assert.ok(!seen.some(({ at }) => at === 'GET /f/'));
});

test('a request, a refresh, a file and the socket use the same cookies', async () => {
   const said = await work.app.evaluate(async ({ net, session }, base) => {
      const pages = session.fromPartition('persist:probe');
      const ask = (path, more) => pages.fetch(base + path, { credentials: 'include', ...more }).then((answer) => answer.text());
      await ask('/api/list');
      await ask('/api/refresh', { method: 'POST' });
      await ask('/api/json', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"content":"chào"}' });
      const form = new FormData();
      form.append('file', new Blob([Uint8Array.from([0, 1, 254, 255])], { type: 'image/png' }), 'ảnh.png');
      await ask('/api/files', { method: 'POST', body: form });
      const socket = new net.WebSocket(`${base.replace('http', 'ws')}/api/stream?workspaceId=w`, { session: pages, useSessionCookies: true });
      return new Promise((done) => {
         const got = [];
         socket.onmessage = ({ data }) => (got.push(data), socket.send('ping'));
         socket.onclose = ({ code }) => done([...got, code]);
         socket.onerror = () => got.push('error');
      });
   }, base);
   console.log(said, seen.slice(-5));
   assert.deepEqual(said, ['{"type":"chat.read"}', 4401]);
   const find = (at) => seen.find((one) => one.at === at);
   assert.match(find('GET /f/api/list').cookie, /flowie_access=a0/);
   assert.match(find('POST /f/api/refresh').cookie, /flowie_refresh=r0/);
   assert.match(find('WS /f/api/stream?workspaceId=w').cookie, /flowie_access=a1/);
   assert.match(find('POST /f/api/files').type, /multipart\/form-data; boundary=/);
   assert.ok(find('POST /f/api/files').body.includes('\x00\x01\xfe\xff'));
});

test('a refresh whose answer is lost is not asked for twice by the network itself', async () => {
   lose = true;
   const before = seen.length;
   const said = await work.app.evaluate(({ session }, base) => session.fromPartition('persist:probe').fetch(`${base}/api/refresh`, { method: 'POST', credentials: 'include' }).then(() => 'answered', (cause) => String(cause)), base);
   console.log('lost:', said, 'asked', seen.length - before, 'times');
   assert.equal(seen.length - before, 1);
});

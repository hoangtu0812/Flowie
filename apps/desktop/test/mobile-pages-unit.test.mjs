// Which web pages of this computer a phone may see (DTD-2415), asked by phones that speak the real protocol to the real phone server: each
// port is allowed by itself and for one phone, Flowie's own never, and everything that takes the right away does so at once.
// VI: Điện thoại được xem trang web nào của máy này (DTD-2415), hỏi bằng điện thoại nói đúng giao thức với đúng server điện thoại: từng cổng được
// VI: cho phép riêng và cho riêng một điện thoại, cổng của Flowie thì không bao giờ, và mọi cách lấy lại quyền đều có tác dụng ngay.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { freePort } from './free-port.mjs';

process.env.FLOWIE_MOBILE_PORT = String(await freePort());
const OWN = Number(process.env.FLOWIE_MOBILE_PORT);
const { MobileServer } = createRequire(import.meta.url)('../dist/mobile/server.js');
const { phone, P } = await import('./phone.mjs');
const keys = { seal: async (text) => `sealed:${text}`, open: async (sealed) => sealed.replace(/^sealed:/, '') };

// A computer with one paired phone, and what is needed to pair another or to start the computer again.
// VI: Một máy tính với một điện thoại đã ghép, và những gì cần để ghép thêm hay khởi động lại máy tính.
async function computer(t, host = {}) {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-pages-'));
   const asked = [];
   const made = [];
   const start = (seal = keys) => {
      const server = new MobileServer(folder, { call: async (method) => void asked.push(method), ...host }, seal);
      made.push(server);
      return server;
   };
   t.after(async () => {
      for (const server of made) server.close();
      await rm(folder, { recursive: true, force: true });
   });
   const server = start();
   const pair = async (name) => {
      const offer = P.decodeOffer((await server.offer()).url);
      const one = await phone(OWN, offer, undefined, { name });
      return { ...one, id: one.welcome.device, offer };
   };
   const log = async () => (await readFile(join(folder, 'mobile-audit.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
   return { server, start, pair, log, asked, mine: await pair('Mine') };
}

test('a phone sees a port only after it was allowed, for itself alone, until it is taken back', async (t) => {
   const { server, pair, mine, asked } = await computer(t);
   const other = await pair('Other');
   assert.deepEqual(await mine.call('mobile.pages'), { may: true, ports: [] });
   assert.equal(server.mayOpenPage(mine.id, 3000), false);
   assert.deepEqual(await mine.call('mobile.allowPage', 8000), { may: true, ports: [8000] });
   assert.deepEqual(await mine.call('mobile.allowPage', 3000), { may: true, ports: [3000, 8000] });
   assert.deepEqual([server.mayOpenPage(mine.id, 3000), server.mayOpenPage(mine.id, 3001)], [true, false]);
   assert.deepEqual(await other.call('mobile.pages'), { may: true, ports: [] });
   assert.equal(server.mayOpenPage(other.id, 3000), false);
   assert.deepEqual(await mine.call('mobile.forbidPage', 3000), { may: true, ports: [8000] });
   assert.equal(server.mayOpenPage(mine.id, 3000), false);
   // Taken back at the computer. VI: Tắt từ máy tính.
   assert.deepEqual(server.forbidPage(mine.id, 8000).devices.map(({ name, ports }) => [name, ports]), [['Mine', []], ['Other', []]]);
   assert.equal(server.mayOpenPage(mine.id, 8000), false);
   assert.deepEqual(asked, [], 'nothing else of the computer hears of it');
});

test('only a port number from 1024 to 65535 can be allowed', async (t) => {
   const { server, mine } = await computer(t);
   for (const bad of [80, 1023, 65536, 3000.5, -3000, '3000', 'localhost:3000', '192.0.2.1', null, [3000], { port: 3000 }]) {
      await assert.rejects(mine.call('mobile.allowPage', bad), /from 1024 to 65535/, JSON.stringify(bad));
   }
   assert.deepEqual(server.pages.ports(mine.id), []);
   assert.deepEqual((await mine.call('mobile.allowPage', 1024)).ports, [1024]);
   assert.deepEqual((await mine.call('mobile.allowPage', 65535)).ports, [1024, 65535]);
});

test("Flowie's own ports are never allowed, nor opened when a port became Flowie's later", async (t) => {
   const debug = [9229];
   const { server, mine } = await computer(t, { ownPorts: () => debug });
   for (const own of [OWN, 6780, 9229]) await assert.rejects(mine.call('mobile.allowPage', own), /Flowie’s own/, String(own));
   await mine.call('mobile.allowPage', 9333);
   assert.equal(server.mayOpenPage(mine.id, 9333), true);
   debug.push(9333);
   assert.equal(server.mayOpenPage(mine.id, 9333), false);
   assert.deepEqual((await mine.call('mobile.pages')).ports, []);
});

test('turning the switch off forgets every port, lasts, and only the computer can turn it', async (t) => {
   const { server, start, mine } = await computer(t);
   await mine.call('mobile.allowPage', 3000);
   assert.equal(server.status().pages, true);
   assert.equal(server.allowPages(false).pages, false);
   assert.deepEqual(await mine.call('mobile.pages'), { may: false, ports: [] });
   await assert.rejects(mine.call('mobile.allowPage', 3000), /does not let phones see its web pages/);
   await assert.rejects(mine.call('mobile.allowPages', true), /Not allowed/);
   assert.equal(start().status().pages, false);
   // Kept when the key is lost and every phone must pair again. VI: Còn nguyên khi khoá bị mất và mọi điện thoại phải ghép lại.
   const lost = start({ ...keys, open: async () => undefined });
   await lost.unlock();
   assert.equal(lost.status().pages, false);
   server.allowPages(true);
   assert.deepEqual(await mine.call('mobile.pages'), { may: true, ports: [] });
   // The switch is asked at each opening too, not only through what it forgot. VI: Công tắc cũng được hỏi ở mỗi lần mở, không chỉ qua việc nó đã xoá.
   await mine.call('mobile.allowPage', 3000);
   server.saved.noPages = true;
   assert.equal(server.mayOpenPage(mine.id, 3000), false);
});

test('a removed phone, phones turned off and a new start of the computer leave no port allowed', async (t) => {
   const { server, start, pair, mine } = await computer(t);
   const other = await pair('Other');
   for (const one of [mine, other]) await one.call('mobile.allowPage', 3000);
   server.revoke(mine.id);
   assert.equal(await mine.closed, 4001);
   assert.deepEqual([server.pages.ports(mine.id), server.mayOpenPage(mine.id, 3000), server.mayOpenPage(other.id, 3000)], [[], false, true]);
   assert.equal(start().mayOpenPage(other.id, 3000), false);
   await server.enable(false);
   assert.deepEqual([server.pages.ports(other.id), server.mayOpenPage(other.id, 3000)], [[], false]);
   // Each is asked by itself, even with a port still in the list. VI: Từng điều được hỏi riêng, kể cả khi danh sách vẫn còn cổng.
   server.pages.allow(other.id, 3000);
   assert.equal(server.mayOpenPage(other.id, 3000), false);
   server.saved.enabled = true;
   assert.equal(server.mayOpenPage(other.id, 3000), true);
   server.saved.devices = [];
   assert.equal(server.mayOpenPage(other.id, 3000), false);
});

test('the log says who allowed or took back which port, and never what else was sent', async (t) => {
   const { server, mine, log } = await computer(t);
   await mine.call('mobile.pages', 'http://localhost:3000/secret');
   await mine.call('mobile.allowPage', 3000);
   await assert.rejects(mine.call('mobile.allowPage', 'http://localhost:3000/secret'));
   await assert.rejects(mine.call('mobile.allowPage', OWN));
   await mine.call('mobile.forbidPage', 3000);
   server.forbidPage(mine.id, 3000);
   server.allowPages(false);
   const lines = (await log()).filter(({ event, method }) => ['page', 'pages'].includes(event) || /page/i.test(method ?? ''));
   assert.doesNotMatch(JSON.stringify(lines), /secret|localhost/);
   assert.deepEqual(
      lines.map(({ name, event, method, args, port, allowed }) => [name, event, method ?? port, args?.[0] ?? port ?? allowed, allowed]),
      [
         ['Mine', 'call', 'mobile.pages', undefined, undefined],
         ['Mine', 'call', 'mobile.allowPage', 3000, undefined],
         ['Mine', 'page', 3000, 3000, true],
         ['Mine', 'call', 'mobile.allowPage', 'not a port', undefined],
         ['Mine', 'refused', 'mobile.allowPage', undefined, undefined],
         ['Mine', 'call', 'mobile.allowPage', OWN, undefined],
         ['Mine', 'refused', 'mobile.allowPage', OWN, undefined],
         ['Mine', 'call', 'mobile.forbidPage', 3000, undefined],
         ['Mine', 'page', 3000, 3000, false],
         ['Mine', 'page', 3000, 3000, false],
         [undefined, 'pages', undefined, false, false],
      ]
   );
});

// A new place that opens a port must be kept from phones (`ownPorts` in daemon.ts, or a pipe) before it is added here.
// VI: Nơi mới mở cổng phải được chặn khỏi điện thoại trước (`ownPorts` trong daemon.ts, hoặc dùng pipe) rồi mới thêm vào đây.
test('Flowie opens ports only where phones are kept from them', async () => {
   const root = fileURLToPath(new URL('../src', import.meta.url));
   const found = [];
   for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.[cm]?[jt]sx?$/.test(entry.name)) continue;
      const file = join(entry.parentPath, entry.name);
      const text = await readFile(file, 'utf8');
      for (const [what] of text.matchAll(/\b(?:create(?:Secure)?Server|createSocket|new (?:WebSocketServer|Server)|inspector\.open|(?:has|append)Switch)\((?:'[\w-]*')?/g)) {
         found.push(`${relative(root, file).split(sep).join('/')} ${what}`);
      }
   }
   assert.deepEqual(found.sort(), [
      'daemon-link.ts hasSwitch(\'remote-debugging-port\'',
      'daemon.ts createServer(',
      "main.ts appendSwitch('disable-blink-features'",
      'mobile/server.ts new WebSocketServer(',
   ]);
});

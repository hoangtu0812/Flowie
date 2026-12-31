// Asks may-tinh.mjs the way it should not be asked: a wrong code, a second phone, silence, noise; and that it opens one port and ends by itself.
// VI: Gọi may-tinh.mjs theo những cách không được phép: sai mã, điện thoại thứ hai, im lặng, dữ liệu rác; và nó chỉ mở một cổng, tự kết thúc.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { connect } from 'node:net';

const start = async (env = {}, ...args) => {
   const child = spawn(process.execPath, [new URL('may-tinh.mjs', import.meta.url).pathname, ...args], { env: { ...process.env, ...env } });
   let text = '';
   child.stdout.on('data', (part) => (text += part));
   child.stderr.on('data', (part) => (text += part));
   const ended = new Promise((done) => child.on('exit', () => done(text)));
   while (!/tự tắt/.test(text)) await new Promise((done) => setTimeout(done, 50));
   return { child, ended, code: /: {2}([A-Z2-9-]{19})/.exec(text)[1].replaceAll('-', ''), text: () => text };
};
// What the computer answers to a hello: its first sealed byte, or 'closed'. VI: Máy tính đáp lời chào thế nào: byte đã mã hoá đầu tiên, hoặc 'closed'.
const hello = (code, self) => new Promise((done) => {
   const socket = connect(16780, '127.0.0.1');
   const mine = randomBytes(32);
   let rest = Buffer.alloc(0);
   let down;
   socket.on('error', () => {}).on('close', () => done('closed')).on('connect', () => socket.write(mine));
   socket.on('data', (part) => {
      rest = Buffer.concat([rest, part]);
      if (!down && rest.length >= 32) {
         const key = (way) => createHmac('sha256', code).update(mine).update(rest.subarray(0, 32)).update(way).digest();
         down = key('down');
         const seal = createCipheriv('aes-256-gcm', key('up'), Buffer.alloc(12));
         const body = Buffer.concat([seal.update(Buffer.concat([Buffer.alloc(5), self])), seal.final(), seal.getAuthTag()]);
         const size = Buffer.alloc(4);
         size.writeUInt32BE(body.length);
         rest = rest.subarray(32);
         socket.write(Buffer.concat([size, body]));
      } else if (down && rest.length >= 25) {
         const open = createDecipheriv('aes-256-gcm', down, Buffer.alloc(12));
         open.setAuthTag(rest.subarray(9, 25));
         done(Buffer.concat([open.update(rest.subarray(4, 9)), open.final()])[0]);
         socket.destroy();
      }
   });
});
const raw = (bytes) => new Promise((done) => {
   const socket = connect(16780, '127.0.0.1').on('error', () => {}).on('close', () => done('closed')).on('data', () => {});
   if (bytes) socket.write(bytes);
});

const one = await start();
const self = randomBytes(16);
const ports = execFileSync('ss', ['-lntpH'], { encoding: 'utf8' }).split('\n').filter((line) => line.includes(`pid=${one.child.pid},`));
assert.equal(ports.length, 1, ports.join('\n'));
assert.match(ports[0], /0\.0\.0\.0:16780/);
assert.equal(await hello('A'.repeat(16), self), 'closed');
assert.equal(await hello(one.code, self), 0);
assert.equal(await hello(one.code, self), 0, 'the same phone comes again');
assert.equal(await hello(one.code, randomBytes(16)), 'closed', 'another phone');
assert.equal(await raw(), 'closed', 'one that says nothing');
assert.equal(await raw(Buffer.concat([randomBytes(32), Buffer.from('GET / HTTP/1.1\r\n\r\n')])), 'closed');
for (let at = 0; at < 6; at++) await hello('B'.repeat(16), self);
assert.match(await one.ended, /Quá nhiều lần sai mã/);
const usb = await start({ THU_MS: '1500' }, '--usb');
assert.match(execFileSync('ss', ['-lntH'], { encoding: 'utf8' }), /127\.0\.0\.1:16780/);
assert.notEqual(usb.code, one.code);
assert.match(await usb.ended, /Hết giờ/);
console.log('may-tinh.mjs: ok');

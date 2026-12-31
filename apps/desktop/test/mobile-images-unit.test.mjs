// Chat images from a phone without the app (DTD-1761): only images of that very chat are taken, read by
// their content, and no path of the computer reaches the phone or the audit log.
// So for the images of a terminal (DTD-2272), which only that terminal gets.
// VI: Ảnh chat từ điện thoại, không cần app (DTD-1761): chỉ nhận ảnh của đúng chat đó, xét theo nội dung file, và
// VI: không đường dẫn nào của máy tính tới điện thoại hay nhật ký. Ảnh cho terminal (DTD-2272) cũng vậy, và chỉ terminal đó nhận được.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const { Attachments, MOST_IMAGE_BYTES } = require('../dist/ai/attachments.js');
const { PhoneImages, TerminalImages, withoutPaths } = require('../dist/mobile/images.js');
const { MobileServer } = require('../dist/mobile/server.js');
const { quoteForShell } = require('../dist/ai/agents.js');

const home = mkdtempSync(join(tmpdir(), 'flowie-images-'));
after(() => rmSync(home, { recursive: true, force: true }));
const root = join(home, 'ai-attachments');
const [mine, other] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
const images = new PhoneImages(new Attachments(root), (id) => id === mine || id === other, async () => undefined);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const base64 = png.toString('base64');
const save = (chat, name, data, to = images) => to.save(chat, name, 'u', data, true);
const refused = /does not have this image/;

test('an image is kept for its chat and named by a reference, never by a path', async () => {
   const sent = save(mine, '../../Ảnh kho.png', base64);
   assert.equal(sent.mime, 'image/png');
   assert.ok(!JSON.stringify(sent).includes(home));
   assert.ok(!/[\\/]/.test(sent.ref));
   const [file] = images.take(mine, [sent.ref]);
   assert.deepEqual(readFileSync(file.path), png);
   assert.equal(await images.thumbnail(mine, sent.ref), `data:image/png;base64,${base64}`);
});

test('a path outside, `..`, another chat and a link are refused', async () => {
   const theirs = save(other, 'theirs.png', base64).ref;
   const folder = join(root, mine);
   mkdirSync(folder, { recursive: true });
   const secret = join(home, 'secret.png');
   writeFileSync(secret, png);
   const refs = [theirs, `../${other}/${theirs}`, '..', '', '/etc/hosts', secret, 'C:\\secret.png', '00000000-a.png:b', { path: secret }, 7];
   // Windows makes links only for an administrator. VI: Windows chỉ cho quản trị viên tạo liên kết.
   if (process.platform !== 'win32') {
      symlinkSync(secret, join(folder, '00000000-link.png'));
      refs.push('00000000-link.png');
      const linked = '33333333-3333-4333-8333-333333333333';
      symlinkSync(join(root, other), join(root, linked));
      const open = new PhoneImages(new Attachments(root), () => true, async () => undefined);
      assert.throws(() => open.take(linked, [theirs]), refused);
      assert.throws(() => open.take(`../ai-attachments/${other}`, [theirs]), refused);
   }
   for (const ref of refs) {
      assert.throws(() => images.take(mine, [ref]), refused, String(ref));
      assert.equal(await images.thumbnail(mine, ref), '');
   }
   assert.throws(() => images.take('44444444-4444-4444-8444-444444444444', [theirs]), /not open/);
   assert.throws(() => save('../x', 'a.png', base64), /not open/);
   // One bad image stops the whole message. VI: Một ảnh sai là cả tin nhắn không được gửi.
   const good = save(mine, 'good.png', base64).ref;
   assert.throws(() => images.take(mine, [good, theirs]), refused);
});

test('the content decides the type, and size and count are limited', () => {
   const before = readdirSync(join(root, mine)).length;
   assert.throws(() => save(mine, 'a.png', Buffer.from('#!/bin/sh').toString('base64')), /Only PNG/);
   assert.throws(() => save(mine, 'a.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')), /Only PNG/);
   assert.throws(() => save(mine, 'a.png', undefined), /Only PNG/);
   assert.throws(() => save(mine, 'big.png', Buffer.concat([png, Buffer.alloc(MOST_IMAGE_BYTES)]).toString('base64')), /at most 5 MB/);
   assert.equal(readdirSync(join(root, mine)).length, before);
   writeFileSync(join(root, mine, '00000000-notes.png'), 'plain text');
   assert.throws(() => images.take(mine, ['00000000-notes.png']), refused);
   const ref = save(mine, 'a.png', base64).ref;
   assert.equal(images.take(mine, Array(5).fill(ref)).length, 5);
   assert.throws(() => images.take(mine, Array(6).fill(ref)), /At most 5/);
   assert.throws(() => images.take(mine, ref), /At most 5/);
   for (const [bytes, mime] of [['\xff\xd8\xff\xe0', 'image/jpeg'], ['GIF89a', 'image/gif'], ['RIFF\0\0\0\0WEBP', 'image/webp']]) {
      assert.equal(save(mine, 'x', Buffer.from(bytes, 'latin1').toString('base64')).mime, mime);
   }
});

test('an image comes in parts, kept apart by upload, and too much is refused before the end', () => {
   assert.equal(images.save(mine, 'a.png', 'one', base64.slice(0, 50), false), null);
   assert.equal(images.save(mine, 'b.png', 'two', base64.slice(0, 31), false), null);
   assert.equal(images.save(mine, 'b.png', 'two', base64.slice(31), true).size, png.length);
   const { ref } = images.save(mine, 'a.png', 'one', base64.slice(50), true);
   assert.deepEqual(readFileSync(images.take(mine, [ref])[0].path), png);
   const part = 'A'.repeat(4 * 1024 * 1024);
   images.save(mine, 'c.png', 'big', part, false);
   assert.throws(() => images.save(mine, 'c.png', 'big', part, false), /at most 5 MB/);
   // Parts left behind make room for new uploads. VI: Phần bị bỏ lại nhường chỗ cho lượt mới.
   for (let n = 0; n < 11; n++) images.save(mine, 'd.png', `left-${n}`, base64.slice(0, 8), false);
   assert.throws(() => images.save(mine, 'd.png', 'left-0', base64.slice(8), true), /Only PNG/);
   assert.equal(images.save(mine, 'd.png', 'left-10', base64.slice(8), true).size, png.length);
});

test('an older phone app sends no images and goes on working', () => {
   assert.deepEqual(images.take(mine, undefined), []);
   assert.deepEqual(images.take('never opened', undefined), []);
});

// Terminals as the daemon has them: which run, and what was pasted into each. VI: Terminal như daemon có: cái nào đang chạy, và đã dán gì vào từng cái.
function desk(name, agents = []) {
   const folder = join(home, name);
   const running = new Set([mine, other]);
   const pasted = [];
   const ptys = { isAlive: (id) => running.has(id), paste: (id, text) => running.has(id) && !!pasted.push([id, text]) };
   return { folder, running, pasted, images: new TerminalImages(folder, ptys, (id) => agents.includes(id)) };
}
// The path in what was pasted, as the shell of this system reads it. VI: Đường dẫn trong phần đã dán, theo cách shell của hệ này đọc.
const pathIn = (text) => (assert.match(text, /^'.*' $/), text.slice(1, -2).replaceAll(process.platform === 'win32' ? "''" : "'\\''", "'"));

test('an image for a terminal is put there as a path that a space does not break, one after the other, without Enter', () => {
   const { folder, pasted, images } = desk("Tu's images");
   assert.equal(images.add(mine, 'a', base64.slice(0, 50), false), null);
   assert.deepEqual(pasted, []);
   // The phone is told nothing about where it is. VI: Điện thoại không được cho biết nó nằm ở đâu.
   assert.equal(images.add(mine, 'a', base64.slice(50), true), null);
   const jpeg = Buffer.from('\xff\xd8\xff\xe0', 'latin1');
   images.add(mine, 'b', jpeg.toString('base64'), true);
   assert.deepEqual(pasted.map(([id]) => id), [mine, mine]);
   const [first, second] = pasted.map(([, text]) => pathIn(text));
   assert.deepEqual([readFileSync(first), readFileSync(second)], [png, jpeg]);
   assert.ok(first.startsWith(folder) && first.endsWith('.png') && second.endsWith('.jpeg'));
   assert.ok(!pasted.some(([, text]) => /[\r\n]/.test(text)));
   // Nothing in it reads as a task's id. VI: Không có gì trong đó bị đọc thành mã task.
   assert.doesNotMatch(first.slice(folder.length), /\b[a-z][a-z0-9]{1,9}-\d{1,6}\b/i);
});

test('an agent gets a path with a quote in it the way it reads one', () => {
   const { folder, pasted, images } = desk("O'Brien", [mine]);
   for (const id of [mine, other]) images.add(id, 'a', base64, true);
   const [toAgent, toShell] = pasted.map(([, text]) => text);
   assert.ok(toAgent.startsWith(`"${folder}`) && toAgent.endsWith('.png" '), toAgent);
   assert.equal(toShell, `${quoteForShell(pathIn(toShell))} `);
});

test('a terminal that is closed gets no image, and its own images go with it', () => {
   const { folder, running, pasted, images } = desk('closing');
   for (const id of [mine, other]) images.add(id, 'a', base64, true);
   images.add(mine, 'half', base64.slice(0, 50), false);
   running.delete(mine);
   images.forget(mine);
   const [gone, stays] = pasted.map(([, text]) => pathIn(text));
   assert.deepEqual([existsSync(gone), existsSync(stays)], [false, true]);
   for (const id of [mine, `../${other}`, other.replaceAll('-', ''), '', undefined, { id: other }]) assert.throws(() => images.add(id, 'half', base64.slice(50), true), /closed/);
   assert.equal(pasted.length, 2);
   assert.equal(readdirSync(folder).length, 1);
   // What a daemon that was cut off left behind goes as the next one starts. VI: Những gì daemon bị ngắt để lại sẽ mất khi daemon sau khởi động.
   desk('closing');
   assert.ok(!existsSync(folder));
});

test('records, the queue and a whole chat lose their paths on the way to the phone', () => {
   const attachments = [{ name: 'a.png', mime: 'image/png', size: 3, path: join(root, mine, '00000000-a.png') }];
   const record = { kind: 'user', id: 'r', text: '', attachments };
   const chat = withoutPaths({ status: 'idle', records: [record, { kind: 'text', id: 't', text: 'x' }], queued: [{ id: 'q', text: 'x', attachments }] });
   assert.ok(!JSON.stringify(chat).includes(mine));
   assert.deepEqual(chat.records[0].attachments, [{ name: 'a.png', mime: 'image/png', size: 3, ref: '00000000-a.png' }]);
   assert.equal(chat.queued[0].attachments[0].ref, '00000000-a.png');
   assert.equal(withoutPaths(record).attachments[0].path, undefined);
   // What the app itself keeps stays whole. VI: Bản của chính app vẫn nguyên.
   assert.ok(record.attachments[0].path);
   assert.equal(withoutPaths('text'), 'text');
   // What a move says of its files: no name of one that may hold secrets. VI: Phần nói về file của lần chuyển: không nêu tên file có thể chứa bí mật.
   const [env, note] = [{ path: '.env', why: 'conflict' }, { path: 'notes.txt', why: 'dirty' }];
   const state = withoutPaths({ status: 'idle', next: { to: 'x', keep: 'take', files: ['.env', 'a.ts'], seen: ['a.ts', 'certs/me.pem'] }, stuck: { to: 'x', files: [env, note] }, records: [{ kind: 'note', moved: { from: 'a', to: 'b', count: 2, files: ['.env', 'a.ts'] } }] });
   assert.deepEqual([state.next, state.stuck, state.records[0].moved], [{ to: 'x', keep: 'take', files: ['a.ts'], seen: ['a.ts'] }, { to: 'x', files: [note] }, { from: 'a', to: 'b', count: 2, files: ['a.ts'] }]);
   assert.match(withoutPaths({ stuck: { to: 'x', files: [env] } }).stuck.said, /\nFiles that may hold secrets cannot go there/);
   assert.deepEqual(withoutPaths({ stuck: { to: 'x', said: 'A\nB', held: true } }), { stuck: { to: 'x', said: 'A\nB', held: true } });
});

test('the phone server passes image calls on and logs only their length', async () => {
   const calls = [];
   const server = new MobileServer(home, { call: async (method, args) => void calls.push([method, args.length]) });
   const sent = [];
   const session = { socket: { OPEN: 1, readyState: 1, send: (m) => sent.push(m) }, channel: { seal: (m) => m }, device: { id: 'a', name: 'Phone' }, dropped: new Set() };
   server.sessions.add(session);
   await server.call(session, { type: 'call', id: 1, method: 'chat.attach', args: [mine, 'a.png', 'u', base64, true] });
   await server.call(session, { type: 'call', id: 2, method: 'chat.attachment', args: [mine, 'ref'] });
   await server.call(session, { type: 'call', id: 3, method: 'pty.attach', args: [mine, 'u', base64, true] });
   assert.deepEqual(calls, [['chat.attach', 5], ['chat.attachment', 2], ['pty.attach', 4]]);
   const log = readFileSync(join(home, 'mobile-audit.log'), 'utf8');
   assert.ok(!log.includes(base64.slice(0, 40)));
   assert.equal(log.split(`${base64.length} chars`).length, 3);
});

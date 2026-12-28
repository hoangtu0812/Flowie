// The size of a terminal a phone shows (DTD-2139), with a stand-in for the terminal process: a phone borrows the size, the
// window's own size waits, it comes back once every phone is gone or the person takes it back, and each piece of output keeps the
// size it was made for. Also what a paste looks like to a program that asked to be told of one (DTD-2272).
// VI: Cỡ của terminal mà điện thoại đang hiện (DTD-2139), với bản giả của tiến trình terminal: điện thoại mượn cỡ, cỡ của cửa sổ phải
// VI: chờ, cỡ đó quay lại khi mọi điện thoại đã đi hoặc người dùng lấy lại, và mỗi đoạn output giữ cỡ mà nó được in cho. Cả dạng của
// VI: một lần dán khi chương trình đã yêu cầu được báo (DTD-2272).
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder, Ptys;
before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-pty-size-')));
   const electron = join(folder, 'electron.mjs');
   await writeFile(electron, 'export const utilityProcess = { fork: () => globalThis.madeTerminal() };\n');
   const file = join(folder, 'pty.mjs');
   await build({
      entryPoints: ['src/ai/pty.ts'],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: file,
      logLevel: 'silent',
      alias: { electron },
      banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const __dirname = ${JSON.stringify(folder)};` },
   });
   ({ Ptys } = await import(pathToFileURL(file).href));
});
after(() => rm(folder, { recursive: true, force: true }));

// Answers a size as terminal.ts does: once it is set, in line with the output. VI: Trả lời cỡ như terminal.ts: sau khi đã đặt, đúng thứ tự với output.
class Terminal extends EventEmitter {
   sizes = [];
   typed = [];
   postMessage(message) {
      if (typeof message === 'string') this.typed.push(message);
      if (!message?.cols || message.cwd) return;
      this.sizes.push(`${message.cols}x${message.rows}`);
      this.emit('message', { cols: message.cols, rows: message.rows });
   }
   kill() {}
}
async function terminal() {
   const made = new Terminal();
   globalThis.madeTerminal = () => made;
   const events = [];
   const ptys = new Ptys((...event) => events.push(event), () => {});
   const options = { worktreeId: 'w', paneKey: 'p', cwd: homedir(), cols: 160, rows: 40 };
   const { id } = await ptys.spawn(options);
   return { ptys, id, made, events, again: () => ptys.spawn({ ...options, ptyId: id }), sized: () => events.filter(([channel]) => channel === 'ai:pty:size').map(([, , ...size]) => size) };
}
const phone = { id: 'one', name: 'Pixel' };
const tablet = { id: 'two', name: 'Tab' };

test('a phone borrows the size, the window waits, and gets back the size it has by then', async () => {
   const { ptys, id, made, sized } = await terminal();
   assert.equal(ptys.lend(id, phone, { cols: 48, rows: 30 }), true);
   ptys.resize(id, 120, 35);
   assert.deepEqual(made.sizes, ['48x30']);
   assert.equal(ptys.rowsOf(id), 30);
   ptys.lend(id, phone);
   ptys.lend(id, phone);
   assert.deepEqual(made.sizes, ['48x30', '120x35']);
   assert.deepEqual(sized(), [[48, 30, 'Pixel'], [120, 35, undefined]]);
});

test('the last of two phones counts, and the other gets its size when that one goes', async () => {
   const { ptys, id, made } = await terminal();
   ptys.lend(id, phone, { cols: 48, rows: 30 });
   ptys.lend(id, tablet, { cols: 90, rows: 50 });
   ptys.lend(id, tablet);
   ptys.lend(id, phone);
   assert.deepEqual(made.sizes, ['48x30', '90x50', '48x30', '160x40']);
});

test('the person at the computer takes the size back, and a phone leaving later changes nothing', async () => {
   const { ptys, id, made } = await terminal();
   ptys.lend(id, phone, { cols: 48, rows: 30 });
   ptys.takeBack(id);
   ptys.lend(id, phone);
   assert.deepEqual(made.sizes, ['48x30', '160x40']);
});

test('each piece of output keeps its size, for the phone and for a window that opens the terminal again', async () => {
   const { ptys, id, made, again } = await terminal();
   made.emit('message', 'wide ');
   made.emit('message', 'still wide');
   assert.equal((await again()).parts, undefined, 'a terminal no phone has shown is as before');
   ptys.lend(id, phone, { cols: 48, rows: 30 });
   made.emit('message', 'narrow');
   const parts = [{ text: 'wide still wide', cols: 160, rows: 40 }, { text: 'narrow', cols: 48, rows: 30 }];
   assert.deepEqual(ptys.history(id, true), { alive: true, replay: '', parts, cols: 48, rows: 30 });
   assert.deepEqual(ptys.history(id), { alive: true, replay: 'wide still widenarrow' }, 'an older phone app gets the text');
   const opened = await again();
   assert.deepEqual([opened.parts, opened.lent.name, opened.replay], [parts, 'Pixel', 'wide still widenarrow']);
});

test('on Windows a window opened at another size than the output was made for gets the size of each piece, elsewhere the text alone', async () => {
   const { ptys, id, made, again } = await terminal();
   made.emit('message', 'wide');
   assert.equal((await again()).parts, undefined, 'one size, the window’s own');
   ptys.resize(id, 90, 40);
   made.emit('message', 'narrow');
   const { parts, replay } = await again();
   assert.equal(replay, 'widenarrow');
   assert.deepEqual(parts, process.platform === 'win32' ? [{ text: 'wide', cols: 160, rows: 40 }, { text: 'narrow', cols: 90, rows: 40 }] : undefined);
});

test('the `%` zsh prints and takes back before a prompt is left out for a window that opens again; any other stays', async () => {
   const { made, again } = await terminal();
   const mark = `\x1b[1m\x1b[7m%\x1b[27m\x1b[1m\x1b[0m${' '.repeat(159)}\r \r`;
   const reset = '\x1b[0m';
   const clear = '\x1b[3J\x1b[H\x1b[2J';
   const ran = '\x1b]133;C;git\x07';
   made.emit('message', `${mark}first\r\n${ran}${mark}second\r\n${clear}${mark}third\r\nno end${mark}fourth\r\n100%\r\n% of ${' '.repeat(20)}x\r\n`);
   const { replay } = await again();
   assert.equal(replay.replaceAll('\x1b[1m\x1b[7m\x1b[0m', reset), `${reset}first\r\n${ran}${reset}second\r\n${clear}${reset}third\r\nno end${mark}fourth\r\n100%\r\n% of ${' '.repeat(20)}x\r\n`);
});

test('the mark goes after a pager and an editor too, and with a sign of the person’s own', async () => {
   for (const before of ['(END)\n\r\x1b[K\x1b[?1l\x1b>', ':q\x1b[?1049l\x1b[23;0;0t\x1b[>4;m']) {
      for (const sign of ['%', '⏎']) {
         const { made, again } = await terminal();
         made.emit('message', `${before}\x1b[7m${sign}\x1b[27m${' '.repeat(159)}\r \rprompt`);
         assert.equal((await again()).replay, `${before}\x1b[7m\x1b[0mprompt`);
      }
   }
   const { made, again } = await terminal();
   made.emit('message', 'working 50%          \r \r');
   assert.equal((await again()).replay, 'working 50%          \r \r', 'a program that goes back over its own line');
});

test('a long screen without the mark is read at once', async () => {
   for (const text of ['\x1b[?1049l'.repeat(50_000), `\n${'\x1b[m'.repeat(133_000)}`, `\n${'\x1b[1m'.repeat(60_000)}%${' '.repeat(100_000)}`]) {
      const { made, again } = await terminal();
      made.emit('message', text);
      const started = performance.now();
      await again();
      assert.ok(performance.now() - started < 1000, `${JSON.stringify(text.slice(0, 12))} took ${performance.now() - started} ms`);
   }
});

test('words are pasted as a paste only while the program asks for that, and never into a terminal that ended', async () => {
   const { ptys, id, made } = await terminal();
   const pasted = () => (assert.equal(ptys.paste(id, 'x y'), true), made.typed.at(-1));
   assert.equal(pasted(), 'x y');
   // Asked for in two pieces, and among other modes. VI: Yêu cầu tới thành hai mảnh, và nằm giữa các mode khác.
   for (const piece of ['\x1b[?20', '04h']) made.emit('message', piece);
   assert.equal(pasted(), '\x1b[200~x y\x1b[201~');
   made.emit('message', 'long '.repeat(100_000));
   assert.equal(pasted(), '\x1b[200~x y\x1b[201~');
   made.emit('message', '\x1b[?2004l');
   assert.equal(pasted(), 'x y');
   made.emit('message', '\x1b[?1004;2004h');
   assert.equal(pasted(), '\x1b[200~x y\x1b[201~');
   const count = made.typed.length;
   made.emit('exit', 0);
   assert.equal(ptys.paste(id, 'x y'), false);
   assert.equal(ptys.paste('gone', 'x y'), false);
   assert.equal(made.typed.length, count);
});

test('a size that is none, too large, or for a terminal that is gone is refused', async () => {
   const { ptys, id, made } = await terminal();
   for (const [cols, rows] of [[0, 5], [1.5, 5], ['80', 24], [100000, 24], [80, 301]]) assert.equal(ptys.lend(id, phone, { cols, rows }), false);
   assert.equal(ptys.lend('gone', phone, { cols: 80, rows: 24 }), false);
   assert.deepEqual(made.sizes, []);
});

// The size of a terminal a phone shows (DTD-2139), with a stand-in for the terminal process: a phone borrows the size, the
// window's own size waits, it comes back once every phone is gone or the person takes it back, and each piece of output keeps the
// size it was made for.
// VI: Cỡ của terminal mà điện thoại đang hiện (DTD-2139), với bản giả của tiến trình terminal: điện thoại mượn cỡ, cỡ của cửa sổ phải
// VI: chờ, cỡ đó quay lại khi mọi điện thoại đã đi hoặc người dùng lấy lại, và mỗi đoạn output giữ cỡ mà nó được in cho.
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
   postMessage(message) {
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
   assert.deepEqual((await again()).parts, [{ text: 'wide still wide', cols: 160, rows: 40 }]);
   ptys.lend(id, phone, { cols: 48, rows: 30 });
   made.emit('message', 'narrow');
   const parts = [{ text: 'wide still wide', cols: 160, rows: 40 }, { text: 'narrow', cols: 48, rows: 30 }];
   assert.deepEqual(ptys.history(id, true), { alive: true, replay: '', parts, cols: 48, rows: 30 });
   assert.deepEqual(ptys.history(id), { alive: true, replay: 'wide still widenarrow' }, 'an older phone app gets the text');
   const opened = await again();
   assert.deepEqual([opened.parts, opened.lent.name, opened.replay], [parts, 'Pixel', 'wide still widenarrow']);
});

test('a window that opens again gets each piece with the width it was printed for, though no phone was there', async () => {
   const { ptys, id, made, again } = await terminal();
   made.emit('message', 'before');
   ptys.resize(id, 126, 37);
   made.emit('message', 'after');
   const { parts, lent } = await again();
   assert.deepEqual([parts, lent], [[{ text: 'before', cols: 160, rows: 40 }, { text: 'after', cols: 126, rows: 37 }], undefined]);
});

test('a size that is none, too large, or for a terminal that is gone is refused', async () => {
   const { ptys, id, made } = await terminal();
   for (const [cols, rows] of [[0, 5], [1.5, 5], ['80', 24], [100000, 24], [80, 301]]) assert.equal(ptys.lend(id, phone, { cols, rows }), false);
   assert.equal(ptys.lend('gone', phone, { cols: 80, rows: 24 }), false);
   assert.deepEqual(made.sizes, []);
});

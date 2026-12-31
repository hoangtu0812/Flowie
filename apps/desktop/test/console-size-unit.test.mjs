// A new size for a terminal of Windows (DTD-2266): what the console prints after it is written here as it was recorded from Windows 11.
// VI: Cỡ mới cho terminal của Windows (DTD-2266): những gì console in sau đó được ghi ở đây đúng như đã thu từ Windows 11.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { until } from './wait.mjs';

// xterm asks for these as it loads; no screen is drawn here. VI: xterm hỏi các thứ này khi nạp; ở đây không vẽ màn hình nào.
globalThis.window ??= globalThis;
globalThis.self ??= globalThis;
globalThis.document ??= { createElement: () => ({ style: {}, getContext: () => null, classList: { add() {} } }), documentElement: { style: {} } };
const require = createRequire(import.meta.url);
const { Terminal } = require('@xterm/xterm');
const built = buildSync({ entryPoints: [fileURLToPath(new URL('../src/ai-ui/console-size.ts', import.meta.url))], bundle: true, format: 'cjs', write: false }).outputFiles[0].text;
const module = { exports: {} };
new Function('module', 'exports', 'require', built)(module, module.exports, require);

const DESK = { cols: 120, rows: 30 };
const NARROW = { cols: 51, rows: 33 };
const LOW = { cols: 104, rows: 14 };
const long = (from, to) => Array.from({ length: to - from + 1 }, (_one, index) => `L${String(from + index).padStart(4, '0')}${'x'.repeat(90)}`);
const printed = (from, to) => `${long(from, to).join('\r\n')}\r\nPS>`;
// The console's print of its screen, whose first line is `from`, or the last `cut` letters of the one before. VI: Lần in lại màn hình của console, với dòng đầu là `from`, hoặc `cut` chữ cuối của dòng trước đó.
const again = (from, to, cut = 0) => `\x1b[?25l\x1b[H${cut ? `${'x'.repeat(cut)}\x1b[K\r\n` : ''}${long(from, to).join('\x1b[K\r\n')}\x1b[K\r\nPS>\x1b[J\x1b[?25h`;

function open(size, scrollback = 1000) {
   const screen = new Terminal({ ...size, scrollback, allowProposedApi: true, windowsPty: { backend: 'conpty' } });
   const asked = [];
   const sizes = module.exports.sizeWithConsole(screen, ({ cols, rows }) => asked.push(`${cols}x${rows}`));
   const write = (text) => new Promise((done) => screen.write(text, done));
   const lines = () => {
      const all = [];
      const { active } = screen.buffer;
      for (let row = 0; row < active.length; row++) {
         const line = active.getLine(row);
         if (line.isWrapped) all[all.length - 1] += line.translateToString(true);
         else all.push(line.translateToString(true));
      }
      while (all.length && !all.at(-1).trim()) all.pop();
      return all.map((line) => line.trimEnd());
   };
   return { screen, asked, sizes, write, lines, now: () => `${screen.cols}x${screen.rows}` };
}

test('long lines are there once, narrower and wide again, also when all of them are the same', async () => {
   for (const same of [false, true]) {
      const alike = (text) => (same ? text.replace(/L\d{4}/g, 'Lsame') : text);
      const { sizes, write, lines } = open(DESK);
      await write(alike(printed(1, 40)));
      sizes.want(NARROW);
      // 33 rows of 51: the prompt and 16 lines of two rows. VI: 33 hàng rộng 51 cột: dấu nhắc và 16 dòng, mỗi dòng hai hàng.
      await write(alike(again(25, 40)));
      assert.deepEqual(lines(), [...long(1, 40), 'PS>'].map(alike));
      sizes.want(DESK);
      await write(alike(again(25, 40)));
      assert.deepEqual(lines(), [...long(1, 40), 'PS>'].map(alike));
   }
});

test('a print cut in two is understood wherever it is cut', async () => {
   const start = '\x1b[?25l\x1b[8;33;51t\x1b[m\x1b[H';
   const all = start + again(25, 40).slice('\x1b[?25l\x1b[H'.length);
   for (let at = 1; at < start.length; at++) {
      const { sizes, write, lines } = open(DESK);
      await write(printed(1, 40));
      sizes.want(NARROW);
      await write(all.slice(0, at));
      await write(all.slice(at));
      assert.deepEqual(lines(), [...long(1, 40), 'PS>'], `cut after ${at}`);
   }
});

test('the space after a prompt that fills its row goes on to the next one, and comes back', async () => {
   const prompt = `PS C:\\${'folder\\'.repeat(9)}>`;
   const { screen, sizes, write, lines } = open({ cols: 80, rows: 10 });
   const short = Array.from({ length: 20 }, (_one, index) => `line ${index + 1}`);
   await write(`${short.join('\r\n')}\r\n${prompt} `);
   const from = (first) => `\x1b[?25l\x1b[H${short.slice(first - 1).join('\x1b[K\r\n')}\x1b[K\r\n${prompt}`;
   sizes.want({ cols: prompt.length, rows: 10 });
   await write(`${from(13)}\r\n\x1b[K\x1b[1C\x1b[?25h`);
   assert.deepEqual(lines(), [...short, prompt]);
   // One narrower: the prompt takes both rows itself. VI: Hẹp hơn một cột: chính dấu nhắc chiếm cả hai hàng.
   sizes.want({ cols: prompt.length - 1, rows: 10 });
   await write(`${from(13)}\x1b[K\x1b[1C\x1b[?25h`);
   assert.deepEqual(lines(), [...short, prompt]);
   assert.equal(screen.buffer.active.baseY, 12);
});

test('while a tile is dragged one size at a time is asked for, and a print counts for one size only', async () => {
   const { asked, sizes, write, now, lines } = open(DESK);
   await write(printed(1, 20));
   for (const cols of [110, 90, 70, 51]) sizes.want({ cols, rows: 33 });
   assert.deepEqual(asked, ['110x33']);
   assert.equal(now(), '120x30');
   await write(again(1, 20));
   // The latest is asked for as soon as the first was printed, and that print is not taken for it. VI: Cỡ mới nhất được xin ngay khi lần đầu in xong, và lần in đó không bị tính cho nó.
   assert.deepEqual(asked, ['110x33', '51x33']);
   assert.equal(now(), '110x33');
   await write(again(5, 20));
   assert.equal(now(), '51x33');
   assert.deepEqual(lines(), [...long(1, 20), 'PS>']);
   sizes.want(NARROW);
   assert.equal(asked.length, 2, 'a size it has is not asked for');
});

test('output of the old size that comes late is read at that size, and a print that never comes is waited for a second', async () => {
   const { sizes, write, lines, now } = open(DESK);
   await write(printed(1, 10));
   sizes.want(NARROW);
   await write(`\r\n${'y'.repeat(100)}\r\nend\x1b[?25`);
   assert.equal(now(), '120x30');
   await until('the size', () => now() === '51x33', 3000);
   await write('h');
   assert.deepEqual(lines().slice(-2), ['y'.repeat(100), 'end']);
});

test('what is under a full-screen program is whole when it ends, whatever sizes it had', async () => {
   const frame = ({ cols, rows }) => `\x1b[?25l\x1b[H${Array.from({ length: rows }, (_one, row) => `${row + 1} of ${cols}\x1b[K`).join('\r\n')}`;
   const { sizes, write, lines } = open(DESK);
   await write(`${printed(1, 40)}\x1b[?1049h${frame(DESK)}`);
   for (const size of [LOW, NARROW]) {
      sizes.want(size);
      await write(frame(size));
      assert.deepEqual(lines(), Array.from({ length: size.rows }, (_one, row) => `${row + 1} of ${size.cols}`));
   }
   await write(`\x1b[?1049l${again(25, 40)}`);
   assert.deepEqual(lines(), [...long(1, 40), 'PS>']);
});

test('a terminal opened again reads each piece at the size it was printed for', async () => {
   const { screen, sizes, write, lines, now } = open(LOW);
   const held = [];
   screen.onLineFeed(() => held.push(screen.modes.synchronizedOutputMode));
   // The first piece ends with a program letting the screen be drawn. VI: Đoạn đầu kết thúc bằng việc một chương trình cho vẽ màn hình.
   sizes.replay([{ ...DESK, text: `${printed(1, 40)}\x1b[?2026l` }, { ...NARROW, text: again(25, 40) }]);
   await write('');
   assert.ok(held.length > 40 && held.every(Boolean), 'nothing is drawn before all is read');
   assert.equal(screen.modes.synchronizedOutputMode, false);
   assert.equal(now(), '51x33');
   assert.deepEqual(lines(), [...long(1, 40), 'PS>']);
});

test('a phone’s size is taken at its print, one this window has already at once', async () => {
   const { sizes, write, lines, now } = open(DESK);
   await write(printed(1, 40));
   const told = [];
   sizes.got(NARROW, () => told.push(now()));
   await write('');
   assert.deepEqual(told, []);
   await write(again(25, 40));
   assert.deepEqual(told, ['51x33']);
   sizes.got(NARROW, () => told.push('again'));
   await write('');
   assert.deepEqual(told, ['51x33', 'again']);
   assert.deepEqual(lines(), [...long(1, 40), 'PS>']);
});

test('a full history and a place scrolled to stay as they are', async () => {
   const { screen, sizes, write, lines } = open(DESK, 50);
   await write(printed(1, 300));
   screen.scrollLines(-20);
   const top = () => screen.buffer.active.getLine(screen.buffer.active.viewportY).translateToString(true).slice(0, 5);
   const was = top();
   sizes.want({ cols: 100, rows: 30 });
   await write(again(272, 300));
   assert.equal(top(), was);
   sizes.want(NARROW);
   await write(again(285, 300));
   const last = lines().filter((line) => /^L\d{4}x{90}$/.test(line));
   assert.deepEqual(last, long(301 - last.length, 300));
   assert.ok(screen.buffer.active.length <= 83);
});

// A shell of macOS or Linux as bash and zsh are (measured with both, DTD-2354): for each size it goes up by the rows its prompt had at the size
// before, clears to the end and prints the prompt again. What is asked reaches it late, and so does what it prints.
// VI: Một shell của macOS hoặc Linux giống bash và zsh (đã đo với cả hai, DTD-2354): mỗi lần đổi cỡ, nó lùi lên số hàng mà dấu nhắc có ở cỡ trước,
// VI: xóa tới cuối rồi in lại dấu nhắc. Yêu cầu tới nó trễ, và những gì nó in cũng tới trễ.
function shell(late, tells = true) {
   const screen = new Terminal({ cols: 126, rows: 37, scrollback: 1000, allowProposedApi: true });
   const prompt = `${'p'.repeat(78)}% `;
   let cols = 126;
   const asked = [];
   const sizes = module.exports.sizeWithOutput(screen, (size) => {
      asked.push(size.cols);
      setTimeout(() => {
         const up = '\x1b[A'.repeat(Math.ceil((prompt.length + 1) / cols) - 1);
         cols = size.cols;
         setTimeout(() => {
            if (tells) screen.write('', () => sizes.told(size));
            screen.write(`\r${up}\x1b[J${prompt}`);
         }, late()).unref();
      }, late()).unref();
   });
   const lines = () => {
      const { active } = screen.buffer;
      return Array.from({ length: active.length }, (_one, row) => active.getLine(row)).flatMap((line) => /^L\d{4}x/.exec(line.translateToString(true))?.[0].slice(1, 5) ?? []).map(Number);
   };
   const drag = async (from, to) => {
      for (let step = 1; step <= 12; step++) {
         sizes.want({ cols: Math.round(from + ((to - from) * step) / 12), rows: 37 });
         await new Promise((resolve) => setTimeout(resolve, 16));
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
   };
   const print = () => new Promise((done) => screen.write(`${long(1, 15).join('\r\n')}\r\n${prompt}`, done));
   return { screen, sizes, asked, lines, drag, print };
}

test('macOS and Linux: a wider tile clears no line above a long prompt, however late the shell hears of the size', async () => {
   for (const tells of [true, false]) {
      let wait = 0;
      const { sizes, screen, lines, drag, print } = shell(() => wait, tells);
      if (tells) sizes.told({ cols: 126, rows: 37 });
      await print();
      await drag(126, 50);
      wait = 40;
      await drag(50, 126);
      assert.equal(screen.cols, 126);
      if (tells) assert.deepEqual(lines(), Array.from({ length: 15 }, (_one, index) => index + 1));
      // Without the word of the terminal the lines are lost: this shell does what the real ones do. VI: Không có báo của terminal thì mất dòng: shell này làm đúng như shell thật.
      else assert.ok(lines().length < 15, `${lines()}`);
   }
});

test('macOS and Linux: a size that is never told is taken after a second, and one that is taken is asked for once', async () => {
   const { sizes, screen, asked } = shell(() => 100_000);
   sizes.want({ cols: 100, rows: 37 });
   assert.equal(screen.cols, 100, 'a terminal that never said a size: at once');
   sizes.told({ cols: 100, rows: 37 });
   sizes.want({ cols: 80, rows: 37 });
   sizes.want({ cols: 80, rows: 37 });
   assert.deepEqual([screen.cols, asked], [100, [100, 80]]);
   sizes.told({ cols: 90, rows: 37 });
   assert.equal(screen.cols, 90, 'one asked for before is taken as it comes');
   await until('the size', async () => screen.cols === 80, 3000);
   sizes.want({ cols: 60, rows: 37 });
   sizes.stop();
   await new Promise((resolve) => setTimeout(resolve, 1200));
   assert.equal(screen.cols, 80, 'a phone has the terminal now');
});

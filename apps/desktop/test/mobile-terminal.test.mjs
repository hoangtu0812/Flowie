// The page of the phone's terminal, in a bare Electron window with the desktop's own xterm: each command the shell reports
// (OSC 133) gets its mark, the ones printed before the screen opened too, and only where its line still is (DTD-2111).
// VI: Trang terminal của điện thoại, trong một cửa sổ Electron trống với chính xterm của desktop: mỗi lệnh shell báo (OSC 133)
// VI: có dấu của nó, kể cả lệnh in ra trước khi mở màn, và chỉ khi dòng của nó còn ở đó (DTD-2111).
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { _electron } from '@playwright/test';
import { page } from '../../mobile/src/terminal-page.ts';
import { until } from './wait.mjs';

const xterm = dirname(createRequire(import.meta.url).resolve('@xterm/xterm/package.json'));
const heard = (kind, text = '') => `\x1b]133;${kind}${text}\x07`;
const PROMPT = `${heard('A')}PS> `;
const ran = (command, output, code) => `${command}${heard('C', `;cmdline_url=${encodeURIComponent(command)}`)}\r\n${output}\r\n${heard('D', `;${code}`)}${PROMPT}`;
let folder, app, screen;

before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-phone-page-'));
   const [script, style] = await Promise.all([readFile(join(xterm, 'lib', 'xterm.js'), 'utf8'), readFile(join(xterm, 'css', 'xterm.css'), 'utf8')]);
   const look = { background: '#ffffff', foreground: '#111111', fontSize: 12, link: '#2a5be0', done: '#2fa673', failed: '#c4262e' };
   await writeFile(join(folder, 'page.html'), page({ script, style, font: 'monospace', links: 'https?://\\S+' }, look).replace('<head>', '<head><script>window.ReactNativeWebView = { postMessage: (said) => { (window.said ??= []).push(JSON.parse(said)); if (said.includes("ready")) window.colsAtReady = term.cols; } }</script>'));
   await writeFile(
      join(folder, 'main.cjs'),
      `const { app, BrowserWindow } = require('electron');
      app.setPath('userData', ${JSON.stringify(join(folder, 'data'))});
      app.whenReady().then(() => new BrowserWindow({ width: 420, height: 600 }).loadFile(${JSON.stringify(join(folder, 'page.html'))}));`
   );
   app = await _electron.launch({ args: [join(folder, 'main.cjs')] });
   screen = await app.firstWindow();
   await screen.waitForSelector('.xterm-screen .layer', { state: 'attached' });
});
after(async () => {
   await app?.close();
   await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

const write = (data, replay = false) => screen.evaluate(([words, again]) => window.write(words, again), [data, replay]);
const marks = () => screen.locator('.mark').evaluateAll((all) => all.filter(({ style }) => style.visibility !== 'hidden').map(({ classList, dataset }) => [classList.contains('failed'), dataset.words]));
const shows = (what, expected) => until(what, async () => JSON.stringify(await marks()) === JSON.stringify(expected)).catch(async () => assert.deepEqual(await marks(), expected));

test('a mark for every command, with its code when it failed', async () => {
   const [atReady, cols] = await screen.evaluate(() => [window.colsAtReady, term.cols]);
   assert.ok(cols < 80 && atReady === cols, `it has the width of the phone before anything is printed: ${atReady}, ${cols}`);
   await write(PROMPT + ran('npm test', '1 failed', 1) + ran('git status', 'clean', 0), true);
   await shows('the marks of what was printed before', [[true, '1'], [false, '']]);
   await write(ran('crash', 'x', -1073741819) + ran('wait', '^C', 130));
   await shows('the marks of what ran since', [[true, '1'], [false, ''], [true, '0xC0000005'], [false, '^C']]);
});

test('a command whose line is no longer there gets no mark, and a screen printed again starts over', async () => {
   await write(`other${heard('C', ';cmdline_url=hidden')}\r\n${heard('D', ';1')}${PROMPT}${ran('ls', 'a', 0)}`);
   await shows('no mark for the hidden one', [[true, '1'], [false, ''], [true, '0xC0000005'], [false, '^C'], [false, '']]);
   await write(`\x1bc${PROMPT}${ran('npm test', 'ok', 0)}`, true);
   await shows('only what the new screen shows', [[false, '']]);
   await write('\x1b[1;1H\x1b[2KPS> git log');
   await shows('no mark once another command stands on its line', []);
   await write(`\x1bc${heard('A')}fatal: long output\r\nPS> cmd /c exit 3${heard('C', ';cmdline_url=cmd')}\r\n${heard('D', ';3')}${PROMPT}`, true);
   await shows('the mark of a command that stands below its prompt', [[true, '3']]);
   const [mark, line] = await screen.evaluate(() => ['.mark', '.xterm-rows > div:nth-child(2)'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().top)));
   assert.equal(mark, line, 'it stands on the line of the command');
});

// One finger down, along the points and up again, 8 ms apart. VI: Một ngón đặt xuống, đi qua các điểm rồi nhấc lên, cách nhau 8 ms.
const drag = (points, hold = 0) => screen.evaluate(async ([all, wait]) => {
   const target = document.querySelector('.xterm-screen');
   const send = (type, [clientX, clientY]) => {
      const touch = new Touch({ identifier: 1, target, clientX, clientY });
      return !target.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [touch], changedTouches: [touch], bubbles: true, cancelable: true }));
   };
   send('touchstart', all[0]);
   let taken = false;
   for (const point of all.slice(1)) { await new Promise((done) => setTimeout(done, 8)); taken = send('touchmove', point) || taken; }
   await new Promise((done) => setTimeout(done, wait));
   send('touchend', all.at(-1));
   return taken;
}, [points, hold]);
const path = (dx, dy, steps = 10) => Array.from({ length: steps + 1 }, (_, at) => [200 + (dx * at) / steps, 200 + (dy * at) / steps]);
const at = () => screen.evaluate(() => [term.buffer.active.viewportY, term.buffer.active.baseY]);
const inputs = () => screen.evaluate(() => window.said.splice(0).filter(({ type }) => type === 'input').map(({ data }) => data).join(''));

test('a finger scrolls the output, thrown it goes on, sideways it does not', async () => {
   await write('\x1bc' + Array.from({ length: 400 }, (_, index) => `line ${index}`).join('\r\n'), true);
   await until('the end', async () => (await at())[0] > 300);
   const [, end] = await at();
   assert.equal(await drag(path(60, 6)), false, 'sideways is left to the app');
   assert.equal((await at())[0], end);
   assert.equal(await drag(path(0, 140), 100), true);
   const [slow] = await at();
   const lines = await screen.evaluate(() => Math.round(140 / cell().height));
   assert.ok(Math.abs(end - slow - lines) <= 1, `it moves with the finger: ${end - slow} of ${lines} lines`);
   await new Promise((done) => setTimeout(done, 150));
   assert.equal((await at())[0], slow, 'a finger that stopped throws nothing');
   await drag(path(0, 140));
   const [left] = await at();
   await until('it goes on by itself', async () => (await at())[0] < left - 3);
   await screen.evaluate(() => term.scrollToTop());
   await drag(path(0, -140), 100);
   assert.ok((await at())[0] > 0, 'and back down');
   assert.equal(await inputs(), '', 'nothing is typed by it');
   // The keyboard opens over a terminal that is scrolled up. VI: Bàn phím mở lên khi terminal đang cuộn lên trên.
   const rows = await screen.evaluate(() => term.rows);
   for (const less of [10, 0]) {
      await screen.evaluate((to) => { window.goTo(100); term.resize(term.cols, to); }, rows - less);
      await new Promise((done) => setTimeout(done, 100));
      const [from] = await at();
      await drag(path(0, 140), 100);
      assert.ok(Math.abs(from - (await at())[0] - lines) <= 1, 'it still moves with the finger');
      await screen.evaluate(() => window.goTo());
      const [view, base] = await at();
      assert.equal(view, base, 'and goes back to the end');
   }
});

// Real touches, which the browser aims, turns into clicks and loses as it does on a phone; each is a list of the fingers that are down.
// VI: Chạm thật, được trình duyệt chọn đích, đổi thành click và làm mất đúng như trên điện thoại; mỗi lần là danh sách các ngón đang chạm.
const fingers = async (steps, pause = 16) => {
   const session = await screen.context().newCDPSession(screen);
   let before = 0;
   for (const points of steps) {
      const type = points.length > before ? 'touchStart' : points.length < before ? 'touchEnd' : 'touchMove';
      before = points.length;
      await session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
      await new Promise((done) => setTimeout(done, pause));
   }
   await session.detach();
};
const tapped = () => screen.evaluate(() => window.said.splice(0).some(({ type }) => type === 'tap'));
const typing = () => screen.evaluate(() => document.activeElement.className.includes('textarea'));
const chosen = () => screen.evaluate(() => { const at = term.getSelectionPosition(); return at && [at.start.x, at.start.y - term.buffer.active.viewportY, at.end.x, at.end.y - term.buffer.active.viewportY]; });
// One short touch. On a busy machine the finger can stay down so long that it chooses a word: then again. A short touch the page ignores is not repeated.
// VI: Một cú chạm ngắn. Trên máy đang bận, ngón tay có thể ở lại lâu tới mức chọn một từ: khi đó chạm lại. Cú chạm ngắn mà trang bỏ qua thì không chạm lại.
const tap = (point) => until('a short touch', async () => { await screen.evaluate(() => term.clearSelection()); await fingers([[point], []]); return !(await chosen()); });
// The middle of a character on the screen. VI: Giữa một ký tự trên màn hình.
const middle = (x, y) => screen.evaluate(([column, row]) => { const { left, top } = document.querySelector('.xterm-screen').getBoundingClientRect(), { width, height } = cell(); return [left + (column + 0.5) * width, top + (row + 0.5) * height]; }, [x, y]);
const grip = (end) => screen.evaluate((name) => { const { left, top } = document.querySelector(`[data-end=${name}]`).getBoundingClientRect(); return [left + 16, top + 16]; }, end);
const between = ([x, y], [toX, toY], steps = 8) => Array.from({ length: steps + 1 }, (_, step) => [[x + ((toX - x) * step) / steps, y + ((toY - y) * step) / steps]]);

test('a touch that stops a throw does not open the keyboard, a tap asks the app for its box', async () => {
   await write('\x1bc' + Array.from({ length: 400 }, (_, index) => `some words on line ${index}`).join('\r\n'), true);
   await until('the end', async () => (await at())[0] > 300);
   await screen.evaluate(() => document.activeElement.blur());
   // On a busy machine the finger can rest too long before it lifts, and then nothing is thrown: throw again.
   // VI: Trên máy đang bận, ngón tay có thể dừng quá lâu trước khi nhấc nên không thành cú hất: hất lại.
   const isThrown = async () => { await fingers([...between([200, 150], [200, 450]), []], 8); return screen.evaluate(() => !!coasting); };
   await until('it is thrown', isThrown);
   await fingers([[[200, 200]], []]);
   assert.equal(await screen.evaluate(() => coasting), 0);
   assert.equal(await tapped(), false);
   await until('it is thrown again', isThrown);
   await screen.evaluate(() => window.goTo());
   await new Promise((done) => setTimeout(done, 100));
   assert.equal(...(await at()), 'what is typed meanwhile keeps the end in view');
   await tap([200, 200]);
   assert.equal(await tapped(), true);
   assert.equal(await typing(), false, 'the page has no box of its own');
   // A program that listens to the mouse gets one click where the finger was. VI: Chương trình nghe chuột nhận một cú click ở chỗ ngón tay.
   await write('\x1b[?1000h\x1b[?1006h');
   await tap(await middle(4, 6));
   assert.equal(await inputs(), '\x1b[<0;5;7M\x1b[<0;5;7m');
   await write('\x1b[?1000l\x1b[?1006l');
});

test('a handle follows the finger to where it lifts, past the other one and off the text', async () => {
   await screen.evaluate(([x, y]) => word(spot(x, y)), await middle(6, 10));
   assert.deepEqual(await chosen(), [5, 10, 10, 10]);
   const drop = async (end, x, y) => { const [toX, toY] = await middle(x, y); const lift = await screen.evaluate((name) => Number(document.querySelector(`[data-end=${name}]`).dataset.lift) * cell().height, end); await fingers([...between(await grip(end), [toX, toY - lift]), []]); };
   await drop('end', 13, 14);
   assert.deepEqual(await chosen(), [5, 10, 14, 14]);
   await drop('start', 2, 7);
   assert.deepEqual(await chosen(), [2, 7, 14, 14]);
   await drop('start', 3, 17);
   assert.deepEqual(await chosen(), [13, 14, 4, 17]);
   await fingers([...between(await grip('end'), [419, 1]), []]);
   assert.equal((await chosen())[3], 14, 'off the text it stays with the last line reached');
   // The next touches are touches again. VI: Các lần chạm sau lại là chạm thường.
   await screen.evaluate(() => window.goTo(200));
   const kept = await screen.evaluate(() => term.getSelection());
   await fingers([...between([200, 450], [200, 350]), ...Array(6).fill([[200, 350]]), []]);
   await until('a finger scrolls', async () => (await at())[0] > 200);
   assert.equal(await screen.evaluate(() => term.getSelection()), kept);
   await fingers([[[200, 200]], []]);
   assert.equal(await chosen(), undefined, 'and a tap lets the selection go');
   assert.equal(await typing(), false);
});

test('a second finger, a cancelled touch and a lost end leave nothing behind', async () => {
   const idle = () => screen.evaluate(() => [start, scrolling, dragged, apart, held].every((one) => !one));
   const sizes = () => screen.evaluate(() => window.said.splice(0).filter(({ type }) => type === 'size').map(({ by }) => by));
   await sizes();
   await screen.evaluate(([x, y]) => word(spot(x, y)), await middle(6, 10));
   const [x, y] = await grip('end');
   await fingers([[[x, y]], [[x + 20, y]], [[x + 20, y], [300, 400]], [[x + 20, y]], [[x + 60, y + 60]], []]);
   assert.ok(await idle(), 'after a second finger on a handle');
   await fingers([[[150, 200]], [[150, 200], [250, 200]], [[100, 200], [300, 200]], []]);
   assert.deepEqual(await sizes(), [1], 'a pinch is one size');
   assert.ok(await idle(), 'after a pinch');
   // The first of three fingers lifts, so the two that stay are farther apart than the two of before.
   // VI: Ngón đầu trong ba ngón nhấc lên, nên hai ngón còn lại cách nhau xa hơn hai ngón trước đó.
   await screen.evaluate(async () => {
      const target = document.querySelector('.xterm-screen'), all = [[100, 200], [150, 200], [380, 200]].map(([clientX, clientY], identifier) => new Touch({ identifier, target, clientX, clientY }));
      const send = (type, touches) => target.dispatchEvent(new TouchEvent(type, { touches, changedTouches: all.slice(0, 1), bubbles: true, cancelable: true }));
      send('touchstart', all.slice(0, 1)); send('touchstart', all.slice(0, 2)); send('touchstart', all);
      send('touchend', all.slice(1)); send('touchmove', all.slice(1));
      send('touchcancel', []);
   });
   assert.deepEqual(await sizes(), [], 'a finger that lifts is not a pinch');
   assert.ok(await idle(), 'after a cancelled one');
   // An end that never came, as when the app takes the touch over. VI: Sự kiện nhấc tay không bao giờ tới, như khi app giành lấy cú chạm.
   // On a busy machine the finger can rest so long before it moves that it chooses a word: then again.
   // VI: Trên máy đang bận, ngón tay có thể nằm yên lâu tới mức chọn một từ trước khi di chuyển: khi đó làm lại.
   await until('the next finger scrolls', async () => {
      await screen.evaluate(() => { dragged = { x: 0, y: 0 }; held = true; term.clearSelection(); });
      const [from] = await at();
      await fingers([...between([200, 200], [200, 300]), [[200, 300]], []]);
      return (await at())[0] < from && !(await chosen());
   });
});

test('a tap on a command gives its output whole, a link in it stays a link, and the keys go from one to the next', async () => {
   const { cols, rows } = await screen.evaluate(() => { term.clearSelection(); return { cols: term.cols, rows: term.rows }; });
   const told = async (type) => (await screen.evaluate(() => window.said.splice(0))).filter((one) => one.type === type);
   const lines = Array.from({ length: rows * 4 }, (_, index) => `${index} ${'w'.repeat(index % 7 ? 5 : cols * 2)}`);
   const curl = 'curl https://flowie.test';
   // With no marks a tap is only a tap. VI: Không có dấu thì chạm chỉ là chạm.
   await write('\x1bcPS> npm test\r\nPS> ', true);
   await until('it is drawn', () => screen.evaluate(() => term.buffer.active.cursorY === 1));
   await told();
   await fingers([[await middle(6, 0)], []]);
   assert.deepEqual(await told('command'), []);
   await write(`\x1bc${PROMPT}${ran('npm test', lines.join('\r\n'), 1)}${ran(curl, 'x', 0)}`, true);
   await until('there are commands', async () => (await told('commands')).some(({ on }) => on));
   await screen.evaluate(() => window.jump(-1));
   assert.equal((await at())[0], 0, 'the command above');
   await fingers([[await middle(6, 0)], []]);
   assert.deepEqual((await told('command')).map(({ command }) => command), [{ text: 'npm test', output: lines.join('\n'), ended: 'failed', code: '1', time: '', idle: true }]);
   await fingers([[await middle(3, 6)], []]);
   assert.deepEqual(await told('command'), [], 'a tap on the output is only a tap');
   await screen.evaluate(() => window.jump(1));
   const [view, base] = await at();
   assert.equal(view, base, 'past the last one, the end');
   const row = await screen.evaluate((text) => Array.from({ length: term.rows }, (_, y) => y).find((y) => term.buffer.active.getLine(term.buffer.active.viewportY + y).translateToString().includes(text)), curl);
   await fingers([[await middle(14, row)], []]);
   const said = await screen.evaluate(() => window.said.splice(0));
   assert.ok(said.some(({ type }) => type === 'link') && !said.some(({ type }) => type === 'command'), 'the link in it');
   await fingers([[await middle(6, row)], []]);
   assert.deepEqual((await told('command')).map(({ command }) => [command.text, command.output]), [[curl, 'x']]);
   // Windows prints its screen again on other rows after a change of size, and says nothing of the commands in it.
   // VI: Sau khi đổi cỡ, Windows in lại màn hình ở hàng khác và không báo gì về các lệnh trong đó.
   await write(`\x1bc${PROMPT}${ran('git status', 'one', 0)}${ran('ls', 'a', 1)}${ran('git status', 'two', 0)}`, true);
   await write('\x1b[H\x1b[2Jecho git status\r\nPS> git status\r\none\r\n\r\n\r\nPS> ls\r\na\r\nPS> git status\r\ntwo\r\nPS> git status');
   await until('each has its mark again', async () => (await marks()).length === 3);
   for (const [line, expected] of [[1, ['one']], [5, ['a']], [7, ['two']], [9, []]]) {
      await told();
      await fingers([[await middle(6, line)], []]);
      assert.deepEqual((await told('command')).map(({ command }) => command.output), expected, `row ${line}`);
   }
   // The shell still waits, and what runs next has its mark too. VI: Shell vẫn đang chờ, và lệnh chạy kế tiếp cũng có dấu.
   await write('\x1b[H\x1b[2JPS> ls\r\na\r\nPS> ', true);
   await until('printed again', async () => (await marks()).length === 1);
   await fingers([[await middle(6, 0)], []]);
   assert.deepEqual((await told('command')).map(({ command }) => [command.output, command.idle]), [['a', true]]);
   await write('git sta');
   await fingers([[await middle(6, 0)], []]);
   assert.deepEqual((await told('command')).map(({ command }) => command.idle), [false], 'not behind half a line');
   // A line that just fills its row, with the cursor below it, is still the one being typed. VI: Dòng vừa khít một hàng, con trỏ ở dưới, vẫn là dòng đang gõ.
   const full = `echo ${'x'.repeat(cols - 9)}`;
   await write(`\x1bc${PROMPT}${ran(full, 'out', 0)}`, true);
   await write(`\x1b[H\x1b[2JPS> ${full}\r\nout\r\nPS> ${full}\r\n`, true);
   await until('printed again', async () => (await marks()).length === 1);
   await fingers([[await middle(6, 2)], []]);
   assert.deepEqual(await told('command'), []);
   await fingers([[await middle(6, 0)], []]);
   assert.deepEqual((await told('command')).map(({ command }) => [command.output, command.idle]), [['out', false]]);
   await write(`\x1bc${PROMPT}${ran('ls', 'a', 0)}`, true);
   await write(ran('npm run build', 'built', 0));
   await until('its mark', async () => (await marks()).length === 2);
   await write(`\x1bc${PROMPT}${ran(curl, 'x', 0)}`, true);
   // Under it is the line being typed. VI: Dưới nó là dòng đang gõ.
   await fingers([[await middle(3, 2)], []]);
   assert.deepEqual(await told('command'), []);
   await screen.evaluate(() => { window.goTo(); });
});

test('a full-screen program gets arrows or the wheel it asked for', async () => {
   await write('\x1b[?1049h');
   await inputs();
   await drag(path(0, 60), 100);
   assert.match(await inputs(), /^(\x1b\[A){2,}$/);
   await write('\x1b[?1000h\x1b[?1006h');
   await drag(path(0, -60), 100);
   assert.match(await inputs(), /^(\x1b\[<65;\d+;\d+M){2,}$/);
   await write('\x1b[?1000l\x1b[?1006l\x1b[?1049l');
});

test('a screen full of one wrapped line is drawn and not read for ever', { timeout: 20_000 }, async () => {
   const [cols, rows] = await screen.evaluate(() => [term.cols, term.rows]);
   await write('\x1b[?1049h\x1b[H' + 'x'.repeat(cols * (rows + 3)));
   await until('the page answers', async () => (await screen.evaluate(() => logical(0).text.length / term.cols)) === rows);
   await write('\x1b[?1049l');
});

test('the words beside a command take the colour of the theme', async () => {
   await write(`\x1bc${PROMPT}${ran('npm test', 'no', 0)}`, true);
   const colour = () => screen.evaluate(() => getComputedStyle(document.querySelector('.mark'), '::after').color);
   await screen.waitForSelector('.mark', { state: 'attached' });
   assert.equal(await colour(), 'rgb(17, 17, 17)');
   await screen.evaluate(() => window.look('#000000', '#eeeeee', 12, '#fff', '#0f0', '#f00'));
   assert.equal(await colour(), 'rgb(238, 238, 238)');
});

// As PowerShell sends them from a terminal of 100 columns and 20 rows, recorded and shortened.
// VI: Như PowerShell gửi từ terminal 100 cột 20 hàng, đã ghi lại và rút gọn.
const lines = () => screen.evaluate(() => {
   const all = [];
   for (let y = 0; y < term.buffer.active.length; ) {
      const line = logical(y);
      if (line.text.trim()) all.push(line.text.trimEnd());
      y = line.end;
   }
   return all;
});
const many = Array.from({ length: 60 }, (_, index) => `line ${index + 1}`);
// Desktop's own prompt has two rows above the one that is typed in (DTD-2152). VI: Dấu nhắc của riêng Desktop có hai hàng phía trên hàng gõ (DTD-2152).
const PROMPTS = [
   ['long', '', 'PS C:\\work\\flowie\\workspaces\\acme-web\\a-branch-with-a-long-name\\apps> '],
   ['short', '', 'PS C:\\work\\acme> '],
   ['drawn', '\r\n\x1b[38;2;33;144;164macme\x1b[0m\r\n', '❯ ', ';flowie=513;cwd=C:\\work\\acme'],
];
for (const [length, above, prompt, more] of PROMPTS) {
   test(`a command recalled or edited stands after a ${length} prompt, never over it`, async () => {
      const asks = `${above}${heard('A', more)}${prompt}`;
      const folder = above ? ['acme'] : [];
      const at = (row) => `\x1b[${row};${prompt.length + 1}H`;
      await write(`\x1bc${asks}echo two${at(above ? 3 : 1)}echo one\r\n${heard('C', ';cmdline_url=echo')}one\r\n${heard('D', ';0')}${asks}`, true);
      assert.deepEqual(await lines(), [...folder, `${prompt}echo one`, 'one', ...folder, prompt.trimEnd()]);
      // The computer's screen is full, so its last row is 20; the phone's is another. VI: Màn hình máy tính đã đầy nên hàng cuối của nó là 20; của điện thoại thì khác.
      await write(`\x1bc${many.join('\r\n')}\r\n${asks}echo two${at(20)}Xecho two${at(20)}         ${at(20)}echo six\r\n${heard('C', ';cmdline_url=echo')}six`, true);
      assert.deepEqual(await lines(), [...many, ...folder, `${prompt}echo six`, 'six']);
      await write(`${prompt}\x1b[2J\x1b[Hclean`);
      assert.equal((await screen.evaluate(() => term.buffer.active.getLine(term.buffer.active.baseY).translateToString(true))), 'clean');
   });
}

// The computer tells its size (DTD-2139). VI: Máy tính báo cỡ của nó (DTD-2139).
const rowsShown = () => screen.evaluate(() => Array.from({ length: term.rows }, (_, y) => term.buffer.active.getLine(term.buffer.active.viewportY + y).translateToString(true)));
const place = () => screen.evaluate(() => ({ cols: term.cols, rows: term.rows, x: panX, y: panY, wide: over().x, high: over().y }));
const settled = () => screen.evaluate(() => new Promise((done) => term.write('', () => requestAnimationFrame(() => done()))));
const resizeWindow = (height) => app.evaluate(({ BrowserWindow }, to) => { const [one] = BrowserWindow.getAllWindows(); one.setContentSize(one.getContentSize()[0], to); }, height);

test('what was printed for two sizes is read at each, and a box drawn for the phone is whole', async () => {
   const [{ cols, rows }] = await screen.evaluate(() => { room = ''; window.said.length = 0; fit(); return window.said.filter(({ type }) => type === 'room'); });
   assert.ok(cols > 20 && cols < 80 && rows > 10, `the room it has: ${cols}x${rows}`);
   const box = (width) => `\x1b[2J\x1b[H┌${'─'.repeat(width - 2)}┐\r\n│\x1b[2;${width}H│\r\n└${'─'.repeat(width - 2)}┘`;
   await screen.evaluate((all) => window.replay(...all), [[{ text: `${'a'.repeat(100)}\r\n`, cols: 120, rows: 30 }, { text: box(cols), cols, rows }], cols, rows, true]);
   await settled();
   assert.deepEqual((await rowsShown()).slice(0, 3), [`┌${'─'.repeat(cols - 2)}┐`, `│${' '.repeat(cols - 2)}│`, `└${'─'.repeat(cols - 2)}┘`]);
   const now = await place();
   assert.deepEqual([now.cols, now.rows, now.wide, now.high], [cols, rows, 0, 0]);
   // A redraw over the full width stays one line per row. VI: Vẽ lại hết bề rộng vẫn mỗi hàng một dòng.
   await write(box(cols));
   await settled();
   assert.equal((await rowsShown())[2], `└${'─'.repeat(cols - 2)}┘`);
});

test('a Windows console that grew keeps the lines above it, any other takes them back', async () => {
   // Windows leaves the cursor in its row and prints its screen again from the top; elsewhere nothing is printed again.
   // VI: Windows để con trỏ ở nguyên hàng và in lại màn hình của nó từ trên cùng; hệ khác không in lại gì.
   const numbers = Array.from({ length: 90 }, (_, n) => String(n + 1));
   const [low, high] = [{ cols: 80, rows: 24 }, { cols: 51, rows: 33 }];
   const again = { text: `\x1b[H${numbers.slice(-24).join('\r\n')}\x1b[J`, ...high };
   const left = async (parts, windows) => {
      await screen.evaluate((all) => window.replay(...all), [parts, high.cols, high.rows, true, windows]);
      await settled();
      return screen.evaluate(() => ({ above: term.buffer.active.baseY, lines: Array.from({ length: term.buffer.active.length }, (_, y) => term.buffer.active.getLine(y).translateToString(true)).filter(Boolean) }));
   };
   const printed = { text: numbers.join('\r\n'), ...low };
   assert.deepEqual(await left([printed, again], true), { above: 66, lines: numbers });
   assert.deepEqual(await left([printed], false), { above: 57, lines: numbers });
});

// What a Windows console does, as recorded on Windows 11: it prints its screen again from the first row it still shows (DTD-2189).
// VI: Đúng như console Windows làm, theo bản ghi trên Windows 11: nó in lại màn hình từ hàng đầu tiên nó còn hiện (DTD-2189).
const long = (from, to) => Array.from({ length: to - from + 1 }, (_, n) => `${'x'.repeat(85)} said ${String(Math.ceil((from + n) / 2)).padStart(4, '0')}`);
const printed = (from, to) => `${long(from, to).join('\r\n')}\r\nPS>`;
const again = (from, to, first = '') => `\x1b[?25l${first}\x1b[H${printed(from, to)}\x1b[J\x1b[?25h`;
const whole = () => screen.evaluate(() => {
   const { active } = term.buffer, lines = [];
   for (let y = 0; y < active.length; y++) {
      const line = active.getLine(y);
      if (line.isWrapped) lines[lines.length - 1] += line.translateToString(true);
      else lines.push(line.translateToString(true));
   }
   return { lines: lines.filter(Boolean), rows: active.length - active.baseY };
});

test('long lines of a Windows console are read once each after its width changed, also two that say the same', async () => {
   const [turned, phone, desk] = [{ cols: 104, rows: 14 }, { cols: 51, rows: 33 }, { cols: 120, rows: 30 }];
   const parts = [
      { text: printed(1, 20), ...turned },
      // All of the screen still fits. VI: Cả màn hình vẫn vừa.
      { text: again(8, 20), ...phone },
      { text: `${again(8, 20)}\x1b[14;1H${printed(21, 45)}`, ...desk },
      // Twice as many rows as fit: only the last 33 are printed again. VI: Số hàng gấp đôi chỗ có: chỉ 33 hàng cuối được in lại.
      { text: again(30, 45), ...phone },
   ];
   await screen.evaluate((all) => window.replay(...all), [parts, phone.cols, phone.rows, true, true]);
   await settled();
   assert.deepEqual(await whole(), { lines: [...long(1, 45), 'PS>'], rows: 33 });
});

test('while a Windows console prints, its size changes for the phone when it prints its screen again', async () => {
   const [phone, turned] = [{ cols: 51, rows: 33 }, { cols: 104, rows: 14 }];
   await screen.evaluate((all) => window.replay(...all), [[{ text: long(1, 40).join('\r\n'), ...turned }], turned.cols, turned.rows, true, true]);
   await screen.evaluate(([{ cols, rows }, late, screenAgain]) => { window.size(cols, rows); window.write(late); window.write(screenAgain); }, [phone, `\r\n${printed(41, 42)}`, again(30, 42, '\x1b[8;33;51t')]);
   await settled();
   assert.deepEqual(await whole(), { lines: [...long(1, 42), 'PS>'], rows: 33 });
   await screen.evaluate(() => window.size(60, 20));
   await until('the new size without a screen printed again', () => screen.evaluate(() => term.cols === 60 && term.rows === 20));
});

test('a Windows console that starts to print its screen again in two pieces is understood wherever it is cut', async () => {
   const [turned, phone] = [{ cols: 104, rows: 14 }, { cols: 51, rows: 33 }];
   const start = '\x1b[?25l\x1b[8;33;51t\x1b[m\x1b[H';
   for (let at = 1; at < start.length; at++) {
      await screen.evaluate((all) => window.replay(...all), [[{ text: printed(1, 20), ...turned }], turned.cols, turned.rows, true, true]);
      await screen.evaluate(([{ cols, rows }, one, two]) => { window.size(cols, rows); window.write(one); window.write(two); }, [phone, start.slice(0, at), `${start.slice(at)}${printed(8, 20)}\x1b[J\x1b[?25h`]);
      await settled();
      assert.deepEqual(await whole(), { lines: [...long(1, 20), 'PS>'], rows: 33 }, `cut after ${at}`);
   }
});

test('what stands under a full-screen program of a Windows console is whole once it ends, whatever sizes it had', async () => {
   const [desk, phone, turned] = [{ cols: 120, rows: 30 }, { cols: 51, rows: 33 }, { cols: 104, rows: 14 }];
   const frame = ({ cols, rows }) => `\x1b[?25l\x1b[H${Array.from({ length: rows }, (_, y) => `${y + 1} of ${cols}\x1b[K`).join('\r\n')}`;
   const parts = [
      { text: `${printed(1, 40)}\x1b[?1049h${frame(desk)}`, ...desk },
      { text: frame(turned), ...turned },
      { text: frame(phone), ...phone },
   ];
   await screen.evaluate((all) => window.replay(...all), [parts, phone.cols, phone.rows, true, true]);
   await settled();
   assert.deepEqual(await whole(), { lines: Array.from({ length: 33 }, (_, y) => `${y + 1} of 51`), rows: 33 });
   // The last 33 rows of what stood on the 30 rows of the desk. VI: 33 hàng cuối của những gì đứng trên 30 hàng của máy tính.
   await write(`\x1b[?1049l${again(25, 40)}`);
   await settled();
   assert.deepEqual(await whole(), { lines: [...long(1, 40), 'PS>'], rows: 33 });
});

test('a Windows terminal whose history is full changes its width too', async () => {
   const [desk, phone] = [{ cols: 120, rows: 30 }, { cols: 51, rows: 33 }];
   await screen.evaluate((all) => window.replay(...all), [[{ text: printed(1, 6000), ...desk }, { text: again(5985, 6000), ...phone }], phone.cols, phone.rows, true, true]);
   await settled();
   const { lines, rows } = await whole();
   assert.deepEqual([lines.slice(-101), rows], [[...long(5901, 6000), 'PS>'], 33]);
});

test('the space after a prompt that fills its row goes on to the next one in a Windows console, and comes back', async () => {
   const prompt = `PS C:\\${'folder\\'.repeat(9)}>`;
   const short = Array.from({ length: 20 }, (_, n) => `line ${n + 1}`);
   const from = `\x1b[?25l\x1b[H${short.slice(12).join('\x1b[K\r\n')}\x1b[K\r\n${prompt}`;
   const wide = { cols: 80, rows: 10 }, same = { cols: prompt.length, rows: 10 }, narrow = { cols: prompt.length - 1, rows: 10 };
   const parts = [{ text: `${short.join('\r\n')}\r\n${prompt} `, ...wide }, { text: `${from}\r\n\x1b[K\x1b[1C\x1b[?25h`, ...same }];
   await screen.evaluate((all) => window.replay(...all), [parts, same.cols, same.rows, true, true]);
   await settled();
   assert.deepEqual(await whole(), { lines: [...short, prompt], rows: 10 });
   // One narrower: the prompt takes both rows itself. VI: Hẹp hơn một cột: chính dấu nhắc chiếm cả hai hàng.
   await screen.evaluate(([{ cols, rows }, words]) => { window.size(cols, rows); window.write(words); }, [narrow, `${from}\x1b[K\x1b[1C\x1b[?25h`]);
   await settled();
   assert.deepEqual(await whole(), { lines: [...short, prompt], rows: 10 });
});

test('a terminal opened again shows its last screen at once, never the pieces before it', async () => {
   const [desk, phone] = [{ cols: 120, rows: 30 }, { cols: 51, rows: 33 }];
   const last = 'x'.repeat(30);
   const parts = [{ text: printed(1, 4000), ...desk }, { text: `${again(3985, 4000)}\r\n${printed(1, 4000)}`, ...phone }, { text: `\x1b[2J\x1b[H${last}`, ...phone }];
   for (const windows of [true, false]) {
      await write('\x1bcbefore', true);
      await settled();
      const seen = await screen.evaluate((all) => new Promise((done) => {
         const { active } = term.buffer, shown = [];
         // As slow as a slow phone: xterm by itself stops holding its drawing back after a second.
         // VI: Chậm như một điện thoại chậm: xterm tự thôi hoãn vẽ sau một giây.
         const slow = term.onLineFeed(() => { for (const end = performance.now() + 0.4; performance.now() < end; ); });
         const draws = term.onRender(() => shown.push(term.buffer.active.getLine(term.buffer.active.viewportY).translateToString(true)));
         window.replay(...all);
         term.write('', () => setTimeout(() => (slow.dispose(), draws.dispose(), done([...new Set(shown)])), 200));
      }), [parts, phone.cols, phone.rows, true, windows]);
      // What was on the screen may stay there until all is read. VI: Thứ đang có trên màn hình được ở lại tới khi đọc hết.
      assert.deepEqual(seen.filter((one) => one !== last && one !== 'before'), [], windows ? 'Windows' : 'elsewhere');
      assert.ok(seen.includes(last));
   }
});

test('a terminal that keeps the computer’s size slides under the finger, sideways too', async () => {
   await screen.evaluate((all) => window.replay(...all), [[{ text: `${'x'.repeat(119)}END`, cols: 160, rows: 24 }], 160, 24, true]);
   await settled();
   const before = await place();
   assert.deepEqual([before.cols, before.x], [160, 0]);
   assert.ok(before.wide > 300);
   assert.equal(await drag(path(-150, 0)), true, 'the app does not turn the page meanwhile');
   assert.ok((await place()).x > 100);
   await drag(path(-150, 0));
   await screen.evaluate(() => slide(1e6, 0));
   assert.equal((await place()).x, before.wide);
   await write('more');
   await settled();
   assert.equal((await place()).x, before.wide, 'output does not move it back');
});

// A phone on its side (DTD-2143). VI: Điện thoại nằm ngang (DTD-2143).
test('with the whole width in view every column fits, and some rows with the keyboard open', async () => {
   const letters = () => screen.evaluate(() => term.options.fontSize);
   const before = await letters();
   const [, height] = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize());
   await screen.evaluate((all) => window.replay(...all), [[{ text: `${'x'.repeat(97)}END`, cols: 100, rows: 24 }], 100, 24, true]);
   await screen.evaluate(() => window.whole(true, 0));
   await settled();
   const now = await place();
   assert.deepEqual([now.cols, now.rows, now.wide], [100, 24, 0], 'the computer’s size, and nothing to slide to');
   const small = await letters();
   assert.ok(small < before);
   await resizeWindow(70);
   await until('five rows', () => screen.evaluate(() => box.clientHeight < 100 && 5 * cell().height <= box.clientHeight));
   await resizeWindow(height);
   await until('the letters it had', async () => (await letters()) === small);
   // Larger by hand: it slides again. VI: Người dùng tăng cỡ chữ: lại trượt được.
   await screen.evaluate(() => window.whole(true, 4));
   await settled();
   assert.ok((await place()).wide > 100);
   await screen.evaluate(() => window.whole(false, 0));
   await settled();
   assert.equal(await letters(), before);
});

test('the keyboard changes no size, opened and closed many times, and the cursor stays in view', async () => {
   const [cols, rows] = await screen.evaluate(() => { room = ''; window.said.length = 0; fit(); const { cols, rows } = window.said.find(({ type }) => type === 'room'); return [cols, rows]; });
   await screen.evaluate((all) => window.replay(...all), [[{ text: Array.from({ length: rows }, (_, index) => `row ${index + 1}`).join('\r\n'), cols, rows }], cols, rows, true]);
   await settled();
   const before = await rowsShown();
   await screen.evaluate(() => void (window.said.length = 0));
   const high = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize()[1]);
   for (let n = 0; n < 5; n++) {
      await resizeWindow(Math.round(high / 2));
      await until('the last row, with the cursor, in view', async () => { const { y, high: most } = await place(); return most > 100 && Math.abs(y - most) < 2; }, 5000);
      await resizeWindow(high);
      await until('the whole page', async () => (await place()).high === 0);
   }
   assert.deepEqual(await rowsShown(), before);
   // A program that hides the cursor and leaves it under all it drew, as Claude Code does. VI: Chương trình ẩn con trỏ và để nó dưới mọi thứ đã vẽ, như Claude Code.
   await write(`\x1b[?25l\x1b[2J\x1b[HTrust this?\r\n1. No\x1b[${rows};1H`);
   await resizeWindow(Math.round(high / 2));
   await until('the lower page', async () => (await place()).high > 100, 5000);
   await settled();
   assert.equal((await place()).y, 0, 'its words are in view');
   // As in an editor: the whole screen is full, and the cursor stands in its first row. VI: Như trong trình soạn thảo: màn đầy chữ, con trỏ ở hàng đầu.
   await write(`\x1b[?25h${before.map((words, y) => `\x1b[${y + 1};1H${words}`).join('')}\x1b[1;1H`);
   await settled();
   assert.equal((await place()).y, 0, 'the cursor is in view');
   await resizeWindow(high);
   await until('the whole page again', async () => (await place()).high === 0);
   await new Promise((done) => setTimeout(done, 300));
   assert.deepEqual(await screen.evaluate(() => window.said.filter(({ type }) => type === 'room')), [], 'no other size is asked for');
});

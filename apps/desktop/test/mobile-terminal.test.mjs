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
const typing = () => screen.evaluate(() => document.activeElement.className.includes('textarea'));
const chosen = () => screen.evaluate(() => { const at = term.getSelectionPosition(); return at && [at.start.x, at.start.y - term.buffer.active.viewportY, at.end.x, at.end.y - term.buffer.active.viewportY]; });
// The middle of a character on the screen. VI: Giữa một ký tự trên màn hình.
const middle = (x, y) => screen.evaluate(([column, row]) => { const { left, top } = document.querySelector('.xterm-screen').getBoundingClientRect(), { width, height } = cell(); return [left + (column + 0.5) * width, top + (row + 0.5) * height]; }, [x, y]);
const grip = (end) => screen.evaluate((name) => { const { left, top } = document.querySelector(`[data-end=${name}]`).getBoundingClientRect(); return [left + 16, top + 16]; }, end);
const between = ([x, y], [toX, toY], steps = 8) => Array.from({ length: steps + 1 }, (_, step) => [[x + ((toX - x) * step) / steps, y + ((toY - y) * step) / steps]]);

test('a touch that stops a throw does not open the keyboard, a tap does', async () => {
   await write('\x1bc' + Array.from({ length: 400 }, (_, index) => `some words on line ${index}`).join('\r\n'), true);
   await until('the end', async () => (await at())[0] > 300);
   await screen.evaluate(() => document.activeElement.blur());
   // On a busy machine the finger can rest too long before it lifts, and then nothing is thrown: throw again.
   // VI: Trên máy đang bận, ngón tay có thể dừng quá lâu trước khi nhấc nên không thành cú hất: hất lại.
   const isThrown = async () => { await fingers([...between([200, 150], [200, 450]), []], 8); return screen.evaluate(() => !!coasting); };
   await until('it is thrown', isThrown);
   await fingers([[[200, 200]], []]);
   assert.equal(await screen.evaluate(() => coasting), 0);
   assert.equal(await typing(), false);
   await until('it is thrown again', isThrown);
   await screen.evaluate(() => window.goTo());
   await new Promise((done) => setTimeout(done, 100));
   assert.equal(...(await at()), 'what is typed meanwhile keeps the end in view');
   await fingers([[[200, 200]], []]);
   assert.equal(await typing(), true);
   await screen.evaluate(() => document.activeElement.blur());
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
   assert.ok((await at())[0] > 200, 'a finger scrolls');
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
   await screen.evaluate(() => { dragged = { x: 0, y: 0 }; held = true; term.clearSelection(); });
   const [from] = await at();
   await fingers([...between([200, 200], [200, 300]), [[200, 300]], []]);
   assert.ok((await at())[0] < from, 'the next finger scrolls');
   assert.equal(await chosen(), undefined);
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

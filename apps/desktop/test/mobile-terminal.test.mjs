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
for (const [length, folder] of [['long', 'C:\\work\\flowie\\workspaces\\acme-web\\a-branch-with-a-long-name\\apps'], ['short', 'C:\\work\\acme']]) {
   test(`a command recalled or edited stands after a ${length} prompt, never over it`, async () => {
      const prompt = `PS ${folder}> `;
      const at = (row) => `\x1b[${row};${prompt.length + 1}H`;
      await write(`\x1bc${heard('A')}${prompt}echo two${at(1)}echo one\r\n${heard('C', ';cmdline_url=echo')}one\r\n${heard('D', ';0')}${heard('A')}${prompt}`, true);
      assert.deepEqual(await lines(), [`${prompt}echo one`, 'one', prompt.trimEnd()]);
      // The computer's screen is full, so its last row is 20; the phone's is another. VI: Màn hình máy tính đã đầy nên hàng cuối của nó là 20; của điện thoại thì khác.
      await write(`\x1bc${many.join('\r\n')}\r\n${heard('A')}${prompt}echo two${at(20)}Xecho two${at(20)}         ${at(20)}echo six\r\n${heard('C', ';cmdline_url=echo')}six`, true);
      assert.deepEqual(await lines(), [...many, `${prompt}echo six`, 'six']);
      await write(`${prompt}\x1b[2J\x1b[Hclean`);
      assert.equal((await screen.evaluate(() => term.buffer.active.getLine(term.buffer.active.baseY).translateToString(true))), 'clean');
   });
}

// The lines of a terminal through many widths of its tile, in the real app with a real shell (DTD-2266).
// VI: Các dòng của terminal qua nhiều bề rộng của ô, trong app thật với shell thật (DTD-2266).
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

let work;
let pane;
const tile = () => pane.locator('[data-tile="tab-0"]');
const rows = () => tile().evaluate((node) => [...node.querySelectorAll('.xterm-rows > div')].map((row) => row.textContent.replaceAll('\u00a0', ' ').trimEnd()));
const type = async (line) => {
   await tile().locator('.xterm-screen').click();
   await pane.keyboard.type(line);
   await pane.keyboard.press('Enter');
};
// Sets the tile's width as its app would, in one frame for each step. VI: Đặt bề rộng của ô như app sẽ đặt, mỗi nấc một khung hình.
const drag = (from, to, steps) => tile().evaluate(async (node, [from, to, steps]) => {
   for (let step = 1; step <= steps; step++) {
      node.style.width = `${Math.round(from + ((to - from) * step) / steps)}px`;
      await new Promise(requestAnimationFrame);
   }
}, [from, to, steps]);
// Nothing on the screen moves for a while. VI: Một lúc không có gì trên màn hình thay đổi.
const still = async () => {
   let was;
   let since = Date.now();
   await until('a still screen', async () => {
      const now = (await rows()).join('\n');
      if (now !== was) [was, since] = [now, Date.now()];
      return Date.now() - since > 600;
   }, 15_000);
};
// Every line of these numbers is there once. VI: Mỗi dòng trong các số này có đúng một lần.
const whole = async (from, to) => {
   // Read page by page from the top: on each page the numbers follow one another, so a line lost or there twice shows.
   // VI: Đọc từng trang từ đầu: trên mỗi trang các số nối tiếp nhau, nên dòng bị mất hoặc hiện hai lần sẽ lộ ra.
   await tile().locator('.xterm-screen').click();
   const turn = async (key, times) => {
      for (let time = 0; time < times; time++) await pane.keyboard.press(key);
      await still();
   };
   await turn('Shift+PageUp', 9);
   const seen = new Set();
   for (let page = 0; page < 9 && !seen.has(to); page++) {
      const here = (await rows()).flatMap((row) => (/^L\d{4}x/.test(row) ? [Number(row.slice(1, 5))].filter((line) => line >= from) : []));
      assert.deepEqual(here, here.map((_line, index) => here[0] + index), `page ${page + 1}`);
      for (const line of here) seen.add(line);
      await turn('Shift+PageDown', 1);
   }
   assert.deepEqual([...seen], Array.from({ length: to - from + 1 }, (_one, index) => from + index));
};

before(async () => {
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'terminal', label: 'Terminal' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'lines.mjs'), "const [from, to] = process.argv.slice(2).map(Number); for (let line = from; line <= to; line++) console.log(`L${String(line).padStart(4, '0')}${'x'.repeat(90)}`);\n");
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
});
after(() => work?.end());

test('every line is there once after the tile was dragged narrower and wider, a print between', async () => {
   await until('the shell', async () => /[>$%#] *$/.test((await rows()).filter(Boolean).at(-1) ?? ''), 30_000);
   const { width } = await tile().boundingBox();
   for (const [from, steps] of [[1, 30], [16, 1], [31, 12]]) {
      await type(`node lines.mjs ${from} ${from + 14}`);
      await until('the lines', async () => (await rows()).some((row) => row.startsWith(`L${String(from + 14).padStart(4, '0')}`)));
      await still();
      await drag(width, 420, steps);
      await still();
      await drag(420, width, steps);
      await still();
   }
   await whole(1, 45);
});

// A busy computer: what the shell prints reaches the window late, while the tile gets wider. The prompt is longer than the narrow tile (DTD-2354).
// VI: Máy đang bận: những gì shell in tới cửa sổ trễ, trong lúc ô rộng ra. Dấu nhắc dài hơn bề rộng của ô lúc hẹp (DTD-2354).
test('every line is there once when the shell hears late that the tile got wider', async () => {
   if (process.platform !== 'win32') await type(`PS1='${'p'.repeat(78)}% '`);
   const late = (ms) => work.app.evaluate(({ webContents }, ms) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      const send = (globalThis.sendOwn ??= view.send.bind(view));
      view.send = (channel, ...values) => (ms && /^ai:pty:(data|size)$/.test(channel) ? void setTimeout(() => send(channel, ...values), ms) : send(channel, ...values));
   }, ms);
   const { width } = await tile().boundingBox();
   await type('node lines.mjs 101 115');
   await until('the lines', async () => (await rows()).some((row) => row.startsWith('L0115')));
   await still();
   await drag(width, 420, 12);
   await still();
   await late(60);
   await drag(420, width, 12);
   await still();
   await late(0);
   await whole(101, 115);
});

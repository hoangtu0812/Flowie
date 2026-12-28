// The prompt that Flowie draws (DTD-2152): a bar over rows that the shell printed. Whatever moves those rows, every `❯` has its bar right
// above it and no bar is anywhere else.
// VI: Dấu nhắc do Flowie vẽ (DTD-2152): một thanh nằm đè lên các hàng do shell in ra. Dù các hàng đó dời đi vì lý do gì, mỗi `❯` đều có thanh
// VI: của nó ngay phía trên, và không có thanh nào ở chỗ khác.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

let work, pane, deep;
const tile = () => pane.locator('[data-tile][data-tab-kind="terminal"]:visible');
const type = async (line) => {
   await tile().locator('.xterm-helper-textarea').focus();
   await pane.keyboard.type(line);
   await pane.keyboard.press('Enter');
};
// What is in sight: the rows as text, the bars, and what is wrong between them. VI: Những gì đang thấy: các hàng chữ, các thanh, và chỗ không khớp giữa chúng.
const look = () => tile().evaluate((node) => {
   const rows = [...node.querySelector('.xterm-rows').children];
   const box = node.querySelector('.xterm-screen').getBoundingClientRect();
   const cell = box.height / rows.length;
   const text = rows.map((row) => row.textContent.replaceAll('\u00a0', ' ').trimEnd());
   const bars = [...node.querySelectorAll('[data-prompt]')].map((bar) => {
      const { bottom, right, height } = bar.getBoundingClientRect();
      return { row: Math.round((bottom - box.top) / cell) - 1, state: bar.dataset.prompt, words: bar.innerText.replace(/\s+/g, ' '), fits: right <= box.right + 1 && bar.scrollWidth <= bar.clientWidth + 1 && height === 24 };
   });
   const wrong = [
      ...text.flatMap((line, row) => (line.startsWith('❯') && row && !bars.some((bar) => bar.row === row - 1) ? [`no bar above row ${row}: ${line}`] : [])),
      ...bars.flatMap((bar) => (bar.row < text.length - 1 && !text[bar.row + 1].startsWith('❯') ? [`a bar above row ${bar.row + 1}: ${text[bar.row + 1]}`] : [])),
      ...bars.flatMap((bar) => (bar.fits ? [] : [`does not fit: ${bar.words}`])),
   ];
   return { text, bars, wrong };
});
const settled = async (what, enough = () => true) => {
   let seen;
   await until(`${what}: ${JSON.stringify(seen)}`, async () => ((seen = await look()), !seen.wrong.length && seen.bars.length && enough(seen))).catch(() => assert.fail(`${what}\n${JSON.stringify(seen.wrong)}\n${JSON.stringify(seen.bars)}\n${seen.text.join('\n')}`));
   return seen;
};
const shot = async (name) => process.env.FLOWIE_SHOTS && (await pane.waitForTimeout(300), await work.shot(`prompt-${name}`));
const waits = ({ bars }) => bars.at(-1)?.state === 'waits';
const width = async (px) => {
   await tile().evaluate((node, px) => ((node.dataset.was ??= node.style.width), (node.style.width = px ? `${px}px` : node.dataset.was)), px);
   await pane.waitForTimeout(400);
};

before(async () => {
   work = await openWorkspaceApp({
      settings: { prompt: undefined },
      make: async (repository, git) => {
         deep = join(repository, 'packages', 'a-folder-with-a-rather-long-name', 'another-long-folder-name', 'src');
         await mkdir(deep, { recursive: true });
         await writeFile(join(repository, 'readme.md'), 'one\n');
         await writeFile(join(repository, 'full.mjs'), "process.stdout.write('\\x1b[?1049h\\x1b[2J\\x1b[Hthe whole screen'); setTimeout(() => process.stdout.write('\\x1b[?1049l'), 2500);\n");
         await writeFile(join(repository, 'fails.mjs'), 'process.exit(3);\n');
         await writeFile(join(repository, 'waits.mjs'), "console.log('waiting'); setInterval(() => {}, 1000);\n");
         await writeFile(join(repository, 'lines.mjs'), "for (let line = 1; line <= 60; line++) console.log(`line ${line} of a long list of lines that wraps in a narrow tile`);\n");
         git('switch', '-q', '-c', 'feat/addresses-in-one-order');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         await writeFile(join(repository, 'readme.md'), 'two\n');
      },
      tabs: [{ contentType: 'terminal', label: 'Terminal' }],
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
});
after(() => work?.end());

test('each command has its bar: folder, branch, changes, how long it took and when', async () => {
   await settled('the first prompt', waits);
   await type('echo one');
   await settled('two prompts', (seen) => waits(seen) && seen.bars.length === 2);
   await type('node fails.mjs');
   const { bars, text } = await settled('three prompts', (seen) => waits(seen) && seen.bars.length === 3);
   assert.match(bars[0].words, /^checkout on feat\/addresses-in-one-order ±1 \d+\.\d s \d\d:\d\d$/);
   // The arrow after a command that failed is red, and the prompts of commands that ran step back. VI: Mũi tên sau lệnh lỗi thì đỏ, và dấu nhắc của lệnh đã chạy thì lùi về sau.
   const drawn = await tile().evaluate((node) => ({
      arrows: [...node.querySelectorAll('.xterm-rows > div')].filter((row) => row.textContent.startsWith('❯')).map((row) => getComputedStyle(row.firstElementChild).color),
      faded: [...node.querySelectorAll('[data-prompt]')].map((bar) => getComputedStyle(bar).opacity),
      marks: node.querySelectorAll('.command-mark').length,
      title: node.querySelector('[data-prompt-folder]').title,
   }));
   assert.deepEqual(drawn, { arrows: ['rgb(21, 120, 75)', 'rgb(21, 120, 75)', 'rgb(196, 38, 46)'], faded: ['0.72', '0.72', '1'], marks: 0, title: drawn.title });
   assert.match(drawn.title, /[\\/]checkout$/);
   assert.match(bars[2].words, /^checkout on feat\/addresses-in-one-order ±1 \d\d:\d\d$/);
   assert.ok(text.includes('❯ echo one'));
   await shot('three');
});

test('it stays in place as the tile changes its size', async () => {
   await type(`cd '${deep}'`);
   await settled('in the folder', (seen) => waits(seen) && / › src on feat/.test(seen.bars.at(-1).words));
   await type(`node '${join(work.repository, 'lines.mjs')}'`);
   await settled('at its own size', (seen) => waits(seen) && /^line \d+/.test(seen.text[0]));
   for (const px of [900, 545, 330, 200, 700, 0]) {
      await width(px);
      const { bars, text } = await settled(`${px} px`, waits);
      const { words, row } = bars.at(-1);
      if (px === 330) assert.match(words, /^src on feat.*±1$/, 'one bar with the last folder, however deep that is');
      if (px === 330) assert.match(text[row], /^src$/, 'and one row of the screen');
      assert.equal(/\d\d:\d\d$/.test(words), !px || px >= 450, words);
      assert.equal(/ › /.test(words), !px || px >= 545, words);
      await shot(`width-${px}`);
   }
});

// PSReadLine looks for its row again only where the size differs from its last drawing, so one that came back left the words rows below the sign.
// VI: PSReadLine chỉ tìm lại hàng của nó khi cỡ khác lần vẽ trước, nên cỡ trở về như cũ từng để chữ nằm cách dấu nhắc vài hàng phía dưới.
test('what is typed after the size changed and came back stands beside the sign', async () => {
   await type(`node '${join(work.repository, 'lines.mjs')}'`);
   await settled('a full screen', (seen) => waits(seen) && /^line \d+/.test(seen.text[0]));
   for (const [words, whole] of [['echo beside', '❯ echo beside'], ['-it', '❯ echo beside-it']]) {
      await width(330);
      await width(0);
      await pane.keyboard.type(words);
      await settled(`typed ${words}`, (seen) => waits(seen) && seen.text.includes(whole));
   }
   await shot('typed-after-size');
   await pane.keyboard.press('Enter');
   await settled('it ran', (seen) => waits(seen) && seen.text.includes('beside-it'));
});

// Only Windows gets a key of Flowie's before the person's own, and one that a search does not know would end it.
// VI: Chỉ Windows nhận một phím của Flowie trước phím của người dùng, và phím mà chế độ tìm không biết sẽ kết thúc việc tìm.
test('a search through the history goes on after the size changed and came back', { skip: process.platform !== 'win32' }, async () => {
   const searched = (words) => until(`the search for ${words}`, async () => (await look()).text.some((line) => line.startsWith(`bck-i-search: ${words}_`))).catch(async () => assert.fail(`${words}\n${(await look()).text.join('\n')}`));
   await pane.keyboard.press('Control+r');
   await pane.keyboard.type('lines');
   await searched('lines');
   await width(330);
   await width(0);
   await pane.keyboard.type('.mjs');
   await searched('lines.mjs');
   await pane.keyboard.press('Escape');
   await pane.keyboard.press('Control+c');
   await settled('a prompt again', (seen) => waits(seen) && seen.text.findLast(Boolean) === '❯');
});

test('it goes with the text as that scrolls', async () => {
   await tile().locator('.xterm-screen').hover();
   for (let turn = 0; turn < 14; turn++) {
      await pane.mouse.wheel(0, -333);
      await pane.waitForTimeout(80);
      const seen = await look();
      assert.deepEqual(seen.wrong, [], seen.text.join('\n'));
   }
   await shot('scrolled');
   await until('the end again', async () => (await pane.mouse.wheel(0, 999), waits(await look())));
   await settled('at the end', waits);
});

test('clear, a full screen program and a long command leave none behind', async () => {
   await type('clear');
   await settled('cleared', (seen) => waits(seen) && seen.bars.length === 1);
   await type(`node '${join(work.repository, 'full.mjs')}'`);
   await until('the program has the screen', async () => (await look()).text[0].startsWith('the whole screen'));
   assert.deepEqual((await look()).bars, []);
   await shot('full-screen');
   await settled('the program left', (seen) => waits(seen) && seen.bars.length === 2);
   await type(`echo ${'a-long-word-'.repeat(20)}`);
   await settled('a long command', (seen) => waits(seen) && seen.bars.length === 3);
   await width(400);
   await settled('a long command, narrow', waits);
   await width(0);
   await shot('long');
   await pane.keyboard.press('Control+l');
   await settled('Ctrl L', (seen) => waits(seen) && seen.bars.length === 1);
});

test('what is copied is what the shell printed', async () => {
   await type('echo copied');
   await settled('its prompt', (seen) => waits(seen) && seen.text.includes('copied'));
   const { text } = await look();
   const row = text.lastIndexOf('copied') - 2;
   const box = await tile().locator('.xterm-screen').boundingBox();
   const cell = box.height / text.length;
   // From the folder's tag, which takes the mouse for its title, to the end of what it printed. VI: Kéo từ thẻ thư mục, vốn nhận chuột để hiện đường dẫn, tới hết phần được in ra.
   await pane.mouse.move(box.x + 30, box.y + (row + 0.5) * cell);
   await pane.mouse.down();
   await pane.mouse.move(box.x, box.y + (row + 0.5) * cell, { steps: 3 });
   await pane.mouse.move(box.x + 200, box.y + (row + 2.5) * cell, { steps: 5 });
   await pane.mouse.up();
   await pane.evaluate(() => document.execCommand('copy'));
   // PowerShell drawing its prompt again after a new size clears the rest of the row with spaces, which are then text it printed.
   // VI: PowerShell vẽ lại dấu nhắc sau khi đổi cỡ thì xoá phần còn lại của dòng bằng dấu cách, và đó cũng là chữ nó đã in.
   assert.match((await work.app.evaluate(({ clipboard }) => clipboard.readText())).replaceAll('\r\n', '\n'), /^\w*\n❯ echo copied *\ncopied$/);
   await tile().locator('.xterm-helper-textarea').focus();
});

test('a terminal that is there again has the same bars', async () => {
   await type('echo before');
   const old = await settled('before', (seen) => waits(seen) && seen.text.includes('before'));
   await work.reopen();
   pane = work.pane;
   const now = await settled('opened again', waits);
   assert.equal(now.bars.at(-2).words, old.bars.at(-2).words);
   await shot('opened-again');
});

test('a command that runs says so', async () => {
   await type(`node '${join(work.repository, 'waits.mjs')}'`);
   const { bars } = await settled('it runs', (seen) => seen.bars.at(-1).state === 'runs' && seen.text.includes('waiting'));
   assert.match(bars.at(-1).words, /running \d\d:\d\d$/);
   const cut = (part) => tile().locator(`[data-prompt="runs"] [data-prompt-${part}] .truncate:visible`).evaluate((node) => node.scrollWidth > node.clientWidth);
   assert.deepEqual([await cut('folder'), await cut('branch')], [false, true], 'the branch gives way before the folder');
   await shot('runs');
   await width(200);
   await settled('it runs, narrow', (seen) => seen.bars.at(-1).state === 'runs');
   assert.ok(await tile().locator('[data-prompt="runs"]').evaluate((node) => node.scrollWidth <= node.clientWidth), 'in the narrowest tile the whole bar fits');
   await shot('runs-narrow');
   await width(0);
   await settled('it runs, wide again', (seen) => seen.bars.at(-1).state === 'runs');
   const tint = (part) => tile().locator(`[data-prompt-${part}]:visible`).last().evaluate((node) => Number(/([\d.]+)\)$/.exec(getComputedStyle(node).backgroundColor)[1]));
   assert.deepEqual([await tint('time'), await tint('folder')], [0.07, 0.13], 'the time is quieter than the folder');
   await pane.keyboard.press('Control+c');
   await settled('it was stopped', waits);
});

test('the choice in Settings changes the prompt in sight, with what is being typed in it', async () => {
   const openSettings = async () => {
      await pane.getByRole('button', { name: 'Settings menu' }).click();
      await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
      await pane.locator('[data-settings-section="appearance"]').click();
   };
   const choose = (style) => pane.evaluate(async (prompt) => document.querySelector(`[data-prompt-style="${prompt}"]`).click(), style);
   await pane.keyboard.type('echo half');
   await until('it is typed', async () => (await look()).text.includes('❯ echo half'));
   await openSettings();
   await pane.locator('[data-prompt-styles]').scrollIntoViewIfNeeded();
   assert.equal(await pane.locator('[data-prompt-style="flowie"]').getAttribute('aria-checked'), 'true');
   assert.equal(await pane.locator('[data-prompt-styles] [data-prompt]').count(), 2, 'a picture of each that Flowie draws');
   await shot('settings');
   const kind = async (style, shows) => {
      await choose(style);
      await pane.locator(`[data-prompt-style="${style}"][aria-checked="true"]`).waitFor();
      await pane.getByRole('button', { name: 'Back to app' }).first().click();
      await tile().waitFor();
      await until(style, async () => shows(await look())).catch(async () => assert.fail(`${style}: ${JSON.stringify(await look())}`));
      await shot(`style-${style}`);
      if (style === 'flowie') return;
      await openSettings();
   };
   await kind('plain', ({ bars, wrong }) => bars.at(-1)?.words === 'src feat/addresses-in-one-order ±1' && wrong.every((one) => one.startsWith('does not fit')));
   await kind('mine', ({ bars, text }) => !bars.length && text.some((line) => /^[^❯]*[>$%#] echo half$/.test(line)));
   await kind('flowie', ({ bars, text, wrong }) => !wrong.length && bars.at(-1)?.state === 'waits' && text.includes('❯ echo half') && !text.some((line) => line.startsWith('PS ')));
});

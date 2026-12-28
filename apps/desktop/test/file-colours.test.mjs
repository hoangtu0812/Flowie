// The colours of long code in the real app (DTD-2187): they come after the words, from outside the window, so nothing waits for them. Code
// that takes too long stays plain, and a file that changes meanwhile never shows the colours of the text before.
// VI: Màu của code dài trong app thật (DTD-2187): màu tới sau chữ, từ ngoài cửa sổ, nên không gì phải chờ. Code tô quá lâu thì để chữ thường,
// VI: và file đổi trong lúc đó không bao giờ hiện màu của bản chữ trước.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { showTab, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

// Many plain words take C++ several seconds. VI: Nhiều từ thường khiến C++ mất vài giây.
const WORDS = Array.from({ length: 700 }, (_one, index) => `alpha${index} beta gamma delta omega alpha beta gamma delta omega`);
const ROWS = Array.from({ length: 400 }, (_one, index) => `const row${index} = 'text'; // ${index}`);
let work, pane;
const file = (name) => pane.locator(`[data-file="${name}"]:visible`);
const put = (name, lines) => writeFile(join(work.repository, name), lines.join('\n'));
const coloured = (name) => file(name).locator('span[class^="hljs"]').count();
before(async () => {
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'file', path: 'rows.ts' }, { contentType: 'file', path: 'words.cpp' }, { contentType: 'file', path: 'line.json' }, { contentType: 'terminal', label: 'Shell' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'rows.ts'), ROWS.join('\n'));
         await writeFile(join(repository, 'words.cpp'), 'int short;\n');
         await writeFile(join(repository, 'line.json'), JSON.stringify(Array.from({ length: 3000 }, (_one, id) => ({ id }))));
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   ({ pane } = work);
});
after(() => work?.end());

test('a line added to a long file leaves the colours of the others in place', async () => {
   await showTab(pane, 'file', 'rows.ts');
   await until('the colours', async () => (await file('rows.ts').locator('.hljs-keyword').count()) === ROWS.length);
   // Every row that loses its colours for a moment, or is drawn anew. VI: Mọi dòng mất màu trong chốc lát, hoặc bị vẽ lại.
   await file('rows.ts').locator('.file-code').evaluate((code) => {
      window.__lost = 0;
      new MutationObserver((all) => {
         for (const { removedNodes } of all) for (const node of removedNodes) if (node.nodeType === 1 && (node.matches('.hljs-keyword') || node.querySelector('.hljs-keyword'))) window.__lost++;
      }).observe(code, { childList: true, subtree: true });
   });
   await put('rows.ts', ['let added = 1;', ...ROWS]);
   await until('the new line, coloured', async () => (await file('rows.ts').locator('.hljs-keyword').count()) === ROWS.length + 1);
   // The row with the caret may be drawn again as the caret leaves it. VI: Dòng có con trỏ có thể được vẽ lại khi con trỏ rời đi.
   assert.ok((await pane.evaluate(() => window.__lost)) <= 2);
});

test('code that takes too long stays plain, and the window goes on meanwhile', async () => {
   await showTab(pane, 'file', 'words.cpp');
   await until('the short file, coloured', async () => (await coloured('words.cpp')) > 0);
   await pane.evaluate(() => {
      window.__long = 0;
      new PerformanceObserver((list) => { for (const { duration } of list.getEntries()) window.__long = Math.max(window.__long, duration); }).observe({ entryTypes: ['longtask'] });
   });
   await put('words.cpp', WORDS);
   await file('words.cpp').getByText('alpha699 ').waitFor();
   await pane.waitForTimeout(3000);
   assert.equal(await coloured('words.cpp'), 0);
   // It was over four seconds before; the rest is room for a slow computer. VI: Trước đây là hơn bốn giây; phần dư là cho máy chậm.
   const longest = await pane.evaluate(() => window.__long);
   assert.ok(longest < 1000, `the window stood still for ${longest} ms`);
});

test('letters typed in a terminal while a file is coloured are all there', async () => {
   await put('words.cpp', ['int short;', '']);
   await until('the short file, coloured', async () => (await coloured('words.cpp')) > 0);
   const shell = pane.locator('[data-tile]', { has: pane.locator('.xterm-screen') }).first();
   await until('the shell', async () => /checkout/.test(await shell.locator('.xterm-rows').innerText()));
   await shell.locator('.xterm-screen').click();
   await put('words.cpp', WORDS);
   const typed = 'abcdefghijklmnopqrstuvwxyz'.repeat(4);
   await pane.keyboard.type(`echo ${typed}`, { delay: 20 });
   await until('every letter', async () => (await shell.locator('.xterm-rows').innerText()).replace(/\s/g, '').includes(`echo${typed}`));
});

test('a file that changes while it is coloured gets the colours of its new text only', async () => {
   await put('words.cpp', [...WORDS, 'again']);
   await file('words.cpp').getByText('again', { exact: true }).waitFor();
   await put('words.cpp', ['int now;', ...ROWS.map((_row, index) => `return ${index};`)]);
   await until('the colours of the new text', async () => (await file('words.cpp').locator('.hljs-keyword').count()) === ROWS.length);
   assert.deepEqual(await file('words.cpp').locator('[data-kind="add"], [data-kind="changed"], [data-kind="same"]').evaluateAll((all) => all.slice(0, 2).map((row) => [row.querySelector('.file-text').textContent, [...row.querySelectorAll('span[class^="hljs"]')].map((one) => one.textContent)])), [
      ['int now;', ['int']],
      ['return 0;', ['return', '0']],
   ]);
});

test('a line of very many pieces stays plain and whole', async () => {
   await showTab(pane, 'file', 'line.json');
   await file('line.json').locator('[data-row]').waitFor();
   await pane.waitForTimeout(1500);
   assert.equal(await coloured('line.json'), 0);
   assert.equal(JSON.parse(await file('line.json').locator('.file-text').textContent()).length, 3000);
});

// The outline of a Markdown file (DTD-2269), in the real app: in the page and in the source, by mouse and by keyboard, in a narrow
// tile, and when the file changes on disk.
// VI: Mục lục của file Markdown (DTD-2269), trong app thật: ở dạng trang và chữ gốc, bằng chuột và bằng bàn phím, ở ô hẹp, và khi file
// VI: đổi trên đĩa.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { showTab, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const filler = (name) => Array.from({ length: 30 }, (_one, index) => [`${name} paragraph ${index + 1}.`, '']).flat();
const GUIDE = [
   '# Guide', '', ...filler('Guide'),
   '## Setup with `pnpm` and **care**', '', '```bash', '# not a heading', 'pnpm install', '```', '', ...filler('Setup'),
   '### Same name', '', ...filler('First'),
   '### Same name', '', ...filler('Second'),
   'Underlined', '---', '', ...filler('Underlined'),
   '> ## In a quote', '', '    # code by its indent', '', '#not a heading either', '', '## $x_1$ and ![a map](map.png)', '', 'The end.', '',
];
const WANTED = [
   ['Guide', 0], ['Setup with pnpm and care', 1], ['Same name', 2], ['Same name', 2], ['Underlined', 1], ['In a quote', 1], ['x_1 and [a map]', 1],
];
let work, pane;
const file = (name) => pane.locator(`[data-file="${name}"]:visible`);
const button = (name, label) => file(name).getByRole('button', { name: label, exact: true });
const menu = () => pane.getByRole('menu', { name: 'Outline' });
const items = () => menu().getByRole('menuitem');
const marked = () => menu().locator('[aria-current]').evaluateAll((all) => all.map((one) => [...one.parentElement.children].indexOf(one)));
const view = (name) => file(name).locator('[data-find]');
const open = async (name) => {
   await button(name, 'Outline').click();
   await menu().waitFor();
};
const listed = () => items().evaluateAll((all) => all.map((one) => [one.textContent, (parseFloat(one.style.paddingLeft) - 10) / 14]));
// How far below the top of the view the heading is. VI: Đề mục nằm dưới mép trên của vùng nhìn bao xa.
const below = (name, selector, index) => file(name).evaluate((root, [selector, index]) => root.querySelectorAll(selector)[index].getBoundingClientRect().top - root.querySelector('[data-find]').getBoundingClientRect().top, [selector, index]);
const lineOf = (index) => GUIDE.map((text, at) => (text === '### Same name' ? at + 1 : 0)).filter(Boolean)[index];

before(async () => {
   work = await openWorkspaceApp({
      tabs: ['guide.md', 'plain.md', 'code.py'].map((path) => ({ contentType: 'file', path })),
      make: async (repository, git) => {
         await writeFile(join(repository, 'guide.md'), GUIDE.join('\r\n'));
         await writeFile(join(repository, 'plain.md'), 'No heading.\n\n```\n# in code\n```\n');
         await writeFile(join(repository, 'code.py'), '# a comment\nprint(1)\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   ({ pane } = work);
   await showTab(pane, 'file', 'guide.md');
   await button('guide.md', 'Outline').waitFor();
});
after(() => work?.end());

test('the page lists what it shows as headings, set in by level, and goes to each of two with one name', async () => {
   await open('guide.md');
   assert.deepEqual(await listed(), WANTED);
   assert.deepEqual(await marked(), [0]);
   await work.shot('outline-page');
   for (const index of [3, 2]) {
      if (!(await menu().count())) await open('guide.md');
      await items().nth(index).click();
      await until('the menu is closed', async () => (await menu().count()) === 0);
      assert.ok(Math.abs((await below('guide.md', '[data-heading]', index)) - 12) < 2);
      await open('guide.md');
      assert.deepEqual(await marked(), [index]);
   }
   await view('guide.md').evaluate((node) => (node.scrollTop = 0));
   await until('the mark follows the page', async () => (await marked())[0] === 0);
   await pane.keyboard.press('Escape');
});

test('the last heading, which cannot reach the top, is the one marked after going to it', async () => {
   await open('guide.md');
   await items().last().click();
   await open('guide.md');
   assert.deepEqual(await marked(), [WANTED.length - 1]);
   await pane.keyboard.press('Escape');
});

test('the source has the same outline, and going to a heading puts the caret on its line', async () => {
   await button('guide.md', 'Source').click();
   await file('guide.md').locator('[data-line="1"]').waitFor({ state: 'attached' });
   await open('guide.md');
   assert.deepEqual(await listed(), WANTED);
   await items().nth(3).click();
   const caret = () => file('guide.md').locator('[data-caret-line]').getAttribute('data-line').then(Number);
   await until('the caret is on the second of the two', async () => (await caret()) === lineOf(1));
   assert.ok(Math.abs((await below('guide.md', `[data-line="${lineOf(1)}"]`, 0)) - 8) < 2);
   await open('guide.md');
   assert.deepEqual(await marked(), [3]);
   await work.shot('outline-source');
   await pane.keyboard.press('Escape');
   await view('guide.md').evaluate((node, line) => (node.scrollTop = line * 21), lineOf(0) + 5);
   await open('guide.md');
   assert.deepEqual(await marked(), [2]);
   await pane.keyboard.press('Escape');
});

test('a file opened as its source has its outline without the page being drawn', async () => {
   await writeFile(join(work.repository, 'guide.md'), GUIDE.join('\r\n').replace('# Guide', '# Manual'));
   await file('guide.md').locator('[data-line="1"]').getByText('Manual').waitFor({ state: 'attached' });
   await open('guide.md');
   await until('the outline has the new name', async () => (await listed())[0]?.[0] === 'Manual');
   assert.deepEqual((await listed()).slice(1), WANTED.slice(1));
   await pane.keyboard.press('Escape');
});

test('the keyboard alone opens it, moves in it, goes to a heading and leaves it', async () => {
   await button('guide.md', 'Rendered').click();
   await file('guide.md').locator('[data-heading]').first().waitFor();
   await view('guide.md').evaluate((node) => (node.scrollTop = 0));
   const focused = () => pane.evaluate(() => document.activeElement.textContent || document.activeElement.ariaLabel);
   await button('guide.md', 'Outline').focus();
   await pane.keyboard.press('Enter');
   await until('the heading being read has the keys', async () => (await focused()) === 'Manual');
   await pane.keyboard.press('End');
   assert.equal(await focused(), WANTED.at(-1)[0]);
   await pane.keyboard.press('ArrowDown');
   assert.equal(await focused(), 'Manual');
   await pane.keyboard.press('Escape');
   assert.equal(await menu().count(), 0);
   assert.equal(await focused(), 'Outline');
   await pane.keyboard.press('Enter');
   await until('it is open again', async () => (await focused()) === 'Manual');
   await pane.keyboard.press('ArrowDown');
   await pane.keyboard.press('Enter');
   assert.ok(Math.abs((await below('guide.md', '[data-heading]', 1)) - 12) < 2);
   const top = await view('guide.md').evaluate((node) => node.scrollTop);
   await pane.keyboard.press('PageDown');
   await until('the keys scroll on from there', async () => (await view('guide.md').evaluate((node) => node.scrollTop)) > top);
});

test('a narrow tile keeps the button, and its menu stays inside the window', async () => {
   const front = pane.locator('[data-tile][data-front]');
   const own = await front.evaluate((node) => node.style.width);
   for (const width of [440, 320]) {
      await front.evaluate((node, width) => (node.style.width = `${width}px`), width);
      await open('guide.md');
      const [bar, press, list] = await Promise.all([front.boundingBox(), button('guide.md', 'Outline').boundingBox(), menu().boundingBox()]);
      const inside = await pane.evaluate(() => innerWidth);
      assert.ok(press.x >= bar.x && press.x + press.width <= bar.x + bar.width, `the button is in the tile at ${width} px`);
      assert.ok(list.x >= 0 && list.x + list.width <= inside, `the menu is in the window at ${width} px`);
      await front.screenshot({ path: process.env.FLOWIE_SHOTS && join(process.env.FLOWIE_SHOTS, `outline-${width}.png`) });
      await pane.keyboard.press('Escape');
   }
   await front.evaluate((node, own) => (node.style.width = own), own);
});

test('no button without a heading, for another kind of file, or while the file is edited', async () => {
   await writeFile(join(work.repository, 'guide.md'), 'Nothing left.\n');
   await until('the button is gone', async () => (await button('guide.md', 'Outline').count()) === 0);
   await writeFile(join(work.repository, 'guide.md'), '# Back\n');
   await button('guide.md', 'Outline').waitFor();
   await button('guide.md', 'Edit').click();
   await file('guide.md').getByRole('textbox').waitFor();
   assert.equal(await button('guide.md', 'Outline').count(), 0);
   for (const name of ['plain.md', 'code.py']) {
      await showTab(pane, 'file', name);
      await file(name).getByText(name === 'code.py' ? 'a comment' : 'No heading.').waitFor();
      await pane.waitForTimeout(300);
      assert.equal(await button(name, 'Outline').count(), 0, name);
   }
   await showTab(pane, 'file', 'plain.md');
   await button('plain.md', 'Source').click();
   await pane.waitForTimeout(400);
   assert.equal(await button('plain.md', 'Outline').count(), 0);
});

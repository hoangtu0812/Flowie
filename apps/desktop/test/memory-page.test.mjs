// Settings › Memory in the real app (DTD-2466): the person adds, changes, deletes and takes back lines, a refused line keeps its words, and
// the page is reached from a project's menu and from the head of a chat, which says what its session was given.
// VI: Settings › Bộ nhớ trong app thật (DTD-2466): người dùng thêm, sửa, xoá và lấy lại dòng, dòng bị từ chối vẫn còn nguyên chữ, và trang mở được
// VI: từ menu của dự án và từ đầu chat, nơi ghi phiên đó đã được đưa gì.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { contentSize, projectMenu, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

let work, bin;
const pane = () => work.pane;
const settings = () => pane().locator('[data-settings]');
const page = () => pane().locator('[data-memory]');
const words = () => page().locator('[data-words]').allInnerTexts();
const line = (text) => page().locator('[data-line]', { hasText: text });
const box = (name) => page().getByRole('textbox', { name, exact: true });
const press = (name) => page().getByRole('button', { name, exact: true });
const gone = () => pane().locator('[data-line-deleted]');
const file = (...place) => join(work.profile, 'memory', ...place);
const kept = (...place) => readFile(file(...place), 'utf8');
const open = async () => {
   if (await settings().count()) await settings().getByRole('button', { name: 'Close', exact: true }).click();
   await pane().locator('[data-gear] button').first().click();
   await pane().locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await settings().locator('[data-settings-section="memory"]').click();
   await page().locator('h2').waitFor();
};
const shared = async () => {
   await page().getByRole('radio', { name: 'Shared · SOUL.md' }).click();
   await page().getByRole('heading', { name: 'SOUL.md', exact: true }).waitFor();
};
const ofProject = async (name) => {
   await page().getByRole('radio', { name: 'Per project · MEMORY.md' }).click();
   await page().getByRole('combobox', { name: 'Project' }).selectOption({ label: name });
   await page().getByRole('heading', { name: 'MEMORY.md', exact: true }).waitFor();
};
const add = async (text) => {
   await press('Add line').click();
   await box('New line').fill(text);
   await box('New line').press('Enter');
   await box('New line').waitFor({ state: 'detached' });
   await line(text).waitFor();
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-memory-page-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      projects: ['stock'],
      make: (_repository, git) => void git('commit', '-q', '--allow-empty', '-m', 'first'),
   });
   pane().setDefaultTimeout(20_000);
   await contentSize(work.app, pane(), 1280, 860);
});
beforeEach(open);
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('an empty book gives ideas that only fill the box, and a line is saved on the press alone', async () => {
   await ofProject('Checkout');
   await page().getByText('The book of Checkout is empty').waitFor();
   await work.shot('memory-empty');
   await press('A decision already made, and why.').click();
   assert.equal(await box('New line').inputValue(), 'A decision already made, and why.');
   await assert.rejects(kept('repo', 'MEMORY.md'), 'nothing is written yet');
   await box('New line').press('Escape');
   await page().getByText('The book of Checkout is empty').waitFor();

   await add('Goal: an order is done within a minute.');
   await add('Prices show as **25.000 đ** <b>whole</b>.');
   // As typed, never drawn. VI: Đúng như đã gõ, không bao giờ được vẽ.
   assert.deepEqual(await words(), ['Goal: an order is done within a minute.', 'Prices show as **25.000 đ** <b>whole</b>.']);
   assert.equal(await page().locator('[data-count]').innerText(), '2 lines');
   assert.match(await page().getByRole('meter').innerText(), /^80 \/ 4,000 characters$/);
   assert.match(await line('Goal').innerText(), /\d\d\/\d\d\/\d{4} · you wrote it/);
   assert.match(await kept('repo', 'MEMORY.md'), /- Goal: an order is done within a minute\. <!-- .* · you · /);
   await work.shot('memory-project');
});

test('a refused line keeps its words with the reason beside them, also after leaving the page', async () => {
   await ofProject('Checkout');
   await press('Add line').click();
   for (const [text, why] of [['The test password is Thu#2027abc', /looks like a password/], ['Goal: an order is done within a minute.', /already in the book/], ['   ', /Nothing was typed/]]) {
      await box('New line').fill(text);
      await press('Add to the book').click();
      await page().getByRole('alert').filter({ hasText: why }).waitFor();
      assert.equal(await box('New line').inputValue(), text);
   }
   await box('New line').fill('The test password is Thu#2027abc');
   assert.equal(await page().getByRole('alert').count(), 0, 'the reason goes once the words change');
   await box('New line').press('Enter');
   await page().getByRole('alert').waitFor();
   await work.shot('memory-refused');
   await shared();
   assert.equal(await box('New line').count(), 0, 'the box is of the other book');
   await open();
   await ofProject('Checkout');
   assert.equal(await box('New line').inputValue(), 'The test password is Thu#2027abc');
   assert.doesNotMatch(await kept('repo', 'MEMORY.md'), /Thu#/);
   await box('New line').press('Escape');
   await box('New line').waitFor({ state: 'detached' });
});

test('a line is changed in its place, and a deleted one comes back where it was', async () => {
   await shared();
   await page().getByText('The shared book is empty').waitFor();
   for (const text of ['Answer briefly.', 'Ask before a big change.', 'One task in one pull request.']) await add(text);
   await line('Ask before').hover();
   await work.shot('memory-hover');
   await line('Ask before').getByRole('button', { name: 'Edit' }).click();
   await box('Edit line').fill('Ask once');
   await box('Edit line').press('Shift+Enter');
   await pane().keyboard.type('before a big change.');
   await work.shot('memory-edit');
   await box('Edit line').press('Enter');
   await line('Ask once before a big change.').waitFor();
   await until('the focus is back on the line', () => page().evaluate(() => document.activeElement?.closest('[data-line]')?.textContent.includes('Ask once')));
   const before_ = await kept('SOUL.md');
   await line('Ask once').getByRole('button', { name: 'Delete' }).click();
   await until('the line is gone', async () => (await words()).length === 2);
   await work.shot('memory-deleted');
   // The way back stays when the page is left. VI: Đường quay lại vẫn còn khi rời trang.
   await settings().getByRole('button', { name: 'Close', exact: true }).click();
   await gone().getByRole('button', { name: 'Undo' }).click();
   await gone().waitFor({ state: 'detached' });
   assert.equal(await kept('SOUL.md'), before_);
   await open();
   assert.deepEqual(await words(), ['Answer briefly.', 'Ask once before a big change.', 'One task in one pull request.']);
   // With the keys alone: the focus goes on to the next line. VI: Chỉ dùng bàn phím: focus sang dòng kế tiếp.
   await line('Answer').getByRole('button', { name: 'Delete' }).focus();
   await pane().keyboard.press('Enter');
   await until('the focus on the next line', () => page().evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Delete' && document.activeElement.closest('[data-line]').textContent.includes('Ask once')));
   await gone().getByRole('button', { name: 'Undo' }).click();
   await line('Answer').waitFor();
});

test('a book is searched, shown as its file, and read again when it was changed by hand', async () => {
   await shared();
   await box('Search this book').fill('ASK O');
   assert.deepEqual(await words(), ['Ask once before a big change.']);
   assert.equal(await page().locator('mark').innerText(), 'Ask o');
   await box('Search this book').fill('zebra');
   await page().getByText('No line matches.').waitFor();
   await box('Search this book').fill('');
   await page().getByRole('radio', { name: 'Markdown file' }).click();
   assert.equal((await page().locator('pre').textContent()), await kept('SOUL.md'));
   assert.equal(await press('Add line').isDisabled(), true);
   await work.shot('memory-file');
   await press('Copy').click();
   await press('Copied').waitFor();
   await page().getByRole('radio', { name: 'Lines', exact: true }).click();
   // Written by hand past what fits. VI: Viết tay quá mức chứa.
   const before_ = await kept('SOUL.md');
   await writeFile(file('SOUL.md'), `${before_}- ${'long '.repeat(390)}\n`);
   await pane().evaluate(() => window.dispatchEvent(new Event('focus')));
   await page().getByText('This book is full.', { exact: false }).waitFor();
   assert.match(await line('long long').innerText(), /you wrote it in the file$/);
   assert.equal(await press('Add line').isDisabled(), true);
   await work.shot('memory-full');
   await writeFile(file('SOUL.md'), Buffer.from([0x2d, 0x20, 0xff, 0xfe, 0x41]));
   await pane().evaluate(() => window.dispatchEvent(new Event('focus')));
   await page().getByText('This file cannot be read', { exact: false }).waitFor();
   await writeFile(file('SOUL.md'), before_);
   await pane().evaluate(() => window.dispatchEvent(new Event('focus')));
   await line('Ask once').waitFor();
});

test('words typed for a line that is gone meanwhile go in as a new one', async () => {
   await ofProject('stock');
   await add('Short lived');
   await line('Short lived').getByRole('button', { name: 'Edit' }).click();
   await box('Edit line').fill('Worth keeping');
   await writeFile(file('stock', 'MEMORY.md'), '# MEMORY\n\n- Something else\n');
   await box('Edit line').press('Enter');
   await page().getByRole('alert').filter({ hasText: 'no longer in the book' }).waitFor();
   await pane().evaluate(() => window.dispatchEvent(new Event('focus')));
   assert.equal(await box('New line').inputValue(), 'Worth keeping');
   await box('New line').press('Enter');
   await line('Worth keeping').waitFor();
   assert.deepEqual(await words(), ['Something else', 'Worth keeping']);
});

test('a project’s menu opens its book, and the head of a chat says what its session was given', async () => {
   await settings().getByRole('button', { name: 'Close', exact: true }).click();
   await projectMenu(pane(), 'stock');
   await work.shot('memory-menu');
   await pane().getByRole('button', { name: 'This project’s memory…' }).click();
   await page().getByText('Only sessions of stock read this book.', { exact: false }).waitFor();
   assert.match(await page().locator('[data-facts]').innerText(), /Codex, Antigravity[^]*not synced/);

   await settings().getByRole('button', { name: 'Close', exact: true }).click();
   await projectMenu(pane(), 'Checkout');
   await pane().getByRole('button', { name: 'New chat', exact: true }).last().click();
   const chat = pane().locator('[data-chat]:visible').last();
   await chat.locator('[data-chat-input]').waitFor();
   assert.equal(await chat.locator('[data-notes-read]').count(), 0, 'nothing is given before the first message');
   await chat.locator('[data-chat-input]').fill('where are you');
   await chat.locator('[data-chat-input]').press('Enter');
   const mark = chat.locator('[data-notes-read]');
   await until('what it was given', async () => (await mark.locator('button').allInnerTexts()).join() === 'SOUL.md · 3 lines,Checkout · 2 lines', 60_000);
   await work.shot('memory-chat');
   await mark.getByRole('button', { name: /^Checkout/ }).click();
   await line('Goal: an order').waitFor();
   await add('Said later');
   await settings().getByRole('button', { name: 'Close', exact: true }).click();
   assert.match(await mark.innerText(), /Checkout · 2 lines/, 'the session still has the earlier copy');
});

test('the page is whole in Vietnamese, in the dark and in a narrow window', async () => {
   await work.theme('dark', 'vi');
   await page().getByRole('heading', { name: /SOUL\.md|MEMORY\.md/ }).waitFor();
   await page().getByRole('button', { name: 'Thêm dòng' }).waitFor();
   await work.shot('memory-dark-vi');
   await contentSize(work.app, pane(), 760, 600);
   assert.equal(await pane().evaluate(() => {
      const box = document.querySelector('[data-settings-page]').parentElement;
      return box.scrollWidth <= box.clientWidth && document.documentElement.scrollWidth <= innerWidth;
   }), true);
   await work.shot('memory-narrow');
});

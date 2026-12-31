// The command palette, the find box, search in files and the question before a paste of several lines, in the real app (DTD-2013).
// VI: Bảng lệnh, ô tìm, tìm trong file và câu hỏi trước khi dán nhiều dòng, trong app thật (DTD-2013).
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { newWorktree, painted, until } from './wait.mjs';

const mac = process.platform === 'darwin';
const mod = mac ? 'Meta' : 'Control';
// In a terminal the app's keys are ⌘ on macOS and Ctrl Shift elsewhere. VI: Trong terminal, phím của app là ⌘ trên macOS và Ctrl Shift ở nơi khác.
const inTerminal = mac ? 'Meta' : 'Control+Shift';
let work, pane;
const palette = () => pane.getByRole('combobox', { name: 'Command palette' });
const find = () => pane.getByRole('textbox', { name: 'Find in this tab' });
const count = () => pane.getByRole('search').locator('[aria-live]').innerText();
const marked = () => pane.evaluate(() => [...(CSS.highlights.get('find-now') ?? [])].map((range) => range.toString()));

before(async () => {
   work = await openWorkspaceApp({
      tabs: [
         { contentType: 'file', path: 'settings.ts' },
         { contentType: 'terminal', label: 'Terminal' },
      ],
      make: async (repository, git) => {
         await writeFile(join(repository, 'settings.ts'), ['export const retries = 3;', ...Array.from({ length: 200 }, (_one, index) => `const row${index} = ${index};`), 'use(retries);', ''].join('\n'));
         await writeFile(join(repository, 'notes.md'), 'retries: how many times\n');
         await writeFile(join(repository, '.gitignore'), 'built.js\n');
         await writeFile(join(repository, 'built.js'), 'retries\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   ({ pane } = work);
});
after(() => work?.end());

test('find marks every place in a file, across its colours, and steps through them', async () => {
   // The colours come after the words (DTD-2187), and Find marks anew a moment later. VI: Màu tới sau chữ (DTD-2187), và ô Tìm đánh dấu lại sau đó một chút.
   await pane.locator('[data-row]:visible', { hasText: 'export const retries' }).locator('.hljs-keyword').first().waitFor();
   await pane.keyboard.press(`${mod}+f`);
   await find().fill('const RETRIES');
   await until('one place', async () => (await count()) === '1 / 1');
   assert.deepEqual(await marked(), ['const retries']);
   await find().fill('retries');
   await until('two places', async () => (await count()) === '1 / 2');
   await find().press('Enter');
   assert.equal(await count(), '2 / 2');
   const last = pane.locator('[data-row]:visible', { hasText: 'use(retries)' });
   await until('it is in sight', async () => (await last.boundingBox()).y < (await pane.evaluate(() => innerHeight)));
   await work.shot('find-file');
   await find().press('Shift+Enter');
   assert.equal(await count(), '1 / 2');
   await find().press('Escape');
   await until('the box closed', async () => (await find().count()) === 0);
   assert.equal(await pane.evaluate(() => CSS.highlights.size), 0);
});

test('find works while the file is being edited', async () => {
   await pane.getByRole('button', { name: 'Edit', exact: true }).click();
   await pane.keyboard.press(`${mod}+f`);
   await find().fill('use(retries)');
   await until('one place', async () => (await count()) === '1 / 1');
   await find().press('Escape');
   await pane.getByRole('button', { name: 'Done' }).click();
});

test('search in files lists the lines by file, without ignored files, and opens one at its line', async () => {
   await pane.keyboard.press(`${mod}+Shift+f`);
   const box = pane.getByRole('textbox', { name: 'Search in files' });
   await box.fill('retries');
   await pane.getByText('3 results in 2 files').waitFor();
   await work.shot('search');
   await pane.locator('[data-search-panel]').getByRole('button', { name: /use\(retries\)/ }).click();
   await pane.locator('[data-target-line="202"]').waitFor();
   await box.fill('nothing like this');
   await pane.getByText('No results.').waitFor();
   // Over the tiles here: there is no room beside two of them. VI: Ở đây cột nổi trên các ô: không đủ chỗ cạnh hai ô.
   await pane.keyboard.press(`${mod}+l`);
});

test('the palette goes to tabs, files and commands, and searches in files when nothing matches', async () => {
   await pane.locator('[data-title-bar]').getByRole('button', { name: /^Command palette/ }).click();
   await palette().waitFor();
   await pane.getByRole('option', { name: /Checkout.*Project · current/ }).waitFor();
   await work.shot('palette');
   await painted(pane);
   await palette().fill('md note');
   await pane.getByRole('option', { name: /notes\.md/ }).waitFor();
   await palette().press('Enter');
   await pane.locator('[data-file="notes.md"]:visible').waitFor();
   await pane.keyboard.press(`${mod}+k`);
   await palette().waitFor();
   await painted(pane);
   await palette().fill('toggle sidebar');
   assert.equal(await pane.getByRole('option').count(), 1);
   await palette().press('Escape');
   await until('it closed', async () => (await palette().count()) === 0);
   await pane.keyboard.press(`${mod}+k`);
   await palette().waitFor();
   await painted(pane);
   await palette().fill('how many');
   await pane.getByText('Nothing matches.').waitFor();
   await palette().press('Enter');
   await pane.getByText('1 result in 1 file').waitFor();
   await pane.keyboard.press(`${mod}+l`);
});

test('a terminal is searched, keeps its own Ctrl keys, and asks before several lines are pasted', async () => {
   await work.tab('Terminal').click();
   const screen = pane.locator('.xterm:visible');
   await screen.click();
   // A shell that shows what it is given and has no bracketed paste. VI: Một shell hiện đúng những gì nhận được và không có bracketed paste.
   const got = join(work.repository, 'got.txt');
   // Add-Content would lock the file against the reads below. VI: Add-Content sẽ khoá file, làm các lần đọc bên dưới hỏng.
   const typed = process.platform === 'win32' ? `New-Item got.txt; while (1) { [IO.File]::AppendAllText("$PWD\\got.txt", (Read-Host)) }` : `stty -echo; printf '\\033[?2004l'; echo needle one; echo needle two; exec cat > got.txt`;
   await pane.keyboard.type(typed);
   await pane.keyboard.press('Enter');
   await until('it runs', () => readFile(got).then(() => true, () => false));
   if (process.platform !== 'win32') {
      const open = await pane.locator('aside').count();
      await pane.keyboard.press('Control+b');
      await pane.keyboard.press('Enter');
      await until('the shell gets Ctrl B', async () => (await readFile(got, 'utf8')).includes('\x02'));
      assert.equal(await pane.locator('aside').count(), open);
      await pane.keyboard.press(`${inTerminal}+f`);
      await find().fill('needle');
      await until('the places', async () => / [24]$/.test(await count()));
      await work.shot('find-terminal');
      await find().press('Escape');
   }
   const paste = (text) => pane.evaluate((text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
   }, text);
   await screen.click();
   await paste('alpha\nbeta\n');
   const ask = pane.getByRole('dialog').filter({ hasText: 'Paste 2 lines into the terminal?' });
   await ask.waitFor();
   await work.shot('paste');
   await ask.getByRole('button', { name: 'Cancel' }).click();
   await paste('alpha\nbeta\n');
   await ask.getByRole('checkbox').check();
   await ask.getByRole('button', { name: 'Paste' }).click();
   await until('it is pasted once', async () => ((await readFile(got, 'utf8')).match(/alpha/g) ?? []).length === 1);
   await paste('gamma\ndelta\n');
   await until('pasted without a question', async () => (await readFile(got, 'utf8')).includes('delta'));
   assert.equal(await ask.count(), 0);
});

test('Create more keeps the dialog open with an empty box', async () => {
   await newWorktree(pane);
   const dialog = pane.getByRole('dialog');
   const box = dialog.getByRole('textbox').first();
   await dialog.locator('select').nth(1).selectOption('');
   await dialog.getByRole('switch').click();
   await box.fill('Second look');
   await box.press('Control+Enter');
   await until('the worktree is made', async () => Object.keys(JSON.parse(await readFile(join(work.profile, 'ai-workspace.json'), 'utf8')).worktreeMeta).some((id) => id.endsWith('Second-look')));
   await until('the box is empty', async () => (await box.inputValue()) === '');
   await box.press('Escape');
});

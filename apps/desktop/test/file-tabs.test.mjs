// File tabs in the real app (DTD-2015): Markdown, pictures, a PDF in a page of its own, quick editing with its conflict and
// its questions before closing and quitting.
// VI: Tab file trong app thật (DTD-2015): Markdown, ảnh, PDF trong trang riêng, sửa nhanh kèm xung đột và các câu hỏi trước
// VI: khi đóng và thoát.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 24 Tf 40 100 Td (Monthly report) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>`;
const CODE = ['// Reads the settings.', 'export const settings = { retries: 3, wait: 250 };', ''].join('\r\n');
let work, pane;
const file = (path) => pane.locator(`[data-file="${path}"]`);
const onDisk = (path) => readFile(join(work.repository, path), 'utf8');
const button = (path, name) => file(path).getByRole('button', { name, exact: true });

before(async () => {
   work = await openWorkspaceApp({
      tabs: [
         { contentType: 'file', path: 'docs/README.md' },
         { contentType: 'file', path: 'settings.ts' },
         { contentType: 'file', path: 'login.svg' },
         { contentType: 'file', path: 'report.pdf' },
      ],
      make: async (repository, git) => {
         const { mkdir } = await import('node:fs/promises');
         await mkdir(join(repository, 'docs'));
         await writeFile(join(repository, 'docs/README.md'), '# Settings\n\nThe app reads `settings.json`. <script>window.hacked = 1</script>\n\n| Name | Default |\n| --- | --- |\n| retries | 3 |\n\n[More](./more.md)\n');
         await writeFile(join(repository, 'docs/more.md'), '# More\n\nThe other page.\n');
         await writeFile(join(repository, 'settings.ts'), CODE);
         await writeFile(join(repository, 'login.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><script>window.hacked = 1</script><rect width="640" height="400" fill="#1f3a8a"/></svg>');
         await writeFile(join(repository, 'report.pdf'), PDF);
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   ({ pane } = work);
});
after(() => work?.end());

test('Markdown opens drawn, its own links start from its folder, and raw HTML does not run', async () => {
   const readme = file('docs/README.md');
   await readme.locator('table').waitFor();
   assert.equal(await readme.getByText('Settings', { exact: true }).count(), 1);
   await work.shot('markdown');
   await button('docs/README.md', 'Source').click();
   await readme.getByText('# Settings').waitFor();
   await button('docs/README.md', 'Rendered').click();
   await readme.getByText('More', { exact: true }).click();
   await file('docs/more.md').getByText('The other page.').waitFor();
   assert.equal(await pane.evaluate(() => window.hacked), undefined);
});

test('an SVG is drawn as a picture, with its size and its source', async () => {
   await work.tab('login.svg').click();
   const picture = file('login.svg');
   await picture.getByText('640 × 400').waitFor();
   await work.shot('picture');
   await button('login.svg', '100%').click();
   assert.equal(await picture.locator('img').evaluate((image) => image.getBoundingClientRect().width), 640);
   await button('login.svg', 'Source').click();
   await picture.getByText('window.hacked = 1').waitFor();
   assert.equal(await pane.evaluate(() => window.hacked), undefined);
});

test('a PDF opens in a page of its own that has neither Node nor the app', async () => {
   await work.tab('report.pdf').click();
   const guest = await until('the PDF page', () =>
      work.app.evaluate(({ webContents }) => {
         const one = webContents.getAllWebContents().find((page) => page.getURL().includes('/report.pdf'));
         return one && !one.isLoading() && { type: one.getType(), preferences: one.getLastWebPreferences(), same: one.session === one.hostWebContents.session };
      })
   );
   assert.equal(guest.type, 'webview');
   assert.equal(guest.same, false);
   assert.equal(guest.preferences.sandbox, true);
   assert.ok(!guest.preferences.nodeIntegration && !guest.preferences.preload);
   await button('report.pdf', 'Open outside').waitFor();
   if (process.env.FLOWIE_SHOTS) {
      await new Promise((done) => setTimeout(done, 2500));
      await work.app.evaluate(async ({ webContents }, path) => {
         const image = await webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).capturePage();
         process.getBuiltinModule('node:fs').writeFileSync(path, image.toPNG());
      }, join(process.env.FLOWIE_SHOTS, 'pdf.png'));
   }
});

test('a file is edited and saved with its line endings, and the tab says what is not saved', async () => {
   await work.tab('settings.ts').click();
   const code = file('settings.ts');
   await code.getByText('Reads the settings.').dblclick();
   const box = code.getByRole('textbox', { name: 'settings.ts' });
   await box.waitFor();
   assert.equal(await work.tab('settings.ts').getByLabel('Unsaved').count(), 0);
   await box.fill(CODE.replaceAll('\r\n', '\n').replace('retries: 3', 'retries: 5'));
   await work.tab('settings.ts').getByLabel('Unsaved').waitFor();
   await work.shot('edit');
   await box.press('Control+s');
   await until('the box closed', async () => (await box.count()) === 0);
   assert.equal(await onDisk('settings.ts'), CODE.replace('retries: 3', 'retries: 5'));
   assert.equal(await work.tab('settings.ts').getByLabel('Unsaved').count(), 0);
   await code.locator('.hljs-keyword').first().waitFor();
});

test('a file that changed on disk is not written over; compare, then overwrite', async () => {
   const code = file('settings.ts');
   await button('settings.ts', 'Edit').click();
   const box = code.getByRole('textbox');
   await box.fill('// mine\n');
   await writeFile(join(work.repository, 'settings.ts'), '// an agent\n');
   await button('settings.ts', 'Save (Ctrl S)').or(button('settings.ts', 'Save (⌘S)')).click();
   await code.getByRole('alert').getByText('This file changed on disk').waitFor();
   assert.equal(await onDisk('settings.ts'), '// an agent\n');
   await button('settings.ts', 'Compare').click();
   await code.locator('.bg-removed\\/12', { hasText: 'an agent' }).waitFor();
   await code.locator('.bg-added\\/12', { hasText: 'mine' }).waitFor();
   await work.shot('conflict');
   await button('settings.ts', 'Overwrite with mine').click();
   await until('it is written', async () => (await onDisk('settings.ts')) === '// mine\n');
   await until('the banner is gone', async () => (await code.getByRole('alert').count()) === 0);
});

test('closing and quitting ask about what is not saved', async () => {
   const code = file('settings.ts');
   await button('settings.ts', 'Edit').click();
   await code.getByRole('textbox').fill('// not saved\n');
   const ask = pane.getByRole('dialog').filter({ hasText: 'Save changes to settings.ts?' });
   const close = async () => {
      await work.tab('settings.ts').hover();
      await work.tab('settings.ts').getByRole('button', { name: /^Close/ }).click();
      await ask.waitFor();
   };
   await close();
   await work.shot('ask');
   await ask.getByRole('button', { name: 'Cancel' }).click();
   assert.equal(await code.getByRole('textbox').inputValue(), '// not saved\n');
   // Quitting asks the same, and Cancel keeps the app. VI: Thoát cũng hỏi như vậy, và Huỷ thì app ở lại.
   await work.app.evaluate(({ app }) => app.quit());
   await ask.waitFor();
   await ask.getByRole('button', { name: 'Cancel' }).click();
   await until('the question closed', async () => (await ask.count()) === 0);
   assert.equal(await onDisk('settings.ts'), '// mine\n');
   await close();
   await ask.getByRole('button', { name: 'Save', exact: true }).click();
   await until('the tab closed', async () => (await work.tab('settings.ts').count()) === 0);
   assert.equal(await onDisk('settings.ts'), '// not saved\n');
});

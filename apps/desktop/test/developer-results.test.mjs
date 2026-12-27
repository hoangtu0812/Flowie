// Command results as lists in the real app (DTD-2112): git status and a test run, the raw text one press away, following the text as
// it scrolls, and the switch in Settings. A file name or a test name made to look like a page stays plain words.
// VI: Kết quả lệnh dạng danh sách trong app thật (DTD-2112): git status và một lệnh test, chữ gốc cách một lần bấm, đi theo chữ khi cuộn,
// VI: và công tắc trong Settings. Tên file hay tên test cố viết như trang web vẫn chỉ là chữ thường.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

let work, pane;
const terminal = () => pane.locator('[data-tile][data-tab-kind="terminal"]:visible');
const list = (kind) => terminal().locator(`[data-result="${kind}"]`);
const screen = async () => (await terminal().locator('.xterm-rows').innerText()).replaceAll('\n', '');
const type = async (line) => {
   await terminal().locator('.xterm-helper-textarea').focus();
   await pane.keyboard.type(line);
   await pane.keyboard.press('Enter');
};
const size = (width, height) => work.app.evaluate(({ BaseWindow }, [width, height]) => BaseWindow.getAllWindows().forEach((window) => window.setContentSize(width, height)), [width, height]);
const clipboard = () => work.app.evaluate(({ clipboard }) => clipboard.readText());
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane.waitForTimeout(500);
   await work.shot(`results-${name}-light`);
   await work.theme('dark');
   await pane.waitForTimeout(500);
   await work.shot(`results-${name}-dark`);
   await work.theme('light');
   await pane.waitForTimeout(300);
};

before(async () => {
   // A runner under this one would report to it and not to the screen. VI: Lệnh test chạy dưới test này sẽ báo cho nó thay vì in ra màn hình.
   delete process.env.NODE_TEST_CONTEXT;
   work = await openWorkspaceApp({
      settings: { prompt: undefined },
      tabs: [{ contentType: 'terminal', label: 'Terminal' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         await writeFile(join(repository, 'cart.mjs'), 'export const total = 10;\n');
         await writeFile(join(repository, 'cart.test.mjs'), `import { test } from 'node:test';
import assert from 'node:assert/strict';
console.log('a line of its own');
test('adds', () => {});
test('<img src=x onerror=alert(1)> https://example.com', () => assert.equal(10, 11, 'half a cent <b>short</b>'));
`);
         git('add', '-A');
         git('commit', '-q', '-m', 'Total uses the currency of the cart');
         await writeFile(join(repository, 'readme.md'), '# Read me first\n');
         await writeFile(join(repository, 'new.md'), 'new\n');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await until('the shell', async () => /❯/.test(await screen()));
});
after(() => work?.end());

test('git status is a list, and the text that git printed is one press away and is what is copied', async () => {
   await type('git status');
   await list('status').waitFor();
   const said = await list('status').innerText();
   for (const words of [/main/, /1 changed/, /1 new/, /M\s+readme\.md/, /\?\s+new\.md/]) assert.match(said, words);
   assert.doesNotMatch(said, /use "git/);
   await list('status').getByRole('button', { name: 'Copy the raw text' }).click();
   // Its hints can be turned off in git's own settings. VI: Các gợi ý của git có thể bị tắt trong cài đặt của chính git.
   await until('the raw text', async () => /^On branch main[\s\S]*Untracked files:/.test(await clipboard()));
   await shot('status');
   await list('status').getByRole('button', { name: 'Raw text', exact: true }).click();
   await list('status').waitFor({ state: 'detached' });
   // Pointed at, the command offers the list again. VI: Trỏ vào lệnh thì có nút hiện lại danh sách.
   await terminal().locator('.xterm-rows').getByText('On branch main').last().hover({ force: true });
   await terminal().locator('[data-command-tools]').getByRole('button', { name: 'Show as a list' }).click();
   await list('status').waitFor();
   // The keys never left the terminal. VI: Phím vẫn thuộc về terminal.
   await pane.keyboard.type('git log');
   await pane.keyboard.press('Enter');
   await list('log').waitFor();
   assert.match(await list('log').innerText(), /1 commit[\s\S]*Total uses the currency of the cart/);
});

test('a test run shows what failed; its words are only words, and what it printed before stays', async () => {
   await type('node --test --test-reporter=spec cart.test.mjs');
   await list('tests').waitFor();
   const said = await list('tests').innerText();
   assert.match(said, /1 failed[\s\S]*1 passed/);
   assert.match(said, /<img src=x onerror=alert\(1\)> https:\/\/example\.com/);
   assert.match(said, /half a cent <b>short<\/b>/);
   assert.equal(await list('tests').locator('img, a, b').count(), 0);
   await shot('tests');
   // The list goes with the text it covers as the screen scrolls. VI: Danh sách đi theo chữ mà nó phủ khi màn hình cuộn.
   const before = (await list('tests').boundingBox()).y;
   await list('tests').locator('span').first().hover();
   await pane.mouse.wheel(0, -120);
   await until('the list further down', async () => (await list('tests').boundingBox())?.y > before);
   await pane.mouse.wheel(0, 2000);
   await until('the end again', async () => Math.abs((await list('tests').boundingBox())?.y - before) < 2);
});

test('a joined command stays as printed, a cleared screen has no list, and after a change of width it is there again, in place', async () => {
   await type('git status; echo joined');
   await until('the joined command', async () => /joined.*joined/.test(await screen()));
   assert.equal(await list('status').count(), 0);
   await type(process.platform === 'win32' ? 'Clear-Host' : 'clear');
   await until('an empty screen', async () => (await terminal().locator('[data-result]').count()) === 0);
   await type('git status');
   await list('status').waitFor();
   for (const [width, height] of [[820, 700], [1440, 900]]) {
      await size(width, height);
      await pane.waitForTimeout(1500);
      await list('status').waitFor();
      const [over, line] = [await list('status').boundingBox(), await terminal().locator('.xterm-rows').getByText('git status').last().boundingBox()];
      assert.ok(over.y >= line.y + line.height - 2, `the list is under its command: ${JSON.stringify({ over, line })}`);
      if (width === 820) await shot('narrow');
   }
});

test('the same command three times keeps one list on each result when the width changes', async () => {
   await type(process.platform === 'win32' ? 'Clear-Host' : 'clear');
   await until('an empty screen', async () => (await terminal().locator('[data-result]').count()) === 0);
   for (const count of [1, 2, 3]) {
      await type('git status');
      await until(`list ${count}`, async () => (await list('status').count()) === count);
   }
   for (const [width, height] of [[820, 900], [1440, 900], [700, 900], [1440, 900]]) {
      await size(width, height);
      await pane.waitForTimeout(1500);
      const boxes = (await list('status').evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })))).sort((a, b) => a.top - b.top);
      assert.ok(boxes.length, `lists at ${width}`);
      for (const [index, box] of boxes.entries()) assert.ok(!index || box.top >= boxes[index - 1].bottom - 1, `one list on each at ${width}: ${JSON.stringify(boxes)}`);
      // A mark stands only where a prompt starts, which a long one does a row above its last sign, or on the rest of one that the top of the
      // screen cut when Windows printed it again. VI: Dấu chỉ đứng ở chỗ một dấu nhắc bắt đầu; dấu nhắc dài thì ký hiệu cuối ở hàng dưới, hoặc ở
      // VI: phần còn lại của dấu nhắc bị mép trên màn hình cắt khi Windows in lại.
      await until(`no lone mark at ${width}`, () => terminal().evaluate((tile) => {
         const rows = [...tile.querySelectorAll('.xterm-rows > div')];
         return [...tile.querySelectorAll('.command-mark')].filter((one) => one.checkVisibility()).every((mark) => {
            const { top } = mark.getBoundingClientRect();
            return /^PS |^\S+@|[$%#]|> git status/.test(rows.find((row) => Math.abs(row.getBoundingClientRect().top - top) < 4)?.textContent ?? '');
         });
      }), 5000);
      await shot(`three-${width}`);
   }
   // Windows prints its screen again after a narrow one, without what no longer fitted, so the first may be gone. VI: Windows in lại màn hình sau khi hẹp, bỏ phần không còn vừa, nên kết quả đầu có thể đã mất.
   assert.ok((await list('status').count()) >= 2);
});

test('a kind switched off in Settings stays as printed', async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="appearance"]').click();
   const box = pane.locator('[data-command-results]').getByLabel('git status');
   assert.equal(await box.isChecked(), true);
   await box.scrollIntoViewIfNeeded();
   await shot('settings');
   await box.click();
   await until('the choice', async () => !(await box.isChecked()));
   await pane.getByRole('button', { name: 'Back to app' }).first().click();
   await until('the terminal', async () => (await terminal().count()) === 1);
   await type('git log');
   await list('log').last().waitFor();
   assert.equal(await list('status').count(), 0);
});

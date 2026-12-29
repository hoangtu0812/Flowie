// Command results as tables in the real app (DTD-2112, DTD-2153): the table has the rows of its text, measured against the approved mockup; the
// raw text is one press away and is what is copied; it follows the text as it scrolls and as the size changes; and there is a switch in
// Settings. A file name or a test name made to look like a page stays plain words.
// VI: Kết quả lệnh dạng bảng trong app thật (DTD-2112, DTD-2153): bảng chiếm chỗ của chữ gốc, đo theo bản mẫu đã duyệt; chữ gốc cách một lần
// VI: bấm và là thứ được chép; bảng đi theo chữ khi cuộn và khi đổi cỡ; và có công tắc trong Settings. Tên file hay tên test cố viết như
// VI: trang web vẫn chỉ là chữ thường.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pressTile, until } from './wait.mjs';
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
// Types a command and waits for the prompt after it. How long the command takes is up to the computer; its table is then waited for as usual.
// VI: Gõ một lệnh rồi chờ dấu nhắc sau nó. Lệnh chạy bao lâu là do máy; sau đó mới chờ bảng của nó như thường.
// A long wait is said even when it ends well: why `ls` once stood still for over 10 s is not known.
// VI: Chờ lâu thì báo ra kể cả khi cuối cùng vẫn đạt: chưa rõ vì sao có lần `ls` đứng yên hơn 10 giây.
const run = async (line) => {
   await type(line);
   const at = Date.now();
   await until(`the end of ${line}`, async () => {
      const [ran, next] = (await screen()).split('❯').slice(-2).map((words) => words.trim());
      return ran.startsWith(line) && next === '';
   }, 60_000);
   const took = Date.now() - at;
   console.log(`# ${took > 10_000 ? 'WARNING: ' : ''}${line} ended after ${took} ms`);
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
         await writeFile(join(repository, 'new.md'), 'new\nfile\nhere\n');
         await mkdir(join(repository, 'src'));
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await until('the shell', async () => /❯/.test(await screen()));
});
after(() => work?.end());

// What the table is, in the colours and sizes the page gives it. VI: Bảng là gì, theo màu và cỡ mà trang đã cho nó.
const look = (kind) => list(kind).last().evaluate((table) => {
   const bar = table.firstElementChild;
   const probe = document.createElement('i');
   table.append(probe);
   const colour = (name) => ((probe.style.color = `var(--${name})`), getComputedStyle(probe).color);
   const colours = Object.fromEntries(['agent-working', 'added', 'removed', 'hot', 'muted-foreground', 'foreground'].map((name) => [name, colour(name)]));
   const found = {
      colours, bar: getComputedStyle(bar).borderLeftWidth, side: bar.style.getPropertyValue('--c'), head: bar.querySelector('header').offsetHeight,
      rows: [...table.querySelectorAll('[data-row]')].map((row) => ({ height: row.offsetHeight, mark: row.firstElementChild.textContent, colour: getComputedStyle(row.firstElementChild).color, words: row.innerText.replace(/\s+/g, ' ').trim(), share: row.querySelector('[data-share]')?.dataset.share })),
      // How much of the room it has it leaves empty, in rows of the terminal. VI: Phần chỗ mà bảng để trống, tính bằng hàng của terminal.
      left: (table.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom) / (table.closest('.xterm-screen').querySelector('.xterm-rows > div').getBoundingClientRect().height),
   };
   probe.remove();
   return found;
});
// Notes, as it happens, the dots of a running command and how a table comes in. VI: Ghi lại ngay lúc xảy ra ba chấm của lệnh đang chạy và cách bảng hiện ra.
const watch = () => pane.evaluate(() => {
   window.noted = { dots: 0, came: [] };
   new MutationObserver((all) => {
      for (const node of all.flatMap(({ addedNodes }) => [...addedNodes])) {
         if (!(node instanceof HTMLElement)) continue;
         if (node.matches('[data-result-busy]')) window.noted.dots = [...node.querySelectorAll('i')].filter((dot) => getComputedStyle(dot).animationName === 'chat-beat').length;
         if (node.matches('[data-result]')) window.noted.came.push(node.firstElementChild.getAnimations().map(({ effect }) => ({ ms: effect.getTiming().duration, easing: effect.getTiming().easing, from: effect.getKeyframes()[0] }))[0]);
      }
   }).observe(document.body, { childList: true, subtree: true });
});

test('git status is a table in place of its text, as the mockup draws it', async () => {
   await watch();
   await run('git status');
   await list('status').waitFor();
   await until('the lines of each file', async () => /\+1 −1/.test(await list('status').innerText()));
   const said = await look('status');
   assert.deepEqual(said.rows.map(({ words }) => words), ['M readme.md +1 −1', 'U new.md +3']);
   assert.deepEqual(said.rows.map(({ colour }) => colour), [said.colours['agent-working'], said.colours.added]);
   assert.deepEqual(said.rows.map(({ share }) => share), ['3', '5']);
   assert.deepEqual([said.bar, said.side, said.head, ...said.rows.map(({ height }) => height)], ['2px', 'var(--agent-working)', 26, 27, 27]);
   assert.match(await list('status').locator('header').innerText(), /^1 changed, 1 new\s+Raw text$/);
   assert.ok(said.left >= 0 && said.left < 1.2, `no gap under it: ${said.left} rows`);
   // The text itself is gone from the screen, not only covered. VI: Chữ gốc không còn trên màn hình, chứ không phải chỉ bị che.
   assert.doesNotMatch(await screen(), /On branch|modified:|use "git/);
   const noted = await pane.evaluate(() => window.noted);
   assert.equal(noted.came[0].ms, 300);
   assert.match(noted.came[0].easing, /^linear\(/);
   assert.equal(noted.came[0].from.transform, 'translateY(6px) scale(0.97)');
   await shot('status');
});

test('the raw text is exactly what git printed, with a way back, and is what is copied', async () => {
   await terminal().locator('.xterm-rows').getByText('git status').last().hover({ force: true });
   await terminal().locator('[data-command-tools]').getByRole('button', { name: 'Copy the command’s output' }).click();
   // Its hints can be turned off in git's own settings. VI: Các gợi ý của git có thể bị tắt trong cài đặt của chính git.
   await until('the raw text', async () => /^On branch main[\s\S]*Untracked files:[\s\S]*new\.md/.test(await clipboard()));
   const printed = (await clipboard()).replace(/\s/g, '');
   // Selected with the mouse from its command to the next prompt, the table gives its text. VI: Bôi chọn bằng chuột từ lệnh tới dấu nhắc kế tiếp thì bảng cho ra chữ gốc của nó.
   const [box, command] = [await list('status').boundingBox(), await terminal().locator('.xterm-rows').getByText('git status').last().boundingBox()];
   await pane.mouse.move(command.x + 1, command.y + command.height / 2);
   await pane.mouse.down();
   await pane.mouse.move(command.x + 200, box.y + box.height + 30, { steps: 8 });
   await pane.mouse.up();
   await pane.evaluate(() => document.execCommand('copy'));
   await until('the selection', async () => (await clipboard()).replace(/\s/g, '').includes(printed));
   assert.doesNotMatch(await clipboard(), /\u2800|Raw text/);
   await list('status').getByRole('button', { name: 'Raw text', exact: true }).click();
   await list('status').waitFor({ state: 'detached' });
   await until('the text on the screen', async () => (await screen()).replace(/\s/g, '').includes(printed));
   assert.ok(await terminal().locator('.xterm-rows span').filter({ hasText: 'modified:' }).first().evaluate((one) => getComputedStyle(one).color !== getComputedStyle(one.closest('.xterm-rows')).color), 'in the colours git gave it');
   await shot('raw');
   await terminal().getByRole('button', { name: 'Show as a table' }).click();
   await list('status').waitFor();
   // The keys never left the terminal. VI: Phím vẫn thuộc về terminal.
   await pane.keyboard.type('git log');
   await pane.keyboard.press('Enter');
   await list('log').waitFor();
   const said = await look('log');
   assert.match(said.rows[0].words, /^[0-9a-f]{7} TE Total uses the currency of the cart HEAD -> main (now|\d.*)$/);
   assert.deepEqual([said.side, said.rows[0].height], ['var(--hot)', 27]);
   await type('git log --oneline');
   await until('the author of a short log', async () => (await list('log').count()) === 2 && / TE /.test((await look('log')).rows[0].words));
   assert.ok((await look('log')).left < 1.2);
   await shot('log');
});

test('a test run: the share of what passed, what failed with its values and place first; its words are only words', async () => {
   await pane.evaluate(() => void (window.noted.dots = 0));
   await run('node --test --test-reporter=spec cart.test.mjs');
   await list('tests').waitFor();
   const said = await list('tests').innerText();
   assert.match(said, /^1 failed, 1 passed/);
   assert.match(said, /<img src=x onerror=alert\(1\)> https:\/\/example\.com/);
   assert.match(said, /half a cent <b>short<\/b>/);
   assert.equal(await list('tests').locator('img, a').count(), 0);
   // Of this command, which runs for a while: git status can be over before the first picture of it. VI: Của lệnh này, vì nó chạy một lúc: git status có thể xong trước hình đầu tiên.
   assert.equal(await pane.evaluate(() => window.noted.dots), 3, 'three dots while it ran');
   const { rows, side, colours, left } = await look('tests');
   assert.equal(side, 'var(--removed)');
   assert.deepEqual(rows.map(({ mark, colour }) => [mark, colour]), [['✕', colours.removed], ['✓', colours.added]]);
   assert.ok(left < 1.2, `no gap under it: ${left} rows`);
   assert.match(await list('tests').locator('[data-failure]').innerText(), /expected 11\s+received 10[\s\S]*cart\.test\.mjs:5:\d+/);
   assert.equal(await list('tests').locator('[data-failure] > div').last().evaluate((line) => getComputedStyle(line).whiteSpace), 'pre', 'the sign under a line of code stays under its place');
   const shares = await list('tests').locator('[data-meter] i').evaluateAll((all) => all.map((one) => one.offsetWidth));
   assert.ok(shares.length === 2 && Math.abs(shares[0] - shares[1]) < 3, `half and half: ${shares}`);
   // Printed by the test itself, so it stays. VI: Do chính test in ra nên vẫn còn.
   assert.match(await screen(), /a line of its own/);
   await shot('tests');
   // The table goes with the text around it as the screen scrolls. VI: Bảng đi theo chữ quanh nó khi màn hình cuộn.
   const before = (await list('tests').boundingBox()).y;
   await list('tests').locator('header').hover();
   await pane.mouse.wheel(0, -120);
   await until('the table further down', async () => (await list('tests').boundingBox())?.y > before);
   await pane.mouse.wheel(0, 2000);
   await until('the end again', async () => Math.abs((await list('tests').boundingBox())?.y - before) < 2);
   await list('tests').locator('[data-place]').click();
   await pane.locator('[data-tile][data-tab-kind="file"]:visible').getByText('cart.test.mjs').first().waitFor();
   await pressTile(pane.locator('[data-tile][data-tab-kind="file"]:visible'), 'Close tile');
   await until('the terminal alone', async () => (await pane.locator('[data-tile][data-tab-kind="file"]:visible').count()) === 0);
});

test('ls is a grid of columns, with room taken where the text was shorter', async () => {
   await run('ls');
   await list('files').waitFor();
   await until('its folder', async () => /^1 folder, 4 files/.test(await list('files').innerText()));
   const cells = await list('files').locator('[data-row]').evaluateAll((all) => all.map((one) => ({ top: one.offsetTop, width: one.parentElement.firstElementChild.getBoundingClientRect().width, icon: getComputedStyle(one.querySelector('svg')).color })));
   assert.ok(cells.filter(({ top }) => top === cells[0].top).length > 1, 'several columns');
   assert.equal(cells[0].icon, (await look('files')).colours.hot);
   // The tile has just got its width back, so the table may still stand over its text. VI: Ô vừa lấy lại bề rộng nên bảng có thể còn đang nằm đè lên chữ của nó.
   await until('no gap under it', async () => (await look('files')).left < 1.2);
   await shot('files');
});

test('a joined command stays as printed, a cleared screen has no table, and after a change of width it is there again, in place', async () => {
   await type('git status; echo joined');
   await until('the joined command', async () => /joined.*joined/.test(await screen()));
   assert.equal(await list('status').count(), 0);
   await type(process.platform === 'win32' ? 'Clear-Host' : 'clear');
   await until('an empty screen', async () => (await terminal().locator('[data-result]').count()) === 0);
   await run('git status');
   await list('status').waitFor();
   for (const [width, height] of [[820, 700], [1440, 900]]) {
      await size(width, height);
      await pane.waitForTimeout(1500);
      await list('status').waitFor();
      const [over, line] = [await list('status').boundingBox(), await terminal().locator('.xterm-rows').getByText('git status').last().boundingBox()];
      assert.ok(over.y >= line.y + line.height - 2, `the table is under its command: ${JSON.stringify({ over, line })}`);
      if (width === 820) await shot('narrow');
   }
});

test('the same command three times keeps one table on each result when the width changes', async () => {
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
   await until('the lines of each file, in every one', async () => (await list('status').allInnerTexts()).every((words) => /\+1 −1/.test(words)));
});

test('the app opened again shows its tables again, with the lines of each file', async () => {
   await type(process.platform === 'win32' ? 'Clear-Host' : 'clear');
   await until('an empty screen', async () => (await terminal().locator('[data-result]').count()) === 0);
   await type('git status');
   await until('the lines of each file', async () => /\+1 −1/.test(await list('status').innerText()));
   await run('ls');
   await list('files').waitFor();
   await work.reopen();
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await until('its tables', async () => (await list('status').count()) === 1 && (await list('files').count()) === 1, 30_000);
   assert.match(await list('status').innerText(), /\+1 −1/);
   await until('no text under them', async () => !/On branch|LastWriteTime/.test(await screen()));
   const [table, line] = [await list('files').boundingBox(), await terminal().locator('.xterm-rows').getByText('ls', { exact: true }).last().boundingBox()];
   assert.ok(Math.abs(table.y - line.y - line.height) < 4, `right under its command: ${JSON.stringify({ table, line })}`);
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

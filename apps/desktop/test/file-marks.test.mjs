// A file tile as in the approved prototype (DTD-2157), in the real app: what changed since the index in the margin, the caret and
// its place, an agent changing the file while it is read, tasks ticked in a Markdown page, and Back and Forward.
// VI: Ô file đúng bản mẫu đã duyệt (DTD-2157), trong app thật: những gì đã đổi so với index ở lề, con trỏ và vị trí của nó, agent
// VI: sửa file trong lúc đang đọc, việc được tích trong trang Markdown, và Lùi, Tới.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { showTab, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const FEE = 'src/orders/shipping-fee.ts';
const OLD = [
   "import { rates } from './rates';", "import type { Order } from './order';", '', 'const DEFAULT_FEE = 30_000;', '',
   'export function shippingFee(order: Order) {', '  const fee = rates[order.address.province] ?? DEFAULT_FEE;', '  return fee;', '}', '',
   '// Orders from this amount ship free.', 'export const free = (total: number) => total >= 500_000;', '',
];
const NEW = [
   ...OLD.slice(0, 3), 'const DEFAULT_FEE = 32_000;', '', OLD[5], '  // Each address has its own fee, and the order is their sum.',
   '  const fees = order.addresses.map((one) => rates[one.province] ?? DEFAULT_FEE);', '  return fees.reduce((sum, one) => sum + one, 0);', ...OLD.slice(8),
];
const README = [
   '# Release 2.14', '', 'One order can go to several addresses, each with its own fee.', '', '## Before the release', '',
   '- [x] Run the shipping fee tests', '- [x] Correct the rates by province', '- [ ] Ask the warehouse about orders to two provinces', '- [ ] Update the guide for the staff', '',
   '## Where to look', '', `- \`${FEE}\``, '- [The rates](src/orders/rates.ts)', '',
].join('\r\n');
const LONG = Array.from({ length: 400 }, (_one, index) => `export const row${index + 1} = ${index + 1};`);
let work, pane;
const path = (name) => join(work.repository, name);
const file = (name) => pane.locator(`[data-file="${name}"]:visible`);
const button = (name, label) => file(name).getByRole('button', { name: label });
const line = (name, number) => file(name).locator(`[data-line="${number}"]`);
const caret = (name) => file(name).locator('[data-caret-line]').getAttribute('data-line').then(Number);
const top = (name) => file(name).locator('[data-find]').evaluate((view) => view.scrollTop);
const css = (locator, name, pseudo) => locator.evaluate((node, [name, pseudo]) => getComputedStyle(node, pseudo)[name], [name, pseudo]);

// Git writes one file here for each time it is run. VI: Git ghi một file ở đây cho mỗi lần nó được chạy.
let runs;
before(async () => {
   runs = await mkdtemp(join(tmpdir(), 'flowie-git-runs-'));
   work = await openWorkspaceApp({
      env: { GIT_TRACE2_EVENT: runs },
      tabs: [
         { contentType: 'file', path: FEE },
         { contentType: 'file', path: 'README.md' },
         { contentType: 'file', path: 'long.ts' },
         { contentType: 'file', path: 'new.ts' },
      ],
      make: async (repository, git) => {
         await mkdir(join(repository, 'src/orders'), { recursive: true });
         await writeFile(join(repository, FEE), OLD.join('\r\n'));
         await writeFile(join(repository, 'src/orders/rates.ts'), 'export const rates = {};\n');
         await writeFile(join(repository, 'README.md'), README);
         await writeFile(join(repository, 'long.ts'), LONG.join('\n'));
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         await writeFile(join(repository, FEE), NEW.join('\r\n'));
         await writeFile(join(repository, 'new.ts'), 'export const fresh = 1;\n');
      },
   });
   ({ pane } = work);
   await showTab(pane, 'file', 'shipping-fee.ts');
   await file(FEE).locator('[data-changes]').waitFor();
});
after(async () => {
   await work?.end();
   if (runs) await rm(runs, { recursive: true, force: true });
});

test('the file tiles of one worktree share one read of git, and looking at them runs it no more often', async () => {
   const ran = async (words) => (await Promise.all((await readdir(runs)).map((name) => readFile(join(runs, name), 'utf8')))).filter((text) => text.includes(words)).length;
   const full = () => ran('"status","--porcelain=v1"');
   const lists = () => ran('"worktree","list"');
   assert.ok((await pane.locator('[data-file]:visible').count()) >= 2, 'at least two file tiles are seen');
   const before = [await full(), await lists()];
   await new Promise((done) => setTimeout(done, 12_000));
   const [reads, listed] = [(await full()) - before[0], (await lists()) - before[1]];
   assert.ok(reads >= 1 && reads <= 3, `${reads} full reads in twelve seconds`);
   assert.ok(listed <= 4, `the worktrees were listed ${listed} times in twelve seconds`);
});

test('the margin shows added, changed and removed lines with a sign, a bar and a tint, and the strip where they are', async () => {
   const rows = await file(FEE).locator('[data-row]').evaluateAll((all) => all.map((row) => [row.dataset.kind, ...[...row.children].map((one) => one.textContent)]));
   assert.deepEqual(rows.filter(([kind]) => kind !== 'same'), [
      ['changed', '4', '~', 'const DEFAULT_FEE = 32_000;'],
      ['del', '', '−', OLD[6]],
      ['del', '', '−', OLD[7]],
      ['add', '7', '+', NEW[6]],
      ['add', '8', '+', NEW[7]],
      ['add', '9', '+', NEW[8]],
   ]);
   assert.deepEqual(await line(FEE, 4).locator('mark').allTextContents(), ['32_000']);
   const looks = async (kind) => {
      const row = file(FEE).locator(`[data-kind="${kind}"][data-row]`).first();
      return { bar: `${await css(row, 'borderLeftWidth')} ${await css(row, 'borderLeftColor')}`, tint: await css(row, 'backgroundColor') };
   };
   const [plain, ...others] = await Promise.all(['same', 'add', 'changed', 'del'].map(looks));
   assert.equal(new Set(others.map(({ bar }) => bar)).size, 3);
   for (const { bar, tint } of others) {
      assert.match(bar, /^3px /);
      assert.notEqual(tint, plain.tint);
   }
   assert.equal(await css(file(FEE).locator('[data-kind="del"] > span').nth(2), 'opacity'), '0.55');
   assert.notEqual(await css(line(FEE, 4).locator('mark'), 'backgroundColor'), 'rgba(0, 0, 0, 0)');
   const strip = file(FEE).locator('[data-ruler]');
   assert.equal((await strip.boundingBox()).width, 11);
   assert.equal(await strip.locator('i').count(), 6);
   assert.deepEqual(await strip.locator('i').evaluateAll((all) => all.map((one) => parseFloat(one.style.top.slice(4))).every((at, index, tops) => !index || at > tops[index - 1])), true);
   await work.shot('marks');
});

test('the tag counts the changes and goes to the next place, then from the start again', async () => {
   const tag = button(FEE, '6 vs index');
   for (const place of [4, 7, 4]) {
      await tag.click();
      await until(`the caret is on ${place}`, async () => (await caret(FEE)) === place);
   }
   assert.match(await tag.getAttribute('title'), /6 lines changed in 2 places/);
});

test('the bar says line, column and what is picked, and the line endings when pointed at', async () => {
   const place = file(FEE).locator('[data-position]');
   const word = line(FEE, 6).getByText('shippingFee');
   await word.click({ position: { x: 1, y: 8 } });
   await until('the caret is before the name', async () => (await place.textContent()) === 'Ln 6, Col 17');
   assert.equal(await place.getAttribute('title'), 'Line endings: CRLF (Windows)');
   const row = line(FEE, 6);
   assert.equal(await css(row.locator('span').first(), 'opacity'), '1');
   assert.equal(await css(line(FEE, 5).locator('span').first(), 'opacity'), '0.7');
   assert.notEqual(await css(row, 'backgroundColor', '::after'), 'rgba(0, 0, 0, 0)');
   const blink = await row.locator('[data-caret]').evaluate((node) => {
      const { animationDuration, animationIterationCount, backgroundColor } = getComputedStyle(node);
      const hot = document.createElement('i');
      hot.style.color = 'var(--hot)';
      node.append(hot);
      const colour = getComputedStyle(hot).color;
      hot.remove();
      return [animationDuration, animationIterationCount, backgroundColor === colour];
   });
   assert.deepEqual(blink, ['1.1s', 'infinite', true]);
   // Lines taken out are not in the file, so what is copied does not hold them. VI: Dòng đã xoá không có trong file, nên chữ chép ra không có chúng.
   const picked = await file(FEE).evaluate((root) => {
      const text = (number) => root.querySelector(`[data-line="${number}"] > span:last-child`);
      getSelection().setBaseAndExtent(text(6), 0, text(7), text(7).childNodes.length);
      return getSelection().toString();
   });
   assert.ok(!picked.includes('return fee;') && picked.includes('Each address'), picked);
   await until('what is picked is counted', async () => / \(\d+ selected\)$/.test(await place.textContent()));
   await pane.evaluate(() => getSelection().removeAllRanges());
});

test('Enter edits where the caret is, and typing keeps the place, the caret and its row', async () => {
   await line(FEE, 8).locator('.file-text').click({ position: { x: 2, y: 10 } });
   await pane.keyboard.press('Enter');
   const box = file(FEE).getByRole('textbox');
   await box.waitFor();
   const place = file(FEE).locator('[data-position]');
   await until('the box is at line 8', async () => (await place.textContent()).startsWith('Ln 8, Col 1'));
   assert.equal(await box.evaluate((node) => node.value.slice(0, node.selectionStart).split('\n').length), 8);
   assert.equal(await css(box, 'animationDuration'), '1.1s');
   await pane.keyboard.press('ArrowDown');
   await until('the box is at line 9', async () => (await place.textContent()).startsWith('Ln 9'));
   assert.equal(await file(FEE).locator('.file-now').textContent(), '9');
   await work.shot('typing');
   await button(FEE, 'Done').click();
   await line(FEE, 9).waitFor();
   assert.equal(await caret(FEE), 9);
});

test('an agent changes the file being read: the place stays, and the new lines light up and fade', async () => {
   await showTab(pane, 'file', 'long.ts');
   await line('long.ts', 1).waitFor();
   assert.equal(await file('long.ts').locator('[data-ruler], [data-changes]').count(), 0);
   const view = file('long.ts').locator('[data-find]');
   await view.evaluate((node) => (node.scrollTop = 200 * 21 + 5));
   await line('long.ts', 210).locator('.file-text').click();
   const where = () => line('long.ts', 1).evaluate(() => [...document.querySelectorAll('[data-file="long.ts"] [data-line]')].find((row) => row.textContent.includes('row205 ')).getBoundingClientRect().top);
   const before = await where();
   // Every light a row gets from now on, looked for in each frame: the interface runs in a world of its own, so its calls cannot be heard.
   // VI: Mọi lần một dòng sáng lên từ giờ, tìm trong từng khung hình: giao diện chạy trong một môi trường riêng nên không nghe được lời gọi của nó.
   await pane.evaluate(() => {
      window.__lit = new Map();
      const look = () => {
         for (const one of document.getAnimations()) {
            const row = one.effect.target;
            if (!one.animationName && row.matches?.('[data-row]')) window.__lit.set(row.dataset.line, [one.effect.getTiming().duration, one.effect.getKeyframes()[0].backgroundColor]);
         }
         requestAnimationFrame(look);
      };
      look();
   });
   const text = [...LONG];
   text[206] = 'export const row207 = 9999;';
   text.splice(10, 1);
   text.splice(2, 0, '// new', '// lines', '// here');
   await writeFile(path('long.ts'), text.join('\n'));
   await line('long.ts', 209).getByText('9999').waitFor();
   assert.ok(Math.abs((await where()) - before) < 1, 'row205 is where it was on the screen');
   assert.equal(await caret('long.ts'), 212, 'the caret is on the same text');
   const lit = () => pane.evaluate(() => [...window.__lit]);
   await until('the new lines light up', async () => (await lit()).length > 0);
   assert.deepEqual((await lit()).map(([number]) => number).sort((one, other) => one - other), ['3', '4', '5', '209']);
   for (const [, [time, colour]] of await lit()) {
      assert.equal(time, 900);
      assert.match(colour, /--hot/);
   }
   await until('they fade', () => pane.evaluate(() => !document.getAnimations().some((one) => !one.animationName && one.effect.target.matches?.('[data-row]'))));
   await button('long.ts', '5 vs index').waitFor();
   assert.deepEqual(await line('long.ts', 209).locator('mark').allTextContents(), ['9999']);
   await work.shot('agent');
   // Staged, the index has it all: the marks go and the place stays, since the removed row above goes too.
   // VI: Stage rồi thì index có đủ: các dấu mất và chỗ đọc giữ nguyên, dù dòng đã xoá ở trên cũng mất.
   work.git('add', 'long.ts');
   await until('no marks are left', async () => (await file('long.ts').locator('[data-kind="add"], [data-kind="del"], [data-changes]').count()) === 0);
   assert.ok(Math.abs((await where()) - before) < 1);
});

test('with reduced motion nothing lights up or blinks', async () => {
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await pane.evaluate(() => window.__lit.clear());
   await writeFile(path('long.ts'), [...LONG, '// the end'].join('\n'));
   await until('it is shown', async () => (await line('long.ts', 401).count()) === 1);
   await pane.waitForTimeout(100);
   assert.equal(await pane.evaluate(() => window.__lit.size), 0);
   // The line of the caret can be drawn anew while it is read, and what has left the page has no style: then again.
   // VI: Dòng của con trỏ có thể được vẽ lại đúng lúc đang đọc, và thứ đã rời trang thì không có style: khi đó đọc lại.
   await until('the caret does not blink', async () => (await css(file('long.ts').locator('[data-caret]'), 'animationName')) === 'none');
   await pane.emulateMedia({ reducedMotion: 'no-preference' });
});

test('a file git does not follow has no marks and no error', async () => {
   await showTab(pane, 'file', 'new.ts');
   await line('new.ts', 1).waitFor();
   await pane.waitForTimeout(1300);
   assert.equal(await file('new.ts').locator('[data-ruler], [data-changes], [data-kind="add"]').count(), 0);
   assert.equal(await pane.getByRole('alert').count(), 0);
});

test('a task is ticked in the page: one character of the file changes, at once', async () => {
   await showTab(pane, 'file', 'README.md');
   const tasks = file('README.md').getByRole('checkbox');
   await tasks.first().waitFor();
   assert.equal(await tasks.count(), 4);
   const box = await tasks.nth(2).boundingBox();
   assert.deepEqual([box.width, box.height], [17, 17]);
   assert.equal(await css(tasks.nth(0).locator('xpath=following-sibling::span'), 'textDecorationLine'), 'line-through');
   await work.shot('page');
   // Pressing the words ticks it too; two in a row are both written. VI: Bấm vào chữ cũng tích; hai lần liền nhau đều được ghi.
   await file('README.md').getByText('Ask the warehouse').click();
   await tasks.nth(0).click();
   const wanted = README.replace('[ ] Ask', '[x] Ask').replace('[x] Run', '[ ] Run');
   await until('both are in the file', async () => (await readFile(path('README.md'), 'utf8')) === wanted);
   assert.equal(await tasks.nth(2).isChecked(), true);
   assert.equal(await tasks.nth(0).isChecked(), false);
   await button('README.md', 'Source').click();
   await line('README.md', 9).getByText('[x] Ask').waitFor();
   await until('the source shows it as changed', async () => (await line('README.md', 9).getAttribute('data-kind')) === 'changed');
   await work.shot('source');
   await button('README.md', 'Rendered').click();
});

test('a task of a page that changed on disk asks before anything is written', async () => {
   const tasks = file('README.md').getByRole('checkbox');
   await tasks.first().waitFor();
   const other = (await readFile(path('README.md'), 'utf8')).replace('Release 2.14', 'Release 2.15');
   // The page asks the disk every second: the press comes before it does. Once one such look found nothing new, no reading is under
   // way, and from then on each is told the same.
   // VI: Trang hỏi đĩa mỗi giây: cú bấm tới trước lần hỏi đó. Khi một lần hỏi như vậy không thấy gì mới thì không còn lần đọc nào đang
   // VI: chạy, và từ đó lần hỏi nào cũng được trả lời như thế.
   await work.app.evaluate(({ webContents }) => {
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      const own = handlers.get('files:look');
      globalThis.lookAgain = () => handlers.set('files:look', own);
      handlers.set('files:look', async (...all) => {
         const again = all[2] === 'README.md' && all[3] != null;
         if (again && globalThis.calm) return { value: undefined };
         const answer = await own(...all);
         if (again && 'value' in answer && answer.value === undefined) globalThis.calm = true;
         return answer;
      });
   });
   await until('no reading under way', () => work.app.evaluate(() => !!globalThis.calm));
   await writeFile(path('README.md'), other);
   await tasks.nth(3).click();
   await file('README.md').getByRole('alert').getByText('This file changed on disk').waitFor();
   assert.equal(await readFile(path('README.md'), 'utf8'), other);
   await button('README.md', 'Use the file on disk').click();
   await work.app.evaluate(() => globalThis.lookAgain());
   await file('README.md').getByText('Release 2.15').waitFor();
   assert.equal(await tasks.nth(3).isChecked(), false);
});

test('a link opens in the same tile; Back and Forward, by button and by key, return to where it was read', async () => {
   const tiles = await pane.locator('[data-tile]').count();
   const back = () => pane.getByRole('button', { name: /^Back/ }).and(pane.locator('[data-tile][data-front] *'));
   const ahead = () => pane.getByRole('button', { name: /^Forward/ }).and(pane.locator('[data-tile][data-front] *'));
   assert.deepEqual([await back().isDisabled(), await ahead().isDisabled()], [true, true]);
   assert.equal(await css(back(), 'opacity'), '0.3');
   await file('README.md').getByRole('link', { name: 'The rates' }).click();
   await file('src/orders/rates.ts').getByText('rates').first().waitFor();
   assert.equal(await file('README.md').count(), 0);
   assert.equal(await pane.locator('[data-tile]').count(), tiles);
   assert.deepEqual([await back().isDisabled(), await ahead().isDisabled()], [false, true]);
   const mac = process.platform === 'darwin';
   await pane.keyboard.press(mac ? 'Meta+[' : 'Alt+ArrowLeft');
   await file('README.md').getByRole('checkbox').first().waitFor();
   assert.deepEqual([await back().isDisabled(), await ahead().isDisabled()], [true, false]);
   await pane.keyboard.press(mac ? 'Meta+]' : 'Alt+ArrowRight');
   await file('src/orders/rates.ts').waitFor();
   await back().click();
   await file('README.md').getByText(FEE, { exact: true }).click();
   await until('the fee file is in this tile', async () => (await pane.locator('[data-tile][data-front]').locator(`[data-file="${FEE}"]`).count()) === 1);
   assert.equal(await ahead().isDisabled(), true, 'another way was taken');
});

test('the path has a faint folder and a clear name, and a narrow tile drops the folder first', async () => {
   const front = pane.locator('[data-tile][data-front]');
   const name = front.locator('[data-file-name]');
   assert.equal(await name.getAttribute('title'), FEE);
   assert.notEqual(await css(name.locator('strong'), 'color'), await css(name.locator('bdi > span'), 'color'));
   const folder = name.locator('bdi > span');
   for (const [width, wanted] of [[640, [true, true]], [440, [false, true]], [330, [false, false]]]) {
      await front.evaluate((node, width) => (node.style.width = `${width}px`), width);
      const shown = () => Promise.all([folder.isVisible(), front.locator('[data-changes]').isVisible()]);
      await until(`at ${width} px`, async () => JSON.stringify(await shown()) === JSON.stringify(wanted));
      assert.equal(await name.locator('strong').textContent(), 'shipping-fee.ts');
      await front.screenshot({ path: process.env.FLOWIE_SHOTS && join(process.env.FLOWIE_SHOTS, `bar-${width}.png`) });
   }
   await front.evaluate((node) => (node.style.width = ''));
   await pane.setViewportSize?.({ width: 1600, height: 960 });
   await work.theme('dark');
   await until('it is dark', () => pane.evaluate(() => document.documentElement.classList.contains('dark')));
   await pane.waitForTimeout(700);
   await work.shot('dark');
});

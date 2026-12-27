// The three layouts of the window (DTD-2158), in the real app: what each looks like in numbers, and that changing it while an agent
// and a command run loses nothing.
// VI: Ba kiểu bố cục của cửa sổ (DTD-2158), trong app thật: mỗi kiểu trông thế nào bằng số đo, và đổi kiểu khi agent và lệnh đang
// VI: chạy thì không mất gì.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { goToDesk, pressTile, tabRows, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const CLAUDE = fileURLToPath(new URL('fixtures/fake-claude.mjs', import.meta.url));
const CHAT = '40000000-0000-4000-8000-000000000158';
const NAMES = { loose: 'Loose tiles', joined: 'Joined', side: 'Tabs at the side' };
let work, pane;
const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const doing = (kind) => tabRows(pane, kind).locator('[data-doing]').first();
const size = (width, height) => work.app.evaluate(({ BaseWindow }, [width, height]) => BaseWindow.getAllWindows()[0].setContentSize(width, height), [width, height]);
const counted = async () => Math.max(0, ...[...(await tile('terminal').locator('.xterm-rows').innerText()).matchAll(/count (\d+)/g)].map(([, number]) => Number(number)));
const still = () => until('the tiles are in place', () => pane.evaluate(() => ![...document.querySelectorAll('[data-tile], [data-tile-ring], [data-list-head]')].some((one) => one.getAnimations().length)));
// Chosen in the command palette. VI: Chọn trong bảng lệnh.
async function choose(layout) {
   await pane.locator('[data-title-bar]').getByRole('button', { name: /^Command palette/ }).click();
   await pane.getByRole('combobox').fill(`layout ${NAMES[layout]}`);
   await pane.keyboard.press('Enter');
}
const box = (locator) => locator.evaluate((one) => {
   const { left, top, right, bottom, width, height } = one.getBoundingClientRect();
   return { left, top, right, bottom, width, height };
});
const css = (locator, name, pseudo) => locator.evaluate((one, [name, pseudo]) => getComputedStyle(one, pseudo)[name], [name, pseudo]);
// Which tiles there are, where they lie in the grid, and what is on the shelf. VI: Có những ô nào, nằm ở đâu trong lưới, và khay có gì.
const arranged = () => pane.evaluate(() => {
   const { tiles } = JSON.parse(localStorage.getItem('flowie.developer'));
   return JSON.stringify([tiles, [...document.querySelectorAll('[data-shelved]')].filter((one) => one.checkVisibility()).map((one) => one.dataset.shelved)]);
});

before(async () => {
   work = await openWorkspaceApp({
      settings: { usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      env: { FLOWIE_CLAUDE_PATH: CLAUDE },
      tabs: [
         { contentType: 'agent-session', launchAgent: 'claude', chatId: CHAT, label: 'Split the fee' },
         { contentType: 'terminal', label: 'Server' },
         { contentType: 'git', label: 'Git' },
         { contentType: 'file', path: 'src/orders/fee.md' },
         { contentType: 'processes', label: 'Processes' },
      ],
      make: async (repository, git) => {
         await mkdir(join(repository, 'src', 'orders'), { recursive: true });
         await writeFile(join(repository, 'src', 'orders', 'fee.md'), '# Fees\n');
         await writeFile(join(repository, 'counts.mjs'), "let count = 0;\nsetInterval(() => console.log('count ' + ++count), 100);\n");
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
         git('worktree', 'add', '-q', '-b', 'fix/stock', join(repository, '..', 'stock'));
         await writeFile(join(repository, 'src', 'orders', 'fee.md'), '# Fees\nmore\n');
      },
      seed: async (profile, worktreeId) => {
         const file = join(profile, 'ai-workspace.json');
         const saved = JSON.parse(await readFile(file, 'utf8'));
         const other = worktreeId.replace(/checkout$/, 'stock');
         saved.worktreeMeta = { [other]: { flowieCreatedAt: 1 } };
         saved.session.tabsByWorktree[other] = [{ id: 'other-0', worktreeId: other, customLabel: null, createdAt: 1, label: 'Git', contentType: 'git' }];
         saved.session.activeTabByWorktree[other] = 'other-0';
         await writeFile(file, JSON.stringify(saved));
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await size(1440, 900);
   await tile('terminal').locator('.xterm').waitFor();
   await pressTile(tile('processes'), /^Put on the shelf/);
   await pane.locator('[data-shelved]:visible').waitFor();
   await tile('terminal').locator('.xterm-screen').click();
   await until('the shell', async () => /checkout/.test(await tile('terminal').locator('.xterm-rows').innerText()));
   await pane.keyboard.type('node counts.mjs');
   await pane.keyboard.press('Enter');
   await until('it counts', async () => (await counted()) > 0);
});
after(() => work?.end());

test('loose tiles are as before: 8 px apart, round, with an outline round the one in front', async () => {
   await still();
   const [bar, top] = [await box(tile('terminal').locator('[data-tile-bar]')), await box(pane.locator('[data-title-bar]'))];
   assert.equal(bar.height, 46);
   assert.equal(top.height, 50);
   assert.equal(await css(tile('terminal'), 'borderTopLeftRadius'), '12px');
   assert.notEqual(await css(pane.locator('[data-tile-ring]:visible'), 'boxShadow'), 'none');
   assert.ok(await pane.locator('[role=tablist][aria-label="Desks"]').isVisible());
   assert.equal(await pane.locator('[data-doing]').count(), 0);
   await work.shot('layout-loose');
});

test('the tiles slide to their new places in 460 ms, and neither the agent nor the command notices', async () => {
   await tile('agent-session').locator('.composer textarea').fill('split the fee');
   await tile('agent-session').locator('.composer textarea').press('Enter');
   await pane.locator('[data-tab-row][data-kind="agent-session"][data-state="working"]').waitFor();
   const before = await arranged();
   await pane.evaluate(() => document.querySelectorAll('[data-pane]').forEach((one) => (one.dataset.same = 'yes')));
   for (const layout of ['joined', 'side', 'loose', 'joined', 'side']) {
      const count = await counted();
      const old = await box(tile('git'));
      // Read in the page at the moment it changes. VI: Đọc ngay trong trang vào lúc nó đổi.
      const moving = pane.evaluate(() => new Promise((done) => {
         const from = performance.now();
         const look = () => {
            const [one] = document.querySelector('[data-tab-kind="git"][data-tile]').getAnimations().filter((one) => !(one instanceof CSSTransition));
            if (one) {
               const { duration, easing } = one.effect.getTiming();
               one.pause();
               one.currentTime = 0;
               const { left, top } = one.effect.target.getBoundingClientRect();
               one.play();
               done({ duration, easing, left, top });
            } else if (performance.now() - from > 5000) done();
            else requestAnimationFrame(look);
         };
         look();
      }));
      await choose(layout);
      const seen = await moving;
      assert.ok(seen, `${layout}: the tile slides`);
      assert.equal(seen.duration, 460);
      assert.match(seen.easing, /^linear\(/);
      assert.ok(Math.abs(seen.left - old.left) < 1.5 && Math.abs(seen.top - old.top) < 1.5, `${layout}: it starts where it stood`);
      await still();
      assert.equal(await arranged(), before, `${layout}: the same tiles and shelf`);
      assert.equal(await pane.locator('[data-pane]:not([data-same])').count(), 0, `${layout}: no pane was made again`);
      await until(`${layout}: it still counts`, async () => (await counted()) > count);
   }
   // To its end in the same process: the agent got as far as asking. VI: Vẫn cùng một tiến trình: agent đã làm tới lúc hỏi.
   await pane.locator('[data-tab-row][data-kind="agent-session"][data-state="waiting"]').waitFor({ timeout: 30_000 });
});

test('with the tabs at the side each session says what it is doing, and says the next thing at once', async () => {
   await still();
   assert.equal(await pane.locator('[role=tablist][aria-label="Desks"]').isVisible(), false);
   assert.equal((await box(pane.locator('[data-desk-list]'))).width, 304);
   assert.equal(await doing('agent-session').innerText(), 'Wants to run git push -u origin feat/giao-nhieu-dia-chi');
   assert.equal(await doing('git').innerText(), '1 file changed');
   assert.equal(await doing('terminal').innerText(), 'checkout · ±1');
   assert.equal(await doing('file').innerText(), 'src/orders');
   assert.match(await doing('processes').innerText(), /^\d+ sessions? running$/);
   // Two lines, and the state at the end of the row. VI: Hai dòng, và trạng thái ở cuối dòng.
   const row = tabRows(pane, 'agent-session').first();
   const [whole, name, line, mark] = [await box(row), await box(row.locator('button').first().locator('span').first()), await box(doing('agent-session')), await box(row.locator('[role=img], svg').last())];
   assert.ok(line.top >= name.bottom - 1 && Math.abs(line.left - name.left) < 1, 'one under the other');
   assert.ok(mark.left >= line.right - 1 && whole.right - mark.right < 40, 'the state is last');
   const heads = await pane.locator('[data-desk-branch]').allInnerTexts();
   assert.deepEqual(heads.sort(), ['fix/stock', 'main']);
   await work.shot('layout-side');
   // Follows the agent's next state within a moment. VI: Theo trạng thái kế tiếp của agent trong chốc lát.
   await tile('agent-session').getByRole('button', { name: /^Allow/ }).first().click();
   await until('it pushes', async () => /git push/.test(await doing('agent-session').innerText()) && /^Running a command/.test(await doing('agent-session').innerText()), 1500, 20);
   await until('the turn is over', async () => (await doing('agent-session').innerText()) === 'Turn done');
});

test('other desks open from the list, and the tabs come back when the list goes', async () => {
   await goToDesk(pane, 'fix/stock');
   await pane.locator('[data-tile="other-0"]:visible').waitFor();
   await tabRows(pane, 'git').nth(0).getByRole('button').first().click();
   await tile('terminal').waitFor();
   await pane.locator('[data-title-bar]').getByRole('button', { name: /^List: needs you/ }).click();
   await pane.locator('[role=tablist][aria-label="Desks"]').waitFor();
   await pane.locator('[data-title-bar]').getByRole('button', { name: /^List: needs you/ }).click();
   await pane.locator('[data-desk-list]').waitFor();
   await pane.locator('[role=tablist][aria-label="Desks"]').waitFor({ state: 'hidden' });
});

test('joined tiles touch, with low bars, no round corners and no shadow; the one in front has a light on top', async () => {
   await choose('joined');
   await still();
   assert.equal((await box(tile('terminal').locator('[data-tile-bar]'))).height, 36);
   assert.equal((await box(pane.locator('[data-title-bar]'))).height, 42);
   assert.equal(await css(pane.locator('[data-title-bar]'), 'borderBottomWidth'), '1px');
   assert.equal(await css(pane.locator('[data-desk-list]'), 'borderRightWidth'), '1px');
   const boxes = await pane.locator('[data-tile]:visible').evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).map(({ left, top, right, bottom }) => ({ left, top, right, bottom })));
   const apart = boxes.flatMap((one) => boxes.flatMap((other) => [other.left - one.right, other.top - one.bottom])).filter((gap) => gap > 0 && gap < 20);
   assert.ok(apart.length && apart.every((gap) => Math.abs(gap - 1) < 0.01), `1 px apart: ${apart}`);
   assert.equal(Math.max(...boxes.map(({ right }) => right)), 1440, 'to the edge of the window');
   for (const one of ['[data-tile]:visible', '[data-tile-ring]:visible', '[data-tile] [data-pane]:visible']) assert.equal(await css(pane.locator(one).first(), 'borderTopLeftRadius'), '0px', one);
   assert.doesNotMatch(await css(tile('terminal'), 'boxShadow'), /-22px|-24px/);
   assert.equal(await css(pane.locator('[data-tile-ring]:visible'), 'boxShadow'), 'none');
   assert.equal(await css(pane.locator('[data-tile-ring]:visible'), 'height', '::before'), '26px');
   await work.shot('layout-joined');
   // One pixel can still be taken and dragged. VI: Một pixel vẫn cầm và kéo được.
   const seam = pane.getByRole('separator').first();
   const [at, was] = [await box(seam), await box(tile('agent-session'))];
   assert.ok(Math.min(at.width, at.height) >= 7);
   await pane.mouse.move(at.left + at.width / 2, at.top + at.height / 2);
   await pane.mouse.down();
   await pane.mouse.move(at.left + at.width / 2 + 60, at.top + at.height / 2 + 60, { steps: 4 });
   await pane.mouse.up();
   assert.notDeepEqual(await box(tile('agent-session')), was);
});

test('a narrow window shows one tile in every layout, and the way to the other desks stays', async () => {
   for (const layout of Object.keys(NAMES)) {
      await size(1440, 900);
      await choose(layout);
      await still();
      await size(700, 700);
      await until(`${layout}: one tile`, async () => (await pane.locator('[data-tile]:visible').count()) === 1);
      await pane.locator('[data-worktree-tab]', { hasText: 'stock' }).waitFor();
      assert.equal(await pane.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
   }
   await size(1440, 900);
});

test('Settings has the same choice, and it is there after a restart', async () => {
   await choose('loose');
   await pane.locator('[data-title-bar]').getByRole('button', { name: /^Command palette/ }).click();
   await pane.getByRole('combobox').fill('Theme and appearance');
   await pane.keyboard.press('Enter');
   const choice = pane.locator('[data-layout-choice]');
   assert.equal(await choice.getByRole('button', { name: NAMES.loose }).getAttribute('aria-pressed'), 'true');
   await choice.getByRole('button', { name: NAMES.side }).click();
   await work.shot('layout-settings');
   await until('kept', () => pane.evaluate(() => JSON.parse(localStorage.getItem('flowie.developer')).layout === 'side'));
   await work.reopen();
   pane = work.pane;
   await doing('git').waitFor();
});

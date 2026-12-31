// The Dock layout (DTD-2278), in the real app: one bar at the foot in place of the bar on top and of the shelf. All that the bar on top
// does is reached from it by mouse and with the keyboard, nothing that runs notices the change, and the window's own buttons and what
// moves the window lie where nothing else is pressed.
// VI: Kiểu bố cục Dock (DTD-2278), trong app thật: một thanh ở đáy thay cho thanh trên và khay. Mọi việc của thanh trên đều làm được từ
// VI: đó bằng chuột và bằng bàn phím, thứ đang chạy không hề biết là vừa đổi kiểu, còn nút cửa sổ và chỗ dời cửa sổ nằm ở nơi không có
// VI: gì khác để bấm.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { painted, pressTile, until } from './wait.mjs';
import { deskOf, openWorkspaceApp } from './workspace-app.mjs';

const CLAUDE = fileURLToPath(new URL('fixtures/fake-claude.mjs', import.meta.url));
const MAC = process.platform === 'darwin';
const COMMAND = MAC ? 'Meta' : 'Control';
const MORE = Array.from({ length: 12 }, (_, index) => `topic-${index + 1}`);
let work, pane;
const dock = () => pane.locator('[data-dock-bar]');
const desk = (name) => dock().locator('[data-dock-desk]', { has: pane.getByRole('tab', { name, exact: true }) });
const button = (name) => dock().getByRole('button', { name });
const popover = (inside) => pane.locator('[data-dock] [popover]:not(.leaving *)', { has: pane.locator(inside) });
const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const size = (width, height) => work.app.evaluate(({ BaseWindow }, [width, height]) => BaseWindow.getAllWindows()[0].setContentSize(width, height), [width, height]);
const send = (channel, ...values) => work.app.evaluate(({ webContents }, { channel, values }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send(channel, ...values), { channel, values });
const counted = async () => Math.max(0, ...[...(await tile('terminal').locator('.xterm-rows').innerText()).matchAll(/count (\d+)/g)].map(([, number]) => Number(number)));
const still = () => until('all is in place', () => pane.evaluate(() => ![...document.querySelectorAll('[data-tile], [data-dock], [data-dock] *')].some((one) => one.getAnimations().some(({ effect }) => effect.getTiming().iterations !== Infinity))));
const box = (locator) => locator.evaluate((one) => {
   const { left, top, right, bottom, width, height } = one.getBoundingClientRect();
   return { left, top, right, bottom, width, height };
});
const region = (locator) => locator.evaluate((one) => getComputedStyle(one).webkitAppRegion);
const kept = () => pane.evaluate(() => JSON.parse(localStorage.getItem('flowie.developer')));
async function command(words) {
   await pane.getByRole('button', { name: /^Command palette/ }).click();
   await painted(pane);
   await pane.getByRole('combobox').fill(words);
   await pane.keyboard.press('Enter');
}
// Over its button and inside the window. VI: Nằm trên nút của nó và trong cửa sổ.
async function rises(what, inside) {
   await popover(inside).waitFor();
   await still();
   const [menu, bar, width] = [await box(popover(inside)), await box(dock()), await pane.evaluate(() => innerWidth)];
   assert.ok(menu.bottom <= bar.top && bar.top - menu.bottom < 14, `${what} ends ${bar.top - menu.bottom} px over the bar`);
   assert.ok(menu.top >= 0 && menu.left >= 0 && menu.right <= width + 0.5, `${what} is in the window: ${JSON.stringify(menu)}`);
   await work.shot(`dock-${what}`);
}
// The + asks for a project first; what is no chat is its last line. VI: Nút + hỏi dự án trước; thứ không phải chat nằm ở dòng cuối.
async function openMore() {
   await button(/^New chat/).click();
   await pane.getByRole('menuitem', { name: 'Open something else…' }).click();
}
const gone = (inside) => until(`${inside} is closed`, async () => (await popover(inside).count()) === 0);

before(async () => {
   work = await openWorkspaceApp({
      settings: { usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      env: { FLOWIE_CLAUDE_PATH: CLAUDE },
      tabs: [
         { contentType: 'agent-session', launchAgent: 'claude', chatId: '40000000-0000-4000-8000-000000002278', label: 'Notes' },
         { contentType: 'terminal', label: 'Server' },
         { contentType: 'git', label: 'Git' },
         { contentType: 'file', path: 'fee.md' },
         { contentType: 'processes', label: 'Processes' },
      ],
      make: async (repository, git) => {
         await writeFile(join(repository, 'fee.md'), '# Fees\n');
         await writeFile(join(repository, 'counts.mjs'), "let count = 0;\nsetInterval(() => console.log('count ' + ++count), 100);\n");
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
      projects: ['stock', ...MORE],
      seed: (profile, worktreeId) => desksOf(profile, worktreeId, ['stock']),
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   // No plan is read here, and the app says so each time a chat comes to rest: that would wipe the numbers the tests send.
   // VI: Ở đây không đọc gói nào, và app báo vậy mỗi khi một chat nghỉ: tin đó sẽ xoá các con số mà test gửi vào.
   await work.app.evaluate(({ webContents }) => {
      const contents = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      const sends = contents.send.bind(contents);
      contents.send = (channel, ...values) => (channel === 'ai:usage' && !values[0].length ? undefined : sends(channel, ...values));
   });
   await size(1440, 900);
   await tile('terminal').locator('.xterm-screen').click();
   await until('the shell', async () => /checkout/.test(await tile('terminal').locator('.xterm-rows').innerText()));
   await pane.keyboard.type('node counts.mjs');
   await pane.keyboard.press('Enter');
   await until('it counts', async () => (await counted()) > 0);
   await tile('agent-session').locator('.composer textarea').fill('half a sentence');
});
after(() => work?.end());

// Desks with one tab each, written where the app reads them at its start. VI: Các bàn có một tab, ghi vào nơi app đọc lúc mở.
async function desksOf(profile, worktreeId, names) {
   const file = join(profile, 'ai-workspace.json');
   const saved = JSON.parse(await readFile(file, 'utf8'));
   for (const name of names) {
      const id = deskOf(worktreeId, name);
      saved.session.tabsByWorktree[id] = [{ id: `${name}-0`, worktreeId: id, customLabel: null, createdAt: 1, label: 'Git', contentType: 'git' }];
      saved.session.activeTabByWorktree[id] = `${name}-0`;
   }
   await writeFile(file, JSON.stringify(saved));
}

test('chosen in Settings from four pictures, it takes the place of the bar on top and of the shelf, and nothing that runs notices', async () => {
   await pressTile(tile('processes'), /^Put on the shelf/);
   await pane.locator('[data-shelved]:visible').waitFor();
   const { tiles } = await kept();
   await pane.evaluate(() => document.querySelectorAll('[data-pane]').forEach((one) => (one.dataset.same = 'yes')));
   const count = await counted();
   await command('Theme and appearance');
   const choice = pane.locator('[data-layout-choice]');
   assert.equal(await choice.locator('[data-layout-pick] svg').count(), 4);
   await choice.getByRole('button', { name: 'Dock' }).click();
   await dock().waitFor();
   assert.equal(await pane.locator('[data-title-bar]').count(), 0);
   assert.equal(await choice.getByRole('button', { name: 'Dock' }).getAttribute('aria-pressed'), 'true');
   await still();
   await work.shot('dock-settings');
   await desk('Checkout').getByRole('tab').click();
   await tile('terminal').waitFor();
   await still();
   assert.deepEqual((await kept()).tiles, tiles, 'the same tiles');
   assert.equal(await pane.locator('[data-pane]:not([data-same])').count(), 0, 'no pane was made again');
   await until('it still counts', async () => (await counted()) > count);
   assert.equal(await tile('agent-session').locator('.composer textarea').inputValue(), 'half a sentence');
   const bar = await box(dock());
   assert.deepEqual([bar.height, bar.bottom], [42, 894]);
   assert.ok(Math.abs(bar.left + bar.right - 1440) < 1.5, 'in the middle');
   const boxes = await pane.locator('[data-tile]:visible').evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).map(({ top, right, bottom }) => ({ top, right, bottom })));
   assert.deepEqual([Math.min(...boxes.map(({ top }) => top)), Math.max(...boxes.map(({ right }) => right)), Math.max(...boxes.map(({ bottom }) => bottom))], [6, 1434, 846]);
   assert.equal(await dock().locator('[data-dock-tab]').count(), 5);
   assert.equal(await dock().locator('[data-dock-tab][data-shelved]').count(), 1, 'the one put away is in the bar');
   assert.equal(await pane.locator('[data-shelved]:visible').count(), 1, 'and there is no shelf');
   await work.shot('dock');
   await work.theme('dark', 'vi');
   await until('dark, in Vietnamese', () => pane.evaluate(() => document.documentElement.lang === 'vi' && document.documentElement.classList.contains('dark')));
   await still();
   await work.shot('dock-dark-vi');
   await work.theme('light');
   await until('light, in English', () => pane.evaluate(() => document.documentElement.lang === 'en'));
});

test("the window's buttons have the corner to themselves, and the empty part of the top bars moves the window", async () => {
   const parts = [];
   // Pointed at, so that all its buttons are out. VI: Trỏ vào để mọi nút của ô hiện ra.
   for (const one of await pane.locator('[data-tile][data-edge]:visible').all()) {
      await one.hover();
      await one.and(pane.locator('[data-pointed]')).waitFor();
      await pane.waitForTimeout(400);
      parts.push(await one.evaluate((one) => {
      const [bar, frame] = [one.querySelector('[data-tile-bar]'), one.getBoundingClientRect()];
      const pressed = [...bar.querySelectorAll('button')].filter((button) => button.offsetWidth).map((button) => button.getBoundingClientRect());
      return {
         edge: one.dataset.edge,
         bar: getComputedStyle(bar).webkitAppRegion,
         held: [...bar.querySelectorAll('button')].filter((button) => button.offsetWidth && getComputedStyle(button).webkitAppRegion !== 'no-drag').length,
         before: Math.min(...pressed.map(({ left }) => left)) - frame.left,
         after: frame.right - Math.max(...pressed.map(({ right }) => right)),
      };
      }));
   }
   assert.ok(parts.length > 1);
   for (const { edge, bar, held, before, after } of parts) {
      assert.equal(bar, 'drag', edge);
      assert.equal(held, 0, `${edge}: every button is a button`);
      if (!MAC && edge.includes('right')) assert.ok(after >= 146, `${after} px on the right`);
      if (MAC && edge.includes('left') && !(await pane.locator('[data-desk-list]').count())) assert.ok(before >= 78, `${before} px on the left`);
   }
   const below = pane.locator('[data-tile]:not([data-edge]):visible [data-tile-bar]').first();
   assert.notEqual(await region(below), 'drag', 'a tile lower down only moves itself');
   // By its name a top tile is still moved in the grid. VI: Kéo tên thì ô ở trên vẫn được dời trong lưới.
   assert.equal(await region(tile('terminal').locator('[data-tile-bar] > :first-child')), 'no-drag');
});

test('a tile put away flies to its icon, and the icon brings it back', async () => {
   const flown = pane.evaluate(() => new Promise((done) => {
      const from = performance.now();
      const look = () => {
         const one = document.querySelector('[data-ghost]') ?? [...document.querySelectorAll('[data-dock-tab]')].find((one) => one.getAnimations().some((one) => !(one instanceof CSSTransition)));
         if (one) done(true);
         else if (performance.now() - from > 4000) done(false);
         else requestAnimationFrame(look);
      };
      look();
   }));
   await pressTile(tile('git'), /^Put on the shelf/);
   assert.equal(await flown, true, 'its icon takes it');
   await until('it is put away', async () => (await dock().locator('[data-dock-tab][data-shelved]').count()) === 2);
   await dock().locator('[data-dock-tab]').nth(2).click();
   await tile('git').waitFor();
   assert.equal(await dock().locator('[data-dock-tab][data-front]').getAttribute('data-dock-tab'), await tile('git').getAttribute('data-tile'));
   await still();
});

// Four of the five hours gone and 90% used: out in under half an hour. VI: Qua bốn trong năm giờ mà đã dùng 90%: hết trong chưa tới nửa giờ.
test('the usage in the bar says when a limit will be reached before it resets (DTD-2270)', async () => {
   const use = (agent, usedPercent) => ({ agent, checkedAt: Date.now(), windows: [{ key: 'session', label: '5 hours', usedPercent, minutes: 300, resetsAt: Date.now() + 3_600_000 }] });
   const mark = dock().locator('[data-usage-out]');
   await send('ai:usage', [use('claude', 90), use('codex', 20)]);
   await mark.getByText(/^~(\w{3},? )?\d{2}:\d{2}$/).waitFor();
   assert.match(await mark.getAttribute('title'), /^5 hours · Estimate: at this pace it runs out around /);
   assert.ok(await pane.evaluate(() => document.querySelector('[data-dock]').scrollWidth <= innerWidth), 'the bar still fits');
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'usage-dock.png') });
   // Another agent's is only a mark that names it. VI: Của agent khác thì chỉ là dấu có ghi tên agent đó.
   await send('ai:usage', [{ ...use('claude', 95), windows: [{ ...use('claude', 95).windows[0], minutes: undefined }] }, use('codex', 90)]);
   await until('the mark names Codex', async () => /^Codex · 5 hours · Estimate/.test((await mark.getAttribute('title').catch(() => '')) ?? ''));
   assert.equal((await mark.innerText()).trim(), '');
   await send('ai:usage', [use('claude', 20)]);
   await mark.waitFor({ state: 'detached' });
});

test('every menu rises from its button, one at a time, and closes with Escape', async () => {
   await send('ai:usage', [{ agent: 'claude', checkedAt: Date.now(), windows: [{ key: 'session', usedPercent: 41, resetsAt: Date.now() + 3_600_000 }, { key: 'weekly', usedPercent: 12, resetsAt: Date.now() + 86_400_000 }] }]);
   await dock().locator('[data-usage]').waitFor();
   const menus = [['menu', 'Menu', '[data-dock-flowie]'], ['bell', 'Just finished', '[data-dock-finished]']];
   for (const [what, name, inside] of menus) {
      await button(name).click();
      await rises(what, inside);
      assert.equal(await pane.locator('[data-dock] [popover]:not(.leaving *)').count(), 1, 'the one before is gone');
   }
   await openMore();
   await rises('open', '[data-dock-open]');
   await dock().locator('[data-usage] > button').click();
   await rises('usage', '[data-usage-panel]');
   await desk('Checkout').getByRole('tab').click();
   await rises('desk', '[data-dock-desk-menu]');
   await pane.keyboard.press('Escape');
   await gone('[data-dock-desk-menu]');
   // Its button closes it too. VI: Chính nút của nó cũng đóng được.
   await button('Menu').click();
   await popover('[data-dock-flowie]').waitFor();
   await button('Menu').click();
   await gone('[data-dock-flowie]');
   await desk('stock').click({ button: 'right' });
   await rises('other-desk', '[data-dock-desk-menu]');
   await popover('[data-dock-desk-menu]').getByRole('button', { name: 'Git', exact: true }).click();
   await pane.locator('[data-tile="stock-0"]:visible').waitFor();
   await desk('Checkout').getByRole('tab').click();
   await tile('terminal').waitFor();
});

test('the bar is used with the keyboard alone', async () => {
   const name = () => pane.evaluate(() => document.activeElement.getAttribute('aria-label'));
   await button('Menu').focus();
   await pane.keyboard.press('ArrowRight');
   assert.match(await name(), /^List/);
   await pane.keyboard.press('End');
   assert.match(await name(), /^Files, search/);
   await pane.keyboard.press('ArrowLeft');
   assert.equal(await name(), 'Just finished');
   await pane.keyboard.press('Home');
   assert.equal(await name(), 'Menu');
   await pane.keyboard.press('ArrowUp');
   await popover('[data-dock-flowie]').waitFor();
   const text = () => pane.evaluate(() => document.activeElement.innerText.split('\n')[0]);
   await until('the first line has the keys', async () => (await text()) === 'Settings');
   await pane.keyboard.press('ArrowDown');
   assert.equal(await text(), 'All desks');
   await pane.keyboard.press('Escape');
   await gone('[data-dock-flowie]');
   assert.equal(await name(), 'Menu', 'the button has the keys again');
});

test('commands are typed in the bar, and the keys go back to where they were', async () => {
   await tile('terminal').locator('.xterm-screen').click();
   await button(/^Command palette/).click();
   const typed = dock().getByRole('combobox');
   await typed.waitFor();
   assert.equal(await pane.getByRole('dialog').count(), 0);
   await pane.keyboard.type('fee');
   assert.equal(await typed.inputValue(), 'fee');
   await still();
   await rises('command', '[role=listbox]');
   assert.ok((await box(dock().locator('[data-dock-field]'))).width > 400);
   await dock().locator('[data-usage]').waitFor();
   await pane.keyboard.press('Escape');
   await typed.waitFor({ state: 'detached' });
   await until('the terminal has the keys', () => pane.evaluate(() => !!document.activeElement.closest('.xterm')));
   await command('Git');
   await until('the Git tile is in front', async () => (await tile('git').getAttribute('data-front')) !== null);
});

test('"+" opens beside, below or in the tile in front', async () => {
   const tiles = () => pane.locator('[data-tile]:visible').count();
   const many = await tiles();
   const front = pane.locator('[data-tile][data-front]:visible');
   const old = await box(front);
   await openMore();
   await popover('[data-dock-open]').getByRole('button', { name: 'Below' }).click();
   await popover('[data-dock-open]').getByRole('button', { name: 'Tasks' }).click();
   await tile('tasks').waitFor();
   await still();
   assert.equal(await tiles(), many + 1);
   const now = await box(tile('tasks'));
   assert.ok(Math.abs(now.left - old.left) < 2 && now.top > old.top + 40, 'under it');
   await openMore();
   assert.equal(await popover('[data-dock-open]').getByRole('button', { name: 'Below' }).getAttribute('aria-pressed'), 'true', 'as chosen last');
   await popover('[data-dock-open]').getByRole('button', { name: 'In this tile' }).click();
   await popover('[data-dock-open]').getByRole('button', { name: 'Workers' }).click();
   await tile('workers').waitFor();
   assert.equal(await tiles(), many + 1, 'no tile more');
   await pressTile(tile('workers'), 'Close tile');
   await until('it is closed', async () => (await tiles()) === many);
});

test('what needs the person is counted, rises from its button on every page, and is answered in the list', async () => {
   const composer = tile('agent-session').locator('.composer textarea');
   await composer.fill('please write the notes');
   await composer.press('Enter');
   const needs = dock().locator('[data-dock-needs]');
   await needs.waitFor();
   assert.equal(await needs.locator('b').innerText(), '1');
   const card = pane.locator('[data-reply-card]');
   assert.equal(await card.count(), 0, 'its chat is in sight');
   await button('Menu').click();
   await popover('[data-dock-flowie]').getByRole('button', { name: 'Automations' }).click();
   await card.waitFor();
   await until('it may be read', () => card.evaluate((one) => !one.inert));
   await still();
   await until('it is just over the bar and over its button', async () => {
      const [asks, from, bar] = [await box(card), await box(needs), await box(dock())];
      return asks.bottom <= bar.top && bar.top - asks.bottom < 14 && asks.left < from.left && asks.right > from.right;
   });
   await pane.locator('[data-dock-neck]').waitFor();
   await work.shot('dock-card');
   await needs.getByRole('button', { name: 'Needs you: 1' }).click();
   await rises('needs', '[data-dock-requests]');
   await until('the card steps aside', async () => (await card.count()) === 0);
   await popover('[data-dock-requests]').getByRole('button', { name: 'Allow', exact: true }).click();
   await needs.waitFor({ state: 'detached' });
   await gone('[data-dock-requests]');
   // The bell counts it once it is done, and opening it from there marks it as seen. VI: Xong thì chuông đếm, và mở từ đó thì tính là đã xem.
   await dock().locator('[data-bell-count]').waitFor();
   await button('Just finished').click();
   await popover('[data-dock-finished]').getByRole('button', { name: /finished/ }).first().click();
   await tile('agent-session').waitFor();
   await until('it was seen', async () => (await dock().locator('[data-bell-count]').count()) === 0);
});

test('all desks are shown over the tiles with the bar still there, and a desk of the bar can be picked', async () => {
   await button(/^All desks/).click();
   const all = pane.locator('[data-overview]:not(.leaving *)');
   await all.waitFor();
   await still();
   assert.ok((await box(all)).bottom <= (await box(dock())).top);
   await work.shot('dock-overview');
   await desk('stock').getByRole('tab').click();
   await until('it closed', async () => (await all.count()) === 0);
   await pane.locator('[data-tile="stock-0"]:visible').waitFor();
   await desk('Checkout').getByRole('tab').click();
   await tile('terminal').waitFor();
});

test('the right column stands beside the tiles, and leaves the corner to the window', async () => {
   await pane.keyboard.press(`${COMMAND}+l`);
   const right = pane.locator('[data-right-sidebar]');
   await right.waitFor();
   await still();
   assert.equal((await box(right)).bottom, 846);
   if (!MAC) {
      const last = Math.max(...(await right.locator('button').evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().top < 50).map((one) => one.getBoundingClientRect().right))));
      assert.ok((await pane.evaluate(() => innerWidth)) - last >= 146, `its buttons end at ${last}`);
   }
   await work.shot('dock-right');
   // The line of the branch has room for its buttons beside a long name; the column is as wide in every window. VI: Dòng ghi nhánh đủ chỗ cho các nút cạnh một tên dài; cột rộng như nhau ở mọi cỡ cửa sổ.
   const where = right.locator('[data-column-where]');
   await where.getByRole('button', { name: /^New terminal on / }).waitFor();
   const [name, ...buttons] = await where.evaluate((one) => {
      const name = one.querySelector('[data-where]');
      const was = name.textContent;
      name.textContent = 'feat/a-branch-with-a-name-that-is-longer-than-the-column-is-wide';
      const edges = [name, ...one.querySelectorAll('button')].map((each) => each.getBoundingClientRect()).map(({ left, right }) => ({ left, right }));
      name.textContent = was;
      return edges;
   });
   const told = JSON.stringify([name, ...buttons]);
   assert.equal(buttons.length, 2);
   assert.ok(name.right - name.left > 150 && name.right <= buttons[0].left && buttons[0].right <= buttons[1].left && buttons[1].right <= (await box(right)).right, told);
   assert.ok(buttons.every((one) => one.right - one.left >= 24), told);
   await button(/^Files, search/).click();
   await until('it closed', async () => (await right.count()) === 0);
});

test('under 760 px one tile is shown, the bar still fits, and typing has it to itself', async () => {
   for (const [width, tiles] of [[1180, 4], [980, 4], [620, 1]]) {
      await size(width, 820);
      await until(`${tiles} at ${width}`, async () => (await pane.evaluate(() => innerWidth)) === width && ((await pane.locator('[data-tile]:visible').count()) === 1) === (tiles === 1));
      await still();
      const bar = await box(dock());
      assert.ok(bar.left >= 5.5 && bar.right <= width - 5.5, `${width}: ${JSON.stringify(bar)}`);
      assert.ok(await dock().evaluate((one) => one.scrollWidth <= one.clientWidth + 1), `${width}: all of it is in the bar`);
      await work.shot(`dock-${width}`);
   }
   await button('Menu').click();
   const menu = popover('[data-dock-flowie]');
   await menu.waitFor();
   await work.shot('dock-620-menu');
   await pane.keyboard.press('Escape');
   await gone('[data-dock-flowie]');
   await pane.keyboard.press(`${COMMAND}+k`);
   await dock().getByRole('combobox').waitFor();
   assert.equal(await dock().getByRole('tab').count(), 0);
   assert.ok((await box(dock().locator('[data-dock-field]'))).width > 580, 'as wide as the bar');
   await still();
   await work.shot('dock-620-command');
   await pane.keyboard.press('Escape');
   await dock().getByRole('tab').first().waitFor();
   await dock().locator('[data-dock-tab]').nth(1).click();
   await tile('terminal').waitFor();
   // Beside a list there is no room for two; without it 760 px is the least. VI: Có danh sách bên cạnh thì không đủ chỗ cho hai ô; không có thì 760 px là ít nhất.
   for (const [width, one] of [[760, false], [759, true]]) {
      await size(width, 820);
      await until(`${width}: ${one ? 'one tile' : 'more than one'}`, async () => (await pane.evaluate(() => innerWidth)) === width && ((await pane.locator('[data-tile]:visible').count()) === 1) === one);
   }
   await size(1440, 900);
   await until('all of them again', async () => (await pane.locator('[data-tile]:visible').count()) > 2);
});

test('with many desks the bar scrolls under the wheel, keeps the one in sight in view, and loses nothing', async () => {
   await work.reopen(() => desksOf(work.profile, work.worktreeId, ['stock', ...MORE]));
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await dock().waitFor();
   await size(1180, 860);
   await until('all desks', async () => (await dock().getByRole('tab').count()) === MORE.length + 3);
   await still();
   const strip = dock().getByRole('tablist');
   const inView = (name) => desk(name).evaluate((one) => {
      const [own, all] = [one.getBoundingClientRect(), one.parentElement.getBoundingClientRect()];
      return own.left >= all.left - 1 && own.right <= all.right + 1;
   });
   await work.shot('dock-many');
   assert.match(await strip.getAttribute('data-more'), /right/);
   await strip.hover();
   await pane.mouse.wheel(0, 4000);
   await until('the end', async () => /^left $/.test(await strip.getAttribute('data-more')));
   await desk('topic-12').getByRole('tab').click();
   await pane.locator('[data-tile="topic-12-0"]:visible').waitFor();
   await until('it is in view', () => inView('topic-12'));
   await command('Checkout');
   await tile('terminal').waitFor();
   await until('the first is in view', () => inView('Checkout'));
   // What left the bar is in the Flowie menu. VI: Thứ đã rời thanh thì có trong menu Flowie.
   await button('Menu').click();
   for (const name of ['All desks', 'Processes', 'Check for updates', 'Zoom, quit']) await popover('[data-dock-flowie]').getByRole('button', { name: new RegExp(`^${name}`) }).waitFor();
   await popover('[data-dock-flowie]').getByRole('button', { name: /^Processes/ }).click();
   await tile('processes').waitFor();
});

test('with reduced motion nothing slides, and the bar on top comes back as it was', async () => {
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await size(1440, 900);
   // What still slid from before is over first. VI: Đợi những gì còn đang trượt từ trước dừng hẳn.
   await still();
   const quiet = () => pane.evaluate(() => ![...document.querySelectorAll('[data-tile], [data-dock-bar], [data-title-bar], [popover]')].some((one) => one.getAnimations().some(({ effect }) => effect.getKeyframes().some(({ transform }) => transform && transform !== 'none'))));
   await button('Just finished').click();
   await popover('[data-dock-finished]').waitFor();
   assert.ok(await quiet());
   await pane.keyboard.press('Escape');
   await command('layout Loose tiles');
   await pane.locator('[data-title-bar]').waitFor();
   assert.ok(await quiet());
   assert.equal(await dock().count(), 0);
   assert.equal(await pane.locator('[data-tile][data-edge]').count(), 0);
   await pane.emulateMedia({ reducedMotion: 'no-preference' });
});

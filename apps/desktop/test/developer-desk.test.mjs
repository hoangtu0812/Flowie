// The tiles with nothing open, in the real app (DTD-2052): the menu of an empty tile, the desk that belongs to no project,
// a chat and a terminal as tiles, moving a tile, and the buttons a page without tiles switches off.
// VI: Các ô khi chưa mở gì, trong app thật (DTD-2052): menu của ô trống, bàn không thuộc dự án nào, chat và terminal
// VI: thành ô, dời ô, và các nút bị tắt ở trang không có ô.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { pressTile, until } from './wait.mjs';

const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';
const both = process.platform === 'darwin' ? 'Meta+Alt' : 'Control+Alt';
let work, pane, bin;
const tiles = () => pane.locator('[data-tile]:visible');
const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const front = () => pane.locator('[data-tile][data-front]:visible');
const count = (number) => until(`${number} tiles`, async () => (await tiles().count()) === number);
const choose = (id) => front().locator(`[data-block="${id}"]`).click();
const settled = () => pane.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect.getTiming().iterations === 1).map((one) => one.finished.catch(() => {}))).then(() => {}));
const closeOne = (one) => pressTile(one, 'Close tile');
const left = async (kind) => (await tile(kind).boundingBox()).x;
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await settled();
   await work.shot(`desk-${name}-light`);
   await work.theme('dark');
   await pane.waitForTimeout(400);
   await work.shot(`desk-${name}-dark`);
   await work.theme('light');
};
// Takes a tile by its bar and drops it at a part of another one. VI: Cầm ô bằng thanh của nó rồi thả vào một phần của ô khác.
const drag = async (kind, onto, [across, down], halfway) => {
   const bar = await tile(kind).locator('[data-tile-bar]').boundingBox();
   const to = await tile(onto).boundingBox();
   await pane.mouse.move(bar.x + 120, bar.y + bar.height / 2);
   await pane.mouse.down();
   await pane.mouse.move(to.x + to.width * across, to.y + to.height * down, { steps: 8 });
   await pane.locator('[data-drop]').waitFor();
   await halfway?.();
   await pane.mouse.up();
   await settled();
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-desk-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
      seed: async (profile, worktreeId) => {
         const file = join(profile, 'ai-workspace.json');
         const saved = JSON.parse(await readFile(file, 'utf8'));
         // A project is known, but nothing is chosen or open. VI: Đã có một dự án, nhưng chưa chọn hay mở gì.
         saved.session = { activeWorktreeId: null, tabsByWorktree: {}, activeTabByWorktree: {} };
         await writeFile(file, JSON.stringify(saved));
         assert.ok(worktreeId);
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(10_000);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('with nothing open, the desk asks what to open and can be split at once', async () => {
   await count(1);
   await pane.locator('[data-desk-tab][aria-selected=true]').waitFor();
   await front().getByRole('heading', { name: 'What goes in this tile?' }).waitFor();
   assert.deepEqual(
      (await front().locator('[data-block]').evaluateAll((all) => all.map((one) => one.dataset.block.split(':')[0]))).filter((id) => id !== 'agent'),
      ['terminal', 'processes', 'workers', 'flow', 'tasks', 'git', 'diff', 'checks', 'file', 'browser']
   );
   // The full set belongs to a project. VI: Đủ bộ thì thuộc về một dự án.
   assert.deepEqual(await front().locator('[data-layout]').evaluateAll((all) => all.map((one) => one.dataset.layout)), ['2', '4', '6']);
   await shot('empty');
   await front().locator('[data-layout="4"]').click();
   await count(4);
   assert.equal(await tiles().locator('[data-layout]').count(), 0);
   await shot('four');
   for (let left = 3; left >= 1; left--) {
      await closeOne(tiles().last());
      await count(left);
   }
   await pane.getByRole('button', { name: 'Split right' }).click();
   await count(2);
   await closeOne(front());
   await count(1);
});

test('a terminal on the shared desk starts in the home folder', async () => {
   await choose('terminal');
   await tile('terminal').waitFor();
   const screen = () => tile('terminal').locator('.xterm-rows').innerText();
   await until('the shell', async () => (await screen()).trim().length > 0);
   await pane.keyboard.type('pwd');
   await pane.keyboard.press('Enter');
   await until('its folder', async () => (await screen()).replaceAll('\n', '').includes(basename(homedir())));
   // Closing the last tile leaves an empty one to fill. VI: Đóng ô cuối cùng thì còn lại một ô trống để điền.
   await closeOne(tile('terminal'));
   await front().locator('[data-block="terminal"]').waitFor();
   await count(1);
});

test('a chat and a terminal are tiles: beside each other, zoomed, dragged, with what is typed kept', async () => {
   await choose('agent:claude');
   await front().getByRole('button', { name: /Home folder/ }).click();
   await tile('agent-session').waitFor();
   await count(1);
   const chat = tile('agent-session').locator('textarea');
   await chat.fill('not sent yet');
   await pane.getByRole('button', { name: 'Split right' }).click();
   await choose('terminal');
   await tile('terminal').locator('.xterm').waitFor();
   await count(2);
   await shot('chat-terminal');

   await pane.getByRole('button', { name: 'Zoom the tile in front' }).click();
   await count(1);
   await pane.locator('[data-title-bar]').getByRole('button', { name: 'Leave zoom' }).click();
   await count(2);
   await settled();

   // A mark shows whether they were drawn again. VI: Dấu cho biết chúng có bị vẽ lại không.
   await pane.evaluate(() => document.querySelectorAll('[data-tile] textarea').forEach((one) => (one.marked = true)));
   assert.ok((await left('agent-session')) < (await left('terminal')));
   await drag('agent-session', 'terminal', [0.5, 0.5], () => shot('drag'));
   assert.ok((await left('terminal')) < (await left('agent-session')), 'changed places');
   await drag('agent-session', 'terminal', [0.5, 0.95]);
   assert.equal(await left('agent-session'), await left('terminal'), 'one above the other');
   assert.ok((await tile('agent-session').boundingBox()).y > (await tile('terminal').boundingBox()).y);
   // Escape puts a held tile back. VI: Escape trả ô đang cầm về chỗ cũ.
   const was = await tile('agent-session').boundingBox();
   await drag('agent-session', 'terminal', [0.5, 0.5], () => pane.keyboard.press('Escape'));
   assert.deepEqual(await tile('agent-session').boundingBox(), was);
   await pane.keyboard.press(`${both}+Shift+ArrowUp`);
   await until('moved by the keyboard', async () => (await tile('agent-session').boundingBox()).y < was.y);
   assert.deepEqual(await pane.evaluate(() => [...document.querySelectorAll('[data-tile] textarea')].map((one) => one.marked)), [true, true]);
   assert.equal(await chat.inputValue(), 'not sent yet');
});

test('something of a project asks which one, and opens on that project’s desk', async () => {
   await pane.getByRole('button', { name: 'Split right' }).click();
   await choose('git');
   await front().getByRole('heading', { name: 'Git: in which project?' }).waitFor();
   await shot('which-project');
   await front().getByRole('button', { name: /Checkout/ }).click();
   await pane.locator('[data-worktree-tab][aria-selected=true]').waitFor();
   await tile('git').waitFor();
   await count(1);
   await pane.locator('[data-desk-tab]').click();
   await tile('agent-session').waitFor();
   await tile('terminal').waitFor();
   assert.equal(await tile('agent-session').locator('textarea').inputValue(), 'not sent yet');

   // The full set is there on a project's desk, and only when asked for. VI: Đủ bộ có ở bàn của dự án, và chỉ khi được yêu cầu.
   await pane.locator('[data-worktree-tab]').click();
   await closeOne(tile('git'));
   await front().locator('[data-layout="full"]').click();
   for (const kind of ['checks', 'agent-session', 'git', 'terminal', 'processes']) await tile(kind).waitFor();
});

test('a page without tiles says why the tile buttons are off', async () => {
   await pane.keyboard.press(`${KEY}+K`);
   await pane.locator('[role=dialog] input').fill('Settings');
   await pane.keyboard.press('Enter');
   const split = pane.getByRole('button', { name: 'Split right' });
   await until('it is off', async () => (await split.getAttribute('aria-disabled')) === 'true');
   await split.focus();
   await pane.keyboard.press('Shift+Tab');
   await pane.keyboard.press('Tab');
   const reason = pane.getByRole('tooltip', { name: /The Settings page has no tiles/ }).or(pane.locator('[role=tooltip]:visible'));
   await reason.first().waitFor();
   assert.match(await reason.first().innerText(), /The Settings page has no tiles/);
   await shot('off');
   await split.click({ force: true });
   await pane.locator('[data-desk-tab]').click();
   const now = await tiles().count();
   await split.click();
   await count(now + 1);
   await closeOne(front());
});

test('the tiles of a desk are all there after a restart', async () => {
   await tile('agent-session').waitFor();
   // By where they stand: in the page they keep the order they came in. VI: Theo vị trí trên màn hình: trong trang, chúng giữ thứ tự lúc xuất hiện.
   const kinds = () => tiles().evaluateAll((all) => all.map((one) => [one.offsetLeft, one.offsetTop, one.dataset.tabKind ?? '']).sort((a, b) => a[0] - b[0] || a[1] - b[1]));
   const before = await kinds();
   await pane.waitForTimeout(500);
   await work.reopen();
   pane = work.pane;
   await tile('agent-session').waitFor();
   assert.deepEqual(await kinds(), before);
});

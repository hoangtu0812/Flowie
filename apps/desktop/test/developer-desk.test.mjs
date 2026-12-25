// Developer mode with nothing open, in the real app (DTD-2052): the menu of an empty tile, the desk that belongs to no project,
// bots and group chats as tiles, moving a tile, and the buttons a page without tiles switches off.
// VI: Developer mode khi chưa mở gì, trong app thật (DTD-2052): menu của ô trống, bàn không thuộc dự án nào, bot và group chat
// VI: thành ô, dời ô, và các nút bị tắt ở trang không có ô.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';
const both = process.platform === 'darwin' ? 'Meta+Alt' : 'Control+Alt';
let work, pane;
const tiles = () => pane.locator('[data-tile]:visible');
const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const front = () => pane.locator('[data-tile][data-front]:visible');
const count = (number) => until(`${number} tiles`, async () => (await tiles().count()) === number);
const mode = (name) => pane.locator('[data-mode]').getByRole('button', { name, exact: true }).click();
const choose = (id) => front().locator(`[data-block="${id}"]`).click();
const settled = () => pane.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect.getTiming().iterations === 1).map((one) => one.finished.catch(() => {}))).then(() => {}));
// A tile's own buttons come out under the pointer. VI: Nút của ô hiện ra khi trỏ vào.
const closeOne = async (one) => {
   await one.hover();
   await one.getByRole('button', { name: 'Close tile' }).click();
};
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
   work = await openWorkspaceApp({
      env: { FLOWIE_CLAUDE_PATH: join(APP, 'test', 'fixtures', 'fake-claude.mjs') },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
      seed: async (profile, worktreeId) => {
         const file = join(profile, 'ai-workspace.json');
         const saved = JSON.parse(await readFile(file, 'utf8'));
         // A project is known, but nothing is chosen or open. VI: Đã có một dự án, nhưng chưa chọn hay mở gì.
         saved.session = { activeWorktreeId: null, tabsByWorktree: {}, groupsByWorktree: {}, layoutByWorktree: {}, activeGroupIdByWorktree: {} };
         await writeFile(file, JSON.stringify(saved));
         assert.ok(worktreeId);
         const bots = [];
         for (const name of ['Ann', 'Ben']) {
            const id = name.toLowerCase();
            const chatId = `20000000-0000-4000-8000-00000000000${bots.length + 1}`;
            await mkdir(join(profile, id));
            bots.push({
               id, name, folder: join(profile, id), agent: 'claude', active: false, homeChatId: chatId, chats: [{ chatId, kind: 'home', title: 'Home', createdAt: 1 }], createdAt: bots.length + 1, homeTurns: 0, itemsStaleDays: 7,
               look: { on: false, every: '4h', weekdaysOnly: false, focus: '', failures: 0 }, tidy: { on: false, at: '02:00', failures: 0 },
            });
         }
         await writeFile(join(profile, 'bots.json'), JSON.stringify({ bots, items: [] }));
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(10_000);
});
after(() => work?.end());

test('with nothing open, Developer mode asks what to open and can be split at once', async () => {
   await mode('Developer');
   await count(1);
   await pane.locator('[data-desk-tab][aria-selected=true]').waitFor();
   await front().getByRole('heading', { name: 'What goes in this tile?' }).waitFor();
   assert.deepEqual(
      (await front().locator('[data-block]').evaluateAll((all) => all.map((one) => one.dataset.block.split(':')[0]))).filter((id) => id !== 'agent'),
      ['bot', 'room', 'board', 'terminal', 'processes', 'git', 'diff', 'checks', 'file', 'browser']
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
   await front().locator('[data-block="bot"]').waitFor();
   await count(1);
});

test('a bot and a group chat are tiles: beside each other, zoomed, dragged, with what is typed kept', async () => {
   await choose('bot');
   await front().getByRole('heading', { name: 'Which bot?' }).waitFor();
   await shot('which-bot');
   await pane.keyboard.press('Escape');
   await choose('bot');
   await front().locator('[data-choice="bot:ann"]').click();
   await tile('bot').waitFor();
   await count(1);
   const chat = tile('bot').locator('textarea');
   await chat.fill('not sent yet');

   await pane.getByRole('button', { name: 'Split right' }).click();
   await choose('room');
   await front().locator('[data-choice="new-room"]').click();
   const form = pane.locator('[data-new-room]');
   await form.locator('input').first().fill('Release');
   for (const name of ['Ann', 'Ben']) await form.getByText(name, { exact: true }).click();
   await form.locator('[type=submit]').click();
   await tile('room').waitFor();
   await count(2);
   const room = tile('room').locator('[data-room-box]');
   await room.fill('to all of you');
   await shot('bot-room');

   await pane.getByRole('button', { name: 'Zoom the tile in front' }).click();
   await count(1);
   await pane.locator('[data-dev-bar]').getByRole('button', { name: 'Leave zoom' }).click();
   await count(2);
   await settled();

   // A mark shows whether they were drawn again. VI: Dấu cho biết chúng có bị vẽ lại không.
   await pane.evaluate(() => document.querySelectorAll('[data-tile] textarea').forEach((one) => (one.marked = true)));
   assert.ok((await left('bot')) < (await left('room')));
   await drag('room', 'bot', [0.5, 0.5], () => shot('drag'));
   assert.ok((await left('room')) < (await left('bot')), 'changed places');
   await drag('room', 'bot', [0.5, 0.95]);
   assert.equal(await left('room'), await left('bot'), 'one above the other');
   assert.ok((await tile('room').boundingBox()).y > (await tile('bot').boundingBox()).y);
   // Escape puts a held tile back. VI: Escape trả ô đang cầm về chỗ cũ.
   const was = await tile('room').boundingBox();
   await drag('room', 'bot', [0.5, 0.5], () => pane.keyboard.press('Escape'));
   assert.deepEqual(await tile('room').boundingBox(), was);
   await pane.keyboard.press(`${both}+Shift+ArrowUp`);
   await until('moved by the keyboard', async () => (await tile('room').boundingBox()).y < was.y);
   assert.deepEqual(await pane.evaluate(() => [...document.querySelectorAll('[data-tile] textarea')].map((one) => one.marked)), [true, true]);
   assert.deepEqual([await chat.inputValue(), await room.inputValue()], ['not sent yet', 'to all of you']);

   // A bot has one tile: asked for again, it comes to the front. VI: Mỗi bot một ô: gọi lại thì ô đó lên phía trước.
   await pane.evaluate(() => document.activeElement?.blur());
   await pane.keyboard.press('/');
   await pane.locator('[role=dialog] input').fill('Ann');
   await shot('launcher');
   await pane.locator('[data-card="bot:ann"]').click();
   await until('the bot in front', async () => (await front().getAttribute('data-tab-kind')) === 'bot');
   await count(2);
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
   await tile('bot').waitFor();
   await tile('room').waitFor();
   // The same bot asked for on the other desk moves there. VI: Gọi cùng bot ở bàn khác thì nó dời sang đó.
   await pane.locator('[data-worktree-tab]').click();
   await pane.getByRole('button', { name: 'Split right' }).click();
   await choose('bot');
   await front().locator('[data-choice="bot:ann"]').click();
   await tile('bot').waitFor();
   await count(2);
   assert.equal(await tile('bot').locator('textarea').inputValue(), 'not sent yet');
   await pane.locator('[data-desk-tab]').click();
   await tile('room').waitFor();
   assert.equal(await tile('bot').count(), 0);

   // The full set is there on a project's desk, and only when asked for. VI: Đủ bộ có ở bàn của dự án, và chỉ khi được yêu cầu.
   await pane.locator('[data-worktree-tab]').click();
   for (const kind of ['bot', 'git']) await closeOne(tile(kind));
   await front().locator('[data-layout="full"]').click();
   for (const kind of ['checks', 'git', 'terminal', 'board', 'processes']) await tile(kind).waitFor();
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

test('a conversation closed in a group chat’s tile opens again from its history, in the same tile', async () => {
   const room = tile('room');
   await room.locator('[data-room-box]').fill('kept for later');
   await pane.keyboard.press('Enter');
   await room.locator('[data-room-posts]').getByText('kept for later').first().waitFor();
   await room.locator('[data-room-tab]').first().hover();
   await room.getByRole('button', { name: 'Close conversation' }).first().click();
   await room.locator('[data-room-none]').waitFor();
   await room.getByRole('button', { name: 'History', exact: true }).first().click();
   await shot('room-history');
   await pane.locator('[data-room-closed]').getByText('kept for later').first().click();
   await room.locator('[data-room-posts]').getByText('kept for later').first().waitFor();
   assert.equal(await tile('room').count(), 1);
   await room.locator('[data-room-box]').fill('to all of you');
});

test('the tile in front is a page in Workspace, and all is there after a restart', async () => {
   await tile('room').locator('[data-room-box]').click();
   await mode('Workspace');
   await pane.locator('[data-room-page="Release"]').waitFor();
   await count(0);
   assert.equal(await pane.locator('[data-room-box]:visible').inputValue(), 'to all of you');
   await mode('Developer');
   await tile('room').waitFor();
   const kinds = () => tiles().evaluateAll((all) => all.map((one) => one.dataset.tabKind ?? ''));
   const before = await kinds();
   await pane.waitForTimeout(500);
   await work.reopen();
   pane = work.pane;
   await tile('room').waitFor();
   assert.deepEqual(await kinds(), before);
});

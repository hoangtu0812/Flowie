// The room of a desk's team in the real app (DTD-2329): what the bots say stands in one conversation, a message goes to the PM or to the bot
// named with @, a bot's own chat opens in the column at the right, the next task waits in the queue and stays held after a stop, also in the
// dialog while the room is closed, and with two tasks each has its own tab and its own words not sent.
// VI: Phòng của đội ở một bàn trong app thật (DTD-2329): lời các bot nằm trong một cuộc trò chuyện, tin nhắn tới PM hoặc tới bot gõ sau @, chat
// VI: riêng của một bot mở ở cột bên phải, task kế nằm trong hàng chờ và bị giữ sau khi dừng, cả trong hộp thoại khi phòng đang đóng, và khi có
// VI: hai task thì mỗi task có tab riêng cùng chữ chưa gửi của riêng nó.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, contentSize, goToDesk, openMenu, until } from './wait.mjs';

let work, bin, hold;
const tile = () => work.pane.locator('[data-flow]:visible');
const feed = () => tile().locator('[data-room-feed]');
const side = () => tile().locator('[data-room-side]');
const input = () => tile().locator('[data-team-input]:visible');
const dialog = () => work.pane.locator('[data-give-task]');
const button = (name) => tile().getByRole('button', { name, exact: true });
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const running = async (title) => (await call('flow.runs')).find(({ task, endedAt }) => task.title === title && !endedAt);
const open = async () => {
   await openMenu(work.pane, 'Team');
   await work.pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
};
const give = async (title) => {
   await dialog().getByLabel('Task').fill(title);
   await dialog().getByRole('radio', { name: /^Short/ }).click();
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-room-'));
   hold = join(bin, 'hold');
   await writeFile(hold, '');
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_HOLD: hold, FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   work.pane.setDefaultTimeout(20_000);
   await contentSize(work.app, work.pane, 1440, 900);
});
after(async () => {
   await rm(hold, { force: true }).catch(() => {});
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('the team rests till a task is given, and then its talk is in the room', async () => {
   const { pane } = work;
   await open();
   await tile().locator('[data-resting]').getByText('The whole team is resting').waitFor();
   await until('the whole team asleep', async () => (await side().locator('[data-pose="sleep"]').count()) === 7);
   assert.equal(await tile().locator('[data-bot-picture] i').first().evaluate((node) => getComputedStyle(node).backgroundImage.startsWith('url("data:image/svg+xml')), true, 'the bots have their pictures');
   await tile().locator('[data-resting]').getByRole('button', { name: 'Give a task' }).click();
   await give('KV-1: Cancel an order');
   await dialog().getByRole('button', { name: 'Give', exact: true }).click();
   await tile().locator('[data-working="c1"]').waitFor();
   await feed().locator('[data-talk="bot"][data-from="@lead"]').getByText('Do the part c1').waitFor();
   assert.match(await tile().getByRole('status').first().innerText(), /^4 bots · Coder is .*round 1\/\d$/);
   assert.equal(await side().locator('[data-member="c1"]').getAttribute('data-pose'), 'work');
   // Three dots that step, and nothing at all with less motion or behind another page. VI: Ba chấm nhảy từng nhịp, và không gì cả khi giảm chuyển động hay khi trang khác che.
   const lit = () => tile().locator('.team-dots i').evaluateAll((all) => all.findIndex((one) => getComputedStyle(one).opacity === '1'));
   const first = await lit();
   await until('the dots step', async () => (await lit()) !== first);
   // They go with the shared beat: one that runs by itself is drawn 60 times a second. VI: Chúng đi theo nhịp chung: cái nào tự chạy thì bị vẽ 60 lần một giây.
   await until('nothing runs by itself', () => tile().evaluate((node) => node.getAnimations({ subtree: true }).every((one) => one.playState !== 'running' || one.effect.getTiming().iterations !== Infinity)));
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   const rest = await lit();
   await pane.waitForTimeout(700);
   assert.equal(await lit(), rest);
   await pane.emulateMedia({ reducedMotion: null });
   // On the chart the time of the step at work goes on by itself. VI: Trên sơ đồ, thời gian của bước đang làm tự chạy.
   await button('Chart').click();
   const time = () => tile().locator('[data-step="c1"]').innerText();
   const now = await time();
   await until('the time goes on', async () => (await time()) !== now);
   await button('Chat').click();
});

test('the talk stays at its end when a question goes and more is said at once, and lets go when scrolled up', async () => {
   const { pane } = work;
   const left = () => feed().evaluate((box) => Math.round(box.scrollHeight - box.scrollTop - box.clientHeight));
   const frames = () => pane.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
   await feed().evaluate((box) => box.firstElementChild.append(Object.assign(document.createElement('div'), { id: 'fill', style: 'height:1200px;flex:none' })));
   await frames();
   assert.equal(await left(), 0);
   // Shorter, laid out, then longer, all before the next frame. VI: Ngắn đi, dàn lại, rồi dài ra, tất cả trước khung hình kế.
   await feed().evaluate((box) => {
      const fill = document.getElementById('fill');
      fill.style.height = '900px';
      void box.scrollTop;
      fill.style.height = '1300px';
   });
   await frames();
   assert.equal(await left(), 0);
   await feed().hover();
   await pane.mouse.wheel(0, -400);
   await until('it lets go', async () => (await left()) > 200);
   await feed().evaluate(() => (document.getElementById('fill').style.height = '1500px'));
   await frames();
   assert.ok((await left()) > 400, 'it stays where the person reads');
   await feed().evaluate((box) => (document.getElementById('fill').remove(), (box.scrollTop = box.scrollHeight)));
   await frames();
   assert.equal(await left(), 0);
});

test('a message goes to the PM, and with @ to the bot it names', async () => {
   const { pane } = work;
   const to = () => tile().locator('[data-team-composer]:visible [data-to]').innerText();
   assert.equal(await to(), 'To PM · KV-1');
   await input().click();
   await pane.keyboard.type('@co');
   const options = tile().getByRole('option');
   assert.deepEqual(await options.allInnerTexts().then((all) => all.map((one) => one.split('\n')[0])), ['Coder']);
   await pane.keyboard.press('Enter');
   await pane.keyboard.type('mind the packed orders');
   assert.equal(await to(), 'To Coder · KV-1');
   await pane.keyboard.press('Enter');
   await feed().locator('[data-talk="waiting"]').getByText('mind the packed orders').waitFor({ timeout: 5000 }).catch(async () => { throw new Error(JSON.stringify([await tile().innerText(), await input().inputValue()])); });
   await until('the box is empty again', async () => (await input().inputValue()) === '');
   // A file picked while the words still went to the PM is the other bot's own once sent. VI: File chọn lúc tin còn gửi cho PM thì khi gửi đi là của chính bot kia.
   await tile().locator('[data-team-composer]:visible input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('packed on Monday') });
   await tile().locator('[data-team-composer]:visible').getByText('notes.txt').waitFor();
   await pane.keyboard.type('@coder read this');
   assert.equal(await to(), 'To Coder · KV-1');
   await pane.keyboard.press('Enter');
   const coder = (await running('Cancel an order')).steps.find(({ id }) => id === 'c1').chatId;
   const folder = join(work.profile, 'ai-attachments', coder);
   const [file] = await until('the file is with the coder', async () => { const all = await readdir(folder).catch(() => []); return all.length && all; });
   assert.equal(await readFile(join(folder, file), 'utf8'), 'packed on Monday');
   await until('the box is empty again', async () => (await input().inputValue()) === '');
   await pane.keyboard.type('what is left?');
   await pane.keyboard.press('Shift+Enter');
   assert.equal(await input().inputValue(), 'what is left?\n');
   await pane.keyboard.press('Enter');
   await feed().locator('[data-talk="me"]').getByText('what is left?').waitFor();
   await feed().locator('[data-talk="bot"][data-from="@lead"]').getByText('what is left?').waitFor();
   // A bot that has not begun: its words wait for its brief, can be taken back, and take no file. VI: Bot chưa bắt đầu: lời nhắn chờ đề bài của nó, lấy lại được, và không kèm file.
   const waits = (words) => feed().locator('[data-talk="waiting"]').filter({ hasText: words });
   for (const words of ['round the tax down', 'look at the logs']) {
      await pane.keyboard.type('@tes');
      await tile().getByRole('option', { name: /^Tester.*not begun/s }).waitFor();
      await pane.keyboard.press('Enter');
      await pane.keyboard.type(words);
      assert.equal(await to(), 'To Tester · KV-1');
      await pane.keyboard.press('Enter');
      await waits(words).getByText('waits till the PM gives Tester work').waitFor();
      await until('the box is empty again', async () => (await input().inputValue()) === '');
   }
   await waits('look at the logs').getByRole('button', { name: 'Remove this message' }).click();
   await waits('look at the logs').waitFor({ state: 'detached' });
   await input().click();
   // It is found again, and nothing else is. VI: Tìm lại được nó, và không lẫn thứ khác.
   await button('Search this room').click();
   await pane.keyboard.type('LEFT');
   await until('only what matches', async () => (await feed().locator('[data-talk]').count()) === 2);
   await pane.keyboard.press('Escape');
});

test('a bot has its own chat and terminal in the column, and that chat keeps its place there', async () => {
   const { pane } = work;
   const tabs = () => pane.locator('[data-tile]:visible').count();
   const before = await tabs();
   await side().locator('[data-member="c1"]').click();
   const bot = tile().locator('[data-bot-side="c1"]');
   await bot.waitFor();
   await pane.locator('[data-chat]:visible').getByText('Do the part c1').first().waitFor();
   assert.equal(await tabs(), before, 'no tile was opened for it');
   const [chat, column] = await Promise.all([pane.locator('[data-chat]:visible').boundingBox(), bot.boundingBox()]);
   assert.ok(chat.x >= column.x - 1 && chat.x + chat.width <= column.x + column.width + 1, 'the chat lies in the column');
   // The column is narrow: the task's title and the words still waiting are whole there, beside a 12-hour time too, whatever this computer writes.
   // VI: Cột hẹp: tên task và lời đang chờ vẫn hiện đủ ở đó, kể cả cạnh giờ kiểu 12 tiếng, bất kể máy này ghi giờ kiểu nào.
   const whole = (row, words) => pane.locator(`[data-chat]:visible ${row}`).filter({ hasText: words }).first().evaluate((node, words) => {
      for (const one of node.querySelectorAll('span')) if (/^\d{1,2}:\d{2}/.test(one.textContent)) one.firstChild.data = '11:48 AM';
      const text = [...node.querySelectorAll('b, span')].find((one) => one.textContent === words);
      const [outer, inner] = [node, text].map((one) => one.getBoundingClientRect());
      return { cut: text.scrollWidth - text.clientWidth, width: inner.width > 60, inside: inner.right <= outer.right && inner.bottom <= outer.bottom, spill: node.scrollWidth - node.clientWidth };
   }, words);
   assert.deepEqual(await whole('[data-orchestration=task]', 'Do the part c1'), { cut: 0, width: true, inside: true, spill: 0 });
   assert.deepEqual(await whole('[data-waiting-message]', 'mind the packed orders'), { cut: 0, width: true, inside: true, spill: 0 });
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'room-bot-chat.png') });
   await button('Terminal').click();
   await pane.locator('.xterm:visible').waitFor();
   await button('Back to the details').click();
   await side().waitFor();
   assert.equal(await pane.locator('.xterm:visible').count(), 0);
   await side().locator('[data-member="rc"]').click({ button: 'right' });
   await tile().locator('[data-bot-side="rc"]').getByText('No session yet.').waitFor();
   await button('Back to the details').click();
});

test('the next task waits in the queue; a stop holds it, and the dialog says so while the room is closed', async () => {
   const { pane } = work;
   await button('Give a task').click();
   await give('KV-2: Round the tax');
   await dialog().getByText('waits in its queue').waitFor();
   await dialog().getByRole('button', { name: 'Queue', exact: true }).click();
   await side().locator('[data-queued]').getByText('KV-2 · starts when there is room').waitFor();
   await tile().locator('[data-team-tasks]').click();
   await tile().getByRole('menuitem', { name: /KV-2.*number 1/ }).waitFor();
   await pane.keyboard.press('Escape');
   await button('Stop KV-1').click();
   await pane.getByRole('alertdialog').getByRole('button', { name: 'Stop the task' }).click();
   await feed().locator('[data-queue-held="stopped"]').waitFor();
   await feed().getByText('You stopped this task.').waitFor();
   await feed().locator('[data-talk="me"]').filter({ hasText: 'round the tax down' }).getByText('Tester never got this: the task ended before the bot began.').waitFor();
   assert.equal(await running('Round the tax'), undefined, 'nothing went on by itself');
   // From the menu, with the tile gone. VI: Từ menu, khi ô đã đóng.
   await tile().getByRole('button', { name: /^Close/ }).last().click();
   await tile().waitFor({ state: 'detached' });
   await openMenu(pane, 'Give a task to a flow');
   await pane.keyboard.press('Enter');
   await dialog().locator('[data-queue-held="stopped"]').getByRole('button', { name: 'Run the next one' }).click();
   await until('the next one runs', () => running('Round the tax'), 60_000);
   await dialog().locator('[data-queued]').waitFor({ state: 'detached' });
   await dialog().getByRole('button', { name: 'Cancel' }).click();
});

test('two tasks have a tab each, with words not sent of their own, and what was said earlier stays over them', async () => {
   const { pane } = work;
   if (!(await tile().count())) await open();
   // The sessions of the first task took the place of the tile that was closed, so the room has the desk to itself for this.
   // VI: Các phiên của task đầu đã thế chỗ ô vừa đóng, nên ở đây phòng được chiếm cả bàn.
   await pane.getByRole('button', { name: 'Zoom the tile in front' }).click();
   await side().waitFor();
   await call('flow.most', work.worktreeId, 2);
   await button('Give a task').click();
   await give('KV-3: Sort the orders');
   await dialog().getByRole('button', { name: 'Give', exact: true }).click();
   const tabs = tile().getByRole('tab');
   await until('two tabs', async () => (await tabs.count()) === 2);
   await until('the new one in front', async () => (await tabs.nth(1).getAttribute('aria-selected')) === 'true');
   await input().fill('for three');
   await tabs.nth(1).focus();
   await pane.keyboard.press('ArrowLeft');
   assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true');
   assert.equal(await input().inputValue(), '');
   assert.equal(await side().locator('h4').first().innerText().then((text) => text.replace(/\s+/g, ' ')), 'Members · KV-2 4');
   await tabs.nth(1).click();
   assert.equal(await input().inputValue(), 'for three');
   await feed().locator('[data-task]').getByText('Cancel an order').waitFor();
   // Narrow, the details take the place of the room. VI: Khi hẹp, phần chi tiết thế chỗ phòng.
   await contentSize(work.app, pane, 760, 800);
   await side().waitFor({ state: 'detached' });
   await button('Members and details').click();
   await side().waitFor();
   assert.equal(await feed().count(), 0);
   await button('Back to the room').click();
   await feed().waitFor();
   assert.equal(await input().inputValue(), 'for three');
   await contentSize(work.app, pane, 1440, 900);
});

test('a step that fails is said in the room, which stays on the task, and the PM is asked to run it again', async () => {
   const chatId = await until('its coder at work', async () => (await running('Sort the orders')).steps.find(({ id }) => id === 'c1').chatId);
   await writeFile(hold, 'the lead rests');
   await call('chat.close', chatId);
   await tile().locator('[data-flow-ask="broken"]').getByRole('button', { name: 'Run again' }).click({ timeout: 40_000 });
   await feed().locator('[data-talk="me"], [data-talk="waiting"]').getByText('Run the step “Code”').waitFor();
   await tile().locator('[data-flow-ask="broken"]').getByRole('button', { name: 'Run again', disabled: false }).waitFor();
   assert.equal(await tile().getByRole('tab').count(), 2, 'its tab stays');
});

test('the shared desk has a room of its own', async () => {
   const { pane } = work;
   await goToDesk(pane, 'Shared desk');
   await open();
   await tile().locator('[data-resting]').waitFor();
   await tile().locator('[data-team-tasks]').getByText('The team of Shared desk').waitFor();
   assert.equal((await readFile(join(work.repository, 'readme.md'), 'utf8')).trim(), '# Read me');
});

// Developer mode in the real app (DTD-2021): the same tabs as tiles, with nothing started again when the mode changes; splitting,
// zooming, resizing and closing tiles; the blocks a tile can show; processes; a bot's board; and the frames with six tiles busy.
// VI: Developer mode trong app thật (DTD-2021): cùng các tab nhưng thành ô, đổi chế độ không khởi động lại gì; chia, phóng to, đổi
// VI: cỡ và đóng ô; các khối một ô hiện được; tiến trình; bảng việc của bot; và số khung hình khi sáu ô cùng bận.
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

const chatId = '20000000-0000-4000-8000-000000000001';
const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';
const both = process.platform === 'darwin' ? 'Meta+Alt' : 'Control+Alt';
let work, pane, state;
const tiles = () => pane.locator('[data-tile]:visible');
const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const front = () => pane.locator('[data-tile][data-front]:visible');
const count = (number) => until(`${number} tiles`, async () => (await tiles().count()) === number);
const mode = (name) => pane.locator('[data-mode]').getByRole('button', { name, exact: true }).click();
const close = async (kind) => {
   // What a tile offers beyond the mockup's icons comes out under the pointer. VI: Những gì ô có thêm ngoài các icon của mockup hiện ra khi trỏ vào.
   await tile(kind).hover();
   await tile(kind).getByRole('button', { name: 'Close tile' }).click();
};
const settled = () => pane.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect.getTiming().iterations === 1).map((one) => one.finished.catch(() => {}))).then(() => {}));

before(async () => {
   const item = (number, title, status, more = {}) => ({ botId: 'ann', number, title, status, comments: [], createdAt: number, updatedAt: Date.now() - number * 60_000, ...more });
   state = await mkdtemp(join(tmpdir(), 'flowie-dev-'));
   const [startedAt, completedAt] = ['2026-12-01T00:00:00Z', '2026-12-01T00:06:12Z'];
   await writeFile(join(state, 'gh.json'), JSON.stringify({ created: [{ number: 7, head: 'main', base: 'main', title: 'Read me first', draft: false }] }));
   // A CI machine has no Claude Code, and only an installed agent gets a card: `claude --version` must find the stand-in.
   // VI: Máy CI không có Claude Code, mà chỉ agent đã cài mới có thẻ: `claude --version` phải gặp bản giả.
   const fake = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
   if (process.platform === 'win32') {
      await writeFile(join(state, 'claude.cmd'), `@node "${fake}" %*\r\n`);
   } else {
      await writeFile(join(state, 'claude'), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
      await chmod(join(state, 'claude'), 0o755);
   }
   work = await openWorkspaceApp({
      tabs: [
         { contentType: 'terminal', label: 'Terminal 1' },
         { contentType: 'agent-session', chatId, launchAgent: 'claude', label: 'Chat' },
         { contentType: 'git', label: 'Git' },
      ],
      env: {
         FLOWIE_CLAUDE_PATH: fake,
         PATH: `${state}${delimiter}${process.env.PATH}`,
         FLOWIE_GH_PATH: join(APP, 'test', 'fixtures', 'fake-gh.mjs'),
         FLOWIE_GIT_HOSTING: 'github',
         FAKE_GH_STATE: join(state, 'gh.json'),
         FAKE_GH_CHECKS: JSON.stringify([
            { name: 'build', conclusion: 'SUCCESS', status: 'COMPLETED', startedAt, completedAt },
            { name: 'test', conclusion: 'FAILURE', status: 'COMPLETED', startedAt, completedAt, detailsUrl: 'https://github.com/acme/web/actions/runs/42/job/99' },
            { name: 'lint', status: 'IN_PROGRESS', startedAt, completedAt: '0001-01-01T00:00:00Z' },
         ]),
      },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
         for (let index = 2; index < 60; index++) git('commit', '-q', '--allow-empty', '-m', `version ${index}`);
         await writeFile(join(repository, 'readme.md'), '# Read me first\nOne more line.\n');
      },
      seed: async (profile) => {
         const folder = join(profile, 'ann');
         await mkdir(folder);
         await writeFile(join(profile, 'bots.json'), JSON.stringify({
            bots: [{
               id: 'ann', name: 'Ann', folder, agent: 'claude', active: false, homeChatId: '20000000-0000-4000-8000-000000000002', chats: [], createdAt: 1, homeTurns: 0, itemsStaleDays: 7,
               look: { on: false, every: '4h', weekdaysOnly: false, focus: '', failures: 0 }, tidy: { on: false, at: '02:00', failures: 0 },
            }],
            items: [
               item(1, 'Check the build cache', 'planned'),
               item(2, 'Review the open pull request', 'working'),
               item(3, 'Choose the release date', 'needs_you', { ask: 'Which date?', options: ['Monday', 'Friday'], questions: [{ text: 'Which date?', options: ['Monday', 'Friday'] }], askedAt: 1 }),
               item(4, 'Merge the invoice export', 'done', { closedAt: Date.now() }),
            ],
         }));
      },
   });
   pane = work.pane;
});
after(async () => {
   await work?.end();
   if (state) await rm(state, { recursive: true, force: true });
});

test('the tabs become tiles and go back, with the same terminal and the same half-typed message', async () => {
   const terminal = pane.locator('[data-pane="tab-0"]');
   await terminal.locator('.xterm').waitFor();
   await pane.locator('[data-tab-kind="git"]').click();
   const commits = pane.locator('[data-git] [role=listbox]');
   await until('commits to scroll', () => commits.evaluate((one) => ((one.scrollTop = 300), one.scrollTop === 300)));
   await pane.locator('[data-tab-kind="agent-session"]').click();
   const box = pane.locator(`[data-chat="${chatId}"] textarea`);
   await box.fill('not sent yet');
   // A mark on the elements shows whether they were drawn again. VI: Dấu trên phần tử cho biết chúng có bị vẽ lại không.
   await pane.evaluate((chatId) => {
      document.querySelector('[data-pane="tab-0"] .xterm').marked = true;
      document.querySelector(`[data-chat="${chatId}"] textarea`).marked = true;
   }, chatId);
   const same = () => pane.evaluate((chatId) => [document.querySelector('[data-pane="tab-0"] .xterm').marked, document.querySelector(`[data-chat="${chatId}"] textarea`).marked], chatId);
   await mode('Developer');
   // The open tabs, and nothing more until it is asked for. VI: Các tab đang mở, không thêm gì cho tới khi được yêu cầu.
   await count(3);
   assert.deepEqual(await same(), [true, true]);
   for (const kind of ['terminal', 'agent-session', 'git']) await tile(kind).waitFor();
   assert.equal(await box.inputValue(), 'not sent yet');
   await settled();
   await work.shot('dev-light');
   await work.theme('dark');
   await work.shot('dev-dark');
   await pane.keyboard.press(`${KEY}+Shift+D`);
   await count(0);
   await box.waitFor();
   assert.deepEqual(await same(), [true, true]);
   assert.equal(await box.inputValue(), 'not sent yet');
   await pane.keyboard.press(`${KEY}+Shift+D`);
   await count(3);
   // The terminal takes the mode's own background. VI: Terminal lấy nền riêng của chế độ này.
   const grounds = () => pane.evaluate(() => ['.xterm-scrollable-element', '[data-pane]'].map((one) => getComputedStyle(document.querySelector('[data-pane="tab-0"]').parentElement.querySelector(one)).backgroundColor));
   await until('one background', async () => new Set(await grounds()).size === 1);
   assert.equal(await commits.evaluate((one) => one.scrollTop), 300);
});

test('a tile is split, given something to show, zoomed, resized and closed', async () => {
   // The bot's question waits in the corner card, over the controls of the tile there. VI: Câu hỏi của bot chờ trong thẻ ở góc, đè lên nút của ô ở đó.
   await pane.locator('[data-reply-card]').getByRole('button', { name: 'Hide card' }).click();
   await pane.locator('[data-reply-card]').waitFor({ state: 'detached' });
   await tile('agent-session').locator('textarea').click();
   assert.equal(await front().getAttribute('data-tab-kind'), 'agent-session');
   await pane.getByRole('button', { name: 'Split down' }).click();
   await count(4);
   await front().locator('[data-block="processes"]').waitFor();
   await settled();
   await work.shot('dev-empty');
   await front().locator('[data-block="processes"]').click();
   await tile('processes').waitFor();
   await count(4);

   await pane.getByRole('button', { name: 'Zoom the tile in front' }).click();
   await count(1);
   await pane.locator('[data-dev-bar]').getByRole('button', { name: 'Leave zoom' }).click();
   await count(4);

   await settled();
   // The seam between two columns (the first of all is between the two rows), measured once the tiles have stopped growing.
   // VI: Đường ranh giữa hai cột (đường đầu tiên nằm giữa hai hàng), đo khi các ô đã ngừng phóng to.
   const seam = pane.locator('[data-tiles] [role=separator][aria-orientation=vertical]').first();
   const wide = (await tiles().first().boundingBox()).width;
   await seam.focus();
   await seam.press('ArrowRight');
   await until('a wider tile', async () => (await tiles().first().boundingBox()).width > wide + 10);

   // The arrows go to the tile on that side. VI: Mũi tên đi tới ô ở phía đó.
   const was = await front().getAttribute('data-tile');
   await pane.keyboard.press(`${both}+ArrowUp`);
   await until('another tile in front', async () => (await front().getAttribute('data-tile')) !== was);

   await close('git');
   await count(3);
   assert.equal(await tile('git').count(), 0);
});

test('processes are listed under their session, and Force Quit asks before it ends one', async () => {
   await tile('terminal').click();
   const wait = process.platform === 'win32' ? 'ping -n 300 127.0.0.1' : 'sleep 300';
   await until('the shell', async () => (await tile('terminal').locator('.xterm-rows').innerText()).trim().length > 0);
   await pane.keyboard.type(wait);
   await pane.keyboard.press('Enter');
   const list = tile('processes');
   const row = list.locator(`[data-process="${wait.split(' ')[0]}" i]`);
   await row.waitFor({ timeout: 30_000 });
   assert.match(await list.locator('[data-totals]').innerText(), /CPU\s*\d+%/);
   await list.getByRole('button', { name: 'Tree' }).click();
   await row.click();
   await settled();
   await work.shot('dev-processes');
   await list.getByRole('button', { name: /Force Quit/ }).click();
   const ask = pane.getByRole('dialog');
   await ask.getByText(/Force Quit/).first().waitFor();
   await ask.getByRole('button', { name: 'Cancel' }).click();
   assert.equal(await row.count(), 1);
   await list.getByRole('button', { name: /Force Quit/ }).click();
   await ask.getByRole('button', { name: 'Force Quit', exact: true }).click();
   await until('it ended', async () => (await row.count()) === 0);
});

test('a bot’s board shows its items in columns, picked from the grid "/" opens, and a card leads to the item', async () => {
   await tile('processes').locator('[data-totals]').click();
   await pane.evaluate(() => document.activeElement?.blur());
   await pane.keyboard.press('/');
   const box = pane.locator('[role=dialog] input');
   assert.deepEqual(await pane.locator('[data-launcher] [data-card]').evaluateAll((all) => all.map((one) => one.dataset.card.split(':')[0])), ['bot', 'room', 'board', 'terminal', 'processes', 'agent', 'git', 'diff', 'checks', 'file', 'browser']);
   await settled();
   await work.shot('dev-launcher');
   await box.fill('Board Ann');
   await box.press('Enter');
   const board = tile('board');
   await board.waitFor();
   await count(3);
   const column = (name) => board.locator(`[data-column="${name}"] [data-card]`).evaluateAll((all) => all.map((one) => one.dataset.card));
   assert.deepEqual([await column('Todo'), await column('Doing'), await column('Done')], [['1'], ['3', '2'], ['4']]);
   await board.getByText('3 open · 1 done').waitFor();
   await settled();
   await work.shot('dev-board');
   assert.equal(await pane.locator('[data-bell-count]').innerText(), '1');
   await board.locator('[data-card="3"]').click();
   await pane.getByText('Which date?').first().waitFor();
   await work.shot('dev-bot');
   // The bot is one more tile, its item open in its column. VI: Bot là thêm một ô, item của nó mở trong cột.
   await count(4);
   await close('bot');
   await count(3);
});

test('each tile looks and works as in the approved mockup, opened by its own key', async () => {
   await close('board');
   await tile('agent-session').locator('textarea').click();
   await pane.keyboard.press(`${both}+KeyG`);
   await tile('git').locator('[data-ref="head"]').waitFor();
   await tile('git').getByText('1 unstaged').waitFor();
   await pane.keyboard.press(`${both}+KeyC`);
   const checks = tile('checks');
   await checks.getByText('Pull request #7').waitFor();
   await checks.locator('[data-check="build"]').getByText('6m 12s').waitFor();
   await checks.locator('[data-check="lint"]').getByText('running').waitFor();
   for (const name of ['Rerun failed', 'Send logs to Claude', 'Merge…']) assert.ok(await checks.getByRole('button', { name }).isEnabled(), name);

   await pane.keyboard.press(`${both}+KeyR`);
   const diff = tile('diff');
   await diff.locator('[data-kind="del"]').waitFor();
   await diff.getByRole('button', { name: 'New file' }).click();
   assert.equal(await diff.locator('[data-kind="del"]:visible').count(), 0);
   await diff.getByRole('button', { name: 'Unified' }).click();
   await diff.locator('[data-kind="add"]').first().hover();
   await diff.getByRole('button', { name: 'Add a note on line 1' }).last().click();
   await diff.getByRole('textbox', { name: 'Note' }).fill('Say what the project is for.');
   // xterm's unseen input box must not lie over the tile below. VI: Ô nhập vô hình của xterm không được nằm đè lên ô bên dưới.
   assert.deepEqual(await pane.evaluate(() => [...document.querySelectorAll('.xterm-helper-textarea')].filter((one) => one.checkVisibility({ visibilityProperty: true })).filter((one) => {
      const [box, tile] = [one.getBoundingClientRect(), one.closest('[data-tile]').getBoundingClientRect()];
      const hit = document.elementFromPoint(box.x + 1, box.y + 1);
      return box.y > tile.bottom && hit === one;
   }).length), 0);
   await diff.getByRole('button', { name: 'Add note' }).click();
   await diff.getByRole('button', { name: 'Send 1 comment to Claude' }).waitFor();

   const chat = tile('agent-session');
   await chat.locator('textarea').fill('please write the notes');
   await chat.locator('textarea').press('Enter');
   await chat.getByText('Claude wants to edit notes.md').waitFor();
   await chat.getByText('Needs you').waitFor();
   assert.equal(await chat.locator('textarea').isVisible(), true, 'the box stays below the request');
   await settled();
   await work.shot('dev-asks');
   await chat.getByRole('button', { name: 'Allow', exact: true }).click();
   await chat.getByText('Done writing.').waitFor();
   // The ring slides to the tile first. VI: Viền sáng trượt tới ô trước đã.
   await pane.waitForTimeout(600);
   await work.shot('dev-review');

   await pane.keyboard.press(`${both}+KeyO`);
   await pane.locator('[role=dialog] input').fill('readme');
   await pane.locator('[data-launcher] [role=option]', { hasText: 'readme.md' }).waitFor();
   await pane.keyboard.press('Enter');
   const file = tile('file');
   await file.waitFor();
   await pane.getByRole('button', { name: 'Zoom the tile in front' }).click();
   await count(1);
   await file.locator('nav [aria-current]').getByText('M', { exact: true }).waitFor();
   await settled();
   await work.shot('dev-file');
   await pane.locator('[data-dev-bar]').getByRole('button', { name: 'Leave zoom' }).click();
   for (const kind of ['file', 'checks', 'git']) await close(kind);
});

test('six busy tiles stay smooth, and with reduced motion nothing moves', async () => {
   while ((await tiles().count()) < 6) {
      const before = await tiles().count();
      await pane.getByRole('button', { name: before % 2 ? 'Split right' : 'Split down' }).click();
      await front().locator('[data-block="terminal"]').click();
      await until('one more tile', async () => (await tiles().count()) === before + 1 && (await front().getAttribute('data-tab-kind')) === 'terminal');
      await until('its shell', async () => (await front().locator('.xterm-rows').innerText()).trim().length > 0);
      await pane.keyboard.type(process.platform === 'win32' ? 'ping -n 300 127.0.0.1' : 'while true; do date; sleep 0.05; done');
      await pane.keyboard.press('Enter');
   }
   await settled();
   await work.shot('dev-six');
   const frames = await pane.evaluate(async () => {
      const times = [];
      let last = await new Promise(requestAnimationFrame);
      const until = last + 4000;
      // The front tile changes all the while, so the outline slides too. VI: Ô ở trước đổi liên tục, nên viền cũng trượt.
      const all = [...document.querySelectorAll('[data-tile]')];
      let next = 0;
      const turn = setInterval(() => all[next++ % all.length].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 500);
      while (last < until) {
         const now = await new Promise(requestAnimationFrame);
         times.push(now - last);
         last = now;
      }
      clearInterval(turn);
      return times.sort((a, b) => a - b);
   });
   const at = (part) => frames[Math.floor(frames.length * part)];
   console.log(`# six tiles: ${(1000 / (frames.reduce((sum, one) => sum + one, 0) / frames.length)).toFixed(1)} frames/s, median ${at(0.5).toFixed(1)} ms, 95% ${at(0.95).toFixed(1)} ms, worst ${frames.at(-1).toFixed(1)} ms`);
   // CI has no graphics card, so this only catches a freeze. VI: CI không có card đồ hoạ, nên chỉ bắt được trường hợp đứng hình.
   assert.ok(at(0.5) < 250, `median frame ${at(0.5)} ms`);

   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await pane.getByRole('button', { name: 'Zoom the tile in front' }).click();
   await count(1);
   // One that began before may still end; one that goes on for ever fails here. VI: Hiệu ứng bắt đầu từ trước có thể còn chạy nốt; hiệu ứng chạy mãi thì hỏng ở đây.
   await until('nothing moving', async () => (await pane.evaluate(() => document.getAnimations().length)) === 0);
   await pane.locator('[data-dev-bar]').getByRole('button', { name: 'Leave zoom' }).click();
   await count(6);
   await pane.emulateMedia({ reducedMotion: null });
});

test('the mode and the tiles are there after a restart', async () => {
   const kinds = () => tiles().evaluateAll((all) => all.map((one) => one.dataset.tabKind));
   const before = await kinds();
   await until('the layout saved', () => pane.evaluate(() => localStorage.getItem('flowie.developer')?.includes('root')));
   await pane.waitForTimeout(500);
   await work.reopen();
   pane = work.pane;
   await count(6);
   assert.deepEqual(await kinds(), before);
});

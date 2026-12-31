// The frame a person meets first, in the real app (DTD-2109): tiles without a project, the list on the left with what is open,
// pinned or as a drawer, the right column, the plan usage and running sessions in the top bar, and what older versions saved.
// VI: Khung mà người dùng gặp đầu tiên, trong app thật (DTD-2109): các ô mà không cần dự án, danh sách bên trái với những gì đang mở,
// VI: được ghim hoặc là ngăn kéo, cột phải, mức dùng gói và số phiên đang chạy ở thanh trên, và những gì các bản cũ đã lưu.
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { openMenu, projectMenu, until } from './wait.mjs';

const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';
const chatId = '40000000-0000-4000-8000-000000000001';
let work, bin, env;
const pane = () => work.pane;
const list = () => pane().locator('[data-desk-list]');
const row = (name) => list().locator('[data-tab-row]', { hasText: name });
const tiles = () => pane().locator('[data-tile]:visible');
const right = () => pane().locator('[data-right-sidebar]');
const button = (name) => pane().locator('[data-title-bar]').getByRole('button', { name });
const saved = (value) => pane().evaluate((value) => (value === undefined ? JSON.parse(localStorage.getItem('flowie.developer')) : value === null ? localStorage.removeItem('flowie.developer') : localStorage.setItem('flowie.developer', JSON.stringify(value))), value);
const settled = () => pane().evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect.getTiming().iterations === 1).map((one) => one.finished.catch(() => {}))).then(() => {}));
const send = (channel, value) => work.app.evaluate(({ webContents }, [channel, value]) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send(channel, value), [channel, value]);
const resize = async (width, height = 800) => {
   await work.app.evaluate(({ BaseWindow }, [width, height]) => {
      const [window] = BaseWindow.getAllWindows();
      window.setMinimumSize(320, 320);
      window.setContentSize(width, height);
   }, [width, height]);
   await until(`a window ${width} wide`, async () => Math.abs((await pane().evaluate(() => innerWidth)) - width) < 3);
};
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await settled();
   await work.shot(`list-${name}-light`);
   await work.theme('dark');
   await pane().waitForTimeout(500);
   await work.shot(`list-${name}-dark`);
   await work.theme('light');
   await pane().waitForTimeout(200);
};
const make = async (repository, git) => {
   await writeFile(join(repository, 'readme.md'), '# Read me\n');
   git('add', '-A');
   git('commit', '-q', '-m', 'first version');
   for (const name of ['docs', 'perf', 'spike']) git('worktree', 'add', '-q', '-b', name, join(repository, '..', name));
};
const front = () => pane().locator('[data-tile][data-front]:visible');
const boxOf = (locator) => locator.boundingBox();
// Moves the pointer and leaves it there. Until `moved` is called the page hears of no other: the real pointer of the computer also speaks up,
// from where it is, when it moves or a window comes over it, and the list would then rightly take the pointer as gone (DTD-2258).
// VI: Đưa con trỏ tới rồi để yên. Tới khi gọi `moved`, trang không nghe con trỏ nào khác: con trỏ thật của máy cũng lên tiếng, từ chỗ của nó,
// VI: khi nó di chuyển hay có cửa sổ hiện đè lên nó, và khi đó danh sách coi con trỏ đã rời đi là đúng (DTD-2258).
async function rest(x, y) {
   await pane().mouse.move(x, y);
   await pane().evaluate(([x, y]) => {
      window.moved = new AbortController();
      const ours = ({ clientX, clientY }) => Math.abs(clientX - x) < 2 && Math.abs(clientY - y) < 2;
      for (const type of ['pointerover', 'pointerout', 'pointermove']) addEventListener(type, (event) => ours(event) || event.stopImmediatePropagation(), { capture: true, signal: window.moved.signal });
   }, [x, y]);
}
const moved = () => pane().evaluate(() => window.moved.abort());
const usage = (percent) => ({ agent: 'claude', plan: 'Max', checkedAt: Date.now(), windows: [{ key: 'session', label: '5h', usedPercent: percent, resetsAt: Date.now() + 3_600_000 }] });

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-list-'));
   const fake = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
   if (process.platform === 'win32') await writeFile(join(bin, 'claude.cmd'), `@node "${fake}" %*\r\n`);
   else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   // Nothing chosen, as on a new computer. VI: Chưa chọn gì, như trên máy mới.
   env = { FLOWIE_CLAUDE_PATH: fake, PATH: `${bin}${delimiter}${process.env.PATH}` };
});
after(() => rm(bin, { recursive: true, force: true }));

test('a new person meets the tiles, and opens a terminal without a project', async () => {
   // No repository, tab or mode; the plan usage of whoever runs the test stays out of it. VI: Không repository, tab hay chế độ nào; mức dùng gói của người chạy test không lọt vào.
   work = await openWorkspaceApp({ make, env, seed: (profile) => writeFile(join(profile, 'ai-workspace.json'), JSON.stringify({ schemaVersion: 1, settings: { usage: { claude: false, codex: false, antigravity: false, show: 'used' } } })) });
   try {
      pane().setDefaultTimeout(15_000);
      await list().waitFor();
      assert.equal(await pane().locator('[data-title-bar]').count(), 1, 'the tiles are what opens');
      assert.equal(await pane().locator('[data-rail]').count(), 0);
      assert.equal(await list().locator('[data-tab-row], [data-branch-row]').count(), 0, 'no worktree to understand first');
      await shot('new');
      const launcher = pane().getByRole('dialog');
      await openMenu(pane());
      await pane().keyboard.type('New terminal');
      await pane().keyboard.press('Enter');
      await pane().locator('[data-tile][data-tab-kind="terminal"]:visible').waitFor();
      await until('its line in the list', async () => (await list().locator('[data-tab-row]').count()) === 1);
      await until('one session running', async () => (await pane().locator('[data-sessions]').getAttribute('data-sessions')) === '1');
      await shot('first-terminal');
      await openMenu(pane());
      await launcher.locator('[data-card^="agent:"]').click();
      await launcher.getByRole('option', { name: 'Home folder' }).click();
      await front().locator('[data-chat-input]').waitFor();
      await until('the keys in its message box', () => front().locator('[data-chat-input]').evaluate((one) => one === document.activeElement));
   } finally {
      await work.end();
   }
});

test('the list, the columns and the top bar', async (t) => {
   work = await openWorkspaceApp({
      make,
      env,
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [
         { contentType: 'terminal', label: 'Server' },
         { contentType: 'agent-session', chatId, launchAgent: 'claude', label: 'Weekly report' },
         { contentType: 'git', label: 'Git' },
      ],
      // A second chat, on the shared desk. VI: Chat thứ hai, ở Bàn chung.
      seed: async (profile) => {
         const file = join(profile, 'ai-workspace.json');
         const saved = JSON.parse(await readFile(file, 'utf8'));
         saved.session.tabsByWorktree.desk = [{ id: 'ann', worktreeId: 'desk', contentType: 'agent-session', chatId: '40000000-0000-4000-8000-000000000002', launchAgent: 'claude', label: 'Ann', customLabel: null, createdAt: 1 }];
         await writeFile(file, JSON.stringify(saved));
      },
   });
   try {
      pane().setDefaultTimeout(15_000);
      await list().waitFor();
      await until('three tiles', async () => (await tiles().count()) === 3);
      await list().getByRole('button', { name: /Ann/ }).first().waitFor();

      await t.test('what is open, in the approved order; a click brings its tile to the front', async () => {
         const text = await list().innerText();
         const order = ['Shared desk', 'Ann', 'Checkout', 'Weekly report', 'Add project'].map((one) => text.indexOf(one));
         assert.ok(order.every((at, index) => at >= 0 && (!index || at > order[index - 1])), `out of order: ${text}`);
         await row('Weekly report').click();
         await until('the chat in front', async () => (await pane().locator('[data-tile][data-front]:visible').getAttribute('data-tab-kind')) === 'agent-session');
         assert.equal(await row('Weekly report').getAttribute('data-row-on'), 'true');
         assert.equal(await tiles().count(), 3, 'a tile in sight stays where it is');
         await shot('pinned');
      });

      await t.test('a tab is renamed in the list', async () => {
         await row('Weekly report').getByRole('button').first().dblclick();
         await list().getByRole('textbox', { name: 'Tab name' }).fill('Monthly report');
         await pane().keyboard.press('Enter');
         await row('Monthly report').waitFor();
         await row('Monthly report').getByRole('button').first().press('F2');
         await list().getByRole('textbox', { name: 'Tab name' }).fill('Dropped');
         await pane().keyboard.press('Escape');
         await row('Monthly report').waitFor();
      });

      await t.test('each menu of the list opens whole, and a press on its item reaches that item', async () => {
         const menu = pane().locator('.pop-in[popover]');
         // Pressed where the item is seen, by the mouse and not by the locator, which would scroll to it first.
         // VI: Bấm vào đúng chỗ nhìn thấy mục đó, bằng chuột chứ không bằng locator, vì locator sẽ cuộn tới nó trước.
         const pressItem = async (name) => {
            await settled();
            const [box, window] = [await boxOf(menu), await pane().evaluate(() => ({ width: innerWidth, height: innerHeight }))];
            assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= window.width && box.y + box.height <= window.height, `the menu with ${name} is inside the window`);
            const item = await boxOf(menu.locator('button', { hasText: name }).first());
            await pane().mouse.click(item.x + item.width / 2, item.y + item.height / 2);
         };
         await projectMenu(pane(), 'Checkout');
         assert.equal(await menu.evaluate((one) => getComputedStyle(one).webkitAppRegion), 'no-drag', 'a press where a menu lies over the title bar reaches the menu');
         await pane().keyboard.press('Tab');
         await pane().keyboard.press('Escape');
         assert.equal(await pane().evaluate(() => document.activeElement.getAttribute('aria-label')), 'Project actions', 'the keys are back on its button');

         await projectMenu(pane(), 'Checkout');
         await pressItem('Branches of this project…');
         const branches = pane().locator('[data-branches-of]');
         await branches.getByRole('button', { name: /made by other tools/ }).click();
         await branches.locator('[data-branch-row]', { hasText: 'docs' }).getByRole('button', { name: 'Actions for docs' }).click();
         await pressItem('New child worktree…');
         const create = pane().getByRole('dialog').filter({ hasText: 'Child worktree of docs' });
         await create.waitFor();
         // Escape answers the question on top only. VI: Escape chỉ trả lời câu hỏi ở trên cùng.
         await pane().keyboard.press('Escape');
         await create.waitFor({ state: 'detached' });
         assert.equal(await branches.count(), 1);
         await pane().keyboard.press('Escape');
         await branches.waitFor({ state: 'detached' });

         await list().getByRole('button', { name: 'Settings' }).click();
         await pressItem(/^Settings/);
         await list().waitFor({ state: 'hidden' });
         await pane().locator('[data-worktree-tab]').click();
         await list().waitFor();
      });

      await t.test('an agent that waits is on top of the list, and answers to a click', async () => {
         await row('Server').getByRole('button').first().click();
         const box = pane().locator('[data-tile][data-tab-kind="agent-session"]:visible').locator('textarea, [contenteditable="true"]').first();
         await box.click();
         await pane().keyboard.type('please write the notes');
         const git = await boxOf(row('Git'));
         await rest(git.x + 60, git.y + 10);
         await pane().keyboard.press('Enter');
         await pane().locator('[data-bell-count]').waitFor();
         await settled();
         assert.equal((await boxOf(row('Git'))).y, git.y, 'nothing moves under the pointer');
         await moved();
         await pane().mouse.move(900, 300);
         await list().locator('[data-needs]').first().waitFor();
         await settled();
         assert.ok((await boxOf(row('Git'))).y > git.y, 'what needs the person has its own place above');
         const chat = pane().locator('[data-tile][data-tab-kind="agent-session"]:visible');
         const [tile, composer] = [await boxOf(chat), await boxOf(chat.locator('.composer'))];
         assert.ok(composer.y + composer.height <= tile.y + tile.height, 'the request and the message box fit the tile');
         // Its buttons come out once the app has heard of the pointer. VI: Các nút chỉ hiện ra khi app đã nhận được con trỏ.
         await until('the tile pointed at', async () => (await chat.hover({ position: { x: 60, y: 20 } }), (await chat.getAttribute('data-pointed')) !== null));
         await settled();
         const close = await boxOf(chat.getByRole('button', { name: 'Close tile' }));
         assert.ok(close.x + close.width <= tile.x + tile.width, 'its buttons too');
         assert.match(await list().innerText(), /^Needs you\s+Monthly report Checkout\s+to approve/, 'before everything else, under its own name');
         assert.equal(await pane().locator('[data-bell-count]').innerText(), '1');
         await shot('needs-you');
         // The language changes under the pointer, which keeps the rows still but not their words (DTD-2276).
         // VI: Đổi ngôn ngữ khi con trỏ đang ở đó: các dòng đứng yên, còn chữ thì không (DTD-2276).
         const waits = await boxOf(list().locator('[data-needs]').first());
         await rest(waits.x + 60, waits.y + 10);
         await work.theme('light', 'vi');
         await until('its words in Vietnamese', async () => /^Cần bạn\s+Monthly report Checkout\s+chờ duyệt/.test(await list().innerText()));
         assert.deepEqual(await boxOf(list().locator('[data-needs]').first()), waits);
         await work.theme('light', 'en');
         await moved();
         await pane().mouse.move(900, 300);
      });

      await t.test('the usage and the sessions stand in the top bar, and nothing moves when they change', async () => {
         assert.equal(await pane().locator('[data-status-bar]').count(), 0);
         await send('ai:usage', [usage(42)]);
         await pane().locator('[data-title-bar] [data-usage-agent="claude"]').waitFor();
         const bell = () => button(/Next agent waiting/).boundingBox();
         const before = await bell();
         await send('ai:usage', [usage(100)]);
         await until('the new number', async () => /100%/.test(await pane().locator('[data-title-bar] [data-usage]').innerText()));
         assert.equal((await bell()).x, before.x);
         await pane().locator('[data-usage-agent="claude"]').first().click();
         const panel = await pane().locator('[data-usage-panel]').boundingBox();
         assert.ok(panel.y > 0 && panel.x + panel.width <= 1280, 'the panel is inside the window');
         await shot('usage');
         await pane().keyboard.press('Escape');
         await pane().locator('[data-usage-panel]').waitFor({ state: 'hidden' });
         await pane().locator('[data-sessions]').click();
         await pane().locator('[data-tile][data-tab-kind="processes"]:visible').waitFor();
      });

      await t.test('the right column is pinned beside the tiles, or floats over them', async () => {
         const middle = async () => (await pane().locator('main').boundingBox()).width;
         const wide = await middle();
         await button(/Files, search, Git/).click();
         await right().waitFor();
         assert.equal(await right().getAttribute('data-right-sidebar'), 'floating');
         assert.equal(await middle(), wide);
         await resize(1600);
         const wider = await middle();
         await right().getByRole('button', { name: 'Pin beside the tiles' }).click();
         await until('the column beside the tiles', async () => (await right().getAttribute('data-right-sidebar')) !== 'floating');
         assert.ok((await middle()) < wider - 300, 'the tiles make room');
         await shot('both-columns');
      });

      await t.test('an open list and column are there again after a restart, with the same sessions', async () => {
         const sessions = Number(await pane().locator('[data-sessions]').getAttribute('data-sessions'));
         assert.ok(sessions >= 1);
         await work.reopen();
         pane().setDefaultTimeout(15_000);
         await list().waitFor();
         await until('every tab still open', async () => (await list().locator('[data-tab-row]').count()) === 5);
         await until('the sessions still running', async () => Number(await pane().locator('[data-sessions]').getAttribute('data-sessions')) >= 1);
         assert.deepEqual((await saved()).columns.right, { pinned: true, open: true });
         await resize(1600);
         await right().waitFor();
         await pane().keyboard.press(`${KEY}+l`);
         await right().waitFor({ state: 'detached' });
      });

      await t.test('unpinned, the list is a drawer that closes after a choice; pinned, it stays', async () => {
         // Two presses 300 ms apart on a tab out of the front, while the mark behind the row in front still slides over.
         // VI: Hai cú bấm cách nhau 300 ms trên tab không ở trước, khi dấu nền của dòng ở trước còn đang trượt tới.
         // The drawer waits half a second for the second press; a slow computer that misses it opens the drawer and tries again.
         // VI: Ngăn kéo chờ cú bấm thứ hai nửa giây; máy chậm lỡ mất thì mở lại ngăn kéo rồi thử lại.
         const pressTwice = (name) =>
            until(`two presses rename ${name}`, async () => {
               if (!(await list().count())) await button(/^List:/).click();
               const { x, y, height } = await boxOf(row(name));
               const pressed = Date.now();
               await pane().mouse.click(x + 60, y + height / 2);
               // The first press has done its work, however slow the computer is. VI: Cú đầu đã có tác dụng, dù máy chậm tới đâu.
               await list().locator('[data-tab-row][data-row-on]', { hasText: name }).waitFor({ timeout: 2000 }).catch(() => {});
               await pane().waitForTimeout(Math.max(0, pressed + 300 - Date.now()));
               await pane().mouse.down({ clickCount: 2 });
               await pane().mouse.up({ clickCount: 2 });
               return list().getByRole('textbox', { name: 'Tab name' }).press('Escape', { timeout: 2000 }).then(() => true, () => false);
            });
         await list().getByRole('button', { name: 'Unpin, show only when opened' }).click();
         assert.equal(await pane().locator('[data-drawer]').count(), 1);
         await shot('drawer');
         await row('Git').getByRole('button').first().click();
         await list().waitFor({ state: 'detached' });
         // Over the tiles it takes the keys, Escape gives them back, and a double click still renames.
         // VI: Khi nổi trên các ô, nó nhận bàn phím, Escape trả lại, và bấm đúp vẫn đổi được tên.
         await button(/^List:/).click();
         await until('the keys in the list', () => list().evaluate((one) => one.contains(document.activeElement)));
         await pane().keyboard.press('Escape');
         await list().waitFor({ state: 'detached' });
         await button(/^List:/).click();
         await row('Server').getByRole('button').first().dblclick();
         await list().getByRole('textbox', { name: 'Tab name' }).fill('Main server');
         await pane().keyboard.press('Enter');
         await row('Main server').waitFor();
         await pressTwice('Git');
         // The tiles that make room slide out from under the list, never over a row. VI: Các ô nhường chỗ trượt ra từ dưới danh sách, không bao giờ đè lên một dòng.
         const covered = await list().getByRole('button', { name: 'Pin beside the tiles' }).evaluate(async (button) => {
            const one = document.querySelector('[data-desk-list] [data-tab-row]');
            button.click();
            for (const until = performance.now() + 400; performance.now() < until; ) {
               await new Promise(requestAnimationFrame);
               const { x, y, height } = one.getBoundingClientRect();
               if (!one.contains(document.elementFromPoint(x + 60, y + height / 2))) return true;
            }
            return false;
         });
         assert.equal(covered, false);
         await pressTwice('Main server');
         await row('Git').getByRole('button').first().click();
         assert.equal(await list().count(), 1);
         await list().getByRole('button', { name: /Ann/ }).first().click();
         await pane().locator('[data-tile][data-tab-kind="agent-session"]:visible').getByRole('textbox').first().waitFor();
         assert.equal(await list().count(), 1, 'a chat of another desk opens beside a pinned list');
         await shot('other-desk');
      });

      await t.test('what is typed goes to the chat just picked in the floating list, by mouse or by Enter', async () => {
         await list().getByRole('button', { name: 'Unpin, show only when opened' }).click();
         const box = (name) => pane().locator(`[data-tile="${ids[name]}"] .composer textarea`);
         const ids = {};
         for (const name of ['Monthly report', 'Ann']) {
            if (!(await list().count())) await button(/^List:/).click();
            await (name === 'Ann' ? list().getByRole('button', { name: /Ann/ }).first() : row(name).getByRole('button').first()).click();
            await until(`${name} has the keys`, () => pane().evaluate(() => !!document.activeElement.closest('.composer')));
            ids[name] = await pane().evaluate(() => document.activeElement.closest('[data-tile]').dataset.tile);
            await list().waitFor({ state: 'detached' });
         }
         assert.notEqual(ids.Ann, ids['Monthly report']);
         const values = async () => [await box('Ann').inputValue(), await box('Monthly report').inputValue()];
         // From Ann's box, the other chat by mouse; typed at once, while the list still waits for a second press.
         // VI: Từ ô của Ann, chọn chat kia bằng chuột; gõ ngay, khi danh sách còn chờ cú bấm thứ hai.
         await box('Ann').click();
         await pane().keyboard.press(`${KEY}+b`);
         await row('Monthly report').getByRole('button').first().click();
         await pane().keyboard.type('by mouse');
         assert.deepEqual(await values(), ['', 'by mouse']);
         await list().waitFor({ state: 'detached' });
         await pane().keyboard.type('!');
         assert.deepEqual(await values(), ['', 'by mouse!'], 'also once the list is gone');
         // Back by Enter, with the list opened from its button. VI: Trở lại bằng Enter, danh sách mở từ nút của nó.
         await button(/^List:/).click();
         await list().getByRole('button', { name: /Ann/ }).first().focus();
         await pane().keyboard.press('Enter');
         await until('the list closed', async () => (await list().count()) === 0);
         await pane().keyboard.type('by Enter');
         assert.deepEqual(await values(), ['by Enter', 'by mouse!']);
         // Something without a message box leaves the chat alone. VI: Thứ không có ô nhắn thì không đụng tới chat.
         await pane().keyboard.press(`${KEY}+b`);
         await row('Git').getByRole('button').first().click();
         await list().waitFor({ state: 'detached' });
         await pane().keyboard.type('nowhere');
         assert.deepEqual(await values(), ['by Enter', 'by mouse!']);
         // Closed without a choice, the keys go back. VI: Đóng mà không chọn thì bàn phím trở lại chỗ cũ.
         await box('Monthly report').click();
         for (const leave of [() => pane().keyboard.press('Escape'), () => pane().mouse.click(900, 400), () => pane().keyboard.press(`${KEY}+b`)]) {
            await pane().keyboard.press(`${KEY}+b`);
            await until('the keys in the list', () => list().evaluate((one) => one.contains(document.activeElement)));
            await leave();
            await list().waitFor({ state: 'detached' });
            await pane().keyboard.type('.');
         }
         assert.deepEqual(await values(), ['by Enter', 'by mouse!...']);
         await box('Monthly report').fill('');
         await button(/^List:/).click();
         await list().getByRole('button', { name: 'Pin beside the tiles' }).click();
      });

      await t.test('a narrow window folds the list away, and it comes back', async () => {
         await resize(600);
         await until('no list', async () => (await list().count()) === 0);
         await shot('narrow');
         await button(/^List:/).click();
         await list().waitFor();
         assert.equal(await pane().locator('[data-drawer]').count(), 1);
         await shot('narrow-list');
         await resize(1280);
         await until('the list beside the tiles', async () => (await list().count()) === 1 && (await pane().locator('[data-drawer]').count()) === 0);
      });

      await t.test('with too little room for three tiles beside it the list steps aside, and the top bar keeps what fits', async () => {
         await send('ai:usage', [usage(42)]);
         for (const [width, beside] of [[1100, false], [900, false], [700, false], [1280, true]]) {
            await resize(width);
            await until(`${width}: the list ${beside ? 'beside the tiles' : 'away'}`, async () => (await list().count()) === Number(beside));
            await settled();
            if (width >= 900) assert.ok((await tiles().count()) > 1, `${width}: the tiles are still there`);
            const last = await boxOf(button(/Files, search, Git/));
            assert.ok(last.x + last.width <= width - (process.platform === 'darwin' ? 0 : 146), `${width}: no button under the window's own`);
            assert.ok((await boxOf(pane().getByRole('tablist', { name: 'Desks' }))).width >= 96, `${width}: the desks can be read`);
         }
      });

      await t.test('the usual way to open an agent is first, the other comes out when it is typed', async () => {
         await openMenu(pane());
         await pane().keyboard.type('claude');
         await pane().locator('[role="option"][aria-selected="true"][aria-label="New Claude Code agent"]').waitFor();
         await pane().keyboard.press('Escape');
         await pane().getByRole('dialog').waitFor({ state: 'detached' });
         await openMenu(pane());
         await pane().keyboard.type('claude code in a terminal');
         await until('the entry', async () => /Claude Code in a terminal/i.test(await pane().getByRole('dialog').innerText()));
         await pane().keyboard.press('Escape');
      });
   } finally {
      await work.end();
   }
});

test('what an older version saved shows every tab: in the place of its group, or as the tiles were', async () => {
   work = await openWorkspaceApp({ make, env, tabs: [{ contentType: 'terminal', label: 'One' }, { contentType: 'git', label: 'Two' }, { contentType: 'processes', label: 'Three' }] });
   try {
      const { worktreeId } = work;
      const file = join(work.profile, 'ai-workspace.json');
      const kept = await until('the terminal saved as running', async () => {
         const saved = JSON.parse(await readFile(file, 'utf8'));
         return saved.session.ptyIdByTabId?.['tab-0'] && saved;
      });
      const ran = kept.session.ptyIdByTabId['tab-0'];
      const session = {
         ...kept.session, activeTabByWorktree: undefined,
         groupsByWorktree: { [worktreeId]: [{ id: 'g1', worktreeId, activeTabId: 'tab-0', tabOrder: ['tab-0', 'tab-1'] }, { id: 'g2', worktreeId, activeTabId: 'tab-2', tabOrder: ['tab-2'] }] },
         layoutByWorktree: { [worktreeId]: { type: 'split', direction: 'vertical', ratio: 0.5, first: { type: 'leaf', id: 'g1' }, second: { type: 'leaf', id: 'g2' } } },
         activeGroupIdByWorktree: { [worktreeId]: 'g2' },
      };
      const tiled = { [worktreeId]: { root: { type: 'leaf', id: 'tab-1' }, active: 'tab-1' } };
      for (const [name, value, own] of [
         ['had only groups', null],
         ['went back to the groups', { developer: false, tiles: tiled }],
         ['chose the groups', { developer: false, tiles: {}, chosen: true }],
         ['had tiles', { developer: true, tiles: tiled }, true],
      ]) {
         await saved(value);
         await work.reopen(() => writeFile(file, JSON.stringify({ ...kept, session })));
         await until(`${name}: the three tabs`, async () => (await list().locator('[data-tab-row]').count()) === 3);
         await until(`${name}: the tiles`, async () => (await tiles().count()) === (own ? 1 : 3));
         assert.equal(await front().getAttribute('data-tile'), own ? 'tab-1' : 'tab-2', name);
         assert.equal(await pane().locator('[data-shelved]').count(), own ? 2 : 0, name);
         // Whoever had no tiles is told once where the tabs went. VI: Người chưa từng có ô được báo một lần các tab đã đi đâu.
         const told = () => pane().getByText('Your tabs are now tiles on one screen');
         if (own) assert.equal(await told().count(), 0, name);
         if (own) continue;
         await told().waitFor();
         await settled();
         const [one, three] = await Promise.all(['tab-0', 'tab-2'].map((id) => boxOf(pane().locator(`[data-tile="${id}"]`))));
         assert.ok(three.y >= one.y + one.height, `${name}: the second group stays below the first`);
         await pane().locator('[data-tile="tab-0"] .xterm-screen').waitFor();
         if (value) continue;
         await work.reopen();
         await until('the tiles again', async () => (await tiles().count()) === 3);
         assert.equal(await told().count(), 0);
      }
      // The same terminal all along, and nothing of the groups is written again. VI: Vẫn là terminal đó, và không gì của nhóm được ghi lại.
      await row('One').getByRole('button').first().click();
      await until('the session as it is kept now', async () => {
         const { session } = JSON.parse(await readFile(file, 'utf8'));
         return session.activeTabByWorktree?.[worktreeId] === 'tab-0' && !('groupsByWorktree' in session) && session.ptyIdByTabId['tab-0'] === ran;
      });
      assert.deepEqual(Object.keys(await saved()).toSorted(), ['away', 'columns', 'layout', 'shownOn', 'tiles']);
   } finally {
      await work.end();
   }
});

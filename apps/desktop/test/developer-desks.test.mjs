// Beyond the tiles in sight, in the real app (DTD-2080): the marks beside a terminal's commands, the shelf that keeps a tile
// running, the state on each desk's tab, and the overview of every desk.
// VI: Ngoài các ô đang thấy, trong app thật (DTD-2080): dấu bên cạnh từng lệnh của terminal, khay giữ ô vẫn chạy, trạng thái trên
// VI: tab của mỗi bàn, và toàn cảnh mọi bàn.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { P, phone } from './phone.mjs';
import { callDaemon, pressTile, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const WINDOWS = process.platform === 'win32';
// Both keys the tiles use, and the app's own key. VI: Hai phím mà các ô dùng, và phím riêng của app.
const BOTH = process.platform === 'darwin' ? 'Meta+Alt' : 'Control+Alt';
const OWN = process.platform === 'darwin' ? 'Meta' : 'Control';
let work, pane;
const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const kinds = () => pane.locator('[data-tile]:visible').evaluateAll((all) => all.map((one) => one.dataset.tabKind ?? '').sort().join());
const shelf = () => pane.locator('[data-shelf]:visible [data-shelved]');
const overview = () => pane.locator('[data-overview]');
const screen = async () => (await tile('terminal').locator('.xterm-rows').innerText()).replaceAll('\n', '');
const mark = (state) => tile('terminal').locator(`.command-mark[data-command="${state}"]`);
const type = async (line) => {
   await tile('terminal').locator('.xterm-screen').click();
   await pane.keyboard.type(line);
   await pane.keyboard.press('Enter');
};
const script = (name) => `node "${join(work.folder, name).replaceAll('\\', '/')}"`;
// The newest number in sight. VI: Số mới nhất đang thấy.
const counted = async () => Math.max(0, ...[...(await screen()).matchAll(/count (\d+)/g)].map(([, number]) => Number(number)));
const clipboard = () => work.app.evaluate(({ clipboard }) => clipboard.readText());
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane.waitForTimeout(700);
   await work.shot(`desks-${name}-light`);
   await work.theme('dark');
   await pane.waitForTimeout(500);
   await work.shot(`desks-${name}-dark`);
   await work.theme('light');
   await pane.waitForTimeout(300);
};

before(async () => {
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'terminal', label: 'Terminal' }, { contentType: 'git', label: 'Git' }, { contentType: 'processes', label: 'Processes' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'the first project');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await writeFile(join(work.folder, 'fails.mjs'), "console.log('one line that is quite long, '.repeat(9) + 'the end');\nconsole.log('xin chào');\nprocess.exit(3);\n");
   await writeFile(join(work.folder, 'counts.mjs'), "let count = 0;\nsetInterval(() => console.log('count ' + ++count), 5);\n");
   await writeFile(join(work.folder, 'many.mjs'), "for (let row = 1; row <= 300; row++) console.log('row ' + row);\nconsole.log('all rows');\n");
   await writeFile(join(work.folder, 'state.mjs'), "process.stdout.write('\\x1b]7501;state=' + process.argv[2] + '\\x07');\nsetInterval(() => {}, 1000);\n");
   const second = join(work.folder, 'second');
   await mkdir(second);
   execFileSync('git', ['init', '-q', '-b', 'main', second]);
});
after(() => work?.end());

test('each command has a mark for how it ended, and its output can be copied whole', async () => {
   await until('the three tiles', async () => (await kinds()) === 'git,processes,terminal');
   await until('the shell', async () => /checkout/.test(await screen()));
   await type('echo fine');
   await until('a mark for the one that worked', async () => (await mark('done').count()) === 1);
   await type(script('fails.mjs'));
   await until('a mark for the one that failed', async () => (await mark('failed').count()) === 1);
   assert.equal(await mark('failed').getAttribute('data-words').then((words) => words === '' || words.startsWith('3')), true);
   // Enter alone is no command. VI: Chỉ bấm Enter thì không phải lệnh.
   await pane.keyboard.press('Enter');
   await pane.waitForTimeout(500);
   assert.equal(await tile('terminal').locator('.command-mark').count(), 2);
   // Pointed at, it offers its output. VI: Trỏ vào thì có nút chép kết quả.
   await tile('terminal').locator('.xterm-rows').getByText('xin chào').first().hover({ force: true });
   const tools = tile('terminal').locator('[data-command-tools]');
   await tools.getByText('exit 3').waitFor();
   await shot('commands');
   await tile('git').hover();
   // The real pointer of a computer can tell the window that it left, which takes the buttons away: point again.
   // VI: Con trỏ thật của máy có thể báo cho cửa sổ là nó đã rời đi, và các nút biến mất: trỏ lại lần nữa.
   await until('copied', async () => {
      await tile('terminal').locator('.xterm-rows').getByText('xin chào').first().hover({ force: true });
      return tools.getByRole('button', { name: 'Copy the command’s output' }).click({ timeout: 2_000 }).then(() => true, () => false);
   });
   await until('the output, whole', async () => (await clipboard()).replaceAll('\r', '') === `${'one line that is quite long, '.repeat(9)}the end\nxin chào`);
});

test('the arrows go from command to command, and the palette copies the last one', async () => {
   await tile('terminal').locator('.xterm-screen').click();
   await pane.keyboard.press(`${OWN}+Shift+ArrowUp`);
   const tools = tile('terminal').locator('[data-command-tools]');
   await tools.getByText('exit 3').waitFor();
   await pane.keyboard.press(`${OWN}+Shift+ArrowUp`);
   await tools.getByText('ok', { exact: false }).waitFor();
   await type('echo again');
   await until('its mark', async () => (await mark('done').count()) === 2);
   assert.equal(await tools.count(), 0);
   await pane.keyboard.press(WINDOWS ? 'Control+Shift+K' : 'Meta+K');
   await pane.getByRole('combobox').fill('copy the last');
   await pane.keyboard.press('Enter');
   await until('the copy', async () => (await clipboard()) === 'again');
});

test('a tile put on the shelf keeps running, says what it runs, and comes back as it was', async () => {
   await type(script('counts.mjs'));
   await until('it counts', async () => (await counted()) > 0);
   const before = await counted();
   await pressTile(tile('terminal'), /Put on the shelf/);
   await until('two tiles', async () => (await kinds()) === 'git,processes');
   await until('the command on the shelf', async () => (await shelf().count()) === 1 && /counts\.mjs/.test(await shelf().innerText()));
   assert.equal(await shelf().getAttribute('data-state'), 'working');
   await shot('shelf');
   await pane.waitForTimeout(1000);
   await shelf().getByRole('button', { name: /counts\.mjs/ }).click();
   await until('the terminal again', async () => (await kinds()) === 'git,processes,terminal');
   // Busy as it comes back, it still shows its newest line, not its first. VI: Đang bận lúc trở lại, nó vẫn hiện dòng mới nhất chứ không phải dòng đầu.
   await until('it went on', async () => (await counted()) > before);
   const back = await counted();
   await until('it goes on', async () => (await counted()) > back);
   assert.equal(await shelf().count(), 0);
   await pane.keyboard.press('Control+C');
   await until('it stopped', async () => (await tile('terminal').locator('.command-mark').count()) >= 1 && !/count \d+$/.test(await screen()));
});

test('the last tile can go too, and what is on the shelf stays there after a restart', async () => {
   for (const left of ['git,processes', 'processes', '']) {
      await pane.waitForTimeout(200);
      if (left !== 'git,processes') await pane.locator(`[data-tile][data-tab-kind="${left ? 'git' : 'processes'}"]:visible`).click({ position: { x: 8, y: 60 } });
      else await tile('terminal').locator('.xterm-screen').click();
      await pane.keyboard.press(`${BOTH}+s`);
      await until(`the tiles left: ${left || 'an empty one'}`, async () => (await kinds()) === left);
   }
   assert.equal(await shelf().count(), 3);
   await work.reopen();
   pane = work.pane;
   await until('the shelf', async () => (await shelf().count()) === 3);
   assert.equal(await kinds(), '');
   await shelf().filter({ hasText: 'Git' }).getByRole('button').first().click();
   await until('Git in the empty tile', async () => (await kinds()) === 'git' && (await shelf().count()) === 2);
   await shelf().filter({ hasText: 'Processes' }).getByRole('button').first().click();
   await shelf().getByRole('button').first().click();
   await until('all three', async () => (await kinds()) === 'git,processes,terminal');
});

// What a phone's size was printed for is read again at that size, while the tile is not in sight yet: xterm took the lower screen for the
// person having scrolled up, and stayed at the top (DTD-2188).
// VI: Phần in cho cỡ của điện thoại được đọc lại ở cỡ đó, khi ô còn chưa hiện: xterm tưởng màn hình thấp hơn là do người dùng cuộn lên, và
// VI: đứng lại ở đầu (DTD-2188).
test('a terminal that a phone had is at its end after a restart, and one scrolled up stays there', async () => {
   const offer = P.decodeOffer((await callDaemon(work.profile, work.app, 'mobile.offer')).url);
   const mine = await phone(new URL(offer.endpoints[0]).port, offer);
   const { ptyId } = (await mine.call('mobile.overview')).flatMap(({ tabs }) => tabs).find(({ kind }) => kind === 'terminal');
   assert.equal(await mine.call('mobile.fitTerminal', ptyId, 44, 21), true);
   await tile('terminal').locator('[data-on-phone]').waitFor();
   await mine.call('pty.write', ptyId, `${script('many.mjs')}\r`);
   await until('every row', async () => (await mine.call('pty.history', ptyId)).replay.includes('\nall rows'));
   await mine.call('mobile.fitTerminal', ptyId);
   await tile('terminal').locator('[data-on-phone]').waitFor({ state: 'detached' });
   mine.socket.close();
   await pressTile(tile('terminal'), /Put on the shelf/);
   await until('the terminal on the shelf', async () => (await shelf().count()) === 1);
   await work.reopen();
   pane = work.pane;
   const out = async () => {
      await until('the shelf', async () => (await shelf().count()) === 1);
      await shelf().getByRole('button').first().click();
      await tile('terminal').waitFor();
   };
   // Long enough for what it printed to be read before it is seen. VI: Đủ lâu để phần đã in được đọc xong trước khi ô hiện ra.
   await pane.waitForTimeout(3000);
   await out();
   // xterm draws the cursor only where its row is in view, and that is the row of the prompt. VI: xterm chỉ vẽ con trỏ khi hàng của nó nằm trong tầm nhìn, và đó là hàng của dấu nhắc.
   const cursor = () => tile('terminal').locator('.xterm-rows .xterm-cursor').count();
   await until('its prompt', async () => (await cursor()) === 1, 10_000).catch(async () => assert.fail(await screen()));
   await tile('terminal').locator('.xterm-screen').hover();
   await until('further up', async () => (await pane.mouse.wheel(0, -999), (await cursor()) === 0));
   await pane.waitForTimeout(300);
   const there = await screen();
   await pressTile(tile('terminal'), /Put on the shelf/);
   await out();
   await pane.waitForTimeout(700);
   assert.equal(await screen(), there, 'it is where the person left it');
   await tile('terminal').locator('.xterm-screen').click();
   await pane.keyboard.press('Enter');
});

test('a desk’s tab says what its agent does, and the overview leads to any tile of any desk', async () => {
   await until('the shell', async () => /checkout/.test(await screen()));
   await type(`${script('state.mjs')} working`);
   const tab = pane.locator('[data-worktree-tab]', { hasText: 'Checkout' });
   await tab.locator('[data-desk-state="working"]').waitFor();
   await pane.locator('[data-desk-tab]').click();
   await pane.locator('[data-tile]:visible').first().waitFor();
   await pane.keyboard.press(`${BOTH}+t`);
   await until('a terminal on the shared desk', async () => (await kinds()) === 'terminal' && /[>$%#]\s*$/.test(await screen()));
   await pane.keyboard.press(`${OWN}+Shift+O`);
   await overview().waitFor();
   assert.equal(await overview().locator('[data-desk]').count(), 2);
   const first = overview().locator('[data-desk]', { hasText: 'Checkout' });
   await until('its three tiles in small', async () => (await first.locator('[data-small]').count()) === 3);
   // The small tile shows the pane itself. VI: Ô thu nhỏ hiện chính pane đó.
   await until('the commit in small', async () => /the first project/.test(await first.locator('[data-small]').filter({ hasText: 'Git' }).textContent()));
   await shot('overview');
   // Escape changes nothing. VI: Escape không đổi gì.
   await pane.keyboard.press('Escape');
   await overview().waitFor({ state: 'detached' });
   assert.equal(await kinds(), 'terminal');
   await pane.keyboard.press(`${OWN}+Shift+O`);
   // By keyboard, from the desk one is at. VI: Bằng bàn phím, từ bàn đang đứng.
   assert.equal(await pane.evaluate(() => document.activeElement.closest('[data-desk]').dataset.desk), 'desk');
   await pane.keyboard.press('ArrowDown');
   assert.equal(await pane.evaluate(() => !!document.activeElement.dataset.small), true);
   await first.locator('[data-small]').filter({ hasText: 'Git' }).last().click();
   await overview().waitFor({ state: 'detached' });
   await until('the first desk with Git in front', async () => (await kinds()) === 'git,processes,terminal' && (await pane.locator('[data-tile][data-front]:visible').getAttribute('data-tab-kind')) === 'git');
});

test('a terminal printing on another desk shows nothing over this one', async () => {
   await tile('terminal').locator('.xterm-screen').click();
   // Stopped while it said it works: its desk no longer says so. VI: Bị dừng lúc đang báo là làm việc: bàn của nó không còn báo thế.
   await pane.keyboard.press('Control+c');
   await pane.locator('[data-worktree-tab]', { hasText: 'Checkout' }).locator('[data-desk-state="working"]').waitFor({ state: 'detached' });
   await type(script('counts.mjs'));
   await until('it prints', async () => (await counted()) > 200);
   await pane.locator('[data-desk-tab]').click();
   const busy = pane.locator('.xterm', { hasText: 'count' });
   await until('it goes on out of sight', async () => {
      const once = await busy.textContent();
      await pane.waitForTimeout(200);
      return once !== (await busy.textContent());
   });
   // Its scrollbar comes and goes with what it prints, so it is looked at for a while. VI: Thanh cuộn hiện rồi ẩn theo những gì terminal in, nên phải nhìn một lúc.
   const seen = await busy.evaluate(async (node) => {
      const shown = new Set();
      for (let frame = 0; frame < 90; frame++) {
         await new Promise(requestAnimationFrame);
         for (const one of [node, ...node.querySelectorAll('*')]) if (getComputedStyle(one).visibility === 'visible') shown.add(one.className);
      }
      return [...shown];
   });
   assert.deepEqual(seen, []);
   await pane.locator('[data-worktree-tab]', { hasText: 'Checkout' }).click();
   await tile('terminal').locator('.xterm-screen').click();
   await pane.keyboard.press('Control+C');
   // What is typed before the shell reads again is lost. VI: Chữ gõ trước khi shell đọc lại thì mất.
   await until('the prompt', async () => /checkout\s?[>%$#]\s*$/.test(await screen()));
});

test('a chat or terminal opened from elsewhere waits on the shelf, and the typing goes on where it was', async () => {
   await tile('terminal').locator('.xterm-screen').click();
   await pane.keyboard.type('echo be');
   const before = await kinds();
   // As the phone or a coordinator does. VI: Như điện thoại hoặc coordinator vẫn làm.
   await work.app.evaluate(({ webContents }, open) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('ai:orch:open', open), { worktreeId: work.worktreeId, chatId: '60000000-0000-4000-8000-000000000001', agent: 'claude' });
   await until('it is on the shelf', async () => (await shelf().count()) === 1);
   await pane.keyboard.type('fore-and-after');
   await pane.keyboard.press('Enter');
   await until('one command', async () => (await screen()).split('before-and-after').length >= 3);
   assert.equal(await kinds(), before);
   // Its close button comes when it is pointed at. VI: Nút đóng của thẻ hiện khi được trỏ vào.
   await shelf().hover();
   await shelf().getByRole('button', { name: /^Close/ }).click();
   await until('gone', async () => (await shelf().count()) === 0);
});

test('the palette splits the tile in front', async () => {
   const count = await pane.locator('[data-tile]:visible').count();
   await tile('git').click({ position: { x: 8, y: 60 } });
   await pane.keyboard.press(`${OWN}+k`);
   await pane.getByRole('combobox', { name: 'Command palette' }).fill('split');
   await pane.getByRole('option', { name: 'Split the tile down' }).waitFor();
   await pane.getByRole('option', { name: 'Split the tile to the right' }).click();
   await until('one more', async () => (await pane.locator('[data-tile]:visible').count()) === count + 1);
   await pressTile(pane.locator('[data-tile][data-front]:visible'), 'Close tile');
   await until('as before', async () => (await pane.locator('[data-tile]:visible').count()) === count);
});

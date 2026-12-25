// Bots end to end with the fake Claude Code, which drives the real `flowie` CLI: a bot made from the
// sidebar greets its owner in its Home Chat with its folder written; an item set to Needs you shows in
// the bot's Home column and in Activity, and the owner's answer reaches the bot; an automation made by
// the bot runs from the Automations page and on its schedule; Look around fills Suggestions while every
// command that writes is refused, and Start sends the suggestion to the Home Chat; Tidy memory
// writes a checked MEMORY.md that Undo puts back.
// VI: Bot từ đầu tới cuối với Claude Code giả, vốn chạy CLI `flowie` thật: bot tạo từ sidebar chào chủ trong
// VI: Home Chat và thư mục của nó được ghi; item đặt Needs you hiện ở cột Home của bot và trong Activity, câu trả
// VI: lời của chủ tới được bot; automation do bot tạo chạy từ trang Automations và theo lịch; Look around điền
// VI: Suggestions trong khi mọi lệnh ghi bị từ chối, và Start gửi gợi ý vào Home Chat; Tidy memory
// VI: ghi MEMORY.md đã kiểm, và Undo trả lại như cũ.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { endApp } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { callDaemon, openColumn, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: FAKE,
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
         FLOWIE_MOBILE_PORT: String(PORT),
         FLOWIE_BOTS_DIR: join(home, 'bots'),
         FLOWIE_BOT_TICK_MS: '1000',
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   // The corner card of a waiting bot can lie over what a test presses in a small window: put it off, as a person would.
   // The click is sent to the button itself, as a dialog may have opened over the card meanwhile.
   // VI: Thẻ ở góc của bot đang chờ có thể đè lên chỗ test cần bấm khi cửa sổ nhỏ: để sau, như người dùng sẽ làm.
   // VI: Cú bấm gửi thẳng tới nút, vì trong lúc đó có thể đã có hộp thoại mở đè lên thẻ.
   const card = pane.locator('[data-reply-card]:not([inert])');
   await pane.addLocatorHandler(card, () => card.getByRole('button', { name: 'Hide card' }).dispatchEvent('click'), { noWaitAfter: true });
   await pane.waitForURL('**/ai.html');
   await pane.waitForLoadState('domcontentloaded');
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
   // The size of the window on GitHub's Windows machines, so a full Home column scrolls here as it does there.
   // VI: Cỡ cửa sổ trên máy Windows của GitHub, để cột Home đầy cũng cuộn ở đây như ở đó.
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().forEach((window) => window.setContentSize(1700, 900)));
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
}

async function quit() {
   // "Stop all and quit": these tests want every session to end with the app.
   // VI: "Dừng hết và thoát": các test này muốn mọi phiên kết thúc cùng app.
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

const chat = () => pane.locator('[data-chat]').first();
// Worker chats stay mounted in their worktrees, so the box to type in is the visible one.
// VI: Chat của worker vẫn được gắn trong worktree của chúng, nên ô nhập cần dùng là ô đang hiện.
// Bots opened one after another stand side by side; what is said here goes to the one in front.
// VI: Các bot mở lần lượt nằm cạnh nhau; những gì nói ở đây là với bot ở trước.
const front = () => pane.locator('[data-tile][data-front]:visible');
const input = () => front().locator('[data-chat-input]:visible').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

before(async () => {
   PORT = await freePort();
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-bots-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   if (process.platform === 'win32') {
      await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
   } else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   const origin = join(home, 'origin');
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   git(
      origin,
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@e.com',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'first'
   );
   const repository = join(home, 'acme-web');
   git(home, 'clone', '-q', origin, repository);
   git(repository, 'config', 'user.name', 'Tu Pham');
   profile = join(home, 'profile');
   await mkdir(profile);
   // The workspaces folder exists, as one chosen in Settings would. VI: Thư mục workspaces có sẵn, như thư mục chọn trong Settings.
   await mkdir(join(home, 'workspaces'), { recursive: true });
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({
         schemaVersion: 1,
         repos: [
            {
               id: 'acme',
               path: repository.replaceAll('\\', '/'),
               displayName: 'acme-web',
               badgeColor: '#3b82f6',
               addedAt: 1,
               kind: 'git',
            },
         ],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');
});

after(() => endApp({ profile, running, server, folder: home }));

// Calls the daemon as the app does, to turn mobile on and make pairing codes.
// VI: Gọi daemon như app, để bật mobile và tạo mã ghép đôi.
const daemonCall = (method, ...args) => callDaemon(profile, app, method, ...args);


const botHome = () => join(home, 'bots', 'nunu');
// Removes bots behind the app's back, then closes the tiles they had. VI: Gỡ bot mà không qua app, rồi đóng các ô của chúng.
const removeBots = async (ids) => {
   for (const id of ids) await daemonCall('bots.remove', id);
   const dead = pane.locator('[data-tile]:visible', { hasText: 'There is no such bot.' });
   for (let left = await dead.waitFor({ timeout: 2000 }).then(() => dead.count(), () => dead.count()); left; left = await dead.count()) {
      // The real pointer of the computer can take the hover away between the two. VI: Con trỏ thật của máy có thể làm mất hover giữa hai bước.
      await until('a dead tile closed', async () => {
         await dead.first().hover();
         return dead.first().getByRole('button', { name: 'Close tile' }).click({ timeout: 2000 }).then(() => true, () => false);
      });
   }
};
const homeColumn = () => front().locator('[data-bot-home]');
const shownChat = () => front().locator('[data-chat]:visible').first();
const today = () => {
   const now = new Date();
   return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

test('a bot made from the sidebar greets its owner in its Home Chat, with its folder written', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   // New bot ▸ Start from scratch, as in Orca. VI: New bot ▸ Start from scratch, như Orca.
   await pane.locator('[data-bots] button[aria-label="New bot or group"]').click();
   // The submenu is opened and chosen from with the keyboard: on a runner the real pointer sits outside the window, so a mouse
   // event into the menu is followed by a mouse-leave that closes it. VI: Mở và chọn submenu bằng bàn phím: trên runner con trỏ thật nằm ngoài cửa sổ, nên chuột vào menu bị theo sau bởi mouse-leave làm menu đóng.
   await pane.getByRole('button', { name: 'New bot', exact: true }).press('Enter');
   await pane.getByRole('button', { name: 'Start from scratch' }).press('Enter');
   const dialog = pane.locator('[data-new-bot]');
   await dialog.getByLabel('Name').fill('Nunu');
   await dialog.getByLabel('Identity').fill('Keeps the dev server and its tasks in order.');
   // A mascot on pink. VI: Mascot trên nền hồng.
   await dialog.getByRole('button', { name: 'Change picture' }).click();
   await pane.getByRole('button', { name: 'Next picture' }).click();
   await pane.getByRole('button', { name: 'Pink', exact: true }).click();
   // Sonnet at low effort with Full access, from Orca's agent picker, which lists the models Claude Code
   // reports, with their versions, as the chat's model menu does.
   // VI: Sonnet với effort thấp và Full access, từ bộ chọn agent kiểu Orca, liệt kê model Claude Code báo kèm
   // VI: phiên bản, như menu model của chat.
   await dialog.locator('[data-agent-picker]').click();
   await pane.locator('[data-model="claude:sonnet"]').getByText('Sonnet 5.5').click();
   await pane.locator('[data-agent-menu]').getByRole('button', { name: 'Low', exact: true }).click();
   await pane.locator('[data-agent-menu]').getByRole('button', { name: 'Full access' }).click();
   await dialog.getByLabel('Name').press('Control+Enter');
   await pane.locator('[data-bot="Nunu"]').waitFor();
   const [made] = await daemonCall('bots.list');
   assert.equal(made.picture.color, '#f3d1dc');
   assert.ok(Number.isInteger(made.picture.mascot));
   assert.equal(made.model, 'sonnet');
   assert.equal(made.effort, 'low');
   assert.equal(made.permissionMode, 'bypassPermissions');
   await pane.locator('[data-bot-row="Nunu"] [data-bot-picture]').waitFor();
   await shownChat().getByText('Hi! What should I start on?').waitFor();
   // The bot's chat shows the permissions it was made with. VI: Chat của bot hiện đúng quyền lúc tạo bot.
   await shownChat().getByRole('button', { name: 'Full access' }).waitFor();
   assert.match(await readFile(join(botHome(), 'SOUL.md'), 'utf8'), /Keeps the dev server/);
   assert.match(await readFile(join(botHome(), 'MEMORY.md'), 'utf8'), /^# Memory/);
   assert.match(await readFile(join(botHome(), 'AGENTS.md'), 'utf8'), /You are Nunu, a bot that runs in Flowie/);
   assert.equal(await readFile(join(botHome(), 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /bot-prompt appended/);
   // The first turn already ran with the bot's model and effort. VI: Lượt đầu đã chạy với model và effort của bot.
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /"--effort=low","--model=sonnet"/);
   await pane.locator('[data-bot-row="Nunu"]').getByText(/Hi! What should I start on\?/).waitFor();
   // The column starts closed; its button and Ctrl+L show and hide it.
   // VI: Cột lúc đầu đóng; nút của nó và Ctrl+L hiện và ẩn cột.
   assert.equal(await homeColumn().count(), 0);
   await openColumn(pane);
   await homeColumn().getByText('Nothing needs you').waitFor();
   await pane.keyboard.press('Control+l');
   await homeColumn().waitFor({ state: 'detached' });
   await pane.keyboard.press('Control+l');
   await homeColumn().getByText('Nothing needs you').waitFor();
   // The greeting turn opens with Nunu's own mascot, shown as done now that the turn has ended (DTD-1733).
   // VI: Lượt chào mở đầu bằng đúng mascot của Nunu, hiện trạng thái xong vì lượt đã kết thúc (DTD-1733).
   const head = shownChat().locator('[data-turn-picture] [data-bot-picture]').first();
   await head.waitFor();
   assert.equal(await head.getAttribute('data-bot-picture'), String(made.picture.mascot));
   await shownChat().locator('[data-turn-picture] [data-bot-picture][data-mood="done"]').first().waitFor();
   assert.match(await head.getAttribute('aria-label'), /^Nunu/);
});

test('an item the bot sets to Needs you shows in its Home column and Activity, and the answer reaches it', async () => {
   await send('track the deploy');
   await shownChat().getByText('Tracked as #1.').waitFor();
   // One line with a count on the Home tab; the row opens its question below it (DTD-1776).
   // VI: Một dòng, kèm số trên tab Home; bấm dòng thì bung câu hỏi bên dưới (DTD-1776).
   const card = homeColumn().locator('[data-needs-you="1"]');
   await homeColumn().locator('[data-home-badge]').getByText('1', { exact: true }).waitFor();
   await homeColumn().getByText('1 needs you').waitFor();
   assert.equal(await card.getByText('Deploy now?').count(), 0);
   await card.locator('button[aria-expanded]').click();
   await card.getByText('Deploy now?').waitFor();
   // A half-written answer survives a look at the Connectors and Chats tabs, reached with the arrow keys.
   // VI: Câu trả lời viết dở còn nguyên sau khi xem tab Connectors và Chats, chuyển bằng phím mũi tên.
   await card.getByPlaceholder('Answer…').fill('after lunch');
   const homeTab = homeColumn().getByRole('tab', { name: /^Home/ });
   const chatsTab = homeColumn().getByRole('tab', { name: 'Chats' });
   await homeTab.focus();
   await pane.keyboard.press('ArrowRight');
   await homeColumn().getByRole('tabpanel', { name: 'Connectors' }).getByText('Reach Nunu in Slack, GitHub and Linear.', { exact: false }).waitFor();
   await homeColumn().getByRole('button', { name: 'Add a connector' }).click();
   await homeColumn().getByText('Connectors are coming soon.').waitFor();
   await homeColumn().getByRole('tab', { name: 'Connectors' }).focus();
   await pane.keyboard.press('ArrowRight');
   assert.equal(await chatsTab.getAttribute('aria-selected'), 'true');
   await homeColumn().getByRole('tabpanel', { name: 'Chats' }).locator('[data-home-chat="Home Chat"]').waitFor();
   await chatsTab.focus();
   await pane.keyboard.press('ArrowLeft');
   await pane.keyboard.press('ArrowLeft');
   assert.equal(await homeTab.getAttribute('aria-selected'), 'true');
   assert.equal(await homeTab.evaluate((tab) => tab === document.activeElement), true);
   assert.equal(await card.getByPlaceholder('Answer…').inputValue(), 'after lunch');
   await pane.locator('[data-bot-row="Nunu"]').getByText(/1 needs you/).waitFor();
   await pane.getByRole('button', { name: /^Activity/ }).click();
   await pane.getByText('Nunu · Waiting for your answer').waitFor();
   await pane.getByText('Nunu · Waiting for your answer').click();
   await pane.locator('[data-bot="Nunu"]').waitFor();
   // The opened answer stays open across the Activity panel. VI: Phần trả lời đã bung vẫn mở sau khi qua Activity.
   await homeColumn().locator('[data-needs-you="1"] button[aria-expanded="true"]').waitFor();
   await homeColumn().locator('[data-needs-you="1"]').getByRole('button', { name: 'Yes' }).click();
   await shownChat().getByText('Thanks, got "Yes".').waitFor();
   await homeColumn().locator('[data-item="1"][data-status="working"]').waitFor();
   await homeColumn().locator('[data-home-badge]').waitFor({ state: 'detached' });
});

test('each item in the Home column opens its detail, and a waiting item says what it waits for in another colour than Needs you', async () => {
   await send('track the build');
   await shownChat().getByText('Tracked the build.').waitFor();
   const row = homeColumn().locator('[data-item="2"]');
   await row.locator('[data-waiting-on]').getByText(/PR https:\/\/example.com\/pull\/7 to be merged/).waitFor();
   // Blue, not the orange of Needs you. VI: Xanh, không phải cam của Cần bạn.
   await row.locator('span.bg-unread').waitFor();
   await row.click();
   const detail = pane.locator('[data-item-detail="2"]');
   await detail.getByRole('heading', { name: 'Ship the build to the review server and tell the team' }).waitFor();
   await detail.getByText('Build v2 and push it.').waitFor();
   await detail.getByText('The build runs on review').waitFor();
   await detail.getByRole('link', { name: 'https://example.com/pull/7' }).first().waitFor();
   await detail.getByText('Opened', { exact: false }).waitFor();
   await pane.keyboard.press('Escape');
   await detail.waitFor({ state: 'detached' });
   // Items of every other status open too, inline in the Home tab with "← Home" (DTD-1793).
   // VI: Việc ở trạng thái khác cũng mở được, ngay trong tab Home với "← Home" (DTD-1793).
   await send('report on the deploy');
   await shownChat().getByText('Reported.').waitFor();
   await homeColumn().locator('[data-item="1"]').click();
   const first = homeColumn().locator('[data-item-detail="1"]');
   await first.getByRole('heading', { name: '#1 Deploy dev to 90.53' }).waitFor();
   // The status menu moves the item at once, and the move is kept as the owner's note.
   // VI: Menu trạng thái đổi item ngay, và việc đổi được giữ thành ghi chú của chủ.
   await first.locator('[data-item-status="working"]').click();
   await pane.getByRole('button', { name: 'Waiting', exact: true }).click();
   await first.locator('[data-item-status="waiting"]').waitFor();
   await first.locator('[data-item-entry="owner"]').getByText('Moved to Waiting.').waitFor();
   await first.locator('[data-item-status="waiting"]').click();
   await pane.getByRole('button', { name: 'In progress', exact: true }).click();
   await first.locator('[data-item-status="working"]').waitFor();
   // A long card folds under Show more, and a file in the bot's home opens beside the chats.
   // VI: Thẻ dài gập dưới Show more và file trong nhà bot mở cạnh các chat.
   const report = first.locator('[data-item-entry="bot"]', { hasText: 'Line 1 of the deploy report.' });
   await report.getByRole('button', { name: 'Show more' }).click();
   const files = pane.locator('[data-bot="Nunu"] [data-tab-kind="file"]');
   // A relative path, an absolute path and a file: URL to the same file each open it, once.
   // VI: Đường dẫn tương đối, tuyệt đối và URL file: tới cùng file đều mở được nó, một lần.
   for (const name of ['SOUL.md', 'by path', 'by URL']) {
      await report.getByRole('link', { name, exact: true }).click();
      await files.getByText('SOUL.md').waitFor();
      assert.equal(await files.count(), 1, name);
      await files.getByRole('button', { name: 'Close file' }).click();
      await files.first().waitFor({ state: 'detached' });
   }
   await first.locator('[data-item-back]').click();
   await first.waitFor({ state: 'detached' });
   // A finished item moves to Closed with a green check and still opens; Filter hides Closed (DTD-1776).
   // VI: Việc xong chuyển sang Đã đóng với dấu tick xanh và vẫn mở được; Lọc ẩn nhóm Đã đóng (DTD-1776).
   await send('finish the build');
   await shownChat().getByText('Build finished.').waitFor();
   const closed = homeColumn().locator('[data-item="2"][data-item-closed]');
   await closed.locator('svg.text-agent-done').waitFor();
   await closed.click();
   await pane.locator('[data-item-detail="2"]').getByText('Shipped.').first().waitFor();
   await pane.keyboard.press('Escape');
   await pane.locator('[data-item-detail="2"]').waitFor({ state: 'detached' });
   await homeColumn().getByRole('button', { name: 'Filter' }).click();
   await pane.getByLabel('Show closed').uncheck();
   await closed.waitFor({ state: 'detached' });
   await pane.getByLabel('Show closed').check();
   await closed.waitFor();
   await pane.keyboard.press('Escape');
});

test('an item with several questions takes one explicit outcome each (option, Other, Skip) and sends them in one message', async () => {
   await send('ask three questions');
   await shownChat().getByText('Asked #3.').waitFor();
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /questions-bad .*question 1 must be a string or an object/);
   const row = homeColumn().locator('[data-needs-you="3"]');
   await row.locator('button[aria-expanded]').click();
   // The list row shows the first open question, as the phone does. VI: Dòng trong danh sách hiện câu đang mở đầu tiên, như điện thoại.
   await row.getByText('Close the stale tasks?').waitFor();
   await row.locator('[data-item-open]').click();
   const detail = homeColumn().locator('[data-item-detail="3"]');
   const card = detail.locator('[data-item-question]');
   await card.locator('[data-answered]').getByText('0 of 3 answered').waitFor();
   await card.locator('[data-question-open="1"] [data-option="1"]').getByLabel('Recommended').waitFor();
   // The reply box follows the open question; its pager walks the questions.
   // VI: Ô trả lời theo câu đang mở; bộ chuyển đi qua các câu.
   await detail.locator('[data-replying-to]').getByText('Replying to: Close the stale tasks?').waitFor();
   await detail.locator('[data-question-pager]').getByText('1 / 3').waitFor();
   await detail.getByRole('button', { name: 'Next question' }).click();
   await detail.locator('[data-replying-to]').getByText('Replying to: Which project first?').waitFor();
   await detail.getByRole('button', { name: 'Previous question' }).click();
   // An option, the owner's own words through Other, and "1" in the reply box; Send waits until all three are decided.
   // VI: Một lựa chọn, lời riêng qua Other, và "1" trong ô trả lời; Send chờ tới khi cả ba câu đã quyết định.
   const sendButton = card.getByRole('button', { name: 'Send' });
   await card.locator('[data-question-open="1"] [data-option="1"]').click();
   await card.locator('[data-question-line="1"]').getByText('Yes, close them').waitFor();
   await card.getByText('1 of 3 answered').waitFor();
   assert.equal(await sendButton.isDisabled(), true);
   await card.locator('[data-question-open="2"] [data-option="other"]').click();
   await card.getByLabel('Other').fill('Both, AI Platform first');
   await card.getByLabel('Other').press('Enter');
   assert.equal(await sendButton.isDisabled(), true);
   await detail.locator('[data-replying-to]').getByText('Replying to: Tell the team?').waitFor();
   await detail.getByPlaceholder('Reply or pick an option').fill('1');
   await detail.getByRole('button', { name: 'Send reply' }).click();
   await card.locator('[data-question-line="3"]').getByText('Yes').waitFor();
   await card.getByText('3 of 3 answered').waitFor();
   // Reopened and skipped, question 1 keeps only the skip. VI: Mở lại và bỏ qua, câu 1 chỉ giữ lượt bỏ qua.
   await card.locator('[data-question-line="1"]').click();
   await card.locator('[data-question-open="1"]').getByRole('button', { name: 'Skip' }).click();
   await card.locator('[data-question-line="1"]').getByText('Skipped').waitFor();
   // × turns the reply box into a comment on the item: it answers nothing and the picks stay.
   // VI: × biến ô trả lời thành ghi chú trên item: không trả lời câu nào và các lựa chọn vẫn còn.
   await card.locator('[data-question-line="2"]').click();
   await detail.getByRole('button', { name: 'Stop replying to this question' }).click();
   await detail.getByPlaceholder('Reply or pick an option').fill('Looking at it now');
   await detail.getByPlaceholder('Reply or pick an option').press('Enter');
   await detail.locator('[data-item-entry="owner"]').getByText('Looking at it now').waitFor();
   await card.getByText('3 of 3 answered').waitFor();
   assert.equal(await detail.locator('[data-item-status="needs_you"]').count(), 1);
   // Sent once, even when clicked twice. VI: Gửi một lần, kể cả khi bấm hai lần.
   await sendButton.dblclick();
   await detail.locator('[data-item-status="working"]').waitFor();
   await until('the bot heard every answer', async () => /answered #3 /.test(await readFile(join(home, 'fake.log'), 'utf8')));
   const log = await readFile(join(home, 'fake.log'), 'utf8');
   assert.equal(log.match(/answered #3 /g).length, 1);
   const heard = JSON.parse(JSON.parse(/answered #3 (.*)/.exec(log)[1]));
   assert.deepEqual(heard, { 1: { skipped: true }, 2: { answer: 'Both, AI Platform first' }, 3: { answer: 'Yes' } });
   await detail.locator('[data-item-back]').click();
});

test('an automation the bot made runs from the Automations page and on its schedule', async () => {
   await send('schedule the report');
   await shownChat().getByText(/Scheduled \w+\./).waitFor();
   await homeColumn().locator('[data-automation="Morning report"]').waitFor();
   await pane.getByRole('button', { name: 'Automations' }).click();
   const row = pane.locator('[data-automation-row="Morning report"]');
   await row.getByText(/Daily at 09:00/).waitFor();
   await row.getByRole('button', { name: 'Run now' }).click();
   await pane.locator('[data-bot-chat="Morning report"]').waitFor();
   await shownChat().getByText('Report written.').waitFor();
   // The Home column's Chats tab goes back to the Home Chat. VI: Tab Chats của cột Home quay về Home Chat.
   await homeColumn().getByRole('tab', { name: 'Chats' }).click();
   await homeColumn().getByPlaceholder('Search chats and workers').fill('morning');
   await homeColumn().locator('[data-home-chat="Morning report"]').waitFor();
   assert.equal(await homeColumn().locator('[data-home-chat="Home Chat"]').count(), 0);
   await homeColumn().getByPlaceholder('Search chats and workers').fill('');
   await homeColumn().locator('[data-home-chat="Home Chat"]').click();
   await shownChat().getByText('Hi! What should I start on?').waitFor();
   // The Files tab opens a file of the bot's home in a tab beside its chats.
   // VI: Tab Files mở một file trong nhà của bot thành tab cạnh các chat.
   await homeColumn().getByRole('tab', { name: 'Files' }).click();
   await homeColumn().getByText('SOUL.md', { exact: true }).click();
   await pane.locator('[data-bot="Nunu"] [data-tab-kind="file"]').getByText('SOUL.md').waitFor();
   await pane.locator('[data-bot="Nunu"] [data-tab-kind="file"]').getByRole('button', { name: 'Close file' }).click();
   await homeColumn().getByRole('tab', { name: /^Home/ }).click();
   // A one-time automation runs by itself on the bots' clock. VI: Automation một lần tự chạy theo đồng hồ của bot.
   const bots = await daemonCall('bots.list');
   await daemonCall('automations.create', bots[0].id, {
      name: 'Reminder',
      prompt: 'Write the morning report again',
      schedule: { kind: 'once', at: Date.now() + 1500 },
   });
   await until('the scheduled run', async () =>
      (await daemonCall('bots.list'))[0].chats.some(({ title }) => title === 'Reminder')
   );
   await until('the one-time automation is gone', async () =>
      !(await daemonCall('automations.list')).some(({ name }) => name === 'Reminder')
   );
});

test('an automation can wait for an event on a project’s pull requests instead of a time (DTD-2044)', async () => {
   await pane.getByRole('button', { name: 'Automations' }).click();
   await pane.getByRole('button', { name: 'New automation' }).click();
   const dialog = pane.getByRole('dialog');
   await dialog.getByLabel('Name', { exact: true }).fill('Fix failed checks');
   const what = dialog.getByPlaceholder('What the bot does on each run');
   await dialog.getByRole('button', { name: 'Event', exact: true }).click();
   assert.equal(await what.inputValue(), 'Read the PR, try it and write a review');
   await dialog.getByLabel('When', { exact: true }).selectOption('check');
   assert.match(await what.inputValue(), /^Find the cause/);
   // The person's own words stay when the event changes. VI: Lời của người dùng được giữ khi đổi sự kiện.
   await what.fill('Fix it');
   await dialog.getByLabel('When', { exact: true }).selectOption('comment');
   assert.equal(await what.inputValue(), 'Fix it');
   await dialog.getByLabel('When', { exact: true }).selectOption('check');
   await pane.waitForTimeout(400);
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'automation-event.png') });
   await dialog.getByRole('button', { name: 'Save' }).click();
   const row = pane.locator('[data-automation-row="Fix failed checks"]');
   await row.getByText(/^When a PR check fails · /).waitFor();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'automation-rows.png') });
   await daemonCall('automations.remove', (await daemonCall('automations.list')).find(({ name }) => name === 'Fix failed checks').id);
});

test('Look around suggests while every command that writes is refused; Start sends it to the Home Chat', async () => {
   await pane.locator('[data-bot-row="Nunu"]').click();
   await homeColumn().locator('[data-automation="look"]').getByText(/Look now/).click();
   await homeColumn().locator('[data-suggestion="Review PR #12"]').waitFor();
   await until('the look ended', async () => !(await daemonCall('bots.list'))[0].look.running);
   const log = await readFile(join(home, 'fake.log'), 'utf8');
   assert.match(log, /look allow deny Looking around can only read\. Suggest this as a next step instead\. deny/);
   // The run ignored the person's allow rules. VI: Lượt chạy bỏ qua quy tắc allow của người dùng.
   assert.match(log, /"--setting-sources(=|",")"/);
   // From the keyboard each button names its suggestion and is described by its why, which shows under the row.
   // VI: Từ bàn phím, mỗi nút nêu tên gợi ý của nó và được mô tả bằng lý do, lý do hiện dưới dòng.
   const review = homeColumn().locator('[data-suggestion="Review PR #12"]');
   const update = homeColumn().locator('[data-suggestion="Update DTD-1553"]');
   // The look has ended in the daemon, but the column shows each suggestion with its next refresh, a moment later.
   // VI: Lượt look đã xong ở daemon, nhưng cột Home hiện từng gợi ý ở lần làm mới kế tiếp, chậm một chút.
   await update.waitFor();
   // Listed in the order Look around suggested them. VI: Liệt kê theo thứ tự Look around gợi ý.
   assert.equal(await homeColumn().locator('[data-suggestion]').first().getAttribute('data-suggestion'), 'Review PR #12');
   await review.getByRole('button', { name: /^Dismiss/ }).focus();
   await pane.keyboard.press('Tab');
   const next = update.getByRole('button', { name: 'Start: Update DTD-1553' });
   assert.equal(await next.evaluate((button) => button === document.activeElement), true);
   assert.equal(await next.evaluate((button) => document.getElementById(button.getAttribute('aria-describedby')).textContent), 'Its status is old.');
   await update.locator('[data-suggestion-why]').getByText('Its status is old.').waitFor();
   assert.equal(await review.locator('[data-suggestion-why]').isVisible(), false);
   await update.getByRole('button', { name: 'Dismiss: Update DTD-1553' }).click();
   await until('dismissed', async () => !(await homeColumn().locator('[data-suggestion="Update DTD-1553"]').count()));
   // Half-typed words stay in the box; Start sends the suggestion as the owner's message and it leaves the list.
   // VI: Chữ gõ dở còn nguyên trong ô; Start gửi gợi ý như tin của chủ và nó rời khỏi danh sách.
   // Start shows and works from the keyboard: focus lights the row's actions (DTD-1776).
   // VI: Start hiện và dùng được bằng bàn phím: focus làm hiện cụm thao tác của dòng (DTD-1776).
   // A terminal opened from a command block covers the chat; Start brings the Home Chat back.
   // VI: Terminal mở từ khối lệnh che mất chat; Start đưa Home Chat trở lại.
   await send('show the commands');
   await shownChat().getByText('Done.', { exact: true }).waitFor();
   await input().fill('half-typed words');
   await shownChat().locator('[data-code-block]', { hasText: 'echo one-liner' }).locator('[data-run-command]').click();
   await pane.locator('[data-bot="Nunu"] [data-tab-kind="terminal"]').waitFor();
   await until('the chat hidden', async () => !(await pane.locator('[data-chat]:visible').count()));
   const start =homeColumn().locator('[data-suggestion="Review PR #12"]').getByRole('button', { name: 'Start' });
   await start.focus();
   assert.equal(await start.evaluate((button) => getComputedStyle(button.parentElement).opacity), '1');
   await pane.keyboard.press('Enter');
   await shownChat().getByText('Review PR #12 with me').first().waitFor();
   await until('started', async () => !(await homeColumn().locator('[data-suggestion="Review PR #12"]').count()));
   assert.equal(await input().inputValue(), 'half-typed words');
   await pane.locator('[data-bot="Nunu"]').getByRole('button', { name: 'Close terminal' }).click();
});

test('a bot with no project gets a clear error; with one, its worktree and worker land there and list under its chat', async () => {
   const [bot] = await daemonCall('bots.list');
   await send('make a worktree with no project');
   await shownChat().getByText('Tried.').waitFor();
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /no-project .*--parent/);
   // Attached to acme-web, the same bot makes the worktree and the worker, as the Bot page's Project does.
   // VI: Gắn với acme-web, cùng bot đó tạo được worktree và worker, như mục Project của trang Bot.
   await daemonCall('bots.update', bot.id, { project: 'acme-web' });
   await send('start a bot worker');
   await shownChat().getByText('Bot worker started.').waitFor();
   // The worktree is named by --name; the worker's own worktree takes the worker's name. VI: Worktree đặt tên theo --name; worktree của worker lấy tên worker.
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /bot-worker bot-tree bot-part/);
   assert.equal(git(join(home, 'workspaces', 'acme-web', 'bot-tree'), 'branch', '--show-current'), 'tu-pham/bot-tree');
   // The worker is listed under the Home Chat that started it, with its project; the count folds it.
   // VI: Worker hiện dưới Home Chat đã mở nó, kèm dự án; số đếm thu gọn nó lại.
   const worker = pane.locator('[data-bots] [data-bot-worker]', { hasText: 'bot-part' });
   await worker.waitFor();
   assert.match(await worker.innerText(), /acme-web/);
   const toggle = pane.locator(`[data-bot-workers-toggle="${bot.homeChatId}"]`);
   await toggle.click();
   await worker.waitFor({ state: 'detached' });
   await toggle.click();
   await worker.waitFor();
   // The bot's Chats tab lists it under the Home Chat with how long it has run, and finds it by its task.
   // VI: Tab Chats của bot liệt kê nó dưới Home Chat kèm thời gian đã chạy, và tìm được nó theo task.
   await homeColumn().getByRole('tab', { name: 'Chats' }).click();
   await homeColumn().getByPlaceholder('Search chats and workers').fill('build the bot');
   const listed = homeColumn().locator('[data-bot-worker]', { hasText: 'bot-part' });
   assert.match(await listed.innerText(), /\d+(s|m \d+s)$/);
   await homeColumn().getByPlaceholder('Search chats and workers').fill('');
   await homeColumn().getByRole('tab', { name: /^Home/ }).click();
   // Started with --item 1, it is a chip on item #1, which opens its chat; an item the bot lacks was refused.
   // VI: Mở bằng --item 1, nó là chip trên item #1, bấm mở chat của nó; item bot không có thì bị từ chối.
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /bot-item-99 .*--item takes the number of an item/);
   await homeColumn().locator('[data-item="1"]').click();
   const chip = homeColumn().locator('[data-item-detail="1"] [data-item-worker="bot-part"]');
   await chip.click();
   await pane.locator('[data-chat]:visible [data-orchestration=task]', { hasText: 'Build the bot part' }).waitFor();
   // Clicking it opens the worker's own chat, not the welcome screen. VI: Bấm vào mở chat của worker, không phải màn hình chào.
   await worker.click();
   await pane.locator('[data-chat]:visible [data-orchestration=task]', { hasText: 'Build the bot part' }).waitFor();
});

test('a worker in a worktree the person keeps hidden still opens its chat from the sidebar', async () => {
   const found = join(home, 'found-wt');
   git(join(home, 'acme-web'), 'worktree', 'add', '-q', '-b', 'found-branch', found);
   await pane.locator('[data-bot-row="Nunu"]').click();
   await send('start a found worker');
   await shownChat().getByText('Found worker started.').waitFor();
   const worker = pane.locator('[data-bots] [data-bot-worker]', { hasText: 'found-part' });
   await worker.waitFor();
   // "Keep hidden" drops the worktree the worker works in from the list. VI: "Keep hidden" bỏ worktree của worker khỏi danh sách.
   await pane.getByRole('button', { name: 'Keep hidden' }).click();
   await until('the line gone', async () => (await pane.getByText('Hiding 1').count()) === 0);
   await worker.click();
   await pane.locator('[data-chat]:visible [data-orchestration=task]', { hasText: 'Build in found' }).waitFor();
   // Back to the bot for the next test. VI: Về lại bot cho test kế tiếp.
   await pane.locator('[data-bot-row="Nunu"]').click();
});

test('Bots folds and opens from the keyboard, keeps its name, and a search shows bots only while it runs', async () => {
   const fold = pane.locator('[data-fold="bots"]');
   const rows = () => pane.locator('[data-bots] [data-bot-row], [data-bots] [data-bot-chat]').count();
   await until('the bot rows', async () => (await rows()) > 0);
   await fold.focus();
   await pane.keyboard.press('Enter');
   await until('folded', async () => (await rows()) === 0);
   assert.equal(await fold.getAttribute('aria-expanded'), 'false');
   // The bots' pictures stay in the title but not in the button's name. VI: Ảnh bot ở tiêu đề nhưng không vào tên nút.
   await fold.locator('[data-bot-picture]').first().waitFor();
   await pane.getByRole('button', { name: 'Bots', exact: true }).waitFor();
   await pane.getByRole('button', { name: 'Search bots' }).click();
   await pane.getByPlaceholder('Search bots…').fill('Nun');
   await pane.locator('[data-bot-row="Nunu"]').waitFor();
   await pane.keyboard.press('Escape');
   await until('folded again', async () => (await rows()) === 0);
   await fold.focus();
   await pane.keyboard.press('Space');
   await pane.locator('[data-bot-row="Nunu"]').waitFor();
   assert.equal(await fold.getAttribute('aria-expanded'), 'true');
});

test("a half-written answer stays with its bot, not on another bot's item with the same number", async () => {
   // Nunu's #1 asks again, and its owner starts an answer. VI: Việc #1 của Nunu hỏi lại, và chủ bắt đầu trả lời.
   await pane.locator('[data-bot-row="Nunu"]').click();
   await send('track the deploy');
   await shownChat().getByText('Tracked as #1.').nth(1).waitFor();
   // The item is still open there from before. VI: Item vẫn đang mở ở đó từ trước.
   if (await homeColumn().locator('[data-item-back]').count()) await homeColumn().locator('[data-item-back]').click();
   await homeColumn().locator('[data-needs-you="1"] button[aria-expanded]').click();
   await homeColumn().locator('[data-needs-you="1"]').getByPlaceholder('Answer…').fill('only for Nunu');
   // Mimi, a second bot, gets its own #1. VI: Mimi, bot thứ hai, có việc #1 riêng.
   await pane.locator('[data-bots] button[aria-label="New bot or group"]').click();
   await pane.getByRole('button', { name: 'New bot', exact: true }).press('Enter');
   await pane.getByRole('button', { name: 'Start from scratch' }).press('Enter');
   await pane.locator('[data-new-bot]').getByLabel('Name').fill('Mimi');
   await pane.locator('[data-new-bot]').getByLabel('Name').press('Control+Enter');
   await pane.locator('[data-bot="Mimi"]').waitFor();
   await shownChat().getByText('Hi! What should I start on?').waitFor();
   await send('track the deploy');
   await shownChat().getByText('Tracked as #1.').waitFor();
   await openColumn(pane);
   await homeColumn().locator('[data-needs-you="1"] button[aria-expanded]').click();
   assert.equal(await homeColumn().locator('[data-needs-you="1"]').getByPlaceholder('Answer…').inputValue(), '');
   // The page itself never scrolls, whatever a tile holds. VI: Bản thân trang không bao giờ cuộn, dù ô chứa gì.
   assert.equal(await pane.evaluate(() => document.documentElement.scrollHeight), await pane.evaluate(() => innerHeight));
   await front().hover();
   await front().getByRole('button', { name: 'Close tile' }).click();
   await pane.locator('[data-bot-row="Nunu"]').click();
   await pane.locator('[data-bot="Nunu"]').waitFor();
});

test("links with broken percent-encoding in a bot's chat draw as plain text and leave the bot page standing", async () => {
   await pane.locator('[data-bot-row="Nunu"]').click();
   await send('say bad links');
   await shownChat().getByText('Still here.').waitFor();
   for (const name of ['bad one', 'bad two', 'bad three', 'bad drive', 'bad url']) {
      await shownChat().locator('[data-inert-link]', { hasText: name }).click();
   }
   assert.equal(await shownChat().getByRole('link', { name: /^bad / }).count(), 0);
   assert.equal(await pane.locator('[data-bot="Nunu"] [data-tab-kind="file"]').count(), 0);
   await homeColumn().getByText('Nunu', { exact: true }).first().waitFor();
   await input().waitFor();
});

test('in a small window the New bot agent menu stays on screen and the bot column floats over the chat', async () => {
   const size = (width, height) =>
      app.evaluate(({ BaseWindow }, [w, h]) => BaseWindow.getAllWindows().forEach((window) => window.setContentSize(w, h)), [width, height]);
   await size(760, 600);
   try {
      // Too narrow for both, the column floats under the chat's tabs and the chat keeps its width; Ctrl+L hides it.
      // VI: Quá hẹp cho cả hai, cột nổi dưới dải tab của chat và chat giữ độ rộng; Ctrl+L ẩn nó.
      await pane.locator('[data-bot-row="Nunu"]').click();
      await pane.locator('[data-bot-home][data-floating]').waitFor();
      assert.ok((await input().boundingBox()).width > 300);
      await pane.keyboard.press('Control+l');
      await homeColumn().waitFor({ state: 'detached' });
      await pane.keyboard.press('Control+l');
      await pane.locator('[data-bot-home][data-floating]').waitFor();
      // The agent menu of New bot opens where it fits, so its effort and permission buttons can be clicked.
      // VI: Menu agent của New bot mở ở chỗ vừa, nên nút effort và quyền bấm được.
      await pane.locator('[data-bots] button[aria-label="New bot or group"]').click();
      await pane.getByRole('button', { name: 'New bot', exact: true }).press('Enter');
      await pane.getByRole('button', { name: 'Start from scratch' }).press('Enter');
      const dialog = pane.locator('[data-new-bot]');
      await dialog.locator('[data-agent-picker]').click();
      await pane.locator('[data-model="claude:sonnet"]').getByText('Sonnet 5.5').click();
      await pane.locator('[data-agent-menu]').getByRole('button', { name: 'Low', exact: true }).click();
      await pane.locator('[data-agent-menu]').getByRole('button', { name: 'Full access' }).click();
      // The scrolling box that holds the menu. VI: Hộp cuộn chứa menu.
      const menu = await pane.locator('[data-agent-menu]').locator('xpath=..').boundingBox();
      assert.ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= 760 && menu.y + menu.height <= 600, JSON.stringify(menu));
      await pane.keyboard.press('Escape');
      await pane.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      // Settings fit the floating column: every group is reachable and Back returns.
      // VI: Settings vừa cột nổi: mọi nhóm đều tới được và Back quay lại.
      await homeColumn().getByRole('tab', { name: /^Home/ }).click();
      await homeColumn().getByRole('button', { name: 'Settings' }).click();
      await homeColumn().locator('[data-setting="Sharing"]').scrollIntoViewIfNeeded();
      const sharing = await homeColumn().locator('[data-setting="Sharing"]').boundingBox();
      assert.ok(sharing.x >= 0 && sharing.x + sharing.width <= 760, JSON.stringify(sharing));
      await homeColumn().locator('[data-setting="Agent"]').click();
      await homeColumn().locator('[data-agent-settings]').getByRole('button', { name: 'Full access' }).scrollIntoViewIfNeeded();
      await homeColumn().locator('[data-settings-back]').click();
      await homeColumn().locator('[data-settings-back]').click();
      await homeColumn().locator('[data-bot-items]').waitFor();
      // A single question from --ask is answered from the reply box in the narrow window: "1" picks its first option.
      // VI: Một câu hỏi từ --ask được trả lời từ ô trả lời ở cửa sổ hẹp: "1" chọn lựa chọn đầu tiên.
      await send('ask one question');
      // Its number is whatever the bot gave it. VI: Số của nó là số bot đã cấp.
      let number;
      await until('the bot asked', async () => {
         const nunu = (await daemonCall('bots.list')).find(({ name }) => name === 'Nunu');
         number = nunu.items.find(({ title, status }) => title === 'Ship the release' && status === 'needs_you')?.number;
         return number !== undefined;
      });
      const row = homeColumn().locator(`[data-needs-you="${number}"]`);
      await row.locator('button[aria-expanded]').click();
      await row.locator('[data-item-open]').click();
      const detail = homeColumn().locator(`[data-item-detail="${number}"]`);
      await detail.locator('[data-item-question]').getByText('0 of 1 answered').waitFor();
      assert.equal(await detail.locator('[data-item-question]').getByRole('button', { name: 'Skip' }).count(), 0);
      await detail.getByPlaceholder('Reply or pick an option').fill('1');
      await detail.getByRole('button', { name: 'Send reply' }).click();
      await detail.locator('[data-item-status="working"]').waitFor();
      await until('the bot heard Ship', async () => new RegExp(`answered #${number} "Ship"`).test(await readFile(join(home, 'fake.log'), 'utf8')));
      await detail.locator('[data-item-back]').click();
   } finally {
      await size(1700, 900);
   }
});

test("Settings open inside the bot's column: agent, permissions, Active, soul with undo, connectors and sharing", async () => {
   await pane.locator('[data-bot-row="Nunu"]').click();
   await homeColumn().getByRole('tab', { name: /^Home/ }).click();
   await homeColumn().getByRole('button', { name: 'Settings' }).click();
   const settings = homeColumn().locator('[data-bot-settings="main"]');
   await settings.getByText('Nunu', { exact: true }).first().waitFor();
   assert.equal(await pane.getByRole('dialog').count(), 0);
   const nunu = async () => (await daemonCall('bots.list')).find(({ name }) => name === 'Nunu');
   // Bound project names the repo however its path was saved (other slashes, trailing slash, letter case on Windows
   // only), shows an unknown saved path as it is, and opening or closing Settings writes nothing (DTD-1805).
   // VI: Bound project chỉ đúng repo dù đường dẫn được lưu dạng nào (dấu gạch khác, gạch cuối, hoa thường chỉ trên
   // VI: Windows), hiện nguyên văn đường dẫn lạ, và mở hay đóng Settings không ghi gì (DTD-1805).
   const bound = settings.getByRole('combobox', { name: 'Bound project' });
   const boundText = () => bound.evaluate((select) => select.selectedOptions[0]?.textContent);
   const { id, project: savedProject } = await nunu();
   const repository = join(home, 'acme-web');
   const odd = process.platform === 'win32' ? `${repository.toUpperCase()}\\` : `${repository}/`;
   await daemonCall('bots.update', id, { project: odd });
   await until('acme-web from an odd path', async () => (await boundText()) === 'acme-web');
   const botsFile = join(profile, 'bots.json');
   const bytes = await readFile(botsFile);
   await homeColumn().locator('[data-settings-back]').click();
   await homeColumn().getByRole('button', { name: 'Settings' }).click();
   await until('acme-web again', async () => (await boundText()) === 'acme-web');
   assert.deepEqual(await readFile(botsFile), bytes);
   assert.equal((await nunu()).project, odd);
   await daemonCall('bots.update', id, { project: 'D:/elsewhere/old-repo' });
   await until('the unknown path as it is', async () => (await boundText()) === 'D:/elsewhere/old-repo');
   await bound.selectOption({ label: 'No project' });
   await until('no project', async () => !(await nunu()).project);
   await bound.selectOption({ label: 'acme-web' });
   await until('acme-web by path', async () => (await nunu()).project === repository.replaceAll('\\', '/'));
   await daemonCall('bots.update', id, { project: savedProject ?? '' });
   // Active off is saved and pauses the bot's own work. VI: Tắt Active được lưu và dừng việc tự làm của bot.
   await settings.getByRole('switch', { name: 'Active' }).click();
   await until('inactive', async () => (await nunu()).active === false);
   await settings.locator('[role="switch"][aria-label="Active"][aria-checked="false"]').waitFor();
   await settings.getByRole('switch', { name: 'Active' }).click();
   await until('active', async () => (await nunu()).active === true);
   // Nunu was made with Full access; the agent page changes it, and "Default (Ask)" shows the Default badge.
   // VI: Nunu được tạo với Full access; trang agent đổi nó, và "Default (Ask)" hiện huy hiệu Default.
   await settings.locator('[data-setting="Permissions"]').getByText('Full access').waitFor();
   await settings.locator('[data-setting="Permissions"]').click();
   const agent = homeColumn().locator('[data-agent-settings]');
   await agent.getByRole('button', { name: 'Accept edits' }).click();
   await until('accept edits', async () => (await nunu()).permissionMode === 'acceptEdits');
   await agent.getByRole('button', { name: /^Default \(Ask\)/ }).click();
   await until('as in settings', async () => !(await nunu()).permissionMode);
   await homeColumn().locator('[data-settings-back]').click();
   await settings.locator('[data-setting="Permissions"]').getByText('Default', { exact: true }).waitFor();
   await settings.locator('[data-setting="Permissions"]').click();
   await agent.getByRole('button', { name: 'Full access' }).click();
   await until('full access again', async () => (await nunu()).permissionMode === 'bypassPermissions');
   await homeColumn().locator('[data-settings-back]').click();
   // Soul shows SOUL.md and opens it in a tab beside the bot's chats. VI: Soul hiện SOUL.md và mở nó thành tab cạnh các chat của bot.
   const soulText = await readFile(join(botHome(), 'SOUL.md'), 'utf8');
   await settings.locator('[data-setting="Soul"]').click();
   const soul = homeColumn().locator('[data-doc="SOUL.md"]');
   await soul.getByText(soulText.split('\n')[0]).waitFor();
   assert.equal(await soul.getByRole('textbox').count(), 0);
   await soul.getByRole('button', { name: 'Open in Files' }).click();
   const opened = pane.locator('[data-bot="Nunu"] [data-tab-kind="file"]');
   await opened.getByText('SOUL.md').waitFor();
   await opened.getByRole('button', { name: 'Close file' }).click();
   // Edit and save it. The bot writes the file meanwhile: nothing is overwritten and what was typed stays, even
   // after a look at another page. VI: Sửa và lưu. Trong lúc đó bot ghi file: không gì bị ghi đè và chữ đã gõ vẫn còn, kể cả
   // VI: sau khi xem trang khác.
   const soulFile = join(botHome(), 'SOUL.md');
   await soul.getByRole('button', { name: 'Edit' }).click();
   await soul.getByRole('textbox').fill(`${soulText}\nTalks like a pirate.`);
   await soul.getByRole('button', { name: 'Save' }).click();
   await soul.getByRole('button', { name: 'Edit' }).waitFor();
   assert.equal(await readFile(soulFile, 'utf8'), `${soulText}\nTalks like a pirate.\n`);
   await soul.getByRole('button', { name: 'Edit' }).click();
   await soul.getByRole('textbox').fill('Typed by the owner.');
   await writeFile(soulFile, `${soulText}\nWritten by the bot.\n`);
   await soul.getByRole('button', { name: 'Save' }).click();
   await soul.getByRole('alert').getByText(/nothing was saved/).waitFor();
   assert.match(await readFile(soulFile, 'utf8'), /Written by the bot/);
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'dtd-1803-xung-dot.png') });
   await homeColumn().locator('[data-settings-back]').click();
   await settings.locator('[data-setting="Soul"]').click();
   assert.equal(await soul.getByRole('textbox').inputValue(), 'Typed by the owner.');
   await soul.getByRole('button', { name: 'Save' }).click();
   await soul.getByRole('button', { name: 'Show the current file' }).click();
   await soul.getByLabel('The current file').getByText(/Written by the bot/).waitFor();
   await soul.getByRole('button', { name: 'Save' }).click();
   await soul.getByRole('button', { name: 'Edit' }).waitFor();
   assert.equal(await readFile(soulFile, 'utf8'), 'Typed by the owner.\n');
   await writeFile(soulFile, soulText);
   await homeColumn().locator('[data-settings-back]').click();
   // The picture: a photo, decoded and kept at 256 px, then a mascot again; the permissions stay.
   // VI: Ảnh: một ảnh chụp, được giải mã và giữ ở 256 px, rồi lại là mascot; quyền giữ nguyên.
   const face = join(botHome(), 'avatar.png');
   const mode = (await nunu()).permissionMode;
   await writeFile(join(home, 'face.png'), Buffer.from((await pane.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 300;
      canvas.getContext('2d').fillRect(0, 0, 200, 200);
      return canvas.toDataURL('image/png');
   })).split(',')[1], 'base64'));
   await settings.getByRole('button', { name: 'Change picture' }).click();
   const picturePage = homeColumn().locator('[data-picture-page]');
   await picturePage.getByLabel('Bot picture').setInputFiles(join(home, 'face.png'));
   await picturePage.locator('[data-bot-picture="image"]').first().waitFor();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'dtd-1803-anh.png') });
   await picturePage.getByRole('button', { name: 'Save' }).click();
   await pane.locator('[data-bot-row="Nunu"] [data-bot-picture="image"]').waitFor();
   const kept = await readFile(face);
   assert.deepEqual([kept.readUInt32BE(16), kept.readUInt32BE(20)], [256, 256]);
   await settings.getByRole('button', { name: 'Change picture' }).click();
   await picturePage.getByRole('button', { name: 'Next picture' }).click();
   await picturePage.getByRole('button', { name: 'Save' }).click();
   await until('a mascot again', async () => !(await nunu()).picture.image);
   await assert.rejects(readFile(face), /ENOENT/);
   assert.equal((await nunu()).permissionMode, mode);
   // Memory counts its files; Connectors jumps to its tab; Sharing copies a template link.
   // VI: Memory đếm số file; Connectors chuyển sang tab của nó; Sharing chép link template.
   await settings.locator('[data-setting="Memory"]').getByText(/\d+ files?/).waitFor();
   await settings.locator('[data-setting="Sharing"]').click();
   await settings.getByText('Link copied').first().waitFor();
   const link = await app.evaluate(({ clipboard }) => clipboard.readText());
   assert.match(link, /^flowie:\/\/bot-template\?d=/);
   // Only the name, picture and agent travel; the soul stays on the computer. VI: Chỉ tên, ảnh và agent đi theo; linh hồn ở lại máy.
   const shared = JSON.parse(Buffer.from(link.slice('flowie://bot-template?d='.length).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
   assert.deepEqual(Object.keys(shared).sort(), ['agent', 'name', 'picture']);
   // A picture is not a setting here: the daemon refuses it and changes nothing else in the same request.
   // VI: Ảnh không phải cài đặt ở đây: daemon từ chối và không đổi gì khác trong cùng yêu cầu.
   const before = await nunu();
   await assert.rejects(daemonCall('bots.update', before.id, { active: false, permissionMode: 'plan', image: 'data:image/png;base64,iVBORw0KGgo=' }), /Unknown setting: image/);
   const after = await nunu();
   assert.deepEqual([after.active, after.permissionMode, after.picture], [before.active, before.permissionMode, before.picture]);
   await settings.locator('[data-setting="Connectors"]').click();
   assert.equal(await homeColumn().getByRole('tab', { name: 'Connectors' }).getAttribute('aria-selected'), 'true');
   await homeColumn().getByRole('tab', { name: /^Home/ }).click();
   await homeColumn().locator('[data-bot-items]').waitFor();
});

test('a bot offers new bots: one is approved with fewer permissions, one edited, one declined (DTD-1814)', async () => {
   const shot = async (name) => process.env.FLOWIE_SHOTS && pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `dtd-1814-${name}.png`) });
   await daemonCall('bots.create', { name: 'Olga', agent: 'claude' });
   await pane.locator('[data-bot-row="Olga"]').click();
   await pane.locator('[data-bot="Olga"]').waitFor();
   await openColumn(pane);
   const card = (name) => shownChat().locator(`[data-offer="${name}"]`);
   const names = async () => (await daemonCall('bots.list')).map(({ name }) => name);

   // Wider than Olga, who asks: said on the card, and Ask is the first button. VI: Rộng hơn Olga, vốn ở Ask: thẻ nói rõ, và Ask là nút đầu.
   await send('offer a bot: Runner');
   await shownChat().getByText('Offered Runner.').waitFor();
   await card('Runner').locator('[data-offer-wider]').waitFor();
   await homeColumn().getByText('1 needs you').waitFor();
   assert.ok(!(await names()).includes('Runner'));
   await shot('card');
   await card('Runner').getByRole('button', { name: 'Approve with Ask' }).click();
   await shownChat().getByText('Heard: approved.').waitFor();
   await card('Runner').getByText(/Created at/).waitFor();
   const runner = (await daemonCall('bots.list')).find(({ name }) => name === 'Runner');
   assert.deepEqual([runner.permissionMode, runner.model, runner.effort], ['default', 'sonnet', 'low']);

   // From the Home column, Edit opens New bot filled in. VI: Từ cột Home, Sửa mở New bot đã điền sẵn.
   await send('offer a bot: Tester');
   await homeColumn().locator('[data-offer-row="Tester"]').getByRole('button', { name: 'View' }).click();
   await shot('home');
   await pane.getByRole('dialog').getByRole('button', { name: 'Edit…' }).click();
   const dialog = pane.locator('[data-new-bot]');
   await dialog.getByText('Offered by Olga. Edit it, then press Create.').waitFor();
   assert.equal(await dialog.getByLabel('Name').inputValue(), 'Tester');
   assert.match(await dialog.getByLabel('Identity').inputValue(), /Never changes code/);
   await shot('edit');
   await dialog.getByLabel('Name').fill('Night tester');
   await dialog.getByLabel('Name').press('Control+Enter');
   await pane.locator('[data-bot="Night tester"]').waitFor();
   await pane.locator('[data-bot-row="Olga"]').click();
   await card('Tester').getByText('Night tester').waitFor();

   await send('offer a bot: Noise');
   await card('Noise').getByRole('button', { name: 'Decline' }).click();
   await shownChat().getByText('Heard: declined.').waitFor();
   await card('Noise').getByText(/will not offer it again/).waitFor();
   await shot('decided');
   await homeColumn().getByText('Nothing needs you').waitFor();
   assert.ok(!(await names()).includes('Noise'));
   await removeBots((await daemonCall('bots.list')).filter(({ name }) => ['Olga', 'Runner', 'Night tester'].includes(name)).map(({ id }) => id));
   await pane.locator('[data-bot-row="Olga"]').waitFor({ state: 'detached' });
   await pane.locator('[data-bot-row="Nunu"]').click();
   await pane.locator('[data-bot="Nunu"]').waitFor();
});

test('a bot in Ask mode asks a Full access bot without an approval, hears the answer in its own chat, and is told when none comes (DTD-1872)', async () => {
   const ann = await daemonCall('bots.create', { name: 'Ann', agent: 'claude' });
   const ben = await daemonCall('bots.create', { name: 'Ben', agent: 'claude', permissionMode: 'bypassPermissions' });
   await pane.locator('[data-bot-row="Ann"]').click();
   await pane.locator('[data-bot="Ann"]').waitFor();
   const between = async () => (await readFile(join(home, 'fake.log'), 'utf8')).split('\n').filter((line) => line.startsWith('between'));
   await send('ask Ben: Is dev up?');
   await shownChat().getByText('Ben is heard: Dev runs since 9.').waitFor();
   const card = shownChat().locator('[data-orchestration=update]', { hasText: 'Answer from' });
   await card.getByText('Dev runs since 9.').waitFor();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'dtd-1872-answer.png') });
   assert.equal(await shownChat().locator('[data-approval]:visible button').count(), 0);
   // The two agents write the log at the same time. VI: Hai agent ghi log cùng lúc.
   assert.deepEqual((await between()).sort(), ['between ask default allow', 'between asked bypassPermissions']);
   await send('ask Ben: Please keep quiet');
   await shownChat().getByText(/Ben is heard: Ben did not answer: its turn ended\./).waitFor();
   await shownChat().locator('[data-orchestration=update]', { hasText: 'No answer from' }).waitFor();
   const modes = await daemonCall('bots.list');
   assert.deepEqual([ann, ben].map(({ id }) => modes.find((one) => one.id === id).permissionMode ?? 'default'), ['default', 'bypassPermissions']);
   // Ben's chat shows who asked. VI: Chat của Ben hiện ai đã hỏi.
   await pane.locator('[data-bot-row="Ben"]').click();
   await pane.locator('[data-bot="Ben"]').waitFor();
   await shownChat().locator('[data-orchestration=update]', { hasText: 'Question from' }).first().getByText('Ann').first().waitFor();
   assert.equal(await shownChat().locator('[data-orchestration=update]').count(), 2);
   await removeBots([ann.id, ben.id]);
   // The next test makes another Ann; a click on this one's row, still drawn for a moment, would open a bot that is gone.
   // VI: Test sau tạo một Ann khác; bấm vào dòng của Ann này khi nó còn hiện trong chốc lát sẽ mở một bot không còn nữa.
   await pane.locator('[data-bot-row="Ann"]').waitFor({ state: 'detached' });
   await pane.locator('[data-bot-row="Nunu"]').click();
   await pane.locator('[data-bot="Nunu"]').waitFor();
});

test('cards in both chats, @bot in the message box, and an item given to another bot, in Vietnamese and English (DTD-1873)', async () => {
   const shot = async (name) => process.env.FLOWIE_SHOTS && pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `dtd-1873-${name}.png`) });
   const speak = (lang) =>
      app.evaluate(({ webContents }, chosen) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:theme', { scheme: 'dark', lang: chosen }), lang);
   const show = async (name) => {
      await pane.locator(`[data-bot-row="${name}"]`).click();
      await pane.locator(`[data-bot="${name}"]`).waitFor();
      await openColumn(pane);
   };
   const view = async (id) => (await daemonCall('bots.list')).find((one) => one.id === id);
   const log = async () => readFile(join(home, 'fake.log'), 'utf8');
   const ann = await daemonCall('bots.create', { name: 'Ann', agent: 'claude', permissionMode: 'bypassPermissions' });
   const pr = await daemonCall('bots.create', { name: 'Soát PR', agent: 'claude', permissionMode: 'bypassPermissions' });
   const off = await daemonCall('bots.create', { name: 'Nghỉ', agent: 'claude' });
   await daemonCall('bots.update', off.id, { active: false });
   // A file named as the bot. VI: Một file trùng tên bot.
   await writeFile(join((await view(ann.id)).home, 'Soát PR'), 'not a bot\n');
   await show('Ann');

   // Found without accents, bots above files; a paused one cannot be picked and Ann is not offered to herself.
   // VI: Tìm không cần dấu, bot nằm trên file; bot tạm dừng không chọn được và Ann không được gợi ý chính mình.
   const offered = (kind) => shownChat().locator(`[data-suggest="${kind}"]`);
   await input().fill('Ask @');
   await offered('bot').filter({ hasText: 'Soát PR' }).waitFor();
   // The page gathers bot changes for a moment before it draws them. VI: Trang gom các thay đổi về bot một lúc rồi mới vẽ.
   await until('the paused bot cannot be picked', () => offered('bot').filter({ hasText: 'Nghỉ' }).isDisabled());
   assert.equal(await offered('bot').filter({ hasText: 'Ann' }).count(), 0);
   await input().fill('Ask @soat p');
   await until('only the bot', async () => (await offered('bot').count()) === 1);
   await input().fill('Ask @soát');
   await offered('file').filter({ hasText: 'Soát PR' }).waitFor();
   await shot('at-menu');
   // The file is only a file. VI: File chỉ là file.
   await input().press('ArrowDown');
   await input().press('Enter');
   assert.equal(await input().inputValue(), 'Ask @Soát PR ');
   assert.equal(await shownChat().locator('[data-will-ask]').count(), 0);
   await input().fill('Ask @soat');
   await input().press('Enter');
   assert.equal(await input().inputValue(), 'Ask @Soát PR ');
   const chip = shownChat().locator('[data-will-ask]');
   await chip.getByText('Will ask Soát PR').waitFor();
   await input().fill('Ask @Soát');
   await chip.waitFor({ state: 'detached' });
   await input().fill('Ask @soat');
   await input().press('Enter');
   await chip.waitFor();
   await input().pressSequentially('to hold on and look');
   assert.equal(await input().inputValue(), 'Ask @Soát PR to hold on and look');
   await shot('at-chip');
   await input().press('Enter');
   await chip.waitFor({ state: 'detached' });
   await shownChat().locator('[data-mention="Soát PR"]').waitFor();
   assert.ok((await log()).includes(`mentioned Soát PR ${pr.id}`) || (await until('the mention', async () => (await log()).includes(`mentioned Soát PR ${pr.id}`)), true));

   // Waiting, in both chats and above the box. VI: Đang chờ, ở cả hai chat và phía trên ô nhập.
   const sent = shownChat().locator('[data-request-card="asked"]');
   await sent.getByText('Waiting for an answer').waitFor();
   assert.match(await sent.innerText(), /Asked Soát PR/);
   const waiting = shownChat().locator('[data-waiting-for]');
   await waiting.getByText('Soát PR').waitFor();
   await waiting.getByRole('button').click();
   await shot('waiting');
   await speak('vi');
   await sent.getByText('Đang chờ trả lời · ').waitFor();
   assert.match(await sent.innerText(), /Đã hỏi Soát PR/);
   assert.match(await waiting.innerText(), /^Đang chờ/);
   await shot('waiting-vi');
   await sent.getByRole('button', { name: 'Mở chat của Soát PR' }).click();
   await pane.locator('[data-bot="Soát PR"]').waitFor();
   const received = shownChat().locator('[data-request-card="question"]');
   await received.getByText('Chưa trả lời').waitFor();
   assert.match(await received.innerText(), /Câu hỏi từ Ann/);
   await writeFile(join(home, 'fake.log.go'), '');
   await received.getByText(/Đã trả lời lúc/).waitFor();
   await speak('en');
   await received.getByText(/Answered at/).waitFor();
   await shot('received');
   await received.getByRole('button', { name: "Open Ann's chat" }).click();
   await pane.locator('[data-bot="Ann"]').waitFor();
   await sent.getByText(/Answered at/).waitFor();
   await shownChat().locator('[data-request-card="reply"]').getByText('Dev runs since 9.').waitFor();
   await waiting.waitFor({ state: 'detached' });

   // No answer, then refused. VI: Không có trả lời, rồi bị từ chối.
   const mention = async (words) => {
      await input().fill('@soat');
      await offered('bot').first().waitFor();
      await input().press('Enter');
      await input().pressSequentially(words);
      assert.equal(await input().inputValue(), `@Soát PR ${words}`);
      await input().press('Enter');
   };
   await mention('keep quiet');
   await shownChat().locator('[data-request-state="unanswered"]').getByText('No answer · Soát PR ended its turn without answering').waitFor();
   await shownChat().locator('[data-request-card="unanswered"]').waitFor();
   await input().fill('@soat');
   await offered('bot').first().waitFor();
   await input().press('Enter');
   await daemonCall('bots.update', pr.id, { active: false });
   await input().pressSequentially('one more');
   await input().press('Enter');
   const refused = shownChat().locator('[data-request-state="refused"]');
   await refused.getByText('Not sent · Soát PR is paused').waitFor();
   await speak('vi');
   await refused.getByText('Không gửi được · Soát PR đang tạm dừng').waitFor();
   await shot('refused-vi');
   await speak('en');
   await daemonCall('bots.update', pr.id, { active: true });

   // Giving an item: the menu, the dialog, the card, and a way between both items. VI: Giao item: menu, hộp thoại, thẻ, và đường qua lại giữa hai item.
   const options = { title: 'Fix the lost rights', status: 'in-progress', bot: ann.id };
   const { number } = await daemonCall('orch.run', 'bot.item.add', options, {});
   await daemonCall('orch.run', 'bot.item.set', { bot: ann.id, id: number, comment: 'It is in access.py.' }, {});
   await homeColumn().locator(`[data-item="${number}"]`).click();
   const holder = homeColumn().locator('[data-item-holder]');
   await holder.getByRole('button', { name: 'Ann' }).click();
   assert.equal(await holder.getByRole('button', { name: 'Nghỉ' }).isDisabled(), true);
   await shot('give-menu');
   await holder.getByRole('button', { name: 'Soát PR' }).click();
   const dialog = pane.locator('[data-give-item]');
   await dialog.getByText(`Give #${number} to Soát PR`).waitFor();
   // Escape closes the dialog and leaves the item open. VI: Escape đóng hộp thoại và vẫn để item mở.
   await pane.keyboard.press('Escape');
   await dialog.waitFor({ state: 'detached' });
   await holder.getByRole('button', { name: 'Ann' }).click();
   await holder.getByRole('button', { name: 'Soát PR' }).click();
   await speak('vi');
   await dialog.getByText(`Giao #${number} cho Soát PR`).waitFor();
   await dialog.getByRole('textbox').fill('Thêm test nhé.');
   await shot('give-dialog-vi');
   await dialog.getByRole('button', { name: 'Giao item' }).click();
   await pane.locator('[data-bot="Soát PR"]').waitFor();
   const given = shownChat().locator('[data-given]');
   await given.getByText('Thêm test nhé.').waitFor();
   assert.match(await given.innerText(), /Bạn giao item #1 từ Ann/);
   await shownChat().getByText('On item #1.').waitFor();
   const detail = homeColumn().locator('[data-item-detail="1"]');
   await detail.getByText('Giao từ Ann sang Soát PR: Thêm test nhé.').waitFor();
   await detail.getByText('Taking it from here.').waitFor();
   const authors = await detail.locator('[data-item-comment]').allInnerTexts();
   assert.match(authors[0], /^Ann[\s\S]*It is in access\.py\./);
   assert.match(authors.at(-1), /^Soát PR[\s\S]*Taking it/);
   await shot('given-vi');
   await speak('en');
   assert.equal((await view(pr.id)).items[0].status, 'working');
   await holder.getByRole('button', { name: `#${number} of Ann` }).click();
   await homeColumn().locator(`[data-item-detail="${number}"]`).getByText('Given', { exact: true }).waitFor();
   assert.equal(await homeColumn().locator('[data-item-reply]').count(), 0);
   await homeColumn().locator('[data-item-back]').click();
   await homeColumn().locator('[data-item-given="Soát PR #1"]').click();
   await detail.waitFor();
   await removeBots([ann.id, pr.id, off.id]);
   await show('Nunu');
});

test('Settings › Bots: messages reach a working bot, agent changes ask, notes open and go, and off hides the bots (DTD-1797)', async () => {
   const page = pane.locator('[data-settings-page="bots"]');
   const open = async () => {
      await pane.getByRole('button', { name: 'Settings menu' }).click();
      await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
      await pane.locator('[data-settings-section="bots"]').click();
      await page.waitFor();
   };
   const notes = join(home, 'shared-notes');
   await mkdir(join(notes, 'lessons'), { recursive: true });
   await writeFile(join(notes, 'lessons', 'one-file.md'), '# Test one file first\n\n## 2026-12-21 Nunu\n\nThen the suite.\npassword: hunter2hunter2\n');
   await open();
   await page.locator('[data-bot-entry="Nunu"]').getByText('Claude Code · On').waitFor();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'settings-bots.png') });
   const note = page.locator('[data-note="lessons/one-file"]');
   await note.getByText('Lesson · Nunu 21/12').waitFor();
   await note.getByRole('button', { name: 'View' }).click();
   await note.getByText('[hidden: looks like a secret]').waitFor();
   pane.once('dialog', (dialog) => dialog.accept());
   await note.getByRole('button', { name: 'Delete' }).click();
   await note.waitFor({ state: 'detached' });
   assert.equal(existsSync(join(notes, 'lessons', 'one-file.md')), false);

   // Not queued: the bot reads it in the turn that runs. VI: Không xếp hàng: bot đọc ngay trong lượt đang chạy.
   await page.getByRole('switch', { name: 'Queue messages while a bot works' }).click();
   await until('the setting saved', async () => JSON.parse(await readFile(join(profile, 'ai-workspace.json'), 'utf8')).settings.bots?.queue === false);
   await page.locator('[data-bot-entry="Nunu"]').click();
   await homeColumn().locator('[data-bot-settings="main"]').waitFor();
   await send('please work in steps');
   await shownChat().getByText('Step one.').waitFor();
   await send('also the docs');
   await shownChat().getByText('Step two, told: also the docs.').waitFor();

   // Another agent asks first; no keeps it. VI: Agent khác thì hỏi trước; từ chối thì giữ nguyên.
   const nunu = async () => (await daemonCall('bots.list')).find(({ name }) => name === 'Nunu');
   let asked;
   pane.once('dialog', (dialog) => ((asked = dialog.message()), dialog.dismiss()));
   await homeColumn().locator('[data-setting="Agent"]').click();
   await homeColumn().locator('[data-agent-settings]').getByRole('button', { name: 'Codex' }).click();
   await until('the question', () => asked);
   assert.match(asked, /^Switch Nunu from Claude Code to Codex\?/);
   assert.equal((await nunu()).agent, 'claude');

   await open();
   const enable = page.getByRole('switch', { name: 'Enable bots' });
   await enable.click();
   await pane.locator('[data-bots]').waitFor({ state: 'detached' });
   assert.equal(await page.locator('[data-bot-entry="Nunu"]').isDisabled(), true);
   assert.ok(await nunu(), 'the bot is kept');
   await enable.click();
   await page.getByRole('switch', { name: 'Queue messages while a bot works' }).click();
   await pane.locator('[data-settings]').getByRole('button', { name: 'Close' }).click();
   await pane.locator('[data-bot-row="Nunu"]').click();
   await pane.locator('[data-bot="Nunu"]').waitFor();
});

test('Tidy memory writes a checked MEMORY.md and a topic file, and Undo puts it back', async () => {
   // The column may still show Settings › Agent from the test above. VI: Cột có thể vẫn đang ở Settings › Agent từ test phía trên.
   const back = homeColumn().locator('[data-settings-back]');
   await back.or(homeColumn().getByRole('button', { name: 'Settings' })).first().click();
   await homeColumn().locator('[data-setting="Memory upkeep"]').click();
   await pane.getByRole('button', { name: 'Tidy now' }).click();
   const line = `- ${today()} Owner deploys dev to 90.53 before testing`;
   await until('the tidy-up', async () => (await readFile(join(botHome(), 'MEMORY.md'), 'utf8')).includes(line));
   assert.match(await readFile(join(botHome(), 'memory', 'deploys.md'), 'utf8'), /192\.168\.90\.53/);
   const changes = pane.locator('[data-memory-changes]');
   await changes.getByText(`+ ${line}`).waitFor();
   await changes.getByRole('button', { name: 'Undo' }).first().click();
   await until('undone', async () => !(await readFile(join(botHome(), 'MEMORY.md'), 'utf8')).includes(line));
   // archive.md is written just after MEMORY.md, so a busy machine can be read between the two.
   // VI: archive.md được ghi ngay sau MEMORY.md, nên máy bận có thể bị đọc vào giữa hai lần ghi.
   await until('archived', async () => /Owner deploys dev/.test(await readFile(join(botHome(), 'memory', 'archive.md'), 'utf8')));
   await pane.keyboard.press('Escape');
   await quit();
});

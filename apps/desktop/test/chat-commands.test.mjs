// Run and Copy on the code blocks of a chat answer (DTD-1734), end to end with the fake Claude Code: a
// shell block runs in a terminal tab of the worktree, or of the bot's home for a bot's chat, line by line
// in order; Copy is on every block; Run is only on the shell blocks that are what they look like, and
// not while the answer is still being written nor in the plan card. On CI this runs on macOS (zsh) and
// on Windows (PowerShell), which is where both shells are tried.
// VI: Chạy và Sao chép trên khối code của câu trả lời trong chat (DTD-1734), từ đầu tới cuối với Claude Code
// VI: giả: khối shell chạy trong tab terminal của worktree, hoặc của thư mục nhà bot với chat của bot, từng
// VI: dòng theo thứ tự; Sao chép có ở mọi khối; Chạy chỉ có ở khối shell đúng như chữ hiện ra, và không có khi
// VI: câu trả lời còn đang viết, cũng không có trong thẻ kế hoạch. Trên CI test này chạy ở macOS (zsh) và
// VI: Windows (PowerShell), là nơi thử cả hai shell.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { freePort } from './free-port.mjs';
import { stopDaemon } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, PORT, home, profile, bin, folder, app, pane, running;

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
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   await until('the pane', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   await pane.waitForLoadState('domcontentloaded');
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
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

const shownChat = () => pane.locator('[data-chat]:visible').first();
const input = () => pane.locator('[data-chat-input]:visible').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}
const block = (words) => shownChat().locator('[data-code-block]', { hasText: words });
const run = (words) => block(words).locator('[data-run-command]');
const copy = (words) => block(words).locator('[data-copy-command]');

// A file a command wrote, in lines. Windows PowerShell writes UTF-16 with `>>`.
// VI: File mà lệnh đã ghi, theo dòng. PowerShell trên Windows ghi UTF-16 khi dùng `>>`.
async function lines(file) {
   const bytes = await readFile(file).catch(() => Buffer.alloc(0));
   const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8');
   return text.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
}

before(async () => {
   PORT = await freePort();
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-commands-')));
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
   git(origin, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'first');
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
            { id: 'acme', path: repository.replaceAll('\\', '/'), displayName: 'acme-web', badgeColor: '#3b82f6', addedAt: 1, kind: 'git' },
         ],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');
});

after(async () => {
   stopDaemon(profile);
   // On Windows a killed Electron leaves its agents running and holding the folder; the tree goes too.
   // VI: Trên Windows, Electron bị kill để lại agent đang chạy giữ thư mục; dừng cả cây tiến trình.
   if (process.platform === 'win32' && running?.pid && running.exitCode === null) {
      try {
         execFileSync('taskkill', ['/PID', String(running.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {}
   }
   running?.kill('SIGKILL');
   server.closeAllConnections();
   server.close();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('Run is on the shell blocks that are what they look like, Copy on every block', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Say hello');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await shownChat().getByText(/Echo: Say hello/).waitFor();
   await send('show the commands');
   await shownChat().getByText('Done.', { exact: true }).waitFor();
   await shownChat().locator('[data-turn-actions]').nth(1).waitFor();

   // A shell block of many lines, a one-liner of sh, and a one-liner with no language run.
   assert.equal(await run('echo first >> order.txt').count(), 1);
   assert.equal(await run('echo one-liner').count(), 1);
   assert.equal(await run('echo bare-one-liner').count(), 1);
   assert.equal(await run('pwd >> where.txt').count(), 1);
   // Two lines with no language, JSON and TypeScript do not; neither does a line with a hidden mark.
   for (const words of ['echo two-lines', '"name": "flowie"', 'const answer = 42;', 'Write-Output hidden']) {
      assert.equal(await block(words).count(), 1, words);
      assert.equal(await run(words).count(), 0, words);
   }
   // A block scrolled to the top of the chat stays clear of the toolbar's buttons. VI: Khối cuộn lên mép trên chat không nằm dưới nút của thanh công cụ.
   await block('echo first >> order.txt').evaluate((element) => element.scrollIntoView({ block: 'start' }));
   const bar = await shownChat().locator('[data-chat-toolbar]').boundingBox();
   for (const button of await block('echo first >> order.txt').locator('button').all()) {
      const box = await button.boundingBox();
      assert.ok(
         box.x + box.width <= bar.x || box.x >= bar.x + bar.width || box.y + box.height <= bar.y || box.y >= bar.y + bar.height,
         'a block button sits under the toolbar'
      );
   }
   // Every block can be copied, and what is copied is the text of the block.
   assert.equal(await shownChat().locator('[data-code-block]').count(), 9);
   assert.equal(await shownChat().locator('[data-copy-command]').count(), 9);
   // Windows gives the clipboard's line breaks back as CRLF. VI: Windows trả xuống dòng của clipboard dạng CRLF.
   const clipboard = async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).replaceAll('\r\n', '\n');
   await copy('echo first >> order.txt').click();
   await until('the block in the clipboard', async () => (await clipboard()).startsWith('echo first'));
   assert.equal(await clipboard(), 'echo first >> order.txt\necho second >> order.txt\necho third >> order.txt');
   await copy('Write-Output hidden').click();
   await until('the hidden-mark block in the clipboard', async () => (await clipboard()).startsWith('Write-Output'));
   assert.equal(await clipboard(), 'Write-Output hidden‮text');
   // Buttons have names for a screen reader. VI: Nút có tên cho trình đọc màn hình.
   assert.equal(await block('echo one-liner').getByRole('button', { name: 'Run in terminal' }).count(), 1);
   assert.equal(await block('echo one-liner').getByRole('button', { name: 'Copy' }).count(), 1);
});

test('Run types the block into a terminal tab of the worktree, line by line in order', async () => {
   await run('echo first >> order.txt').click();
   await pane.locator('[data-tab-kind="terminal"]').first().waitFor();
   await until('three lines in order', async () => (await lines(join(folder, 'order.txt'))).length >= 3);
   // One terminal runs the block once: nothing more comes after a moment. VI: Một terminal chạy khối một lần: sau một lúc không có thêm gì.
   await new Promise((resolve) => setTimeout(resolve, 3000));
   assert.deepEqual(await lines(join(folder, 'order.txt')), ['first', 'second', 'third']);
   // The tab shows the terminal, so the person sees the result. VI: Tab hiện terminal, nên người dùng thấy kết quả.
   await pane.locator('.xterm').first().waitFor({ state: 'visible' });

   // A loop of three lines goes on a continuation line in zsh; PowerShell has another syntax for it.
   // VI: Vòng lặp ba dòng đi qua dòng tiếp nối trong zsh; PowerShell có cú pháp khác.
   if (process.platform !== 'win32') {
      await pane.locator('[data-tab-kind="agent-session"]').first().click();
      await run('echo $n >> loop.txt').click();
      await until('the loop', async () => (await lines(join(folder, 'loop.txt'))).length >= 3);
      assert.deepEqual(await lines(join(folder, 'loop.txt')), ['1', '2', '3']);
   }

   // From the keyboard: the button takes focus and Enter presses it. VI: Từ bàn phím: nút nhận focus và Enter bấm nó.
   await pane.locator('[data-tab-kind="agent-session"]').first().click();
   await run('echo one-liner').focus();
   await pane.keyboard.press('Enter');
   await until('another terminal', async () => (await pane.locator('[data-tab-kind="terminal"]').count()) >= 2);
   // Nothing ran by itself: the block that was not pressed left no trace. VI: Không có gì tự chạy: khối chưa bấm không để lại dấu vết.
   await pane.locator('[data-tab-kind="agent-session"]').first().click();
   assert.deepEqual(await lines(join(folder, 'where.txt')), []);
});

test('there is no Run while the answer is still being written, and it comes when the answer ends', async () => {
   await send('write the commands slowly');
   await pane.locator('[data-working-for]').waitFor();
   await block('echo slow-one').waitFor();
   assert.equal(await pane.locator('[data-working-for]').count(), 1);
   assert.equal(await run('echo slow-one').count(), 0);
   // Copy is there already. VI: Sao chép đã có rồi.
   assert.equal(await copy('echo slow-one').count(), 1);
   await pane.locator('[data-working-for]').waitFor({ state: 'detached' });
   await run('echo slow-one').waitFor();
});

test('the plan in an approval card can be copied but not run', async () => {
   await send('plan with a command');
   await pane.getByText('Ready to start?').waitFor();
   const plan = pane.locator('[data-code-block]', { hasText: 'mv old.txt new.txt' });
   await plan.waitFor();
   assert.equal(await plan.locator('[data-copy-command]').count(), 1);
   assert.equal(await plan.locator('[data-run-command]').count(), 0);
   await pane.getByRole('button', { name: 'Approve plan' }).click();
   await shownChat().getByText('Plan approved.').waitFor();
   // Once answered, the card is a plain record. VI: Khi đã trả lời, thẻ chỉ còn là bản ghi.
   assert.equal(await run('mv old.txt new.txt').count(), 0);
});

test("Run in a bot's chat opens a terminal in the bot's home, and the person sees it", async () => {
   await pane.locator('[data-bots] button[aria-label="New bot or group"]').click();
   // The submenu is opened and chosen from with the keyboard: on a runner the real pointer sits outside the window, so a mouse
   // event into the menu is followed by a mouse-leave that closes it. VI: Mở và chọn submenu bằng bàn phím: trên runner con trỏ thật nằm ngoài cửa sổ, nên chuột vào menu bị theo sau bởi mouse-leave làm menu đóng.
   await pane.getByRole('button', { name: 'New bot', exact: true }).press('Enter');
   await pane.getByRole('button', { name: 'Start from scratch' }).press('Enter');
   const dialog = pane.locator('[data-new-bot]');
   await dialog.getByLabel('Name').fill('Nunu');
   await dialog.getByLabel('Name').press('Control+Enter');
   await pane.locator('[data-bot="Nunu"]').waitFor();
   await shownChat().getByText('Hi! What should I start on?').waitFor();
   await send('show the commands');
   await shownChat().getByText('Done.', { exact: true }).waitFor();
   await shownChat().locator('[data-turn-actions]').nth(1).waitFor();
   assert.equal(await run('echo first >> order.txt').count(), 1);
   assert.equal(await run('echo two-lines').count(), 0);

   await run('pwd >> where.txt').click();
   const bot = pane.locator('[data-bot="Nunu"]');
   await bot.locator('[data-tab-kind="terminal"]').waitFor();
   await bot.locator('.xterm').first().waitFor({ state: 'visible' });
   const botHome = join(home, 'bots', 'nunu');
   // where.txt in the bot's home, with anything in it, shows the terminal opened there; its text is not compared, as Windows
   // PowerShell writes `pwd` as a table cut to the terminal's width. On a miss the error carries what the terminal shows.
   // VI: where.txt nằm trong nhà bot và có nội dung là đủ chứng minh terminal mở ở đó; không so chữ vì Windows PowerShell ghi `pwd`
   // thành bảng cắt theo độ rộng terminal. Khi hụt, lỗi kèm nội dung terminal đang hiện.
   await until('where.txt written in the bot home', async () => (await lines(join(botHome, 'where.txt'))).length > 0).catch(
      async (error) => {
         const shown = await bot.locator('.xterm').first().innerText().catch((cause) => `(unreadable: ${cause.message})`);
         const files = await readdir(botHome).catch((cause) => `(unreadable: ${cause.message})`);
         throw new Error(`${error.message}\nterminal shows:\n${shown}\nfiles in ${botHome}: ${JSON.stringify(files)}`);
      }
   );
   // The chat is still there under its tab; the terminal tab closes. VI: Chat vẫn ở tab của nó; tab terminal đóng được.
   await bot.locator('[data-bot-chat="Home"]').click();
   await shownChat().getByText('Done.', { exact: true }).waitFor();
   await bot.getByRole('button', { name: 'Close terminal' }).click();
   assert.equal(await bot.locator('[data-tab-kind="terminal"]').count(), 0);

   // The multi-line block runs in order in the bot's home as well. VI: Khối nhiều dòng cũng chạy đúng thứ tự trong nhà bot.
   await run('echo first >> order.txt').click();
   await until('three lines in order', async () => (await lines(join(botHome, 'order.txt'))).length >= 3);
   await new Promise((resolve) => setTimeout(resolve, 3000));
   assert.deepEqual(await lines(join(botHome, 'order.txt')), ['first', 'second', 'third']);
   await quit();
});

// The Activity inbox end to end, with the stand-in `claude`: a permission request puts a to-do in
// the inbox and in the count on the bell; answering it clears them; a turn that finishes
// while the person looks elsewhere leaves an unread result on the page and on its row in the list;
// opening it reads it; Mark all read and Clear empty the page.
// VI: Hộp Activity từ đầu tới cuối, với `claude` giả: một lần xin quyền tạo to-do trong inbox, số đếm trên
// VI: chuông; trả lời xong thì hết; lượt xong khi người dùng đang xem chỗ khác để lại kết quả chưa
// VI: đọc trên trang và trên dòng của nó trong danh sách; mở ra thì đã đọc; Mark all read và Clear làm trang trống.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { bellCount, goToDesk, newWorktree, tabRows, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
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
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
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

const chat = () => pane.locator('[data-chat]').first();
const input = () => pane.locator('[data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-activity-')));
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

const activity = () => pane.locator('[data-activity]');
const navActivity = () => pane.getByRole('button', { name: /^Activity/ }).first();
const goToActivity = () => navActivity().click();
const activityCount = () => bellCount(pane);
// Says that `count` things need the person, '' for none. VI: Báo có `count` việc cần người dùng, '' là không có.
const needs = (count) => until(`${count || 'nothing'} needs the person`, async () => (await activityCount()) === count);

test('a permission request is a to-do in the inbox and counted on the bell', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Say hello');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await chat()
      .getByText(/Echo: Say hello/)
      .waitFor();
   await send('please write the notes');
   await chat().getByText('Claude wants to edit notes.md').waitFor();
   // Denied from the corner by its shortcut, from another page. VI: Từ chối từ góc bằng phím tắt, ở trang khác.
   await pane.getByRole('button', { name: 'Automations', exact: true }).click();
   await pane.locator('[data-reply-card]').getByText('Edit notes.md?').waitFor();
   // It comes forward once nobody types, and its shortcut works once it could be read. VI: Nó hiện ra khi không ai gõ, và phím tắt chạy khi đã đủ lâu để đọc.
   await pane.waitForFunction(() => !document.querySelector('[data-reply-card]').inert);
   await new Promise((resolve) => setTimeout(resolve, 700));
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'reply-edit.png') });
   await pane.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+N' : 'Control+Shift+N');
   await pane.locator('[data-reply-card]').waitFor({ state: 'detached' });
   await goToDesk(pane, 'Say-hello');
   await send('please write the notes');
   await chat().getByText('Claude wants to edit notes.md').waitFor();
   await needs('1');
   await goToActivity();
   await activity().getByText('Claude Code · Say hello wants your approval').waitFor();
   await activity().getByText('Edit notes.md?').waitFor();
   assert.equal(await activityCount(), '1');
   // A to-do stays unread whatever Mark all read says. VI: To-do vẫn chưa đọc dù bấm Mark all read.
   assert.equal(await activity().locator('[data-unread=true]').count(), 1);
   await pane.getByRole('button', { name: 'Automations', exact: true }).click();
   await chat().waitFor({ state: 'hidden' });
   await pane.keyboard.press('Control+Shift+A');
   await chat().waitFor();
   await goToActivity();
   await activity().getByText('Claude Code · Say hello wants your approval').click();
   await pane.getByRole('button', { name: 'Allow for this session' }).click();
   await chat().getByText('Done writing.').waitFor();
   await needs('');
});

test('an agent out of sight is answered from the corner card, which waits while the person types', async () => {
   const card = pane.locator('[data-reply-card]');
   assert.equal(await card.count(), 0, 'nothing to answer');
   await send('ask me the questions');
   await chat().locator('[data-approval]').waitFor();
   assert.equal(await card.count(), 0, 'the chat is in sight');
   await pane.getByRole('button', { name: 'Automations', exact: true }).click();
   await card.waitFor();
   await pane.waitForFunction(() => !document.querySelector('[data-reply-card]').inert);
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'reply-card.png') });
   await pane.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
   await pane.keyboard.type('some words');
   assert.equal(await card.evaluate((one) => one.inert), true);
   assert.equal(await pane.evaluate(() => document.activeElement.closest('[data-reply-card]')), null, 'the focus stays');
   await pane.keyboard.press('Escape');
   await pane.waitForFunction(() => !document.querySelector('[data-reply-card]').inert);
   await card.getByRole('button', { name: 'Hide card' }).click();
   await card.waitFor({ state: 'detached' });
   await needs('1');
   await goToActivity();
   await activity().getByText('Claude Code · Say hello wants your approval').click();
   // In front its card says enough; behind another tile the whole tile does. VI: Ở trước thì thẻ hỏi là đủ; khi ô khác ở trước thì cả ô báo.
   const tile = pane.locator('[data-tile][data-tab-kind="agent-session"]:visible');
   assert.equal(await tile.getAttribute('data-ask'), null);
   await pane.getByRole('button', { name: 'Split right' }).click();
   await pane.locator('[data-tile][data-tab-kind="agent-session"][data-ask]:visible').waitFor();
   // A computer without a graphics card gets few steps a second, any other a light that turns without a stop.
   // VI: Máy không có card đồ hoạ thì mỗi giây chỉ có vài bước, máy khác thì ánh sáng quay liên tục.
   const light = () => tile.locator(':scope > .light > i').evaluate((one) => (({ animationName, animationTimingFunction }) => [one.checkVisibility(), animationName, animationTimingFunction])(getComputedStyle(one)));
   for (const [drawn, moves] of [[true, ['orbit', 'steps(26)']], [false, ['spin', 'linear']]]) {
      await app.evaluate(({ webContents }, drawn) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:software-drawn', drawn), drawn);
      await until('the light', async () => JSON.stringify(await light()) === JSON.stringify([true, ...moves]));
   }
   await tile.locator('[data-tile-bar]').click({ position: { x: 60, y: 10 } });
   await pane.locator('[data-tile][data-tab-kind="agent-session"]:not([data-ask]):visible').waitFor();
   await chat().getByRole('button', { name: 'Skip' }).click();
   await needs('');
});

test('a turn that ends while the person looks elsewhere leaves an unread result; opening it reads it', async () => {
   await send('a slow one');
   await chat().getByText(/word3/).waitFor();
   await goToActivity();
   // The earlier turn's result is already read; the slow one arrives unread.
   // VI: Kết quả lượt trước đã đọc; lượt chậm tới ở trạng thái chưa đọc.
   const fresh = activity().locator('[data-unread=true]');
   await fresh.waitFor({ timeout: 20_000 });
   assert.equal(await fresh.count(), 1);
   assert.match(await fresh.innerText(), /Claude Code finished · Say hello\nDone in \d+s/);
   assert.equal(await activityCount(), '1');
   // Its row in the list says so too. VI: Dòng của nó trong danh sách cũng báo như vậy.
   const unread = tabRows(pane, 'agent-session').and(pane.locator('[data-state="done"]'));
   await unread.waitFor();
   await fresh.click();
   await chat()
      .getByText(/word59/)
      .last()
      .waitFor();
   await unread.waitFor({ state: 'detached' });
   assert.equal(await activityCount(), '');
});

test('Mark all read reads the results, Clear empties the page, and results survive a restart', async () => {
   await send('a slow one');
   await chat().getByText(/word3/).last().waitFor();
   await goToActivity();
   await activity().locator('[data-unread=true]').waitFor({ timeout: 20_000 });
   await activity().getByRole('button', { name: 'Mark all read' }).click();
   assert.equal(await activity().locator('[data-unread=true]').count(), 0);
   await quit();
   await launch();
   await goToActivity();
   await activity().getByText('Claude Code finished · Say hello').waitFor();
   await activity().getByRole('button', { name: 'Clear' }).click();
   await activity().getByText('You’re all caught up').waitFor();
   await quit();
});

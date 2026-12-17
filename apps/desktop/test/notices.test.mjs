// Notifications end to end with the fake Claude Code: a permission request and a finished turn show
// a notice while no Flowie window has focus, none while one has or in the quiet hours set in Settings,
// and a click opens the chat or the bot. Notices go to FLOWIE_NOTIFY_LOG instead of being looked at.
// The gathering, the quiet hours across midnight and the first look that tells nothing are checked
// without the app.
// VI: Thông báo từ đầu tới cuối với Claude Code giả: yêu cầu cấp quyền và lượt đã xong hiện thông báo khi không
// VI: có cửa sổ Flowie nào được focus, không hiện khi có hoặc trong giờ yên lặng đặt ở Settings, và cú bấm mở đúng
// VI: chat hay bot. Thông báo được ghi vào FLOWIE_NOTIFY_LOG để kiểm. Việc gộp, giờ yên lặng qua nửa đêm và lần
// VI: nhìn đầu không báo gì được kiểm mà không cần app.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { connect as pipeConnect } from 'node:net';
import { stopDaemon } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { appKeyOf } from './app-key.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

async function until(what, read) {
   for (let turn = 0; turn < 200; turn += 1) {
      if (await read()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   throw new Error(`not seen: ${what}`);
}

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
         FLOWIE_NOTIFY_LOG: join(home, 'notices.log'),
         FLOWIE_NOTIFY_GATHER_MS: '300',
         FLOWIE_NOTIFY_FOCUS: 'test',
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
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

const chat = () => pane.locator('[data-chat]').first();
const input = () => pane.locator('[data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

before(async () => {
   PORT = await freePort();
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-notices-')));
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

// Calls the daemon as the app does, to turn mobile on and make pairing codes.
// VI: Gọi daemon như app, để bật mobile và tạo mã ghép đôi.
async function daemonCall(method, ...args) {
   const { pipe } = JSON.parse(await readFile(join(profile, 'daemon.json'), 'utf8'));
   const token = await appKeyOf(app);
   return new Promise((resolve, reject) => {
      const socket = pipeConnect(pipe);
      let rest = '';
      socket.setEncoding('utf8');
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token, role: 'app' })}\n`));
      socket.on('data', (chunk) => {
         rest += chunk;
         for (let end; (end = rest.indexOf('\n')) >= 0; ) {
            const message = JSON.parse(rest.slice(0, end));
            rest = rest.slice(end + 1);
            if (message.type === 'welcome') socket.write(`${JSON.stringify({ type: 'call', id: 1, method, args })}\n`);
            else if (message.type === 'result') (socket.destroy(), resolve(message.value));
            else if (message.type === 'error') (socket.destroy(), reject(new Error(message.error.message)));
         }
      });
   });
}


process.env.FLOWIE_NOTIFY_GATHER_MS = '300';
const { Notices, quiet } = createRequire(import.meta.url)('../dist/ai/notices.js');
const shownChat = () => pane.locator('[data-chat]:visible').first();
const logged = async () => {
   try {
      return (await readFile(join(home, 'notices.log'), 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
   } catch {
      return [];
   }
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('notices are gathered, skipped while focused or quiet, and the first look tells nothing', async () => {
   const settings = { needs: true, done: true, failed: true, quietFrom: '', quietTo: '' };
   let focused = false;
   const shown = [];
   const notices = new Notices({ settings: () => settings, focused: () => focused, show: (notice) => shown.push(notice), open: () => {} });
   const need = (id) => ({ kind: 'approval', chatId: 'c', worktreeId: 'w', worktree: 'Say-hello', agent: 'claude', approvalId: id, tool: 'Bash', detail: 'pnpm test', at: 1 });
   notices.needs([need('a')]);
   await wait(400);
   assert.equal(shown.length, 0);
   notices.needs([need('a'), need('b')]);
   notices.result({ chatId: 'c', worktreeId: 'w', worktree: 'Say-hello', agent: 'codex', failed: false, text: 'Done.', at: 2 });
   await wait(400);
   assert.equal(shown.length, 1);
   assert.equal(shown[0].title, '1 việc cần bạn');
   assert.deepEqual(shown[0].place, { activity: true });
   focused = true;
   notices.needs([need('a'), need('b'), need('c')]);
   await wait(400);
   assert.equal(shown.length, 1);
   assert.equal(quiet({ ...settings, quietFrom: '22:00', quietTo: '07:00' }, new Date(2027, 0, 1, 23, 30)), true);
   assert.equal(quiet({ ...settings, quietFrom: '22:00', quietTo: '07:00' }, new Date(2027, 0, 1, 6, 59)), true);
   assert.equal(quiet({ ...settings, quietFrom: '22:00', quietTo: '07:00' }, new Date(2027, 0, 1, 12, 0)), false);
   assert.equal(quiet({ ...settings, quietFrom: '12:00', quietTo: '13:00' }, new Date(2027, 0, 1, 12, 30)), true);
   assert.equal(quiet(settings, new Date()), false);
});

test('a permission request and a finished turn notify while Flowie is not in front, and not while it is', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Say hello');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await shownChat().getByText(/Echo: Say hello/).waitFor();
   await daemonCall('app.focus', false);
   await send('write the notes');
   await until('the request notice', async () => (await logged()).some(({ title }) => title === 'Claude Code cần bạn · Say-hello'));
   const request = (await logged()).find(({ title }) => title === 'Claude Code cần bạn · Say-hello');
   assert.match(request.body, /notes\.md/);
   assert.ok(request.place.chatId);
   await pane.getByRole('button', { name: 'Allow', exact: true }).click();
   await until('the done notice', async () => (await logged()).some(({ title }) => title === 'Claude Code đã xong · Say-hello'));
   // Focused: nothing. VI: Đang focus: không báo gì.
   await daemonCall('app.focus', true);
   const before = (await logged()).length;
   await send('write the notes');
   await pane.getByRole('button', { name: 'Allow', exact: true }).waitFor();
   await wait(1000);
   assert.equal((await logged()).length, before);
   await pane.getByRole('button', { name: 'Allow', exact: true }).click();
   await shownChat().getByText('Done writing.').last().waitFor();
});

test('quiet hours and switches in Settings stop notices', async () => {
   await pane.getByRole('button', { name: 'Settings', exact: true }).last().click();
   await pane.getByRole('switch', { name: 'An agent finished' }).click();
   const now = new Date();
   const at = (minutes) => {
      const time = new Date(now.getTime() + minutes * 60_000);
      return `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
   };
   await pane.getByLabel('From', { exact: true }).fill(at(-30));
   await pane.getByLabel('To', { exact: true }).fill(at(30));
   await until('the saved settings', async () => {
      const { notifications } = JSON.parse(await readFile(join(profile, 'ai-workspace.json'), 'utf8')).settings;
      return notifications?.done === false && notifications?.quietFrom === at(-30) && notifications?.quietTo === at(30);
   });
   await pane.locator('[data-current]', { hasText: 'Say-hello' }).click();
   await daemonCall('app.focus', false);
   const before = (await logged()).length;
   await send('write the notes');
   await pane.getByRole('button', { name: 'Allow', exact: true }).waitFor();
   await wait(1000);
   assert.equal((await logged()).length, before);
   await pane.getByRole('button', { name: 'Allow', exact: true }).click();
   await shownChat().getByText('Done writing.').last().waitFor();
});

test('a click opens the chat, or the bot, in the app', async () => {
   const request = (await logged()).find(({ title }) => title === 'Claude Code cần bạn · Say-hello');
   await pane.getByRole('button', { name: /^Activity/ }).click();
   await pane.locator('[data-activity]').waitFor();
   await daemonCall('notify.open', request.place);
   await shownChat().getByText(/Echo: Say hello/).waitFor();
   const bot = await daemonCall('bots.create', { name: 'Nunu' });
   await daemonCall('notify.open', { botId: bot.id });
   await pane.locator('[data-bot="Nunu"]').waitFor();
   await daemonCall('notify.open', { activity: true });
   await pane.locator('[data-activity]').waitFor();
   await quit();
});

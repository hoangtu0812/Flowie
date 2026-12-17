// Agents in terminals, after Orca's agent hooks: Claude Code started by Flowie runs Flowie's hooks, so the
// daemon knows when it works, waits for approval (a to-do, a notification and the phone's Activity) and
// ends a turn; "Continue in chat" hands the session to a native chat with what was said; and a terminal
// whose daemon was killed, as on a restart, comes back with its screen and resumes the same session.
// VI: Agent trong terminal, theo agent hooks của Orca: Claude Code do Flowie mở chạy hook của Flowie, nên daemon biết
// VI: khi nào nó làm việc, chờ duyệt (to-do, thông báo và Activity của điện thoại) và xong lượt; "Continue in chat"
// VI: chuyển phiên sang chat native cùng những gì đã nói; và terminal có daemon bị tắt đột ngột, như khi khởi động
// VI: lại máy, quay lại cùng màn hình và resume đúng phiên đó.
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
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-hooks-')));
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
   folder = join(home, 'workspaces', 'acme-web', 'Hooks');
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



const logged = async () => {
   try {
      return (await readFile(join(home, 'notices.log'), 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
   } catch {
      return [];
   }
};
const terminal = () => pane.locator('.xterm:visible').first();
const screenText = () => terminal().locator('.xterm-rows').innerText();
async function type(text) {
   await terminal().click();
   await pane.keyboard.type(text);
   await pane.keyboard.press('Enter');
}
const statusOf = async () => (await daemonCall('pty.agents')).find((status) => status.agent === 'claude');
let sessionId;

test('Claude Code in a terminal reports through its hooks: working, waiting for approval, done', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] input').first().fill('Hooks');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await pane.getByRole('button', { name: 'New tab' }).first().click();
   await pane.getByRole('button', { name: 'Claude Code in a terminal' }).click();
   await until('the session', async () => /new session [\w-]+/.test(await screenText()));
   await until('the hook', async () => !!(await statusOf())?.sessionId);
   sessionId = (await statusOf()).sessionId;
   assert.match(await screenText(), new RegExp(`new session ${sessionId}`));
   await daemonCall('app.focus', false);
   await type('please write the notes');
   await until('blocked', async () => (await statusOf())?.state === 'blocked');
   assert.equal((await statusOf()).detail, 'Claude needs your permission to use Write');
   // The computer's notification says it. VI: Thông báo của máy báo điều đó.
   await until('the notice', async () => (await logged()).some((notice) => /Claude Code cần bạn/.test(notice.title)));
   await daemonCall('app.focus', true);
   await pane.getByRole('button', { name: '1 needs you' }).waitFor();
   await type('y');
   await terminal().getByText('Wrote notes.md').waitFor();
   await until('done', async () => (await statusOf())?.state === 'done');
   await pane.getByRole('button', { name: '1 needs you' }).waitFor({ state: 'detached' });
});

test('a terminal whose daemon was killed comes back with its screen and resumes the same session', async () => {
   // The screen reaches the disk within two seconds. VI: Màn hình được ghi xuống đĩa trong hai giây.
   await new Promise((resolve) => setTimeout(resolve, 2500));
   stopDaemon(profile);
   if (process.platform === 'win32') {
      try {
         execFileSync('taskkill', ['/PID', String(running.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {}
   }
   running.kill('SIGKILL');
   await once(running, 'exit').catch(() => {});
   await launch();
   await pane.getByText('Hooks', { exact: true }).first().click();
   await until('the restored screen', async () => /Restored from/.test(await screenText().catch(() => '')));
   const text = await screenText();
   assert.match(text, /Wrote notes\.md/);
   await until('the resumed session', async () => new RegExp(`resumed session ${sessionId}`).test(await screenText()));
   await until('the hook again', async () => (await statusOf())?.sessionId === sessionId);
});

test('Continue in chat stops the terminal agent and resumes its session in a native chat', async () => {
   await type('hello there');
   await terminal().getByText('Echo: hello there').waitFor();
   const terminals = await pane.locator('[data-tab-kind=terminal]').count();
   await pane.locator('[data-continue-in-chat]').click();
   const chat = pane.locator('[data-chat]:visible').first();
   await chat.getByText('Continued from the terminal.').waitFor();
   // What was said in the terminal comes along. VI: Những gì đã nói trong terminal được mang theo.
   await chat.getByText('please write the notes').first().waitFor();
   await chat.getByText('Echo: hello there').first().waitFor();
   const input = pane.locator('[data-chat-input]:visible').first();
   await input.fill('go on');
   await input.press('Enter');
   await chat.getByText(new RegExp(`Echo: go on .*resumed ${sessionId}`)).waitFor();
   // Only the agent's terminal closed; any other terminal stays. VI: Chỉ terminal của agent đóng; terminal khác vẫn còn.
   assert.equal(await pane.locator('[data-tab-kind=terminal]').count(), terminals - 1);
   await quit();
});

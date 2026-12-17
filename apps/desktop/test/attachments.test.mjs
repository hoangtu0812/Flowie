// Attachments and chat names end to end with the fake Claude Code: a picked image and a text file go
// with a message (the image as an image block, the file by its path), the bubble shows them after a
// reload, files over the limit are refused, and a chat tab is named from its first request and can be
// renamed by double-click.
// VI: Đính kèm và tên chat từ đầu tới cuối với Claude Code giả: ảnh và file chữ được chọn đi cùng tin nhắn (ảnh
// VI: thành khối ảnh, file qua đường dẫn), bong bóng vẫn hiện chúng sau khi mở lại, file vượt giới hạn bị từ chối,
// VI: và tab chat được đặt tên theo yêu cầu đầu tiên, đổi tên được bằng bấm đúp.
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
         FLOWIE_CODEX_PATH: join(APP, 'test', 'fixtures', 'fake-codex.mjs'),
         FAKE_CODEX_LOG: join(home, 'codex.log'),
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
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-attach-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   // Both stand-ins go on PATH, so a computer without the real Codex still finds one.
   // VI: Cả hai bản giả nằm trên PATH, để máy không có Codex thật vẫn tìm thấy.
   for (const [name, fake] of [
      ['claude', FAKE],
      ['codex', join(APP, 'test', 'fixtures', 'fake-codex.mjs')],
   ]) {
      if (process.platform === 'win32') {
         await writeFile(join(bin, `${name}.cmd`), `@node "${fake}" %*\r\n`);
      } else {
         await writeFile(join(bin, name), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
         await chmod(join(bin, name), 0o755);
      }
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



const shownChat = () => pane.locator('[data-chat]:visible').first();
// A 1×1 PNG. VI: Ảnh PNG 1×1.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('an image and a file go with a message: the image as an image, the file by its path', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Fix the checkout VAT for EU promo codes please');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await shownChat().getByText(/Echo: Fix the checkout/).waitFor();
   // The tab is named from the first request. VI: Tab được đặt tên theo yêu cầu đầu tiên.
   await pane.locator('[data-tab-kind="agent-session"]').getByText('Fix the checkout VAT for EU promo codes…').waitFor();
   await pane.locator('[data-attach-input]').setInputFiles([
      { name: 'screen.png', mimeType: 'image/png', buffer: PNG },
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('VAT must apply before discounts.\n') },
   ]);
   await pane.locator('[data-attached] [data-attachment="screen.png"] img').waitFor();
   await pane.locator('[data-attached] [data-attachment="notes.txt"]').waitFor();
   await send('look at these');
   await shownChat().getByText(/Echo: look at these/).waitFor();
   const log = await readFile(join(home, 'fake.log'), 'utf8');
   assert.match(log, new RegExp(`images 1 image/png:${PNG.toString('base64').length}`));
   // The file goes by its path, which the agent reads itself. VI: File đi bằng đường dẫn, agent tự đọc.
   await shownChat().getByText(/notes\.txt: .*ai-attachments/).waitFor();
   await shownChat().locator('[data-sent-attachments] [data-attachment="screen.png"] img').waitFor();
   await shownChat().locator('[data-sent-attachments] [data-attachment="notes.txt"]').getByText('notes.txt').waitFor();
   assert.equal(await pane.locator('[data-attached]').count(), 0);
});

test('files over the limit are refused, and a removed file does not go', async () => {
   await pane.locator('[data-attach-input]').setInputFiles([{ name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(6 * 1024 * 1024) }]);
   await pane.getByText(/huge\.png (lớn hơn 5 MB|is over 5 MB)/).waitFor();
   await pane.keyboard.press('Escape');
   await pane.locator('[data-attach-input]').setInputFiles([{ name: 'drop-me.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
   await pane.getByRole('button', { name: 'Remove drop-me.txt' }).click();
   await send('nothing attached');
   await shownChat().getByText(/Echo: nothing attached/).waitFor();
   assert.doesNotMatch(await readFile(join(home, 'fake.log'), 'utf8'), /drop-me\.txt/);
});

test('Codex gets an attached image as a local image', async () => {
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('codex');
   await pane.locator('[role=dialog] input').first().fill('Codex look');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await pane.locator('[data-chat]:visible [data-chat-input]').waitFor();
   await pane.locator('[data-chat]:visible [data-attach-input]').setInputFiles([{ name: 'shot.png', mimeType: 'image/png', buffer: PNG }]);
   await pane.locator('[data-chat]:visible [data-attached] [data-attachment="shot.png"]').waitFor();
   await pane.locator('[data-chat]:visible [data-chat-input]').fill('see the shot');
   await pane.locator('[data-chat]:visible [data-chat-input]').press('Enter');
   await until('the image reached Codex', async () => /"type":"localImage","path":"[^"]*shot\.png"/.test(await readFile(join(home, 'codex.log'), 'utf8').catch(() => '')));
   await pane.locator('[data-current]', { hasText: 'Fix-the-checkout' }).first().click();
});

test('a tab renamed by double-click keeps its name, and the pictures come back after a restart', async () => {
   const tab = pane.locator('[data-tab-kind="agent-session"]').first();
   await tab.getByText('Fix the checkout VAT for EU promo codes…').dblclick();
   await tab.getByRole('textbox', { name: 'Tab name' }).fill('VAT fix');
   await pane.keyboard.press('Enter');
   await tab.getByText('VAT fix', { exact: true }).waitFor();
   await quit();
   await launch();
   await pane.locator('[data-tab-kind="agent-session"]').getByText('VAT fix', { exact: true }).waitFor();
   await pane.locator('[data-current]', { hasText: 'Fix-the-checkout' }).first().click().catch(() => {});
   await shownChat().locator('[data-sent-attachments] [data-attachment="screen.png"] img').waitFor();
   await quit();
});

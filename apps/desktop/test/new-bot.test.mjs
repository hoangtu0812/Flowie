// Making bots the ways Orca offers (DTD-1693): from a template, with an uploaded picture, and its
// schedules made turned off; from a template's link; and brought over from OpenClaw, where the new bot is
// told to read the old one.
// VI: Tạo bot theo các cách Orca đưa ra (DTD-1693): từ template, kèm ảnh tải lên, và lịch chạy được tạo ở trạng thái
// VI: tắt; từ link của template; và mang sang từ OpenClaw, khi bot mới được dặn đọc bot cũ.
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
         FLOWIE_IMPORT_HOME: join(home, 'import-home'),
         FLOWIE_BOT_TICK_MS: '1000',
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


const botHome = () => join(home, 'bots', 'nunu');
const homeColumn = () => pane.locator('[data-bot-home]');

// A small PNG of one color, made here so the test needs no image file. VI: PNG nhỏ một màu, tạo tại chỗ để test không cần file ảnh.
function png(size = 160) {
   const { deflateSync } = require('node:zlib');
   const crc = (bytes) => {
      let c = ~0;
      for (const byte of bytes) {
         c ^= byte;
         for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
      }
      return ~c >>> 0;
   };
   const chunk = (type, data) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(data.length, 0);
      head.write(type, 4, 'ascii');
      const tail = Buffer.alloc(4);
      tail.writeUInt32BE(crc(Buffer.concat([Buffer.from(type, 'ascii'), data])), 0);
      return Buffer.concat([head, data, tail]);
   };
   const ihdr = Buffer.alloc(13);
   ihdr.writeUInt32BE(size, 0);
   ihdr.writeUInt32BE(size, 4);
   ihdr[8] = 8;
   ihdr[9] = 2;
   const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 0x7a)]);
   const raw = Buffer.concat(Array.from({ length: size }, () => row));
   return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
   ]);
}

const require = createRequire(import.meta.url);
const openMenu = async (item) => {
   await pane.locator('[data-bots] button[aria-label="New bot or group"]').click();
   // The submenu is opened and chosen from with the keyboard: on a runner the real pointer sits outside the window, so a mouse
   // event into the menu is followed by a mouse-leave that closes it. VI: Mở và chọn submenu bằng bàn phím: trên runner con trỏ thật nằm ngoài cửa sổ, nên chuột vào menu bị theo sau bởi mouse-leave làm menu đóng.
   await pane.getByRole('button', { name: 'New bot', exact: true }).press('Enter');
   await pane.getByRole('button', { name: item }).press('Enter');
};
const botNamed = async (name) => (await daemonCall('bots.list')).find((bot) => bot.name === name);
// The log does not exist until the stand-in first runs, which is read as nothing yet.
// VI: Log chưa có cho tới khi bản giả chạy lần đầu, khi đó coi như chưa có gì.
const fakeLog = () => readFile(join(home, 'fake.log'), 'utf8').catch(() => '');

test('a template fills the dialog, an uploaded picture is kept, and its schedules come turned off', async () => {
   await mkdir(join(home, 'import-home', '.openclaw', 'workspace'), { recursive: true });
   await writeFile(join(home, 'import-home', '.openclaw', 'workspace', 'IDENTITY.md'), '# Identity\n\n- **Name:** Clawdia\n');
   await writeFile(join(home, 'import-home', '.openclaw', 'workspace', 'SOUL.md'), '# Soul\n\nCalm and precise.\n');
   await writeFile(join(home, 'face.png'), png());
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await openMenu('Browse templates');
   await pane.locator('[data-template="dependency-updates"]').click();
   await pane.locator('[data-template-detail]').getByText('Weekly dependency check').waitFor();
   await pane.getByRole('button', { name: 'Use template…' }).click();
   const dialog = pane.locator('[data-new-bot]');
   assert.equal(await dialog.getByLabel('Name').inputValue(), 'Dependency updates');
   assert.match(await dialog.getByLabel('Identity').inputValue(), /keep dependencies current/);
   await dialog.getByRole('button', { name: 'Change picture' }).click();
   await pane.getByLabel('Bot picture').setInputFiles(join(home, 'face.png'));
   await dialog.locator('[data-bot-picture="image"]').first().waitFor();
   await dialog.getByRole('button', { name: /^Create/ }).click();
   await pane.locator('[data-bot="Dependency updates"]').waitFor();
   const bot = await botNamed('Dependency updates');
   assert.equal(bot.picture.image, true);
   assert.match(bot.pictureUrl, /^data:image\/png;base64,/);
   const saved = await readFile(join(home, 'bots', 'dependency-updates', 'avatar.png'));
   assert.equal(saved.readUInt32BE(0), 0x89504e47);
   assert.deepEqual(
      bot.automations.map(({ name, enabled }) => [name, enabled]),
      [['Weekly dependency check', false]]
   );
   await pane.locator('[data-bot-row="Dependency updates"] [data-bot-picture="image"]').waitFor();
   await until('the first message', async () => /bot-first .*Dependency updates.*template.*turned off/.test(await fakeLog()));
   // The bot's own image heads its turns in the chat, with the mood as a badge (DTD-1733).
   // VI: Ảnh riêng của bot đứng đầu các lượt trong chat, với trạng thái là huy hiệu (DTD-1733).
   await pane.locator('[data-bot-row="Dependency updates"]').click();
   await pane.locator('[data-chat]:visible [data-turn-picture] [data-bot-picture="image"][data-mood="done"]').first().waitFor();
});

test('a template link fills the dialog with that template', async () => {
   const data = Buffer.from(JSON.stringify({ template: 'release-notes', name: 'Notes' })).toString('base64url');
   await openMenu('From a link…');
   await pane.getByLabel('Link').fill(`flowie://bot-template?d=${data}`);
   await pane.getByRole('dialog').getByRole('button', { name: 'Continue', exact: true }).click();
   const dialog = pane.locator('[data-new-bot]');
   assert.equal(await dialog.getByLabel('Name').inputValue(), 'Notes');
   await dialog.getByLabel('Name').press('Control+Enter');
   await pane.locator('[data-bot="Notes"]').waitFor();
   assert.match(await readFile(join(home, 'bots', 'notes', 'SOUL.md'), 'utf8'), /You draft release notes/);
   // Anything that is not a Flowie template link is turned away. VI: Thứ không phải link template của Flowie bị từ chối.
   await openMenu('From a link…');
   await pane.getByLabel('Link').fill('https://evil.example/x');
   await pane.getByText('This is not a Flowie bot template link.').waitFor();
   assert.equal(await pane.getByRole('dialog').getByRole('button', { name: 'Continue', exact: true }).isDisabled(), true);
   await pane.keyboard.press('Escape');
});

test('a bot from OpenClaw is found, and the new bot is told to read the old one', async () => {
   await openMenu('Import from another app…');
   const found = pane.locator('[data-importable]');
   await found.getByText('Clawdia').waitFor();
   await pane.getByRole('dialog').getByRole('button', { name: 'Continue', exact: true }).click();
   const dialog = pane.locator('[data-new-bot]');
   assert.equal(await dialog.getByLabel('Name').inputValue(), 'Clawdia');
   await dialog.getByText(/From OpenClaw/).waitFor();
   await dialog.getByLabel('Name').press('Control+Enter');
   await pane.locator('[data-bot="Clawdia"]').waitFor();
   await until('the import message', async () => /bot-first .*brought you over from OpenClaw.*openclaw.*workspace/.test(await fakeLog()));
   await quit();
});

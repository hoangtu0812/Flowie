// The `flowie` command on a computer without Node (DTD-1685): the shims run Flowie itself with
// --flowie-cli, commands answer as with Node, and a hook ends quietly.
// VI: Lệnh `flowie` trên máy không có Node (DTD-1685): shim chạy chính Flowie với --flowie-cli, lệnh trả lời như khi
// VI: có Node, và hook kết thúc lặng lẽ.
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
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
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
         FLOWIE_NOTIFY_LOG: join(home, 'notices.log'),
         FLOWIE_NOTIFY_GATHER_MS: '300',
         FLOWIE_NOTIFY_FOCUS: 'test',
         FLOWIE_CLI_RUNTIME: 'app',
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
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-cli-')));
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


const shim = () => join(profile, 'bin', process.platform === 'win32' ? 'flowie.cmd' : 'flowie');
// Only the system's own folders: no Node anywhere. VI: Chỉ thư mục của hệ thống: không có Node ở đâu cả.
const bare = () => ({
   ...process.env,
   PATH: process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\Windows', 'System32') : '/usr/bin:/bin',
   FLOWIE_HOME: profile,
});
const flowie = (args, input) =>
   process.platform === 'win32'
      ? execFileSync('cmd.exe', ['/d', '/c', shim(), ...args], { env: bare(), input, encoding: 'utf8', timeout: 60_000 })
      : execFileSync(shim(), args, { env: bare(), input, encoding: 'utf8', timeout: 60_000 });

test('without Node, the flowie shim runs Flowie itself and its commands answer', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await until('the shims', async () => existsSync(shim()));
   const text = await readFile(shim(), 'utf8');
   assert.match(text, /--flowie-cli --/);
   assert.doesNotMatch(text, /\bnode\b/);
   // The shims are written before the app answers the CLI, so the first call is retried until it does.
   // VI: Shim được ghi trước khi app trả lời CLI, nên lần gọi đầu được thử lại cho tới khi app trả lời.
   let worktrees;
   await until('the CLI answers', async () => {
      try {
         worktrees = JSON.parse(flowie(['worktree', 'list', '--json']));
         return true;
      } catch {
         return false;
      }
   });
   assert.ok(Array.isArray(worktrees));
   assert.ok(worktrees.some((one) => /acme-web/.test(JSON.stringify(one))));
   // Usage prints and says how to pass awkward text. VI: Hướng dẫn in ra và nói cách đưa chữ khó.
   assert.throws(() => flowie(['nonsense']), (error) => /--<option>-file/.test(String(error.stdout)));
   // A hook from an unknown place ends at once with nothing printed; Electron itself starts with an empty
   // line on Windows. VI: Hook từ nơi lạ kết thúc ngay, không in gì; riêng Electron in một dòng trống khi khởi động
   // VI: trên Windows.
   assert.equal(flowie(['hook', 'claude'], '{"hook_event_name":"Stop"}').trim(), '');
   const hooks = await readFile(join(profile, 'hooks', 'claude-settings.json'), 'utf8');
   assert.match(hooks, /--flowie-cli -- hook claude/);
   await quit();
});

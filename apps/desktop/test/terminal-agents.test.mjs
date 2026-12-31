// Agents in terminals: Claude Code started by Flowie runs Flowie's hooks, so the
// daemon knows when it works, waits for approval (a to-do, a notification and the phone's Activity) and
// ends a turn; "Continue in chat" hands the session to a native chat with what was said; and a terminal
// whose daemon was killed, as on a restart, comes back with its screen and resumes the same session.
// VI: Agent trong terminal: Claude Code do Flowie mở chạy hook của Flowie, nên daemon biết
// VI: khi nào nó làm việc, chờ duyệt (to-do, thông báo và Activity của điện thoại) và xong lượt; "Continue in chat"
// VI: chuyển phiên sang chat native cùng những gì đã nói; và terminal có daemon bị tắt đột ngột, như khi khởi động
// VI: lại máy, quay lại cùng màn hình và resume đúng phiên đó.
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
import { endApp, stopApp, stopDaemon } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { bellCount, callDaemon, newWorktree, openMenu, scrollUntil, tabRows, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

async function launch(env = {}) {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: FAKE,
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
         FLOWIE_MOBILE_PORT: String(PORT),
         FLOWIE_BOTS_DIR: join(home, 'bots'),
         FLOWIE_AUTOMATION_TICK_MS: '1000',
         FLOWIE_NOTIFY_LOG: join(home, 'notices.log'),
         FLOWIE_NOTIFY_GATHER_MS: '300',
         FLOWIE_NOTIFY_FOCUS: 'test',
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
         ...env,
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
   folder = join(home, 'workspaces', 'acme-web', 'Hooks');
});

after(() => endApp({ profile, running, server, folder: home }));

// Calls the daemon as the app does, to turn mobile on and make pairing codes.
// VI: Gọi daemon như app, để bật mobile và tạo mã ghép đôi.
const daemonCall = (method, ...args) => callDaemon(profile, app, method, ...args);



const logged = async () => {
   try {
      return (await readFile(join(home, 'notices.log'), 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
   } catch {
      return [];
   }
};
const terminal = () => pane.locator('[data-tile][data-front]:visible .xterm');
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
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] input').first().fill('Hooks');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await openMenu(pane, 'Claude Code');
   await pane.locator('[data-launcher]').getByRole('option', { name: 'Claude Code in a terminal' }).click();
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
   await until('it needs the person', async () => (await bellCount(pane)) === '1');
   await type('y');
   await terminal().getByText('Wrote notes.md').waitFor();
   await until('done', async () => (await statusOf())?.state === 'done');
   await until('nothing needs the person', async () => (await bellCount(pane)) === '');
});

test('a terminal whose daemon was killed comes back with its screen and resumes the same session', async () => {
   // The screen reaches the disk within two seconds. VI: Màn hình được ghi xuống đĩa trong hai giây.
   await new Promise((resolve) => setTimeout(resolve, 2500));
   // The app first: it starts another daemon as soon as it has lost one. VI: App trước: nó mở daemon khác ngay khi mất daemon.
   const ended = once(running, 'exit');
   stopApp(running);
   await ended;
   stopDaemon(profile);
   // Its daemon waits one millisecond for a terminal to end, so most are late. VI: Daemon này chỉ chờ một mili giây cho terminal dừng, nên phần lớn terminal đều trễ.
   await launch({ FLOWIE_TERMINAL_STOP_MS: '1' });
   // The tab of the agent is the one opened last. VI: Tab của agent là tab mở sau cùng.
   await tabRows(pane, 'terminal').last().locator('[data-row-open]').click();
   await scrollUntil('the restored screen', pane, /Wrote notes\.md[\s\S]*Restored from/, -100);
   await scrollUntil('the resumed session', pane, new RegExp(`resumed session ${sessionId}`), 100);
   await until('the hook again', async () => (await statusOf())?.sessionId === sessionId);
});

test('Continue in chat stops the terminal agent and resumes its session in a native chat', async () => {
   await type('hello there');
   await terminal().getByText('Echo: hello there').waitFor();
   const terminals = await tabRows(pane, 'terminal').count();
   // A terminal late to end keeps its session, so pressing again goes on. VI: Terminal dừng trễ vẫn giữ phiên, nên bấm lại là tiếp tục được.
   await pane.locator('[data-continue-in-chat]').click();
   const late = pane.getByText('A terminal did not stop');
   await late.or(pane.getByText('Continued from the terminal.')).first().waitFor();
   const wasLate = await late.count();
   console.log(`# the terminal was ${wasLate ? 'late' : 'in time'}`);
   if (wasLate) {
      await until('the end of the terminal', async () => (await screenText()).includes('[exited]'));
      await pane.locator('[data-continue-in-chat]').click();
   }
   // Another chat may stand beside it. VI: Có thể có một chat khác đứng cạnh.
   const chat = pane.locator('[data-tile][data-front]:visible [data-chat]');
   await chat.getByText('Continued from the terminal.').waitFor();
   // What was said in the terminal comes along. VI: Những gì đã nói trong terminal được mang theo.
   await chat.getByText('please write the notes').first().waitFor();
   await chat.getByText('Echo: hello there').first().waitFor();
   const input = chat.locator('[data-chat-input]');
   await input.fill('go on');
   await input.press('Enter');
   await chat.getByText(new RegExp(`Echo: go on .*resumed ${sessionId}`)).waitFor();
   // Only the agent's terminal closed; any other terminal stays. VI: Chỉ terminal của agent đóng; terminal khác vẫn còn.
   assert.equal(await tabRows(pane, 'terminal').count(), terminals - 1);
});

// The agent goes down with its terminal, so no hook and no shell says anything more (DTD-2212).
// VI: Agent mất cùng terminal của nó, nên không hook nào và không shell nào báo gì thêm (DTD-2212).
test('an agent whose terminal ended no longer waits or works, with its tab still open', async () => {
   await openMenu(pane, 'Claude Code');
   await pane.locator('[data-launcher]').getByRole('option', { name: 'Claude Code in a terminal' }).click();
   await until('the hook', async () => !!(await statusOf())?.sessionId);
   await type('please write the notes');
   await until('it needs the person', async () => (await bellCount(pane)) === '1');
   const { ptyId } = await statusOf();
   process.kill((await daemonCall('sessions.processes')).roots.find((root) => root.ptyId === ptyId).pid);
   await until('the end of the terminal', async () => (await screenText()).includes('[exited]'));
   await until('its agent at rest', async () => (await statusOf()).state === 'idle');
   await until('nothing needs the person', async () => (await bellCount(pane)) === '');
   await quit();
});

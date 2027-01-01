// Notifications end to end with the fake Claude Code: a permission request and a finished turn show
// a notice while no Flowie window has focus, none while one has or in the quiet hours set in Settings,
// and a click opens the chat. Notices go to FLOWIE_NOTIFY_LOG instead of being looked at.
// The gathering, the quiet hours across midnight and the first look that tells nothing are checked
// without the app.
// VI: Thông báo từ đầu tới cuối với Claude Code giả: yêu cầu cấp quyền và lượt đã xong hiện thông báo khi không
// VI: có cửa sổ Flowie nào được focus, không hiện khi có hoặc trong giờ yên lặng đặt ở Settings, và cú bấm mở đúng
// VI: chat. Thông báo được ghi vào FLOWIE_NOTIFY_LOG để kiểm. Việc gộp, giờ yên lặng qua nửa đêm và lần
// VI: nhìn đầu không báo gì được kiểm mà không cần app.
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
import { callDaemon, goToDesk, newWorktree, readJson, until } from './wait.mjs';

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
         FLOWIE_AUTOMATION_TICK_MS: '1000',
         FLOWIE_NOTIFY_LOG: join(home, 'notices.log'),
         FLOWIE_NOTIFY_GATHER_MS: '300',
         FLOWIE_NOTIFY_FOCUS: 'test',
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
   const rung = [];
   const notices = new Notices({ settings: () => settings, focused: () => focused, show: (notice) => shown.push(notice), open: () => {}, sound: (kind, place) => rung.push([kind, place.chatId ?? place.tabId ?? place.flow]) });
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
   // In front the app is told to sound instead, whatever notices are turned off, and never in the quiet hours: one or the other, not both.
   // VI: Ở phía trước thì app được báo để phát âm thay vào đó, dù loại thông báo nào đang tắt, và không trong giờ yên lặng: hoặc cái này hoặc cái kia, không cả hai.
   notices.heard('done', { tabId: 't' });
   assert.deepEqual(rung, []);
   focused = true;
   settings.failed = false;
   notices.needs([need('a'), need('b'), need('c')]);
   notices.result({ chatId: 'd', worktreeId: 'w', worktree: 'Say-hello', agent: 'codex', failed: true, text: '', at: 3 });
   notices.heard('done', { tabId: 't' });
   assert.deepEqual(rung, [['needs', 'c'], ['done', 'd'], ['done', 't']]);
   // What a flow asks is told once for each question, by the same sound. VI: Điều quy trình hỏi được báo một lần cho mỗi câu, bằng chính âm đó.
   const run = { id: 'f', worktreeId: 'w', task: { title: 'Fees' }, asks: [{ id: 'q', title: { vi: 'Deploy?', en: 'Deploy?' } }], steps: [] };
   notices.flows([run]);
   notices.flows([run]);
   assert.deepEqual(rung.splice(3), [['needs', 'f']]);
   // So is the question of a bot that its PM left open. VI: Câu hỏi của bot mà PM bỏ ngỏ cũng vậy.
   const left = { ...run, steps: [{ name: { vi: 'Code', en: 'Code' }, question: { id: 'q2', text: 'Which port?' } }] };
   notices.flows([left]);
   notices.flows([left]);
   assert.deepEqual(rung.splice(3), [['needs', 'f']]);
   // A step that waits for the network goes on by itself; one out of usage is told, as another agent may go on sooner (DTD-2473).
   // VI: Bước chờ mạng sẽ tự đi tiếp; bước hết hạn mức thì vẫn báo, vì agent khác có thể làm tiếp sớm hơn (DTD-2473).
   const by = (id, why) => ({ ...run, asks: [{ id, why, until: Date.now() + 60_000, title: { vi: 'x', en: 'x' } }] });
   notices.flows([by('q3', 'stuck')]);
   assert.equal(rung.length, 3);
   notices.flows([by('q4', 'limit')]);
   assert.deepEqual(rung.splice(3), [['needs', 'f']]);
   const now = new Date().getHours();
   Object.assign(settings, { quietFrom: `${now}:00`, quietTo: `${(now + 2) % 24}:00` });
   notices.heard('done', { tabId: 't' });
   notices.needs([need('e')]);
   assert.equal(rung.length, 3);
   Object.assign(settings, { failed: true, quietFrom: '', quietTo: '' });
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
   await newWorktree(pane);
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

// The pane draws from its preload's own world, so its AudioContext is counted there. VI: Pane vẽ từ thế giới riêng của preload, nên đếm AudioContext ở đó.
const inPane = (code) => app.evaluate(({ webContents }, code) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).executeJavaScriptInIsolatedWorld(999, [{ code }]), code);
const rings = () => inPane('window.rings');

test('a sound tells of an agent in another tile while Flowie is in front: off at first, once for several, and never with a notice (DTD-2271)', async () => {
   await inPane('window.rings = 0; { const Real = AudioContext; window.AudioContext = class extends Real { constructor() { super(); window.rings += 1; } }; } 0');
   const { chatId } = (await logged()).find(({ title }) => title === 'Claude Code cần bạn · Say-hello').place;
   const say = (text) => daemonCall('chat.message', chatId, text);
   const echoes = (count) => until(`${count} answers`, async () => (await pane.getByText(/^Echo: ring/).count()) >= count);
   const openAgents = async () => {
      await pane.getByRole('button', { name: 'Settings menu' }).click();
      await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
      await pane.locator('[data-settings-section="agents"]').click();
      await pane.getByRole('switch', { name: 'Sound when an agent finishes' }).waitFor();
   };
   const back = () => pane.getByRole('button', { name: 'Back to app' }).click();
   const notices = (await logged()).length;

   await openAgents();
   for (const name of ['Sound when an agent needs you', 'Sound when an agent finishes']) assert.equal(await pane.getByRole('switch', { name }).getAttribute('aria-checked'), 'false', name);
   await say('ring off');
   await wait(1500);
   assert.equal(await rings(), 0, 'off until chosen');
   await pane.getByRole('button', { name: 'Listen Sound when an agent finishes' }).click();
   assert.equal(await rings(), 1, 'tried out');
   for (const name of ['Sound when an agent needs you', 'Sound when an agent finishes']) await pane.getByRole('switch', { name }).click();
   await until('the switches are saved', async () => {
      const agents = (await readJson(join(profile, 'ai-workspace.json')))?.settings?.agents;
      return agents?.soundNeeds && agents?.soundDone;
   });
   await pane.getByRole('switch', { name: 'Sound when an agent finishes' }).scrollIntoViewIfNeeded();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'settings-sounds.png') });
   await say('ring now');
   await until('the turn is heard', async () => (await rings()) === 2);
   // Two that end at once, told as the daemon tells them. VI: Hai agent xong cùng lúc, báo đúng như daemon báo.
   await wait(1600);
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      for (const [kind, tabId] of [['done', 'a'], ['done', 'b'], ['needs', 'c'], ['done', 'd'], ['needs', 'e']]) view.send('ai:notify:sound', { kind, place: { tabId } });
   });
   await wait(300);
   assert.equal(await rings(), 4, 'once for those that finished, once for those that wait');

   // The tile in use stays silent. VI: Ô đang dùng thì im lặng.
   await wait(1600);
   await back();
   await shownChat().waitFor();
   await say('ring here');
   await echoes(3);
   await wait(500);
   assert.equal(await rings(), 4, 'the chat in the tile in use');
   assert.equal((await logged()).length, notices, 'no notice for what was in front');

   await daemonCall('app.focus', false);
   await openAgents();
   await say('ring behind');
   await until('its notice', async () => (await logged()).length > notices);
   assert.equal(await rings(), 4, 'a notice and no sound');
   await daemonCall('app.focus', true);
   await back();
});

test('quiet hours and switches in Settings stop notices', async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="notifications"]').click();
   await pane.getByRole('switch', { name: 'An agent finished' }).click();
   const now = new Date();
   const at = (minutes) => {
      const time = new Date(now.getTime() + minutes * 60_000);
      return `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
   };
   await pane.getByLabel('From', { exact: true }).fill(at(-30));
   await pane.getByLabel('To', { exact: true }).fill(at(30));
   await until('the saved settings', async () => {
      const notifications = (await readJson(join(profile, 'ai-workspace.json')))?.settings?.notifications;
      return notifications?.done === false && notifications?.quietFrom === at(-30) && notifications?.quietTo === at(30);
   });
   // Settings hides the worktree sidebar; Back to app brings it back. VI: Settings ẩn sidebar worktree; Back to app hiện lại.
   await pane.getByRole('button', { name: 'Back to app' }).click();
   await goToDesk(pane, 'Say-hello');
   await daemonCall('app.focus', false);
   const before = (await logged()).length;
   await send('write the notes');
   await pane.getByRole('button', { name: 'Allow', exact: true }).waitFor();
   await wait(1000);
   assert.equal((await logged()).length, before);
   await pane.getByRole('button', { name: 'Allow', exact: true }).click();
   await shownChat().getByText('Done writing.').last().waitFor();
});

test('a click opens the chat in the app', async () => {
   const request = (await logged()).find(({ title }) => title === 'Claude Code cần bạn · Say-hello');
   await pane.getByRole('button', { name: /^Activity/ }).click();
   await pane.locator('[data-activity]').waitFor();
   await daemonCall('notify.open', request.place);
   await shownChat().getByText(/Echo: Say hello/).waitFor();
   await daemonCall('notify.open', { activity: true });
   await pane.locator('[data-activity]').waitFor();
   await quit();
});

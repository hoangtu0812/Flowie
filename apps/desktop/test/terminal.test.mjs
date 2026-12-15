import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { _electron } from '@playwright/test';
import { installAgent } from '../ci/agent/install.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const PANE = pathToFileURL(join(APP, 'workspace.html')).href;
const windows = process.platform === 'win32';
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const cleanups = [];
let FLOWIE, home, workspace, missing, app, running;

// Waits because programs, and Windows most of all, need time to start.
// VI: Phải chờ vì chương trình cần thời gian khởi động, nhất là trên Windows.
async function until(what, read, accept) {
   let value;
   for (let turn = 0; turn < 300; turn += 1) {
      value = await read();
      if (accept(value)) return value;
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   throw new Error(`not seen: ${what}\n${JSON.stringify(value)}`);
}
const inPane = (code) =>
   app.evaluate(
      ({ webContents }, { url, script }) =>
         webContents
            .getAllWebContents()
            .find((contents) => contents.getURL() === url)
            ?.executeJavaScript(script),
      { url: PANE, script: code }
   );
const click = (selector) => inPane(`document.querySelector(${JSON.stringify(selector)}).click()`);
const text = (selector) =>
   inPane(`((found) => (found?.checkVisibility() && found.innerText) || '')
      (document.querySelector(${JSON.stringify(selector)}))`);
// Lines of the terminal follow each other without a break where a long one wraps.
// VI: Dòng dài bị ngắt trong terminal thì nối liền lại.
const screen = () =>
   inPane(
      `[...document.querySelectorAll('#screens > :not([hidden]) .xterm-rows > div')]
         .map((row) => row.textContent.replaceAll('\\u00a0', ' ')).join('')`
   );
const sees = (what, pattern) => until(what, screen, (value) => pattern.test(value));
const status = (value) =>
   until(
      value,
      () => text('#status'),
      (seen) => seen === value
   );
const send = (...events) =>
   app.evaluate(
      ({ webContents }, { url, list }) => {
         const pane = webContents.getAllWebContents().find((entry) => entry.getURL() === url);
         for (const event of list) pane.sendInputEvent(event);
      },
      { url: PANE, list: events }
   );
const type = (value) => send(...[...value].map((keyCode) => ({ type: 'char', keyCode })));
const press = (keyCode, ...modifiers) =>
   send(
      { type: 'keyDown', keyCode, modifiers },
      ...(keyCode === 'Enter' ? [{ type: 'char', keyCode: '\r', modifiers }] : []),
      { type: 'keyUp', keyCode, modifiers }
   );
// Answers the app's questions, and keeps what it asked and told.
// VI: Trả lời các câu hỏi của app, và giữ lại những gì app đã hỏi và báo.
const answer = (choice) =>
   app.evaluate(({ dialog }, response) => {
      globalThis.asked = [];
      dialog.showMessageBoxSync = (options) => (globalThis.asked.push(options.detail), response);
      dialog.showMessageBox = async (_window, options) => {
         globalThis.asked.push(options.detail);
         return { response };
      };
   }, choice);
const asked = () => app.evaluate(() => globalThis.asked);
const start = async (agent) => {
   await click(`#workspaces [data-act=start]${agent ? `[data-agent=${agent}]` : ':last-child'}`);
   if (agent) await sees('the suggested command', /get_issue_context.*Flowie MCP\."/);
};

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   const agent = await installAgent({ after: (act) => cleanups.push(act) });
   ({ home, missing } = agent);

   const origin = join(home, 'origin');
   const repository = join(home, 'app');
   const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   const who = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
   git(origin, ...who, 'commit', '-q', '--allow-empty', '-m', 'first');
   git(home, 'clone', '-q', origin, repository);
   workspace = join(home, 'flowie-workspaces', 'app', 'DTD-12');
   git(repository, 'worktree', 'add', '-q', '-b', 'feature/dtd-12', workspace);

   const profile = await mkdtemp(join(tmpdir(), 'flowie-terminal-'));
   cleanups.push(() => rm(profile, { recursive: true, force: true }));
   await writeFile(join(profile, 'repositories.json'), JSON.stringify([repository]));
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, ...agent.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await app.evaluate(({ app: electron, Menu, Notification, shell }, folder) => {
      electron.setPath('home', folder);
      globalThis.told = [];
      Notification.prototype.show = function () {
         globalThis.told.push(this);
      };
      shell.openExternal = async (url) => void (globalThis.opened = url);
      Menu.getApplicationMenu().getMenuItemById('workspace').click();
   }, home);
   await page.evaluate(() => (document.documentElement.lang = 'en'));
   await until(
      'the workspace',
      () => text('#workspaces strong'),
      (name) => name === 'DTD-12'
   );
});

after(async () => {
   // The app may have quit already, and then it can no longer be asked for its process.
   // VI: App có thể đã thoát, khi đó không hỏi được tiến trình của nó nữa.
   running?.kill('SIGKILL');
   server.closeAllConnections();
   server.close();
   for (const act of cleanups) await act();
});

test('an agent starts in the folder of the task once the person sends the request', async () => {
   await start('claude');
   await new Promise((resolve) => setTimeout(resolve, 1500));
   assert.doesNotMatch(await screen(), /asked/);
   await status('Open');
   assert.equal(await text('#missing'), '');
   await press('Enter');
   // No option is added to what the person sees. VI: Không thêm tuỳ chọn nào ngoài những gì đã hiện.
   await sees(
      'the request',
      /asked <Work on task DTD-12\. First read it with get_issue_context of the Flowie MCP\.>/
   );
   // Windows does not let the answer through. VI: Windows không cho câu trả lời đi qua.
   if (!windows) await sees('its answer to the question about states', /supported/);
});

test('the state of the agent is shown, and told when Flowie is not in front', async () => {
   const told = () => app.evaluate(() => globalThis.told.map(({ title, body }) => [title, body]));
   const focused = (value) =>
      app.evaluate(({ BaseWindow }, focus) => {
         BaseWindow.getAllWindows()[0].isFocused = () => focus;
      }, value);
   await focused(true);
   await type('w');
   await status('Working');
   await type('b');
   await status('Waiting for you');
   assert.deepEqual(await told(), []);

   // It goes on while the window is hidden. VI: Vẫn chạy trong lúc cửa sổ bị ẩn.
   await type('w');
   await status('Working');
   await focused(false);
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
   await type('b');
   await until('the notification', told, (list) => list.length === 1);
   assert.match((await told())[0].join(), /^DTD-12,Agent .*is waiting for you$/);
   await click('#back');
   assert.equal(await text('#workspaces [data-name=status]'), 'Waiting for you');
   await app.evaluate(() => globalThis.told[0].emit('click'));
   await status('Waiting for you');
   assert.ok(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].isVisible()));
   await type('d');
   await status('Finished');
   assert.equal((await told()).length, 2);

   // Without those reports, the title says it. VI: Không có các báo cáo đó thì tiêu đề cho biết.
   await type('c');
   await status('Open');
   await type('1');
   await type('2');
   await status('Working');
   await type('3');
   await status('Your turn');
   await until('its notification', told, (list) => list.length === 3);
});

test('keys reach the program', async () => {
   await press('Enter', 'shift');
   await sees('Shift+Enter as a new line', /key "\\u001b\\r"/);
   await app.evaluate(({ clipboard }) => clipboard.writeText('đã dán'));
   if (windows) {
      for (const key of ['R', 'W', 'P', 'F']) await press(key, 'control');
      await sees('what the menu would take', /\\u0012.*\\u0017.*\\u0010.*\\u0006/);
      await press('V', 'control');
   } else {
      await app.evaluate(({ webContents }, url) => {
         const all = webContents.getAllWebContents();
         all.find((entry) => entry.getURL() === url).paste();
      }, PANE);
   }
   await sees('what was pasted', /key ".*đã dán/);
});

test('a link opens outside the app', async () => {
   await type('q');
   await sees('the shell', /[%$>#] *$/);
   await status('Open');
   await type('echo https://example.com/a');
   await press('Enter');
   const place = await until(
      'the link',
      () =>
         inPane(`(() => {
            const row = [...document.querySelectorAll('#screens > :not([hidden]) .xterm-rows > div')]
               .find((row) => row.textContent.startsWith('https://example.com/a'));
            if (!row) return;
            const { left, top, height } = row.getBoundingClientRect();
            return { x: Math.round(left + 20), y: Math.round(top + height / 2) };
         })()`),
      Boolean
   );
   await send({ type: 'mouseMove', ...place });
   await new Promise((resolve) => setTimeout(resolve, 300));
   const button = { button: 'left', clickCount: 1, ...place };
   await send({ type: 'mouseDown', ...button }, { type: 'mouseUp', ...button });
   await until(
      'the opened link',
      () => app.evaluate(() => globalThis.opened),
      (url) => url === 'https://example.com/a'
   );
});

test('quitting asks first, and stopping and starting again work', async () => {
   await answer(1);
   await app.evaluate(({ app: electron }) => electron.quit());
   assert.deepEqual(await asked(), ['AI Workspace: DTD-12']);
   await type('echo still-$(echo here)');
   await press('Enter');
   await sees('the terminal after that', /still-here/);

   await click('#stop');
   await status('Stopped');
   await sees('the last lines', /still-here.*\[Stopped\]/);
   await click('#back');
   await missing('flowie');
   await start('claude');
   await until(
      'what is missing',
      () => text('#missing'),
      (value) => /no Flowie MCP/.test(value)
   );
   await click('#stop');
   await status('Stopped');
   await click('#back');
});

test('removing a workspace stops its terminal first', async () => {
   await start();
   await sees('the shell', /[%$>#] *$/);
   await type('echo ready-$(echo now)');
   await press('Enter');
   await sees('the terminal', /ready-now/);
   await click('#back');
   await answer(0);
   await click('#workspaces [data-act=remove-workspace]');
   await until(
      'the empty list',
      () => text('#workspaces'),
      (value) => value === ''
   );
   assert.match((await asked())[0], /The running terminal will be stopped\./);
   assert.equal(await text('#problem'), '');
   assert.equal(existsSync(workspace), false);

   // Nothing runs any more, so nothing is asked. VI: Không còn gì chạy thì không hỏi nữa.
   await answer(1);
   const ended = once(app.process(), 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
});

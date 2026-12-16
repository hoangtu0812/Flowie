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
import { stopDaemon } from './stop-daemon.mjs';
import { installAgent } from '../ci/agent/install.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const PANE = pathToFileURL(join(APP, 'workspace.html')).href;
const windows = process.platform === 'win32';
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const cleanups = [];
let FLOWIE, home, workspace, missing, app, running, pane;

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
const SHOWN = '.place:not([hidden]) .shell:not([hidden])';
// Lines of the terminal follow each other without a break where a long one wraps.
// VI: Dòng dài bị ngắt trong terminal thì nối liền lại.
const screen = () =>
   inPane(
      `[...document.querySelectorAll('${SHOWN} .xterm-rows > div')]
         .map((row) => row.textContent.replaceAll('\\u00a0', ' ')).join('')`
   );
const sees = (what, pattern) => until(what, screen, (value) => pattern.test(value));
const status = (value) =>
   until(
      value,
      () => text('.terminal-item .hint'),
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
const close = () => click('.place:not([hidden]) .tab[aria-current=true] .icon');
const start = async (agent) => {
   await click('.card');
   await click(`.place:not([hidden]) .launch:not([hidden]) [data-launch='${agent ?? ''}']`);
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
   cleanups.push(() => stopDaemon(profile));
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
      () => text('#tree .card strong'),
      (name) => name === 'DTD-12'
   );
   pane = app.windows().find((view) => view.url() === PANE);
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
   assert.equal(await text(`${SHOWN} .missing`), '');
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
   // The notification leads there even from the Flowie page.
   // VI: Thông báo dẫn tới đúng chỗ kể cả khi đang ở trang Flowie.
   await click('#rail-home');
   assert.equal(await text('.shell'), '');
   await click('#close');
   await app.evaluate(() => globalThis.told[0].emit('click'));
   await until(
      'the terminal again',
      () => text(SHOWN),
      (value) => value !== ''
   );
   await status('Waiting for you');
   const shown = () =>
      app.evaluate(
         ({ BaseWindow }, url) =>
            BaseWindow.getAllWindows()[0]
               .contentView.children.find((view) => view.webContents.getURL() === url)
               .getVisible(),
         PANE
      );
   assert.equal(await shown(), true);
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
            const row = [...document.querySelectorAll('${SHOWN} .xterm-rows > div')]
               .find((row) => row.textContent.startsWith('https://example.com/a'));
            if (!row) return;
            const { left, top, height } = row.getBoundingClientRect();
            return { x: Math.round(left + 20), y: Math.round(top + height / 2) };
         })()`),
      Boolean
   );
   // A redraw between the two makes the terminal forget what the mouse is on, so it is moved again.
   // VI: Nếu màn hình vẽ lại ở giữa thì terminal quên chuột đang ở đâu, nên phải rê lại.
   const button = { button: 'left', clickCount: 1, ...place };
   await until(
      'the opened link',
      async () => {
         await send({ type: 'mouseMove', x: place.x, y: place.y + 60 });
         await send({ type: 'mouseMove', ...place });
         await new Promise((resolve) => setTimeout(resolve, 300));
         await send({ type: 'mouseDown', ...button }, { type: 'mouseUp', ...button });
         return app.evaluate(() => globalThis.opened);
      },
      (url) => url === 'https://example.com/a'
   );
});

test('terminals stand side by side, and a note reaches the agent without being sent', async () => {
   await close();
   await start('claude');
   await press('Enter');
   await sees('the request', /asked </);
   await type('w');
   await status('Working');
   await writeFile(join(workspace, 'báo cáo.txt'), 'một\nhai\n');
   await click("[data-side='changes']");
   await click('#reload');
   const changed = '#changed li button';
   await until(
      'the new file',
      () => text(changed),
      (value) => value.includes('báo cáo.txt')
   );
   await click('.place .split-right');
   await click(changed);
   await until(
      'the diff',
      () => text('.line.added'),
      (value) => value.includes('một')
   );
   const count = (selector) => inPane(`document.querySelectorAll('${selector}').length`);
   assert.equal(await count('.group'), 2);
   const note = async (words) => {
      await click('.line.added [data-line]');
      await inPane(`document.querySelector('.note textarea').value = ${JSON.stringify(words)}`);
      await click('.note .main');
   };

   // While it asks something, a note could be taken as the answer.
   // VI: Khi agent đang hỏi, ghi chú có thể bị hiểu là câu trả lời.
   await inPane(`document.querySelector('.xterm-helper-textarea').focus()`);
   await type('b');
   await status('Waiting for you');
   await note('yes');
   assert.match(await text('.note'), /waiting for your answer/);
   assert.doesNotMatch(await screen(), /yes/);

   await inPane(`document.querySelector('.xterm-helper-textarea').focus()`);
   await type('w');
   await status('Working');
   await note('sửa\ndòng \u001b này');
   await sees('the note', /báo cáo\.txt, line 1: sửa dòng .*này/);
   assert.doesNotMatch(await screen(), /sửa[^"]*(\\r|\\n|\\u001b \w)/);
   assert.equal(await text('.note'), '');

   // Closing the agent in the middle of its work asks first.
   // VI: Đóng agent đang làm dở thì hỏi trước.
   const questions = [];
   const answers = [false, true];
   const reply = (dialog) => {
      questions.push(dialog.message());
      return answers.shift() ? dialog.accept() : dialog.dismiss();
   };
   pane.on('dialog', reply);
   await close();
   assert.equal(await count('.terminal-item'), 1);
   await close();
   assert.equal(await count('.terminal-item'), 0);
   assert.deepEqual(questions, Array(2).fill('Claude Code is still working. Stop it?'));
   assert.equal(await count('.group'), 1);
   pane.off('dialog', reply);
   await close();

   // Two of the same kind are told apart. VI: Hai terminal cùng loại vẫn phân biệt được.
   await start();
   await click('.place .add');
   await start();
   await sees('the second shell', /[%$>#] *$/);
   assert.deepEqual(
      await inPane(`[...document.querySelectorAll('.tab')].map((tab) => tab.innerText.trim())`),
      ['Terminal', 'Terminal 2'].map((name) => `${name}\n×`)
   );
   await close();
   await sees('the first shell', /[%$>#] *$/);
});

test('quitting asks first, and a program that ended leaves its last lines', async () => {
   // Staying is the last of the three choices. VI: Ở lại là lựa chọn cuối trong ba lựa chọn.
   await answer(2);
   await app.evaluate(({ app: electron }) => electron.quit());
   assert.deepEqual(await asked(), ['AI Workspace: DTD-12']);
   await type('echo still-$(echo here)');
   await press('Enter');
   await sees('the terminal after that', /still-here/);
   await type('exit');
   await press('Enter');
   await status('Stopped');
   await sees('the last lines', /still-here.*\[Stopped\]/);
   await close();

   await missing('flowie');
   await start('claude');
   await until(
      'what is missing',
      () => text(`${SHOWN} .missing`),
      (value) => /no Flowie MCP/.test(value)
   );
   await close();
});

test('a session runs in its folders, with the model chosen and another folder added', async () => {
   const other = join(home, 'other');
   execFileSync('git', ['clone', '-q', join(home, 'origin'), other], { stdio: 'pipe' });
   await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
   }, other);
   await click('[data-key^="new:"]');
   await until(
      'the agents on this computer',
      () => inPane(`document.querySelector('#agent-list [data-agent=claude]')?.ariaDisabled`),
      (value) => value === 'false'
   );
   await click('#agent-button');
   await inPane(`[...document.querySelectorAll('#agent-list [data-agent=claude] .models button')]
      .find((button) => button.textContent === 'opus').click()`);
   await click('#folder-other');
   await until(
      'two folders',
      () => inPane(`document.querySelectorAll('#session-folders li').length`),
      (count) => count === 2
   );
   await click('#create .main');
   // In the first folder, with the second given to the agent; nothing is sent before the person does.
   // VI: Ở thư mục đầu, thư mục thứ hai được giao cho agent; chưa gửi gì trước khi người dùng gửi.
   await sees('the command', /claude --model opus --add-dir "[^"]*other"/);
   const saved = await app.evaluate(({ app: electron }) => {
      const read = process.mainModule.require('node:fs').readFileSync;
      const at = process.mainModule.require('node:path').join;
      return JSON.parse(read(at(electron.getPath('userData'), 'sessions.json'), 'utf8'));
   });
   assert.equal(saved.length, 1);
   assert.deepEqual(
      [saved[0].agent, saved[0].model, saved[0].folders.length],
      ['claude', 'opus', 2]
   );
   assert.match(saved[0].folders[1], /other$/);
   assert.ok(
      await inPane(`!!document.querySelector('#tree .workspace .agent[data-agent=claude]')`)
   );

   // Removing the session forgets it and leaves both folders where they are.
   // VI: Bỏ phiên chỉ quên nó, hai thư mục vẫn nguyên chỗ cũ.
   await answer(0);
   await click('.workspace[aria-current=true] [data-key^="remove:"]');
   await until(
      'the session gone',
      () => inPane(`document.querySelectorAll('#tree .agent').length`),
      (count) => count === 0
   );
   assert.ok(existsSync(other));
});

test('removing a workspace stops its terminal first', async () => {
   await start();
   await sees('the shell', /[%$>#] *$/);
   await type('echo ready-$(echo now)');
   await press('Enter');
   await sees('the terminal', /ready-now/);
   await answer(0);
   await click('.workspace [data-key^="remove:"]');
   await until(
      'the empty list',
      () => text('#tree .workspace'),
      (value) => value === ''
   );
   assert.match((await asked())[0], /The running terminals will be stopped\./);
   assert.equal(await text('#problem'), '');
   assert.equal(existsSync(workspace), false);
   assert.notEqual(await text('#welcome'), '');

   // Nothing runs any more, so nothing is asked. VI: Không còn gì chạy thì không hỏi nữa.
   await answer(1);
   const ended = once(app.process(), 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { _electron } from '@playwright/test';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const PANE = pathToFileURL(join(APP, 'workspace.html')).href;
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
let FLOWIE, home, profile, app, running;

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
const SHOWN = '.place:not([hidden]) .shell:not([hidden])';
const screen = () =>
   inPane(
      `[...document.querySelectorAll('${SHOWN} .xterm-rows > div')]
         .map((row) => row.textContent.replaceAll('\\u00a0', ' ')).join('')`
   );
const sees = (what, pattern) => until(what, screen, (value) => pattern.test(value ?? ''));
const send = (...events) =>
   app.evaluate(
      ({ webContents }, { url, list }) => {
         const pane = webContents.getAllWebContents().find((entry) => entry.getURL() === url);
         for (const event of list) pane.sendInputEvent(event);
      },
      { url: PANE, list: events }
   );
const typeLine = (value) =>
   send(
      ...[...value].map((keyCode) => ({ type: 'char', keyCode })),
      { type: 'keyDown', keyCode: 'Enter' },
      { type: 'char', keyCode: '\r' },
      { type: 'keyUp', keyCode: 'Enter' }
   );
const daemon = () => {
   try {
      return JSON.parse(readFileSync(join(profile, 'daemon.json'), 'utf8'));
   } catch {
      return undefined;
   }
};
const alive = (pid) => {
   try {
      process.kill(pid, 0);
      return true;
   } catch {
      return false;
   }
};

async function launch() {
   // A test that failed may have left its app open. VI: Test hỏng có thể còn để app mở.
   if (running && running.exitCode === null) {
      const ended = once(running, 'exit');
      running.kill('SIGKILL');
      await ended;
   }
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: FLOWIE },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await app.evaluate(({ app: electron, Menu }, folder) => {
      electron.setPath('home', folder);
      Menu.getApplicationMenu().getMenuItemById('workspace').click();
   }, home);
   await page.evaluate(() => (document.documentElement.lang = 'en'));
   await until(
      'the workspace',
      () => inPane(`document.querySelector('#tree .card strong')?.textContent`),
      (name) => name === 'DTD-12'
   );
}

// Quits as a person would, answering the question about the running terminals.
// VI: Thoát như người dùng, trả lời câu hỏi về các terminal đang chạy.
async function quit(choice) {
   const told = join(profile, 'asked.json');
   await rm(told, { force: true });
   await app.evaluate(
      ({ dialog }, { response, file }) => {
         const { writeFileSync } = process.mainModule.require('node:fs');
         dialog.showMessageBoxSync = (options) => {
            writeFileSync(file, JSON.stringify(options.buttons));
            return response;
         };
      },
      { response: choice, file: told }
   );
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
   return existsSync(told) ? JSON.parse(readFileSync(told, 'utf8')) : undefined;
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-daemon-')));
   const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
   const origin = join(home, 'origin');
   const repository = join(home, 'app');
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   git(
      origin,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=t@example.com',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'first'
   );
   git(home, 'clone', '-q', origin, repository);
   git(
      repository,
      'worktree',
      'add',
      '-q',
      '-b',
      'feature/dtd-12',
      join(home, 'flowie-workspaces', 'app', 'DTD-12')
   );
   profile = join(home, 'profile');
   await mkdir(profile);
   await writeFile(join(profile, 'repositories.json'), JSON.stringify([repository]));
});

after(async () => {
   running?.kill('SIGKILL');
   const left = daemon();
   if (left && alive(left.pid)) process.kill(left.pid, 'SIGKILL');
   server.closeAllConnections();
   server.close();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('a terminal goes on after the app quits, and is shown again with what it printed', async () => {
   await launch();
   await click('.card');
   await click(".place:not([hidden]) .launch:not([hidden]) [data-launch='']");
   await sees('the shell', /[%$>#] *$/);
   await typeLine('echo kept-$(echo here)');
   await sees('the output', /kept-here/);

   const buttons = await quit(0);
   assert.deepEqual(buttons, [
      'Thoát, terminal vẫn chạy / Quit, terminals keep running',
      'Dừng terminal và thoát / Stop the terminals and quit',
      'Ở lại / Stay',
   ]);
   const running = daemon();
   assert.ok(running && alive(running.pid), 'the daemon runs on');

   // Nobody without the token gets in. VI: Không có token thì không vào được.
   const socket = connect(running.pipe);
   let heard = '';
   socket.setEncoding('utf8');
   socket.on('data', (chunk) => (heard += chunk));
   socket.on('error', () => {});
   socket.write(`${JSON.stringify({ type: 'hello', token: 'f'.repeat(64) })}\n`);
   await once(socket, 'close');
   assert.equal(heard, '');

   await launch();
   await until(
      'the kept terminal in the tree',
      () => inPane(`document.querySelectorAll('.terminal-item').length`),
      (count) => count === 1
   );
   await click('.card');
   await sees('what it printed before', /kept-here/);
   await typeLine('echo again-$(echo yes)');
   await sees('the same shell still answering', /kept-here[\s\S]*again-yes/);

   await quit(1);
   await until(
      'the daemon gone',
      () => alive(running.pid),
      (value) => !value
   );
   assert.equal(existsSync(join(profile, 'daemon.json')), false);
});

test('with nothing running, the app quits without asking and no daemon is left', async () => {
   await launch();
   assert.equal(await quit(0), undefined);
   assert.equal(daemon(), undefined);
});

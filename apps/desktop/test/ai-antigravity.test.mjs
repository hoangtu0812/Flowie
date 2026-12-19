// The native Antigravity chat end to end, with a stand-in `agy acp` (fixtures/fake-agy.mjs): the
// answer streams, a command and a file change wait for permission, the model, thinking level and Full
// access reach agy, Stop cancels a turn, Continue in terminal hands the conversation to `agy`, the
// session resumes after a restart, and a Codex chat moves to Antigravity with the conversation so far.
// VI: Chat native Antigravity từ đầu tới cuối, với `agy acp` giả (fixtures/fake-agy.mjs): câu trả lời chạy
// VI: dần, lệnh và thay đổi file chờ xin quyền, model, mức suy nghĩ và Full access tới được agy, Stop huỷ lượt,
// VI: Continue in terminal giao cuộc trò chuyện cho `agy`, phiên được resume sau khi mở lại app, và chat Codex
// VI: chuyển sang Antigravity kèm cuộc trò chuyện trước đó.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { callDaemon, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE_CODEX = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
const FAKE_CLAUDE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const FAKE_AGY = join(APP, 'test', 'fixtures', 'fake-agy.mjs');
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
         FLOWIE_CODEX_PATH: FAKE_CODEX,
         FLOWIE_CLAUDE_PATH: FAKE_CLAUDE,
         FLOWIE_AGY_PATH: FAKE_AGY,
         FAKE_AGY_LOG: join(home, 'agy.log'),
         FAKE_CODEX_LOG: join(home, 'codex.log'),
         FAKE_CLAUDE_LOG: join(home, 'claude.log'),
         // Agent detection and the forked terminal find the stand-ins first.
         // VI: Việc dò agent và terminal fork gặp bản giả trước.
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

const chat = () => pane.locator('[data-chat]:visible').first();
const input = () => pane.locator('[data-chat]:visible [data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

async function createWorktree(name, agent) {
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption(agent);
   await pane.locator('[role=dialog] input').first().fill(name);
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-agy-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   for (const [name, fake] of [
      ['codex', FAKE_CODEX],
      ['claude', FAKE_CLAUDE],
      ['agy', FAKE_AGY],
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

const agyLog = () => readFile(join(home, 'agy.log'), 'utf8');

// An Antigravity chat that has not run yet offers agy's models, read from a session opened without a prompt; before,
// it offered only Default until a chat had run.
// VI: Chat Antigravity chưa chạy đã đưa ra các model của agy, đọc từ một phiên mở mà không gửi prompt; trước đây chat
// VI: chỉ có Default cho tới khi có chat chạy.
test('an Antigravity chat that has not run yet lists agy models', async () => {
   await launch();
   const chatId = randomUUID();
   const open = () => callDaemon(profile, app, 'chat.open', chatId, 'models', 'antigravity', home);
   await until('Agy Pro in the chat', async () =>
      (await open()).models.some(({ value, label }) => value === 'agy-pro' && label === 'Agy Pro')
   );
   assert.deepEqual((await open()).models.find(({ value }) => value === 'agy-pro').efforts, ['low', 'medium', 'high']);
   assert.doesNotMatch(await agyLog(), /"method":"session\/prompt"/);
   await callDaemon(profile, app, 'chat.close', chatId);
});

test('Create worktree with Antigravity opens a chat on `agy acp` that streams the answer', async () => {
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await createWorktree('Say hello', 'antigravity');
   await chat().getByText('Say hello', { exact: true }).waitFor();
   await chat()
      .getByText(
         /Echo: Say hello \| model agy-fast \| effort high \| mode default \| full no \| new/
      )
      .waitFor();
   const log = await agyLog();
   assert.match(log, /"argv":\["acp","--add-dir",/);
   assert.match(
      log,
      /"jsonrpc":"2.0".*"method":"initialize".*"clientInfo":\{"name":"flowie_desktop"/
   );
   assert.match(log, /"method":"session\/new"/);
   // The thinking folds under the finished turn. VI: Phần suy nghĩ gấp vào lượt đã xong.
   await chat()
      .getByText(/^Worked for/)
      .first()
      .click();
   await chat().getByText(/^(Thinking|Thought for \d+s)$/).waitFor();
});

test("a command waits for permission; Allow picks agy's allow-once option", async () => {
   await send('please run the tests');
   await pane.getByText('Run a command?').waitFor();
   await pane.getByText('npm test').first().waitFor();
   await pane.getByRole('button', { name: 'Allow', exact: true }).click();
   await chat().getByText('Tests passed.').waitFor();
   assert.match(
      await agyLog(),
      /"approval":"command","outcome":\{"outcome":"selected","optionId":"allow-once"\}/
   );
});

test('a file write shows its diff; Allow for this session writes it, Deny with words sends them next', async () => {
   await send('edit the notes');
   await pane.getByText('Edit notes.md?').waitFor();
   await pane.getByText('notes from agy').first().waitFor();
   await pane.getByRole('button', { name: 'Allow for this session' }).click();
   await chat().getByText('Edited.', { exact: true }).waitFor();
   assert.equal(await readFile(join(folder, 'notes.md'), 'utf8'), 'notes from agy\n');
   await send('edit them again');
   await pane.getByText('Edit notes.md?').waitFor();
   await pane.getByPlaceholder(/Or tell Antigravity/).fill('put it in docs instead');
   await pane.getByPlaceholder(/Or tell Antigravity/).press('Enter');
   await chat().getByText('Not edited.').waitFor();
   await chat()
      .getByText(/Echo: put it in docs instead/)
      .waitFor();
   const log = await agyLog();
   assert.match(
      log,
      /"approval":"file","outcome":\{"outcome":"selected","optionId":"allow-always"\}/
   );
   assert.match(
      log,
      /"approval":"file","outcome":\{"outcome":"selected","optionId":"reject-once"\}/
   );
});

test('model, thinking level and plan mode reach agy; Full access restarts it on the same session', async () => {
   await pane
      .getByRole('button', { name: /Default/ })
      .last()
      .click();
   await pane.getByRole('button', { name: 'Agy Pro' }).click();
   await pane
      .getByRole('button', { name: /Agy Pro/ })
      .last()
      .click();
   await pane.getByRole('button', { name: 'Low', exact: true }).click();
   await pane.getByRole('button', { name: /Ask for approval/ }).click();
   await pane.getByRole('button', { name: /Plan mode/ }).click();
   await send('which settings');
   await chat()
      .getByText(/Echo: which settings \| model agy-pro \| effort low \| mode plan \| full no/)
      .waitFor();
   await pane
      .getByRole('button', { name: /Plan mode/ })
      .first()
      .click();
   await pane.getByRole('button', { name: /Full access/ }).click();
   await send('and now');
   await chat()
      .getByText(
         /Echo: and now \| model agy-pro \| effort low \| mode default \| full yes \| resumed/
      )
      .waitFor();
   assert.match(
      await agyLog(),
      /"argv":\["acp","--add-dir",".*","--dangerously-skip-permissions"\]/
   );
});

test('Stop cancels the turn at once', async () => {
   await send('a slow one');
   await chat().getByText(/word3/).waitFor();
   await pane.getByRole('button', { name: 'Stop' }).click();
   await chat().getByText('Interrupted by the user.').waitFor();
   assert.equal(
      await chat()
         .getByText(/word59/)
         .count(),
      0
   );
   assert.match(await agyLog(), /"method":"session\/cancel"/);
});

test('Continue in terminal hands the conversation to agy in a terminal tab', async () => {
   const sessionId = /"method":"session\/new".*?\n.*?"sessionId":"([0-9a-f-]{36})"/s.exec(
      await agyLog()
   )?.[1];
   assert.ok(sessionId);
   await pane.getByRole('button', { name: 'Continue in terminal' }).click();
   // On a miss the error carries what the terminal shows and whether the command ran, which tells a command that
   // never ran from one that is late. VI: Khi hụt, lỗi kèm nội dung terminal và việc lệnh đã chạy chưa, để phân biệt
   // VI: lệnh không bao giờ chạy với lệnh chạy trễ.
   const clicked = Date.now();
   const shownNow = () => pane.locator('.xterm-rows').last().innerText().catch(() => '');
   // Up to 60 s: on a loaded Windows runner PowerShell and the stand-in agent took 6 to 19 s, and a wait of 20 s ran out.
   // VI: Tối đa 60 giây: trên runner Windows bận, PowerShell và agent giả mất 6 đến 19 giây, nên mức chờ 20 giây đã cạn.
   await until('the terminal', async () => (await shownNow()).replace(/\r?\n/g, '').includes(`continued ${sessionId}`), 60_000).catch(async (error) => {
      const ran = await readFile(join(home, 'agy.log.terminal'), 'utf8').catch(() => 'no');
      throw new Error(`${error.message} after ${Date.now() - clicked} ms; command ran: ${ran.trim() || 'no'}\nterminal shows:\n${await shownNow()}`);
   });
});

test('after a restart the Antigravity chat resumes the same session', async () => {
   await quit();
   await launch();
   await pane.locator('[data-tab-kind="agent-session"]').first().click();
   await chat()
      .getByText(/Echo: Say hello/)
      .waitFor();
   await send('after restart');
   await chat()
      .getByText(/Echo: after restart \| model agy-pro \| effort low .* resumed/)
      .waitFor();
});

test('a Codex chat moves to Antigravity with the conversation so far', async () => {
   await createWorktree('Switch me', 'codex');
   await send('hello codex');
   await chat()
      .getByText(/Echo: hello codex/)
      .waitFor();
   await pane
      .getByRole('button', { name: /Default/ })
      .last()
      .click();
   await pane.getByRole('button', { name: 'Agy Fast' }).click();
   await pane.getByText('Switches to Antigravity for your next message').waitFor();
   await send('what did I say');
   await chat().getByText('Switched from Codex to Antigravity').waitFor();
   await chat()
      .getByText(/Echo: what did I say \| model agy-fast .* new .* \| carried \| knew codex/)
      .waitFor();
   await quit();
});

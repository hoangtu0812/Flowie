// The native OpenCode chat end to end, with a stand-in `opencode` (fixtures/fake-opencode.mjs): its models are
// listed before it runs, the answer streams, a command and a file change wait for permission, each permission
// mode reaches OpenCode as permission rules (a change restarts it on the same session), Stop cancels a turn,
// Continue in terminal hands the session to a terminal, and the session resumes after a restart.
// VI: Chat native OpenCode từ đầu tới cuối, với `opencode` giả (fixtures/fake-opencode.mjs): model của nó được liệt
// VI: kê trước khi chạy, câu trả lời chạy dần, lệnh và thay đổi file chờ xin quyền, mỗi chế độ quyền tới OpenCode
// VI: thành luật quyền (đổi thì mở lại trên đúng phiên đó), Stop huỷ lượt, Continue in terminal trao phiên cho
// VI: terminal, và phiên được resume sau khi mở lại app.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { callDaemon, newWorktree, showTab, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE_CODEX = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
const FAKE_CLAUDE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const FAKE_OPENCODE = join(APP, 'test', 'fixtures', 'fake-opencode.mjs');
const server = flowieServer();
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
         FLOWIE_OPENCODE_PATH: FAKE_OPENCODE,
         FAKE_OPENCODE_LOG: join(home, 'opencode.log'),
         FAKE_CODEX_LOG: join(home, 'codex.log'),
         FAKE_CLAUDE_LOG: join(home, 'claude.log'),
         // Agent detection and the forked terminal find the stand-ins first.
         // VI: Việc dò agent và terminal fork gặp bản giả trước.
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

const chat = () => pane.locator('[data-chat]:visible').first();
const input = () => pane.locator('[data-chat]:visible [data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

async function createWorktree(name, agent) {
   await newWorktree(pane);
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
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-opencode-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   for (const [name, fake] of [
      ['codex', FAKE_CODEX],
      ['claude', FAKE_CLAUDE],
      ['opencode', FAKE_OPENCODE],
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

after(() => endApp({ profile, running, server, folder: home }));

const opencodeLog = () => readFile(join(home, 'opencode.log'), 'utf8');
const starts = async () =>
   (await opencodeLog())
      .split('\n')
      .filter((line) => line.startsWith('{"argv"'))
      .map((line) => JSON.parse(line));

test('an OpenCode chat that has not run yet lists the models `opencode models` prints', async () => {
   await launch();
   const chatId = randomUUID();
   const open = () => callDaemon(profile, app, 'chat.open', chatId, 'models', 'opencode', home);
   await until('oc/pro in the chat', async () =>
      (await open()).models.some(({ value }) => value === 'oc/pro')
   );
   await callDaemon(profile, app, 'chat.close', chatId);
});

test('Create worktree with OpenCode opens a chat on `opencode acp` that streams the answer and asks first', async () => {
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await createWorktree('Say hello', 'opencode');
   await chat().getByText('Say hello', { exact: true }).waitFor();
   await chat()
      .getByText(
         /Echo: Say hello \| model oc\/fast \| effort low \| mode build \| edit ask \| bash ask \| new ses_/
      )
      .waitFor();
   const [first] = await starts();
   assert.deepEqual(first, {
      argv: ['acp'],
      permission: { edit: 'ask', bash: 'ask', webfetch: 'ask' },
   });
   assert.match(
      await opencodeLog(),
      /"method":"initialize".*"clientInfo":\{"name":"flowie_desktop"/
   );
});

test("a command waits for permission; Allow picks OpenCode's once option", async () => {
   await send('please run the tests');
   await pane.getByText(/wants to run a command/).waitFor();
   await pane.getByText('npm test').first().waitFor();
   await pane.getByRole('button', { name: 'Allow', exact: true }).click();
   await chat().getByText('Tests passed.').waitFor();
   assert.match(
      await opencodeLog(),
      /"approval":"bash","outcome":\{"outcome":"selected","optionId":"once"\}/
   );
   // What the turn used, from the answer to `session/prompt` (DTD-1829). VI: Lượt đã dùng bao nhiêu, từ câu trả lời của `session/prompt` (DTD-1829).
   assert.equal(await chat().locator('[data-turn-use] > button').last().innerText(), '1k in · 80% cache · 100 out');
});

test('a file write shows its diff; Allow for this session writes it, Deny with words sends them next', async () => {
   await send('edit the notes');
   await pane.getByText(/wants to edit notes.md/).waitFor();
   await pane.getByText('notes from opencode').first().waitFor();
   await pane.getByRole('button', { name: 'Allow for this session' }).click();
   await chat().getByText('Edited.', { exact: true }).waitFor();
   assert.equal(await readFile(join(folder, 'notes.md'), 'utf8'), 'notes from opencode\n');
   await send('edit them again');
   await pane.getByText(/wants to edit notes.md/).waitFor();
   await pane.getByPlaceholder(/Or tell OpenCode/).fill('put it in docs instead');
   await pane.getByPlaceholder(/Or tell OpenCode/).press('Enter');
   await chat().getByText('Not edited.').waitFor();
   await chat()
      .getByText(/Echo: put it in docs instead/)
      .waitFor();
   const log = await opencodeLog();
   assert.match(log, /"approval":"edit","outcome":\{"outcome":"selected","optionId":"always"\}/);
   assert.match(log, /"approval":"edit","outcome":\{"outcome":"selected","optionId":"reject"\}/);
   // OpenCode asks the client to write the file; Flowie refuses and OpenCode writes it itself.
   // VI: OpenCode nhờ client ghi file; Flowie từ chối và OpenCode tự ghi.
   assert.match(
      log,
      /"writeFile":\{"error":\{"code":-32601,"message":"Flowie does not support fs\/write_text_file\."/
   );
});

// The box is the same one before, during and after a request, so nothing typed at that moment is lost. The person's own key is
// what brings the request; the answer comes from elsewhere, as from the phone.
// VI: Ô nhập vẫn là một trước, trong và sau yêu cầu, nên không mất chữ nào gõ đúng lúc đó. Phím của người dùng làm yêu cầu hiện
// VI: ra; câu trả lời đến từ nơi khác, như từ điện thoại.
test('a request that comes and goes while the person types takes no letters', async () => {
   await send('edit once more');
   const card = pane.getByText(/wants to edit notes.md/);
   await card.waitFor();
   await pane.keyboard.type('and then ');
   const id = await chat().locator('[data-approval]').getAttribute('data-approval');
   await callDaemon(profile, app, 'chat.answer', await chat().getAttribute('data-chat'), id, { decision: 'deny' });
   await card.waitFor({ state: 'detached' });
   await pane.keyboard.type('run nothing');
   assert.equal(await input().inputValue(), 'and then run nothing');
   await input().fill('');
});

test('model, effort and the permission modes reach OpenCode; no Auto; a mode change restarts it on the same session', async () => {
   await pane
      .getByRole('button', { name: /Default/ })
      .last()
      .click();
   await pane.getByRole('button', { name: 'OC/Pro' }).click();
   await pane
      .getByRole('button', { name: /OC\/Pro/ })
      .last()
      .click();
   await pane.getByRole('button', { name: 'High', exact: true }).click();
   await pane.getByRole('button', { name: /Ask for approval/ }).click();
   // Auto belongs to Claude Code. VI: Auto là của Claude Code.
   await pane.getByRole('button', { name: /Accept edits/ }).waitFor();
   assert.equal(await pane.getByText('Approves safe actions itself').count(), 0);
   await pane.getByRole('button', { name: /Accept edits/ }).click();
   await send('which settings');
   await chat()
      .getByText(
         /Echo: which settings \| model oc\/pro \| effort high \| mode build \| edit allow \| bash ask \| resumed/
      )
      .waitFor();
   await pane
      .getByRole('button', { name: /Accept edits/ })
      .first()
      .click();
   await pane.getByRole('button', { name: /Plan mode/ }).click();
   await send('plan it');
   await chat()
      .getByText(
         /Echo: plan it \| model oc\/pro \| effort high \| mode plan \| edit ask \| bash ask \| resumed/
      )
      .waitFor();
   await pane
      .getByRole('button', { name: /Plan mode/ })
      .first()
      .click();
   await pane.getByRole('button', { name: /Full access/ }).click();
   await send('and now');
   await chat()
      .getByText(
         /Echo: and now \| model oc\/pro \| effort high \| mode build \| edit ask \| bash ask \| resumed/
      )
      .waitFor();
   const permissions = (await starts()).map(
      ({ permission }) => permission.edit + '/' + permission.bash
   );
   // Full access has no rules of its own: OpenCode asks and Flowie allows. VI: Full access không có luật riêng: OpenCode hỏi và Flowie cho phép.
   assert.deepEqual(permissions, ['ask/ask', 'allow/ask', 'ask/ask']);
   const passed = () => chat().getByText('Tests passed.').count();
   const before = await passed();
   await send('run the tests');
   await until('the command ran without a card', async () => (await passed()) > before);
});

test('Stop cancels the turn at once', async () => {
   await send('a slow one');
   await chat().getByText(/word3/).waitFor();
   await pane.getByRole('button', { name: 'Stop' }).click();
   await chat().getByText(/^Interrupted after /).waitFor();
   assert.equal(
      await chat()
         .getByText(/word59/)
         .count(),
      0
   );
   assert.match(await opencodeLog(), /"method":"session\/cancel"/);
});

// OpenCode 2 cannot fork a session, so the chat lets go of it and the terminal continues it. The command is read
// from the daemon: a terminal's login shell may find a real `opencode` before the stand-in.
// VI: OpenCode 2 không fork được phiên, nên chat buông phiên và terminal tiếp tục nó. Lệnh được đọc từ daemon: shell
// VI: đăng nhập của terminal có thể gặp `opencode` thật trước bản giả.
test('Continue in terminal hands the OpenCode session to `opencode --session`', async () => {
   const sessionId = /"sessionId":"(ses_[0-9a-f]+)"/.exec(await opencodeLog())?.[1];
   assert.ok(sessionId);
   const chatId = await chat().getAttribute('data-chat');
   assert.deepEqual(await callDaemon(profile, app, 'chat.forkCommand', chatId), {
      agent: 'opencode',
      command: `opencode --session ${sessionId}`,
   });
});

test('after a restart the OpenCode chat resumes the same session', async () => {
   await quit();
   await launch();
   await showTab(pane, 'agent-session');
   await chat()
      .getByText(/Echo: Say hello/)
      .waitFor();
   await send('after restart');
   await chat()
      .getByText(/Echo: after restart \| model oc\/pro \| effort high .* resumed/)
      .waitFor();
   await quit();
});

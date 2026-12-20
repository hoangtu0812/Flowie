// The native Claude Code chat end to end, with a stand-in `claude` (fixtures/fake-claude.mjs) that the
// real Agent SDK drives over stream-json: streaming answers, the three permission answers, plan mode,
// model changes, Stop, and resuming the same session after a restart.
// VI: Chat native Claude Code từ đầu tới cuối, với `claude` giả (fixtures/fake-claude.mjs) do Agent SDK thật
// VI: điều khiển qua stream-json: câu trả lời chạy dần, ba cách trả lời xin quyền, chế độ Plan, đổi model,
// VI: Stop, và tiếp tục đúng phiên sau khi mở lại app.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { signedInServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { stopDaemon } from './stop-daemon.mjs';
import { callDaemon, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
// Task DTD-7 for the brief of a chat's first message (DTD-1823). VI: Task DTD-7 cho tóm tắt của tin đầu (DTD-1823).
const TASK = {
   '/flowie/api/v1/issues/lookup/DTD-7?workspaceId=acme': {
      data: { id: 'i7', identifier: 'DTD-7', title: 'Greet in `src/hello.ts`', description: 'It should wave.', status: { name: 'Todo' } },
   },
   '/flowie/api/v1/comments?workspaceId=acme&issueId=i7&limit=3': {
      data: [{ content: 'Use a hand emoji.', author: { name: 'An' }, createdAt: '2026-12-20T01:00:00Z' }],
   },
   '/flowie/api/v1/documents/issue-links?workspaceId=acme&issueId=i7': { data: [{ id: 'd1', title: 'FDS · Greeting' }] },
};
const server = signedInServer((request, response) => {
   const found = TASK[request.url];
   if (!found) return response.writeHead(404).end();
   response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(found));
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
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-chat-')));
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

// The models Claude Code reports, with versions, are in a Claude chat that has never run, as after the app
// restarted for an update; before, it offered only Default, Opus, Sonnet and Haiku until a chat had run.
// VI: Model Claude Code báo, kèm phiên bản, có trong chat Claude chưa từng chạy, như sau khi app khởi động lại để
// VI: cập nhật; trước đây chat chỉ đưa ra Default, Opus, Sonnet và Haiku cho tới khi có chat chạy.
test('a Claude chat that has not run yet lists the versioned models', async () => {
   await launch();
   const chatId = randomUUID();
   const open = () => callDaemon(profile, app, 'chat.open', chatId, 'models', 'claude', home);
   const { models } = await open();
   assert.equal(models.find(({ value }) => value === 'sonnet')?.label, 'Sonnet');
   await until('Sonnet 5.5 in the chat', async () =>
      (await open()).models.some(({ label }) => label === 'Sonnet 5.5')
   );
   await callDaemon(profile, app, 'chat.close', chatId);
});

// A new chat's first message naming a task brings its brief and the files likely involved (DTD-1823).
// VI: Tin đầu của chat mới nhắc một task thì mang theo tóm tắt và các file có thể liên quan (DTD-1823).
test('the first message naming a Flowie task carries its brief', async () => {
   const repository = join(home, 'brief');
   await mkdir(join(repository, 'src'), { recursive: true });
   git(home, 'init', '-q', '-b', 'main', repository);
   await writeFile(join(repository, 'src', 'hello.ts'), 'export {};\n');
   await writeFile(join(repository, 'src', 'greet.ts'), 'export {};\n');
   git(repository, 'add', '.');
   git(repository, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '-m', 'DTD-7 first greeting');
   const chatId = randomUUID();
   await callDaemon(profile, app, 'chat.open', chatId, 'brief', 'claude', repository);
   await callDaemon(profile, app, 'chat.message', chatId, 'please do DTD-7');
   let records = [];
   await until('the agent answers with the brief', async () => {
      records = (await callDaemon(profile, app, 'chat.open', chatId, 'brief', 'claude', repository)).records;
      return records.some(({ kind, text }) => kind === 'text' && /Echo: please do DTD-7/.test(text ?? ''));
   });
   const echo = records.find(({ kind, text }) => kind === 'text' && /Echo:/.test(text ?? '')).text;
   assert.match(echo, /Task: DTD-7 · Greet in `src\/hello\.ts`/);
   assert.match(echo, /- An, 2026-12-20: Use a hand emoji\./);
   assert.match(echo, /- FDS · Greeting \(d1\)/);
   assert.match(echo, /- src\/hello\.ts \(named in the task\)/);
   assert.match(echo, /- src\/greet\.ts \(changed in commits of DTD-7\)/);
   assert.ok(records.some(({ kind, text }) => kind === 'notice' && text === 'Flowie added the brief of DTD-7 with 2 likely files.'));
   // The person's own bubble keeps only their words. VI: Bong bóng của người dùng chỉ giữ lời của họ.
   assert.equal(records.find(({ kind }) => kind === 'user').text, 'please do DTD-7');
   await callDaemon(profile, app, 'chat.close', chatId);
});

test('Create worktree with Claude opens a chat that streams the answer to the first request', async () => {
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Say hello');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await chat().getByText('Say hello', { exact: true }).waitFor();
   await chat()
      .getByText(/Echo: Say hello \| model default \| mode default/)
      .waitFor();
   await chat()
      .getByText(/^Worked for|Echo/)
      .first()
      .waitFor();
   // An ordinary agent chat has no bot picture (DTD-1733). VI: Chat agent thường không có ảnh bot (DTD-1733).
   assert.equal(await chat().locator('[data-turn-picture], [data-bot-picture]').count(), 0);
});

test('a file edit waits for permission; Allow for this session lets it through', async () => {
   await send('please write the notes');
   await pane.getByText('Edit notes.md?').waitFor();
   await pane.getByText('notes from the agent').waitFor();
   await pane.getByRole('button', { name: 'Allow for this session' }).click();
   await chat().getByText('Done writing.').waitFor();
   assert.equal(await readFile(join(folder, 'notes.md'), 'utf8'), 'notes from the agent\n');
   const log = await readFile(join(home, 'fake.log'), 'utf8');
   assert.match(log, /"destination":"session"/);
});

test('Deny with words tells the agent what to do instead', async () => {
   await send('write it again');
   await pane.getByText('Edit notes.md?').waitFor();
   await pane.getByPlaceholder(/Or tell Claude/).fill('put it in docs/ instead');
   await pane.getByPlaceholder(/Or tell Claude/).press('Enter');
   await chat().getByText('Not written: put it in docs/ instead').waitFor();
});

test('links with broken percent-encoding draw as plain text and the chat keeps working', async () => {
   await send('say bad links');
   await chat().getByText('Still here.').waitFor();
   // Each is inert text, not a link, and clicking it changes nothing. VI: Mỗi cái là chữ thường, không phải link, bấm không đổi gì.
   for (const name of ['bad one', 'bad two', 'bad three', 'bad drive', 'bad url']) {
      await chat().locator('[data-inert-link]', { hasText: name }).click();
   }
   assert.equal(await chat().getByRole('link', { name: /^bad / }).count(), 0);
   await input().waitFor();
});

test('the model and plan mode change while chatting; approving the plan leaves plan mode', async () => {
   await pane
      .getByRole('button', { name: /Default \(fake\)|Default/ })
      .last()
      .click();
   await pane.getByRole('button', { name: /^Opus/ }).click();
   await pane.getByRole('button', { name: /Ask for approval/ }).click();
   await pane.getByRole('button', { name: /Plan mode/ }).click();
   await send('make a plan');
   await pane.getByText('Ready to start?').waitFor();
   await pane.getByRole('button', { name: 'Approve plan' }).click();
   await chat().getByText('Plan approved, mode default.').waitFor();
   await send('which model');
   await chat()
      .getByText(/Echo: which model \| model opus \| mode default/)
      .waitFor();
   // Claude Code's own Auto mode reaches the agent as it is, then the chat asks again (DTD-1819).
   // VI: Chế độ Auto của Claude Code tới agent đúng như vậy, rồi chat trở lại hỏi trước (DTD-1819).
   await pane.getByRole('button', { name: /Ask for approval/ }).click();
   await pane.getByRole('button', { name: /^Auto Approves safe actions/ }).click();
   await send('which mode');
   await chat()
      .getByText(/Echo: which mode \| model opus \| mode auto/)
      .waitFor();
   await pane.getByRole('button', { name: 'Auto', exact: true }).click();
   await pane.getByRole('button', { name: /Ask for approval/ }).click();
});

// The agent's question board has an "Other" row to type an answer (DTD-1762). Not run on the machine it was
// written on: it needs Electron, so CI runs it. VI: Bảng câu hỏi của agent có mục "Other" để tự gõ câu trả lời
// VI: (DTD-1762). Chưa chạy trên máy viết ra nó vì cần Electron; CI sẽ chạy.
test('a question board takes typed answers through Other, mixed with listed ones', async () => {
   await send('ask me the questions');
   await pane.getByText('Which database?').waitFor();
   const answerButton = pane.getByRole('button', { name: 'Answer', exact: true });
   const other = pane.getByRole('button', { name: 'Other', exact: true });
   const typed = (question) => pane.getByLabel(question);
   // Only the questions with options have an Other row; the one without options is the typed box itself.
   // VI: Chỉ câu có lựa chọn mới có mục Other; câu không có lựa chọn thì chính là ô nhập.
   assert.equal(await other.count(), 2);
   await typed('When should it ship?').waitFor();
   // One answer: Other replaces the listed one, and an empty or blank box is no answer yet.
   // VI: Câu một đáp án: Other thay đáp án đã chọn; ô trống hay chỉ có khoảng trắng thì chưa là đáp án.
   await pane.getByRole('button', { name: 'Postgres' }).click();
   await other.first().click();
   assert.equal(
      await pane.evaluate(() => document.activeElement?.getAttribute('aria-label')),
      'Which database?'
   );
   assert.equal(await pane.getByRole('button', { name: 'Postgres' }).getAttribute('aria-pressed'), 'false');
   await typed('Which database?').fill('   ');
   await pane.getByRole('button', { name: 'lint' }).click();
   await typed('When should it ship?').fill('next week');
   assert.equal(await answerButton.isDisabled(), true);
   await typed('Which database?').fill('Postgres 16, with pgvector');
   // The words typed stay when another answer is chosen and Other is chosen again.
   // VI: Chữ đã gõ được giữ khi chọn đáp án khác rồi chọn lại Other.
   await pane.getByRole('button', { name: 'SQLite' }).click();
   assert.equal(await typed('Which database?').count(), 0);
   await other.first().click();
   assert.equal(await typed('Which database?').inputValue(), 'Postgres 16, with pgvector');
   // Many answers: the typed words join the listed ones.
   // VI: Câu nhiều đáp án: chữ tự gõ đi kèm các đáp án đã chọn.
   await other.nth(1).click();
   await typed('Which checks?').fill('e2e');
   // Enter that ends an input-method composition does not send; a plain Enter does.
   // VI: Enter chốt chữ của bộ gõ thì không gửi; Enter thường thì gửi.
   await typed('When should it ship?').evaluate((box) =>
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
   );
   assert.equal(await answerButton.isDisabled(), false);
   await typed('When should it ship?').press('Enter');
   await chat().getByText('Got 3 answers.').waitFor();
   const sent = (await readFile(join(home, 'fake.log'), 'utf8'))
      .split('\n')
      .filter((line) => line.startsWith('answer '))
      .map((line) => JSON.parse(line.slice('answer '.length)))
      .find((one) => one.updatedInput?.answers);
   assert.deepEqual(sent.updatedInput.answers, {
      'Which database?': 'Postgres 16, with pgvector',
      'Which checks?': 'lint, e2e',
      'When should it ship?': 'next week',
   });
});

test('Stop ends a turn at once and keeps what was queued', async () => {
   await send('a slow one');
   await chat().getByText(/word3/).waitFor();
   await send('queued for later');
   await pane.getByText('Queued', { exact: true }).waitFor();
   await pane.getByRole('button', { name: 'Stop' }).click();
   await chat().getByText('Interrupted by the user.').waitFor();
   assert.equal(
      await chat()
         .getByText(/word59/)
         .count(),
      0
   );
   await pane.getByText('Queued', { exact: true }).waitFor();
   await pane.getByRole('button', { name: 'Send now' }).click();
   await chat()
      .getByText(/Echo: queued for later/)
      .waitFor();
});

test('after a restart the chat shows its history and resumes the same session', async () => {
   const tabs = await pane.evaluate(() => document.querySelectorAll('[data-chat]').length);
   assert.equal(tabs, 1);
   await quit();
   // With nothing running the daemon lingers a few seconds; a restart is only a restart once it is gone.
   // VI: Khi không có gì chạy, daemon nán lại vài giây; chỉ là khởi động lại thật khi nó đã thoát.
   await until('the daemon gone', () => !existsSync(join(profile, 'daemon.json')));
   await launch();
   await chat()
      .getByText(/Echo: Say hello/)
      .waitFor();
   await send('after restart');
   await chat()
      .getByText(/Echo: after restart \| model opus .* resumed/)
      .waitFor();
   const log = await readFile(join(home, 'fake.log'), 'utf8');
   assert.match(log, /--resume=/);
   assert.ok(existsSync(join(profile, 'ai-chats')));
   // Quitting ends each chat's agent, so none is left holding the worktree.
   // VI: Thoát app dừng agent của từng chat nên không còn tiến trình nào giữ worktree.
   await quit();
});

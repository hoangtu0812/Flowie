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
import { chmod, mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { endApp } from './stop-daemon.mjs';
import { callDaemon, newWorktree, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const requests = [];
const server = flowieServer((request, response) => {
   requests.push(request.url);
   response.writeHead(404).end();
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

// A picture for the pull request, when FLOWIE_SHOTS names a folder. VI: Ảnh cho pull request, khi FLOWIE_SHOTS chỉ một thư mục.
const shot = async (name) => process.env.FLOWIE_SHOTS && pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `${name}.png`) });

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

after(() => endApp({ profile, running, server, folder: home }));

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

// The app has no connection to Flowie: a first message naming a task goes out as typed, and the agent reads the task
// through Flowie's MCP server when it has one.
// VI: App không kết nối Flowie: tin đầu nhắc một task được gửi đúng như đã gõ, và agent đọc task qua MCP server của Flowie
// VI: khi có.
test('a first message naming a Flowie task goes out as typed, with nothing asked of the server', async () => {
   const repository = join(home, 'named');
   git(home, 'init', '-q', '-b', 'main', repository);
   const chatId = randomUUID();
   await callDaemon(profile, app, 'chat.open', chatId, 'named', 'claude', repository);
   await callDaemon(profile, app, 'chat.message', chatId, 'please do DTD-7');
   let records = [];
   await until('the agent answers', async () => {
      records = (await callDaemon(profile, app, 'chat.open', chatId, 'named', 'claude', repository)).records;
      return records.some(({ kind, text }) => kind === 'text' && /Echo: please do DTD-7/.test(text ?? ''));
   });
   assert.ok(!records.some(({ text }) => /Task: DTD-7|Flowie added the brief/.test(text ?? '')));
   assert.deepEqual(requests, []);
   await callDaemon(profile, app, 'chat.close', chatId);
});

test('Create worktree with Claude opens a chat that streams the answer to the first request', async () => {
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Say hello');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await chat().getByText('Say hello', { exact: true }).waitFor();
   await chat()
      .getByText(/Echo: Say hello \| model sonnet \| mode default/)
      .waitFor();
   await chat()
      .getByText(/^Worked for|Echo/)
      .first()
      .waitFor();
});

test('a file edit waits for permission; Allow for this session lets it through', async () => {
   await send('please write the notes');
   await pane.getByText(/wants to edit notes.md/).waitFor();
   await pane.getByText('notes from the agent').waitFor();
   await pane.getByRole('button', { name: 'Allow for this session' }).click();
   await chat().getByText('Done writing.').waitFor();
   assert.equal(await readFile(join(folder, 'notes.md'), 'utf8'), 'notes from the agent\n');
   const log = await readFile(join(home, 'fake.log'), 'utf8');
   assert.match(log, /"destination":"session"/);
   // The turn ends with what it changed: the file, then the change. VI: Lượt kết thúc bằng những gì nó đã đổi: file, rồi thay đổi.
   const changes = chat().locator('[data-turn-changes]');
   assert.equal(await changes.count(), 1);
   assert.match(await changes.textContent(), /^1 file changed\s*\+1$/);
   await changes.getByRole('button', { name: /1 file changed/ }).click();
   await changes.getByRole('button', { name: /notes\.md/ }).click();
   await changes.getByText('notes from the agent').waitFor();
   await shot('turn-changes');
});

test('Deny with words tells the agent what to do instead', async () => {
   await send('write it again');
   await pane.getByText(/wants to edit notes.md/).waitFor();
   await pane.getByPlaceholder(/Or tell Claude/).fill('put it in docs/ instead');
   await pane.getByPlaceholder(/Or tell Claude/).press('Enter');
   await chat().getByText('Not written: put it in docs/ instead').waitFor();
   // Nothing was changed, so nothing says so. VI: Không đổi gì thì không có thẻ nào.
   assert.equal(await chat().locator('[data-turn-changes]').count(), 1);
});

test("the agent's to-do list stays pinned above the message box and follows its work", async () => {
   const plan = chat().locator('[data-plan]');
   const steps = () => plan.locator('[data-step]').evaluateAll((all) => all.map((one) => `${one.dataset.step} ${one.textContent}`));
   await send('work through a list');
   await until('the first step under way', async () => (await steps()).join('|') === 'now Read the code|todo Write the note|todo Run the tests');
   assert.equal(await plan.locator('[data-plan-count]').innerText(), '0/3');
   await shot('plan-working');
   // Asking for a permission folds it to one line that names the step; the title opens it again.
   // VI: Xin quyền thì gấp còn một dòng có tên bước; bấm tiêu đề để mở lại.
   await chat().locator('[data-plan="asking"]').waitFor();
   assert.deepEqual(await steps(), []);
   assert.match(await plan.innerText(), /Write the note\s+1\/3/);
   await shot('plan-asking');
   await plan.getByRole('button').click();
   assert.deepEqual(await steps(), ['done Read the code', 'now Write the note', 'todo Run the tests']);
   await pane.getByRole('button', { name: 'Deny' }).click();
   await chat().getByText('The list is done.').waitFor();
   await chat().locator('[data-plan="finished"]').waitFor();
   assert.deepEqual(await steps(), []);
   assert.match(await plan.innerText(), /Plan finished\s+3\/3/);
   await send('something else');
   await plan.waitFor({ state: 'detached' });
   await chat().getByText('Echo: something else').waitFor();
});

test("Claude Code's guess at the next message waits in the empty box, Tab writes it, and a turn takes it away", async () => {
   const box = pane.locator('[data-chat]:visible [data-chat-input]').first();
   const shown = () => box.getAttribute('placeholder');
   await send('suggest next');
   await until('the guess', async () => (await shown()) === 'run the tests  (Tab)');
   // Letters of one's own come first. VI: Chữ người dùng tự gõ được ưu tiên.
   await box.fill('no');
   assert.match(await shown(), /^Message Claude/);
   await box.fill('');
   await box.press('Tab');
   assert.equal(await box.inputValue(), 'run the tests');
   await box.press('Enter');
   await chat().getByText('Echo: run the tests').waitFor();
   await until('the guess gone', async () => /^Message Claude/.test(await shown()));
});

test('each turn says what it used, not what the whole session did, with the totals a click away', async () => {
   const lines = () => chat().locator('[data-turn-use] > button').allInnerTexts();
   const { worktreeId, spent } = await callDaemon(profile, app, 'chat.open', await chat().getAttribute('data-chat'), 'known', 'claude');
   // The line of the last turn is drawn a moment after its answer. VI: Dòng của lượt cuối được vẽ sau câu trả lời một chút.
   await until('a line for each turn', async () => (await lines()).length === spent.turns);
   const all = await lines();
   assert.ok(all.length > 2, `${all.length} turns`);
   assert.deepEqual([...new Set(all)], ['1k in · 90% cache · 50 out · ~$0.02']);
   // Another chat of the same worktree, closed again, so its count is read from its journal.
   // VI: Một chat khác của cùng worktree, đã đóng lại, nên số của nó được đọc từ journal.
   const other = randomUUID();
   await callDaemon(profile, app, 'chat.open', other, worktreeId, 'claude', folder);
   await callDaemon(profile, app, 'chat.message', other, 'hello');
   await until('the other chat answered', async () => (await callDaemon(profile, app, 'chat.open', other, worktreeId, 'claude', folder)).spent?.turns === 1);
   await callDaemon(profile, app, 'chat.close', other);
   await chat().locator('[data-turn-use] > button').last().click();
   const detail = chat().locator('[data-turn-use-detail]');
   await detail.getByText('This worktree (chats: 2)').waitFor();
   const words = (await detail.innerText()).replace(/\s+/g, ' ');
   assert.match(words, /New input 10 Read from cache 900 Written to cache 90 Output 50 Estimated cost \$0\.02/);
   const tokens = (turns) => `${((1050 * turns) / 1000).toLocaleString('en', { maximumFractionDigits: 1 })}k · $${(0.02 * turns).toFixed(2)}`;
   assert.ok(words.includes(`This chat (turns: ${all.length}) ${tokens(all.length)}`), words);
   assert.ok(words.includes(`This worktree (chats: 2) ${tokens(all.length + 1)}`), words);
   await shot('turn-use');
   await pane.keyboard.press('Escape');
   await detail.waitFor({ state: 'detached' });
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
      .getByRole('button', { name: /^Sonnet/ })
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
   await chat().getByText(/^Interrupted after /).waitFor();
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

// Sends a message whose answer takes nine seconds, and goes on once it is being written. VI: Gửi tin có câu trả lời kéo dài chín giây, rồi đi tiếp khi nó đang được viết.
async function slowly(text) {
   const words = chat().getByText(/word3/);
   const before = await words.count();
   await send(text);
   await until('the answer being written', async () => (await words.count()) > before);
}

test('Ctrl+Enter and Send now put a message into the running turn, and Edit takes a waiting one back to the box', async () => {
   const turns = await chat().locator('[data-turn-actions]').count();
   await slowly('a slow one again');
   await send('waits first');
   await pane.getByText('Queued', { exact: true }).waitFor();
   await input().fill('a draft');
   await pane.getByRole('button', { name: 'Edit', exact: true }).click();
   await pane.getByText('Queued', { exact: true }).waitFor({ state: 'detached' });
   await until('both texts in the box', async () => (await input().inputValue()) === 'a draft\n\nwaits first');
   await input().fill('straight in');
   await input().press('Control+Enter');
   await chat().getByText('straight in', { exact: true }).waitFor();
   await send('from the queue');
   await pane.getByText('Queued', { exact: true }).waitFor();
   await shot('queued-while-working');
   await pane.getByRole('button', { name: 'Send now' }).click();
   await pane.getByText('Queued', { exact: true }).waitFor({ state: 'detached' });
   await chat().getByText('Joined: from the queue').waitFor({ timeout: 30_000 });
   // Said after the last words: those stay in sight too once the turn is over. VI: Nói sau lời cuối: khi lượt xong, lời đó vẫn thấy.
   // One turn took all three, and what was said in it stays in sight. VI: Một lượt nhận cả ba, và lời đã nói trong đó vẫn thấy.
   await until('one more turn', async () => (await chat().locator('[data-turn-actions]').count()) === turns + 1);
   await chat().getByText(/word59/).last().waitFor();
   await chat().getByText('straight in', { exact: true }).waitFor();
   await shot('joined');
});

test('Stop also stops a message the agent had not read yet', async () => {
   await slowly('a slow third one');
   await input().fill('not read yet');
   await input().press('Control+Enter');
   await chat().getByText('not read yet', { exact: true }).waitFor();
   await pane.getByRole('button', { name: 'Stop' }).click();
   await pane.getByRole('button', { name: 'Stop' }).waitFor({ state: 'detached' });
   await send('go on now');
   await chat().getByText(/Echo: go on now \|/).waitFor();
   assert.equal(await chat().getByText(/(Echo|Joined): not read yet/).count(), 0);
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
   // The count of the resumed session started over, and the turn still shows its own use. VI: Bộ đếm của phiên được resume bắt đầu lại, và lượt vẫn hiện đúng phần của nó.
   await until('what the resumed turn used', async () => (await chat().locator('[data-turn-use] > button').last().innerText()) === '1k in · 90% cache · 50 out · ~$0.02');
   // A session taken over from a terminal: what it cost before is unknown, so its first turn shows tokens only.
   // VI: Phiên nhận lại từ terminal: không biết trước đó đã tốn bao nhiêu, nên lượt đầu chỉ có token.
   const taken = randomUUID();
   const { worktreeId } = await callDaemon(profile, app, 'chat.open', await chat().getAttribute('data-chat'), 'known', 'claude');
   await callDaemon(profile, app, 'chat.adopt', taken, worktreeId, 'claude', randomUUID(), [], 'Taken over.');
   for (const turn of [1, 2]) {
      await callDaemon(profile, app, 'chat.message', taken, `turn ${turn}`);
      await until(`turn ${turn}`, async () => {
         const { spent } = await callDaemon(profile, app, 'chat.open', taken, worktreeId, 'claude');
         return spent?.turns === turn && spent.tokens === 1050 * turn && spent.priced === turn - 1;
      });
   }
   assert.ok(existsSync(join(profile, 'ai-chats')));
   // Quitting ends each chat's agent, so none is left holding the worktree.
   // VI: Thoát app dừng agent của từng chat nên không còn tiến trình nào giữ worktree.
   await quit();
});

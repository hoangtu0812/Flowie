// The native Codex chat end to end, with a stand-in `codex app-server` (fixtures/fake-codex.mjs): the
// answer streams, a command and a file change wait for permission, plan mode ends in "Implement the
// plan", Stop ends a turn, the thread resumes after a restart, a Claude chat moves to Codex with the
// conversation so far, and Continue in terminal forks the session in a terminal tab.
// VI: Chat native Codex từ đầu tới cuối, với `codex app-server` giả (fixtures/fake-codex.mjs): câu trả lời
// VI: chạy dần, lệnh và thay đổi file chờ xin quyền, chế độ Plan kết thúc bằng "Implement the plan", Stop dừng
// VI: lượt, thread được resume sau khi mở lại app, chat Claude chuyển sang Codex kèm cuộc trò chuyện trước đó,
// VI: và Continue in terminal fork phiên trong một tab terminal.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { newWorktree, showTab, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE_CODEX = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
const FAKE_CLAUDE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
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
         FAKE_CODEX_LOG: join(home, 'codex.log'),
         // The person's own default, and a project config that sets another. VI: Mặc định của người dùng, và config dự án đặt model khác.
         FAKE_CODEX_MODEL: 'gpt-mini',
         FAKE_CODEX_PROJECT_MODEL: 'gpt-fake',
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

// The chat in front: those of every branch of a project share one desk. VI: Chat ở trước: chat của mọi nhánh trong một dự án dùng chung một bàn.
const chat = () => pane.locator('[data-tile][data-front]:visible [data-chat]');
const input = () => chat().locator('[data-chat-input]');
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
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-codex-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   for (const [name, fake] of [
      ['codex', FAKE_CODEX],
      ['claude', FAKE_CLAUDE],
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

test('Create worktree with Codex opens a chat that streams the answer from a new thread', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await createWorktree('Say hello', 'codex');
   await chat().getByText('Say hello', { exact: true }).waitFor();
   await chat()
      .getByText(
         /Echo: Say hello \| model gpt-fake \| mode on-request\/readOnly \| collab default \| effort medium \| new/
      )
      .waitFor();
   const log = await readFile(join(home, 'codex.log'), 'utf8');
   assert.match(log, /"clientInfo":\{"name":"flowie_desktop"/);
   assert.match(log, /"experimentalApi":true/);
   assert.match(log, /"method":"thread\/start".*"approvalsReviewer":"user".*"sandbox":"read-only"/);
   assert.match(log, /"method":"turn\/start".*"approvalsReviewer":"user"/);
   // The daemon's journal names the running app-server, so a daemon after a crash can report it. On a busy computer each
   // may come late: it is asked for again until the system answers (process-tree.ts).
   // VI: Journal của daemon ghi app-server đang chạy, để daemon sau một lần sập báo được nó. Trên máy đang bận, cả hai có thể
   // VI: tới muộn: chúng được hỏi lại cho tới khi hệ thống trả lời (process-tree.ts).
   const { pid: daemon } = JSON.parse(await readFile(join(profile, 'daemon.json'), 'utf8'));
   const children = join(profile, 'children');
   const name = await until('the journal of the daemon', async () => {
      const names = await readdir(children).catch(() => []);
      return names.find((entry) => entry.startsWith(`${daemon}-`) && entry.endsWith('.json'));
   }, 60_000);
   await until('the app-server in the journal', async () => {
      const journal = JSON.parse(await readFile(join(children, name), 'utf8').catch(() => '{}'));
      return journal.owner?.pid === daemon && journal.children?.length > 0;
   }, 60_000);
   // The model menu lists what Codex reported. VI: Menu model liệt kê những gì Codex báo.
   await pane
      .getByRole('button', { name: /Default/ })
      .last()
      .click();
   await pane.getByRole('button', { name: 'GPT Mini', exact: true }).waitFor();
   // The composer and the menu both name the model Default stands for: the one this thread runs, not the list's.
   // VI: Ô soạn và menu đều nêu model mà Default chỉ: model thread này đang chạy, không phải model của danh sách.
   assert.equal(await pane.getByRole('button', { name: /^Default · GPT Fake/ }).count(), 2);
   await pane.keyboard.press('Escape');
});

test('a command waits for permission; Allow runs it and shows its output', async () => {
   await send('please run the tests');
   await pane.getByText(/wants to run a command/).waitFor();
   await pane.getByText('npm test').first().waitFor();
   await pane.getByRole('button', { name: 'Allow', exact: true }).click();
   await chat().getByText('Tests passed.').waitFor();
   assert.match(
      await readFile(join(home, 'codex.log'), 'utf8'),
      /"approval":"command","decision":"accept"/
   );
});

test('a file change shows its diff; Allow for this session writes it, Deny declines it', async () => {
   await send('edit the notes');
   await pane.getByText(/wants to edit notes.md/).waitFor();
   await pane.getByText('+notes from codex').waitFor();
   await pane.getByRole('button', { name: 'Allow for this session' }).click();
   await chat().getByText('Edited.', { exact: true }).waitFor();
   assert.equal(await readFile(join(folder, 'notes.md'), 'utf8'), 'notes from codex\n');
   await send('edit them again');
   assert.match(await chat().locator('[data-turn-changes]').textContent(), /^1 file changed\s*\+1$/);
   await pane.getByText(/wants to edit notes.md/).waitFor();
   await pane.getByRole('button', { name: 'Deny', exact: true }).click();
   await chat().getByText('Not edited.').waitFor();
   const log = await readFile(join(home, 'codex.log'), 'utf8');
   assert.match(log, /"approval":"file","decision":"acceptForSession"/);
   assert.match(log, /"approval":"file","decision":"decline"/);
});

// Codex's questions take a typed answer through Other (DTD-1762): sent whole even with a comma in it, and a
// secret one is typed in a masked box and kept nowhere in the chat. Not run on the machine it was written on:
// it needs Electron, so CI runs it.
// VI: Câu hỏi của Codex nhận câu tự gõ qua Other (DTD-1762): gửi nguyên dù có dấu phẩy, câu bí mật gõ trong ô
// VI: che chữ và chat không lưu ở đâu. Chưa chạy trên máy viết ra nó vì cần Electron; CI sẽ chạy.
test('a Codex question takes a typed answer with a comma whole, and a secret one stays out of the chat', async () => {
   await send('ask me the questions');
   await pane.getByText('Which database?').waitFor();
   const answerButton = pane.getByRole('button', { name: 'Answer', exact: true });
   await pane.getByRole('button', { name: 'Other', exact: true }).click();
   await pane.getByLabel('Which database?').fill('Postgres 16, with pgvector');
   await pane.getByLabel('When should it ship?').fill('next week, maybe');
   // The secret box hides what is typed, and nothing counts until it has an answer.
   // VI: Ô bí mật che chữ đang gõ, và chưa có đáp án thì chưa tính.
   assert.equal(await pane.getByLabel('Which token?').getAttribute('type'), 'password');
   assert.equal(await answerButton.isDisabled(), true);
   await pane.getByLabel('Which token?').fill('hunter2');
   await answerButton.click();
   await chat().getByText('Got 3 answers.').waitFor();
   const { userInput } = JSON.parse(
      (await readFile(join(home, 'codex.log'), 'utf8')).split('\n').find((line) => line.includes('"userInput"'))
   );
   assert.deepEqual(userInput, {
      db: { answers: ['Postgres 16, with pgvector'] },
      when: { answers: ['next week, maybe'] },
      token: { answers: ['hunter2'] },
   });
   // The chat keeps the question but not the secret answer. VI: Chat giữ câu hỏi nhưng không giữ đáp án bí mật.
   assert.equal(await chat().getByText('hunter2').count(), 0);
   const kept = await readdir(join(profile, 'ai-chats'), { recursive: true, withFileTypes: true });
   for (const file of kept.filter((one) => one.isFile())) {
      assert.ok(!(await readFile(join(file.parentPath, file.name), 'utf8')).includes('hunter2'), file.name);
   }
});

test('plan mode ends in a plan to approve; approving implements it outside plan mode', async () => {
   await pane.getByRole('button', { name: /Ask for approval/ }).click();
   await pane.getByRole('button', { name: /Plan mode/ }).click();
   await send('make a plan');
   await pane.getByText('Ready to start?').waitFor();
   await pane.getByText('Fix the bug').first().waitFor();
   await pane.getByRole('button', { name: 'Approve plan' }).click();
   await chat()
      .getByText(
         /Echo: Implement the plan\. \| model gpt-fake \| mode on-request\/readOnly \| collab default/
      )
      .waitFor();
   assert.match(
      await readFile(join(home, 'codex.log'), 'utf8'),
      /"collaborationMode":\{"mode":"plan"/
   );
});

test('Full access and another model apply to the next turn; Stop ends a turn at once', async () => {
   await pane.getByRole('button', { name: /Ask for approval/ }).click();
   await pane.getByRole('button', { name: /Full access/ }).click();
   await pane
      .getByRole('button', { name: /Default/ })
      .last()
      .click();
   await pane.getByRole('button', { name: 'GPT Mini', exact: true }).click();
   await send('which settings');
   await chat()
      .getByText(/Echo: which settings \| model gpt-mini \| mode never\/dangerFullAccess/)
      .waitFor();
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
   assert.match(await readFile(join(home, 'codex.log'), 'utf8'), /"method":"turn\/interrupt"/);
   await send('another slow one');
   await until('it is under way', async () => (await chat().getByText(/word3/).count()) >= 2);
   await input().fill('one more thing');
   await input().press('Control+Enter');
   await chat().getByText('Joined: one more thing').waitFor({ timeout: 30_000 });
   await until('the turn over', async () => (await chat().locator('[data-turn-actions]').last().getByRole('button', { name: 'Copy' }).count()) === 1);
   // Every turn, the stopped one too, says what it used itself, not what the thread did (DTD-1829); Codex reports no cost.
   // VI: Mọi lượt, cả lượt bị dừng, nói đúng phần nó dùng chứ không phải cả thread (DTD-1829); Codex không báo chi phí.
   const used = await chat().locator('[data-turn-use] > button').allInnerTexts();
   assert.equal(used.length, await chat().locator('[data-turn-actions]').count());
   assert.deepEqual([...new Set(used)], ['2k in · 80% cache · 200 out']);
});

test('Continue in terminal forks the Codex thread in a terminal tab', async () => {
   const log = await readFile(join(home, 'codex.log'), 'utf8');
   const threadId = /"method":"thread\/start".*?\n.*?"threadId":"([0-9a-f-]{36})"/s.exec(log)?.[1];
   assert.ok(threadId);
   // The button comes out only when the tile is pointed at. VI: Nút chỉ hiện ra khi trỏ vào ô.
   await pane.locator('[data-tile][data-front]:visible [data-tile-bar]').hover();
   await pane.getByRole('button', { name: 'Continue in terminal' }).click();
   // On a miss the error carries what the terminal shows and whether the command ran, which tells a command that
   // never ran from one that is late. VI: Khi hụt, lỗi kèm nội dung terminal và việc lệnh đã chạy chưa, để phân biệt
   // VI: lệnh không bao giờ chạy với lệnh chạy trễ.
   const clicked = Date.now();
   const shownNow = () => pane.locator('.xterm-rows').last().innerText().catch(() => '');
   // Up to 60 s: on a loaded Windows runner PowerShell and the stand-in agent took 6 to 19 s, and a wait of 20 s ran out.
   // VI: Tối đa 60 giây: trên runner Windows bận, PowerShell và agent giả mất 6 đến 19 giây, nên mức chờ 20 giây đã cạn.
   await until('the fork', async () => (await shownNow()).replace(/\r?\n/g, '').includes(`forked ${threadId} with notify, asks you`), 60_000).catch(async (error) => {
      const ran = await readFile(join(home, 'codex.log.terminal'), 'utf8').catch(() => 'no');
      throw new Error(`${error.message} after ${Date.now() - clicked} ms; command ran: ${ran.trim() || 'no'}\nterminal shows:\n${await shownNow()}`);
   });
});

test('after a restart the Codex chat resumes the same thread', async () => {
   await quit();
   await launch();
   await showTab(pane, 'agent-session');
   await chat()
      .getByText(/Echo: Say hello/)
      .waitFor();
   // Off Full access, which asks nobody. VI: Rời Full access, chế độ không hỏi ai.
   await chat().getByRole('button', { name: /Full access/ }).click();
   await pane.getByRole('button', { name: /Ask for approval/ }).last().click();
   await chat().getByRole('button', { name: /Ask for approval/ }).waitFor();
   await send('after restart');
   await chat()
      .getByText(/Echo: after restart \| model gpt-mini .* resumed/)
      .waitFor();
   assert.match(await readFile(join(home, 'codex.log'), 'utf8'), /"method":"thread\/resume".*"approvalsReviewer":"user"/);
   await until('what the resumed turn used', async () => (await chat().locator('[data-turn-use] > button').last().innerText()) === '2k in · 80% cache · 200 out');
});

// The window's code runs as its preload, in Electron's isolated world 999, whose window object Playwright's evaluate does not see.
// VI: Mã của cửa sổ chạy ở preload, trong thế giới riêng 999 của Electron, nơi evaluate của Playwright không thấy đối tượng window.
const inPage = (code) => app.evaluate(({ webContents }, code) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).executeJavaScriptInIsolatedWorld(999, [{ code }]), code);

// The first letters typed after a pause while the agent works: the chat's clock has asked for a redraw that still waits, and the
// words arrive before it. A listener that sets state before React hears of the typing would have that redraw empty the box.
// VI: Những chữ đầu gõ sau một lúc nghỉ khi agent đang làm: đồng hồ của chat đã xin vẽ lại và lần vẽ còn chờ, thì chữ tới trước. Một
// VI: listener đổi state trước khi React biết có chữ gõ sẽ khiến lần vẽ đó xoá trắng ô nhập.
test('words typed while a redraw of the chat waits stay in the message box', async () => {
   await inPage(`globalThis.clocks = []; globalThis.setInterval = ((every) => (run, wait, ...rest) => (wait === 1000 && clocks.push(run), every(run, wait, ...rest)))(setInterval); 0`);
   await send('a slow one');
   await pane.getByRole('button', { name: 'Stop' }).waitFor();
   await input().focus();
   // The reply card counts as typing for 1.5 s after the last letter. VI: Thẻ trả lời coi là đang gõ trong 1,5 giây sau chữ cuối.
   await new Promise((resolve) => setTimeout(resolve, 1700));
   // The clock ticks between the key and its letters. React ranks an update by the event at hand, and a clock has none.
   // VI: Đồng hồ nhảy giữa phím bấm và chữ của nó. React xếp hạng cập nhật theo event đang diễn ra, còn đồng hồ thì không có event.
   await inPage(`addEventListener('beforeinput', () => {
      const own = Object.getOwnPropertyDescriptor(globalThis, 'event');
      Object.defineProperty(globalThis, 'event', { value: undefined, configurable: true });
      for (const tick of clocks) tick();
      Object.defineProperty(globalThis, 'event', own);
   }, { capture: true, once: true }); 0`);
   await pane.keyboard.insertText('and one more thing');
   assert.equal(await input().inputValue(), 'and one more thing');
   await input().fill('');
   await pane.getByRole('button', { name: 'Stop' }).click();
   await pane.getByRole('button', { name: 'Stop' }).waitFor({ state: 'detached' });
});

// The keys a terminal in front asks for a frame later must not come after the person has gone to a chat: the words of a
// message went to the terminal and the chat sent nothing. The frames are held here, as on a slow start.
// VI: Bàn phím mà terminal ở trước xin sau một khung hình không được tới sau khi người dùng đã sang chat: chữ của tin nhắn rơi vào
// VI: terminal và chat không gửi gì. Ở đây các khung hình được giữ lại, như khi app khởi động chậm.
test('a terminal left before its frame came does not take the keys from the message box', async () => {
   await inPage(`{
      const { requestAnimationFrame: ask, cancelAnimationFrame: drop } = window;
      const held = new Map();
      let last = 0;
      window.requestAnimationFrame = (run) => (held.set(--last, run), last);
      window.cancelAnimationFrame = (id) => (held.delete(id), drop(id));
      window.letFrames = () => {
         Object.assign(window, { requestAnimationFrame: ask, cancelAnimationFrame: drop });
         for (const run of held.values()) run(performance.now());
      };
   } 0`);
   await showTab(pane, 'terminal');
   await showTab(pane, 'agent-session');
   await input().click();
   await inPage('letFrames(); 0');
   assert.ok(await input().evaluate((box) => box === document.activeElement));
});

test('a Claude chat moves to Codex with the conversation so far', async () => {
   await createWorktree('Switch me', 'claude');
   await send('hello claude');
   await chat()
      .getByText(/Echo: hello claude/)
      .waitFor();
   await pane
      .getByRole('button', { name: /Sonnet/ })
      .last()
      .click();
   await pane.getByRole('button', { name: 'Default · GPT Mini', exact: true }).waitFor();
   await pane.getByRole('button', { name: 'GPT Fake', exact: true }).click();
   await pane.getByText('Switches to Codex for your next message').waitFor();
   await send('what did I say');
   // The chat of another branch stands beside it and is not the one asked. VI: Chat của nhánh khác đứng cạnh nó và không phải chat được hỏi.
   assert.ok((await pane.locator('[data-chat]:visible').count()) > 1);
   assert.equal(await pane.locator('[data-chat]:visible', { hasText: 'what did I say' }).count(), 1);
   await chat().getByText('Switched from Claude Code to Codex').waitFor();
   await chat()
      .getByText(/Echo: what did I say \| model gpt-fake .* new .* \| carried \| knew claude/)
      .waitFor();
   // The next message goes on in the same Codex thread without the context again.
   // VI: Tin nhắn sau tiếp tục trong cùng thread Codex, không gửi lại ngữ cảnh.
   await send('and now');
   await chat()
      .getByText(/Echo: and now \| .* new [0-9a-f-]{36}$/)
      .waitFor();
   await quit();
});

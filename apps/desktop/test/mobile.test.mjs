// The phone link end to end, with a client that speaks the same protocol as the app (dist/mobile/
// protocol.js) over a real WebSocket: pairing with a one-time QR ticket, the overview, a chat and a
// terminal driven from the phone, and the security rules — a spent, wrong or expired ticket, an
// altered or replayed frame, and a revoked device are all refused, and the audit log never keeps what
// was typed.
// VI: Kết nối điện thoại từ đầu tới cuối, với một client nói đúng giao thức của app (dist/mobile/protocol.js)
// VI: qua WebSocket thật: ghép đôi bằng vé QR dùng một lần, phần tổng quan, một chat và một terminal điều khiển
// VI: từ điện thoại, và các luật bảo mật — vé đã dùng, sai hay hết hạn, khung bị sửa hay phát lại, và thiết bị
// VI: đã thu hồi đều bị từ chối, còn nhật ký không bao giờ giữ nội dung đã gõ.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { fakeFlowie } from './fake-flowie.mjs';
import { flowieServer } from './flowie-server.mjs';
import { connect as pipeConnect } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { endApp } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { P, phone as connect } from './phone.mjs';
import { callDaemon, daemonInfo, goToDesk, newWorktree, until } from './wait.mjs';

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
         FLOWIE_CODEX_PATH: FAKE.replace('fake-claude', 'fake-codex'),
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
         FLOWIE_MOBILE_PORT: String(PORT),
         FLOWIE_BOTS_DIR: join(home, 'bots'),
         FLOWIE_THEMES_DIR: join(home, 'themes'),
         FLOWIE_HISTORY_HOME: join(home, 'history-home'),
         // Someone is at the computer. VI: Đang có người ngồi ở máy.
         FLOWIE_IDLE_SECONDS: '1',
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
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-mobile-')));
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
   // As a person's own folder may have one: a path with a space. VI: Như thư mục của người dùng có thể có: đường dẫn có khoảng trắng.
   profile = join(home, 'my profile');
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

const require = createRequire(import.meta.url);
const WebSocket = require('ws');

// Calls the daemon as the app does, to turn mobile on and make pairing codes.
// VI: Gọi daemon như app, để bật mobile và tạo mã ghép đôi.
const daemonCall = (method, ...args) => callDaemon(profile, app, method, ...args);

const phone = (...about) => connect(PORT, ...about);

let offer;
let paired;

test('a phone pairs with a one-time QR ticket and sees the worktrees, chats and terminals', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   for (const [name, agent] of [
      ['Say hello', 'claude'],
      ['Shell work', ''],
   ]) {
      await newWorktree(pane);
      await pane.getByRole('dialog').waitFor();
      await pane.locator('[role=dialog] select').nth(1).selectOption(agent);
      await pane.locator('[role=dialog] input').first().fill(name);
      await pane.keyboard.press('Control+Enter');
      await pane.getByRole('dialog').waitFor({ state: 'detached' });
   }
   await until('the shell', async () => /[>$#%❯] *$/m.test(await pane.locator('.xterm-rows').last().innerText()));
   await new Promise((resolve) => setTimeout(resolve, 800));
   const made = await daemonCall('mobile.offer');
   assert.match(made.qr, /^data:image\/png;base64,/);
   offer = P.decodeOffer(made.url);
   assert.ok(offer.endpoints.length > 0);
   paired = await phone(offer);
   assert.ok(paired.welcome?.device);
   assert.equal((await paired.call('mobile.home')).inUse, true);
   const overview = await paired.call('mobile.overview');
   const chat = overview.find(({ name }) => name === 'Say-hello').tabs.find(({ kind }) => kind === 'chat');
   const shell = overview.find(({ name }) => name === 'Shell-work').tabs.find(({ kind }) => kind === 'terminal');
   assert.equal(chat.agent, 'claude');
   assert.equal(shell.status, 'running');
   paired.chat = chat;
   paired.shell = shell;
   paired.worktree = overview.find(({ name }) => name === 'Say-hello').id;
});

test('the phone chats with the agent and types into the terminal through the sealed channel', async () => {
   await paired.call('chat.open', paired.chat.chatId, paired.worktree, 'claude');
   await paired.call('chat.message', paired.chat.chatId, 'hello from the phone');
   await until('the answer', () =>
      paired.events.some(({ channel, values }) => channel === 'ai:chat:record' && /Echo: hello from the phone/.test(values[1]?.text ?? ''))
   );
   // The app shows the same chat. VI: App hiện đúng chat đó.
   await goToDesk(pane, 'Say-hello');
   await pane.locator('[data-chat]:visible').getByText(/Echo: hello from the phone/).waitFor();
   const { alive } = await paired.call('pty.history', paired.shell.ptyId);
   assert.equal(alive, true);
   await paired.call('pty.write', paired.shell.ptyId, 'echo typed-on-the-phone\r');
   await until('the echo', () =>
      paired.events.some(({ channel, values }) => channel === 'ai:pty:data' && values[1]?.includes('typed-on-the-phone'))
   );
   await assert.rejects(paired.call('pty.kill', paired.shell.ptyId), /Not allowed/);
   await assert.rejects(paired.call('pty.resize', paired.shell.ptyId, 40, 20), /Not allowed/);
   // The phone's @ lists the worktree's files, narrowed by the typed words; an unknown worktree is refused.
   // VI: @ trên điện thoại liệt kê file của worktree, lọc theo chữ đã gõ; worktree lạ bị từ chối.
   await writeFile(join(folder, 'phone-notes.md'), 'x');
   assert.deepEqual(await paired.call('mobile.files', paired.worktree, 'NOTES'), ['phone-notes.md']);
   await assert.rejects(paired.call('mobile.files', 'nope::C:/elsewhere', ''), /no such worktree/);
   // A known repository id with a path the app never opened is refused too. VI: Id repository đã biết với đường dẫn app chưa từng mở cũng bị từ chối.
   const elsewhere = `acme::${home.replaceAll('\\', '/')}`;
   await assert.rejects(paired.call('mobile.files', elsewhere, ''), /no such worktree/);
   await assert.rejects(paired.call('mobile.readFile', elsewhere, 'profile/ai-workspace.json'), /no such worktree/);
   // The Files tab reads a file of the worktree, never one outside it. VI: Tab Files đọc file của worktree, không bao giờ đọc file ngoài nó.
   assert.equal(await paired.call('mobile.readFile', paired.worktree, 'phone-notes.md'), 'x');
   await assert.rejects(paired.call('mobile.readFile', paired.worktree, '../outside.txt'), /outside the worktree/);
   // With its colours when asked; and a search in the files, whose words the audit log does not keep.
   // VI: Kèm màu khi được hỏi; và một lần tìm trong các file, mà audit log không giữ lại chữ đã tìm.
   await writeFile(join(folder, 'phone-code.ts'), 'const phoneNeedle = 1;\n');
   await writeFile(join(folder, '.env'), 'KEY=phoneNeedle\n');
   assert.deepEqual((await paired.call('mobile.readFile', paired.worktree, 'phone-code.ts', true)).colours[0].slice(0, 2), [5, 1]);
   assert.deepEqual(await paired.call('mobile.search', paired.worktree, 'phoneneedle'), { lines: [{ path: 'phone-code.ts', line: 1, text: 'const phoneNeedle = 1;' }] });
   await assert.rejects(paired.call('mobile.search', elsewhere, 'x'), /no such worktree/);
   await until('the audit line of the search', async () => /mobile\.search/.test(await readFile(join(profile, 'mobile-audit.log'), 'utf8')));
   assert.doesNotMatch(await readFile(join(profile, 'mobile-audit.log'), 'utf8'), /phoneneedle/);
   await rm(join(folder, 'phone-code.ts'));
   await rm(join(folder, '.env'));
   // The tree lists one folder under the same rules, and the audit log has each look. VI: Cây file liệt kê một thư mục theo cùng quy tắc, và audit log ghi mỗi lần xem.
   assert.equal((await paired.call('mobile.home')).folders, true);
   assert.ok((await paired.call('mobile.folder', paired.worktree, '')).entries.some(({ name }) => name === 'phone-notes.md'));
   await assert.rejects(paired.call('mobile.folder', paired.worktree, '.git'), /may hold secrets/);
   await assert.rejects(paired.call('mobile.folder', elsewhere, ''), /no such worktree/);
   await until('the audit line', async () => /mobile\.folder/.test(await readFile(join(profile, 'mobile-audit.log'), 'utf8')));
   // Its changes too, with staging; a place the app never opened is refused. VI: Cả thay đổi của nó, kèm stage; nơi app chưa từng mở thì bị từ chối.
   assert.equal((await paired.call('mobile.home')).changes, true);
   const { staged } = await paired.call('mobile.stage', paired.worktree, ['phone-notes.md'], true);
   assert.deepEqual(staged.map(({ path }) => path), ['phone-notes.md']);
   assert.match(await paired.call('mobile.diff', paired.worktree, 'phone-notes.md', true), /\+x/);
   assert.equal((await paired.call('mobile.diff', paired.worktree, 'phone-notes.md', true, true)).colours.length, 2);
   await assert.rejects(paired.call('mobile.commit', paired.worktree, 'Notes', 'not what is staged'), /just changed/);
   const [{ hash, subject }] = (await paired.call('mobile.commits', paired.worktree, 50)).commits;
   assert.equal(subject, 'first');
   assert.deepEqual((await paired.call('mobile.commitDetails', paired.worktree, hash)).files, []);
   for (const method of ['mobile.changes', 'mobile.diff', 'mobile.stage', 'mobile.commit', 'mobile.commits', 'mobile.commitDetails', 'mobile.commitDiff']) {
      await assert.rejects(paired.call(method, elsewhere, 'x', true), /no such worktree/);
   }
});

test('an image sent from the phone reaches the agent, and the phone gets a small copy without a path', async () => {
   const { chatId } = paired.chat;
   assert.equal((await paired.call('mobile.home')).images, true);
   const icon = (await readFile(join(APP, 'icons', 'tray@2x.png'))).toString('base64');
   assert.equal(await paired.call('chat.attach', chatId, 'icon.png', 'one', icon.slice(0, 1000), false), null);
   const { ref } = await paired.call('chat.attach', chatId, 'icon.png', 'one', icon.slice(1000), true);
   await paired.call('chat.message', chatId, 'look at this', [ref]);
   await until('the answer', () =>
      paired.events.some(({ channel, values }) => channel === 'ai:chat:record' && /Echo: look at this/.test(values[1]?.text ?? ''))
   );
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), new RegExp(`images 1 image/png:${icon.length}`));
   const small = await paired.call('chat.attachment', chatId, ref);
   assert.match(small, /^data:image\/jpeg;base64,\/9j\//);
   const { records } = await paired.call('chat.open', chatId, paired.worktree, 'claude');
   assert.ok(records.some(({ attachments }) => attachments?.[0].ref === ref));
   assert.ok(!JSON.stringify([records.filter(({ attachments }) => attachments), paired.events.filter(({ values }) => values[1]?.attachments)]).includes('ai-attachments'));
   for (const path of [join(profile, 'mobile.json'), `../${ref}`]) {
      await assert.rejects(paired.call('chat.message', chatId, 'read it', [path]), /does not have this image/);
   }
});

test('images sent to a terminal are there for the command being typed, in order, and go when it closes', async () => {
   assert.equal((await paired.call('mobile.home')).terminalImages, true);
   const [icon, larger] = await Promise.all(['tray.png', 'tray@2x.png'].map((name) => readFile(join(APP, 'icons', name))));
   const { ptyId } = await paired.call('mobile.openTab', 'desk', 'terminal');
   const history = async () => (await paired.call('pty.history', ptyId)).replay.replace(/\x1b\[[\d;?]*[a-zA-Z]/g, '');
   await until('the shell', async () => /[>$#%❯] *$/.test(await history()));
   await paired.call('pty.write', ptyId, `node -p "'sizes='+process.argv.slice(1).map(f=>require('fs').statSync(f).size)" `);
   const send = (bytes, name) => {
      const data = bytes.toString('base64');
      return paired.call('pty.attach', ptyId, name, data.slice(0, 100), false).then(() => paired.call('pty.attach', ptyId, name, data.slice(100), true));
   };
   assert.deepEqual([await send(icon, 'one'), await send(larger, 'two')], [null, null]);
   const kept = join(profile, 'terminal-images');
   assert.equal((await readdir(join(kept, ptyId.replaceAll('-', '')))).length, 2);
   assert.doesNotMatch(await history(), /sizes=\d/, 'nothing pressed Enter');
   await paired.call('pty.write', ptyId, '\r');
   await until('the sizes', async () => (await history()).includes(`sizes=${icon.length},${larger.length}`));
   assert.doesNotMatch(await readFile(join(profile, 'mobile-audit.log'), 'utf8'), /terminal-images/);
   // The window writes its tabs a moment after it opens one. VI: Cửa sổ ghi các tab của nó sau khi mở tab một chút.
   const tab = await until('its tab in the window', async () => (await paired.call('mobile.overview')).find(({ id }) => id === 'desk')?.tabs.find((one) => one.ptyId === ptyId));
   await paired.call('mobile.closeTab', 'desk', tab.id);
   await until('its images gone', async () => !(await readdir(kept)).length);
   await assert.rejects(paired.call('pty.attach', ptyId, 'three', icon.toString('base64'), true), (cause) => /closed/.test(cause.message) && !cause.message.includes('profile'));
});

test('a phone gets a terminal’s output only while it watches it, and the desktop key is sealed', async () => {
   // Nothing watched: the output stays on the computer. VI: Không xem gì: output ở lại trên máy tính.
   await paired.call('mobile.watch', { ptys: [], chats: [] });
   const seen = (word) => paired.events.some(({ channel, values }) => channel === 'ai:pty:data' && values[1]?.includes(word));
   await paired.call('pty.write', paired.shell.ptyId, 'echo unwatched-output\r');
   await new Promise((resolve) => setTimeout(resolve, 1500));
   assert.equal(seen('unwatched-output'), false);
   await paired.call('mobile.watch', { ptys: [paired.shell.ptyId], chats: [paired.chat.chatId] });
   await paired.call('pty.write', paired.shell.ptyId, 'echo watched-output\r');
   await until('the watched output', () => seen('watched-output'));
   // The private key is kept sealed, never plain. VI: Khoá riêng được giữ dạng niêm, không bao giờ dạng rõ.
   const saved = JSON.parse(await readFile(join(profile, 'mobile.json'), 'utf8'));
   assert.equal(saved.secret, undefined);
   assert.ok(saved.sealed.length > 40);
});

test('the phone home lists what needs you, answered from the phone, and Activity the turns that ended', async () => {
   const first = await paired.call('mobile.home');
   assert.ok(first.host);
   assert.ok(first.worktrees.some(({ name }) => name === 'Say-hello'));
   assert.equal(first.needs.length, 0);
   const activity = await paired.call('mobile.activity');
   assert.ok(activity.earlier.some(({ text, worktree }) => /Echo: hello from the phone/.test(text) && worktree === 'Say-hello'));
   // A write asks permission; the phone sees it and allows it. VI: Lệnh ghi xin quyền; điện thoại thấy và cho phép.
   await paired.call('chat.message', paired.chat.chatId, 'write the notes');
   let need;
   await until('the request', async () => {
      need = (await paired.call('mobile.home')).needs.find(({ kind }) => kind === 'approval');
      return !!need;
   });
   assert.equal(need.tool, 'Write');
   assert.equal(need.worktree, 'Say-hello');
   await paired.call('chat.answer', need.chatId, need.approvalId, { decision: 'allow' });
   await until('answered', async () => !(await paired.call('mobile.home')).needs.length);
   // The tool's end reaches the phone although its request shares the id. VI: Kết quả tool tới được điện thoại dù yêu cầu quyền trùng id.
   await until('the tool’s end', () => paired.events.some(({ channel, values }) => channel === 'ai:chat:record' && values[1]?.kind === 'tool' && values[1].name === 'Write' && values[1].done));
   // While a command runs the phone's rows can say so; nothing is left once the turn ends.
   // VI: Khi một lệnh đang chạy thì các dòng trên điện thoại nói được điều đó; hết lượt thì không còn gì.
   const doing = async () => (await paired.call('mobile.home')).doing;
   await until('the first turn’s end', async () => !(await doing())[paired.chat.chatId]);
   await paired.call('chat.message', paired.chat.chatId, 'run the checks');
   await until('the step', async () => (await doing())[paired.chat.chatId]?.target === 'npm run build');
   assert.match((await doing())[paired.chat.chatId].tool, /^(Bash|PowerShell)$/);
   await until('no step', async () => !(await doing())[paired.chat.chatId]);
   await until('the result event', () => paired.events.some(({ channel }) => channel === 'mobile:result'));
});

test('the phone sees whose worker a chat is', async () => {
   await paired.call('chat.message', paired.chat.chatId, 'orchestrate the parts');
   const workers = async () => {
      const { worktrees, workers } = await paired.call('mobile.home');
      const chat = worktrees.flatMap(({ tabs }) => tabs).find(({ label }) => label === 'api-part');
      return chat && workers[chat.chatId];
   };
   await until('the worker', async () => !!(await workers()));
   const { chatId, worktreeId, coordinator, waitsFor } = await workers();
   assert.deepEqual([chatId, worktreeId, waitsFor], [paired.chat.chatId, paired.worktree, undefined]);
   assert.ok(coordinator);
   // The coordinator reports for its workers: the phone gets the turns of the first, none of the others.
   // VI: Agent điều phối báo thay cho worker: điện thoại nhận lượt của nó, không nhận lượt nào của worker.
   let theirs = [];
   await until('the worker done', async () => {
      const { worktrees, workers } = await paired.call('mobile.home');
      theirs = Object.keys(workers);
      return worktrees.flatMap(({ tabs }) => tabs).find(({ label }) => label === 'api-part')?.status === 'idle';
   });
   await until('the coordinator told', () => paired.events.some(({ channel, values }) => channel === 'ai:chat:record' && /API part done/.test(JSON.stringify(values[1]))));
   const { earlier } = await paired.call('mobile.activity');
   assert.ok(earlier.some(({ chatId }) => chatId === paired.chat.chatId));
   assert.deepEqual(earlier.filter(({ chatId }) => theirs.includes(chatId)), []);
   assert.deepEqual(paired.events.filter(({ channel, values }) => channel === 'mobile:result' && theirs.includes(values[0].chatId)), []);
});

test('the phone gives a chat a worker, writes to it and stops it, and the chat is told', async () => {
   const lead = paired.chat.chatId;
   const heard = (words) => paired.events.some(({ channel, values }) => channel === 'ai:chat:record' && values[0] === lead && words.test(JSON.stringify(values[1])));
   const before = Object.keys((await paired.call('mobile.home')).workers);
   await assert.rejects(paired.call('mobile.startWorker', lead, 'Keep at it', 'r::nowhere'), /There is no such worktree/);
   await assert.rejects(paired.call('mobile.startWorker', lead, '  '), /needs --task/);
   await paired.call('mobile.startWorker', lead, 'Keep at it');
   const { crew, workers } = await paired.call('mobile.home');
   const [chatId, ...more] = Object.keys(workers).filter((id) => !before.includes(id));
   assert.deepEqual([crew, more, workers[chatId].chatId, workers[chatId].running, workers[chatId].done], [true, [], lead, true, undefined]);
   assert.ok(workers[chatId].startedAt > Date.now() - 60_000);
   await until('its tab in a worktree of its own', async () => (await paired.call('mobile.home')).worktrees.some(({ id, tabs }) => id !== paired.worktree && tabs.some((tab) => tab.chatId === chatId)));
   // One that said it is done has nothing to stop. VI: Worker đã báo xong thì không còn gì để dừng.
   const done = before.find((id) => workers[id].done);
   assert.ok(workers[done].doneAt >= workers[done].startedAt);
   await assert.rejects(paired.call('mobile.stopWorker', lead, done), /no longer at work/);
   await assert.rejects(paired.call('mobile.stopWorker', 'another-chat', chatId), /does not work for this chat/);
   await paired.call('mobile.tellWorker', lead, chatId, 'secret words for the worker');
   await paired.call('mobile.stopWorker', lead, chatId, false);
   const after = (await paired.call('mobile.home')).workers[chatId];
   assert.deepEqual([after.running, after.done], [undefined, undefined]);
   await until('the coordinator told', () => heard(/The person stopped this worker/));
   await until('the audit line', async () => /mobile\.tellWorker/.test(await readFile(join(profile, 'mobile-audit.log'), 'utf8')));
   assert.doesNotMatch(await readFile(join(profile, 'mobile-audit.log'), 'utf8'), /secret words|Keep at it/);
});

test("the phone gets Claude Code's guess at the next message", async () => {
   // A guess that comes while the chat has another message is out of date and left out, and the chat was just told that its worker was stopped.
   // VI: Gợi ý tới khi chat có tin khác thì đã cũ và bị bỏ, mà chat vừa được báo là worker của nó bị dừng.
   // The other worker’s news may still be on its way to a chat at rest. VI: Chat đang rảnh thì tin của worker còn lại vẫn có thể đang trên đường tới.
   await until('the other worker’s news', () => paired.events.some(({ channel, values }) => channel === 'ai:chat:record' && values[0] === paired.chat.chatId && /SQL part done/.test(JSON.stringify(values[1]))));
   await until('the chat at rest', () => paired.events.findLast(({ channel, values }) => channel === 'ai:chat:state' && values[0] === paired.chat.chatId)?.values[1].status === 'idle');
   await paired.call('chat.message', paired.chat.chatId, 'suggest next');
   await until('the guess', () => paired.events.some(({ channel, values }) => channel === 'ai:chat:state' && values[1]?.suggestion === 'run the tests'));
});

test('the phone makes, reads, changes, runs and deletes an automation, and opens a run whose tab is closed', async () => {
   const mine = async (id) => (await paired.call('mobile.home')).automations.find((one) => one.id === id);
   const { id } = await paired.call('mobile.createAutomation', '', { name: 'Phone check', prompt: 'say it from the phone', every: 'daily', time: '08:00', project: 'home' });
   assert.deepEqual(await paired.call('mobile.automation', id), { prompt: 'say it from the phone', every: 'daily', time: '08:00' });
   await paired.call('mobile.changeAutomation', id, { name: 'Phone check 2', every: 'hourly' });
   assert.deepEqual([(await mine(id)).name, (await mine(id)).describe], ['Phone check 2', 'Hourly at :00']);
   const { chatId, worktreeId, status } = await paired.call('mobile.runAutomation', id);
   assert.deepEqual([worktreeId, status], ['desk', 'started']);
   await until('its run', async () => (await mine(id)).lastRun.status === 'finished');
   assert.equal((await paired.call('mobile.automation', id)).run.chatId, chatId);
   const tab = async () => (await paired.call('mobile.overview')).find((tree) => tree.id === 'desk')?.tabs.find((one) => one.chatId === chatId);
   await until('its tab', tab);
   await paired.call('mobile.closeTab', 'desk', (await tab()).id);
   await until('its tab closed', async () => !(await tab()));
   assert.match(JSON.stringify(await paired.call('chat.open', chatId, 'desk', 'claude')), /say it from the phone/);
   await assert.rejects(paired.call('chat.open', randomUUID(), 'desk', 'claude'), /This chat is gone/);
   await paired.call('mobile.removeAutomation', id);
   assert.equal(await mine(id), undefined);
   await assert.rejects(paired.call('mobile.automation', id), /no such automation/);
});

test('what phones did with bots is refused like any unknown call, and phone app 0.18.1 still finds the list it reads', async () => {
   const { bots, automations } = await paired.call('mobile.home');
   assert.deepEqual([bots, Array.isArray(automations)], [[], true]);
   for (const method of ['bots.answer', 'rooms.posts', 'rooms.post', 'mobile.newChat']) await assert.rejects(paired.call(method, 'ann'), /Not allowed/, method);
});

test('the phone opens a terminal and an agent on the shared desk and in a worktree, and closes them', async () => {
   const { agents } = await paired.call('mobile.openOptions');
   assert.ok(agents.some(({ id }) => id === 'claude'));
   await assert.rejects(paired.call('mobile.openTab', 'repo::/nowhere', 'terminal'), /worktree/);
   await assert.rejects(paired.call('mobile.openTab', 'desk', 'rm -rf'), /agent/);
   // The shared desk is the home folder: a phone never lists, reads or commits it. VI: Bàn chung là thư mục nhà: điện thoại không bao giờ liệt kê, đọc hay commit ở đó.
   for (const method of ['mobile.files', 'mobile.folder', 'mobile.readFile', 'mobile.search', 'mobile.changes', 'mobile.commit']) {
      await assert.rejects(paired.call(method, 'desk', ''), /no such worktree/, method);
   }
   const desk = async () => (await paired.call('mobile.overview')).find(({ id }) => id === 'desk')?.tabs ?? [];

   const { ptyId } = await paired.call('mobile.openTab', 'desk', 'terminal');
   await until('the desk terminal in the window', async () => (await desk()).some((tab) => tab.ptyId === ptyId && tab.status === 'running'));
   await paired.call('pty.write', ptyId, 'echo desk-from-phone\r');
   await until('its output', async () => /desk-from-phone\s*\r?\n/.test((await paired.call('pty.history', ptyId)).replay));

   const { chatId } = await paired.call('mobile.openTab', 'desk', 'claude');
   // An earlier test narrowed what this phone hears. VI: Test trước đã thu hẹp những gì điện thoại này nhận.
   await paired.call('mobile.watch', { ptys: [], chats: [chatId] });
   await paired.call('chat.open', chatId, 'desk', 'claude');
   await paired.call('chat.message', chatId, 'hello from the desk');
   await until('the answer', () => paired.events.some(({ channel, values }) => channel === 'ai:chat:record' && /Echo: hello from the desk/.test(values[1]?.text ?? '')));

   const inTree = await paired.call('mobile.openTab', paired.worktree, 'claude');
   await until('the worktree chat in the window', async () =>
      (await paired.call('mobile.overview')).find(({ id }) => id === paired.worktree).tabs.some((tab) => tab.chatId === inTree.chatId));

   await until('both desk tabs', async () => (await desk()).length === 2);
   // Renamed from the phone, the window shows it at once, and a name changed there reaches the phone (DTD-2193).
   // VI: Đổi tên từ điện thoại thì cửa sổ hiện ngay, và tên đổi ở đó cũng tới điện thoại (DTD-2193).
   assert.equal((await paired.call('mobile.home')).renames, true);
   const row = (id) => pane.locator(`[data-desk-list] [data-tab-row="${id}"]`);
   for (const [kind, name] of [['chat', 'Phone chat'], ['terminal', 'Phone shell']]) {
      const { id, label } = (await desk()).find((tab) => tab.kind === kind);
      const named = async () => (await desk()).find((tab) => tab.id === id).label;
      await paired.call('mobile.renameTab', 'desk', id, ` ${name} `);
      await until(`${name} in the window`, async () => (await row(id).textContent()).includes(name));
      await until(`${name} on the phone`, async () => (await named()) === name);
      await paired.call('mobile.renameTab', 'desk', id, '');
      await until('the automatic name again', async () => (await named()) === label);
   }
   await assert.rejects(paired.call('mobile.renameTab', paired.worktree, (await desk())[0].id, 'Elsewhere'), /tab/);
   for (const tab of await desk()) await paired.call('mobile.closeTab', 'desk', tab.id);
   assert.deepEqual(await desk(), []);
   await until('the shell ended', async () => !(await paired.call('pty.history', ptyId)).alive);
   await assert.rejects(paired.call('mobile.closeTab', 'desk', 'gone'), /tab/);
});

// Git beyond a commit (DTD-2168), through the real app: its switch, the remote, and a worktree of its own. VI: Git ngoài việc commit (DTD-2168), qua app thật: công tắc của nó, remote, và một worktree riêng.
test('the phone pushes while the computer lets it, and makes a worktree with an agent in it', async () => {
   const push = async () => (await paired.call('mobile.home')).git.push;
   const { branch, head } = await paired.call('mobile.changes', paired.worktree, true);
   assert.equal(await push(), true);
   await pane.getByRole('button', { name: 'Mobile', exact: true }).click();
   const allow = pane.locator('[data-mobile-page]').getByRole('switch', { name: 'Let phones push and merge' });
   await allow.click();
   await until('the phone to hear that it may not', async () => !(await push()) && paired.events.some(({ channel }) => channel === 'mobile:changed'));
   await assert.rejects(paired.call('mobile.push', paired.worktree, branch, head), /does not let phones push/);
   await assert.rejects(paired.call('mobile.mergePr', paired.worktree, branch, head, 'merge'), /does not let phones push or merge/);
   await allow.click();
   await until('the phone to hear that it may', push);
   const pushed = await paired.call('mobile.push', paired.worktree, branch, head);
   assert.deepEqual([pushed.ahead, pushed.upstream], [0, true]);
   assert.equal(git(join(home, 'origin'), 'rev-parse', branch).trim(), head);
   await assert.rejects(paired.call('mobile.allowPush', true), /Not allowed/);

   // Its remote is a folder, so there are no pull requests. VI: Remote của nó là một thư mục, nên không có pull request.
   assert.equal(pushed.hosted, false);
   assert.deepEqual(await paired.call('mobile.pr', paired.worktree), { branch });
   await assert.rejects(paired.call('mobile.mergePr', paired.worktree, branch, head, 'merge'), /no open pull request/);

   const { names } = await paired.call('mobile.branches', paired.worktree);
   assert.ok(names.includes(branch));
   await assert.rejects(paired.call('mobile.newWorktree', paired.worktree, { branch: '--orphan', base: names[0], kind: 'claude' }), /Not a valid branch name/);
   const made = await paired.call('mobile.newWorktree', paired.worktree, { branch: 'fix/from-phone', base: names[0], kind: 'claude' });
   assert.equal(made.branch, 'fix/from-phone');
   await until('the new worktree with its chat', async () => (await paired.call('mobile.overview')).find(({ id }) => id === made.worktreeId)?.tabs.some((tab) => tab.chatId === made.chatId));
   assert.equal((await paired.call('mobile.changes', made.worktreeId)).branch, 'fix/from-phone');
   for (const method of ['mobile.push', 'mobile.pull', 'mobile.writeCommit', 'mobile.branches', 'mobile.newWorktree', 'mobile.pr', 'mobile.prLog', 'mobile.prNotes', 'mobile.rerunChecks', 'mobile.mergeWays', 'mobile.mergePr']) {
      for (const place of ['desk', `acme::${home.replaceAll('\\', '/')}`]) await assert.rejects(paired.call(method, place, branch, head), /no such worktree/, method);
   }
});

// A chat and its branch (DTD-2403), through the real app: made for it, left and come back to, and its folder made again. VI: Chat và nhánh của nó
// VI: (DTD-2403), qua app thật: được tạo cho nó, rời đi rồi quay lại, và thư mục được tạo lại.
test('the phone starts a chat on a branch of its own, moves it with a file, takes that back, and brings a lost folder back', async () => {
   const home = () => paired.call('mobile.home', undefined, { desks: true, projects: true });
   const main = (await home()).projects.flatMap(({ repos }) => repos).find(({ id }) => id === 'acme').main;
   const folderOf = (id) => id.slice(id.indexOf('::') + 2);
   const made = await paired.call('mobile.newWorktree', main, { name: 'Phone branch', kind: 'claude', message: 'where are you' });
   assert.deepEqual([made.unsent, made.worktreeId === main], [undefined, false]);
   const own = folderOf(made.worktreeId);
   const place = async () => (await home()).worktrees.find(({ tabs }) => tabs.some(({ chatId }) => chatId === made.chatId))?.id;
   const says = async (words) => JSON.stringify((await paired.call('chat.open', made.chatId, made.worktreeId, 'claude')).records).includes(words);
   await until('the answer from its own folder', () => says(`In ${own.replaceAll('\\', '/')} now.`));
   const look = () => paired.call('mobile.moveLook', made.chatId);
   await until('the turn to end', async () => !(await look()).busy);

   // The name of a file that may hold secrets is not told, and it does not go along. VI: Tên file có thể chứa bí mật không được nói ra, và nó không đi theo.
   await writeFile(join(own, 'notes.txt'), 'from the phone');
   await writeFile(join(own, '.env'), 'KEY=1');
   const { files, hidden, places } = await look();
   assert.deepEqual([files.map(({ path }) => path), hidden, places.some(({ id }) => id === main)], [['notes.txt'], 1, true]);
   const go = (how) => paired.call('chat.move', made.chatId, { to: main, seen: ['notes.txt'], message: 'Phone branch', ...how }, false);
   assert.deepEqual(await go({ keep: 'take', files: ['notes.txt'] }), {});
   await until('the chat in the main folder', async () => (await place()) === main);
   assert.deepEqual([join(folderOf(main), 'notes.txt'), join(own, 'notes.txt'), join(own, '.env'), join(folderOf(main), '.env')].map(existsSync), [true, false, true, false]);
   await paired.call('chat.moveUndo', made.chatId);
   await until('the chat back on its branch', async () => (await place()) === made.worktreeId);
   assert.deepEqual([existsSync(join(folderOf(main), 'notes.txt')), await readFile(join(own, 'notes.txt'), 'utf8')], [false, 'from the phone']);

   assert.deepEqual(await go({ keep: 'leave', files: [] }), {});
   await until('the chat in the main folder again', async () => (await place()) === main);
   // The agent is told of its new place with the next message, which it repeats here. VI: Agent được báo nơi làm mới cùng tin kế tiếp, và ở đây nó nhắc lại tin đó.
   await paired.call('chat.message', made.chatId, 'go on');
   await until('the answer from the main folder', () => says('this chat now works'));

   await rm(own, { recursive: true, maxRetries: 20, retryDelay: 200 });
   await assert.rejects(paired.call('mobile.newWorktree', main, { branch: 'never-made', again: true }), /is gone/);
   const back = await paired.call('mobile.newWorktree', main, { branch: made.branch, again: true });
   assert.deepEqual([back.worktreeId, git(own, 'branch', '--show-current')], [made.worktreeId, made.branch]);
   const tab = (await home()).worktrees.find(({ id }) => id === main).tabs.find(({ chatId }) => chatId === made.chatId);
   await paired.call('mobile.closeTab', main, tab.id);
});

// A real shell at the phone's size (DTD-2139), and the tile on the computer meanwhile. VI: Shell thật ở cỡ của điện thoại (DTD-2139), và ô trên máy tính trong lúc đó.
test('a terminal has the size of the phone that shows it, says so on the computer, and gets its own back', async () => {
   const { ptyId } = paired.shell;
   await goToDesk(pane, 'Shell-work');
   const note = pane.locator('[data-on-phone]:visible');
   const now = async (client = paired) => (({ cols, rows }) => ({ cols, rows }))(await client.call('pty.history', ptyId, true));
   const own = await now();
   const width = (cols) => until(`${cols} columns in the shell`, async () => {
      await paired.call('pty.write', ptyId, `node -e "console.log('w='+process.stdout.columns)"\r`);
      return until('its answer', async () => (await paired.call('pty.history', ptyId)).replay.replace(/\x1b\[[\d;?]*[a-zA-Z]/g, '').match(/w=\d+/g)?.at(-1) === `w=${cols}`, 4000).then(() => true, () => false);
   });
   assert.equal(await paired.call('mobile.fitTerminal', ptyId, 44, 21), true);
   await note.waitFor();
   assert.match(await note.innerText(), /44 columns wide/);
   assert.deepEqual(await now(), { cols: 44, rows: 21 });
   // One larger than the tile is drawn small, whole and from the tile's corner. VI: Cỡ lớn hơn ô thì được thu nhỏ, trọn vẹn và từ góc của ô.
   await paired.call('mobile.fitTerminal', ptyId, 230, 70);
   await until('the whole screen in the tile', () => pane.evaluate(() => {
      const [inner, tile] = ['.xterm-screen', '[data-pane]'].map((one) => [...document.querySelectorAll(one)].find((found) => found.offsetParent && (one !== '[data-pane]' || found.querySelector('.xterm'))).getBoundingClientRect());
      return inner.width > tile.width / 2 && inner.left >= tile.left && inner.top >= tile.top && inner.right <= tile.right + 1 && inner.bottom <= tile.bottom + 1;
   }));
   await paired.call('mobile.fitTerminal', ptyId, 44, 21);
   await until('the phone’s size again', async () => (await now()).cols === 44);
   await width(44);
   // The person at the computer ends it. VI: Người ngồi ở máy tính kết thúc việc đó.
   await note.getByRole('button').click();
   await note.waitFor({ state: 'detached' });
   await until('the size of the tile', async () => (await now()).cols === own.cols);
   await width(own.cols);
   // A phone whose connection ends gives it back too. VI: Điện thoại hết kết nối cũng trả lại.
   const second = await phone(offer, paired.keys);
   await second.call('mobile.fitTerminal', ptyId, 50, 20);
   await until('the second phone', async () => (await now()).cols === 50);
   await note.waitFor();
   second.socket.terminate();
   await until('its size back', async () => (await now()).cols === own.cols);
   await note.waitFor({ state: 'detached' });
   await until('every row, now the note is gone', async () => (await now()).rows === own.rows);
   // Opened and left at once, the note may come and go between two frames. VI: Mở rồi thoát ngay thì ghi chú có thể hiện và mất giữa hai khung hình.
   for (let turn = 0; turn < 12; turn += 1) {
      await paired.call('mobile.fitTerminal', ptyId, 50, 20);
      await pane.waitForFunction(() => document.querySelector('[data-on-phone]'), undefined, { polling: 1 });
      await paired.call('mobile.fitTerminal', ptyId);
      await note.waitFor({ state: 'detached' });
      await until(`every row, turn ${turn}`, async () => (await now()).rows === own.rows, 4000);
   }
});

// An agent holds the token `flowie` uses, which is in daemon.json. VI: Agent có token mà `flowie` dùng, nằm trong daemon.json.
async function asAgent(method, ...args) {
   const { pipe, token } = await daemonInfo(profile);
   return new Promise((resolve, reject) => {
      const socket = pipeConnect(pipe);
      let rest = '';
      socket.on('error', reject);
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token, role: 'app' })}\n${JSON.stringify({ type: 'call', id: 1, method, args })}\n`));
      socket.on('data', (chunk) => {
         rest += chunk;
         const answer = rest.split('\n').slice(0, -1).map((line) => JSON.parse(line)).find(({ id }) => id === 1);
         if (!answer) return;
         socket.destroy();
         resolve(answer.error?.message ?? answer.value);
      });
   });
}

test('a web page of the computer is allowed on the phone and taken back on the Mobile page, never by an agent', async () => {
   const { device } = paired.welcome;
   // The app of these tests is started with a port for the debugger. VI: App của các test này được mở kèm cổng cho trình gỡ lỗi.
   const debug = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
   assert.ok(debug > 1023);
   for (const own of [debug, PORT, 6780]) await assert.rejects(paired.call('mobile.allowPage', own), /Flowie’s own/, String(own));

   for (const [method, ...args] of [['mobile.allowPage', 3000], ['mobile.allowPage', device, 3000], ['mobile.allowPages', true], ['mobile.forbidPage', device, 3000]]) {
      assert.equal(await asAgent(method, ...args), 'Unknown method.', method);
      assert.equal(typeof (await asAgent('orch.run', method, { id: device, port: 3000 }, {})), 'string', `flowie ${method} is refused`);
   }
   await assert.rejects(daemonCall('mobile.allowPage', device, 3000), /Unknown method/, 'not even the app allows a port');
   assert.deepEqual(await paired.call('mobile.pages'), { may: true, ports: [] });

   await paired.call('mobile.allowPage', 3000);
   await paired.call('mobile.allowPage', 8000);
   await pane.getByRole('button', { name: 'Mobile', exact: true }).click();
   const page = pane.locator('[data-mobile-page]');
   await page.locator('[data-page-port="3000"]').getByRole('button', { name: /from seeing localhost:3000/ }).click();
   await until('the port to be taken back', async () => (await paired.call('mobile.pages')).ports.join() === '8000');
   await until('its row to go', async () => !(await page.locator('[data-page-port="3000"]').count()));
   const allow = page.getByRole('switch', { name: 'Let phones see web pages of this computer' });
   assert.equal(await allow.getAttribute('aria-checked'), 'true');
   await allow.click();
   await until('the switch to be off', async () => !(await paired.call('mobile.pages')).may);
   await assert.rejects(paired.call('mobile.allowPage', 8000), /does not let phones see its web pages/);
   await allow.click();
   await until('the switch to be on', async () => (await paired.call('mobile.pages')).may);
   assert.deepEqual((await paired.call('mobile.pages')).ports, []);
});

// The phone reads the theme in use here and hears when it changes; it cannot change it, and the picture and fonts stay here (DTD-2166).
// VI: Điện thoại đọc theme mà máy này đang dùng và nghe khi theme đổi; nó không đổi được theme, và ảnh nền cùng font ở lại đây (DTD-2166).
// Checks and Processes (DTD-2306), through the real app with a real program. VI: Checks và Processes (DTD-2306), qua app thật với một chương trình thật.
test('the phone sees what a terminal runs without its command line, and stops it only once the computer lets it', async () => {
   const { ptyId } = paired.shell;
   const file = join(home, 'phone-work.mjs');
   await writeFile(file, 'setInterval(() => {}, 1000)');
   await paired.call('pty.write', ptyId, `node "${file}" --key sk-secret\r`);
   const programs = () => paired.call('mobile.processes');
   const work = async () => (await programs()).rows.find((row) => row.file === 'phone-work');
   await until('the program in the list', work);
   const all = await programs();
   const mine = all.rows.find((row) => row.file === 'phone-work');
   assert.doesNotMatch(JSON.stringify(all), /sk-secret|phone-work\.mjs/);
   assert.equal(mine.ptyId, ptyId);
   assert.ok(mine.forMs < 120_000 && mine.memory > 0 && all.totalMemory > mine.memory);
   assert.equal(all.rows.find(({ pid }) => pid === mine.in)?.what, 'shell');
   assert.ok(['Flowie', 'flowie-daemon'].every((name) => all.rows.some((row) => row.own && row.name === name)));

   assert.equal(all.mayStop, false);
   await assert.rejects(paired.call('mobile.stopProcess', mine.pid, mine.startedAt, true), /does not let phones stop programs/);
   await pane.getByRole('button', { name: 'Mobile', exact: true }).click();
   const allow = pane.locator('[data-mobile-page]').getByRole('switch', { name: 'Let phones stop programs' });
   assert.equal(await allow.getAttribute('aria-checked'), 'false');
   await allow.click();
   await until('the phone to hear that it may', async () => (await programs()).mayStop);
   // The window and the daemon, whichever way it is asked. VI: Cửa sổ và daemon, dù được yêu cầu theo cách nào.
   const own = all.rows.filter((row) => row.own);
   assert.equal(own.length, 2);
   for (const { name, pid, startedAt } of own) {
      for (const force of [false, true]) await assert.rejects(paired.call('mobile.stopProcess', pid, startedAt, force), name === 'Flowie' ? /no longer running/ : /part of Flowie/, name);
   }
   assert.deepEqual((await programs()).rows.filter((row) => row.own).map(({ pid }) => pid), own.map(({ pid }) => pid));
   await assert.rejects(paired.call('mobile.stopProcess', mine.pid, 'another time', true), /no longer running/);
   assert.ok(await work());
   await paired.call('mobile.stopProcess', mine.pid, mine.startedAt, true);
   await until('the program to be gone', async () => !(await work()));
   assert.equal((await paired.call('pty.history', ptyId)).alive, true);
   await allow.click();

   // Its remote is a folder, so there is nothing to ask. VI: Remote của nó là một thư mục, nên không có gì để hỏi.
   const { repos, ...runs } = await paired.call('mobile.runs', paired.worktree);
   assert.deepEqual(runs, { branch: (await paired.call('mobile.changes', paired.worktree)).branch, hosting: 'none', runs: [], more: false });
   assert.deepEqual(repos.map(({ id }) => id), [paired.worktree.split('::')[0]]);
   await assert.rejects(paired.call('mobile.runs', paired.worktree, 'elsewhere'), /no longer in the project/);
   for (const method of ['mobile.runs', 'mobile.runSteps', 'mobile.runLog']) await assert.rejects(paired.call(method, 'desk'), /no such worktree/, method);
});

test('the phone reads the theme in use and hears of a change, and cannot set one', async () => {
   assert.equal(await paired.call('mobile.theme'), null);
   const heard = () => paired.events.filter(({ channel }) => channel === 'ai:theme:changed').length;
   const before = heard();
   await callDaemon(profile, app, 'themes.apply', 'flowie-winter');
   await until('the news of the theme', () => heard() > before);
   const winter = await paired.call('mobile.theme');
   assert.equal(winter.id, 'flowie-winter');
   assert.equal(winter.effects.composer.kind, 'frost');
   await callDaemon(profile, app, 'themes.save', 'mine', { base: 'light', colors: { background: '#fff8f0' }, fonts: { ui: 'Inter' }, wallpaper: { file: 'home.png' } });
   await callDaemon(profile, app, 'themes.apply', 'mine');
   assert.deepEqual(await paired.call('mobile.theme'), { id: 'mine', label: 'mine', base: 'light', colors: { background: '#fff8f0' } });
   for (const method of ['themes.apply', 'themes.save', 'themes.reset', 'themes.remove']) await assert.rejects(paired.call(method, 'nord'), /Not allowed/);
   await callDaemon(profile, app, 'themes.reset');
   assert.equal(await paired.call('mobile.theme'), null);
});

// The phone's first screen (DTD-2120): the desk as the window has it, and the sessions of this computer.
// VI: Màn đầu tiên của điện thoại (DTD-2120): bàn đúng như cửa sổ đang có, và các phiên của máy này.
test('the phone sees the desk on the computer with its tiles, the last lines of a terminal, and brings a tab to the front', async () => {
   const homeOf = async () => paired.call('mobile.home', undefined, { desks: true });
   const older = await paired.call('mobile.home');
   assert.equal(older.desks, undefined);
   assert.equal(older.worktrees.some((one) => 'tiles' in one), false, 'an older phone gets what it always got');
   const shellPlace = (await homeOf()).worktrees.find(({ name }) => name === 'Shell-work').id;
   const shell = async () => (await homeOf()).worktrees.find(({ id }) => id === shellPlace);
   // One desk for the project: its tile may have gone to the shelf for what was opened since. VI: Cả dự án một bàn: ô của nó có thể đã vào khay để nhường chỗ cho thứ mở sau.
   await goToDesk(pane, 'Shell-work');
   await until('its tiles', async () => (await shell()).tiles?.includes(paired.shell.id));
   assert.equal((await shell()).front, paired.shell.id);
   const chat = (await homeOf()).worktrees.find(({ id }) => id === paired.worktree).tabs.find(({ chatId }) => chatId === paired.chat.chatId);
   assert.ok(chat.last && chat.ended > Date.now() - 3_600_000, 'what the chat said last, and when its turn ended');

   await paired.call('mobile.watch', { ptys: [], chats: [], tails: [paired.shell.ptyId] });
   await paired.call('pty.write', paired.shell.ptyId, 'echo seen-on-the-card\r');
   await until('the last lines', () => paired.events.some(({ channel, values }) => channel === 'mobile:tail' && values[0] === paired.shell.ptyId && values[1].some((line) => line.trim() === 'seen-on-the-card')));

   for (const place of [paired.worktree, shellPlace]) {
      const tab = (await homeOf()).worktrees.find(({ id }) => id === place).tabs[0];
      await paired.call('mobile.front', place, tab.id);
      await until('the desk on the screen', async () => (await homeOf()).desks.shown === place);
   }
   await assert.rejects(paired.call('mobile.front', paired.worktree, 'gone'), /gone/);
});

test('a chat at work without a tab reaches the phone until it rests', async () => {
   const chatId = randomUUID();
   const running = async () => (await paired.call('mobile.home', undefined, { desks: true })).running.find((one) => one.chatId === chatId);
   await paired.call('chat.open', chatId, paired.worktree, 'claude');
   assert.equal(await running(), undefined);
   await paired.call('chat.message', chatId, 'a slow turn');
   await until('it at work', running);
   const { title, worktreeId } = await running();
   assert.deepEqual([title, worktreeId], ['a slow turn', paired.worktree]);
   assert.equal((await paired.call('mobile.home')).running, undefined, 'an older phone gets what it always got');
   await paired.call('chat.stop', chatId);
   await until('it at rest', async () => !(await running()));
});

// The app asks Flowie for the phone (DTD-2170). VI: App hỏi Flowie thay cho điện thoại (DTD-2170).
test('the phone sees the tasks of the project its repository is linked to, and gives one to a chat', async () => {
   const task = (number, title, statusName, category) => ({ id: `i${number}`, identifier: `SH-${number}`, title, priority: 'NONE', projectId: 'p1', teamId: 't1', assigneeId: 'u1', statusName, category, dueDate: null, updatedAt: '2026-12-01' });
   const all = [task(1, 'Sign in with a passkey', 'Todo', 'UNSTARTED'), task(2, 'Export the report', 'In Progress', 'STARTED')];
   const flowie = await fakeFlowie({
      list_projects: () => ({ items: [{ id: 'p1', name: 'Shop', identifier: 'SH', teamId: 't1' }], nextCursor: null }),
      list_issue_options: () => ({ statuses: [{ id: 'todo', name: 'Todo', category: 'UNSTARTED' }, { id: 'doing', name: 'In Progress', category: 'STARTED' }], labels: [], members: [{ id: 'u1', name: 'Minh' }] }),
      search_issues: ({ category }) => ({ items: all.filter((one) => one.category === category), nextCursor: null }),
      get_issue_context: ({ issueId }) => ({ issue: { identifier: issueId, title: 'Sign in with a passkey', projectId: issueId.startsWith('SH-') ? 'p1' : 'p9', statusId: 'todo', teamId: 't1', description: 'People sign in **without** a password.' } }),
   });
   const settings = pane.locator('[data-settings]');
   try {
      assert.equal((await paired.call('mobile.home')).tasks, true);
      await assert.rejects(paired.call('mobile.tasks', paired.worktree), /not connected to Flowie/);
      await pane.locator('[data-gear] button').first().click();
      await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
      await settings.locator('[data-settings-section="flowie"]').click();
      await settings.locator('[data-flowie-address]').fill(flowie.address);
      await settings.locator('[data-flowie-token]').fill('token-one');
      await settings.getByRole('button', { name: 'Check connection' }).click();
      await settings.locator('[data-flowie-answer="good"]').waitFor();
      await assert.rejects(paired.call('mobile.tasks', paired.worktree), /acme-web is not linked/);
      await settings.getByRole('button', { name: 'Link', exact: true }).click();
      await pane.getByRole('dialog').getByRole('radio', { name: /Shop/ }).check();
      await pane.getByRole('dialog').getByRole('button', { name: 'Link', exact: true }).click();
      await settings.locator('[data-linked-project]').getByText('Shop · SH').waitFor();
      const board = await paired.call('mobile.tasks', paired.worktree);
      assert.deepEqual([board.project, board.columns.map(({ name, tasks }) => [name, tasks.map(({ id }) => id)])], ['Shop', [['Todo', ['SH-1']], ['In Progress', ['SH-2']]]]);
      assert.match((await paired.call('mobile.task', paired.worktree, 'SH-1')).text, /without/);
      await assert.rejects(paired.call('mobile.task', paired.worktree, 'OTH-1'), /not in the project Shop/);
      for (const place of ['desk', `acme::${home.replaceAll('\\', '/')}`]) await assert.rejects(paired.call('mobile.tasks', place), /no such worktree/);
      assert.ok(!JSON.stringify(board).includes('token-one'));

      const { chatId } = await paired.call('mobile.openTab', paired.worktree, 'claude');
      await paired.call('chat.open', chatId, paired.worktree, 'claude');
      await paired.call('chat.message', chatId, 'hello', undefined);
      await paired.call('chat.message', chatId, 'Do task SH-1', undefined, 'SH-1');
      const session = async () => (await paired.call('mobile.tasks', paired.worktree)).columns[0].tasks[0].session;
      await until('the task to have its session', async () => (await session())?.chatId === chatId);
      await until('the brief to be read', async () => flowie.state.asked.filter(({ tool, args }) => tool === 'get_issue_context' && args.issueId === 'SH-1').length === 2);
      const tab = await until('its tab in the window', async () => (await paired.call('mobile.overview')).flatMap(({ tabs }) => tabs).find((one) => one.chatId === chatId));
      await paired.call('mobile.closeTab', paired.worktree, tab.id);
      assert.equal(await session(), undefined);
      await settings.getByRole('button', { name: 'Disconnect' }).click();
      await settings.getByRole('button', { name: 'Close' }).click();
   } finally {
      await flowie.stop();
   }
});

test('the phone finds a session of this computer, reads it and goes on with it as a chat', async () => {
   const at = join(home, 'history-home', '.claude', 'projects', 'acme');
   await mkdir(at, { recursive: true });
   const write = (sessionId, cwd, words, when) => {
      const base = { cwd, sessionId, isSidechain: false, timestamp: when.toISOString() };
      const file = join(at, `${sessionId}.jsonl`);
      return writeFile(file, [{ ...base, type: 'user', message: { role: 'user', content: words } }, { ...base, type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: `About ${words}` }] } }].map((one) => `${JSON.stringify(one)}\n`).join('')).then(() => utimes(file, when, when));
   };
   const hourAgo = new Date(Date.now() - 3_600_000);
   const [ours, away, fresh] = ['1', '2', '3'].map((n) => `${n.repeat(8)}-2222-4333-8444-555555555555`);
   await write(ours, folder, 'the VAT rounding', hourAgo);
   await write(away, join(home, 'secret-place', 'diary'), 'my diary', hourAgo);
   await write(fresh, folder, 'the open one', new Date());
   const sessions = await paired.call('mobile.sessions', '');
   assert.doesNotMatch(JSON.stringify(sessions), /secret-place/);
   const by = (words) => sessions.find(({ title }) => title.includes(words));
   assert.deepEqual([by('VAT').how, by('VAT').known, by('diary').how, by('diary').known, by('diary').place, by('open one').how], ['same', true, 'new', false, 'diary', 'copy']);
   assert.deepEqual((await paired.call('mobile.sessions', 'diary')).map(({ key }) => key), [by('diary').key]);
   assert.deepEqual(await paired.call('mobile.session', by('VAT').key), [{ me: true, text: 'the VAT rounding' }, { me: false, text: 'About the VAT rounding' }]);
   await assert.rejects(paired.call('mobile.session', 'claude:no-such'), /no longer there/);
   await assert.rejects(paired.call('mobile.continue', by('VAT').key, 'copy'), /just changed/);

   // Its file was deleted since the list: said in words, without the path. VI: File của nó đã bị xoá từ lúc liệt kê: báo bằng lời, không kèm đường dẫn.
   await rm(join(at, `${fresh}.jsonl`));
   await assert.rejects(paired.call('mobile.session', by('open one').key), (cause) => /^This session is no longer there\.$/.test(cause.message));

   // Asked twice at once, by a double tap or two phones, it is one chat. VI: Hỏi hai lần cùng lúc, do chạm hai lần hoặc hai điện thoại, thì vẫn là một chat.
   const [{ worktreeId, chatId }, second] = await Promise.all([1, 2].map(() => paired.call('mobile.continue', by('VAT').key, 'same')));
   assert.equal(second.chatId, chatId);
   assert.equal(worktreeId, paired.worktree);
   await until('its tab in the window', async () => (await paired.call('mobile.home', undefined, { desks: true })).worktrees.find(({ id }) => id === worktreeId).tabs.some((tab) => tab.chatId === chatId));
   await paired.call('mobile.watch', { ptys: [], chats: [chatId] });
   await paired.call('chat.message', chatId, 'and once more');
   await until('the answer', () => paired.events.some(({ channel, values }) => channel === 'ai:chat:record' && values[0] === chatId && /and once more/.test(values[1]?.text ?? '')));
   // Asked again, it is the chat that is open now. VI: Hỏi lại thì đó là chat đang mở.
   assert.equal((await paired.call('mobile.continue', by('VAT').key, 'same')).chatId, chatId);
   const desk = await paired.call('mobile.continue', by('diary').key, 'new');
   assert.equal(desk.worktreeId, 'desk');
   await until('it on the desk', async () => (await paired.call('mobile.overview')).find(({ id }) => id === 'desk')?.tabs.some((tab) => tab.chatId === desk.chatId));
});

test('a spent ticket, a stranger and an altered or replayed frame are refused', async () => {
   const spent = await phone(offer);
   assert.equal(spent.refused, 4000);
   const stranger = await phone(offer, undefined, { ticket: P.toBase64(P.randomBytes(32)) });
   assert.equal(stranger.refused, 4000);
   // The paired phone comes back without a ticket. VI: Điện thoại đã ghép đôi quay lại không cần vé.
   const again = await phone(offer, paired.keys, { ticket: '' });
   assert.equal(again.welcome.device, paired.welcome.device);
   const frame = JSON.parse(again.channel.seal({ type: 'call', id: 9, method: 'mobile.overview', args: [] }));
   frame.c = P.toBase64(P.fromBase64(frame.c).map((byte, at) => (at === 3 ? byte ^ 1 : byte)));
   again.socket.send(JSON.stringify(frame));
   assert.equal(await again.closed, 4000);
   const third = await phone(offer, paired.keys, { ticket: '' });
   await third.call('mobile.overview');
   third.socket.send(third.frames[0]);
   assert.equal(await third.closed, 4000);
});

test('a paired phone reconnects after restarting Desktop with the same profile', async () => {
   await quit();
   await launch();
   const status = await daemonCall('mobile.status');
   assert.ok(status.devices.some(({ id }) => id === paired.welcome.device));
   const reconnected = await phone(offer, paired.keys, { ticket: '' });
   assert.equal(reconnected.welcome.device, paired.welcome.device);
   await reconnected.call('mobile.overview');
   reconnected.socket.close();
});

test('revoking the phone cuts it off, and the audit log keeps calls but not what was typed', async () => {
   const live = await phone(offer, paired.keys, { ticket: '' });
   await daemonCall('mobile.revoke', paired.welcome.device);
   assert.equal(await live.closed, 4001);
   const after = await phone(offer, paired.keys, { ticket: '' });
   assert.equal(after.refused, 4000);
   const audit = () => readFile(join(profile, 'mobile-audit.log'), 'utf8').catch(() => '');
   // The audit line may land after the call returns, so wait for the last one before reading.
   // VI: Dòng audit có thể được ghi sau khi lệnh gọi trả về, nên chờ dòng cuối rồi mới đọc.
   await until('the audit log', async () => /"method":"pty.write".*"24 chars"/.test(await audit()));
   const log = await audit();
   assert.match(log, /"event":"paired"/);
   assert.match(log, /"method":"pty.write".*"24 chars"/);
   for (const method of ['mobile.front', 'mobile.sessions', 'mobile.session', 'mobile.continue']) assert.ok(log.includes(`"method":"${method}"`), method);
   assert.match(log, /"method":"mobile.watch".*"tails"/);
   // What was searched for is private too. VI: Điều đã tìm cũng là riêng tư.
   assert.doesNotMatch(log, /"diary"/);
   assert.doesNotMatch(log, /typed-on-the-phone/);
   const status = await daemonCall('mobile.status');
   assert.equal(status.devices.length, 0);
});

test('an expired ticket is refused, and turning mobile off closes the port', async () => {
   const made = await daemonCall('mobile.offer', null, 1);
   const late = JSON.parse(Buffer.from(made.url.split('code=')[1], 'base64url').toString());
   await new Promise((resolve) => setTimeout(resolve, 50));
   const refused = await phone({ ...late, expires: Date.now() + 60_000 });
   // The phone may lie about the time; the desktop's own clock decides. VI: Điện thoại có thể khai sai giờ; đồng hồ desktop quyết định.
   assert.equal(refused.refused, 4000);
   // Too many handshakes from one address within a minute are turned away. VI: Quá nhiều lần bắt tay từ một địa chỉ trong một phút bị từ chối.
   const codes = await Promise.all(
      Array.from({ length: 25 }, () =>
         new Promise((resolve) => {
            const socket = new WebSocket(`ws://127.0.0.1:${PORT}`);
            socket.on('close', (code) => resolve(code));
            socket.on('error', () => resolve('error'));
            socket.on('open', () => setTimeout(() => socket.close(), 300));
         })
      )
   );
   assert.ok(codes.includes(4003), JSON.stringify(codes));
   await until('the throttled line', async () => /"event":"throttled"/.test(await readFile(join(profile, 'mobile-audit.log'), 'utf8').catch(() => '')));
   await daemonCall('mobile.enable', false);
   const shut = await new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${PORT}`);
      socket.on('error', () => resolve(true));
      socket.on('open', () => resolve(false));
   });
   assert.equal(shut, true);
   await quit();
});

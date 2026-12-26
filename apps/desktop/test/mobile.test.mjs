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
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { endApp } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { callDaemon, goToDesk, newWorktree, until } from './wait.mjs';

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

const require = createRequire(import.meta.url);
const P = require('../dist/mobile/protocol.js');
const WebSocket = require('ws');

// Calls the daemon as the app does, to turn mobile on and make pairing codes.
// VI: Gọi daemon như app, để bật mobile và tạo mã ghép đôi.
const daemonCall = (method, ...args) => callDaemon(profile, app, method, ...args);

// A phone: its own keys, the handshake, sealed calls and the events it hears.
// VI: Một điện thoại: khoá riêng, bắt tay, lời gọi đã niêm và các sự kiện nó nghe.
function phone(offer, keys = P.newKeyPair(), { ticket = offer.ticket, name = 'Test phone' } = {}) {
   return new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${PORT}`);
      const ephemeral = P.newKeyPair();
      const nonce = P.randomBytes(16);
      const events = [];
      const waiting = new Map();
      let channel;
      let next = 1;
      const client = {
         socket,
         keys,
         events,
         frames: [],
         closed: new Promise((done) => socket.on('close', (code) => done(code))),
         call: (method, ...args) =>
            new Promise((done, fail) => {
               const id = next++;
               waiting.set(id, { done, fail });
               const frame = channel.seal({ type: 'call', id, method, args });
               client.frames.push(frame);
               socket.send(frame);
            }),
      };
      socket.on('close', (code) => resolve({ ...client, refused: code }));
      socket.on('open', () =>
         socket.send(
            JSON.stringify({ t: 'hello', v: 1, key: P.toBase64(keys.public), eph: P.toBase64(ephemeral.public), nonce: P.toBase64(nonce) })
         )
      );
      socket.on('message', (data) => {
         const text = data.toString();
         if (!channel) {
            const challenge = JSON.parse(text);
            channel = new P.Channel(
               P.deriveKeys({
                  side: 'phone',
                  ourStatic: keys.secret,
                  theirStatic: P.fromBase64(offer.key),
                  ourEphemeral: ephemeral.secret,
                  theirEphemeral: P.fromBase64(challenge.eph),
                  phoneNonce: nonce,
                  desktopNonce: P.fromBase64(challenge.nonce),
               })
            );
            client.channel = channel;
            return socket.send(channel.seal({ t: 'auth', ticket, name }));
         }
         const message = channel.open(text);
         if (message.t === 'welcome') resolve({ ...client, welcome: message });
         else if (message.type === 'event') events.push(message);
         else if (waiting.has(message.id)) {
            const { done, fail } = waiting.get(message.id);
            waiting.delete(message.id);
            if (message.type === 'result') done(message.value);
            else fail(new Error(message.error?.message));
         }
      });
   });
}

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
   await until('the shell', async () => /[>$#%] *$/m.test(await pane.locator('.xterm-rows').last().innerText()));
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

test("the phone gets Claude Code's guess at the next message", async () => {
   await paired.call('chat.message', paired.chat.chatId, 'suggest next');
   await until('the guess', () => paired.events.some(({ channel, values }) => channel === 'ai:chat:state' && values[1]?.suggestion === 'run the tests'));
});

test('the phone reads a group chat, posts in it, hears once when every bot is done, and stops one', async () => {
   const bots = {};
   for (const name of ['Nunu', 'Ben']) bots[name] = await daemonCall('bots.create', { name, agent: 'claude', permissionMode: 'bypassPermissions' });
   await writeFile(join(home, 'fake.log.rooms.json'), JSON.stringify([
      { on: 'fix the menu', say: 'Fixed. @Ben check it again.' },
      { on: 'check it again', say: 'It works.' },
      { on: 'run for ever', running: 'npm test' },
   ]));
   const { id, talks } = await daemonCall('rooms.create', { name: 'Release', members: [bots.Nunu.id, bots.Ben.id] });
   const talk = talks[0].id;
   const room = async () => (await paired.call('mobile.home')).rooms.find((one) => one.id === id);
   assert.deepEqual([(await room()).name, (await room()).members], ['Release', [bots.Nunu.id, bots.Ben.id]]);
   const told = () => paired.events.filter(({ channel, values }) => channel === 'mobile:result' && ['Nunu', 'Ben'].includes(values[0].worktree)).map(({ values }) => values[0].text);
   // A new bot greets first. VI: Bot mới sẽ chào trước.
   await until('both greetings', () => told().length === 2);
   const before = told().length;
   // A file named by a phone is not taken. VI: File do điện thoại nêu tên không được nhận.
   const post = await paired.call('rooms.post', id, talk, 'fix the menu', [{ path: join(profile, 'mobile.json'), name: 'x', mime: 'text/plain', size: 1 }]);
   assert.equal(post.attachments, undefined);
   await until('both answers', async () => (await paired.call('rooms.posts', id, talk)).length === 3);
   const posts = await paired.call('rooms.posts', id, talk);
   assert.deepEqual(posts.map(({ name, text }) => [name, text]), [[undefined, 'fix the menu'], ['Nunu', 'Fixed. @Ben check it again.'], ['Ben', 'It works.']]);
   await until('one result', () => told().length > before);
   assert.deepEqual(told().slice(before), ['It works.']);
   assert.equal((await room()).talks[0].last.text, 'It works.');

   const long = await paired.call('rooms.post', id, talk, 'run for ever');
   await until('it is at work', async () => (await room()).talks[0].busy.some(({ root }) => root === long.id));
   await paired.call('rooms.stop', id, talk, long.id);
   await until('it stopped', async () => !(await room()).talks[0].busy.length);
   assert.deepEqual((await paired.call('rooms.posts', id, talk)).find((one) => one.id === long.id).stopped, [bots.Nunu.id]);
   const { id: second } = await paired.call('rooms.newTalk', id);
   assert.ok(second);
   assert.equal((await room()).talks.length, 2);
   // A closed conversation is off the phone while another is open; once none is, the latest stays and a post opens it again.
   // VI: Cuộc đã đóng không còn trên điện thoại khi còn cuộc khác đang mở; khi không còn cuộc nào thì cuộc mới nhất vẫn ở đó và bài mới mở lại nó.
   const talksOf = async () => (await room()).talks.map((one) => one.id);
   await daemonCall('rooms.closeTalk', id, talk);
   assert.deepEqual(await talksOf(), [second]);
   await daemonCall('rooms.closeTalk', id, second);
   assert.deepEqual(await talksOf(), [talk]);
   assert.ok((await room()).talks[0].ended);
   await paired.call('rooms.post', id, talk, 'back again');
   assert.equal((await room()).talks[0].ended, undefined);
   await assert.rejects(paired.call('rooms.remove', id), /Not allowed/);
   // Files of a post posted on the computer reach the phone without their path. VI: File của bài đăng trên máy tính tới điện thoại mà không kèm đường dẫn.
   await daemonCall('rooms.post', id, talk, 'see the file', [{ path: join(home, 'fake.log'), name: 'fake.log', mime: 'text/plain', size: 1 }]);
   const seen = (await paired.call('rooms.posts', id, talk)).find(({ text }) => text === 'see the file');
   assert.deepEqual([seen.attachments[0].name, seen.attachments[0].path], ['fake.log', undefined]);
   await daemonCall('rooms.remove', id);
});

test('a bot item with several questions tells the phone which one and which version it shows, and refuses an unbound answer', async () => {
   const bot = await daemonCall('bots.create', { name: 'Quiz' });
   const cli = (command, options) => daemonCall('orch.run', command, { bot: bot.id, ...options }, {});
   await cli('bot.item.add', { title: 'Pick a plan', doneMeans: 'A plan is chosen' });
   await cli('bot.item.set', { id: 1, status: 'needs-you', questions: JSON.stringify(['Start today?', { question: 'Which plan?', options: ['Small', 'Big'] }]) });
   const shown = async () => (await paired.call('mobile.home')).needs.find(({ kind, botId }) => kind === 'bot' && botId === bot.id);
   let need;
   await until('the question on the phone', async () => !!(need = await shown()));
   assert.deepEqual([need.ask, need.question, need.questions], ['Start today?', 0, 2]);
   assert.ok(need.version > 0);
   assert.deepEqual(need.asks, [{ text: 'Start today?', options: [] }, { text: 'Which plan?', options: ['Small', 'Big'] }]);
   // An older phone app sends neither the question nor the version: it is told where to answer, nothing changes.
   // VI: App điện thoại cũ không gửi số câu lẫn phiên bản: nó được bảo trả lời ở đâu, không gì thay đổi.
   await assert.rejects(paired.call('bots.answer', need.botId, need.number, 'Yes'), /several questions: answer it in Flowie Desktop, or update Flowie AI/);
   assert.equal((await shown()).question, 0);
   await paired.call('bots.answer', need.botId, need.number, 'Yes', need.question, need.version);
   // A double tap sends the same version again and is refused; the next question waits with a new version.
   // VI: Bấm đúp gửi lại cùng phiên bản và bị từ chối; câu kế tiếp chờ với phiên bản mới.
   await assert.rejects(paired.call('bots.answer', need.botId, need.number, 'Yes', need.question, need.version), /changed since you saw them/);
   const next = await shown();
   assert.deepEqual([next.ask, next.options, next.question, next.questions], ['Which plan?', ['Small', 'Big'], 1, 2]);
   assert.ok(next.version > need.version);
   await paired.call('bots.answer', next.botId, next.number, 'Big', next.question, next.version);
   await until('answered', async () => !(await shown()));
   // A single question is answered as before, with or without question and version.
   // VI: Một câu hỏi được trả lời như trước, có hay không có số câu và phiên bản.
   await cli('bot.item.add', { title: 'Ship it', doneMeans: 'Shipped' });
   await cli('bot.item.set', { id: 2, status: 'needs-you', ask: 'Ship now?', option: ['Ship', 'Wait'] });
   await until('the single question', async () => (need = await shown())?.number === 2);
   assert.deepEqual([need.question, need.questions, need.asks], [0, 1, undefined]);
   await paired.call('bots.answer', need.botId, need.number, 'Ship');
   await until('answered', async () => !(await shown()));
   // The phone decides every question at once, a skip among them, and only once. VI: Điện thoại quyết định mọi câu một lần, có cả bỏ qua, và chỉ một lần.
   await cli('bot.item.add', { title: 'Plan two', doneMeans: 'Planned' });
   await cli('bot.item.set', { id: 3, status: 'needs-you', questions: JSON.stringify(['When?', { question: 'Which one?', options: ['Small', 'Big'] }]) });
   await until('both questions', async () => (need = await shown())?.number === 3);
   const together = [need.botId, need.number, [{ skip: true }, { answer: 'Big' }], need.version];
   await assert.rejects(paired.call('bots.answerQuestions', need.botId, need.number, [{ answer: 'Big' }], need.version), /each of the 2 questions/);
   await paired.call('bots.answerQuestions', ...together);
   await assert.rejects(paired.call('bots.answerQuestions', ...together), /no open questions/);
   await until('answered', async () => !(await shown()));
});

test('wrong types sent to the item methods by the app or the phone are refused and change nothing', async () => {
   const bot = await daemonCall('bots.create', { name: 'Strict' });
   const cli = (command, options) => daemonCall('orch.run', command, { bot: bot.id, ...options }, {});
   await cli('bot.item.add', { title: 'Typed', doneMeans: 'Answered' });
   await cli('bot.item.set', { id: 1, status: 'needs-you', questions: JSON.stringify(['A?', { question: 'B?', options: ['x', 'y'] }]) });
   const stored = async () => JSON.stringify((await daemonCall('bots.list')).find(({ id }) => id === bot.id).items[0], (key, value) => (key === 'stale' ? undefined : value));
   const before = await stored();
   const v = JSON.parse(before).askedAt;
   // What JSON can carry, each field wrong in turn. VI: Những gì JSON chở được, lần lượt sai từng trường.
   const answers = [
      [123, 1, 'Yes', 0, v],
      [bot.id, '1', 'Yes', 0, v],
      [bot.id, true, 'Yes', 0, v],
      [bot.id, 1, { text: 'Yes' }, 0, v],
      [bot.id, 1, ['Yes'], 0, v],
      [bot.id, 1, 'x'.repeat(4001), 0, v],
      [bot.id, 1, 'a\u0000b', 0, v],
      [bot.id, 1, 'Yes', true, v],
      [bot.id, 1, 'Yes', '0', v],
      [bot.id, 1, 'Yes', 5, v],
      [bot.id, 1, 'Yes', 0, [v]],
      [bot.id, 1, 'Yes', 0, String(v)],
      [bot.id, 1, 'Yes', 0, { v }],
   ];
   for (const [channel, call] of [['app', daemonCall], ['phone', (...args) => paired.call(...args)]]) {
      for (const args of answers) {
         await assert.rejects(call('bots.answer', ...args), /./, `${channel} ${JSON.stringify(args)}`);
         assert.equal(await stored(), before, `${channel} ${JSON.stringify(args)}`);
      }
   }
   // The other methods, from the app. VI: Các method còn lại, từ app.
   for (const args of [
      ['bots.answerQuestions', bot.id, 1, [{ answer: 'ok' }, { answer: { x: 1 } }], v],
      ['bots.answerQuestions', bot.id, 1, [{ answer: 'ok' }, { skip: 'yes' }], v],
      ['bots.answerQuestions', bot.id, 1, [{ skip: true }, { skip: true, answer: 'x' }], v],
      ['bots.answerQuestions', bot.id, 1, [{ skip: true }, { skip: true }], [v]],
      ['bots.answerQuestions', bot.id, 1, 'x', v],
      ['bots.comment', bot.id, 1, { text: 'hi' }],
      ['bots.comment', bot.id, '1', 'hi'],
      ['bots.setItemStatus', bot.id, 1, ['done']],
      ['bots.setItemStatus', bot.id, true, 'done'],
   ]) {
      await assert.rejects(daemonCall(...args), /./, JSON.stringify(args));
      assert.equal(await stored(), before, JSON.stringify(args));
   }
   await assert.rejects(paired.call('bots.answerQuestions', bot.id, 1, [{ skip: true }, { skip: true, answer: 'x' }], v), /exactly one answer or a skip/);
   // The phone cannot reach these at all. VI: Điện thoại không gọi được các method này.
   for (const method of ['bots.comment', 'bots.setItemStatus']) {
      await assert.rejects(paired.call(method, bot.id, 1, [{ skip: true }, { skip: true }], v), /./, method);
   }
   assert.equal(await stored(), before);
   await paired.call('bots.answer', bot.id, 1, 'Yes', 0, v);
   assert.notEqual(await stored(), before);
});

test('the phone opens a terminal and an agent on the shared desk and in a worktree, and closes them', async () => {
   const { agents } = await paired.call('mobile.openOptions');
   assert.ok(agents.some(({ id }) => id === 'claude'));
   await assert.rejects(paired.call('mobile.openTab', 'repo::/nowhere', 'terminal'), /worktree/);
   await assert.rejects(paired.call('mobile.openTab', 'desk', 'rm -rf'), /agent/);
   // The shared desk is the home folder: a phone never lists, reads or commits it. VI: Bàn chung là thư mục nhà: điện thoại không bao giờ liệt kê, đọc hay commit ở đó.
   for (const method of ['mobile.files', 'mobile.folder', 'mobile.readFile', 'mobile.changes', 'mobile.commit']) {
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
   for (const tab of await desk()) await paired.call('mobile.closeTab', 'desk', tab.id);
   assert.deepEqual(await desk(), []);
   await until('the shell ended', async () => !(await paired.call('pty.history', ptyId)).alive);
   await assert.rejects(paired.call('mobile.closeTab', 'desk', 'gone'), /tab/);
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
   await until('its tiles', async () => (await shell()).tiles?.includes(paired.shell.id));
   assert.equal((await shell()).front, paired.shell.id);
   const chat = (await homeOf()).worktrees.find(({ id }) => id === paired.worktree).tabs.find(({ chatId }) => chatId === paired.chat.chatId);
   assert.ok(chat.last, 'what the chat said last');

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

// The session daemon end to end: a terminal and a Claude chat go on while the app is closed with
// "Quit, keep them running", and the app finds them again; only a client with the token is let in;
// "Stop all and quit" ends the daemon with everything in it.
// VI: Daemon phiên từ đầu tới cuối: một terminal và một chat Claude vẫn chạy khi app đóng bằng "Thoát, phiên
// VI: vẫn chạy", và app tìm lại được chúng; chỉ client có token mới vào được; "Dừng hết và thoát" kết thúc
// VI: daemon cùng mọi thứ trong đó.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { signedInServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { connect } from 'node:net';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { appKeyOf } from './app-key.mjs';
import { daemonInfo, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = signedInServer();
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

// "Quit, keep them running". VI: "Thoát, phiên vẫn chạy".
async function quitKeeping() {
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 0));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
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
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-daemon-')));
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

const daemon = () => daemonInfo(profile);
const alive = (pid) => {
   try {
      process.kill(pid, 0);
      return true;
   } catch {
      return false;
   }
};
const ticks = async () =>
   Math.max(
      -1,
      ...[...(await pane.locator('.xterm-rows').first().innerText()).matchAll(/tick (\d+)/g)].map(
         ([, n]) => Number(n)
      )
   );

async function createWorktree(name, agent) {
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption(agent);
   await pane.locator('[role=dialog] input').first().fill(name);
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
}

let lastTick = 0;

test('a terminal and a chat go on while the app is closed, and come back when it opens', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await createWorktree('Keep going', '');
   await until(
      'the shell',
      async () => /[>$#%] *$/m.test(await pane.locator('.xterm-rows').first().innerText()),
      60_000
   );
   await pane.locator('.xterm').first().click();
   await pane.keyboard.type(
      process.platform === 'win32'
         ? 'for($i=0;;$i++){ "tick $i"; Start-Sleep -Milliseconds 300 }'
         : 'i=0; while true; do echo tick $i; i=$((i+1)); sleep 0.3; done'
   );
   await pane.keyboard.press('Enter');
   await until('ticks', async () => (await ticks()) >= 3, 60_000);

   await createWorktree('a slow one', 'claude');
   await chat().getByText(/word3/).waitFor();
   lastTick = await ticks().catch(() => 0);
   await quitKeeping();

   const { pid } = await daemon();
   assert.ok(alive(pid));
   await new Promise((resolve) => setTimeout(resolve, 4000));

   await launch();
   // The turn finished while the app was closed. VI: Lượt đã xong trong lúc app đóng.
   await chat()
      .getByText(/word59/)
      .waitFor();
   await until(
      'the turn ended',
      async () =>
         (await chat()
            .getByText(/^Working for/)
            .count()) === 0
   );
   assert.equal(await pane.getByRole('button', { name: 'Stop' }).count(), 0);
   const log = await readFile(join(home, 'fake.log'), 'utf8');
   // Only chat sessions carry a session id; the start that only lists Claude's models carries none.
   // VI: Chỉ phiên chat mới mang id phiên; lần mở chỉ để liệt kê model của Claude thì không.
   assert.equal(log.match(/^argv .*"--(session-id|resume)=/gm)?.length, 1, 'one claude, never restarted');

   await pane.locator('[data-current]', { hasText: 'Keep-going' }).click();
   await until('ticks printed while closed', async () => (await ticks()) >= lastTick + 10);
});

test('the app key opens everything, the CLI token only orch.run, whatever role it claims', async () => {
   const { pipe, token } = await daemon();
   const key = await appKeyOf(app);
   // daemon.json, which agents read, never holds the app's key. VI: daemon.json, file agent đọc được, không chứa khoá của app.
   assert.notEqual(token, key);
   assert.equal((await readFile(join(profile, 'daemon.json'), 'utf8')).includes(key), false);
   // Says hello, then makes one call when given. VI: Chào, rồi gọi một lần nếu được đưa.
   const hello = (given, call) =>
      new Promise((resolve) => {
         const socket = connect(pipe);
         let heard = '';
         const lines = [];
         socket.setEncoding('utf8');
         socket.on('connect', () =>
            socket.write(`${JSON.stringify({ type: 'hello', token: given, role: 'app' })}\n`)
         );
         socket.on('data', (chunk) => {
            heard += chunk;
            for (let end; (end = heard.indexOf('\n')) >= 0; ) {
               lines.push(JSON.parse(heard.slice(0, end)));
               heard = heard.slice(end + 1);
            }
            const welcome = lines.find(({ type }) => type === 'welcome');
            if (welcome && !call) return socket.end(), resolve(welcome);
            if (welcome && lines.length === 1) {
               socket.write(`${JSON.stringify({ type: 'call', id: 1, ...call })}\n`);
            }
            const answer = lines.find(({ id }) => id === 1);
            if (answer) socket.end(), resolve(answer);
         });
         socket.on('close', () => resolve(lines[0] ?? 'closed'));
         socket.on('error', () => resolve('closed'));
      });
   assert.equal(await hello('0'.repeat(64)), 'closed');
   const asApp = await hello(key);
   assert.equal(asApp.type, 'welcome');
   assert.ok(asApp.state.ptys.some(({ alive }) => alive));
   const asCli = await hello(token);
   assert.equal(asCli.type, 'welcome');
   assert.equal(asCli.state, undefined);
   // An agent with the CLI token cannot widen a chat's access or type into a terminal.
   // VI: Agent cầm token CLI không thể nới quyền của chat hay gõ vào terminal.
   const configure = await hello(token, { method: 'chat.configure', args: ['00000000-0000-4000-8000-000000000000', { permissionMode: 'bypassPermissions' }] });
   assert.equal(configure.type, 'error');
   assert.equal(configure.error.message, 'Unknown method.');
   const typing = await hello(token, { method: 'pty.write', args: ['x', 'echo hi\r'] });
   assert.equal(typing.error.message, 'Unknown method.');
});

// A chat's snapshot answers after an await, so an event of the next call in the same read reaches the socket before it;
// its number still says it came after the snapshot, which is what the pane goes by (DTD-1778).
// VI: Snapshot của chat được trả lời sau một await, nên sự kiện của lời gọi kế tiếp trong cùng lần đọc tới socket trước nó;
// VI: số của sự kiện vẫn cho biết nó tới sau snapshot, và pane dựa vào số đó (DTD-1778).
test('an event made after a chat snapshot is numbered after it, even when it reaches the socket first', async () => {
   const { pipe } = await daemon();
   const key = await appKeyOf(app);
   const chatId = randomUUID();
   const lines = await new Promise((resolve, reject) => {
      const socket = connect(pipe);
      const heard = [];
      let rest = '';
      socket.setEncoding('utf8');
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token: key, role: 'app' })}\n`));
      socket.on('data', (chunk) => {
         rest += chunk;
         for (let end; (end = rest.indexOf('\n')) >= 0; ) {
            const message = JSON.parse(rest.slice(0, end));
            rest = rest.slice(end + 1);
            heard.push(message);
            // Both calls in one write, so the daemon reads them together. VI: Cả hai lời gọi trong một lần ghi, để daemon đọc chung.
            if (message.type === 'welcome') {
               socket.write(
                  [
                     { type: 'call', id: 1, method: 'chat.open', args: [chatId, `acme::${folder}`, 'claude', folder] },
                     { type: 'call', id: 2, method: 'chat.unqueue', args: [chatId, 'nothing', false] },
                     { type: 'call', id: 3, method: 'chat.close', args: [chatId] },
                  ]
                     .map((call) => `${JSON.stringify(call)}\n`)
                     .join('')
               );
            }
         }
         if ([1, 2, 3].every((id) => heard.some((one) => one.id === id))) socket.end(), resolve(heard);
      });
      socket.on('error', reject);
   });
   const opened = lines.find(({ id }) => id === 1);
   const after = lines.find(({ type, channel, values }) => type === 'event' && channel === 'ai:chat:state' && values[0] === chatId);
   assert.equal(opened.type, 'result');
   assert.ok(after, 'the unqueue published the chat state');
   assert.ok(lines.indexOf(after) < lines.indexOf(opened), 'the later event reached the socket first');
   assert.equal(after.order.epoch, opened.value.order.epoch);
   assert.ok(after.order.seq > opened.value.order.seq, `event ${after.order.seq} after snapshot ${opened.value.order.seq}`);
});

test('a window whose daemon died shows its chat and terminal again once a new daemon runs', async () => {
   const { pid } = await daemon();
   process.kill(pid, 'SIGKILL');
   await until('the daemon gone', async () => !alive(pid));
   // Any call links again; the window then reads its chats and starts its terminals from what was kept.
   // VI: Lời gọi nào cũng kết nối lại; cửa sổ khi đó đọc lại các chat và mở terminal từ phần đã giữ.
   await pane.locator('[data-current]', { hasText: 'a-slow-one' }).first().click();
   await send('after the crash');
   await chat().getByText(/Echo: after the crash/).waitFor();
   assert.notEqual((await daemon()).pid, pid);
   // A hidden terminal has no text to read. VI: Terminal đang ẩn thì không đọc được chữ.
   await pane.locator('[data-current]', { hasText: 'Keep-going' }).first().click();
   await until('the terminal restored', async () => /Restored from/.test((await pane.locator('.xterm-rows').allInnerTexts()).join('\n')), 60_000);
});

test('"Stop all and quit" ends the daemon with everything in it', async () => {
   const { pid } = await daemon();
   await quit();
   await until('the daemon gone', async () => !alive(pid));
   assert.equal(existsSync(join(profile, 'daemon.json')), false);
});

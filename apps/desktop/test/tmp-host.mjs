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
import { fakeFlowie } from './fake-flowie.mjs';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { endApp } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { P, phone as connect } from './phone.mjs';
import { callDaemon, goToDesk, newWorktree, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'tmp-claude.mjs');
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
         FLOWIE_CODEX_PATH: FAKE.replace('tmp-claude', 'fake-codex'),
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
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1280, height: 860 }));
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

async function setUp() {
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
   git(repository, 'config', 'user.name', 'T');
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
         session: { tabsByWorktree: Object.fromEntries(['fix-login', 'deps'].map((name) => [`acme::${join(home, 'workspaces', 'acme-web', name).replaceAll('\\', '/')}`, name === 'deps' ? Array.from({ length: 40 }, (_, i) => ({ id: 'g' + i, contentType: 'git', label: 'Git ' + i })) : []])) },
      })
   );
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');

   for (const [name, branch] of [['fix-login', 'fix/login-redirect-loses-the-page-after-single-sign-on-with-azure'], ['deps', 'chore/deps']]) git(repository, 'worktree', 'add', '-q', '-b', branch, join(home, 'workspaces', 'acme-web', name));
   const work = join(home, 'workspaces', 'acme-web', 'deps');
   await mkdir(join(work, 'src', 'server', 'routes'), { recursive: true });
   const lines = (n, w) => Array.from({ length: n }, (_, i) => `export const ${w}${i} = (request: Request, session: Session) => session.user?.name ?? request.headers.get('x-user') ?? 'nobody ${i}';`).join('\n') + '\n';
   for (const [file, n] of [['src/server/routes/sign-in.ts', 40], ['src/server/a.ts', 12], ['readme.md', 4]]) await writeFile(join(work, file), lines(n, 'was'));
   // DTD-2305: branches that live side by side, few at the top and many below.
   {
      const by = ['-c', 'user.name=T', '-c', 'user.email=t@e.com'];
      const here = git(work, 'branch', '--show-current').toString().trim();
      const step = (m) => git(work, ...by, 'commit', '-q', '--allow-empty', '-m', m);
      const open = [];
      const start = (k) => { git(work, 'branch', `topic/${k}`); open.push(k); };
      const work1 = (k) => { git(work, 'switch', '-q', `topic/${k}`); step(`Work on topic ${k}`); git(work, 'switch', '-q', here); };
      const merge = (k) => { git(work, ...by, 'merge', '-q', '--no-ff', '-m', `Merge pull request #${500 + k} from topic/${k}`, `topic/${k}`); open.splice(open.indexOf(k), 1); };
      let k = 0;
      for (const [many, end] of [[9, 3], [4, 2], [3, 1], [2, 0]]) {
         while (open.length < many) { start(++k); step(`Prepare step ${k}`); }
         for (const one of [...open]) work1(one);
         while (open.length > end) merge(open[0]);
      }
   }
   git(work, 'add', '.'); git(work, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '-m', 'Add the sign-in routes');
   await writeFile(join(work, 'src/server/routes/sign-in.ts'), lines(40, 'was').replace('was3 ', 'now3 ').replace('was20 ', 'now20 '));
   await writeFile(join(work, 'src/server/a.ts'), lines(14, 'was')); await writeFile(join(work, 'readme.md'), 'short\n'); await writeFile(join(work, 'new-file.md'), 'one\ntwo\n');
}

import http from 'node:http';
await setUp(); await launch();
await pane.getByText('acme-web', { exact: true }).first().waitFor();
const raw = (...args) => callDaemon(profile, app, ...args);
const me = await connect(PORT, P.decodeOffer((await raw('mobile.offer')).url));
const d = (...args) => me.call(...args);
const overview = await until('the worktrees', async () => { const o = await d('mobile.overview'); return o.length > 1 && o; });
const at = (end) => overview.find(({ id }) => id.endsWith('/' + end)).id;
async function chat2(tree, words) { const { chatId } = await d('mobile.openTab', tree, 'claude'); await d('chat.open', chatId, tree, 'claude'); if (words) await d('chat.message', chatId, words); return chatId; }
const trees = { login: at('fix-login'), deps: at('deps') };
const step = async (name, go) => { try { await go(); } catch (e) { console.log(name, e.message); } };
await step('a', async () => { const id = await chat2(trees.login, 'keep a list'); await d('chat.message', id, 'And look at the logout too.'); await d('chat.message', id, 'Then open a pull request.'); });
let term; await step('t', async () => { term = (await d('mobile.openTab', trees.login, 'terminal')).ptyId; });
await step('t2', () => d('mobile.openTab', trees.deps, 'terminal')); await step('t3', () => d('mobile.openTab', trees.deps, 'terminal'));
await step('w', async () => {
   const lead = await chat2(trees.deps, 'hello'); await new Promise((r) => setTimeout(r, 3000));
   const start = async (from, task) => { const had = new Set(Object.keys((await d('mobile.home')).workers)); await d('mobile.startWorker', from, task); return Object.keys((await d('mobile.home')).workers).find((id) => !had.has(id)); };
   const api = await start(lead, 'Keep at it: rewrite the sign-in API');
   await start(api, 'Keep at it: write the tests of the API');
   await start(lead, 'Read the SQL and say what is slow');
   console.log('lead', lead);
});
console.log('ready');
http.createServer(async (request, response) => {
   let said = 'ok';
   try {
      const url = new URL(request.url, 'http://x');
      if (url.pathname === '/offer') { const offer = P.decodeOffer((await raw('mobile.offer')).url); said = P.encodeOffer({ ...offer, endpoints: [`ws://127.0.0.1:${PORT}`] }); }
      // /codes?only=192. : the code as an older Desktop made it, with one kind of address; without `only`, as it is.
      if (url.pathname === '/codes') { const offer = P.decodeOffer((await raw('mobile.offer', false)).url); const only = url.searchParams.get('only'); said = P.encodeOffer({ ...offer, endpoints: only ? offer.endpoints.filter((one) => one.includes('//' + only)) : offer.endpoints }); }
      if (url.pathname === '/addresses') said = P.decodeOffer((await raw('mobile.offer', false)).url).endpoints.join(' ');
      if (url.pathname === '/audit') said = (await readFile(join(profile, 'mobile-audit.log'), 'utf8')).split('\n').filter((line) => /"event":"(connected|refused|paired|throttled)"/.test(line)).join('\n');
      if (url.pathname === '/term') said = term;
      if (url.pathname === '/call') said = JSON.stringify(await d(...JSON.parse(url.searchParams.get('a'))));
      if (url.pathname === '/raw') said = JSON.stringify(await raw(...JSON.parse(url.searchParams.get('a'))));
      if (url.pathname === '/chat') await chat2(trees[url.searchParams.get('at')], url.searchParams.get('say'));
      if (url.pathname === '/end') { response.end('bye'); await endApp({ profile, running, server, folder: home }).catch((e) => console.log(e)); process.exit(0); }
   } catch (error) { said = String(error); }
   response.end(said ?? 'null');
}).listen(47139, '127.0.0.1');

// Throwaway (DTD-2403): a real Desktop with many projects and a stand-in agent, for the phone app on a simulator.
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { appendFile, chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { flowieServer } from './flowie-server.mjs';
import { freePort } from './free-port.mjs';
import { P, phone as connect } from './phone.mjs';
import { endApp, stopDaemon } from './stop-daemon.mjs';
import { callDaemon, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'tmp-claude.mjs');
const slash = (path) => path.replaceAll('\\', '/');
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@e.com', ...args], { cwd, stdio: 'pipe' }).toString().trim();
const server = flowieServer();
const PORT = await freePort();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-ios-')));
const profile = join(home, 'profile'), bin = join(home, 'bin'), trees = join(home, 'workspaces');
for (const folder of [profile, bin, trees]) await mkdir(folder);
if (process.platform === 'win32') await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
else { await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`); await chmod(join(bin, 'claude'), 0o755); }

// id, folder, name shown, the repository whose desk it shares, branches with a folder of their own.
const LONG = 'fix/login-redirect-loses-the-page-after-single-sign-on-with-azure-and-a-second-tenant';
const REPOS = [
   ['web', 'acme-web', 'acme-web', undefined, { login: LONG, deps: 'dependabot/npm_and_yarn/typescript-eslint/eslint-plugin-8.19.1', qr: 'feature/thanh-toan-qr', 'old-report': 'fix/old-report', a11y: 'chore/a11y', cache: 'perf/cache-headers', i18n: 'feat/i18n', logs: 'chore/logs' }],
   ['api', 'acme-api', 'acme-api', 'web', { limit: 'feat/rate-limit' }],
   ['infra', 'acme-infra', 'acme-infra', 'web', {}],
   ['portal', 'cong-khach-hang', 'Cổng khách hàng và nhà thầu phụ, bản thử nghiệm 2027', undefined, { form: 'feat/bieu-mau-dang-ky' }],
   ['pipe', 'data-pipeline', 'data-pipeline', undefined, {}],
   ['api2', 'old/acme-api', 'acme-api', undefined, {}],
   ...['docs', 'design-tokens', 'mobile-app', 'infra-old', 'playground', 'website'].map((name) => [name, name, name, undefined, {}]),
];
const at = {};
for (const [id, folder, , , branches] of REPOS) {
   const main = join(home, 'code', folder);
   await mkdir(join(main, 'src', 'server', 'routes'), { recursive: true });
   git(main, 'init', '-q', '-b', 'main');
   git(main, 'config', 'user.name', 'T'); git(main, 'config', 'user.email', 't@e.com');
   await writeFile(join(main, 'src/server/routes/sign-in.ts'), Array.from({ length: 60 }, (_, i) => `export const step${i} = (session: Session) => session.user?.name ?? 'nobody ${i}';`).join('\n') + '\n');
   await writeFile(join(main, 'readme.md'), `# ${folder}\n`);
   git(main, 'add', '.'); git(main, 'commit', '-q', '-m', 'first');
   at[id] = `${id}::${slash(main)}`;
   for (const [name, branch] of Object.entries(branches)) {
      const tree = join(trees, folder, name);
      git(main, 'worktree', 'add', '-q', '-b', branch, tree);
      at[`${id}/${name}`] = `${id}::${slash(tree)}`;
   }
}
const pathOf = (id) => id.slice(id.indexOf('::') + 2);
await writeFile(join(profile, 'ai-workspace.json'), JSON.stringify({
   schemaVersion: 1,
   repos: REPOS.map(([id, , displayName, project], index) => ({ id, path: pathOf(at[id]), displayName, badgeColor: '#3b82f6', addedAt: index + 1, kind: 'git', ...(project && { project }) })),
   settings: { workspaceDir: trees },
   session: { tabsByWorktree: Object.fromEntries(Object.values(at).map((id) => [id, []])) },
}));

let app, running, pane, me, raw, d;
async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env, FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`, FLOWIE_CLAUDE_PATH: FAKE, FLOWIE_CODEX_PATH: FAKE.replace('tmp-claude', 'fake-codex'),
         FLOWIE_MOBILE_PORT: String(PORT), FLOWIE_BOTS_DIR: join(home, 'bots'), FLOWIE_THEMES_DIR: join(home, 'themes'), FLOWIE_HISTORY_HOME: join(home, 'history-home'), FLOWIE_IDLE_SECONDS: '1',
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await pane.waitForLoadState('domcontentloaded');
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
   raw = (...args) => callDaemon(profile, app, ...args);
   me = await connect(PORT, P.decodeOffer((await raw('mobile.offer')).url));
   d = (method, ...args) => me.call(method, ...args).catch((error) => { throw new Error(`${method} ${JSON.stringify(args).slice(0, 200)}: ${error.message}`); });
   await until('the projects', async () => (await d('mobile.home', undefined, { desks: true, projects: true })).projects?.length > 5);
   console.log('window', JSON.stringify((await pane.locator('body').innerText()).slice(0, 700)));
}
const chats = {};
const home2 = () => d('mobile.home', undefined, { desks: true, projects: true });
// Opens a chat, waits until its first turn stands where it should, and names its tab.
async function chat(key, tree, title, words) {
   const kind = 'claude';
   // The agents are looked for as the app opens. A refusal names the chat, the agent and what the computer offers.
   const { chatId } = await until(`${key} (${kind}) to open`, () => d('mobile.openTab', at[tree], kind).catch(async (error) => { console.log('refused', key, kind, error.message, '| offers', JSON.stringify(((await d('mobile.openOptions', at[tree])).agents ?? []).map(({ id }) => id))); }), 60_000, 2000);
   await d('chat.open', chatId, at[tree], kind);
   await d('chat.message', chatId, `${title}\n${words}`);
   chats[key] = { chatId, tree };
   const status = words.startsWith('##stay') ? 'working' : words.startsWith('##ask') ? 'waiting' : 'idle';
   const tab = await until(`${key} ${status}`, async () => {
      const one = (await home2()).worktrees.flatMap(({ tabs }) => tabs).find((tab) => tab.chatId === chatId);
      return one && one.status === status && (status === 'waiting' || !!one.last) && (status !== 'idle' || !!one.ended) && one;
   }).catch(async (error) => { console.log(key, error.message, JSON.stringify((await home2()).worktrees.flatMap(({ tabs }) => tabs).find((tab) => tab.chatId === chatId))); });
   if (tab) await d('mobile.renameTab', at[tree], tab.id, title).catch((error) => console.log('name', key, error.message));
}
// What the phone is told of the chats that ended: `isOver` (places.ts) folds one only when it knows its last words.
async function told(when) {
   const tabs = (await home2()).worktrees.flatMap(({ tabs }) => tabs);
   for (const key of ['old1', 'old5', 'gone']) { const tab = tabs.find(({ chatId }) => chatId === chats[key]?.chatId); console.log('ENDED', when, '|', key, '| last', JSON.stringify(tab?.last?.slice(0, 30)), '| ended', tab?.ended ? `${Math.round((Date.now() - tab.ended) / 3_600_000)} h ago` : tab?.ended, '| status', tab?.status); }
}
async function end(code = 0) { await endApp({ profile, running, server, folder: home }).catch((error) => console.log(String(error))); process.exit(code); }

const LINKS = `Chỗ mất trang nằm ở những nơi này:

- src/server/routes/sign-in.ts:12 là đường dẫn viết trần
- \`src/server/routes/sign-in.ts:40:3\` nằm trong dấu mã
- [bước đăng nhập](src/server/routes/sign-in.ts:20) là liên kết tới file
- <cwd>/src/server/routes/sign-in.ts:5 là đường dẫn tuyệt đối
- C:\\work\\acme\\src\\main.ts:7 của máy khác
- src/server/none.ts:4 không có
- config/secrets.json có thể chứa bí mật
- http://localhost:3000/login chạy trên máy tính
- [tài liệu](https://example.com/other) có chữ khác địa chỉ
- https://example.com/docs là địa chỉ viết trần
- a/b, \`npm run build\` và 24/7 không phải đường dẫn`;
try {
   await launch();
   // Ended days ago: their times are put back while the app is closed.
   const old = [];
   for (const [key, tree, title] of [['old1', 'web', 'Sửa lỗi đăng nhập một lần làm mất trang đang mở'], ['old2', 'web/login', 'Đổi thư viện biểu đồ'], ['old3', 'web/deps', 'Nâng typescript-eslint'], ['old4', 'api', 'Thêm chỉ mục cho bảng đơn hàng'], ['old5', 'web', 'Dọn cờ tính năng cũ']]) { await chat(key, tree, title, '##say Xong. Đã chạy lại toàn bộ bài thử và không còn lỗi.'); old.push(chats[key].chatId); }
   await chat('gone', 'web/old-report', 'Báo cáo tháng cũ', '##edit src/report.ts || Đã sửa **báo cáo tháng**, còn thiếu phần xuất file.');
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   await told('before the restart');
   const { pid } = JSON.parse(await readFile(join(profile, 'daemon.json'), 'utf8'));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
   stopDaemon(profile);
   await until('the daemon to end', () => { try { process.kill(pid, 0); return false; } catch { return true; } });
   await rm(join(profile, 'daemon.json'), { force: true });
   for (const id of old) {
      const file = join(profile, 'ai-chats', `${id}.json`);
      const text = await readFile(file, 'utf8');
      const put = text.replace(/"at":(1\d{12})/g, (_, ms) => `"at":${Number(ms) - 3 * 86_400_000}`);
      console.log('put back', id.slice(0, 6), put !== text);
      await writeFile(file, put);
   }
   await rm(pathOf(at['web/old-report']), { recursive: true, maxRetries: 20, retryDelay: 200 });
   await launch();
   // One of them is not opened again, as after a restart of the computer.
   await told('after the restart, nothing opened');
   await new Promise((done) => setTimeout(done, 10_000));
   await told('10 s later');
   for (const key of ['old1', 'old2', 'old3', 'old4', 'gone']) await d('chat.open', chats[key].chatId, at[chats[key].tree], 'claude').catch((error) => console.log('open', key, error.message));
   await told('all but old5 opened');

   await chat('move', 'web/qr', 'Thanh toán bằng mã QR', '##edit src/pay/qr.ts docs/thanh-toan-qr.md || Đã thêm màn quét mã, còn thiếu bài thử.');
   await chat('fee', 'web/qr', 'Tính phí giao dịch', '##edit src/pay/fee.ts src/pay/qr.ts || Đã làm tròn phí theo từng dòng.');
   await writeFile(join(pathOf(at['web/qr']), 'readme.md'), '# acme-web\n\nchưa rõ của ai\n');
   await writeFile(join(pathOf(at['web/qr']), '.env.local'), 'KEY=1\n');
   await chat('links', 'web', 'Chỗ nào làm mất trang?', `##say ${LINKS}`);
   await chat('slow', 'pipe', 'Nightly import is slow', 'hello');
   await chat('form', 'portal/form', 'Biểu mẫu đăng ký nhà thầu', '##say Biểu mẫu đã có đủ **bảy trường** bắt buộc.');
   await chat('limit', 'api/limit', 'Giới hạn số lần gọi', '##stay Đang đo số lần gọi mỗi phút.');
   await chat('besideA', 'web/login', 'Viết lại bước quay về sau khi đăng nhập', '##stay src/auth/back.ts || Đang viết lại bước quay về.');
   await chat('besideB', 'web/login', 'Kiểm lại cookie phiên', '##stay src/auth/back.ts || Đang đọc phần cookie.');
   await chat('asks', 'web/deps', 'Chạy lại bộ thử', '##ask pnpm test --filter @acme/web -- --run src/server/routes');
   for (const tree of ['web', 'infra']) await d('mobile.openTab', at[tree], 'terminal').catch((error) => console.log(error.message));

   const shown = await home2();
   for (const { name, repos, tabs, tiles } of shown.projects) console.log('desk', name, '| repos', repos.length, '| tabs', tabs.length, '| tiles', tiles.length);
   for (const { id, branch, gone, tabs } of shown.worktrees.filter(({ tabs }) => tabs.length)) console.log('tree', pathOf(id).split('/').slice(-2).join('/'), branch, gone ? 'GONE' : '', tabs.map((tab) => `${tab.label} [${tab.kind} ${tab.status}${tab.ended ? ` ${Math.round((Date.now() - tab.ended) / 3_600_000)}h` : ''}${tab.last ? ' said' : ''}]`).join(' | '));
   const look = await d('mobile.moveLook', chats.move.chatId);
   console.log('look', JSON.stringify({ ...look, places: look.places.map(({ branch, repo }) => `${repo}:${branch}`) }));
} catch (error) {
   console.log('failed', error.stack);
   await end(1);
}
if (process.argv[2] === 'check') await end();
console.log('ready');
// What the moves did on disk, told whenever it changes.
let before = '';
setInterval(async () => {
   try {
      const { worktrees } = await home2();
      const lines = Object.entries(chats).filter(([key]) => ['move', 'gone', 'besideB'].includes(key)).map(([key, { chatId }]) => {
         const tree = worktrees.find(({ tabs }) => tabs.some((tab) => tab.chatId === chatId));
         return `${key}@${tree?.branch ?? tree?.name}${tree?.gone ? ' gone' : ''}`;
      });
      for (const tree of ['web', 'web/qr', 'web/login']) lines.push(`${tree}: ${git(pathOf(at[tree]), 'status', '--porcelain', '-uall').replace(/\n/g, ', ')}`);
      lines.push(`branches ${git(pathOf(at.web), 'branch', '--format=%(refname:short)').split('\n').length}`);
      const now = lines.join(' ; ');
      if (now !== before && existsSync('/tmp/shots')) await appendFile('/tmp/shots/host.txt', `${new Date().toISOString().slice(11, 19)} ${now}\n`);
      before = now;
   } catch { /* Asked again. */ }
}, 1000);
http.createServer(async (request, response) => {
   let said = 'ok';
   try {
      if (request.url === '/offer') { const offer = P.decodeOffer((await raw('mobile.offer')).url); said = P.encodeOffer({ ...offer, endpoints: [`ws://127.0.0.1:${PORT}`] }); }
      if (request.url === '/end') { response.end('bye'); return void (await end()); }
   } catch (error) { said = String(error); }
   response.end(said);
}).listen(47139, '127.0.0.1');

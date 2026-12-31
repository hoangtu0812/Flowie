// Chat between people in the real app (DTD-2335), against a stand-in for Flowie web: nothing is asked of a server before a sign-in or
// after a sign-out; the page is shut in; a Microsoft sign-in goes only where it may; the number and the right to notify; a server that
// is away and comes back. A real server, a real Microsoft account and macOS are for a person to try.
// VI: Chat giữa người với người trong app thật (DTD-2335), với bản giả của Flowie web: không hỏi máy chủ nào trước khi đăng nhập hay sau khi
// VI: đăng xuất; trang bị nhốt lại; đăng nhập Microsoft chỉ đi tới nơi được phép; số chưa đọc và quyền thông báo; máy chủ mất rồi trở lại. Máy
// VI: chủ thật, tài khoản Microsoft thật và macOS để người dùng thử.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

// The stand-in, under `/flowie` as on a shared host. `asked` is every request it got. VI: Bản giả, nằm dưới `/flowie` như trên host dùng chung. `asked` là mọi yêu cầu nó nhận.
const asked = [];
const site = { away: false, ended: false, account: true, unread: 3, start: 'page', team: 'team-a', revoked: 0 };
const MICROSOFT = 'https://login.microsoftonline.com/tenant/authorize';
const signedIn = (answer, to) => answer.writeHead(302, { location: to, 'set-cookie': ['flowie_access=a; Path=/; HttpOnly; SameSite=Lax; Max-Age=900', 'flowie_refresh=r; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000'] }).end();
const page = (answer, title, body = '') => answer.setHeader('content-type', 'text/html').end(`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="background:#fff;color:#111">${body}`);
const web = createServer((request, answer) => {
   const url = new URL(request.url, 'http://x');
   asked.push(`${request.method} ${request.url}`);
   if (site.away) return answer.writeHead(502).end('bad gateway');
   const path = url.pathname.replace(/^\/flowie/, '');
   const cookie = /flowie_refresh=r/.test(request.headers.cookie ?? '');
   if (path === '/api/v1/auth/providers') return answer.setHeader('content-type', 'application/json').end('{"data":{"microsoft":{"enabled":true},"password":{"enabled":false}}}');
   // The server ends the session it is given; without one it answers the same and ends nothing. VI: Máy chủ kết thúc phiên được đưa tới; không có phiên thì vẫn trả lời như vậy mà không kết thúc gì.
   if (path === '/api/v1/auth/logout') return (site.revoked += cookie), answer.writeHead(204).end();
   if (path === '/api/v1/workspaces/resolve') return answer.writeHead(404).end('{}');
   if (path === '/api/v1/auth/refresh') return answer.writeHead(site.ended ? 401 : 200).end();
   if (path === '/api/v1/auth/microsoft/start') {
      if (site.start === 'page') return page(answer, 'Going', `<script>location.replace("${MICROSOFT}")</script>`);
      return answer.writeHead(302, { location: site.start }).end();
   }
   if (path === '/api/v1/auth/microsoft/callback') return signedIn(answer, `/flowie${url.searchParams.get('next')}`);
   if (path === '/auth/login') return page(answer, 'Log in', `<a id="microsoft" href="/flowie/api/v1/auth/microsoft/start?next=${encodeURIComponent(url.searchParams.get('next') ?? '/')}">Continue with Microsoft</a>`);
   if (!cookie) return answer.writeHead(307, { location: `/flowie/auth/login?next=${encodeURIComponent(path + url.search)}` }).end();
   if (path === '/') return page(answer, 'Flowie', `<script>history.replaceState(0, "", "/flowie/${site.root ?? `${site.team}/inbox`}")</script>`);
   // The web asks about a workspace the person is not in, and shows nothing more. VI: Web hỏi về workspace mà người dùng không ở trong, rồi không hiện gì thêm.
   if (path.endsWith('/chat') && !path.startsWith(`/${site.team}/`)) return page(answer, 'Chat · Flowie', `<script>void fetch("/flowie/api/v1/workspaces/resolve?key=${site.key ?? path.split('/')[1]}")</script>`);
   // As the web decides it: the account's own switch first, then the right to notify. VI: Như web quyết định: công tắc của tài khoản trước, rồi tới quyền thông báo.
   if (/^\/team-[ab]\/chat/.test(path)) return page(answer, `(${site.unread}) Chat · Flowie`, `<h1>Chat</h1>
      <a id="task" href="/flowie/team-a/issue/A-1">A-1</a> <a id="blank" target="_blank" href="/flowie/team-a/issue/A-2">A-2</a>
      <a id="site" href="https://example.com/x">site</a> <a id="beside" href="/other/page">beside</a>
      <script>window.shown = []; window.message = () => ${site.account} && Notification.permission === 'granted' && shown.push('Lan')</script>`);
   return page(answer, 'Flowie');
});

// Every way out of this computer: it writes down who is asked for and refuses. VI: Mọi đường ra khỏi máy này: ghi lại nơi được hỏi rồi từ chối.
const left = [];
const wall = createServer((request, answer) => (left.push(request.url), answer.writeHead(502).end())).on('connect', (request, socket) => (left.push(request.url), socket.end('HTTP/1.1 502 Refused\r\n\r\n')));

let work, pane, SERVER;
const opened = () => work.app.evaluate(() => globalThis.outside ?? []);
const guest = (code) =>
   work.app.evaluate(({ webContents, session }, code) => webContents.getAllWebContents().find((one) => one.session === session.fromPartition('persist:flowie-people'))?.executeJavaScript(code, true), code);
const guests = () => work.app.evaluate(({ webContents, session }) => webContents.getAllWebContents().filter((one) => one.session === session.fromPartition('persist:flowie-people')).length);
const cookies = () => work.app.evaluate(async ({ session }) => (await session.fromPartition('persist:flowie-people').cookies.get({})).map(({ name }) => name).sort());
const stage = (name) => pane.locator(`[data-people="${name}"]`).waitFor({ state: 'attached' });
const chatButton = () => pane.getByRole('button', { name: /^Chat(,|$)/ });
const badge = (count) => pane.getByRole('button', { name: `Chat, ${count} unread`, exact: true }).waitFor();
const settled = () => new Promise((done) => setTimeout(done, 700));
// Links that would leave the app are written down, and Microsoft's host answers from here. VI: Link rời khỏi app được ghi lại, và host của Microsoft được trả lời từ đây.
const stand = async () => {
   pane = work.pane;
   await work.app.evaluate(async ({ shell, session }, port) => {
      await session.fromPartition('persist:flowie-people').setProxy({ proxyRules: `http://127.0.0.1:${port}` });
      globalThis.outside = [];
      shell.openExternal = async (url) => void globalThis.outside.push(url);
      session.fromPartition('persist:flowie-people').protocol.handle('https', () =>
         new Response('<!doctype html><title>Sign in</title><a id="back">Sign in</a>', { headers: { 'content-type': 'text/html' } })
      );
   }, wall.address().port);
};
const signIn = async () => {
   await chatButton().click();
   await pane.getByLabel('Server', { exact: true }).fill(SERVER);
   await pane.getByRole('button', { name: 'Sign in', exact: true }).click();
   await stage('page');
   await until('the sign-in page', () => guest('!!document.querySelector("#microsoft")'));
};

before(async () => {
   for (const one of [web, wall]) await new Promise((done) => one.listen(0, '127.0.0.1', done));
   SERVER = `http://127.0.0.1:${web.address().port}/flowie`;
   work = await openWorkspaceApp({
      // A computer without a microphone, as those of the CI, would refuse for that reason and prove nothing about the right. VI: Máy không có micro, như máy của CI, sẽ từ chối vì lý do đó và không chứng minh được gì về quyền.
      args: ['--use-fake-device-for-media-stream'],
      env: { FLOWIE_PEOPLE_RETRY_MS: '1000' },
      // An address kept from before, signed out. VI: Địa chỉ còn lưu từ trước, đã đăng xuất.
      settings: { people: { address: SERVER } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
   });
   await stand();
});
after(async () => {
   await work?.end();
   for (const one of [web, wall]) one.closeAllConnections(), one.close();
});

test('signed out, nothing is connected, even with Chat in front, and a wrong address is told where it was typed', async () => {
   await chatButton().click();
   const address = pane.getByLabel('Server', { exact: true });
   assert.equal(await address.inputValue(), SERVER, 'the address is still there');
   await settled();
   assert.equal(await guests(), 0);
   assert.deepEqual(asked, []);
   await work.app.evaluate(async ({ session }, url) => (await session.fromPartition('persist:flowie-people').fetch(url).catch(() => undefined))?.status, SERVER);
   assert.deepEqual(asked, [], 'the partition itself refuses');
   for (const [typed, words] of [['http://server.example/flowie', 'Only HTTPS'], ['not an address', 'not valid'], [SERVER.replace('/flowie', '/other'), 'not a Flowie server'], ['http://127.0.0.1:9/flowie', 'cannot be reached']]) {
      site.away = typed.endsWith('/other');
      await address.fill(typed);
      await pane.getByRole('button', { name: 'Sign in', exact: true }).click();
      await pane.getByRole('alert').filter({ hasText: words }).waitFor();
   }
   site.away = false;
   assert.equal(await guests(), 0);
   asked.length = 0;
});

test('a sign-in that leads to a host outside the list stops and names it', async () => {
   site.start = 'https://sts.company.example/adfs';
   await signIn();
   await guest('document.querySelector("#microsoft").click()');
   await stage('stopped');
   await pane.getByText('sts.company.example').waitFor();
   assert.deepEqual(await opened(), [], 'nothing opens by itself');
   assert.deepEqual(left, [], 'nothing was asked of it');
   // Microsoft's own host is let through from the same redirect, as far as the wall. VI: Từ cùng kiểu chuyển hướng đó, host của Microsoft được cho đi, tới bức tường thì dừng.
   site.start = MICROSOFT;
   await pane.getByRole('button', { name: 'Try again' }).click();
   await until('the sign-in page', () => guest('!!document.querySelector("#microsoft")'));
   await guest('document.querySelector("#microsoft").click()');
   await stage('failed');
   assert.deepEqual([...new Set(left)], ['login.microsoftonline.com:443']);
   site.start = 'page';
});

test('a Microsoft sign-in goes there and back inside Chat, and lands in the chat of the person’s workspace', async () => {
   // The stand-in is asked again by itself. VI: Bản giả được tự hỏi lại.
   await until('the sign-in page', () => guest('!!document.querySelector("#microsoft")'));
   await guest('document.querySelector("#microsoft").click()');
   await until('Microsoft’s page', () => guest('location.host === "login.microsoftonline.com"'));
   assert.equal(await guest('Notification.permission'), 'denied', 'rights are for the server alone');
   await guest(`location.href = ${JSON.stringify(`${SERVER}/api/v1/auth/microsoft/callback?next=/`)}`);
   await stage('open');
   await until('the chat', () => guest('location.pathname + location.search === "/flowie/team-a/chat?embed=1"'));
   await badge(3);
   assert.deepEqual(await cookies(), ['flowie_access', 'flowie_refresh']);
});

test('the page is shut in: no way to the app, no rights, and what leads out opens in the browser', async () => {
   assert.deepEqual(await guest('[typeof require, typeof process, typeof module, typeof ipcRenderer, typeof opener]'), ['undefined', 'undefined', 'undefined', 'undefined', 'object']);
   assert.deepEqual(
      await guest(`Promise.all([
         ...['microphone', 'camera'].map((name) => navigator.permissions.query({ name }).then(({ state }) => state)),
         ...[{ audio: true }, { video: true }].map((wanted) => navigator.mediaDevices.getUserMedia(wanted).then(() => 'given', (error) => error.name)),
         navigator.clipboard.readText().then(() => 'read', (error) => error.name),
         new Promise((done) => navigator.geolocation.getCurrentPosition(() => done('place'), (error) => done(error.code))),
         fetch('https://example.com/').then(() => 'asked', () => 'refused'),
      ])`),
      ['denied', 'denied', 'NotAllowedError', 'NotAllowedError', 'NotAllowedError', 1, 'refused']
   );
   for (const id of ['task', 'blank', 'site', 'beside']) await guest(`document.querySelector("#${id}").click()`);
   await guest('window.open("file:///etc/passwd"); window.open("vscode://file/x")');
   const origin = new URL(SERVER).origin;
   await until('the browser gets them', async () => (await opened()).length >= 4).catch(async (cause) => assert.fail(`${cause.message}: ${await opened()}`));
   await settled();
   assert.deepEqual((await opened()).sort(), [`${origin}/flowie/team-a/issue/A-1`, `${origin}/flowie/team-a/issue/A-2`, 'https://example.com/x', `${origin}/other/page`].sort());
   assert.equal(await guest('location.pathname'), '/flowie/team-a/chat', 'the chat stays');
   assert.equal(await guests(), 1, 'no window was made');
});

test('it may notify by the switch in Settings and in no quiet hours, and by the account’s own switch on the web', async () => {
   const told = () => guest('message(), shown.splice(0).length');
   assert.equal(await told(), 1);
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.getByRole('button', { name: 'Notifications' }).first().click();
   const own = pane.getByRole('switch', { name: 'A message in Chat' });
   await own.click();
   await until('off', async () => (await told()) === 0);
   await own.click();
   await until('on again', async () => (await told()) === 1);
   await pane.getByLabel('From').fill('00:00');
   await pane.getByLabel('To', { exact: true }).fill('23:59');
   await until('quiet', async () => (await told()) === 0);
   await pane.getByLabel('To', { exact: true }).fill('');
   await until('loud', async () => (await told()) === 1);
   // A press on one opens its message, from any view. VI: Bấm vào thông báo thì mở đúng tin, từ màn nào cũng vậy.
   await guest('location.assign("/flowie/team-a/chat/c1?message=m1")');
   await until('the message', () => guest('location.search === "?message=m1"'));
   await pane.locator('[data-people="open"]').waitFor({ state: 'visible' });
   site.account = false;
   await guest('location.reload()');
   await until('the page is new', () => guest('window.shown?.length === 0 && document.readyState === "complete"'));
   assert.equal(await told(), 0, 'the web asks the account first');
   site.account = true;
});

test('a server that is away is told, and the chat comes back by itself', async () => {
   site.away = true;
   await guest('location.reload()');
   await stage('failed');
   await pane.getByRole('button', { name: /^Chat$/ }).waitFor();
   site.away = false;
   await stage('open');
   await badge(3);
});

test('after the app opens again the number is there before Chat is, with no new sign-in', async () => {
   site.unread = 5;
   await work.reopen(() => void (asked.length = 0));
   await stand();
   await badge(5);
   assert.equal(await pane.locator('[data-people]').isVisible(), false);
   assert.equal(asked.some((line) => /auth\/(login|microsoft)/.test(line)), false, asked.join('\n'));
});

test('someone taken out of the workspace Chat was in is brought to the one they still have', async () => {
   const at = (path) => until(path, () => guest(`location.pathname + location.search === "/flowie${path}"`));
   const fronts = () => asked.filter((line) => line === 'GET /flowie/').length;
   const taken = async () => {
      asked.length = 0;
      await guest('location.reload()');
   };
   site.team = 'team-b';
   // The same answer about another workspace changes nothing. VI: Cùng câu trả lời đó về workspace khác thì không đổi gì.
   site.key = 'team-c';
   await taken();
   await until('the question', () => asked.some((line) => line.endsWith('resolve?key=team-c')));
   await settled();
   assert.equal(fronts(), 0);
   site.key = undefined;
   // Led back to the refused one, or left with none, it stops where the server leads. VI: Bị dẫn về chính nơi bị từ chối, hoặc không còn workspace nào, thì dừng ở nơi máy chủ dẫn tới.
   for (const root of ['team-a/inbox', 'invitations']) {
      site.root = root;
      await taken();
      await at(`/${root}`);
      await stage('page');
      await settled();
      assert.equal(fronts(), 1, `${root}: asked once, not over and over`);
      site.team = 'team-a';
      await guest('location.href = "/flowie/team-a/chat?embed=1"');
      await stage('open');
      site.team = 'team-b';
   }
   site.root = undefined;
   await taken();
   await at('/team-b/chat?embed=1');
   await badge(5);
});

test('a sign-out ends the session, forgets it on this computer and asks the server nothing more', async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   asked.length = 0;
   await pane.getByRole('menuitem', { name: 'Sign out of Chat' }).click();
   await until('no page', async () => (await guests()) === 0);
   await until('no cookies', async () => (await cookies()).length === 0);
   assert.deepEqual(asked, ['POST /flowie/api/v1/auth/logout']);
   assert.equal(site.revoked, 1, 'the server was given the session to end');
   await pane.getByRole('button', { name: /^Chat$/ }).waitFor();
   await settled();
   asked.length = 0;
   await work.reopen();
   await stand();
   await settled();
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   assert.equal(await pane.getByRole('menuitem', { name: 'Sign out of Chat' }).count(), 0);
   await pane.keyboard.press('Escape');
   assert.deepEqual(asked, []);
   assert.equal(await guests(), 0);
});

test('a session the server ended goes back to the sign-in and leaves nothing behind', async () => {
   await signIn();
   await guest('document.querySelector("#microsoft").click()');
   await until('Microsoft’s page', () => guest('location.host === "login.microsoftonline.com"'));
   await guest(`location.href = ${JSON.stringify(`${SERVER}/api/v1/auth/microsoft/callback?next=/`)}`);
   await stage('open');
   site.ended = true;
   await guest('void fetch("/flowie/api/v1/auth/refresh", { method: "POST" })');
   await stage('off');
   await pane.getByText('Your session has ended.').waitFor();
   await until('no cookies', async () => (await cookies()).length === 0);
   assert.equal(await guests(), 0);
});

test('nothing in all of this left the computer', () => {
   assert.deepEqual([...new Set(left)], ['login.microsoftonline.com:443'], 'only the host the wall refused for Microsoft was asked for');
});

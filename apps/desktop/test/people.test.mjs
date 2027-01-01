// Chat between people in the real app (DTD-2419), against a stand-in for a Flowie server: nothing is asked before a sign-in or after a sign-out;
// the sign-in window; reading, sending and being told; a session that runs out, is renewed, or ends; a line that breaks. A real server, a real
// Microsoft account, https and macOS are for a person to try.
// VI: Chat giữa người với người trong app thật (DTD-2419), với bản giả của máy chủ Flowie: không hỏi gì trước khi đăng nhập hay sau khi đăng xuất; cửa
// VI: sổ đăng nhập; đọc, gửi và được báo; phiên hết hạn, được làm mới, hoặc kết thúc; đường truyền đứt. Máy chủ thật, tài khoản Microsoft thật, https
// VI: và macOS để người dùng thử.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { fakePeople, keptByPages } from './fixtures/fake-people.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

// Every way out of this computer: it writes down who is asked for and refuses. VI: Mọi đường ra khỏi máy này: ghi lại nơi được hỏi rồi từ chối.
const left = [];
const wall = createServer((request, answer) => (left.push(request.url), answer.writeHead(502).end())).on('connect', (request, socket) => (left.push(request.url), socket.end('HTTP/1.1 502 Refused\r\n\r\n')));

let work, pane, fake;
const PARTITION = 'persist:flowie-people';
const settled = (ms = 700) => new Promise((done) => setTimeout(done, ms));
const opened = () => work.app.evaluate(() => globalThis.outside ?? []);
const cookies = () => work.app.evaluate(async ({ session }, name) => (await session.fromPartition(name).cookies.get({})).map(({ name }) => name).sort(), PARTITION);
// The sign-in window, and code run in its page. VI: Cửa sổ đăng nhập, và mã chạy trong trang của nó.
const inWindow = (code) => work.app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript(code, true), code);
const windows = () => work.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((one) => one.getTitle()));
const page = () => pane.locator('[data-people]');
const stage = (name) => pane.locator(`[data-people="${name}"]`).waitFor();
// The last one: a tile whose conversation is not known yet has a row named Chat above it. VI: Nút cuối: ô chưa biết cuộc trò chuyện của mình có dòng tên Chat nằm phía trên.
const chatButton = () => pane.locator('[data-desk-list]').getByRole('button', { name: /^Chat(,|$)/ }).last();
const badge = (count) => pane.locator('[data-desk-list]').getByRole('button', { name: count ? `Chat, ${count} unread` : 'Chat', exact: true }).last().waitFor();
const row = (id) => pane.locator(`[data-conversation="${id}"]`);
const box = () => page().getByRole('textbox', { name: /^Message / });
const words = (text) => page().locator('[data-people-stream]').getByText(text, { exact: true });
const online = () => until('a socket', () => fake.sockets.size === 1);
const count = (line) => fake.asked.filter((one) => one === line).length;
const stand = async () => {
   pane = work.pane;
   await work.app.evaluate(async ({ shell, session }, { port, name }) => {
      await session.fromPartition(name).setProxy({ proxyRules: `http://127.0.0.1:${port}` });
      globalThis.outside = [];
      shell.openExternal = async (url) => void globalThis.outside.push(url);
   }, { port: wall.address().port, name: PARTITION });
};
const toChat = async () => {
   await chatButton().click();
   await page().waitFor();
};
const askSignIn = async () => {
   await toChat();
   await page().getByLabel('Server', { exact: true }).fill(fake.url);
   await page().getByRole('button', { name: 'Sign in', exact: true }).click();
   await stage('signing');
   await until('the sign-in page', () => inWindow('!!document.querySelector("#microsoft")').catch(() => false));
};
const signIn = async (account = 'me') => {
   fake.site.account = account;
   await askSignIn();
   await inWindow('document.querySelector("#microsoft").click()').catch(() => {});
   await stage('open');
   await online();
};
const menu = async (name) => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.getByRole('menuitem', { name, exact: true }).click();
};

let log;
before(async () => {
   fake = await fakePeople();
   await new Promise((done) => wall.listen(0, '127.0.0.1', done));
   log = join(process.env.RUNNER_TEMP ?? process.env.TEMP ?? '/tmp', `people-notices-${process.pid}.log`);
   work = await openWorkspaceApp({
      env: { FLOWIE_PEOPLE_RETRY_MS: '300', FLOWIE_PEOPLE_BEAT_MS: '1000', FLOWIE_NOTIFY_LOG: log },
      settings: { people: { address: fake.url } },
      make: async (_repository, git) => void git('commit', '-q', '--allow-empty', '-m', 'first version'),
   });
   await stand();
   for (let n = 1; n <= 70; n++) fake.say('direct', n % 3 ? 'binh' : 'me', `line ${n}`, { createdAt: '2026-12-01T08:00:00' });
   fake.conversations.get('direct').read.me = 70;
   fake.say('group', 'chi', 'Ready when you are');
});
after(async () => {
   await work?.end();
   fake.close();
   wall.closeAllConnections();
   wall.close();
   rmSync(log, { force: true });
});

// A test that fails halfway must not take the next ones along. VI: Bài hỏng giữa chừng không được kéo các bài sau hỏng theo.
afterEach(() => (fake.site.lose = fake.site.newer = undefined));

test('signed out, nothing is connected, and a wrong address is told where it was typed', async () => {
   await chatButton().click();
   const address = page().getByLabel('Server', { exact: true });
   assert.equal(await address.inputValue(), fake.url, 'the address is still there');
   await settled();
   await work.app.evaluate(async ({ session }, { url, name }) => void (await session.fromPartition(name).fetch(url).catch(() => undefined)), { url: fake.url, name: PARTITION });
   assert.deepEqual(fake.asked, [], 'the partition itself refuses');
   for (const [typed, said] of [['http://server.example/flowie', 'Only HTTPS'], ['not an address', 'not valid'], ['http://127.0.0.1:9/flowie', 'cannot be reached']]) {
      await address.fill(typed);
      await page().getByRole('button', { name: 'Sign in', exact: true }).click();
      await pane.getByRole('alert').filter({ hasText: said }).waitFor();
   }
   assert.deepEqual(await windows(), []);
});

test('the sign-in window names its host, has no way to the app, and leaves nothing when it is closed', async () => {
   await askSignIn();
   const host = new URL(fake.url).host;
   assert.deepEqual(await windows(), [`${host} · Sign in to Flowie`], 'not the title the page gives itself');
   assert.deepEqual(await inWindow('[typeof require, typeof process, typeof ipcRenderer]'), ['undefined', 'undefined', 'undefined']);
   assert.equal(await inWindow('Notification.permission'), 'denied');
   for (const id of ['blank', 'site', 'direct']) await inWindow(`document.querySelector("#${id}").click()`);
   await until('the browser gets them', async () => (await opened()).length === 3);
   assert.deepEqual((await opened()).sort(), ['https://example.com/x', 'https://example.com/y', 'https://login.microsoftonline.com/x']);
   // No page of Flowie opens here; without a session it is the sign-in again. VI: Không trang nào của Flowie mở ở đây; chưa có phiên thì lại là trang đăng nhập.
   await inWindow('document.querySelector("#inside").click()');
   await until('the sign-in again', () => inWindow('location.pathname === "/flowie/auth/login" && !!document.querySelector("#microsoft")').catch(() => false));
   assert.equal(count('GET /team/inbox'), 0);
   assert.equal((await windows()).length, 1);
   await page().getByRole('button', { name: 'Cancel' }).click();
   await stage('off');
   assert.deepEqual(await windows(), []);
   assert.deepEqual(await cookies(), []);
   fake.asked.length = 0;
   await settled();
   assert.deepEqual(fake.asked, []);
});

test('a sign-in that leads to a host outside the list stops and names it; Microsoft’s own is let through', async () => {
   fake.site.start = 'https://sts.company.example/adfs';
   await askSignIn();
   await inWindow('document.querySelector("#microsoft").click()').catch(() => {});
   await stage('stopped');
   await page().getByText('sts.company.example').waitFor();
   assert.deepEqual(left, [], 'nothing was asked of it');
   await page().getByRole('button', { name: 'Back' }).click();
   fake.site.start = 'https://login.microsoftonline.com/tenant';
   await askSignIn();
   await inWindow('document.querySelector("#microsoft").click()').catch(() => {});
   await stage('off');
   await page().getByRole('alert').filter({ hasText: 'did not load' }).waitFor();
   assert.deepEqual([...new Set(left)], ['login.microsoftonline.com:443']);
   fake.site.start = undefined;
});

test('signed in, the window is gone before a page of Flowie opens, and the conversations are in the list', async () => {
   fake.asked.length = 0;
   await signIn();
   assert.deepEqual(await windows(), []);
   assert.equal(count('GET /'), 0, 'the page behind the sign-in was never opened');
   assert.deepEqual(await cookies(), ['flowie_access', 'flowie_refresh']);
   await badge(1);
   await row('group').getByText('Chi: Ready when you are').waitFor();
   await pane.locator('[data-people-list]').getByRole('button', { name: 'Unread 1' }).click();
   await until('one row', async () => (await pane.locator('[data-conversation]').count()) === 1);
   await pane.locator('[data-people-list]').getByRole('button', { name: 'All' }).click();
   // Marks and case do not count. VI: Không phân biệt dấu và hoa thường.
   await pane.locator('[data-people-list]').getByRole('textbox').fill('tran');
   const list = pane.locator('[data-people-list]');
   await list.locator('[data-found-person="binh"]').waitFor();
   assert.deepEqual(await pane.locator('[data-conversation]').evaluateAll((all) => all.map((one) => one.dataset.conversation)), ['group'], 'the person is under People only');
   await pane.locator('[data-people-list]').getByRole('button', { name: 'Clear' }).click();
});

test('the interface has no way to the session: no cookie, no page on it, no address to ask', async () => {
   const before = await work.app.evaluate(({ webContents }) => webContents.getAllWebContents().length);
   const said = await pane.evaluate(async (partition) => {
      const page = document.createElement('webview');
      page.partition = partition;
      page.src = `about:blank#${crypto.randomUUID()}`;
      document.body.append(page);
      await new Promise((done) => setTimeout(done, 500));
      page.remove();
      const { ipcRenderer } = require('electron');
      const ask = (channel, ...given) => ipcRenderer.invoke(channel, ...given).then((answer) => JSON.stringify(answer), (error) => String(error));
      return Promise.all([ask('ai:people:state'), ask('ai:people:do', 'get', '/users/me'), ask('ai:people:do', 'conversation', '../../users/me'), ask('ai:people:do', 'constructor'), ask('ai:people:do', 'upload', 'group', { name: 'x', path: '/etc/hosts' }), ask('ai:people:do', 'save', '../../users/me')]);
   }, PARTITION).catch((error) => [String(error)]);
   assert.equal(await work.app.evaluate(({ webContents }) => webContents.getAllWebContents().length), before);
   assert.ok(!/flowie_|@example/.test(said.join()), said.join('\n'));
   assert.equal(count('GET /api/v1/users/me'), 1, 'nothing but the app’s own question');
   assert.ok(!fake.asked.some((line) => /files|attachments/.test(line)), 'no file is read for a path, and none is fetched by one');
});

test('a conversation opens at its end, loads older ones above, and is read only while it is in sight', async () => {
   await row('direct').click();
   await words('line 70').waitFor();
   assert.equal(await words('line 1').count(), 0);
   await until('all of it', async () => {
      await page().locator('[data-people-stream]').evaluate((one) => one.scrollTo({ top: 0, behavior: 'instant' }));
      return (await words('line 1').count()) === 1;
   });
   assert.equal(fake.conversations.get('group').read.me, 0);
   await pane.bringToFront();
   await row('group').click();
   await page().getByText('New messages').waitFor();
   if (await pane.evaluate(() => document.hasFocus())) {
      await until('read', () => fake.conversations.get('group').read.me === 1);
      await badge(0);
   }
});

test('older messages come until the room is full, one that failed is said and asked for again, and none are left out', async () => {
   const stream = page().locator('[data-people-stream]');
   const top = () => stream.evaluate((one) => one.scrollTo({ top: 0, behavior: 'instant' }));
   const older = () => count('GET /api/v1/chat/conversations/old/messages');
   fake.add('old', 'direct', ['me', 'chi']);
   for (let n = 1; n <= 400; n++) fake.say('old', 'chi', `old ${n}`, { createdAt: '2026-11-01T08:00:00' });
   fake.conversations.get('old').read.me = 400;
   fake.send({ type: 'again' });

   // Pages lower than the room: nothing can be scrolled, and the rest comes by itself. VI: Trang thấp hơn khung: không cuộn được gì, và phần còn lại tự tới.
   fake.site.page = 4;
   await row('old').click();
   await words('old 400').waitFor();
   await until('the room is full', () => stream.evaluate((one) => one.scrollHeight > one.clientHeight + 300));
   await settled();
   const asked = older();
   await settled();
   assert.equal(older(), asked, 'and no more than that');

   // A page that fails at the top. VI: Trang bị lỗi khi đang ở đầu.
   fake.site.page = 50;
   fake.site.older = 'fail';
   await top();
   await page().getByRole('alert').getByText('Older messages could not be loaded.').waitFor();
   const failed = older();
   await settled(1500);
   assert.equal(older(), failed, 'it is not asked again by itself');
   fake.site.older = undefined;
   await page().getByRole('button', { name: 'Try again', exact: true }).click();
   await until('the page that failed', () => older() > failed);
   await page().getByRole('alert').waitFor({ state: 'detached' });

   // Opened elsewhere while an older page is on its way: that page belongs to what is gone. VI: Mở ở chỗ khác khi trang cũ còn trên đường: trang đó thuộc về phần đã bỏ đi.
   let go;
   fake.site.older = new Promise((done) => (go = done));
   await until('asked for one more', async () => (await top(), older() > failed + 1));
   fake.site.older = undefined;
   await page().getByRole('button', { name: 'Search in this chat' }).click();
   await page().getByRole('textbox', { name: 'Search in this chat' }).fill('old 90');
   await words('old 90').waitFor();
   go();
   await settled();
   const shown = async () => (await stream.locator('[data-message]').evaluateAll((all) => all.map((one) => Number(one.dataset.message.split('-m')[1]))));
   const whole = async () => {
      const now = await shown();
      assert.deepEqual(now, now.map((_, at) => now[0] + at), 'no message is left out between two');
   };
   await whole();
   await until('the first of all', async () => (await top(), (await words('old 1').count()) === 1));

   // The same with a new message that is being read. VI: Với một tin mới đang được đọc về cũng vậy.
   await page().getByRole('button', { name: 'Go to the latest message' }).click();
   await words('old 400').waitFor();
   await settled();
   fake.site.newer = new Promise((done) => (go = done));
   const before = older();
   fake.say('old', 'chi', 'old 401');
   await until('the new one is asked for', () => older() > before);
   fake.site.newer = undefined;
   await page().getByRole('textbox', { name: 'Search in this chat' }).fill('old 50');
   await words('old 50').waitFor();
   go();
   await settled();
   await whole();
   await page().getByRole('button', { name: 'Close search' }).click();
   fake.conversations.delete('old');
   fake.send({ type: 'again' });
});

test('messages that could not be read before one’s own was sent are not passed over', async () => {
   fake.add('gap', 'direct', ['me', 'chi']);
   for (let n = 1; n <= 60; n++) fake.say('gap', 'chi', `gap ${n}`, { createdAt: '2026-11-01T08:00:00' });
   fake.conversations.get('gap').read.me = 60;
   fake.send({ type: 'again' });
   await row('gap').click();
   await words('gap 60').waitFor();
   fake.site.newer = 'fail';
   for (const n of [61, 62]) fake.say('gap', 'chi', `gap ${n}`);
   await settled();
   await box().fill('gap 63');
   await box().press('Enter');
   await words('gap 63').waitFor();
   await until('confirmed', async () => (await page().locator('[data-unsent]').count()) === 0);
   await settled();
   fake.site.newer = undefined;
   const shown = await page().locator('[data-people-stream] [data-message]').evaluateAll((all) => all.map((one) => Number(one.dataset.message.split('-m')[1])));
   assert.deepEqual(shown, shown.map((_, at) => shown[0] + at), 'no message is left out between two');
   assert.equal(shown.at(-1), 63);
});

// Another conversation is opened, and this one again. VI: Mở một cuộc khác, rồi mở lại cuộc này.
const awayFromGap = async () => {
   await row('group').click();
   await words('gap 63').waitFor({ state: 'detached' });
};
const gapAgain = async () => {
   await row('gap').click();
   await words('gap 63').waitFor();
   await settled();
};

test('a conversation left at a message that was looked for begins at its end again', async () => {
   const below = () => page().locator('[data-people-stream]').evaluate((one) => one.scrollHeight - one.scrollTop - one.clientHeight);
   await pane.bringToFront();
   await awayFromGap();
   await gapAgain();
   // Left at a message that was looked for. VI: Rời đi khi đang ở một tin đã tìm.
   await page().getByRole('button', { name: 'Search in this chat' }).click();
   await page().getByRole('textbox', { name: 'Search in this chat' }).fill('gap 30');
   await until('led there', async () => (await below()) > 300);
   await page().getByRole('button', { name: 'Close search' }).click();
   await settled();
   const place = await below();
   await row('gap').click();
   await settled();
   assert.equal(await below(), place, 'the one that is open does not move when it is chosen once more');
   await awayFromGap();
   await gapAgain();
   assert.ok((await below()) < 80, `it is at its end: ${await below()}`);
});

test('what comes while another conversation is open stands under the line, and only until it is read', async (t) => {
   t.after(async () => {
      await row('group').click();
      fake.conversations.delete('gap');
      fake.send({ type: 'again' });
   });
   // The message the line stands over. VI: Tin nằm dưới vạch.
   const line = () => page().locator('[data-message]:has([data-new-messages])').evaluateAll((all) => all.map((one) => one.dataset.message));
   await pane.bringToFront();
   await awayFromGap();
   for (const n of [64, 65]) fake.say('gap', 'chi', `gap ${n}`);
   await settled();
   await gapAgain();
   assert.deepEqual(await line(), ['gap-m64']);
   await until('read', () => fake.conversations.get('gap').read.me === 65);
   await awayFromGap();
   await gapAgain();
   assert.deepEqual(await line(), [], 'no line over what was read');
});

test('a message is drawn as text, and a link opens in the browser', async () => {
   await row('group').click();
   fake.say('group', 'chi', '<img src=x onerror="window.broken=1"> **now** `npm test` @Lê An http://localhost:9/doc. javascript:alert(1)');
   const said = page().locator('[data-message="group-m2"]');
   await said.getByText('<img src=x').waitFor();
   assert.equal(await said.locator('img').count(), 0);
   assert.equal(await pane.evaluate(() => window.broken), undefined);
   assert.deepEqual(await said.locator('a').evaluateAll((all) => all.map((one) => one.textContent)), ['http://localhost:9/doc']);
   assert.equal(await said.locator('strong').innerText(), 'now');
   assert.equal(await said.locator('code').innerText(), 'npm test');
   await said.locator('a').click();
   await until('the browser', async () => (await opened()).includes('http://localhost:9/doc'));
});

test('a message is sent once, seen by the other, and typing is shown for a while', async () => {
   await row('direct').click();
   await box().fill('hello **there**');
   await box().press('Enter');
   await until('it is there', () => fake.conversations.get('direct').messages.at(-1).content === 'hello **there**');
   assert.equal(count('POST /api/v1/chat/conversations/direct/messages'), 1);
   assert.equal(await box().inputValue(), '');
   assert.equal(count('POST /api/v1/chat/conversations/direct/typing') >= 1, true);
   await until('it is confirmed', async () => (await page().locator('[data-unsent]').count()) === 0);
   assert.equal(await page().locator('[data-message="direct-m71"]').count(), 1);
   fake.send({ type: 'chat.typing', conversationId: 'direct', userId: 'binh' });
   await page().getByText('Trần Bình is typing…').waitFor();
   fake.send({ type: 'chat.read', conversationId: 'direct', userId: 'binh', seq: 71 });
   await page().locator('[data-people-seen]').waitFor();
   await until('typing stops', async () => (await page().getByText('is typing…').count()) === 0);
   // Two lines, not a send. VI: Hai dòng, không phải gửi.
   await box().fill('one');
   await box().press('Shift+Enter');
   assert.equal(await box().inputValue(), 'one\n');
   await box().fill('');
});

test('an answer that refuses a message is shown, and the person sends it again or takes it away', async () => {
   fake.site.refuse = 'Too long for this chat.';
   for (const text of ['first try', 'second try']) {
      await box().fill(text);
      await box().press('Enter');
   }
   const refused = page().locator('[data-unsent="refused"]');
   await until('both', async () => (await refused.count()) === 2);
   fake.site.refuse = undefined;
   await refused.first().getByRole('button', { name: 'Retry' }).click();
   await until('sent', () => fake.conversations.get('direct').messages.at(-1).content === 'first try');
   await refused.first().getByRole('button', { name: 'Delete' }).click();
   await until('gone', async () => (await page().locator('[data-unsent]').count()) === 0);
});

const sent = (id = 'group') => fake.conversations.get(id).messages.at(-1);
const bubble = (id) => page().locator(`[data-message="${id}"]`);
const act = async (id, name) => {
   await bubble(id).hover();
   await bubble(id).getByRole('button', { name, exact: true }).click();
};
const more = async (id, name) => {
   await act(id, 'More');
   await pane.getByRole('menuitem', { name, exact: true }).click();
};
const files = (state) => page().locator(`[data-people-file="${state}"]`);
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('a person picked after “@” is told, and only who was told has a colour', async () => {
   await row('group').click();
   await box().fill('');
   await box().pressSequentially('Xin @ch');
   const list = pane.getByRole('listbox', { name: 'Mention' });
   await list.getByRole('option', { name: 'Phạm Chi' }).waitFor();
   assert.equal(await list.getByRole('option').count(), 1);
   await box().press('Enter');
   assert.equal(await box().inputValue(), 'Xin @Phạm Chi ');
   await box().pressSequentially('va @');
   assert.deepEqual(await list.getByRole('option').allInnerTexts().then((all) => all.map((one) => one.split('\n').at(-1))), ['Trần Bình', 'Phạm Chi'], 'everyone but the person');
   // Sent away, the list stays away for this “@”. VI: Đã đóng thì danh sách không hiện lại cho dấu “@” này.
   await box().press('Escape');
   await list.waitFor({ state: 'detached' });
   await box().pressSequentially('Trần Bình');
   await box().press('Enter');
   await until('the message', () => sent().content === 'Xin @Phạm Chi va @Trần Bình');
   assert.deepEqual([...sent().mentionIds].sort(), ['binh', 'chi']);
   await bubble(sent().id).waitFor();
   assert.deepEqual(await bubble(sent().id).locator('[data-mention]').allInnerTexts(), ['@Phạm Chi', '@Trần Bình']);
   const plain = fake.say('group', 'chi', 'hỏi @Trần Bình xem');
   await bubble(plain.id).getByText('hỏi @Trần Bình xem', { exact: true }).waitFor();
   assert.equal(await bubble(plain.id).locator('[data-mention]').count(), 0, 'nobody was told of this one');
});

// A long conversation whose end was read, left at the message `at`, which quotes the message `to`. VI: Một cuộc trò chuyện dài đã đọc hết, đang dừng ở tin `at`, tin này trích dẫn tin `to`.
const counted = () => page().getByRole('button', { name: /^\d+ new messages?$/ }).innerText({ timeout: 1000 }).catch(() => 'no count');
const quoting = async (t, id, at, to) => {
   t.after(async () => {
      await row('group').click();
      await words('Ready when you are').waitFor();
      fake.conversations.delete(id);
      fake.send({ type: 'chat.conversation.changed', conversationId: 'group' });
      await row(id).waitFor({ state: 'detached' });
   });
   fake.add(id, 'direct', ['me', 'chi']);
   for (let n = 1; n <= 200; n++) fake.say(id, 'chi', `${id} ${n}`, { createdAt: '2026-11-01T08:00:00', ...(n === at && { replyTo: { id: `${id}-m${to}`, seq: to, authorId: 'chi', authorName: 'Phạm Chi', excerpt: `${id} ${to}`, filename: null, deleted: false } }) });
   fake.conversations.get(id).read.me = 200;
   fake.send({ type: 'chat.conversation.changed', conversationId: 'group' });
   await row(id).click();
   await words(`${id} 200`).waitFor();
   await words(`${id} ${at}`).scrollIntoViewIfNeeded();
   await settled();
   return async () => {
      await page().getByRole('button', { name: `Phạm Chi ${id} ${to}`, exact: true }).click();
      await bubble(`${id}-m${to}`).locator('.people-flash').waitFor();
      await settled();
   };
};

test('a quote that is pressed leaves the count of new messages alone', async (t) => {
   const press = await quoting(t, 'near', 170, 165);
   for (const n of [201, 202]) fake.say('near', 'chi', `near ${n}`);
   await until('two are counted', async () => (await counted()) === '2 new messages');
   await press();
   assert.equal(await counted(), '2 new messages');
   await page().getByRole('button', { name: '2 new messages' }).click();
   await until('read', () => fake.conversations.get('near').read.me === 202);
   assert.equal(await counted(), 'no count');
});

test('old messages that load below a quote are not counted as new', async (t) => {
   const press = await quoting(t, 'deep', 170, 20);
   await press();
   await page().locator('[data-people-stream]').evaluate((one) => one.scrollTo({ top: one.scrollHeight - one.clientHeight - 200, behavior: 'instant' }));
   await words('deep 60').waitFor({ state: 'attached' });
   await settled();
   assert.equal(await counted(), 'no count');
   await page().getByRole('button', { name: 'Go to the latest message' }).waitFor();
});

test('files are chosen, dropped or pasted, wait until they are up, and go with the message', async () => {
   const chooser = page().locator('[data-people-chooser]');
   let open;
   fake.site.gate = Object.assign(/files$/, { open: new Promise((done) => (open = done)) });
   await chooser.setInputFiles([{ name: 'báo cáo.txt', mimeType: 'text/plain', buffer: Buffer.from('xin chào') }]);
   await files('uploading').waitFor();
   assert.ok(await page().getByRole('button', { name: 'Send', exact: true }).isDisabled(), 'not before it is up');
   await box().press('Enter');
   fake.site.gate = undefined;
   open();
   await files('ready').waitFor();
   const give = (how) => box().evaluate((element, { how, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], `${how}.png`, { type: 'image/png' }));
      element.dispatchEvent(how === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
   }, { how, bytes: [...PIXEL] });
   await give('paste');
   await give('drop');
   await until('three files', async () => (await files('ready').count()) === 3);
   await page().getByRole('button', { name: 'Remove drop.png' }).click();
   await until('taken back', () => fake.files.size === 2);
   const before = sent().id;
   await page().getByRole('button', { name: 'Send', exact: true }).click();
   await until('the message', () => sent().id !== before);
   assert.deepEqual(sent().attachments.map(({ filename, mimeType }) => [filename, mimeType]), [['b_o_c_o.txt', 'text/plain'], ['paste.png', 'image/png']]);
   assert.equal(fake.files.get(sent().attachments[0].id).bytes.toString(), 'xin chào');
   const picture = bubble(sent().id).getByRole('button', { name: 'View picture paste.png' });
   await until('the picture', () => picture.locator('img').evaluate((one) => one.naturalWidth === 1).catch(() => false));
   await picture.click();
   await pane.getByRole('dialog').getByRole('img', { name: 'paste.png' }).waitFor();
   await pane.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
});

test('a file that is too large, or that the server refuses, is said and does not hold up the message', async () => {
   const chooser = page().locator('[data-people-chooser]');
   const posts = () => fake.asked.filter((line) => /^POST .*files$/.test(line)).length;
   const before = posts();
   await chooser.setInputFiles([{ name: 'large.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) }]);
   await pane.getByText('large.bin is over 10 MB.').waitFor();
   assert.equal(posts(), before);
   fake.site.refuse = 'Not this kind.';
   await chooser.setInputFiles([{ name: 'odd.bin', mimeType: 'application/octet-stream', buffer: Buffer.from('x') }]);
   await pane.getByText('odd.bin was not uploaded. Not this kind.').waitFor();
   fake.site.refuse = undefined;
   assert.equal(await page().locator('[data-people-file]').count(), 0);
});

test('a download goes where the person says, under a name that is only a name, and is not opened', async () => {
   const folder = mkdtempSync(join(tmpdir(), 'people-save-'));
   const file = { id: 'evil', filename: '../../Startup/run.bat', mimeType: 'application/octet-stream', size: 4 };
   fake.files.set('evil', { ...file, bytes: Buffer.from('echo') });
   const { id } = fake.say('group', 'chi', '', { attachments: [file] });
   await work.app.evaluate(({ dialog, shell }, folder) => {
      const { basename, join } = process.getBuiltinModule('node:path');
      globalThis.asked = [];
      globalThis.ran = [];
      dialog.showSaveDialog = async (_window, { defaultPath }) => (globalThis.asked.push(defaultPath), globalThis.asked.length === 1 ? { canceled: true, filePath: '' } : { canceled: false, filePath: join(folder, basename(defaultPath)) });
      shell.openPath = async (path) => (globalThis.ran.push(path), '');
   }, folder);
   const download = bubble(id).getByRole('button', { name: /^Download/ });
   const asked = () => work.app.evaluate(() => globalThis.asked);
   await download.click();
   await until('the question', async () => (await asked()).length === 1);
   assert.equal(join((await asked())[0], '..'), await work.app.evaluate(({ app }) => app.getPath('downloads')));
   await download.click();
   const saved = join(folder, 'run.bat');
   await until('the file', () => existsSync(saved) && readFileSync(saved, 'utf8') === 'echo');
   if (process.platform === 'win32') await until('the mark of a download', () => existsSync(`${saved}:Zone.Identifier`) && /ZoneId=3/.test(readFileSync(`${saved}:Zone.Identifier`, 'utf8')));
   assert.deepEqual(await work.app.evaluate(() => globalThis.ran), []);
   rmSync(folder, { recursive: true, force: true });
});

test('only one message at a time shows its buttons, and the keys can hold them', async () => {
   const [one, other] = ['Một', 'Hai'].map((words) => fake.say('group', 'chi', words).id);
   const shown = () => page().getByRole('toolbar').getByRole('button', { name: 'Reply', exact: true }).evaluateAll((all) => all.map((each) => each.closest('[data-message]').dataset.message));
   await act(one, 'React with 👍');
   assert.deepEqual(await shown(), [one]);
   await box().focus();
   assert.deepEqual(await shown(), [one], 'the mouse is still on it');
   await bubble(other).hover();
   await until('the other alone', async () => String(await shown()) === other);
   await box().hover();
   await until('none', async () => !(await shown()).length);
   await act(one, 'More');
   await pane.keyboard.press('Escape');
   await box().hover();
   assert.deepEqual(await shown(), [one], 'the keys are on it');
   await bubble(other).hover();
   await until('the mouse goes first', async () => String(await shown()) === other);
   await box().click();
});

test('a reaction whose answer is lost is read again, never sent twice', async () => {
   const { id } = fake.say('group', 'chi', 'Xong rồi');
   const toggles = () => fake.asked.filter((line) => line === `POST /api/v1/chat/messages/${id}/reactions/toggle`).length;
   fake.site.lose = /toggle$/;
   await act(id, 'React with 👍');
   const thumb = bubble(id).getByRole('button', { name: '👍 1' });
   await thumb.waitFor();
   fake.site.lose = undefined;
   assert.equal(toggles(), 1);
   assert.equal(await thumb.getAttribute('aria-pressed'), 'true');
   assert.equal(await thumb.getAttribute('title'), 'Lê An');
   await act(id, 'More reactions');
   await pane.getByRole('button', { name: 'React with 🚀' }).click();
   await bubble(id).getByRole('button', { name: '🚀 1' }).waitFor();
   await thumb.click();
   await thumb.waitFor({ state: 'detached' });
   assert.equal(toggles(), 3);
   // What was under the mouse is gone and a new message comes in its place: it has its buttons though the mouse never moved.
   // VI: Thứ ở dưới chuột đã mất và một tin mới tới đúng chỗ đó: nó có các nút dù chuột không hề di chuyển.
   const { id: next } = fake.say('group', 'binh', 'Tới dưới chuột');
   await bubble(next).getByRole('button', { name: 'Reply', exact: true }).waitFor();
});

test('a reply quotes, and the quote leads to its message; what a person wrote they change and delete', async () => {
   const { id: first } = fake.say('group', 'binh', 'Câu hỏi đầu');
   await act(first, 'Reply');
   await until('the keys in the box', () => box().evaluate((one) => one === document.activeElement));
   await page().getByText('Replying to').waitFor();
   await box().press('Escape');
   await page().getByText('Replying to').waitFor({ state: 'detached' });
   await act(first, 'Reply');
   await box().fill('Trả lời @Phạm Chi');
   await box().press('Enter');
   await until('the reply', () => sent().replyTo?.id === first);
   const { id } = sent();
   await bubble(id).getByText('Trả lời').waitFor();
   await bubble(id).getByRole('button', { name: 'Trần Bình Câu hỏi đầu' }).click();
   await page().locator(`[data-message="${first}"] .people-flash`).waitFor();

   await more(id, 'Edit');
   const edit = page().getByRole('textbox', { name: 'Edit message' });
   assert.equal(await edit.inputValue(), 'Trả lời @Phạm Chi');
   await edit.fill('Đã đổi');
   // Refused, the words stay in the box. VI: Bị từ chối thì chữ còn nguyên trong ô.
   fake.site.refuse = 'Not now.';
   await edit.press('Enter');
   await bubble(id).getByText('Not now.').waitFor();
   assert.equal(await edit.inputValue(), 'Đã đổi');
   fake.site.refuse = undefined;
   await edit.press('Enter');
   await bubble(id).getByText('edited').waitFor();
   assert.deepEqual([sent().content, sent().mentionIds], ['Đã đổi', []], 'who is no longer named is no longer told');

   await more(id, 'Delete…');
   await pane.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
   assert.equal(sent().deletedAt, null);
   await more(id, 'Delete…');
   await pane.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
   await bubble(id).getByText('Message deleted.').waitFor();
   await bubble(first).hover();
   await act(first, 'More');
   await pane.getByRole('menuitem').first().waitFor();
   assert.deepEqual(await pane.getByRole('menuitem').allInnerTexts(), ['Reply', 'Give to an agent…', 'Copy text', 'Copy link to message', 'Create task…'], 'nothing to change in the words of others');
   await pane.keyboard.press('Escape');
});

test('a task is found and linked, its card opens in the browser, and one out of reach shows its code only', async () => {
   await page().getByRole('button', { name: 'Link a task' }).click();
   const find = pane.getByRole('textbox', { name: 'Search tasks by code or title' });
   await find.fill('release');
   await pane.getByRole('button', { name: 'KV-1 Check the release' }).click();
   assert.equal(await box().inputValue(), 'KV-1 ');
   await box().pressSequentially('va KV-9');
   await box().press('Enter');
   await until('the message', () => sent().content === 'KV-1 va KV-9');
   const card = bubble(sent().id).locator('[data-task-card="KV-1"]');
   assert.match(await card.innerText(), /Check the release\s+Todo · Phạm Chi · Due 5\/1/);
   await bubble(sent().id).getByText('You cannot see this task').waitFor();
   await card.click();
   await until('the browser', async () => (await opened()).includes(`${fake.url}/w1/issue/KV-1`));
   await work.app.evaluate(({ clipboard }) => {
      globalThis.copied = [];
      clipboard.writeText = (text) => void globalThis.copied.push(text);
   });
   await more(sent().id, 'Copy link to message');
   await until('the link', async () => (await work.app.evaluate(() => globalThis.copied))[0] === `${fake.url}/w1/chat/group?message=${sent().id}`);
   await row('direct').click();
});

test('people, groups and messages are found, accents aside, and the message found is opened at its place', async () => {
   const search = pane.getByRole('textbox', { name: 'Search people, groups, messages' });
   await search.fill('tran');
   await pane.locator('[data-found-person="binh"]').waitFor();
   await search.fill('RELEASE room');
   await pane.locator('[data-people-list] [data-conversation="group"]').click();
   await page('group').waitFor();
   // Far above what is loaded. VI: Ở xa phía trên phần đã tải.
   await search.fill('line 5');
   const hit = pane.locator('[data-found-message="direct-m5"]');
   await hit.waitFor();
   assert.equal(await hit.locator('mark').innerText(), 'line 5');
   await hit.click();
   await page().locator('[data-message="direct-m5"] .people-flash').waitFor();
   await search.fill('không có gì như thế');
   await pane.getByText('Only your own chats are searched.').waitFor();
   await search.press('Escape');
   // While the people are on their way a direct chat waits too; when they cannot be loaded it is found all the same.
   // VI: Khi danh sách người chưa về thì chat riêng cũng chờ; khi không tải được danh sách thì vẫn tìm thấy chat đó.
   const list = pane.locator('[data-people-list]');
   let go;
   fake.site.gate = { test: (path) => path.endsWith('/users'), open: new Promise((done) => (go = done)) };
   fake.site.lose = /\/users$/;
   await search.fill('tran');
   await list.locator('[data-found-message]').first().waitFor();
   assert.deepEqual(await pane.locator('[data-conversation]').evaluateAll((all) => all.map((one) => one.dataset.conversation)), ['group'], 'no direct chat under Groups');
   go();
   await row('direct').waitFor();
   assert.match(await list.innerText(), /People\n[^]*Trần Bình[^]*\nGroups\n[^]*Release room/);
   fake.site.gate = fake.site.lose = undefined;
   await search.press('Escape');
   await row('group').waitFor();
});

test('inside a conversation the results are gone through one by one', async () => {
   await row('group').click();
   for (const n of [1, 2]) fake.say('group', 'chi', `Kiểm thử lần ${n}`);
   // On macOS Ctrl F edits text in any box, and ⌘F finds. VI: Trên macOS Ctrl F là phím soạn chữ, còn ⌘F mới là tìm.
   await pane.keyboard.press('ControlOrMeta+f');
   const find = page().getByRole('textbox', { name: 'Search in this chat' });
   await find.fill('kiem thu');
   await page().getByText('1/2', { exact: true }).waitFor();
   await find.press('Enter');
   await page().getByText('2/2', { exact: true }).waitFor();
   await page().locator('[data-message]', { hasText: 'Kiểm thử lần 1' }).locator('.people-flash').waitFor();
   const marked = () => pane.evaluate(() => [...(CSS.highlights.get('find') ?? [])].map(String));
   await until('the marks', async () => (await marked()).join() === 'Kiểm thử,Kiểm thử');
   await find.press('Escape');
   await find.waitFor({ state: 'detached' });
   assert.deepEqual(await marked(), []);
});

test('the details of a group: who is in it, its tasks and files, its name, notices and people', async () => {
   await page().getByRole('button', { name: 'Details', exact: true }).click();
   const details = pane.locator('[data-people-details]');
   const dialog = pane.getByRole('dialog');
   await details.getByText('Members · 3').waitFor();
   await details.getByRole('button', { name: /KV-1 Check the release/ }).waitFor();
   await details.getByRole('button', { name: /paste\.png/ }).click();
   await page().locator('.people-flash').getByRole('button', { name: 'View picture paste.png' }).waitFor();

   for (const name of ['Launch', 'Release room']) {
      await details.getByRole('button', { name: 'Rename' }).click();
      await dialog.getByRole('textbox', { name: 'Group name' }).fill(name);
      await dialog.getByRole('button', { name: 'Save' }).click();
      await row('group').getByText(name).waitFor();
   }
   await details.getByRole('button', { name: 'Mute', exact: true }).click();
   await details.getByRole('button', { name: 'Unmute', exact: true }).click();
   await details.getByRole('button', { name: 'Mute', exact: true }).waitFor();
   assert.equal(fake.conversations.get('group').muted, false);

   await details.getByRole('button', { name: 'Add', exact: true }).click();
   await dialog.getByText('New people can read every earlier message and file of the group.').waitFor();
   await dialog.getByRole('checkbox').first().waitFor();
   assert.deepEqual((await dialog.getByRole('checkbox').allInnerTexts()).map((one) => one.split('\n').at(-2)), ['Vũ Giang'], 'only who is not in it');
   await dialog.getByRole('checkbox').click();
   await dialog.getByRole('button', { name: 'Add to the group' }).click();
   await details.locator('[data-member="other"]').hover();
   await details.getByRole('button', { name: 'Remove Vũ Giang from the group' }).click();
   await details.locator('[data-member="other"]').waitFor({ state: 'detached' });
   assert.deepEqual(fake.conversations.get('group').members, ['me', 'binh', 'chi']);
});

test('a task is made from a message once, also when the answer is lost', async () => {
   const { id } = fake.say('group', 'chi', 'Sửa giá vận chuyển. Gấp nhé');
   const dialog = pane.getByRole('dialog');
   fake.site.lose = /issues$/;
   await more(id, 'Create task…');
   assert.equal(await dialog.getByLabel('Title').inputValue(), 'Sửa giá vận chuyển.');
   const project = dialog.getByLabel('Project');
   await until('the projects', async () => (await project.locator('option').count()) === 2);
   assert.deepEqual(await project.locator('option').allInnerTexts(), ['Choose a project', 'Storefront'], 'none this person may only look at');
   await project.selectOption('p1');
   assert.deepEqual(await dialog.getByLabel('Assignee').locator('option').allInnerTexts(), ['Unassigned', 'Lê An', 'Phạm Chi'], 'nor a guest as assignee');
   await dialog.getByLabel('Due').fill('2027-01-09');
   await dialog.getByRole('button', { name: 'Create task' }).click();
   const link = dialog.getByRole('button', { name: /^Link KV-/ });
   await link.waitFor();
   fake.site.lose = undefined;
   await link.click();
   await bubble(id).locator('[data-task-card]').getByText('Todo · Lê An · Due 9/1').waitFor();
   assert.equal(fake.site.tasks.length, 1);
   assert.match(fake.site.tasks[0].description, /^Phạm Chi, .*\nSửa giá vận chuyển\. Gấp nhé$/);
});

test('a conversation of another workspace is listed, and everything asked from it is asked there', async () => {
   // A server from before DTD-2434 lists one workspace only. VI: Máy chủ trước DTD-2434 chỉ liệt kê một workspace.
   fake.add('far', 'group', ['me', 'binh', 'chi'], 'Far room', 'w2');
   const { id } = fake.say('far', 'binh', 'Xem KV-1 giúp mình');
   fake.conversations.get('far').read.me = 1;
   await settled();
   assert.equal(await row('far').count(), 0);
   fake.site.across = true;
   fake.conversations.get('far').messages[0].issues[0].workspaceSlug = 'w3-team';
   fake.say('far', 'chi', 'heard here');
   await row('far').click();
   await bubble(id).waitFor();
   await words('heard here').waitFor();
   const there = async (what) => until(what, () => fake.sought.some((one) => one.startsWith(what) && one.includes('workspaceId=w2')));

   await bubble(id).locator('[data-task-card]').click();
   await until('its task', async () => (await opened()).includes(`${fake.url}/w3-team/issue/KV-1`));
   await more(id, 'Copy link to message');
   await until('its link', async () => (await work.app.evaluate(() => globalThis.copied)).includes(`${fake.url}/w2-team/chat/far?message=${id}`));
   await page().getByRole('button', { name: 'Link a task' }).click();
   await pane.getByRole('textbox', { name: 'Search tasks' }).fill('Check');
   await there('GET /api/v1/search?');
   await pane.keyboard.press('Escape');
   await page().getByRole('button', { name: 'Search in this chat' }).click();
   await page().getByRole('textbox', { name: 'Search in this chat' }).fill('giúp');
   await there('GET /api/v1/chat/search?');
   await page().getByRole('status').filter({ hasText: '1' }).first().waitFor();
   await page().getByRole('button', { name: 'Close search' }).click();

   await more(id, 'Create task…');
   const dialog = pane.getByRole('dialog');
   await there('GET /api/v1/issues/options?');
   await until('the projects', async () => (await dialog.getByLabel('Project').locator('option').count()) === 2);
   await dialog.getByLabel('Project').selectOption('p1');
   await dialog.getByRole('button', { name: 'Create task' }).click();
   await dialog.waitFor({ state: 'detached' });
   assert.equal(fake.site.tasks.at(-1).workspaceId, 'w2');

   const details = pane.locator('[data-people-details]');
   if (!(await details.count())) await page().getByRole('button', { name: 'Details', exact: true }).click();
   await details.getByRole('button', { name: 'Add', exact: true }).click();
   await there('GET /api/v1/users?');
   await pane.keyboard.press('Escape');
   // Two people have one conversation, wherever it was begun; a new one begins where the group is. VI: Hai người có một cuộc trò chuyện, dù bắt đầu ở đâu; cuộc mới thì bắt đầu ở nơi có nhóm.
   const write = async (person, name) => {
      await row('far').click();
      await details.locator(`[data-member="${person}"]`).hover();
      await details.getByRole('button', { name: `Message ${name}` }).click();
   };
   await write('binh', 'Trần Bình');
   await box().and(page().getByRole('textbox', { name: 'Message Trần Bình' })).waitFor();
   const pair = (person) => [...fake.conversations.values()].filter(({ kind, members }) => kind === 'direct' && members.includes(person)).map(({ workspaceId }) => workspaceId);
   assert.deepEqual(pair('binh'), ['w1']);
   await write('chi', 'Phạm Chi');
   await page().getByRole('textbox', { name: 'Message Phạm Chi' }).waitFor();
   assert.deepEqual(pair('chi'), ['w2']);
   await there('GET /api/v1/chat/conversations?');
   await details.getByRole('button', { name: 'Profile' }).click();
   await until('the profile', async () => (await opened()).includes(`${fake.url}/w2-team/profiles/chi`));

   fake.site.across = false;
   for (const [key, { workspaceId }] of fake.conversations) if (workspaceId === 'w2') fake.conversations.delete(key);
   await row('group').click();
   fake.send({ type: 'chat.conversation.changed', conversationId: 'group' });
   await row('far').waitFor({ state: 'detached' });
});

test('people of every workspace are found once each, and those of a group share one', async () => {
   const dialog = pane.locator('[data-new-people-chat]');
   const offered = () => dialog.getByRole('checkbox').evaluateAll((all) => all.map((one) => one.querySelector('.truncate').textContent));
   const begin = async () => {
      await pane.getByRole('button', { name: 'New chat', exact: true }).first().click();
      await dialog.getByRole('checkbox').first().waitFor();
   };
   const pick = (name) => dialog.getByRole('checkbox', { name }).click();
   const made = () => [...fake.conversations.values()].at(-1);
   // The list is read again, and with it what kind of server this is. VI: Danh sách được đọc lại, cùng với việc máy chủ thuộc loại nào.
   const listed = async () => {
      const lists = () => count('GET /api/v1/chat/conversations');
      const before = lists();
      fake.send({ type: 'chat.conversation.changed', conversationId: 'group' });
      await until('the list', () => lists() > before);
      await settled();
   };
   fake.site.workspaces = ['w1', 'w2'];
   fake.drop(1001);
   await until('the line is gone', () => fake.sockets.size === 0);
   await online();
   await settled();
   const note = pane.locator('[data-people-list]').getByRole('note');
   await note.getByText('Showing the chats of workspace Team w1.').waitFor();
   // Empty here, and a chat in the other: known for sure only by asking there. VI: Ở đây trống, và có chat ở workspace kia: chỉ biết chắc khi hỏi ở đó.
   const here = [...fake.conversations.values()].filter(({ workspaceId }) => workspaceId === 'w1');
   here.forEach((one) => (one.workspaceId = 'w9'));
   await listed();
   await pane.getByText('No chats yet.').waitFor();
   assert.equal(await note.count(), 0, 'nothing anywhere tells nothing');
   fake.add('hidden', 'group', ['me', 'dung'], 'Elsewhere', 'w2');
   await listed();
   await note.waitFor();
   fake.conversations.delete('hidden');
   here.forEach((one) => (one.workspaceId = 'w1'));
   await listed();
   await begin();
   assert.deepEqual(await offered(), ['Phạm Chi', 'Trần Bình', 'Vũ Giang'], 'a server that lists one workspace only');
   await pane.keyboard.press('Escape');

   fake.site.across = true;
   await listed();
   assert.equal(await note.count(), 0);
   await begin();
   assert.deepEqual(await offered(), ['Đỗ Dung', 'Phạm Chi', 'Trần Bình', 'Vũ Giang']);
   await pick(/Dung/);
   await pick(/Chi/);
   await dialog.getByRole('alert').getByText('These people share no workspace').waitFor();
   assert.ok(await dialog.getByRole('button', { name: 'Create group' }).isDisabled());
   await dialog.getByRole('button', { name: 'Remove Phạm Chi' }).click();
   await pick(/Bình/);
   await dialog.getByRole('alert').waitFor({ state: 'detached' });
   await dialog.getByRole('button', { name: 'Create group' }).click();
   await dialog.waitFor({ state: 'detached' });
   assert.deepEqual([made().workspaceId, made().members], ['w2', ['me', 'dung', 'binh']]);

   await begin();
   await pick(/Bình/);
   await pick(/Chi/);
   await dialog.getByRole('button', { name: 'Create group' }).click();
   await dialog.waitFor({ state: 'detached' });
   assert.equal(made().workspaceId, 'w1', 'the open one comes first');

   fake.site.down = 'w2';
   await begin();
   assert.deepEqual(await offered(), ['Phạm Chi', 'Trần Bình', 'Vũ Giang'], 'the others are there');
   await dialog.getByRole('alert').getByText('The people of some workspaces could not be loaded.').waitFor();
   fake.site.down = undefined;
   await dialog.getByRole('button', { name: 'Try again' }).click();
   await pick(/Dung/);
   assert.equal(await dialog.getByRole('alert').count(), 0);
   await dialog.getByRole('button', { name: 'Message', exact: true }).click();
   await dialog.waitFor({ state: 'detached' });
   assert.deepEqual([made().workspaceId, made().members], ['w2', ['me', 'dung']]);

   const size = fake.conversations.size;
   const search = pane.getByRole('textbox', { name: 'Search people, groups, messages' });
   fake.site.down = 'w1';
   await search.fill('dung');
   await pane.locator('[data-people-list]').getByRole('alert').getByText('The people of some workspaces could not be loaded.').waitFor();
   fake.site.down = undefined;
   await pane.locator('[data-found-person="dung"]').click();
   await page().getByRole('textbox', { name: 'Message Đỗ Dung' }).waitFor();
   assert.equal(fake.conversations.size, size, 'the conversation that is there already');
   await search.press('Escape');

   fake.site.across = false;
   fake.site.workspaces = ['w1'];
   for (const key of fake.conversations.keys()) if (!['direct', 'group'].includes(key)) fake.conversations.delete(key);
   await row('group').click();
   await listed();
});

test('a direct chat merged into another goes on there, with its tile and what was not sent', async () => {
   const at = (minute) => ({ createdAt: `2026-12-20T08:${minute}:00` });
   const tile = pane.locator('[data-tab-kind="people"]:visible');
   const shown = (where) => where.locator('[data-message]').evaluateAll((all) => all.map((one) => one.dataset.message));
   fake.site.across = true;
   fake.add('main', 'direct', ['me', 'chi']);
   fake.add('twin', 'direct', ['me', 'chi'], null, 'w2');
   fake.say('main', 'chi', 'Chào', at(10));
   fake.say('main', 'chi', 'Mai họp nhé', at(30));
   fake.say('twin', 'chi', 'Gửi bạn tài liệu', at(20));
   await row('main').click();
   await words('Mai họp nhé').waitFor();
   await row('twin').click();
   await words('Gửi bạn tài liệu').waitFor();
   await page().getByRole('button', { name: 'Open beside an agent chat' }).click();
   await tile.getByText('Gửi bạn tài liệu').waitFor();
   await toChat();
   fake.site.gone = true;
   fake.drop(1001);
   await page().locator('[data-people-offline]').waitFor();
   await box().fill('viết lúc mất mạng');
   await box().press('Enter');
   await page().locator('[data-unsent="waiting"]').waitFor();
   await box().fill('a draft');

   // What the server does when it is brought up to date: one chat in order of time, numbered anew. VI: Việc máy chủ làm khi được cập nhật: một cuộc theo thứ tự thời gian, đánh số lại.
   const main = fake.conversations.get('main');
   main.messages = [...main.messages, ...fake.conversations.get('twin').messages].sort((one, other) => one.createdAt.localeCompare(other.createdAt)).map((message, index) => ({ ...message, conversationId: 'main', seq: index + 1 }));
   fake.conversations.delete('twin');
   fake.site.merged = { twin: 'main' };
   fake.site.gone = false;
   await until('sent', () => main.messages.at(-1).content === 'viết lúc mất mạng');
   await page().locator('[data-people-thread="main"]').waitFor();
   await until('all in order', async () => (await shown(page())).join() === 'main-m1,twin-m1,main-m2,main-m4');
   await until('confirmed', async () => (await page().locator('[data-unsent]').count()) === 0);
   assert.equal(await box().inputValue(), 'a draft');
   assert.equal(main.messages.filter(({ content }) => content === 'viết lúc mất mạng').length, 1);
   // Events carry the real id only. VI: Sự kiện chỉ mang id thật.
   fake.say('main', 'chi', 'Nhận được rồi');
   await words('Nhận được rồi').waitFor();
   await box().fill('');
   await pane.getByRole('button', { name: 'Back to the projects' }).click();
   await tile.locator('[data-people-thread="main"]').getByText('Nhận được rồi').waitFor();
   await until('the tile is saved with it', () => /"path":\s*"main"/.test(readFileSync(join(work.profile, 'ai-workspace.json'), 'utf8')));
   assert.ok(!/"path":\s*"twin"/.test(readFileSync(join(work.profile, 'ai-workspace.json'), 'utf8')));
   await tile.hover();
   await tile.getByRole('button', { name: /^Close/ }).first().click();
   await tile.waitFor({ state: 'detached' });
   await toChat();
   fake.site.merged = {};
   fake.site.across = false;
   fake.conversations.delete('main');
   await row('group').click();
   fake.send({ type: 'chat.conversation.changed', conversationId: 'group' });
   await row('main').waitFor({ state: 'detached' });
});

test('a direct chat with somebody of no shared workspace can only be read, and is written in again from one that is shared', async () => {
   fake.site.across = true;
   fake.add('read', 'direct', ['me', 'chi']);
   const { id } = fake.say('read', 'chi', 'Đọc được thôi');
   fake.say('read', 'me', 'Vâng');
   fake.conversations.get('read').messages[0].reactions = [{ emoji: '👍', count: 1, reacted: false, userIds: ['me'] }];
   fake.conversations.get('read').readOnly = true;
   await row('read').click();
   await page().getByText('You can only read this chat.').waitFor();
   assert.equal(await box().count(), 0);
   assert.ok(await bubble(id).getByRole('button', { name: '👍 1' }).isDisabled());
   await bubble(id).hover();
   await bubble(id).getByRole('button', { name: 'More', exact: true }).click();
   assert.deepEqual(await pane.getByRole('menuitem').allInnerTexts(), ['Give to an agent…', 'Copy text', 'Copy link to message']);
   await pane.keyboard.press('Escape');
   assert.equal(await bubble(id).getByRole('button', { name: 'Reply' }).count(), 0);

   const search = pane.getByRole('textbox', { name: 'Search people, groups, messages' });
   await search.fill('chi');
   await pane.locator('[data-found-person="chi"]').click();
   await box().waitFor();
   assert.equal([...fake.conversations.values()].filter(({ kind, members }) => kind === 'direct' && members.includes('chi')).length, 1);
   await search.press('Escape');
   fake.site.across = false;
   fake.conversations.delete('read');
   await row('group').click();
   fake.send({ type: 'chat.conversation.changed', conversationId: 'group' });
   await row('read').waitFor({ state: 'detached' });
});

test('leaving a group asks first, and the group is gone from the list', async () => {
   fake.add('left', 'group', ['binh', 'me'], 'To leave');
   fake.say('left', 'binh', 'hello');
   await row('left').click();
   const details = pane.locator('[data-people-details]');
   await details.getByText('Members · 2').waitFor();
   await details.getByRole('button', { name: 'Leave group…' }).click();
   const asked = pane.getByRole('alertdialog');
   await asked.getByText('Leave To leave?').waitFor();
   await asked.getByRole('button', { name: 'Leave', exact: true }).click();
   await row('left').waitFor({ state: 'detached' });
   assert.deepEqual(fake.conversations.get('left').members, ['binh']);
   await row('direct').click();
   await pane.locator('[data-people-details]').waitFor({ state: 'detached' });
});

test('many answers of a session that ran out ask for one new one, and it is on the disk first', async () => {
   fake.asked.length = 0;
   fake.expire();
   // Four requests at once. VI: Bốn yêu cầu cùng lúc.
   fake.say('direct', 'binh', 'after a while');
   await words('after a while').waitFor();
   assert.equal(count('POST /api/v1/auth/refresh'), 1);
   await stage('open');
});

test('a closed socket is no end of the session: another computer signed out, and Chat goes on', async () => {
   for (let n = 0; n < 3; n++) {
      fake.drop(4401);
      await until('closed', () => fake.sockets.size === 0);
      await online();
   }
   await stage('open');
   fake.say('direct', 'binh', 'still here');
   await words('still here').waitFor();
   // Access ran out as well: the socket is refused twice, then the session is renewed. VI: Quyền truy cập cũng hết hạn: phiên được làm mới rồi socket nối lại.
   fake.expire();
   fake.drop(4401);
   await until('closed', () => fake.sockets.size === 0);
   await online();
   await stage('open');
});

test('with no line a message waits, and goes once when the line is back', async () => {
   fake.site.gone = true;
   fake.drop(1001);
   await page().locator('[data-people-offline]').waitFor();
   await box().fill('written in the lift');
   await box().press('Enter');
   await page().locator('[data-unsent="waiting"]').waitFor();
   fake.site.gone = false;
   await until('sent', () => fake.conversations.get('direct').messages.at(-1).content === 'written in the lift');
   await until('confirmed', async () => (await page().locator('[data-unsent]').count()) === 0);
   await page().locator('[data-people-offline]').waitFor({ state: 'detached' });
   // The server took it, but its answer was lost: the same key makes it one. VI: Máy chủ đã nhận nhưng câu trả lời bị mất: cùng một khoá nên chỉ có một tin.
   fake.site.lose = /messages$/;
   await box().fill('answer lost');
   await box().press('Enter');
   await until('taken', () => fake.conversations.get('direct').messages.at(-1).content === 'answer lost');
   fake.site.lose = undefined;
   await until('confirmed', async () => (await page().locator('[data-unsent]').count()) === 0);
   assert.equal(fake.conversations.get('direct').messages.filter(({ content }) => content === 'answer lost').length, 1);
});

test('a network that lets no socket through still brings what was sent', async () => {
   fake.site.blind = true;
   fake.drop(1001);
   await until('closed', () => fake.sockets.size === 0);
   fake.say('direct', 'binh', 'by request');
   await words('by request').waitFor();
   fake.site.blind = false;
   await online();
});

test('a line that died without a word is noticed and made again', async () => {
   const [old] = fake.sockets;
   fake.site.mute = true;
   // The pauses have grown by the tests before. VI: Các bài thử trước đã làm khoảng chờ dài ra.
   await until('another socket', () => fake.sockets.size && !fake.sockets.has(old), 60_000);
   fake.site.mute = false;
   await online();
});

test('what was not sent is asked about before the app quits or the person signs out', async () => {
   const stay = async (leave) => {
      await leave();
      // In the dialog: on a busy machine the one before can still be fading out. VI: Trong hộp thoại: trên máy bận, hộp trước đó có thể còn đang mờ dần.
      await pane.getByRole('dialog').getByText('Chat has 1 message still being written or not sent.').waitFor();
      await pane.getByRole('button', { name: 'Stay', exact: true }).click();
      await settled();
      assert.equal(await box().inputValue(), 'half written');
      assert.equal(fake.sockets.size, 1, 'and still signed in');
   };
   await box().fill('half written');
   await stay(() => work.app.evaluate(({ app }) => void setTimeout(() => app.quit())));
   await stay(() => menu('Sign out of Chat (Lê An)'));
   // Asked again the second time. VI: Lần thứ hai vẫn hỏi.
   await stay(() => work.app.evaluate(({ app }) => void setTimeout(() => app.quit())));
   await box().fill('');
});

test('a notice names the person and never the words, and only what is for the person gives one', async () => {
   const notices = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
   await menu('Settings');
   rmSync(log, { force: true });
   fake.asked.length = 0;
   fake.say('group', 'chi', 'for everyone');
   fake.conversations.get('direct').muted = true;
   fake.say('direct', 'binh', 'while muted');
   fake.conversations.get('direct').muted = false;
   // An event of the Inbox comes the same way, with words in it. VI: Sự kiện của Inbox tới cùng đường, có kèm nội dung.
   fake.send({ type: 'notification.created', title: 'secret words' });
   fake.say('direct', 'binh', 'secret words');
   fake.say('group', 'chi', '@Lê An secret words', { mentions: ['me'] });
   await until('two notices', () => notices().length === 2);
   await settled();
   assert.deepEqual(notices().sort((one, other) => one.title.localeCompare(other.title)), [{ title: 'Release room', body: 'Phạm Chi mentioned you' }, { title: 'Trần Bình', body: 'Sent you a message' }]);
   assert.equal(count('GET /api/v1/chat/conversations/group'), 1, 'asked for the mention, not for what gives no notice');
   await pane.getByRole('button', { name: 'Notifications' }).first().click();
   const own = pane.getByRole('switch', { name: 'A message in Chat' });
   await own.click();
   await settled();
   fake.say('direct', 'binh', 'quietly');
   await settled(1500);
   assert.equal(notices().length, 2);
   await own.click();
   await pane.getByRole('button', { name: 'Back to app' }).click();
   await toChat();
});

test('a new group: nobody is offered twice, and one whose answer was lost is looked for before it is made again', async () => {
   await stage('open');
   await pane.getByRole('button', { name: 'New chat', exact: true }).first().click();
   const dialog = pane.locator('[data-new-people-chat]');
   await dialog.getByRole('checkbox').first().waitFor();
   assert.deepEqual(await dialog.getByRole('checkbox').evaluateAll((all) => all.map((one) => one.querySelector('.truncate').textContent)), ['Phạm Chi', 'Trần Bình', 'Vũ Giang'], 'neither the person nor a bot');
   await dialog.getByRole('checkbox', { name: /Chi/ }).click();
   await dialog.getByRole('checkbox', { name: /Giang/ }).click();
   await dialog.getByRole('checkbox', { name: /Bình/ }).click();
   await dialog.getByRole('button', { name: 'Remove Trần Bình' }).click();
   assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 2);
   await dialog.getByLabel('Group name').fill('Lunch');
   fake.site.lose = /conversations$/;
   await dialog.getByRole('button', { name: 'Create group' }).click();
   await dialog.getByRole('alert').filter({ hasText: 'Look in the list' }).waitFor();
   fake.site.lose = undefined;
   await dialog.getByRole('button', { name: 'Cancel' }).click();
   const lunch = pane.locator('[data-conversation]', { hasText: 'Lunch' }).first();
   await lunch.click();
   await page().getByText('People who join later').waitFor();
});

test('a conversation stands in a tile beside the desk’s own, and is there after the app opens again', async () => {
   await row('direct').click();
   await page().getByRole('button', { name: 'Open beside an agent chat' }).click();
   const tile = pane.locator('[data-tab-kind="people"]:visible');
   await tile.getByText('by request').waitFor();
   const room = await tile.evaluate((element) => {
      const stream = element.querySelector('[data-people-stream]');
      return { under: element.getBoundingClientRect().bottom - element.querySelector('textarea').getBoundingClientRect().bottom, scrolls: stream.scrollHeight > stream.clientHeight };
   });
   assert.ok(room.scrolls && room.under > 0 && room.under < 90, `the box is at the end of the tile and the messages scroll: ${JSON.stringify(room)}`);
   await tile.getByRole('textbox', { name: /^Message / }).fill('from the tile');
   await tile.getByRole('textbox', { name: /^Message / }).press('Enter');
   await until('sent', () => fake.conversations.get('direct').messages.at(-1).content === 'from the tile');
   fake.asked.length = 0;
   await tile.getByRole('textbox', { name: /^Message / }).fill('given up');
   assert.deepEqual(await work.app.evaluate(keptByPages, { partition: PARTITION, url: fake.url, write: true }), ['localStorage', 'indexedDB', 'caches']);
   // Pressed by the page once this call has its answer: the app quits on it, and a click cut off by that reads as failed.
   // VI: Trang tự bấm sau khi lời gọi này đã có câu trả lời: app thoát ngay khi bấm, và cú bấm bị ngắt giữa chừng sẽ bị coi là hỏng.
   await Promise.all([work.reopen(), pane.getByRole('button', { name: 'Discard', exact: true }).evaluate((button) => void setTimeout(() => button.click()))]);
   await stand();
   await pane.locator('[data-tab-kind="people"]:visible').getByText('from the tile').waitFor();
   assert.deepEqual(await windows(), [], 'with no new sign-in');
   assert.deepEqual(await work.app.evaluate(keptByPages, { partition: PARTITION, url: fake.url }), [], 'what a page of the web kept is gone');
   const saved = readFileSync(join(work.profile, 'ai-workspace.json'), 'utf8');
   assert.ok(!/Trần Bình|from the tile/.test(saved), 'no name and no words are saved');
});

test('a session the server ended goes back to the sign-in; what was not sent is there for the same person, and for nobody else', async () => {
   await chatButton().click();
   await row('direct').click();
   await box().fill('half a thought');
   await row('group').click();
   await page().getByRole('textbox', { name: 'Message Release room' }).waitFor();
   fake.site.gone = true;
   await box().fill('not sent yet');
   await box().press('Enter');
   await page().locator('[data-unsent="waiting"]').waitFor();
   fake.expire();
   fake.end();
   fake.site.gone = false;
   fake.drop(4401);
   await page().getByText('Your session has ended.').waitFor();
   await until('no cookies', async () => (await cookies()).length === 0);
   assert.equal(fake.conversations.get('group').messages.some(({ content }) => content === 'not sent yet'), false);
   await signIn();
   await until('it goes by itself', () => fake.conversations.get('group').messages.some(({ content }) => content === 'not sent yet'));
   await row('direct').click();
   assert.equal(await box().inputValue(), 'half a thought');
   // Someone else signs in on this computer. VI: Người khác đăng nhập trên máy này.
   fake.expire();
   fake.end();
   fake.drop(4401);
   await page().getByText('Your session has ended.').waitFor();
   fake.add('direct2', 'direct', ['other', 'binh']);
   await signIn('other');
   await row('direct2').waitFor();
   assert.equal(await pane.getByText('half a thought').count(), 0);
   assert.equal(await row('direct').count(), 0);
   await pane.locator('[data-people-list]').getByRole('button', { name: 'Back to the projects' }).click();
   assert.equal(await pane.locator('[data-tab-kind="people"]').count(), 0, 'the other person’s tile is gone');
   await chatButton().click();
});

test('an empty list says whose it is and at which server, and another account is one press away', async () => {
   const mine = [...fake.conversations.values()].filter(({ members }) => members.includes('other'));
   for (const one of mine) one.members = one.members.filter((id) => id !== 'other');
   fake.send({ type: 'chat.conversation.removed', conversationId: 'direct2' });
   const list = pane.locator('[data-people-list]');
   await list.getByText('No chats yet.').waitFor();
   assert.ok((await list.innerText()).includes(`Signed in as Vũ Giang (someone@example.com)\n${fake.url}`), await list.innerText());
   await list.getByRole('button', { name: 'Use another account' }).click();
   await stage('off');
   for (const one of mine) one.members.push('other');
   fake.site.revoked.length = 0;
   await signIn('other');
});

test('a sign-out in the middle of everything ends the newest session, and no late answer brings it back', async () => {
   let open;
   fake.site.gate = { test: (path) => /refresh$|conversations$/.test(path), open: new Promise((done) => (open = done)) };
   fake.expire();
   fake.asked.length = 0;
   fake.say('direct2', 'binh', 'on its way');
   await until('a refresh', () => count('POST /api/v1/auth/refresh') === 1);
   await menu('Sign out of Chat (Vũ Giang)');
   await stage('off');
   await settled(300);
   open();
   fake.site.gate = undefined;
   await until('the server was told', () => fake.site.revoked.length === 1);
   assert.match(fake.site.revoked[0], /^r\d+$/, 'with the cookie of the refresh, not the one before');
   await until('no cookies', async () => (await cookies()).length === 0);
   await stage('off');
   assert.equal(await pane.getByText('on its way').count(), 0);
   assert.equal(fake.sockets.size, 0);
   fake.asked.length = 0;
   await work.reopen();
   await stand();
   await settled(1500);
   assert.deepEqual(fake.asked, [], 'and nothing is asked any more');
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   assert.equal(await pane.getByRole('menuitem', { name: /^Sign out of Chat/ }).count(), 0);
   await pane.keyboard.press('Escape');
});

// Written down, not required: when the line is cut before the answer, the server saw two calls for one fetch (31/12/2026, Electron 45). The refresh
// cookie works once, so the person then signs in again. VI: Ghi nhận, không bắt buộc: khi đường truyền đứt trước câu trả lời, máy chủ thấy hai lần
// VI: gọi cho một lần fetch (31/12/2026, Electron 45). Cookie refresh chỉ dùng được một lần, nên khi đó người dùng đăng nhập lại.
test('a refresh whose answer is lost ends in a sign-in or goes on, and never hangs', async (t) => {
   await signIn();
   fake.expire();
   fake.asked.length = 0;
   fake.site.lose = /refresh$/;
   fake.say('direct', 'binh', 'x');
   await until('a refresh', () => count('POST /api/v1/auth/refresh') >= 1);
   await settled();
   t.diagnostic(`calls for one refresh: ${count('POST /api/v1/auth/refresh')}`);
   fake.site.lose = undefined;
   await until('one or the other', async () => (await pane.getByText('Your session has ended.').count()) === 1 || fake.sockets.size === 1);
});

test('nothing in all of this left the computer', () => {
   assert.deepEqual([...new Set(left)], ['login.microsoftonline.com:443'], 'only the host the wall refused for Microsoft was asked for');
});

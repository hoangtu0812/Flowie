// Chat between people in the real app (DTD-2419), against a stand-in for a Flowie server: nothing is asked before a sign-in or after a sign-out;
// the sign-in window; reading, sending and being told; a session that runs out, is renewed, or ends; a line that breaks. A real server, a real
// Microsoft account, https and macOS are for a person to try.
// VI: Chat giữa người với người trong app thật (DTD-2419), với bản giả của máy chủ Flowie: không hỏi gì trước khi đăng nhập hay sau khi đăng xuất; cửa
// VI: sổ đăng nhập; đọc, gửi và được báo; phiên hết hạn, được làm mới, hoặc kết thúc; đường truyền đứt. Máy chủ thật, tài khoản Microsoft thật, https
// VI: và macOS để người dùng thử.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fakePeople } from './fixtures/fake-people.mjs';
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
   await until('both have them', async () => (await pane.locator('[data-conversation]').count()) === 2);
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
      return Promise.all([ask('ai:people:state'), ask('ai:people:do', 'get', '/users/me'), ask('ai:people:do', 'conversation', '../../users/me'), ask('ai:people:do', 'constructor')]);
   }, PARTITION).catch((error) => [String(error)]);
   assert.equal(await work.app.evaluate(({ webContents }) => webContents.getAllWebContents().length), before);
   assert.ok(!/flowie_|@example/.test(said.join()), said.join('\n'));
   assert.equal(count('GET /api/v1/users/me'), 1, 'nothing but the app’s own question');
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
   assert.equal(await page().locator('[data-people-offline]').count(), 0);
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
      await pane.getByText('Chat has 1 message still being written or not sent.').waitFor();
      await pane.getByRole('button', { name: 'Stay', exact: true }).click();
      await settled();
      assert.equal(await box().inputValue(), 'half written');
      assert.equal(fake.sockets.size, 1, 'and still signed in');
   };
   await box().fill('half written');
   await stay(() => work.app.evaluate(({ app }) => void setTimeout(() => app.quit())));
   await stay(() => menu('Sign out of Chat'));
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
   await page().getByText('A new group.').waitFor();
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
   await Promise.all([work.reopen(), pane.getByRole('button', { name: 'Discard', exact: true }).click()]);
   await stand();
   await pane.locator('[data-tab-kind="people"]:visible').getByText('from the tile').waitFor();
   assert.deepEqual(await windows(), [], 'with no new sign-in');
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

test('a sign-out in the middle of everything ends the newest session, and no late answer brings it back', async () => {
   let open;
   fake.site.gate = { test: (path) => /refresh$|conversations$/.test(path), open: new Promise((done) => (open = done)) };
   fake.expire();
   fake.asked.length = 0;
   fake.say('direct2', 'binh', 'on its way');
   await until('a refresh', () => count('POST /api/v1/auth/refresh') === 1);
   await menu('Sign out of Chat');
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
   assert.equal(await pane.getByRole('menuitem', { name: 'Sign out of Chat' }).count(), 0);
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

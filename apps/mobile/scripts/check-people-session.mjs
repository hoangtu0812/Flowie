// The phone's own session with the Flowie server, against a made-up one: a code is taken only for the sign-in that asked for it, tokens are renewed one at a
// time and are in the safe store before anything goes on, an account's words come back after the app was ended and go when it signs out, and no token reaches
// any other place. VI: Phiên riêng của điện thoại với máy chủ Flowie, trước một máy chủ giả: mã chỉ được nhận cho đúng lần đăng nhập đã xin, mỗi lúc chỉ làm
// VI: mới token một lần và token nằm trong kho an toàn rồi mọi việc mới đi tiếp, chữ của một tài khoản trở lại sau khi app bị tắt và mất khi đăng xuất, và
// VI: không token nào tới nơi khác.
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const script = (name) => ts.transpileModule(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const settled = async () => { for (let turn = 0; turn < 60; turn++) await new Promise((done) => setImmediate(done)); };
const safe = (bytes) => Buffer.from(bytes).toString('base64url');
const ADDRESS = 'https://flowie.example/flowie';

// The server: two tokens that run out when told to, and a code for one sign-in. VI: Máy chủ: hai token hết hạn khi được bảo, và một mã cho một lần đăng nhập.
function madeUp() {
   let count = 0;
   const it = { app: true, down: false, access: '', refresh: '', asked: [], codes: new Map(), sockets: [], slow: undefined, who: 'u1', refreshing: 0, most: 0, told: {}, attempts: [] };
   const give = () => ((it.access = `access-${++count}`), (it.refresh = `refresh-${count}`), { accessToken: it.access, refreshToken: it.refresh, user: { id: it.who } });
   it.ends = () => ((it.access = it.refresh = 'gone'));
   it.sockets.last = () => it.sockets.at(-1);
   it.fetch = async (url, { method = 'GET', headers = {}, body, credentials, redirect }) => {
      assert.ok(url.startsWith(`${ADDRESS}/api/v1/`), url);
      assert.deepEqual([credentials, redirect], ['omit', 'error'], 'no cookie of the phone, and no way to another host');
      assert.match(headers['user-agent'], /^Flowie AI, Android$/);
      const path = url.slice(`${ADDRESS}/api/v1`.length);
      it.asked.push({ path, method, headers, body });
      if (it.down) throw new Error('no network');
      const answer = (status, data) => ({ status, ok: status < 300, text: async () => (data === undefined ? '' : JSON.stringify(status < 300 ? { data } : { message: data })), arrayBuffer: async () => new ArrayBuffer(0), headers: new Headers({ 'content-type': 'application/json' }) });
      if (path === '/auth/providers') return answer(200, { password: { enabled: true }, ...(it.app && { app: { enabled: true } }) });
      if (path === '/auth/app/token') {
         const { code, verifier } = JSON.parse(body);
         const challenge = it.codes.get(code);
         it.codes.delete(code);
         return challenge && safe(createHash('sha256').update(verifier).digest()) === challenge ? answer(200, give()) : answer(400, 'No longer valid');
      }
      if (path === '/auth/refresh') {
         it.most = Math.max(it.most, ++it.refreshing);
         await it.slow?.();
         it.refreshing--;
         const { refreshToken, attempt } = JSON.parse(body);
         assert.match(attempt, /^[\w-]{43}$/);
         if (it.stored) assert.deepEqual([it.stored().refresh, it.stored().attempt], [refreshToken, attempt], 'in the safe store before it is sent');
         it.attempts.push(attempt);
         // The same pair again gets the same token; an old token in any other way ends the session. VI: Gửi lại đúng cặp thì nhận đúng token đó; token cũ dùng cách khác thì phiên kết thúc.
         const again = refreshToken === it.before?.refreshToken && attempt === it.before.attempt;
         if (!again && refreshToken !== it.refresh) return it.ends(), answer(401, 'Over');
         if (!again) it.before = { refreshToken, attempt };
         const { refresh } = it;
         const data = give();
         if (again) data.refreshToken = it.refresh = refresh;
         if (it.mute) throw new Error('the answer was lost');
         return it.busy ? answer(it.busy, 'Later') : answer(200, data);
      }
      if (path === '/auth/logout') return answer(204);
      if (headers.cookie !== `flowie_access=${it.access}`) return answer(401, 'Over');
      if (path === '/users/me') return answer(200, { id: it.who, name: 'Vũ Nam Phong', email: 'phong@example.com' });
      if (path === '/workspaces/me') return answer(200, [{ workspace: { id: 'w1', slug: 'team', name: 'Team' } }]);
      if (path.endsWith('/files') && method === 'POST') return answer(200, { id: 'f1', filename: 'a', mimeType: headers['content-type'], size: body.length });
      return answer(200, []);
   };
   return it;
}

// How long a request may take stays as it is; only the pauses in between are made short. VI: Thời hạn của một yêu cầu giữ nguyên; chỉ các khoảng chờ giữa chừng được rút ngắn.
const LIMITS = [3000, 5000, 15_000, 30_000, 300_000];
// One run of the app over a safe store that outlives it. VI: Một lần chạy của app trên kho an toàn còn lại sau nó.
function run(it, store, browser = async () => new Promise(() => {})) {
   const heard = {};
   const told = { states: [], events: [], opened: [] };
   const timers = new Set();
   const given = {
      'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digest: (how, bytes) => webcrypto.subtle.digest(how, bytes) },
      'expo-file-system': { Paths: { cache: '/' }, File: class {}, Directory: class { exists = false; } },
      'expo-secure-store': { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1, getItemAsync: async (key, { keychainAccessible }) => (assert.equal(keychainAccessible, 1), store.get(key) ?? null), setItemAsync: async (key, given, { keychainAccessible }) => { if (it.full) throw new Error('the store takes nothing'); const value = Buffer.from(given).toString(); /* as Android's store keeps it */ assert.equal(keychainAccessible, 1); assert.ok(Buffer.byteLength(value) <= 2048, `${key} is too long for the store`); store.set(key, value); }, deleteItemAsync: async (key) => void store.delete(key) },
      'expo-web-browser': { openAuthSessionAsync: (url, back) => (assert.equal(back, 'flowie://signed-in'), told.opened.push(url), browser(url)) },
      'expo/fetch': { fetch: it.fetch },
      'react-native': { Platform: { OS: 'android' }, AppState: { currentState: 'active', addEventListener: (_name, on) => ((heard.app ??= []).push(on), { remove() {} }) } },
      './protocol': { randomBytes: (length) => webcrypto.getRandomValues(new Uint8Array(length)), toBase64: (bytes) => Buffer.from(bytes).toString('base64') },
      './words': { language: () => 'vi' },
      './people-outside': { shell: {}, clipboard: {} },
   };
   class Socket {
      constructor(url, _protocols, { headers }) { Object.assign(this, { url, headers }); it.sockets.push(this); }
      close() { this.closed = true; }
      send() {}
   }
   const made = {};
   const need = (name) => given[name] ?? (made[name] ??= load(`src/${name.slice(2)}.ts`, name));
   const load = (file, name) => {
      const module = { exports: {} };
      made[name] = module.exports;
      const later = (work, ms) => { const timer = setTimeout(work, LIMITS.includes(ms) ? ms : Math.min(ms, 3)); timer.unref?.(); timers.add(timer); return timer; };
      new Function('module', 'exports', 'require', 'setTimeout', 'setInterval', 'WebSocket', script(file))(module, module.exports, need, later, () => 0, Socket);
      return module.exports;
   };
   const server = need('./people-server');
   // As much of the pages as the words that are kept need. VI: Đúng phần của các trang mà chữ được giữ lại cần tới.
   let now = { outgoing: [], drafts: {} };
   const watchers = new Set();
   given['./people.generated'] = { usePeople: { getState: () => now, setState: (more) => { now = { ...now, ...(typeof more === 'function' ? more(now) : more) }; watchers.forEach((one) => one()); }, subscribe: (one) => watchers.add(one) } };
   need('./people-kept');
   Object.assign(given, { './flows': {}, './flow-calls': {}, './store': { newOnce: () => 'a+b/c==' } });
   const { crypto } = need('./people-calls');
   server.server.onState((state) => told.states.push(state));
   server.server.onEvent((event) => told.events.push(event));
   return { ...server, told, key: crypto.randomUUID, words: given['./people.generated'].usePeople, app: (state) => heard.app.forEach((on) => on(state)), stage: () => told.states.at(-1)?.stage, state: () => told.states.at(-1), ends: () => timers.forEach(clearTimeout), wait: async () => { await settled(); await new Promise((done) => setTimeout(done, 12)); await settled(); } };
}
const signIn = async (it, one, change = {}) => {
   await one.connect(`${ADDRESS}/`);
   const asked = new URL(one.told.opened.at(-1));
   const { challenge, state } = Object.fromEntries(asked.searchParams);
   it.codes.set('c0de', challenge);
   const url = `flowie://signed-in?${new URLSearchParams({ code: 'c0de', state, ...change })}`;
   const said = one.signedIn(url);
   await one.wait();
   return { url, said, challenge, state, asked };
};

// Signing in, with what goes to the browser and what comes back. VI: Đăng nhập, với thứ gửi cho trình duyệt và thứ mang về.
const it = madeUp();
const store = new Map();
let phone = run(it, store);
assert.equal((await phone.server.state()).stage, 'off');
it.app = false;
await assert.rejects(phone.connect(ADDRESS), /has to be updated/);
it.app = true;
await assert.rejects(phone.connect('http://flowie.example'), /HTTPS/);
assert.equal(phone.told.opened.length, 0, 'no browser for a server that cannot do it');
const first = await signIn(it, phone);
assert.equal(`${first.asked.origin}${first.asked.pathname}`, `${ADDRESS}/auth/app`);
assert.match(first.challenge, /^[\w-]{43}$/);
assert.match(first.state, /^[\w-]{43}$/);
assert.deepEqual([...first.asked.searchParams.keys()], ['challenge', 'state', 'lang'], 'the verifier never leaves the app');
assert.equal(first.asked.searchParams.get('lang'), 'vi', 'the page speaks the language of the app');
assert.equal(phone.stage(), 'open');
assert.equal(phone.state().me.name, 'Vũ Nam Phong');
assert.equal(it.asked.filter(({ path }) => path === '/auth/app/token').length, 1);
phone.signedIn(first.url);
await phone.wait();
assert.equal(it.asked.filter(({ path }) => path === '/auth/app/token').length, 1, 'the same address twice, by both ways it comes, is one code');
assert.match(it.sockets.last().url, /^wss:\/\/flowie\.example\/flowie\/api\/v1\/notifications\/stream\?workspaceId=w1$/);
assert.equal(it.sockets.last().headers.Cookie, `flowie_access=${it.access}`);
assert.ok(JSON.parse(store.get('flowie.people')).session.refresh === it.refresh);

// Another app opens the address: nothing happens with a state that is not this sign-in's. VI: App khác mở địa chỉ: state không phải của lần đăng nhập này thì không có gì xảy ra.
{
   const it = madeUp();
   const phone = run(it, new Map());
   await phone.server.state();
   const { said } = await signIn(it, phone, { state: 'x'.repeat(43) });
   assert.equal(said, undefined);
   assert.equal(phone.stage(), 'signing');
   assert.ok(!it.asked.some(({ path }) => path === '/auth/app/token'));
   // The right one still works afterwards. VI: Địa chỉ đúng sau đó vẫn dùng được.
   const [{ state }] = [Object.fromEntries(new URL(phone.told.opened.at(-1)).searchParams)];
   phone.signedIn(`flowie://signed-in?code=c0de&state=${state}`);
   await phone.wait();
   assert.equal(phone.stage(), 'open');
   phone.ends();
}
// The phone ended the app while the browser was open: the code is of no use, and the person is told. VI: Điện thoại tắt app khi trình duyệt đang mở: mã không dùng được, và người dùng được báo.
{
   const it = madeUp();
   const phone = run(it, new Map());
   await phone.server.state();
   assert.equal(phone.signedIn(`flowie://signed-in?code=c0de&state=${'y'.repeat(43)}`), true);
   assert.match(phone.state().wrong.en, /cut off because the phone closed the app/);
   await phone.wait();
   assert.equal(it.asked.length, 0);
}
// Given up, or refused by the server. VI: Người dùng bỏ cuộc, hoặc máy chủ từ chối.
{
   const it = madeUp();
   const phone = run(it, new Map(), async () => ({ type: 'dismiss' }));
   await phone.server.state();
   await phone.connect(ADDRESS);
   await phone.wait();
   assert.deepEqual([phone.stage(), phone.state().wrong], ['off', undefined]);
   await phone.connect(ADDRESS);
   const { state } = Object.fromEntries(new URL(phone.told.opened.at(-1)).searchParams);
   phone.signedIn(`flowie://signed-in?code=other&state=${state}`);
   await phone.wait();
   assert.deepEqual([phone.stage(), phone.state().wrong?.en], ['off', 'This sign-in is no longer valid. Sign in again.']);
   phone.ends();
}

// The access token runs out under many requests at once: one refresh, and the new token is stored before they go on. VI: Access hết hạn khi nhiều yêu cầu đang chạy: chỉ một lần làm mới, và token mới được lưu rồi chúng mới đi tiếp.
it.access = 'over';
let inStore;
it.slow = async () => { await settled(); inStore = JSON.parse(store.get('flowie.people')).session.refresh; };
const before = it.asked.length;
const answers = await Promise.all(['unread', 'list', 'people', 'unread'].map((name) => phone.server.do(name)));
assert.ok(answers.every((answer) => 'data' in answer), JSON.stringify(answers));
assert.deepEqual([it.most, it.asked.slice(before).filter(({ path }) => path === '/auth/refresh').length], [1, 1]);
assert.notEqual(inStore, it.refresh);
assert.equal(JSON.parse(store.get('flowie.people')).session.refresh, it.refresh);
it.slow = undefined;

// The answer of a refresh is lost, or the server is busy after it: the same pair goes again, also after the app was ended, and the session goes on.
// VI: Mất câu trả lời của lần làm mới, hoặc máy chủ bận ngay sau đó: gửi lại đúng cặp đó, kể cả sau khi app bị tắt, và phiên vẫn tiếp tục.
it.stored = () => JSON.parse(store.get('flowie.people')).session;
for (const lose of [{ mute: true }, { busy: 503 }, { busy: 429 }]) {
   it.access = 'over';
   it.attempts = [];
   Object.assign(it, lose);
   assert.deepEqual(await phone.server.do('unread'), { status: 0 });
   const { attempt } = it.stored();
   if (lose.mute) {
      phone.ends();
      phone = run(it, store);
      await phone.server.state();
   }
   await settled();
   Object.assign(it, { mute: false, busy: undefined });
   await phone.wait();
   await phone.wait();
   assert.equal(phone.stage(), 'open');
   assert.ok('data' in (await phone.server.do('unread')));
   assert.ok(it.attempts.length > 1 && it.attempts.every((one) => one === attempt), 'one attempt for one token');
   assert.deepEqual([it.stored().refresh, it.stored().attempt], [it.refresh, undefined]);
}
// A store that takes nothing: nothing is asked, as the attempt would be forgotten. VI: Kho không ghi được: không hỏi gì, vì attempt sẽ bị quên.
it.access = 'over';
it.attempts = [];
it.full = true;
assert.deepEqual(await phone.server.do('unread'), { status: 0 });
assert.equal(it.attempts.length, 0);
it.full = false;
assert.ok('data' in (await phone.server.do('unread')));
assert.equal(it.attempts.length, 1);
it.stored = undefined;

// The server closes the socket when its token runs out, and when another device signs out: the phone goes on by itself. VI: Máy chủ đóng socket khi token của nó hết hạn, và khi thiết bị khác đăng xuất: điện thoại tự đi tiếp.
let sockets = it.sockets.length;
it.sockets.last().onopen();
it.sockets.last().onclose({ code: 4401 });
await phone.wait();
assert.equal(it.sockets.length, sockets + 1);
assert.equal(it.sockets.last().headers.Cookie, `flowie_access=${it.access}`);
assert.equal(phone.stage(), 'open');
assert.ok(phone.state().online, 'the line about the connection does not flash every quarter of an hour');

// Back from the background: a new line, as the old one says nothing when it is dead. VI: Trở lại từ nền: mở đường truyền mới, vì đường cũ đã chết mà không báo gì.
sockets = it.sockets.length;
phone.app('background');
phone.app('active');
await phone.wait();
assert.equal(it.sockets.length, sockets + 1);
assert.ok(it.sockets.at(-2).closed);

// A server that is away keeps the session. VI: Máy chủ vắng mặt thì phiên vẫn còn.
it.down = true;
assert.deepEqual(await phone.server.do('unread'), { status: 0 });
it.sockets.last().onclose({ code: 1006 });
await settled();
assert.equal(phone.state().online, false);
assert.equal(phone.stage(), 'open');
it.down = false;
await phone.wait();
await phone.wait();
assert.equal(phone.state().online, true);

// A message goes with a key of the phone's own making, whatever letters it was made with. VI: Tin đi kèm khoá do điện thoại tạo, dù khoá gồm ký tự nào.
assert.ok('data' in (await phone.server.do('send', 'chat1', { content: 'Chào', clientKey: phone.key() })));
assert.equal(JSON.parse(it.asked.findLast(({ path }) => path === '/chat/conversations/chat1/messages').body).clientKey, 'a-b_c');

// A file goes as one part of a form, with its name and bytes as they are. VI: Tệp đi thành một phần của form, tên và byte giữ nguyên.
await phone.server.do('upload', 'chat1', { name: 'kế "hoạch".pdf', type: 'application/pdf', bytes: new Uint8Array([0, 255, 13, 10]) });
const { headers, body } = it.asked.find(({ path }) => path === '/chat/conversations/chat1/files');
const line = /boundary=(\S+)$/.exec(headers['content-type'])[1];
assert.equal(Buffer.from(body).toString('latin1'), Buffer.from(`--${line}\r\nContent-Disposition: form-data; name="file"; filename="kế %22hoạch%22.pdf"\r\nContent-Type: application/pdf\r\n\r\n`).toString('latin1') + '\0\u00ff\r\n' + `\r\n--${line}--\r\n`);

// What was written outlives the app, in pieces the store takes, and comes back for the same account only. VI: Những gì đã viết còn lại sau khi app tắt, thành các phần kho nhận được, và chỉ trở lại cho đúng tài khoản.
const long = `${'Chào bạn, mình gửi lại bản mới 🎉. '.repeat(140)}${'🎉'.repeat(700)}a${'🎉'.repeat(700)}`;
phone.words.setState({ outgoing: [{ clientKey: 'k+/1', conversationId: 'an', content: 'Chờ gửi', mentionIds: [], files: [], createdAt: '' }], drafts: { an: { text: long, picked: [], files: [{ key: 'a', file: { name: 'x.jpg', type: 'image/jpeg', size: 3, uri: 'file://gone' } }, { key: 'b', file: { name: 'y.jpg', type: 'image/jpeg', size: 3, uri: 'file://gone' }, done: { id: 'f' } }] } } });
await phone.wait();
phone.ends();
phone = run(it, store);
await phone.server.state();
await phone.wait();
assert.equal(phone.stage(), 'open');
assert.equal(phone.words.getState().outgoing[0].clientKey, 'k+/1');
assert.equal(phone.words.getState().drafts.an.text, long);
assert.deepEqual(phone.words.getState().drafts.an.files, [{ key: 'b', file: { name: 'y.jpg', type: 'image/jpeg', size: 3 }, done: { id: 'f' } }], 'a file that was still on its way is left out');

// The server ends the session: the words stay for this person, the tokens do not. VI: Máy chủ kết thúc phiên: chữ ở lại cho người này, token thì không.
it.ends();
assert.deepEqual(await phone.server.do('unread'), { status: -1 });
await phone.wait();
assert.deepEqual([phone.stage(), phone.state().ended], ['off', true]);
assert.equal(JSON.parse(store.get('flowie.people')).session, undefined);
assert.ok([...store.keys()].some((key) => key.startsWith('flowie.people.written')));
// A wrong address keeps them, and so does leaving the page before the server answers, which opens no browser either.
// VI: Gõ sai địa chỉ thì chúng vẫn còn, và rời trang trước khi máy chủ trả lời cũng vậy; khi đó trình duyệt cũng không mở.
it.down = true;
await assert.rejects(phone.connect('https://other.example'), /cannot be reached/);
it.down = false;
const opened = phone.told.opened.length;
await phone.connect(ADDRESS, () => false);
assert.equal(phone.told.opened.length, opened);
assert.equal(phone.words.getState().drafts.an.text, long);
assert.ok([...store.keys()].some((key) => key.startsWith('flowie.people.written')));
// Given up half way, it is still an ended session, not a sign-out. VI: Bỏ cuộc giữa chừng thì vẫn là phiên đã hết, không phải đăng xuất.
await phone.connect(ADDRESS);
phone.cancel();
assert.deepEqual([phone.stage(), phone.state().ended], ['off', true]);
// Somebody else signs in on this phone. VI: Người khác đăng nhập trên máy này.
it.who = 'u2';
await signIn(it, phone);
assert.deepEqual(phone.words.getState(), { outgoing: [], drafts: {} });

// Signing out: the newest token is given back, and nothing of the account is left. VI: Đăng xuất: trả lại token mới nhất, và không còn gì của tài khoản.
phone.words.setState({ drafts: { an: { text: 'bí mật', picked: [], files: [] } } });
await phone.wait();
it.access = 'over';
it.slow = settled;
const asking = phone.server.do('unread');
await new Promise((done) => setImmediate(done));
const leaving = phone.signOut();
assert.deepEqual(await asking, { status: -1 });
await leaving;
await phone.wait();
const out = it.asked.findLast(({ path }) => path === '/auth/logout');
assert.deepEqual(JSON.parse(out.body), { refreshToken: it.refresh }, 'the refresh under way is waited for');
assert.deepEqual([...store.entries()], [['flowie.people', JSON.stringify({ address: ADDRESS })]], 'only the address of the server stays');
assert.equal(phone.stage(), 'off');

// No token in an address, and none on its way to a page. VI: Không token nào nằm trong địa chỉ, và không token nào tới các trang.
assert.ok(!it.asked.some(({ path }) => /access-|refresh-|c0de/.test(path)) && !it.sockets.some(({ url }) => /access-/.test(url)));
assert.ok(!JSON.stringify(phone.told).includes('refresh-') && !JSON.stringify(phone.told).includes('access-'));
phone.ends();
console.log('ok check-people-session');
process.exit(0);

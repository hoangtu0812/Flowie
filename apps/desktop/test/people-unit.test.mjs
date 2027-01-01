import assert from 'node:assert/strict';
import { test } from 'node:test';
import pages from '../dist/people-pages.js';
import text from '../dist/ai/people-text.js';

const SERVER = 'https://server.example/flowie';
const at = (path) => `${SERVER}${path}`;

test('an address is told apart as sign-in, another page, the API, Microsoft or outside', () => {
   const places = {
      [at('/auth/login?next=/x')]: 'sign-in',
      [at('/auth/mfa')]: 'sign-in',
      [at('/api/v1/auth/microsoft/callback?code=1')]: 'api',
      [at('')]: 'page',
      [at('/')]: 'page',
      [at('/team-a/inbox')]: 'page',
      [at('/%zz/chat')]: 'page',
      'https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize': 'microsoft',
      'https://server.example/': 'outside',
      'https://server.example/flowie-other/team-a/chat': 'outside',
      'https://server.example/flowie/../other': 'outside',
      'https://server.example/flowie/..%2fother': 'outside',
      'http://server.example/flowie/team-a/chat': 'outside',
      'https://server.example:8443/flowie/team-a/chat': 'outside',
      'https://server.example@evil.example/flowie/': 'outside',
      'https://me@server.example/flowie/team-a/chat': 'outside',
      'http://login.microsoftonline.com/': 'outside',
      'https://login.microsoftonline.com.evil.example/': 'outside',
      'https://login.microsoftonline.com:444/': 'outside',
      'https://sts.company.example/adfs/ls': 'outside',
      'file:///etc/passwd': 'outside',
      'javascript:alert(1)': 'outside',
      nonsense: 'outside',
   };
   for (const [url, where] of Object.entries(places)) assert.equal(pages.whereIs(SERVER, url), where, url);
   assert.equal(pages.whereIs('https://server.example', 'https://server.example/auth/login'), 'sign-in', 'a server at the root of its host');
});

test('the sign-in window stays under its server, reaches Microsoft only while signing in there, and opens no page of Flowie', () => {
   const step = (to, how = {}) => pages.steer(SERVER, to, { redirect: false, microsoft: false, ...how });
   const MS = 'https://login.microsoftonline.com/x';
   const OUT = 'https://sts.company.example/adfs';
   assert.equal(step(at('/auth/register')), 'go');
   for (const redirect of [true, false]) assert.equal(step(at('/team-a/inbox'), { redirect }), 'home');
   assert.equal(step(MS), 'browser');
   assert.equal(step(MS, { redirect: true }), 'stop', 'nobody asked for a Microsoft sign-in');
   assert.equal(step(MS, { redirect: true, microsoft: true }), 'go');
   assert.equal(step(OUT), 'browser');
   assert.equal(step(OUT, { redirect: true }), 'stop');
   for (const redirect of [true, false]) assert.equal(step(OUT, { redirect, microsoft: true }), 'stop', 'the list does not grow');
   assert.equal(pages.startsMicrosoft(SERVER, at('/api/v1/auth/microsoft/start?next=/x')), true);
   assert.equal(pages.startsMicrosoft(SERVER, 'https://other.example/flowie/api/v1/auth/microsoft/start'), false);
   assert.equal(pages.sameServer(SERVER, 'wss://server.example/flowie/api/v1/notifications/stream'), true);
   assert.equal(pages.sameServer(SERVER, 'ws://server.example/x'), false);
   assert.equal(pages.sameServer(SERVER, 'https://cdn.example/x.js'), false);
});

test('the formats, links and names of a message are told apart, and all of it stays text', () => {
   const parts = (content, names = ['Lê An', 'Lê An Bình']) => text.partsOf(content, names).map(({ kind, text }) => (kind === 'text' ? text : `${kind}:${text}`));
   assert.deepEqual(parts('**a** `b*c` see https://x.example/a(b), ok'), ['bold:a', ' ', 'code:b*c', ' see ', 'link:https://x.example/a(b', '), ok']);
   assert.deepEqual(parts('hi @Lê An Bình, @Lê An! a@Lê An @Lê Anh'), ['hi ', 'mention:@Lê An Bình', ', ', 'mention:@Lê An', '! a@Lê An @Lê Anh']);
   assert.deepEqual(parts('javascript:alert(1) <b>x</b>'), ['javascript:alert(1) <b>x</b>']);
   assert.deepEqual(parts('ftp://x http://'), ['ftp://x http://']);
   assert.deepEqual(parts('@a.c @abc', ['a.c']), ['mention:@a.c', ' @abc']);
   // What turns the writing round or is not seen ends a link, so it opens what it shows. VI: Ký tự đảo chiều chữ hoặc không nhìn thấy làm link kết thúc, để nơi mở ra đúng như chữ hiện ra.
   assert.deepEqual(parts('https://x.example/\u202Egpj.exe https://y.example\u200B.evil.example'), ['link:https://x.example/', '\u202Egpj.exe ', 'link:https://y.example', '\u200B.evil.example']);
   assert.equal(parts('x '.repeat(5000)).join('').length, 10000);
});

test('names, titles and times read as on the web', () => {
   const { shortName, titleOf, plain, listTime, dayLabel, clock, oneLine } = text;
   assert.deepEqual(['Nguyễn Văn Nam', 'Trần Thị Lan Anh', 'Nguyễn Anh', 'Lê An (IT)', 'Minh'].map(shortName), ['Nam', 'Lan Anh', 'Anh', 'An', 'Minh']);
   assert.equal(plain('Đặng Từ'), 'dang tu');
   const members = ['Lê An', 'Trần Bình', 'Phạm Chi'].map((name, n) => ({ id: String(n), name }));
   assert.equal(titleOf({ kind: 'direct', name: null, members: members.slice(0, 2), memberCount: 2 }, '0'), 'Trần Bình');
   assert.equal(titleOf({ kind: 'group', name: null, members, memberCount: 9 }, '0'), 'Bình, Chi, +6');
   assert.equal(titleOf({ kind: 'group', name: 'Lunch', members, memberCount: 3 }, '0'), 'Lunch');
   const now = new Date(2026, 11, 31, 9);
   const day = (n) => new Date(2026, 11, n, 8, 5).toISOString();
   assert.deepEqual([31, 30, 29, 1].map((n) => listTime(day(n), 'en', now)), ['08:05', 'Yesterday', 'Tue', '01/12']);
   assert.deepEqual([31, 30, 1].map((n) => dayLabel(day(n), 'en', now)), ['Today', 'Yesterday', '01/12/2026']);
   assert.equal(dayLabel(day(28), 'vi', now), 'Thứ Hai, 28/12');
   assert.equal(listTime(day(1), 'vi', now), '01/12');
   assert.equal(clock(day(31).replace('Z', '')), clock(day(31)), 'the server leaves the mark of UTC out');
   assert.equal(oneLine('**a**\n`b`  c'), 'a b c');
});

test('messages keep their order, are replaced and not doubled, and a quote follows what it quotes', () => {
   const one = (seq, more = {}) => ({ id: `m${seq}`, seq, author: { id: 'a', name: 'An' }, content: `c${seq}`, attachments: [], replyTo: null, deletedAt: null, ...more });
   const merged = text.mergeMessages([one(3, { replyTo: { id: 'm1', excerpt: 'old', filename: null, deleted: false } }), one(1)], [one(2), one(1, { content: '', deletedAt: 'now' })]);
   assert.deepEqual(merged.map(({ id }) => id), ['m1', 'm2', 'm3']);
   assert.deepEqual(merged[2].replyTo, { id: 'm1', authorId: 'a', authorName: 'An', excerpt: '', filename: null, deleted: true });
   const same = [one(1)];
   assert.equal(text.mergeMessages(same, []), same);
});

test('a mention is told to who was picked and is still named, or to the only one of a name typed in full', () => {
   const members = [{ id: '1', name: 'Trần Bình' }, { id: '2', name: 'Phạm Chi' }, { id: '3', name: 'Phạm Chi' }];
   assert.deepEqual(text.mentionsIn('@Trần Bình xem nhé', members, []), ['1']);
   assert.deepEqual(text.mentionsIn('@Trần Bình, @Phạm Chi', members, ['3']), ['1', '3'], 'of two with one name, the one picked');
   assert.deepEqual(text.mentionsIn('@Phạm Chi', members, []), [], 'nobody can say which of the two');
   assert.deepEqual(text.mentionsIn('Bình, a@Trần Bình, @Trần Bìnhh', members, ['2']), [], 'taken out of the text again');
});

test('a file name of the server is one plain name in the folder', () => {
   const names = {
      'report.pdf': 'report.pdf',
      '../../Startup/run.bat': 'run.bat',
      'C:\\Windows\\x.dll': 'x.dll',
      'photo\u202egnp.exe': 'photo_gnp.exe',
      'a.txt:hidden.exe': 'a.txt_hidden.exe',
      'setup.exe. . ': 'setup.exe',
      'nul.txt': '_nul.txt',
      COM1: '_COM1',
      '..': 'file',
      '': 'file',
      'a\r\nb': 'a__b',
   };
   assert.deepEqual(Object.fromEntries(Object.keys(names).map((name) => [name, text.safeFileName(name)])), names);
   assert.equal(text.safeFileName(`${'x'.repeat(300)}.exe`).length, 180);
   assert.ok(text.safeFileName(`${'x'.repeat(300)}.exe`).endsWith('.exe'), 'the ending is what tells');
   assert.equal(text.dayMonth('2027-01-05T00:00:00'), '5/1');
});

test('messages of one person are one group for ten minutes, and only a few emoji alone are drawn large', () => {
   const at = (time) => `2026-12-31T${time}:00`;
   assert.equal(text.together(at('09:00'), at('09:10')), true);
   assert.equal(text.together(at('09:00'), at('09:11')), false);
   for (const one of ['🎉', '👍🏽 ❤️', '👩‍💻🙌🎉']) assert.equal(text.onlyEmoji(one), true, one);
   for (const one of ['', 'ok 🎉', '12', '🎉🎉🎉🎉', '#']) assert.equal(text.onlyEmoji(one), false, one);
});

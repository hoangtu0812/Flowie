// Chat between people as the phone runs it: Desktop's own files with what stands in for its window, against a made-up server. What a phone adds must not
// lose or double a message, and the phone's engine must take every pattern in those files.
// VI: Chat giữa người với người như điện thoại chạy: chính các file của Desktop với phần thay cho cửa sổ của nó, trước một máy chủ giả. Phần điện thoại thêm
// VI: vào không được làm mất hay nhân đôi tin, và bộ chạy của điện thoại phải nhận mọi mẫu chữ trong các file đó.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const src = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const script = (name, module = ts.ModuleKind.CommonJS) => ts.transpileModule(src(name), { compilerOptions: { module, target: ts.ScriptTarget.ES2022 } }).outputText;
const waits = [];
const loaded = (name, given) => {
   const module = { exports: {} };
   new Function('module', 'exports', 'require', 'setTimeout', script(name))(module, module.exports, (one) => given[one] ?? assert.fail(`${name} needs ${one}`), (run, ms) => (waits.push({ run, ms }), waits.length));
   return module.exports;
};
const settled = async () => { for (let turn = 0; turn < 20; turn++) await new Promise((done) => setImmediate(done)); };
// As in the app, with the screen in front. VI: Như trong app, với màn hình đang ở phía trước.
const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
const told = [];
let keys = 0;
const text = loaded('src/people-text.generated.ts', {});
const { fakeServer } = loaded('scripts/people-fake.ts', {});
const server = fakeServer();
const flowCalls = loaded('src/flow-calls.ts', { react: { useSyncExternalStore: () => {} }, './link': {}, './store': {}, './words': {}, './flow.generated': {} });
const calls = loaded('src/people-calls.ts', { 'react-native': { AppState }, './flow-calls': flowCalls, './flows': { say: ({ en }) => en }, './people-server': { server }, './store': { newOnce: () => `k${++keys}`, toast: (words) => told.push(words) } });
const people = loaded('src/people.generated.ts', { './people-text.generated': text, './people-calls': calls });
const now = () => people.usePeople.getState();

people.listenToPeople();
await settled();
assert.equal(now().state.stage, 'open');
assert.deepEqual(now().conversations.map(({ id }) => id), ['release', 'an', 'chi', 'dung'], 'the newest first');
assert.equal(now().unread, 5, 'a muted chat is not counted');

people.choose('release');
await settled();
const thread = () => now().threads.release;
assert.equal(thread().messages.length, 50);
assert.deepEqual([thread().hasOlder, thread().newAfter], [true, 75], 'the line stands before the first new one');
await people.loadOlder('release');
assert.deepEqual(thread().messages.map(({ seq }) => seq), Array.from({ length: 78 }, (_, at) => at + 1), 'older ones join without a gap');
await people.markRead('release');
await settled();
assert.equal(now().unread, 2);

// Somebody writes while the chat is open. VI: Có người viết khi chat đang mở.
server.says('release', 'binh', 'Mình tới rồi.');
await settled();
assert.equal(thread().messages.at(-1).content, 'Mình tới rồi.');

// The answer to a send is lost: the message waits, is sent again with the same key, and is there once. VI: Câu trả lời của lần gửi bị mất: tin chờ, được gửi lại với cùng khoá, và chỉ có một.
server.next.push('lost');
people.setDraft('release', { text: 'Ok @Đỗ Hoài An nhé' });
people.sendMessage('release');
await settled();
assert.equal(now().outgoing.length, 1, 'kept while nothing is known of it');
waits.findLast(({ ms }) => ms === 5000).run();
await settled();
const sends = server.calls.filter(([name]) => name === 'send');
assert.equal(sends.length, 2);
assert.equal(sends[0][2].clientKey, sends[1][2].clientKey);
assert.deepEqual(sends[0][2].mentionIds, ['an'], 'a full name typed by hand is a mention');
assert.equal(now().outgoing.length, 0);
assert.equal(thread().messages.filter(({ content }) => content.startsWith('Ok @')).length, 1);

// A refusal is shown, and is sent again only when the person asks. VI: Bị từ chối thì hiện ra, và chỉ gửi lại khi người dùng yêu cầu.
server.next.push({ status: 403, message: 'No longer a member.' });
people.setDraft('release', { text: 'Tin thứ hai' });
people.sendMessage('release');
await settled();
assert.equal(now().outgoing[0].error, 'No longer a member.');
people.retryMessage(now().outgoing[0].clientKey);
await settled();
assert.equal(now().outgoing.length, 0);

// A chosen file goes up at once and with the message; one taken out while it goes up is taken back; one too large never leaves the phone.
// VI: Tệp đã chọn được tải lên ngay và đi cùng tin; tệp bị bỏ khi đang tải thì được rút lại; tệp quá lớn không bao giờ rời điện thoại.
const file = (name, size, type = 'application/pdf') => ({ name, type, size, arrayBuffer: async () => new ArrayBuffer(Math.min(size, 8)) });
const waitingFiles = () => now().drafts.release?.files ?? [];
people.attachFiles('release', [file('ke-hoach.pdf', 8), file('qua-lon.zip', people.FILE_MOST + 1)]);
assert.deepEqual(waitingFiles().map(({ file: { name } }) => name), ['ke-hoach.pdf']);
assert.match(told.pop(), /qua-lon\.zip is over 10 MB/);
await settled();
assert.ok(waitingFiles()[0].done);
people.attachFiles('release', [file('bo-di.pdf', 8)]);
people.detachFile('release', waitingFiles()[1].key);
await settled();
assert.equal(server.calls.filter(([name]) => name === 'takeBack').length, 1);
people.sendMessage('release');
await settled();
assert.deepEqual(thread().messages.at(-1).attachments.map(({ filename }) => filename), ['ke-hoach.pdf'], 'a message may be a file only');

// A reaction whose answer is lost is not given again, which would take it back: the message is read instead. Changing and deleting show at once.
// VI: Cảm xúc mất câu trả lời thì không thả lại, vì làm vậy là bỏ nó đi: app đọc lại tin. Sửa và xoá hiện ra ngay.
const last = () => thread().messages.at(-1);
server.next.push('lost');
people.react(last(), '👍');
await settled();
assert.equal(server.calls.filter(([name]) => name === 'react').length, 1);
assert.match(told.pop(), /did not answer/);
assert.deepEqual(last().reactions.map(({ emoji, reacted }) => [emoji, reacted]), [['👍', true]]);
people.setDraft('release', { text: 'Gửi lúc 9 giờ', replyTo: last() });
people.sendMessage('release');
await settled();
assert.equal(last().replyTo.id, thread().messages.at(-2).id);
await people.editMessage(last(), 'Gửi lúc 10 giờ', []);
assert.deepEqual([last().content, !!last().editedAt], ['Gửi lúc 10 giờ', true]);
server.next.push({ status: 403, message: 'Too late.' });
await assert.rejects(people.removeMessage(last()), /Too late/);
await people.removeMessage(last());
assert.ok(last().deletedAt);

// A task made from a message stands under it; one whose answer was lost is found by its title instead of made twice. VI: Task tạo từ một tin nằm dưới tin đó; mất câu trả lời thì tìm thấy theo tiêu đề thay vì tạo hai lần.
const [spot] = await people.taskPlaces('release');
const from = thread().messages.find(({ content, issues }) => content && !issues.length);
const given = { projectId: spot.id, teamId: spot.teamId, title: 'Sửa nút Tải thêm', description: 'x' };
await people.linkTask(from, (await people.createTask('release', given)).id);
assert.deepEqual(thread().messages.find(({ id }) => id === from.id).issues.map(({ title }) => title), ['Sửa nút Tải thêm']);
server.next.push('lost');
await assert.rejects(people.createTask('release', { ...given, title: 'Viết hướng dẫn' }), ({ status }) => status === 0);
assert.equal((await people.findTasks('Viết hướng dẫn', 'release')).length, 1);

// A chat of two is found again, a group is new; its name, notices and people change, and leaving takes it from the list. A refused change is read again.
// VI: Chat riêng thì mở lại cuộc đã có, nhóm thì là cuộc mới; đổi được tên, thông báo và người, và rời nhóm thì nó mất khỏi danh sách. Thay đổi bị từ chối thì đọc lại.
await people.writeTo('an', 'w1');
await settled();
assert.equal(now().chosen, 'an');
assert.equal(server.calls.filter(([name]) => name === 'create').length, 0, 'known already, so it is not asked for');
const { people: everyone } = await people.knownPeople();
assert.deepEqual(everyone.filter(({ at }) => at.includes('w2')).map(({ id }) => id), ['khiem']);
assert.ok(!everyone.some(({ id }) => id === 'me' || id === 'dung'), 'nobody writes to themselves, nor to one who left');
const made = (await server.do('create', ['an', 'lan'], '', 'w1')).data;
people.begun(made);
await settled();
const inGroup = () => now().threads[made.id].conversation;
assert.deepEqual([now().chosen, inGroup().members.length, inGroup().name], [made.id, 3, null]);
await people.manage(made.id, 'rename', 'Nhóm thử');
await people.manage(made.id, 'add', ['binh']);
await people.manage(made.id, 'mute', true);
await settled();
assert.deepEqual([inGroup().name, inGroup().memberCount, inGroup().muted], ['Nhóm thử', 4, true]);
server.next.push({ status: 403, message: 'Only the owner.' });
await assert.rejects(people.manage(made.id, 'takeOut', 'binh'), /Only the owner/);
await settled();
assert.equal(inGroup().memberCount, 4);
await people.leaveGroup(made.id);
await settled();
assert.ok(!now().conversations.some(({ id }) => id === made.id));
assert.equal(now().chosen, undefined);
assert.deepEqual((await people.sentFiles('an')).files.map(({ messageId, filename }) => [!!messageId, filename]), [[true, 'mo-ta-man-hinh.pdf']]);
assert.deepEqual((await people.linkedTasks('release')).map(({ title, messageId }) => [title, !!messageId]), [['Sửa nút Tải thêm', true], ['Hộp thư tải chậm khi có nhiều thông báo', true]]);
assert.deepEqual((await people.inCommon('an', 'an')).map(({ id }) => id), ['release']);

// Messages that could not be read before one's own was sent are not passed over: the chat says there is more, and nothing after the hole counts as read.
// VI: Tin chưa đọc được trước khi tin của mình được gửi thì không bị bỏ qua: cuộc trò chuyện báo còn tin, và không gì sau chỗ hở bị coi là đã đọc.
await people.markRead('release');
await settled();
const seqs = () => thread().messages.map(({ seq }) => seq);
const whole = () => seqs().every((seq, at) => !at || seq === seqs()[at - 1] + 1);
server.down.push('messages');
server.says('release', 'an', 'Tin một trong lúc mất mạng.');
server.says('release', 'an', 'Tin hai trong lúc mất mạng.');
people.setDraft('release', { text: 'Mình trả lời đây' });
people.sendMessage('release');
await settled();
assert.ok(whole(), `no hole between the messages: ${seqs().slice(-5)}`);
assert.deepEqual([thread().hasNewer, now().outgoing.length], [true, 0]);
server.down.length = 0;
await people.loadNewer('release');
assert.ok(whole());
assert.equal(thread().messages.at(-1).content, 'Mình trả lời đây');

// A chat that is opened again begins at its end, or at what came since, whatever it was opened at before. It is left as the page that shows it goes.
// VI: Mở lại một cuộc trò chuyện thì bắt đầu ở cuối, hoặc ở phần mới tới, bất kể lần trước mở ở đâu. Rời đi là khi trang đang hiện nó biến mất.
await people.markRead('release');
let leave = people.seeThread('release');
people.jumpTo('release', thread().messages.at(-20).id);
assert.ok(thread().target);
leave();
assert.deepEqual([thread().target, thread().newAfter], [undefined, undefined]);
const readTo = thread().conversation.lastReadSeq;
server.says('release', 'an', 'Tới khi chat đã đóng.');
await settled();
assert.equal(thread().newAfter, readTo, 'the line stands before what came while it was closed');
leave = people.seeThread('release');
await people.markRead('release');
leave();
assert.equal(thread().newAfter, undefined, 'read by now');
// What comes while it is looked at gets no line. VI: Tin tới lúc đang xem thì không có vạch.
leave = people.seeThread('release');
server.says('release', 'an', 'Tới khi đang xem.');
await settled();
assert.equal(thread().newAfter, undefined);
leave();
// Left unread, it begins there the next time; read on another device, it does not. VI: Rời đi khi chưa đọc thì lần sau bắt đầu ở đó; đã đọc ở thiết bị khác thì không.
assert.equal(thread().newAfter, thread().messages.at(-2).seq);
server.tells({ type: 'chat.read', conversationId: 'release', userId: 'me', seq: thread().messages.at(-1).seq });
people.seeThread('release')();
assert.equal(thread().newAfter, undefined);

// A message that cannot be led to says so. VI: Không đưa tới được một tin thì phải báo.
server.down.push('conversation', 'message', 'messages');
people.jumpTo('release', 'not loaded');
await settled();
assert.match(told.pop() ?? '', /did not answer/);
server.down.length = 0;

// A mark that turns the writing round ends a link, so what is shown is what opens. VI: Ký tự đảo chiều chữ làm liên kết kết thúc, để chữ hiện ra đúng là nơi sẽ mở.
assert.deepEqual(text.partsOf('xem https://example.com/\u202Egpj.exe', []).map(({ kind, text: words }) => [kind, words]), [['text', 'xem '], ['link', 'https://example.com/'], ['text', '\u202Egpj.exe']]);

// A session that ended keeps what was written for the same person; signing out takes everything. VI: Phiên hết hạn thì giữ phần đã viết cho đúng người đó; đăng xuất thì bỏ hết.
const signedIn = now().state;
people.setDraft('an', { text: 'viết dở' });
server.becomes({ stage: 'off', address: signedIn.address, online: false, ended: true });
assert.deepEqual([now().conversations, now().drafts.an.text], [undefined, 'viết dở']);
server.becomes(signedIn);
server.becomes({ stage: 'off', address: signedIn.address, online: false });
assert.deepEqual([now().conversations, now().drafts, now().threads], [undefined, {}, {}]);
assert.deepEqual(told, [], 'nothing of this was worth a word on the screen');

// The engine of the app reads the patterns when it builds: one it does not know closes the app. VI: Bộ chạy của app đọc các mẫu chữ khi build: mẫu lạ sẽ làm app sập.
const require = createRequire(import.meta.url);
const folder = { win32: 'win64-bin', darwin: 'osx-bin', linux: 'linux64-bin' }[process.platform];
const hermesc = fileURLToPath(new URL(`hermesc/${folder}/hermesc${process.platform === 'win32' ? '.exe' : ''}`, `file:///${require.resolve('hermes-compiler/package.json').replaceAll('\\', '/')}`));
for (const name of ['people-text', 'people']) execFileSync(hermesc, ['-dump-bytecode', '-'], { input: script(`src/${name}.generated.ts`), stdio: ['pipe', 'ignore', 'pipe'] });
// A key made with `newOnce` may have a "/" in it, which makes two folders of one name, the first of them not there. VI: Khoá tạo bằng `newOnce` có thể chứa "/", khiến một tên thành hai thư mục mà thư mục đầu không có.
assert.doesNotMatch(src('src/people-files.tsx'), /newOnce/);
// A control: the same call refuses a pattern that is wrong. VI: Đối chứng: chính lệnh đó từ chối một mẫu sai.
assert.throws(() => execFileSync(hermesc, ['-dump-bytecode', '-'], { input: 'const a = /\\p{Nothing}/u;', stdio: ['pipe', 'ignore', 'pipe'] }));
console.log('ok check-people');

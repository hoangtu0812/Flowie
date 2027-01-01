// Tries the chat between people (DTD-2336) on an Android emulator, with the made-up server that is in the app. run.mjs <name> <size> <density>. Temporary.
// VI: Chạy thử chat giữa người với người (DTD-2336) trên máy ảo Android, với máy chủ giả nằm trong app. Tạm thời.
import { execFileSync as run } from 'node:child_process'; import { mkdirSync, writeFileSync } from 'node:fs'; import { createServer } from 'node:http';
const [name, size, density] = process.argv.slice(2), OUT = `${process.env.RUNNER_TEMP}/shots/`, P = 'vn.com.bsr.flowie.mobile', sleep = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(OUT, { recursive: true });
const [W, H] = size.split('x').map(Number), DP = Number(density) / 160, tablet = name === 'tablet';
const sh = (...a) => run('adb', ['shell', ...a], { maxBuffer: 1 << 26 }).toString();
let n = 0; const shot = (what) => writeFileSync(`${OUT}${name}-${String(++n).padStart(2, '0')}-${what}.png`, run('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
const toasts = []; let want = '', now = {}, id = 0, bad = 0;
createServer((req, res) => { now = JSON.parse(new URL(req.url, 'http://x').searchParams.get('now')); if (now.toast && toasts.at(-1) !== now.toast) toasts.push(now.toast); res.end(want); }).listen(18316);
const until = async (ok, what, ms = 20000) => { const end = Date.now() + ms; while (!ok(now)) { if (Date.now() > end) { bad++; console.log(`FAIL ${what}: ${JSON.stringify(now)}`); return false; } await sleep(200); } return true; };
const tell = async (order) => { want = JSON.stringify({ id: ++id, ...order }); await until((a) => a.did === id, `order ${JSON.stringify(order)}`, 60000); await sleep(1200); };
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${more}`); };
const nodes = (...how) => { for (let i = 0; i < 6; i++) { try { sh('rm', '-f', '/sdcard/u.xml'); sh('uiautomator', 'dump', ...how, '/sdcard/u.xml'); const s = run('adb', ['exec-out', 'cat', '/sdcard/u.xml'], { maxBuffer: 1 << 26 }).toString(); const all = [...s.matchAll(/<node [^>]*>/g)].map(([m]) => { const g = (k) => (m.match(new RegExp(` ${k}="([^"]*)"`))?.[1] ?? '').replaceAll('&#10;', '\n').replaceAll('&amp;', '&').replaceAll('&quot;', '"'); const [x, y, X, Y] = g('bounds').match(/-?\d+/g).map(Number); return { text: g('text'), what: g('content-desc'), cls: g('class').split('.').pop(), press: g('clickable') === 'true', enabled: g('enabled') === 'true', pkg: g('package'), box: [x, y, X, Y] }; }); if (all.length) return all; } catch { /* again */ } } return []; };
const find = (re) => nodes().filter((one) => (re.test(one.text) || re.test(one.what)) && one.box[3] - one.box[1] > 4).sort((a, b) => b.press - a.press);
const tap = (x, y) => sh('input', 'tap', `${Math.round(x)}`, `${Math.round(y)}`);
async function press(re) { for (let i = 0; i < 4; i++) { const [one] = find(re); if (one) { tap((one.box[0] + one.box[2]) / 2, (one.box[1] + one.box[3]) / 2); await sleep(1500); return one; } await sleep(700); } bad++; console.log(`FAIL no ${re}: ${nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(0, 900)}`); }
// The dump lists covered screens too, lowest first: the last box is the one on top. VI: Bản dò có cả màn bị che, màn dưới cùng trước: ô cuối là ô trên cùng.
const box = () => nodes().filter((one) => one.cls === 'EditText').at(-1);
const keyboardDown = async () => { if (/mInputShown=true/.test(sh('dumpsys', 'input_method'))) { sh('input', 'keyevent', '4'); await sleep(1500); } };
const typed = async (words) => { const b = box(); tap((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2); for (let i = 0; i < 20 && !/mInputShown=true/.test(sh('dumpsys', 'input_method')); i++) await sleep(1000); await sleep(2500); sh('input', 'text', words.replaceAll(' ', '%s')); await sleep(1200); };
const X = tablet ? W * 0.75 : W / 2;
const drag = async (from, to, ms = 500) => { sh('input', 'swipe', `${Math.round(X)}`, `${Math.round(H * from)}`, `${Math.round(X)}`, `${Math.round(H * to)}`, `${ms}`); await sleep(1500); };
const there = (re) => find(re).map(({ box: [, y, , Y] }) => [Math.round(y / DP), Math.round(Y / DP)]);
const numbers = () => nodes().flatMap((one) => { const [, at] = /^Ghi chú số (\d+) của tuần trước\.$/.exec(one.text) ?? []; return at ? [{ at: Number(at), y: one.box[1] / DP }] : []; });

sh('settings', 'put', 'system', 'accelerometer_rotation', '0'); sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1'); for (const one of ['transition', 'window']) sh('settings', 'put', 'global', `${one}_animation_scale`, '0');
sh('wm', 'size', size); sh('wm', 'density', density); sh('pm', 'grant', P, 'android.permission.POST_NOTIFICATIONS'); sh('am', 'force-stop', P); sh('am', 'start', '-n', `${P}/.MainActivity`);
await until((a) => a.loaded, 'the app begins', 120000);

// The list. VI: Danh sách.
await tell({ settings: { language: 'vi', theme: 'light' }, people: true });
const rows = find(/^(Phát hành app|Đỗ Hoài An|Mạc Kim Chi|Tạ Quang Dũng), /);
check('four chats, newest first', rows.length === 4, JSON.stringify(rows.sort((a, b) => a.box[1] - b.box[1]).map(({ what }) => what)));
shot('danh-sach');
await press(/^Chưa đọc/); check('only those not read', find(/^(Phát hành app|Đỗ Hoài An|Mạc Kim Chi|Tạ Quang Dũng), /).length === 3); await press(/^Tất cả$/);

// The chat opens at what is new. VI: Chat mở ở chỗ tin mới.
await press(/^Phát hành app, /); await until((a) => a.messages >= 50, 'the chat is read'); await sleep(2500);
check('the line of new messages is in sight', there(/^Tin mới$/).length === 1, JSON.stringify(there(/^Tin mới$/)));
check('the newest is in sight', there(/^Chiều họp lúc 14 giờ/).length === 1); shot('chat-mo');
check('it was marked as read', now.read === 78, `${now.read}`);

// Older ones come in above and nothing jumps. VI: Tin cũ vào phía trên và không gì nhảy chỗ.
const begun = now.messages; let last; const jumps = [];
for (let i = 0; i < 60 && (now.older || i < 3 || (last ?? 99) > 1); i++) { await drag(0.35, 0.6, 700); const seen = numbers(); if (seen.length) { const top = Math.min(...seen.map(({ at }) => at)), bottom = Math.max(...seen.map(({ at }) => at)); if (last !== undefined && bottom < last) jumps.push([last, top, bottom]); last = top; } if (i === 1) shot('cuon-len'); }
check('going up, every screen joins the one before', !jumps.length && last === 1, `${begun} then ${now.messages} messages, top is ${last}, gaps ${JSON.stringify(jumps)}`); shot('dau-chat');

// Somebody writes while older ones are read. VI: Có người viết khi đang đọc tin cũ.
const before = numbers(); await tell({ says: ['release', 'binh', 'Mình tới rồi.'] });
const after = numbers(); const moved = before.flatMap(({ at, y }) => { const one = after.find((other) => other.at === at); return one ? [Math.round(one.y - y)] : []; });
check('the place is kept', moved.length > 0 && moved.every((by) => Math.abs(by) <= 2), JSON.stringify(moved));
check('the button counts it', find(/^1 tin mới/).length > 0); shot('nut-tin-moi'); await press(/^1 tin mới/); await sleep(1500);
check('it leads to the end', there(/^Mình tới rồi\.$/).length === 1); await until((a) => a.read === 79, 'read at the end');

// At the end the list follows. VI: Ở cuối thì danh sách đi theo.
await tell({ says: ['release', 'an', 'Ok, gặp nhau ở phòng 3.'] }); check('at the end it follows', there(/^Ok, gặp nhau ở phòng 3\.$/).length === 1);
await tell({ tells: { type: 'chat.typing', conversationId: 'release', userId: 'an' } }); check('who is typing is said', find(/An đang nhập/).length === 1);

// Writing, with the keyboard on the screen. VI: Viết, khi bàn phím đang hiện.
await typed('chao ca nha'); shot('ban-phim');
const key = box(), end = there(/^Ok, gặp nhau ở phòng 3\.$/); check('the newest stays above the box', end.length === 1 && end[0][1] * DP <= key.box[1], JSON.stringify([end, key.box]));
await press(/^Gửi$/); await until((a) => !a.outgoing.length && /^chao ca nha$/i.test(a.last), 'sent'); check('the box is empty', /^(|Nhắn tin|Tin nhắn|Nhắn cho.*)$/.test(box().text), JSON.stringify(box().text)); check('what was sent is in sight', there(/^chao ca nha$/i).length === 1); shot('da-gui');

// The answer is lost: it waits, and is there once. VI: Mất câu trả lời: tin chờ, và chỉ có một.
await tell({ next: ['lost'] }); await typed('tin hai'); await press(/^Gửi$/); check('it waits', now.outgoing.length === 1 && find(/^Đang gửi…$/).length === 1, JSON.stringify(now)); await until((a) => !a.outgoing.length, 'sent again by itself'); await sleep(1200); check('there once', find(/^tin hai$/i).length === 1, `${now.sends} sends`);
await tell({ next: [{ status: 403, message: 'Bạn không còn trong nhóm.' }] }); await typed('tin ba'); await press(/^Gửi$/); check('a refusal says why', find(/^Chưa gửi được\. Bạn không còn trong nhóm\.$/).length === 1); shot('bi-tu-choi'); await press(/^Gửi lại$/); await until((a) => !a.outgoing.length, 'sent when asked');

// The quote leads to what it quotes. VI: Trích dẫn dẫn tới tin gốc.
await keyboardDown();
for (let i = 0; i < 12 && !find(/Nút Tải thêm bị lệch/).some((one) => one.press); i++) await drag(0.35, 0.55); shot('trich-dan-anh-task');
const quote = find(/Nút Tải thêm bị lệch/).find((one) => one.press); if (quote) { tap((quote.box[0] + quote.box[2]) / 2, (quote.box[1] + quote.box[3]) / 2); await sleep(900); shot('toi-tin-goc'); const at = there(/^Nút Tải thêm bị lệch trên máy tính bảng, xem ảnh nhé\.$/); check('the quote leads there', at.length > 0, JSON.stringify(at)); } else check('a quote to press', false, nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(0, 600));

// The others, then search, dark and large. VI: Các cuộc khác, rồi tìm kiếm, nền tối và chữ lớn.
if (!tablet) { sh('input', 'keyevent', '4'); await sleep(1500); check('Back leads to the list', now.stack.at(-1) === 'people' && now.chosen === undefined, JSON.stringify(now.stack)); }
await press(/^Đỗ Hoài An, /); await sleep(1500); check('the start of a short chat', find(/^Thiết kế · Đây là đầu cuộc trò chuyện/).length === 1); check('a file', find(/mo-ta-man-hinh\.pdf/).length > 0); shot('chat-rieng');
if (tablet) check('beside the list, in place', now.stack.filter((one) => one === 'talk').length === 1, JSON.stringify(now.stack)); else { sh('input', 'keyevent', '4'); await sleep(1200); }
await press(/^Tạ Quang Dũng, /); await sleep(1500); check('one who left can be read only', find(/đã rời workspace/).length === 1 && !nodes().some((one) => one.cls === 'EditText' && /Nhắn cho/.test(one.what))); shot('da-roi');
await tell({ settings: { language: 'en', theme: 'dark' }, people: true }); shot('danh-sach-toi');
const search = box(); tap((search.box[0] + search.box[2]) / 2, (search.box[1] + search.box[3]) / 2); await sleep(3000); sh('input', 'text', 'hop'); await sleep(2500); shot('tim'); check('search says what it found', find(/^Messages$|^Nothing found/).length > 0);
sh('settings', 'put', 'system', 'font_scale', '1.5'); await sleep(4000); await tell({ settings: { language: 'vi', theme: 'dark' }, people: true }); shot('danh-sach-chu-lon'); await press(/^Phát hành app, /); await sleep(2500); shot('chat-chu-lon');
check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
console.log(`${bad} failed`); process.exit(bad ? 1 : 0);

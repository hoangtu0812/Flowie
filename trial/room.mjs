// Tries the PM's room of DTD-2470 on an Android emulator, with the made-up computer that is in the app. room.mjs <phone|wide>. Temporary.
// VI: Chạy thử phòng PM của DTD-2470 trên máy ảo Android, với máy tính giả nằm trong app. Tạm thời.
import { execFileSync as run } from 'node:child_process'; import { mkdirSync, writeFileSync } from 'node:fs'; import { createServer } from 'node:http';
const which = process.argv[2], OUT = `${process.env.RUNNER_TEMP}/shots/`, P = 'vn.com.bsr.flowie.mobile', sleep = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(OUT, { recursive: true });
const sh = (...a) => run('adb', ['shell', ...a], { maxBuffer: 1 << 26 }).toString();
let n = 0, look = ''; const shot = (what) => writeFileSync(`${OUT}${look}-${String(++n).padStart(2, '0')}-${what}.png`, run('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
let want = '', now = {}, id = 0, bad = 0;
createServer((req, res) => { now = JSON.parse(new URL(req.url, 'http://x').searchParams.get('now')); res.end(want); }).listen(18316);
const until = async (ok, what, ms = 20000) => { const end = Date.now() + ms; while (!ok(now)) { if (Date.now() > end) { bad++; console.log(`FAIL ${what}: ${JSON.stringify(now)}`); return false; } await sleep(200); } return true; };
const tell = async (order) => { want = JSON.stringify({ id: ++id, ...order }); await until((a) => a.did === id, `order ${JSON.stringify(order)}`, 60000); await sleep(1800); };
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${ok ? '' : more}`); };
const nodes = () => { for (let i = 0; i < 6; i++) { try { sh('rm', '-f', '/sdcard/u.xml'); sh('uiautomator', 'dump', '/sdcard/u.xml'); const s = run('adb', ['exec-out', 'cat', '/sdcard/u.xml'], { maxBuffer: 1 << 26 }).toString(); const all = [...s.matchAll(/<node [^>]*>/g)].map(([m]) => { const g = (k) => (m.match(new RegExp(` ${k}="([^"]*)"`))?.[1] ?? '').replaceAll('&#10;', '\n').replaceAll('&quot;', '"').replaceAll('&amp;', '&'); const [x, y, X, Y] = g('bounds').match(/-?\d+/g).map(Number); return { text: g('text'), what: g('content-desc'), press: g('clickable') === 'true', on: g('enabled') === 'true', box: [x, y, X, Y] }; }); if (all.length) return all; } catch { /* again */ } } return []; };
const hits = (all, re) => all.filter((one) => (re.test(one.text) || re.test(one.what)) && one.box[3] - one.box[1] > 4 && one.box[2] > one.box[0]);
const find = (re) => hits(nodes(), re);
const words = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(0, 1400);
const tap = (x, y) => sh('input', 'tap', `${Math.round(x)}`, `${Math.round(y)}`);
// A covered page is listed before the one on top of it, so the last is the one that can be pressed. VI: Trang bị che đứng trước trang nằm trên nó, nên cái cuối là cái bấm được.
const press = async (re) => { for (let i = 0; i < 4; i++) { const one = find(re).at(-1); if (one) { tap((one.box[0] + one.box[2]) / 2, (one.box[1] + one.box[3]) / 2); await sleep(1600); return true; } await sleep(800); } bad++; console.log(`FAIL no ${re}: ${words()}`); return false; };
const answers = () => now.calls.filter(([name]) => name === 'mobile.answerFlow').map(([, job, , option]) => `${job} ${option}`).join(', ');
const top = () => now.stack.at(-1);
const shape = (name, size, density, font = '1.0') => { look = name; sh('wm', 'size', size); sh('wm', 'density', density); sh('settings', 'put', 'system', 'font_scale', font); };
const begin = async () => { sh('pm', 'clear', P); sh('pm', 'grant', P, 'android.permission.POST_NOTIFICATIONS'); want = ''; id = 0; now = {}; sh('am', 'start', '-n', `${P}/.MainActivity`); await until((a) => a.loaded, 'the app begins', 120000); await sleep(1500); };
const thread = (job) => ({ name: 'room', desk: 'shop::C:/mau/shop', job });

sh('settings', 'put', 'system', 'accelerometer_rotation', '0'); for (const one of ['transition', 'window']) sh('settings', 'put', 'global', `${one}_animation_scale`, '0');
sh('pm', 'grant', P, 'android.permission.POST_NOTIFICATIONS');
const VI = { language: 'vi', theme: 'light' };

const calls = (name) => now.calls.filter(([one]) => one === name);
const diff = async (where) => { await press(/src\/orders\/list\.tsx|^list\.tsx/); await until(() => calls('mobile.jobDiff').length >= 1, `${where}: the file is read`); await sleep(1500); const [, desk, job, commit, path] = calls('mobile.jobDiff').at(-1) ?? []; check(`${where}: of that job, at that commit`, desk === 'shop::C:/mau/shop' && !!job && commit === 'a1b2c3d4e5f6' && path === 'src/orders/list.tsx', JSON.stringify(calls('mobile.jobDiff'))); check(`${where}: read only`, find(/Đặt ngay/).length > 0 && !find(/^(Đưa|Bỏ).*(commit|file này)/).length, words()); };
if (which === 'phone') {
   shape('dien-thoai', '1080x2340', '420'); await begin();
   await tell({ settings: VI, names: ['plan'], fresh: true }); shot('ke-hoach');
   sh('input', 'swipe', '540', '900', '540', '1900', '300'); await sleep(1200); shot('ke-hoach-tren');
   const seen = []; for (let i = 0; i < 4; i++) { seen.push(words()); sh('input', 'swipe', '540', '1500', '540', '1000', '300'); await sleep(900); } const plan = seen.join(' ');
   for (const [what, re] of [['what changed', /đổi · Khách lọc được đơn theo ngày\./], ['what was taken out', /bỏ · /], ['why a step is left out', /chỉ đổi giao diện, không đụng dữ liệu/], ['the folder is behind', /cũ hơn main ít nhất 3 commit/], ['the files expected', /Dự kiến sửa: 3 file/]]) check(`the plan says ${what}`, re.test(plan), plan);
   await press(/^Dự kiến sửa: 3 file$/); check('and lists them', find(/^src\/orders\/query\.ts$/).length > 0, words()); shot('ke-hoach-file');
   await tell({ names: ['bot'], fresh: true }); check('the bot is quoted', find(/^Code ghi: “Chạy lại bài thử/).length > 0, words()); shot('bot-ly-do');
   await tell({ names: ['merge'], fresh: true }); shot('the-gop'); await press(/^Xem thay đổi$/); check('the card leads to the changes', top() === 'room merge' && find(/3 file|4 file/).length > 0 && find(/bí mật, không hiện: 1/).length > 0, `${top()} ${words()}`); shot('thay-doi');
   await diff('phone'); shot('mot-file'); await press(/^File sau$|^File kế tiếp$|^File tiếp theo$/); await until(() => calls('mobile.jobDiff').length >= 2, 'the next file is read the same way');
   await tell({ names: ['deploy'], fresh: true }); check('a deploy has it too', find(/^Xem thay đổi$/).length > 0, words()); shot('deploy');
   await tell({ names: ['done'], fresh: true }); await press(/^Xem thay đổi$/); check('and a finished job', top() === 'room done' && find(/list\.tsx/).length > 0, `${top()} ${words()}`); shot('da-xong');
   // A computer from before this sends none of it. VI: Máy tính từ trước phần này không gửi gì trong số đó.
   await tell({ names: ['merge', 'bot'] }); check('an older computer: no way in, no fault', !find(/^Xem thay đổi$/).length && !find(/ ghi: “/).length && find(/Gộp bằng nút trên máy tính/).length > 0, words()); shot('may-cu');
   await tell({ names: ['merge'], route: thread('merge') }); check('nor the tab', !find(/^Thay đổi$/).length && find(/^Sơ đồ$/).length > 0, words());
   await tell({ settings: { language: 'vi', theme: 'dark' }, names: ['plan'], fresh: true }); shot('toi-ke-hoach'); await tell({ names: ['merge'], route: { ...thread('merge'), changes: true }, fresh: true }); shot('toi-thay-doi');
   await tell({ settings: { language: 'en', theme: 'light' }, names: ['plan'], fresh: true }); shot('anh-ke-hoach'); await tell({ names: ['bot', 'merge'], fresh: true }); shot('anh-bot-gop');
   shape('chu-lon', '1080x2340', '420', '2.0'); await begin(); await tell({ settings: VI, names: ['plan'], fresh: true }); shot('ke-hoach'); await tell({ names: ['merge'], route: { ...thread('merge'), changes: true }, fresh: true }); shot('thay-doi');
} else {
   for (const [name, size, density] of [['may-gap', '1768x2208', '420'], ['may-tinh-bang-ngang', '2560x1600', '320'], ['may-tinh-bang-doc', '1600x2560', '320']]) {
      shape(name, size, density); await begin(); await tell({ settings: VI, names: ['merge', 'run'], fresh: true }); await press(/^Xem thay đổi$/); check(`${name}: the changes stand beside the room`, top() === 'room' || find(/^Xem thay đổi$/).length > 0, `${top()} ${words()}`); check(`${name}: with the files`, find(/list\.tsx/).length > 0, words()); shot('thay-doi');
      await press(/^Trao đổi$/); await press(/^Xem thay đổi$/); check(`${name}: a second press leads there again`, find(/list\.tsx/).length > 0, words());
      await diff(name); shot('mot-file');
      await tell({ names: ['plan', 'run'], fresh: true }); shot('ke-hoach');
   }
}
console.log(bad ? `${bad} failed` : 'all ok'); process.exit(bad ? 1 : 0);

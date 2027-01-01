// Tries the PM's room of DTD-2469 on an Android emulator, with the made-up computer that is in the app. room.mjs <phone|wide>. Temporary.
// VI: Chạy thử phòng PM của DTD-2469 trên máy ảo Android, với máy tính giả nằm trong app. Tạm thời.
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

if (which === 'phone') {
   shape('dien-thoai', '1080x2340', '420'); await begin();
   // Where a job stands. VI: Việc đang ở đâu.
   await tell({ settings: VI, names: ['stuck', 'run'] });
   check('the strip says step, round and minutes', find(/bước 1\/3 · vòng 2 · 1[23] phút/).length > 0, words()); shot('phong');
   // A merge that is stuck is answered here, and stopping asks first. VI: Gộp bị kẹt thì trả lời được ở đây, và dừng thì hỏi trước.
   check('a stuck merge has its answers and its pull request', find(/^Hiện lại thẻ gộp$/).length > 0 && find(/^Dừng quy trình$/).length > 0 && find(/^Pull request #212$/).length > 0, words());
   check('and is not sent to a button that is not there', !find(/Gộp bằng nút trên máy tính/).length);
   await press(/^Dừng quy trình$/); check('one tap ends nothing', answers() === '', answers()); check('it asks', find(/^Dừng hẳn KV-140\?$/).length > 0 && find(/không tiếp tục lại được/).length > 0, words()); shot('hoi-lai');
   await press(/^Không dừng$/); check('kept, nothing was sent', answers() === '' && !find(/^Dừng hẳn KV-140\?$/).length, answers());
   await press(/^Dừng quy trình$/); await press(/^Dừng hẳn$/); await until(() => answers() === 'stuck stop', 'the second press ends it, once'); await sleep(1500); check('the room says it was given up', find(/KV-140 đã bị bỏ|KV-140.*bỏ/).length > 0, words()); shot('da-dung');
   // The merge card comes back and has no button here. VI: Thẻ gộp hiện lại và ở đây không có nút gộp.
   await tell({ names: ['stuck'] }); await press(/^Hiện lại thẻ gộp$/); await until(() => answers() === 'stuck again', 'again is sent'); await sleep(1800);
   check('the merge itself stays with the computer', find(/Gộp bằng nút trên máy tính/).length > 0 && !find(/^(Gộp|Trả lại Code|Dừng quy trình)$/).length, words()); check('with its goal', find(/^Phí giao hàng tính theo vùng của khách\.$/).length > 0, words()); shot('the-gop');
   // In the thread. VI: Trong luồng việc.
   await tell({ names: ['stuck', 'run'], route: thread('stuck') }); check('the thread is a page with the card on it', top() === 'room stuck' && find(/^Hiện lại thẻ gộp$/).length > 0, `${top()} ${words()}`); shot('luong-bi-ket');
   check('no hint of a box that is not there', !find(/trả lời ở ô dưới|trả lời vào ô bên dưới/).length); await press(/^Sơ đồ$/); check('also on the chart', find(/^Hiện lại thẻ gộp$/).length > 0, words()); shot('luong-so-do');
   await press(/^Dừng quy trình$/); await press(/^Dừng hẳn$/); await until(() => answers() === 'stuck stop', 'stopped from the thread, once'); await sleep(1500); shot('luong-da-dung');
   await tell({ names: ['bot'], route: thread('bot') }); check('a command can be allowed in the thread', find(/^pnpm test --filter export$/).length > 0, words()); shot('luong-xin-lenh');
   await press(/^Cho chạy lần này$/); await until((a) => a.calls.filter(([name]) => name === 'chat.answer').length === 1 && a.calls.find(([name]) => name === 'chat.answer')[3].decision === 'allow', 'allowed once'); await sleep(1500); check('and says so', find(/^Đã cho chạy một lần|Đã cho chạy/).length > 0, words()); shot('luong-da-cho');
   await tell({ names: ['choose'], route: thread('choose') }); shot('luong-goi-y'); await press(/^Trả lời trong phòng$/); check('a question with suggestions leads to its card in the room', top() === 'room c1' && find(/^Sau 1 giờ$/).length > 0, `${top()} ${words()}`); shot('phong-goi-y');
   await tell({ names: ['deploy'], route: thread('deploy') }); check('a deploy says what it is for', find(/^Trang đơn hàng mở dưới một giây với 200 đơn\.$/).length > 0 && find(/^Pull request #209$/).length > 0, words()); shot('luong-deploy');
   await press(/^(Cho deploy|Deploy)$/); check('and is asked once more', answers() === '' && find(/^Deploy ngay$/).length > 0, `${answers()} ${words()}`); shot('hoi-deploy');
   await tell({ names: ['run'], route: thread('run') }); check('the thread says step, round and minutes', find(/^bước 1\/3 · vòng 2 · 1[2-9] phút$/).length > 0, words()); check('no card when nothing waits', !find(/^(Trả lời trong phòng|Dừng quy trình)$/).length); shot('luong-dang-chay');
   // How a job ended. VI: Việc kết thúc ra sao.
   await tell({ names: ['done', 'plain', 'given'] }); check('two jobs end with a card, the one given up with a line', find(/^Xong: KV-120 /).length > 0 && find(/^Xong: KV-121 /).length > 0 && !find(/^Xong: KV-118/).length && find(/KV-118/).length > 0, words());
   check('what, where, how long', find(/^Mất 2 giờ 5 phút, 2 vòng review$/).length > 0 && find(/^Đã deploy, theo báo cáo của bot Deploy$/).length > 0 && find(/^Chưa deploy\. /).length > 0 && find(/^Mất 12 phút$/).length > 0, words()); shot('ket-qua');
   await press(/^Xem luồng việc$/); check('and lead to the thread', /^room (done|plain)$/.test(top()), top()); shot('luong-da-xong');
   // The page of a flow from before the PM. VI: Màn Quy trình từ trước khi có PM.
   await tell({ names: ['stuck'], before: true, route: { name: 'flow', worktreeId: 'shop::C:/mau/shop', runId: 'stuck' } }); await press(/^Dừng quy trình$/); check('the old page asks too', answers() === '' && find(/^Dừng hẳn /).length > 0, `${answers()} ${words()}`); shot('quy-trinh-hoi-lai'); await press(/^Dừng hẳn$/); await until(() => answers() === 'stuck stop', 'and then stops it, once');
   // Dark, English, large letters. VI: Nền tối, tiếng Anh, chữ lớn.
   await tell({ settings: { language: 'vi', theme: 'dark' }, names: ['stuck', 'run', 'bot'] }); shot('toi-phong'); await tell({ names: ['deploy'], route: thread('deploy') }); shot('toi-luong'); await tell({ names: ['done', 'plain'] }); shot('toi-ket-qua');
   await tell({ settings: { language: 'en', theme: 'light' }, names: ['stuck', 'run'] }); shot('anh-phong'); await press(/^Stop the flow$/); shot('anh-hoi-lai'); await press(/^Keep it$/); await tell({ names: ['done', 'plain'] }); shot('anh-ket-qua');
   shape('chu-lon', '1080x2340', '420', '2.0'); await begin(); await tell({ settings: VI, names: ['stuck', 'run'] }); shot('phong'); await press(/^Dừng quy trình$/); shot('hoi-lai'); await tell({ names: ['stuck'], route: thread('stuck') }); shot('luong'); await tell({ names: ['done'] }); shot('ket-qua');
   shape('man-nho', '1080x2100', '540'); await begin(); await tell({ settings: VI, names: ['stuck', 'run'] }); shot('phong'); await tell({ names: ['deploy'], route: thread('deploy') }); shot('luong');
} else {
   for (const [name, size, density, both] of [['may-gap', '1768x2208', '420', true], ['may-tinh-bang-ngang', '2560x1600', '320', true], ['may-tinh-bang-doc', '1600x2560', '320', true]]) {
      shape(name, size, density); await begin(); await tell({ settings: VI, names: ['stuck', 'run', 'bot'] }); shot('phong');
      check(`${name}: step and round`, find(/bước 1\/3 · vòng 2 · 1[2-9] phút/).length > 0, words());
      await tell({ names: ['stuck', 'run'], route: { ...thread('stuck') } }); shot('phong-va-luong'); check(`${name}: the question stands once, in the room beside the thread`, find(/^Hiện lại thẻ gộp$/).length === 1 || find(/^Hiện lại thẻ gộp$/).filter(({ press: can }) => can).length === 1, JSON.stringify(find(/^Hiện lại thẻ gộp$/)));
      await press(/^Dừng quy trình$/); check(`${name}: it asks`, answers() === '' && find(/^Dừng hẳn KV-140\?$/).length > 0, words()); shot('hoi-lai'); await press(/^Không dừng$/);
      await tell({ names: ['done', 'plain', 'run'] }); shot('ket-qua'); await tell({ names: ['deploy', 'choose'] }); shot('deploy-va-goi-y');
      if (both) { await tell({ settings: { language: 'en', theme: 'dark' }, names: ['stuck', 'run'], route: thread('run') }); shot('toi-anh'); }
   }
}
console.log(bad ? `${bad} failed` : 'all ok'); process.exit(bad ? 1 : 0);

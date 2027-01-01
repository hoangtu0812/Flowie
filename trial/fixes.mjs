// What the reading of #862 found (DTD-2336). Temporary. VI: Các lỗi từ bản đọc soát #862 (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-1200);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const hold = async (re) => { let one; for (let i = 0; i < 5 && !(one = find(re).at(-1)); i++) await sleep(1000); if (!one) { bad++; console.log(`FAIL nothing to hold: ${re} ${names()}`); return; } const [x, y] = middle(one).map(String); sh('input', 'swipe', x, y, x, y, '900'); await sleep(1800); };
   const pressTop = async (re) => { for (let i = 0; i < 4; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1500); return one; } await sleep(700); } bad++; console.log(`FAIL no ${re}: ${names()}`); };
   await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); await pressTop(/^Phát hành app, /); await until((a) => a.read === 78, 'read to the end'); await sleep(1500);
   await tell({ settings: { language: 'en', theme: 'light' } }); await sleep(3000); shot('doi-ngon-ngu'); check('the chat is still open in another language', find(/^Message to Phát hành app$/).length > 0 && find(/^Chiều họp lúc 14 giờ/).length > 0, names());
   await tell({ settings: { language: 'vi', theme: 'light' } }); await sleep(3000); check('and back', find(/^Tin nhắn tới Phát hành app$|^Nhắn tới Phát hành app$|^Tin gửi Phát hành app$|Chiều họp lúc 14 giờ/).length > 0, names());
   await tell({ tells: { type: 'chat.typing', conversationId: 'release', userId: 'an' } }); shot('dang-go'); check('who is typing is said', find(/An đang nhập/).length === 1);
   await typed('xem http://localhost:3000/a'); await press(/^Gửi$/); await until((a) => !a.outgoing.length && a.sends === 1, 'the message is sent'); await keyboardDown(); const link = find(/^xem http:\/\/localhost/).at(-1); if (link) { tap(link.box[0] + (link.box[2] - link.box[0]) * 0.7, (link.box[1] + link.box[3]) / 2); await sleep(2000); } shot('localhost'); check('an address of the computer is explained, not opened', find(/điện thoại không mở được/).length > 0, names()); sh('input', 'keyevent', '4'); await sleep(1500);
   sh('input', 'keyevent', '4'); await sleep(1500); await typed('60'); await sleep(2500); shot('tim'); const hit = find(/Ghi chú số 60 của/).at(-1); check('the old message is found', !!hit, names());
   if (hit) { tap(...middle(hit)); await sleep(3500); await keyboardDown(); shot('tin-cu'); check('opened at an old message, nothing counts as new', find(/^Ghi chú số 60 của/).length > 0 && !find(/^\d+ tin mới/).length && find(/tin mới nhất$/).length > 0, names()); await tell({ says: ['release', 'an', 'Tin sau cùng.'] }); check('one that comes now is counted', find(/^1 tin mới/).length > 0, names()); }
   sh('input', 'keyevent', '4'); await sleep(1500); { const b = box(); tap(...middle(b)); await sleep(2500); sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'keyevent', '67'); sh('input', 'keyevent', '67'); sh('input', 'text', '5'); await sleep(2500); }
   const old = find(/Ghi chú số 5 của/).at(-1); check('a much older one is found', !!old, names()); if (old) { tap(...middle(old)); await sleep(3500); await keyboardDown(); await pressTop(/^Thông tin$/); await pressTop(/^Tìm$/); await typed('60'); await sleep(2500); await pressTop(/Ghi chú số 60 của/); await sleep(3500); await keyboardDown(); shot('sang-trang-khac'); check('on another page what was there before is not new', find(/^Ghi chú số 60 của/).length > 0 && !find(/^\d+ tin mới/).length && find(/tin mới nhất$/).length > 0, names()); }
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./fixes.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

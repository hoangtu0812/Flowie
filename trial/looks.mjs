// Pictures of every new screen in both themes (DTD-2336). Temporary. VI: Ảnh các màn mới ở cả hai giao diện (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-900);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const hold = async (re) => { const one = find(re).at(-1); if (!one) { bad++; console.log(`FAIL nothing to hold: ${re} ${names()}`); return; } const [x, y] = middle(one).map(String); sh('input', 'swipe', x, y, x, y, '900'); await sleep(1800); };
   const pressTop = async (re) => { for (let i = 0; i < 4; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1500); return one; } await sleep(700); } bad++; console.log(`FAIL no ${re}: ${names()}`); };
   const back = async () => { sh('input', 'keyevent', '4'); await sleep(1500); };
   const typing = { type: 'chat.typing', conversationId: 'release', userId: 'an' };
   for (const theme of ['light', 'dark']) {
      const pic = (what) => shot(`${theme}-${what}`);
      await tell({ settings: { language: 'vi', theme }, people: true }); await sleep(1500); pic('danh-sach');
      const pills = ['Tất cả', 'Chưa đọc', 'Nhóm'].map((one) => find(new RegExp(`^${one}`)).filter((n) => n.press)[0]); check(`${theme}: three filters apart from each other`, pills.every(Boolean) && pills[0].box[2] < pills[1].box[0] && pills[1].box[2] < pills[2].box[0], JSON.stringify(pills.map((one) => one?.box)));
      await pressTop(/^Nhóm$/); pic('loc-nhom'); await pressTop(/^Tất cả$/); await tell({ tells: typing }); pic('dang-go-danh-sach');
      await pressTop(/^Phát hành app, /); await sleep(3000); await tell({ tells: typing }); pic('dang-go'); await sleep(6000); pic('chat-nhom');
      await drag(0.35, 0.65); pic('the-task'); check(`${theme}: the task says who and when`, nodes().some((n) => /Hộp thư tải chậm/.test(n.text + n.what)) && find(/^Hạn /).length > 0, names());
      await hold(/^Nút Tải thêm bị lệch|^Chiều họp lúc 14 giờ/); pic('giu-tin-nguoi-khac'); await back();
      await pressTop(/^Thông tin$/); await sleep(1500); pic('thong-tin-nhom'); await back();
      await typed('Minh nho roi'); await pressTop(/^Gửi$/); await until((a) => !a.outgoing.length, 'sent'); await keyboardDown(); await sleep(1500); await hold(/^Minh nho roi$/i); pic('giu-tin-minh'); await pressTop(/^Tạo task$/); await sleep(1500); pic('tao-task'); await keyboardDown(); await back();
      await tell({ people: true }); await pressTop(/^Chat mới$/); await sleep(1500); pic('chat-moi'); await back();
   }
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./looks.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

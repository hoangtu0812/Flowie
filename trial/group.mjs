// New chats, groups and mentions (DTD-2336). Temporary. VI: Chat mới, nhóm và nhắc tên (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-1200);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const hold = async (re) => { const one = find(re).at(-1); if (!one) { bad++; console.log(`FAIL nothing to hold: ${re} ${names()}`); return; } const [x, y] = middle(one).map(String); sh('input', 'swipe', x, y, x, y, '900'); await sleep(1800); };
   // The top screen is listed last. VI: Màn trên cùng được liệt kê cuối.
   const pressTop = async (re) => { for (let i = 0; i < 4; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1500); return one; } await sleep(700); } bad++; console.log(`FAIL no ${re}: ${names()}`); };
   const boxes = () => nodes().filter((n) => n.cls === 'CheckBox').map((n) => n.what.split(',')[0]);
   const tops = (re) => find(re).sort((a, b) => b.box[1] - a.box[1]);
   const onScreen = (one) => one && one.box[0] >= 0 && one.box[2] <= W && one.box[3] <= H;
   await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); shot('danh-sach-nut-moi');
   let plus; for (let i = 0; i < 10 && !(plus = find(/^Chat mới$/)[0]); i++) await sleep(1000); check('the round button is on the screen and large enough', onScreen(plus) && (plus.box[2] - plus.box[0]) / DP >= 48, JSON.stringify(plus?.box));
   await pressTop(/^Chat mới$/); await sleep(1500); shot('chat-moi'); check('those who can be written to, and none who left', find(/^Hồ Tuyết Lan/).length > 0 && find(/^Phan Gia Khiêm/).length > 0 && boxes().length === 5, names());
   await typed('lan'); await sleep(800); check('the search leaves the ones asked for', boxes().join() === 'Hồ Tuyết Lan', boxes().join()); await pressTop(/^Hồ Tuyết Lan/); await keyboardDown(); await pressTop(/^Xoá chữ tìm kiếm$/);
   await sleep(800); await pressTop(/^Phan Gia Khiêm/); await sleep(800); shot('khac-workspace'); check('two without a workspace in common make no group', find(/không cùng ở workspace nào/).length > 0, names());
   await pressTop(/^Bỏ Phan Gia Khiêm$/); await pressTop(/^Mạc Kim Chi/); await sleep(800); check('two are chosen', find(/^Đã chọn 2$/).length > 0 && find(/^Tên nhóm \(không bắt buộc\)$/).length > 0, names()); shot('da-chon-2');
   const field = nodes().filter((n) => n.cls === 'EditText').at(-1); tap((field.box[0] + field.box[2]) / 2, (field.box[1] + field.box[3]) / 2); await sleep(3500); sh('input', 'text', 'nhom%sthu'); await sleep(1000); shot('ten-nhom'); const make = tops(/^Tạo nhóm$/)[0]; check('the button stays above the keyboard', onScreen(make), JSON.stringify(make?.box)); await pressTop(/^Tạo nhóm$/); await sleep(2000);
   check('the group opens', find(/^nhom thu$/i).length > 0 && find(/^3 thành viên/).length > 0, names()); shot('nhom-moi'); await keyboardDown();
   await typed('chao @'); await sleep(800); shot('goi-y-ten'); check('the names of the group are offered, and nobody else', find(/^Nhắc Hồ Tuyết Lan$/).length > 0 && find(/^Nhắc Mạc Kim Chi$/).length > 0 && !find(/^Nhắc (Đỗ|Vũ)/).length, names());
   await pressTop(/^Nhắc Mạc Kim Chi$/); await sleep(800); sh('input', 'text', 'nhe'); await sleep(800); check('the whole name is written and typing goes on after it', /^chao @Mạc Kim Chi nhe$/i.test(box()?.text ?? ''), box()?.text); await pressTop(/^Gửi$/); await until((a) => !a.outgoing.length && a.sends === 1, 'the message is sent'); await keyboardDown();
   await pressTop(/^Thông tin$/); await sleep(1500); shot('thong-tin'); check('the details of the group', find(/^Thành viên · 3$/).length > 0 && find(/^Vũ Nam Phong \(bạn\)/).length > 0 && find(/^Chủ nhóm$/).length > 0 && find(/^Chưa có tệp nào\.$/).length > 0, names());
   await pressTop(/^Tắt báo$/); await sleep(1000); check('muted', find(/^Bật báo$/).length > 0, names());
   await pressTop(/^Thêm$/); await sleep(1500); check('only those not in it can be added', boxes().join() === 'Đỗ Hoài An,Lý Thanh Bình', boxes().join()); shot('them-nguoi'); await pressTop(/^Đỗ Hoài An/); await pressTop(/^Thêm vào nhóm$/); await sleep(1500); check('four now', find(/^Thành viên · 4$/).length > 0, names());
   await pressTop(/^Đỗ Hoài An/); await sleep(1500); shot('mot-nguoi'); await pressTop(/^Đưa ra khỏi nhóm$/); await sleep(2000); check('three again', find(/^Thành viên · 3$/).length > 0, names());
   await drag(0.8, 0.2); await pressTop(/^Đổi tên nhóm$/); await sleep(2500); sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'text', '%smoi'); await sleep(800); shot('doi-ten'); await pressTop(/^Lưu$/); await sleep(2000); await keyboardDown(); await drag(0.3, 0.8); check('the name is changed', find(/^nhom thu moi$/i).length > 0, names());
   await drag(0.8, 0.2); await pressTop(/^Rời nhóm…$/); await sleep(1500); shot('roi-nhom'); check('it asks first', find(/^Rời nhom thu moi\?$/i).length > 0, names()); await pressTop(/^(RỜI NHÓM|Rời nhóm)$/); await sleep(2000); check('back at the list, without the group', !find(/^Thông tin$/).length && !find(/^nhom thu moi/i).length, names()); shot('sau-khi-roi');
   await pressTop(/^Phát hành app, /); await sleep(2500); await pressTop(/^Thông tin$/); await sleep(1500); await drag(0.8, 0.3); shot('tep-va-task'); check('its files and tasks', find(/^nut-lech\.png$/).length > 0 && find(/Hộp thư tải chậm/).length > 0, names());
   await pressTop(/^nut-lech\.png$/); await sleep(2500); check('a file leads to its message', !find(/^Tệp đã gửi/).length && nodes().some((n) => /^nut-lech\.png/.test(n.what) && n.box[1] > 0 && n.box[3] < H), names());
   await pressTop(/^Thông tin$/); await sleep(1500); await pressTop(/^Tìm$/); await sleep(1500); await typed('phong 3'); await sleep(2500); shot('tim-trong-chat'); check('a message is found in this chat', find(/phòng 3/).length > 0, names());
   sh('input', 'keyevent', '4'); await sleep(1000); if (/mInputShown=true/.test(sh('dumpsys', 'input_method'))) { sh('input', 'keyevent', '4'); await sleep(1000); } if (find(/^Tìm trong cuộc trò chuyện này$/).length) { sh('input', 'keyevent', '4'); await sleep(1500); } sh('input', 'keyevent', '4'); await sleep(1500); sh('input', 'keyevent', '4'); await sleep(1500); check('Back leads to the list step by step', !find(/^Thông tin$/).length, names());
   await pressTop(/^Chat mới$/); await sleep(1500); await pressTop(/^Đỗ Hoài An/); await sleep(800); await pressTop(/^Nhắn tin$/); await sleep(2500); check('one person opens the chat there is already', find(/^mo-ta-man-hinh\.pdf/).length > 0, names()); shot('chat-rieng');
   await pressTop(/^Thông tin$/); await sleep(1500); await drag(0.8, 0.3); check('the group in common', find(/^Nhóm chung$/).length > 0 && find(/^Phát hành app$/).length > 0, names()); shot('thong-tin-rieng');
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./group.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

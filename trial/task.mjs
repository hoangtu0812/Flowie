// A task from a message (DTD-2336). Temporary. VI: Tạo task từ một tin (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-1200);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const hold = async (re) => { let one; for (let i = 0; i < 5 && !(one = find(re).at(-1)); i++) await sleep(1000); if (!one) { bad++; console.log(`FAIL nothing to hold: ${re} ${names()}`); return; } const [x, y] = middle(one).map(String); sh('input', 'swipe', x, y, x, y, '900'); await sleep(1800); };
   const pressTop = async (re) => { for (let i = 0; i < 4; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1500); return one; } await sleep(700); } bad++; console.log(`FAIL no ${re}: ${names()}`); };
   await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); await pressTop(/^Phát hành app, /); await sleep(2500);
   const row = nodes().filter((n) => n.press && /^(Đính kèm tệp hoặc ảnh|Biểu tượng cảm xúc|Gửi)$/.test(n.what)).map((n) => [n.what, n.box[0]]); check('the plus, then emoji, then sending', row.map(([what]) => what).join() === 'Đính kèm tệp hoặc ảnh,Biểu tượng cảm xúc,Gửi' && row[0][1] < row[1][1] && row[1][1] < row[2][1], JSON.stringify(row));
   await typed('xin chao ban'); sh('input', 'keyevent', '--longpress', '21'); for (let i = 0; i < 3; i++) sh('input', 'keyevent', '21'); await sleep(800); await pressTop(/^Biểu tượng cảm xúc$/); await sleep(1500); shot('emoji'); await pressTop(/^🎉$|^&#127881;$/); await sleep(1500); check('the emoji is in the box', /(🎉|&#127881;)/.test(box()?.text ?? ''), box()?.text); shot('emoji-trong-o');
   await pressTop(/^Gửi$/); await until((a) => !a.outgoing.length && a.sends === 1, 'the message is sent'); await keyboardDown(); await sleep(1500);
   await hold(/^Chiều họp lúc 14 giờ/); await pressTop(/^Tạo task$/); await sleep(1500); shot('tao-task');
   check('the title is taken from the message, and who wrote it stands in the description', nodes().some((n) => n.cls === 'EditText' && /^Chiều họp lúc 14 giờ, phòng 3\.$/.test(n.text)) && nodes().some((n) => n.cls === 'EditText' && /^Đỗ Hoài An, /.test(n.text)), names());
   const rowOf = (re) => nodes().filter((n) => n.press && re.test(n.what)).at(-1); const rows = ['Dự án', 'Người làm', 'Hạn'].map((one) => rowOf(new RegExp(`^${one}`))); check('three rows, each inside the screen', rows.every((one) => one && one.box[2] <= W), JSON.stringify(rows.map((one) => one?.box)));
   await pressTop(/^Dự án/); await sleep(1200); shot('chon-du-an'); await pressTop(/^Ứng dụng nội bộ$/); await sleep(1200); check('the person themselves is the assignee to begin with', find(/^Người làm, ?Vũ Nam Phong|^Vũ Nam Phong$/).length > 0, names());
   await pressTop(/^Hạn/); await sleep(1200); shot('chon-han'); await pressTop(/^Ngày mai$/); await sleep(1200); check('the due date is shown', find(/Ngày mai/).length > 0, names()); shot('da-dien');
   const go = find(/^Tạo task$/).filter((n) => n.press).at(-1); check('the button is on the screen', go && go.box[3] <= H, JSON.stringify(go?.box)); tap(...middle(go)); await sleep(2500);
   check('back in the chat, with the task under the message', find(/^TASK-\d+ · To do$/).length > 0, names()); shot('task-duoi-tin');
   await keyboardDown(); await tell({ says: ['release', 'an', 'Doi mau nut luu'] }); await sleep(1500); await hold(/^Doi mau nut luu$/); await pressTop(/^Tạo task$/); await sleep(1500); { const one = nodes().filter((n) => n.cls === 'EditText' && /^Doi mau nut luu$/.test(n.text)).at(-1); tap(...middle(one)); await sleep(2500); sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'text', '%sgap'); await sleep(800); } await keyboardDown();
   await tell({ deletes: 'release' }); await sleep(2000); shot('tin-goc-bi-xoa'); check('what was written stays when the message is deleted', nodes().some((n) => n.cls === 'EditText' && /^Doi mau nut luu gap$/.test(n.text)), names()); sh('input', 'keyevent', '4'); await sleep(1500); check('and the chat says it is deleted', find(/^Tin nhắn đã bị xoá\.$/).length > 0, names());
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./task.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

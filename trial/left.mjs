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
   const key = async (code = '4') => { sh('input', 'keyevent', code); await sleep(700); };
   const pages = () => now.stack.slice(-4).join('>');
   await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); await pressTop(/^Phát hành app, /); await sleep(2500); await pressTop(/^Thông tin$/); await sleep(1500);
   let told = false;
   const adds = async (next, more) => { await pressTop(/^Thêm$/); await sleep(1500); await pressTop(new RegExp(`^${boxes()[0]}`)); await tell({ next: [next] }); await pressTop(/^Thêm vào nhóm$/); await key(); await sleep(500); const before = pages(); if (next.message) { told = await until((a) => a.toast === next.message, `said: ${next.message}`, 12000); if (told) { shot('loi-tu-choi'); await sleep(200); } } await sleep(9000); check(`${more}: the page that was gone back to stays`, before.endsWith('talk>people-info') && pages() === before, `${before} then ${pages()}`); };
   await adds({ wait: 7000, status: 403, message: 'Không thêm được ai' }, 'refused late'); check('and the refusal is told, as soon as it comes', told && toasts.filter((one) => one === 'Không thêm được ai').length === 1, JSON.stringify(toasts)); await adds({ wait: 7000 }, 'added late');
   await drag(0.8, 0.2); await pressTop(/^Đổi tên nhóm$/); await sleep(2500); sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'text', '%sxyz'); await sleep(800); await tell({ next: [{ wait: 6000, status: 403, message: 'Không đổi được tên' }] }); await pressTop(/^Lưu$/); await key(); if (!/mInputShown=true/.test(sh('dumpsys', 'input_method'))) await key(); await sleep(8000); shot('ten-bi-tu-choi'); check('a name refused late keeps the sheet and what was typed', find(/Không đổi được tên/).length > 0 && nodes().some((n) => n.cls === 'EditText' && /xyz/.test(n.text)), names()); await keyboardDown(); await key(); await sleep(1500);
   await tell({ people: true }); await pressTop(/^Chat mới$/); await sleep(1500); await pressTop(/^Hồ Tuyết Lan/); await pressTop(/^Mạc Kim Chi/); await tell({ next: [{ wait: 7000 }] }); await pressTop(/^Tạo nhóm$/); await key(); await sleep(500); check('the list again', pages().endsWith('people'), pages()); await sleep(9000); shot('nhom-tao-muon'); check('a group made late stands in the list and opens nothing', pages().endsWith('people') && nodes().some((n) => /(Hồ Tuyết Lan|Lan).*(Mạc Kim Chi|Chi)|(Mạc Kim Chi|Chi).*(Hồ Tuyết Lan|Lan)/.test(n.what)), pages() + names());
   await pressTop(/^Đỗ Hoài An, /); await sleep(2500); await pressTop(/^Biểu tượng cảm xúc$/); await sleep(1500); await pressTop(/^🎉$|^&#127881;$/); await sleep(1500); await typed('abc'); await sleep(800); sh('input', 'text', 'de'); await sleep(800); shot('emoji-roi-go'); check('typing goes on after an emoji put in a box that was not touched', /^(🎉|&#127881;)abcde$/i.test(box()?.text ?? ''), box()?.text);
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./left.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

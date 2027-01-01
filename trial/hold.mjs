// Holds messages and does what the sheet offers (DTD-2336). Temporary. VI: Giữ tin và làm các việc trong bảng (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-1200);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const hold = async (re) => { let one; for (let i = 0; i < 5 && !(one = find(re).at(-1)); i++) await sleep(1000); if (!one) { bad++; console.log(`FAIL nothing to hold: ${re} ${names()}`); return; } const [x, y] = middle(one).map(String); sh('input', 'swipe', x, y, x, y, '900'); await sleep(1800); };
   await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); await press(/^Phát hành app, /); await sleep(2500);
   const said = nodes('--compressed').filter((n) => n.box[1] > 300 && /Chiều họp lúc 14 giờ/.test(n.text + n.what) && !/^(Phát hành app|An: )/.test(n.what + n.text)); check('each message is one stop for a screen reader', said.length === 1, JSON.stringify(said.map(({ text, what, cls }) => [text, what, cls])));
   await hold(/^Chiều họp lúc 14 giờ/); shot('bang-giu-tin'); check('the sheet of somebody else’s message', find(/^Trả lời$/).length > 0 && find(/^Sao chép nội dung$/).length > 0 && !find(/^Sửa$/).length && !find(/^Xoá$/).length, names());
   const faces = ['👍', '❤️', '✅', '🎉', '👀', '🙏'].length; const given = nodes().filter((one) => /^Thả /.test(one.what)); check('six reactions, each large enough, on the screen', given.length === faces && given.every(({ box: [x, y, X, Y] }) => (X - x) / DP >= 44 && (Y - y) / DP >= 44 && X <= W), JSON.stringify(given.map(({ box }) => box)));
   await press(/^Thả /); await sleep(800); const mark = nodes().find((one) => /, 1, có cả bạn/.test(one.what)); check('the reaction stands under the message', !!mark, names()); shot('da-tha');
   if (mark) { tap(...middle(mark)); await sleep(1500); check('pressed again it is taken back', !nodes().some((one) => /, 1, có cả bạn/.test(one.what)), names()); }
   await hold(/^Chiều họp lúc 14 giờ/); await press(/^Trả lời$/); await sleep(1500); const keys = /mInputShown=true/.test(sh('dumpsys', 'input_method')); shot('dang-tra-loi'); check('the box says who is answered', find(/^Trả lời Đỗ Hoài An$/).length === 1, names()); check('and the keyboard is up', keys);
   await typed('minh toi'); await press(/^Gửi$/); await until((a) => !a.outgoing.length && a.sends === 1, 'the answer is sent'); check('the bar above the box is gone', !find(/^Trả lời Đỗ Hoài An$/).length); await keyboardDown();
   await hold(/^minh toi$/i); shot('bang-tin-minh'); await press(/^Sửa$/); await sleep(2500); sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'text', '%sluc%s9%sgio'); await sleep(1000); shot('dang-sua'); await press(/^Lưu$/); await sleep(1500); check('the message is changed, and says so', nodes().some((one) => /^minh toi luc 9 gio\s+Đã sửa$/i.test(one.text)), names()); await keyboardDown();
   await hold(/^minh toi luc 9 gio/i); await press(/^Sao chép nội dung$/); check('copying says so', toasts.some((one) => /chép/.test(one)), JSON.stringify(toasts));
   await hold(/^minh toi luc 9 gio/i); await press(/^Xoá$/); await sleep(1200); shot('hoi-xoa'); check('it asks first', find(/^Xoá tin nhắn này\?$/).length === 1, names()); await press(/^(HUỶ|Huỷ)$/); check('Cancel deletes nothing', find(/^minh toi luc 9 gio/i).length === 1);
   await hold(/^minh toi luc 9 gio/i); await press(/^Xoá$/); await sleep(1200); await press(/^(XOÁ|Xoá)$/); await sleep(1500); check('deleted for everyone', find(/^Tin nhắn đã bị xoá\.$/).length > 0 && !find(/^minh toi luc 9 gio/i).length, names()); await hold(/^Tin nhắn đã bị xoá\.$/); check('a deleted one opens nothing', !find(/^Sao chép link tới tin$/).length);
   sh('input', 'keyevent', '4'); await sleep(1500); await press(/^Tạ Quang Dũng, /); await sleep(1500); await hold(/^Mình bàn giao xong rồi/); check('no reply to one who left', !find(/^Trả lời$/).length && find(/^Sao chép nội dung$/).length > 0, names());
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./hold.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

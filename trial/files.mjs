// Chooses files and photos for a message with Android's own pickers (DTD-2336). Temporary.
// VI: Chọn tệp và ảnh cho tin nhắn bằng bộ chọn của Android (DTD-2336). Tạm thời.
import { readFileSync } from 'node:fs'; import { execFileSync as run } from 'node:child_process';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const head = common.slice(common.indexOf("const [name, size"), common.indexOf('// The list.'));
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-1200);
   run('adb', ['push', 'apps/mobile/assets/icon.png', '/sdcard/Pictures/anh-thu.png']); sh('sh', '-c', "'echo noi dung > \"/sdcard/Download/ke hoach tuan.pdf\"; dd if=/dev/zero of=/sdcard/Download/qua-lon.bin bs=1048576 count=11 2>/dev/null; content call --method scan_volume --uri content://media --arg external_primary'"); await sleep(4000);
   await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); await press(/^Đỗ Hoài An, /); await sleep(1500);
   const plus = find(/^Đính kèm tệp hoặc ảnh$/)[0], words = box(), go = find(/^Gửi$/)[0]; check('the plus stands left of the words, and sending right of them', !!plus && plus.box[2] <= words.box[0] && go.box[0] >= words.box[2], JSON.stringify([plus?.box, words.box, go?.box]));
   const files = async (file) => { await press(/^Đính kèm tệp hoặc ảnh$/); await sleep(800); await press(/^Tệp trên điện thoại/); await sleep(4000); if (!find(file).length) { await press(/^Show roots$/); await sleep(1000); await press(/^Downloads$/); await sleep(2500); } shot('bo-chon-tep'); await press(file); await sleep(2500); };
   await files(/^ke hoach tuan\.pdf$/); shot('tep-dang-cho'); check('the file waits under its own name', find(/^ke hoach tuan\.pdf$/).length === 1 && find(/^Bỏ ke hoach tuan\.pdf$/).length === 1, names());
   await press(/^Gửi$/); await until((a) => !a.outgoing.length && a.sends === 1, 'the file is sent without words'); await sleep(1000); check('it stands in the chat', find(/^ke hoach tuan\.pdf$/).length === 1 && !find(/^Bỏ ke hoach/).length, names());
   await files(/^qua-lon\.bin$/); check('too large is said', toasts.some((one) => /lớn hơn 10 MB/.test(one)), JSON.stringify(toasts)); check('and it does not wait', !find(/^Bỏ /).length);
   const photo = async () => { await press(/^Đính kèm tệp hoặc ảnh$/); await sleep(800); await press(/^Thư viện ảnh$/); await sleep(5000); shot('bo-chon-anh'); await press(/^(Photo taken|Photo|Ảnh|Media item|Image)/); await press(/^(Add|Done|Select|Thêm)\b/); await sleep(4000); };
   await photo(); shot('anh-dang-cho'); check('the photo waits as a JPEG', find(/^Bỏ .*\.jpg$/).length === 1, names());
   await press(/^Bỏ .*\.jpg$/); check('and can be taken out', !find(/^Bỏ /).length);
   await photo(); await typed('anh day'); shot('anh-va-chu'); await press(/^Gửi$/); await until((a) => !a.outgoing.length && a.sends === 2, 'the photo is sent with words'); await sleep(1500); shot('anh-da-gui'); console.log('ok   seen', JSON.stringify(nodes('--compressed').filter((n) => /anh day|\.jpg/i.test(n.text + n.what)).map((n) => [n.text, n.what, n.cls, n.press, n.box]))); check('words and photo stand in the chat', nodes('--compressed').filter((n) => /^anh day$/i.test(n.text + n.what)).length === 1 && nodes('--compressed').filter((n) => /\.jpg$/.test(n.text + n.what)).length === 1, names());
   for (const round of [1, 2]) { for (let i = 0; i < 9; i++) await files(/^ke hoach tuan\.pdf$/); await sleep(1000); check(`nine files chosen one after the other are all there, round ${round}`, now.draft === 9 && !toasts.some((one) => /^Chưa đọc được/.test(one)), JSON.stringify([now.draft, toasts])); shot(`chin-tep-${round}`); await press(/^Gửi$/); await until((a) => !a.outgoing.length && a.sends === 2 + round, 'and sent'); await sleep(1500); }
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const imports = common.slice(common.indexOf('import {'), common.indexOf("const [name, size"));
const { writeFileSync } = await import('node:fs'); const at = new URL('./files.run.mjs', import.meta.url);
writeFileSync(at, `${imports}\n${head}\nawait (${body.toString()})();\n`); await import(at);

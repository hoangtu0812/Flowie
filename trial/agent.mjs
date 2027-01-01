// Photos for an agent's chat through Android's own library and camera. Temporary.
// VI: Ảnh cho chat với agent qua thư viện và máy ảnh của Android. Tạm thời.
import { readFileSync } from 'node:fs'; import { execFileSync as run } from 'node:child_process';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const head = common.slice(common.indexOf("const [name, size"), common.indexOf('// The list.'));
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-1200);
   run('adb', ['push', 'apps/mobile/assets/icon.png', '/sdcard/Pictures/anh-thu.png']); sh('sh', '-c', "'echo noi dung > \"/sdcard/Download/ke hoach tuan.pdf\"; dd if=/dev/zero of=/sdcard/Download/qua-lon.bin bs=1048576 count=11 2>/dev/null; content call --method scan_volume --uri content://media --arg external_primary'"); await sleep(4000);
   sh('pm', 'grant', 'vn.com.bsr.flowie.mobile', 'android.permission.CAMERA');
   await tell({ settings: { language: 'vi', theme: 'light' }, agent: true }); await sleep(2500); shot('chat-agent'); check('the chat with an agent is open', find(/^Tin nhắn, @tệp|@file|@tệp/).length > 0 || nodes().some((n) => n.cls === 'EditText'), names());
   const add = async (which) => { await press(/^(Thêm|Đính kèm|Thêm ảnh.*|Add|Attach.*|Thêm vào tin.*)$/); await sleep(1000); shot('bang-them'); await press(which); await sleep(5000); };
   const topmost = () => sh('dumpsys', 'activity', 'activities').match(/topResumedActivity=.*/)?.[0] ?? '';
   await add(/^Thư viện ảnh$/); shot('thu-vien'); check('the photo library opens from an agent’s chat', !/flowie\.mobile\/\.Main/i.test(topmost()), topmost()); await press(/^(Photo taken|Photo|Ảnh|Media item|Image)/); await press(/^(Add|Done|Select|Thêm)\b/); await until((a) => a.photos === 1, 'the photo stands in the message box'); check('the photo is in the message box', now.photos === 1, JSON.stringify(now)); shot('anh-trong-o');
   await add(/^(Máy ảnh|Camera|Chụp ảnh)$/); shot('may-anh'); check('the camera opens from an agent’s chat', /camera/i.test(topmost()), topmost()); for (let i = 0; i < 3 && !/flowie/i.test(topmost()); i++) { sh('input', 'keyevent', '4'); await sleep(2000); } check('and going back leads to the chat, with the photo still there', /flowie/i.test(topmost()) && now.photos === 1, topmost() + JSON.stringify(now));
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const imports = common.slice(common.indexOf('import {'), common.indexOf("const [name, size"));
const { writeFileSync } = await import('node:fs'); const at = new URL('./agent.run.mjs', import.meta.url);
writeFileSync(at, `${imports}\n${head}\nawait (${body.toString()})();\n`); await import(at);

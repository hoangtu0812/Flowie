// Signing in with the browser, and Chat over the network (DTD-2336). Temporary. VI: Đăng nhập bằng trình duyệt, và Chat qua mạng (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const { readFileSync } = await import('node:fs'); const { fakePeople, PEOPLE, tokens } = await import('./server.mjs');
   const s = await fakePeople(); s.site.across = true;
   for (let i = 1; i <= 30; i++) s.say('group', i % 2 ? 'binh' : 'chi', `Viec so ${i}`);
   s.say('direct', 'binh', 'Chao ban');
   run('adb', ['reverse', 'tcp:18320', 'tcp:18320']);
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-900);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const pressTop = async (re) => { for (let i = 0; i < 6; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1500); return one; } await sleep(1000); } bad++; console.log(`FAIL no ${re}: ${names()}`); };
   const top = () => sh('dumpsys', 'activity', 'activities').match(/topResumedActivity=.*/)?.[0] ?? '';
   // The dump of Chrome leaves the button out now and then, so it is pressed where it stood before. VI: Bản dò của Chrome đôi khi bỏ sót nút, nên bấm vào chỗ nó đã đứng trước đó.
   let button; const allow = async () => { for (let i = 0; i < 8; i++) { const seen = find(/^Cho phep$/i)[0]; if (seen) { button = middle(seen); return console.log('ok   seen the button', i); } for (const re of [/^(Use without an account|Accept & continue|No thanks|Got it|No, thanks)$/]) if (find(re).length) await pressTop(re); await sleep(1500); } console.log('ok   seen no button in the dump', names().slice(0, 300)); };
   const yes = async () => { await allow(); if (!button) { bad++; return console.log('FAIL the button was never seen'); } tap(...button); await sleep(1500); };
   const clear = async () => { const b = box(); tap((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2); await sleep(2500); sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'keyevent', ...Array(60).fill('67')); };
   const address = async (words) => { await clear(); sh('input', 'text', words); await sleep(1000); await keyboardDown(); };
   sh('sh', '-c', `'echo "_ --disable-fre --no-first-run --no-default-browser-check" > /data/local/tmp/chrome-command-line'`); sh('am', 'set-debug-app', '--persistent', 'com.android.chrome');

   await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); await address('http://127.0.0.1:18320/flowie'); await pressTop(/^Đăng nhập bằng trình duyệt$/); await sleep(6000); await yes(); await until((a) => a.stage === 'open' && a.online, 'the phone is signed in', 40000); await sleep(2000);
   const again = async () => { sh('am', 'start', '-n', `${P}/.MainActivity`); await sleep(6000); await tell({ people: true }); await until((a) => a.stage === 'open' && a.online, 'signed in still', 40000); };
   // The network goes while a file is on its way (DTD-2336). VI: Mất mạng khi tệp đang được gửi (DTD-2336).
   const MB = 1024 * 1024, file = (name, size = 3 * MB) => ({ attach: { name, type: 'application/pdf', size } });
   const talk = s.conversations.get('direct'), mine = () => talk.messages.filter(({ author }) => author.id === 'me'), kept = () => [...s.files.values()].map(({ filename }) => filename);
   const canSend = () => { const one = nodes().filter((n) => /^Gửi$/.test(n.what)).at(-1); return one && one.enabled; };
   await pressTop(/^Trần Bình, /); await until((a) => a.messages === 1, 'the chat is read'); await typed('xem tep nay'); await keyboardDown();
   // Broken off. VI: Bị đứt.
   s.site.cut = 'drop'; await tell(file('dut.pdf')); await until((a) => !a.tray.length, 'broken off: the file leaves the box', 60000); await sleep(600); shot('dut'); check('broken off: it is said, with the name', toasts.some((one) => /^Chưa tải lên được dut\.pdf/.test(one)), JSON.stringify(toasts.slice(-3))); check('broken off: what was written stays', now.text === 'xem tep nay', JSON.stringify(now.text)); check('broken off: the chat goes on', now.online && now.stage === 'open' && !now.outgoing.length); console.log('ok   seen tries', s.site.uploads);
   // Once more, with the network. VI: Gửi lại khi có mạng.
   s.site.cut = undefined; await tell(file('lai.pdf')); await until((a) => a.tray[0] === 'lai.pdf up', 'again: it is up', 60000); shot('len-xong'); await pressTop(/^Gửi$/); await until((a) => a.last === 'xem tep nay' && !a.outgoing.length, 'again: sent'); await sleep(1000); check('again: once, with its one file, whole', mine().length === 1 && mine()[0].attachments.length === 1 && mine()[0].attachments[0].size === 3 * MB, JSON.stringify(mine()));
   // Standing still: it can be taken out, and another one goes. VI: Đứng yên: bỏ ra được, và tệp khác vẫn đi.
   s.site.cut = 'stall'; await typed('hai'); await keyboardDown(); await tell(file('ket.pdf')); await sleep(5000); shot('ket'); check('standing still: it is said', find(/^Đang tải lên/).length > 0, names().slice(-200)); check('standing still: nothing can be sent yet', canSend() === false, `${canSend()}`); await pressTop(/^Bỏ ket\.pdf$/); await until((a) => !a.tray.length, 'standing still: it is taken out'); s.site.cut = undefined; await tell(file('khac.pdf', 20000)); await until((a) => a.tray[0] === 'khac.pdf up', 'another file goes meanwhile', 60000); s.site.go?.(); await sleep(6000); check('the one taken out stays out', JSON.stringify(now.tray) === '["khac.pdf up"]', JSON.stringify([now.tray, toasts.slice(-2)])); await pressTop(/^Gửi$/); await until((a) => a.last === 'hai' && !a.outgoing.length, 'the other one is sent'); check('with that file only', JSON.stringify(mine().at(-1).attachments.map((one) => one.filename)) === '["khac.pdf"]', JSON.stringify(mine().at(-1).attachments));
   // The server has it, and its answer is lost. VI: Máy chủ đã nhận, nhưng mất câu trả lời.
   { const before = s.site.uploads; s.site.loseFile = true; await typed('ba'); await keyboardDown(); await tell(file('mat-loi.pdf', 50000)); await until((a) => !a.tray.length, 'answer lost: the file leaves the box', 60000); console.log('ok   seen tries', s.site.uploads - before, JSON.stringify(kept())); check('answer lost: it is said', toasts.some((one) => /mat-loi/.test(one))); s.site.loseFile = false; await tell(file('mat-loi.pdf', 50000)); await until((a) => a.tray[0] === 'mat-loi.pdf up', 'answer lost: again, and it is up', 60000); await pressTop(/^Gửi$/); await until((a) => a.last === 'ba' && !a.outgoing.length, 'answer lost: sent'); check('answer lost: one file in the message', mine().at(-1).attachments.length === 1); }
   // The session ends its quarter of an hour while the file goes. VI: Hết mười lăm phút của phiên khi tệp đang đi.
   { s.expire(); const before = tokens.refreshes; await tell(file('het-gio.pdf')); await until((a) => a.tray[0] === 'het-gio.pdf up', 'session renewed: the file is up', 60000); check('session renewed once, and nobody is signed out', tokens.refreshes === before + 1 && now.stage === 'open', `${tokens.refreshes - before}`); }
   // It is up, then the server is away and the system ends the app. VI: Tệp đã lên, rồi máy chủ vắng mặt và hệ điều hành tắt app.
   await typed('bon'); await keyboardDown(); s.site.away = true; await pressTop(/^Gửi$/); await until((a) => a.outgoing.length === 1, 'server away: the message waits with its file'); shot('cho-gui'); await sleep(1500); sh('am', 'force-stop', P); s.site.away = false; await again(); await pressTop(/^Trần Bình, /); await until((a) => a.last === 'bon' && !a.outgoing.length, 'server back: sent by itself', 40000); check('server back: once, with the file', mine().filter(({ content }) => content === 'bon').length === 1 && mine().at(-1).attachments.length === 1, JSON.stringify(mine().slice(-2)));
   // The system ends the app while a file is on its way. VI: Hệ điều hành tắt app khi tệp đang đi.
   s.site.cut = 'stall'; await typed('nam'); await keyboardDown(); await tell(file('do-dang.pdf')); await sleep(3000); sh('am', 'force-stop', P); s.site.cut = undefined; s.site.go?.(); await again(); await pressTop(/^Trần Bình, /); await sleep(2500); check('ended meanwhile: the words are back, and no file that never ends', now.text === 'nam' && !now.tray.length, JSON.stringify([now.text, now.tray])); shot('mo-lai-do-dang');
   // Another chat is opened while a file is on its way. VI: Mở cuộc khác khi tệp đang đi.
   s.site.hold = new Promise((go) => (s.site.free = go)); await tell(file('cham.pdf', 40000)); await sleep(1500); sh('input', 'keyevent', '4'); await sleep(1500); await pressTop(/^Release room, /); await sleep(2500); check('the other chat has no file of this one', !now.tray.length, JSON.stringify(now.tray)); s.site.free(); s.site.hold = undefined; sh('input', 'keyevent', '4'); await sleep(1500); await pressTop(/^Trần Bình, /); await until((a) => a.tray[0] === 'cham.pdf up', 'it came up in its own chat', 30000); await pressTop(/^Gửi$/); await until((a) => a.last === 'nam' && !a.outgoing.length, 'and is sent there');
   console.log('ok   seen', JSON.stringify({ toasts, kept: kept(), sent: mine().map(({ content, attachments }) => [content, attachments.map((one) => one.filename)]) }));
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./net.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

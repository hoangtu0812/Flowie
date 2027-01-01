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

   // The page before anyone is signed in. VI: Trang khi chưa ai đăng nhập.
   await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); shot('chua-dang-nhap'); check('the way in stands there', find(/^Đăng nhập Flowie để chat$/).length > 0 && now.stage === 'off', names());
   await tell({ settings: { language: 'vi', theme: 'dark' } }); shot('chua-dang-nhap-toi'); await tell({ settings: { language: 'vi', theme: 'light' } });
   await address('http://flowie.example'); await pressTop(/^Đăng nhập bằng trình duyệt$/); await sleep(1500); check('an address without HTTPS is refused in words', find(/HTTPS/).length > 0, names()); shot('dia-chi-sai');
   await address('http://127.0.0.1:18320/flowie'); await pressTop(/^Đăng nhập bằng trình duyệt$/); await sleep(6000); await allow(); shot('trinh-duyet'); console.log('ok   seen', top());

   // Going back gives it up. VI: Quay lại nghĩa là bỏ.
   sh('input', 'keyevent', '4'); await until((a) => a.stage === 'off', 'going back gives it up', 15000); check('nothing is said to be wrong', !now.wrong, now.wrong);
   await pressTop(/^Đăng nhập bằng trình duyệt$/); await sleep(5000); await yes(); console.log('ok   seen asked', JSON.stringify(s.asked.slice(-6)));
   await until((a) => a.stage === 'open' && a.online, 'the phone is signed in', 40000); console.log('ok   seen', top(), JSON.stringify(now)); await sleep(2500); shot('danh-sach'); check('the page was asked for in the language of the app', s.sought.some((one) => /auth\/app\?.*lang=vi/.test(one))); check('the chats of this account', find(/^Release room, /).length > 0 && find(/^Trần Bình, /).length > 0, names());
   check('the socket is open with the session', s.sockets.size === 1, `${s.sockets.size}`); check('no refresh token in a cookie, and a name of the app', !tokens.cookies && [...tokens.agents].filter((one) => one?.startsWith('Flowie AI, Android')).length === 1, JSON.stringify([...tokens.agents]));

   // A chat, both ways. VI: Một cuộc chat, hai chiều.
   await pressTop(/^Trần Bình, /); await until((a) => a.messages === 1, 'the chat is read'); s.say('direct', 'binh', 'Con do khong'); await until((a) => a.last === 'Con do khong', 'a message comes by the socket', 5000);
   await typed('minh day'); await pressTop(/^Gửi$/); await until((a) => a.last === 'minh day' && !a.outgoing.length, 'a message is sent'); check('the server has it once', s.conversations.get('direct').messages.filter(({ content }) => content === 'minh day').length === 1); shot('chat'); await keyboardDown();

   // The session's quarter of an hour. VI: Mười lăm phút của phiên.
   // The answer of a renewal is lost, and the app is ended meanwhile. VI: Mất câu trả lời của lần làm mới, và app bị tắt trong lúc đó.
   { tokens.attempts = []; s.site.lose = /\/auth\/refresh$/; s.expire(); s.drop(4401); await sleep(5000); const lost = tokens.attempts.length; sh('am', 'force-stop', P); s.site.lose = undefined; sh('am', 'start', '-n', `${P}/.MainActivity`); await sleep(6000); await tell({ people: true }); await until((a) => a.stage === 'open' && a.online, 'a renewal whose answer was lost goes on after the app was ended', 30000); check('with one attempt for one token', lost > 0 && tokens.attempts.length > lost && new Set(tokens.attempts).size === 1 && /^r\d+ [\w-]{43}$/.test(tokens.attempts[0]), JSON.stringify([lost, tokens.attempts.length, new Set(tokens.attempts).size])); await pressTop(/^Trần Bình, /); await until((one) => one.last === 'minh day', 'the chat is open again', 15000); }
   const before = tokens.refreshes; s.expire(); s.drop(4401); await sleep(4000); check('renewed once, and on without a word', tokens.refreshes === before + 1 && now.online && now.stage === 'open' && s.sockets.size === 1, JSON.stringify([tokens.refreshes - before, now.online, s.sockets.size]));

   // Away and back: what came meanwhile is under the line of new messages. VI: Rời đi rồi trở lại: tin tới trong lúc đó nằm dưới vạch "Tin mới".
   await sleep(1500); sh('input', 'keyevent', '3'); await sleep(3000); s.sockets.forEach((one) => one.terminate()); s.say('direct', 'binh', 'Luc ban di vang'); await sleep(2000); sh('am', 'start', '-n', `${P}/.MainActivity`); await until((a) => a.last === 'Luc ban di vang', 'what came meanwhile is there', 15000); await sleep(2500); shot('tro-lai'); check('under the line of new messages', find(/^Tin mới$/).length > 0, JSON.stringify(now));

   // The server away: a line after a while, and what is written waits. VI: Máy chủ vắng mặt: báo sau một lúc, và tin viết ra thì chờ.
   s.site.away = true; s.drop(1001); await sleep(6000); check('said in the chat', find(/kết nối lại/i).length > 0, names()); await typed('gui khi co mang'); await pressTop(/^Gửi$/); await until((a) => a.outgoing.length === 1, 'it waits'); await typed('ban nhap dang viet'); await keyboardDown(); shot('mat-mang'); sh('input', 'keyevent', '4'); await sleep(1500); shot('danh-sach-mat-mang'); check('the three filters are there without the network', ['Tất cả', 'Chưa đọc', 'Nhóm'].every((one) => nodes().some((n) => (n.what || n.text).startsWith(one) && n.press)), JSON.stringify(nodes().filter((n) => /^(Tất cả|Chưa đọc|Nhóm)/.test(n.what + n.text)).map((n) => [n.text, n.what, n.press, n.box])));
   // The system ends the app. VI: Hệ điều hành tắt app.
   await sleep(1500); sh('am', 'force-stop', P); s.site.away = false; await sleep(1000); sh('am', 'start', '-n', `${P}/.MainActivity`); await sleep(6000); await tell({ people: true }); await until((a) => a.stage === 'open' && !a.outgoing.length, 'signed in still, and what waited is sent', 40000);
   check('sent once', s.conversations.get('direct').messages.filter(({ content }) => content === 'gui khi co mang').length === 1); check('the draft is back', now.drafts.includes('ban nhap dang viet'), JSON.stringify(now.drafts)); shot('mo-lai');

   // A picture of a message, over the network. VI: Hình của một tin, qua mạng.
   s.files.set('pic1', { id: 'pic1', filename: 'nut-lech.png', mimeType: 'image/png', bytes: readFileSync(new URL('../apps/mobile/src/art/bots.png', import.meta.url)) }); s.say('group', 'chi', 'Hinh day', { attachments: [{ id: 'pic1', filename: 'nut-lech.png', mimeType: 'image/png', size: 1000 }] });
   await pressTop(/^Release room, /); await sleep(3000); shot('mo-o-tin-moi'); await pressTop(/tới tin mới nhất$/i); await sleep(4000); shot('hinh'); check('the picture is asked for once', s.asked.filter((one) => one.startsWith('GET /api/v1/attachments/pic1')).length === 1, JSON.stringify(s.asked.filter((one) => /pic1/.test(one))));
   await pressTop(/^nut-lech\.png/); await sleep(5000); shot('mo-hinh'); console.log('ok   seen', top(), toasts.at(-1)); check('the picture opens in another app', !/flowie\.mobile/.test(top()), top()); for (let i = 0; i < 3 && !/flowie\.mobile/.test(top()); i++) { sh('input', 'keyevent', '4'); await sleep(1500); }
   s.say('group', 'binh', 'Xem KV-1 nhe'); await sleep(2500); shot('the-task'); await pressTop(/Check the release/); await sleep(5000); shot('mo-task'); check('the task opens in the browser', s.asked.some((one) => /issue\/KV-1$/.test(one)), top() + JSON.stringify(s.asked.slice(-4))); for (let i = 0; i < 3 && !/flowie\.mobile/.test(top()); i++) { sh('input', 'keyevent', '4'); await sleep(1500); }
   if (now.stack.at(-1) === 'talk') { sh('input', 'keyevent', '4'); await sleep(1500); }

   // The own face, and signing out. VI: Khuôn mặt của mình, và đăng xuất.
   await pressTop(/^Tài khoản của bạn, /); shot('tai-khoan'); check('whose account it is', find(/^Lê An$/).length > 0 && find(/^someone@example\.com$/).length > 0, names()); await pressTop(/^Đăng xuất$/); await sleep(1500); shot('hoi-dang-xuat'); check('it says what would be lost', find(/chưa gửi sẽ bị xoá/).length > 0, names());
   await pressTop(/^(ĐĂNG XUẤT|Đăng xuất)$/); await until((a) => a.stage === 'off' && !a.me && !a.drafts.length, 'signed out'); await sleep(3000); check('the server was told, with the newest token', s.site.revoked.length === 1 && !/^stale/.test(s.site.revoked[0]), JSON.stringify(s.site.revoked)); check('no socket is left', !s.sockets.size); shot('da-dang-xuat');
   sh('am', 'force-stop', P); sh('am', 'start', '-n', `${P}/.MainActivity`); await sleep(6000); await tell({ people: true }); check('still signed out after the app is opened again', now.stage === 'off' && !now.wrong, JSON.stringify(now));

   // The system ends the app behind the browser: the code is of no use and that is said. VI: Hệ điều hành tắt app khi trình duyệt đang mở: mã không dùng được và app nói rõ.
   sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'flowie://signed-in?code=${'c'.repeat(43)}&state=${'s'.repeat(43)}'`, P); await until((a) => /bị ngắt/.test(a.wrong ?? ''), 'a sign-in that was cut off is told', 15000); await sleep(1000); shot('bi-ngat'); check('on the page of Chat', find(/bị ngắt/).length > 0, names());
   check('no token in the log', !/signed-in\?code|"refreshToken"|flowie_access=/.test(run('adb', ['logcat', '-d', '-s', 'ReactNativeJS:V'], { maxBuffer: 1 << 28 }).toString()));
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./signin.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

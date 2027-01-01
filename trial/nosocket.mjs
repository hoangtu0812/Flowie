// The phone on a real Flowie: its images, its database, nginx with /flowie (DTD-2336). Temporary. VI: Điện thoại với Flowie thật: image, database, nginx có /flowie (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const { readFileSync } = await import('node:fs'); const { gate } = await import('./gate.mjs'); const people = JSON.parse(readFileSync(`${process.env.RUNNER_TEMP}/people.json`, 'utf8'));
   const line = gate(18320, 18331), API = 'http://127.0.0.1:18330/flowie/api/v1'; run('adb', ['reverse', 'tcp:18320', 'tcp:18320']);
   // Someone else, on another computer. VI: Một người khác, trên máy khác.
   const login = async (key) => { let jar = ''; const enter = async () => { const a = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: people[key].email, password: people.password }) }); jar = a.headers.getSetCookie().map((one) => one.split(';')[0]).join('; '); if (!a.ok) throw new Error(`login ${a.status} ${await a.text()}`); }; await enter(); const ask = async (method, path, given, again = true) => { const form = given instanceof FormData; const a = await fetch(`${API}${path}`, { method, headers: { cookie: jar, ...(!form && given && { 'content-type': 'application/json' }) }, body: form ? given : given && JSON.stringify(given) }); if (a.status === 401 && again) { await enter(); return ask(method, path, given, false); } if (!a.ok) throw new Error(`${method} ${path} ${a.status} ${(await a.text()).slice(0, 300)}`); return a.headers.get('content-type')?.includes('json') ? (await a.json()).data : Buffer.from(await a.arrayBuffer()); }; return Object.assign(ask, people[key]); };
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-900);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const pressTop = async (re) => { for (let i = 0; i < 6; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1500); return one; } await sleep(1000); } bad++; console.log(`FAIL no ${re}: ${names()}`); };
   const top = () => sh('dumpsys', 'activity', 'activities').match(/topResumedActivity=.*/)?.[0] ?? '';
   const clear = async () => { const b = field(); tap((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2); await sleep(2500); sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'keyevent', ...Array(60).fill('67')); };
   const address = async (words) => { await clear(); sh('input', 'text', words); await sleep(1000); await keyboardDown(); };
   const field = () => nodes().filter((n) => n.cls === 'EditText' && (/^Máy chủ$/.test(n.what) || /^https?:/.test(n.text))).at(-1);
   const hold = async (re) => { let one; for (let i = 0; i < 5 && !(one = find(re).at(-1)); i++) await sleep(1000); if (!one) { bad++; console.log(`FAIL nothing to hold: ${re} ${names()}`); return; } const [x, y] = middle(one).map(String); sh('input', 'swipe', x, y, x, y, '900'); await sleep(1800); };
   const back = async () => { sh('input', 'keyevent', '4'); await sleep(1600); };
   const begin = async () => { sh('am', 'start', '-n', `${P}/.MainActivity`); await sleep(6000); await tell({ people: true }); };
   sh('sh', '-c', `'echo "_ --disable-fre --no-first-run --no-default-browser-check" > /data/local/tmp/chrome-command-line'`); sh('am', 'set-debug-app', '--persistent', 'com.android.chrome');
   // Through the real page of the web, with a password. VI: Qua trang web thật, bằng mật khẩu.
   const signIn = async (key, slow) => {
      await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); await address('http://127.0.0.1:18320/flowie'); run('adb', ['logcat', '-c']); await pressTop(/^Đăng nhập bằng trình duyệt$/);
      for (let i = 0; i < 10; i++) { await sleep(3000); const t = top(); if (i < 1 || /chrome/i.test(t) || i > 8) console.log('ok   seen in front after', (i + 1) * 3, 's:', t.slice(0, 160)); if (/chrome/i.test(t)) break; if (i === 4) { console.log('ok   seen why not:\n' + run('adb', ['logcat', '-d', '-v', 'brief'], { maxBuffer: 1 << 27 }).toString().split('\n').filter((one) => /^.\/ActivityTaskManager|^.\/ActivityManager.*chrome|ANR in|ReactNativeJS|WebBrowser|BackgroundActivity|Background activity/.test(one) && !/nativeloader|StrictMode/.test(one)).slice(0, 40).map((one) => one.slice(0, 260)).join('\n')); await pressTop(/^Đăng nhập bằng trình duyệt$/); } }
      await sleep(5000); shot('trang-web');
      const fill = async (at, words) => { const all = nodes().filter((n) => n.cls === 'EditText' && n.pkg !== P && !/^127\.0\.0\.1|^http/.test(n.text)); const one = all[at]; if (!one) { bad++; console.log(`FAIL no box ${at} on the page: ${names()}`); return; } tap(...middle(one)); await sleep(2500); sh('input', 'text', words); await sleep(1000); };
      for (let i = 0; i < 8 && !find(/^(Mật khẩu|Password)$/).length; i++) { for (const re of [/^(Use without an account|Accept & continue|No thanks|Got it|No, thanks)$/]) if (find(re).length) await pressTop(re); await sleep(2500); }
      console.log('ok   seen the page', names().slice(0, 400)); await fill(0, people[key].email); await keyboardDown(); await fill(1, people.password); await keyboardDown(); shot('trang-web-da-dien');
      await pressTop(/^(Đăng nhập|Sign in)$/); await sleep(7000); shot('trang-web-cho-phep'); for (const re of [/^(No thanks|Not now|Never|Không, cảm ơn)$/]) if (find(re).length) await pressTop(re); check('the page says whose account it is', find(new RegExp(`^${people[key].email}$`)).length > 0, names().slice(0, 500)); await pressTop(/^(Cho phép|Allow)$/);
      await until((a) => a.stage === 'open' && a.online, 'the phone is signed in on the real server', 60000); await sleep(2500); shot('danh-sach'); console.log('ok   seen asked', JSON.stringify(line.asked.filter((one) => /auth/.test(one)).slice(-12)));
   };
   const sessions = () => line.asked.filter((one) => /auth\/refresh$/.test(one)).length;
   // nginx exactly as docs/sub-path-deployment.md has it, which may let no WebSocket through. VI: nginx đúng như docs/sub-path-deployment.md, có thể không cho WebSocket đi qua.
   const binh = await login('binh'), W0 = people.workspace; const direct = (await binh('POST', '/chat/conversations', { workspaceId: W0, userIds: [people.an.id] })).id, post = (words) => binh('POST', `/chat/conversations/${direct}/messages`, { content: words }); await post('Tin dau'); await signIn('an'); await pressTop(/^Trần Bình, /); await sleep(3000);
   let on = 0, seen = 0; const watch = setInterval(() => { seen++; if (now.online) on++; }, 250); const streams = () => line.asked.filter((one) => /stream$/.test(one)).length, before = streams();
   await sleep(60000); const late = []; for (let i = 1; i <= 6; i++) { await sleep(3000 + i * 4000); const from = Date.now(); await post(`Tin thu ${i}`); await until((a) => a.last === `Tin thu ${i}`, `message ${i} comes in the end`, 90000); late.push(Date.now() - from); }
   clearInterval(watch); console.log('ok   seen without a socket: messages came after', late.map((one) => (one / 1000).toFixed(1)).join(', '), 's; counted as online', Math.round(100 * on / seen), '% of the time; tries of the socket', streams() - before); shot('khong-socket'); console.log('ok   seen on the page', /kết nối lại/i.test(names()), names().slice(-250)); await typed('van gui duoc'); const from = Date.now(); await pressTop(/^Gửi$/); await until((a) => a.last === 'van gui duoc' && !a.outgoing.length, 'sending needs no socket', 30000); console.log('ok   seen sent after', Date.now() - from, 'ms');
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL(`./real/${process.argv[2]}.run.mjs`, import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

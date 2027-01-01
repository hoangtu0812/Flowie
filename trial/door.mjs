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
   // The box of the server's address, never the one for a pairing code on the page below. VI: Ô địa chỉ máy chủ, không phải ô mã ghép đôi ở trang bên dưới.
   const field = () => nodes().filter((n) => n.cls === 'EditText' && (/^Máy chủ$/.test(n.what) || /^https?:/.test(n.text))).at(-1);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const pressTop = async (re) => { for (let i = 0; i < 6; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1500); return one; } await sleep(1000); } bad++; console.log(`FAIL no ${re}: ${names()}`); };
   const top = () => sh('dumpsys', 'activity', 'activities').match(/topResumedActivity=.*/)?.[0] ?? '';
   // The dump of Chrome leaves the button out now and then, so it is pressed where it stood before. VI: Bản dò của Chrome đôi khi bỏ sót nút, nên bấm vào chỗ nó đã đứng trước đó.
   let button; const allow = async () => { for (let i = 0; i < 8; i++) { const seen = find(/^Cho phep$/i)[0]; if (seen) { button = middle(seen); return console.log('ok   seen the button', i); } for (const re of [/^(Use without an account|Accept & continue|No thanks|Got it|No, thanks)$/]) if (find(re).length) await pressTop(re); await sleep(1500); } console.log('ok   seen no button in the dump', names().slice(0, 300)); };
   const yes = async () => { await allow(); if (!button) { bad++; return console.log('FAIL the button was never seen'); } tap(...button); await sleep(1500); };
   const clear = async () => { const b = field(); tap((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2); await sleep(2500); sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'keyevent', ...Array(60).fill('67')); };
   const address = async (words) => { await clear(); sh('input', 'text', words); await sleep(1000); await keyboardDown(); };
   sh('sh', '-c', `'echo "_ --disable-fre --no-first-run --no-default-browser-check" > /data/local/tmp/chrome-command-line'`); sh('am', 'set-debug-app', '--persistent', 'com.android.chrome');

   let w = W, h = H, dp = DP, scale = 1, at = '';
   // The dump as a tree, with what is in the way of what. VI: Bản dò dạng cây, và cái gì đè lên cái gì.
   const tree = () => { for (let i = 0; i < 6; i++) { try { sh('rm', '-f', '/sdcard/t.xml'); sh('uiautomator', 'dump', '/sdcard/t.xml'); const s = run('adb', ['exec-out', 'cat', '/sdcard/t.xml'], { maxBuffer: 1 << 26 }).toString(); const all = [], open = []; for (const [tag] of s.matchAll(/<node [^>]*>|<\/node>/g)) { if (tag === '</node>') { open.pop(); continue; } const g = (k) => (tag.match(new RegExp(` ${k}="([^"]*)"`))?.[1] ?? ''); const one = { text: g('text'), what: g('content-desc'), cls: g('class').split('.').at(-1), press: g('clickable') === 'true', scroll: g('scrollable') === 'true', box: g('bounds').match(/-?\d+/g).map(Number), up: open.at(-1), deep: open.length }; all.push(one); if (!tag.endsWith('/>')) open.push(one); } if (all.length) return all; } catch { /* again */ } } return []; };
   // Pages of a stack lie over each other; what counts is within one. VI: Các trang trong chồng nằm đè lên nhau; chỉ tính trong cùng một trang.
   const meet = (a, b) => { let [x, y, px, py, n] = [a, b, a, b, 0]; while (x !== y && n++ < 80) { if (!x || !y) return 99; if (x.deep >= y.deep) { px = x; x = x.up; } else { py = y; y = y.up; } } const whole = ({ box: [, t, , b] }) => b - t > h * 0.8; return !x || (whole(px) && whole(py)) ? 99 : Math.max(a.deep, b.deep) - x.deep; };
   const told = new Set();
   const look = (what) => {
      shot(`${at}${what}`); const all = tree(), words = all.filter((n) => n.cls === 'TextView' && n.text && n.box[2] - n.box[0] > 2 && n.box[3] - n.box[1] > 2), out = [];
      for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) { const [a, b] = [words[i], words[j]]; if (a === b.up || b === a.up || meet(a, b) > 7) continue; const x = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]), y = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]); if (x > 3 && y > 3) out.push(`over each other: ${a.text.slice(0, 30)} ${a.box} | ${b.text.slice(0, 30)} ${b.box}`); }
      const edge = (n) => { for (let up = n.up; up; up = up.up) if (up.scroll || up.cls === 'ScrollView' || up.cls === 'HorizontalScrollView') return up.box; return [0, 0, w, h]; };
      for (const n of words) { const [x, y, X, Y] = n.box, e = edge(n), tall = (Y - y) / dp; if (n.text.length > 4 && tall < 14 * Math.min(scale, 1.9) && y > e[1] + 2 && Y < e[3] - 2) out.push(`cut in height (${tall.toFixed(0)} dp): ${n.text.slice(0, 40)} ${n.box}`); if ((X - x) / dp < 14 && n.text.length > 3) out.push(`squeezed: ${n.text.slice(0, 40)} ${n.box}`); }
      for (const n of all) if (n.press && (n.text || n.what) && !/^(Kéo bảng|https:)/.test(n.what || n.text)) { const [x, y, X, Y] = n.box, e = edge(n); if (y > e[1] + 2 && Y < e[3] - 2 && ((X - x) / dp < 32 || (Y - y) / dp < 28)) out.push(`small to press (${((X - x) / dp).toFixed(0)}x${((Y - y) / dp).toFixed(0)}): ${(n.what || n.text).slice(0, 40)}`); }
      const fresh = [...new Set(out)].filter((one) => { const key = at + one.replace(/[\d, ]+/g, ''); return !told.has(key) && told.add(key); });
      if (fresh.length) { bad++; for (const one of fresh.slice(0, 8)) console.log(`FAIL ${at}${what}: ${one}`); } else console.log(`ok   seen ${at}${what}`);
      return all;
   };
   const seen = (one) => one && one.box[0] >= 0 && one.box[1] >= 0 && one.box[2] <= w && one.box[3] <= h && one.box[3] - one.box[1] > 8 * dp;
   const scene = async (size, density, letters) => { const [x, y] = size.split('x').map(Number); w = x; h = y; dp = density / 160; scale = letters; sh('wm', 'size', size); sh('wm', 'density', `${density}`); sh('settings', 'put', 'system', 'font_scale', `${letters}`); await sleep(5000); };
   const forms = () => find(/^Đăng nhập bằng trình duyệt$/).filter((n) => n.press && n.box[0] > 0).filter(seen).length, aside = () => find(/^Chọn một thứ ở bên trái$/).filter(seen).length;
   const door = async (what) => { look(what); const own = field(), go = find(/^Đăng nhập bằng trình duyệt$/).filter(seen); check(`${at}${what}: one form, and nothing to choose beside it`, forms() === 1 && go.length > 0 && !aside(), JSON.stringify([forms(), go.map((n) => n.box), aside()])); check(`${at}${what}: no wider than it should be`, own && (own.box[2] - own.box[0]) / dp <= 460, `${own && Math.round((own.box[2] - own.box[0]) / dp)} dp`); };
   const SIZES = name === 'wide' ? [['2560x1600', 320, 1, 'ngang-'], ['1600x2560', 320, 1, 'doc-'], ['2560x1600', 320, 1.5, 'chu-1.5-']] : [['720x1600', 320, 1, 'nho-'], ['720x1600', 320, 1.5, 'nho-chu-1.5-'], ['1080x2340', 420, 2, 'chu-2-'], ['2340x1080', 420, 1, 'dien-thoai-ngang-'], ['2184x1968', 420, 1, 'gap-mo-']];
   for (const [size, density, letters, mark] of SIZES) {
      await scene(size, density, letters); at = mark; await tell({ settings: { language: 'vi', theme: 'light' }, people: true }); await door('chua-dang-nhap');
      { const b = field(); tap(...middle(b)); await sleep(3500); shot(`${at}dang-go-dia-chi`); const now = field(), up = /mInputShown=true/.test(sh('dumpsys', 'input_method')); check(`${at}the address is in sight while it is typed`, up && seen(now) && (now.box[3] - now.box[1]) / dp > 40, JSON.stringify([now?.box, up])); await keyboardDown(); }
      await address('http://flowie.example'); await pressTop(/^Đăng nhập bằng trình duyệt$/); await sleep(1500); look('dia-chi-sai'); check(`${at}what is wrong is said`, find(/HTTPS/).length > 0);
   }
   const [size, density] = SIZES[0]; await scene(size, density, 1); at = SIZES[0][3]; await tell({ people: true }); await address('http://127.0.0.1:18320/flowie'); await pressTop(/^Đăng nhập bằng trình duyệt$/); await sleep(6000); await yes();
   await until((a) => a.stage === 'open' && a.online, 'the phone is signed in', 40000); await sleep(3000); look('da-dang-nhap'); if (name === 'wide') check('signed in, the list stands with room beside it', aside() > 0, names().slice(-200));
   for (const [size, density, letters, mark] of SIZES) { await scene(size, density, letters); at = mark; await tell({ people: true }); look('danh-sach'); await pressTop(/^Tài khoản của bạn, /); look('tai-khoan'); check(`${at}the way out is in sight`, find(/^Đăng xuất$/).filter(seen).length > 0); sh('input', 'keyevent', '4'); await sleep(1500); }
   // The session ends while a chat is open. VI: Phiên hết khi đang mở một cuộc trò chuyện.
   await scene(size, density, 1); at = 'het-phien-'; await tell({ people: true }); await pressTop(/^Trần Bình, /); await sleep(2500); shot('het-phien-mo-chat'); s.end(); s.expire(); s.drop(4401); await until((a) => a.stage === 'off', 'the session is over', 20000); await sleep(1500); await door('chat'); check('it says that the session has ended', find(/^Phiên đăng nhập|hết hạn|đã hết/).length > 0, names().slice(-300));
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./door.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

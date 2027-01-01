// Chat between people on wide, folding and small screens and with large letters (DTD-2336). Temporary. VI: Chat giữa người với người trên màn rộng, màn gập, màn nhỏ và chữ lớn (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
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
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-900);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const seen = (one) => one && one.box[0] >= 0 && one.box[1] >= 0 && one.box[2] <= w && one.box[3] <= h && one.box[3] - one.box[1] > 8 * dp;
   const pressTop = async (re) => { for (let i = 0; i < 5; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1600); return one; } await sleep(900); } bad++; console.log(`FAIL ${at}no ${re}: ${names()}`); };
   const hold = async (re) => { let one; for (let i = 0; i < 5 && !(one = find(re).at(-1)); i++) await sleep(900); if (!one) { bad++; console.log(`FAIL ${at}nothing to hold: ${re} ${names()}`); return; } const [x, y] = middle(one).map(String); sh('input', 'swipe', x, y, x, y, '900'); await sleep(1800); };
   const back = async () => { sh('input', 'keyevent', '4'); await sleep(1600); };
   const keys = () => Number(/mFrame=\[\d+,(\d+)\]/.exec(sh('dumpsys', 'window', 'InputMethod'))?.[1] ?? 0);
   const pull = async (x, from, to) => { sh('input', 'swipe', `${Math.round(w * x)}`, `${Math.round(h * from)}`, `${Math.round(w * x)}`, `${Math.round(h * to)}`, '500'); await sleep(1500); };
   const scene = async (size, density, letters) => { const [x, y] = size.split('x').map(Number); w = x; h = y; dp = density / 160; scale = letters; sh('wm', 'size', size); sh('wm', 'density', `${density}`); sh('settings', 'put', 'system', 'font_scale', `${letters}`); await sleep(5000); };
   const start = async (theme = 'light') => { await keyboardDown(); await tell({ settings: { language: 'vi', theme }, people: true }); await sleep(1500); };

   const walk = async (beside) => {
      await start(); look('danh-sach');
      { const plus = find(/^Chat mới$/)[0]; check(`${at}the round button is on the screen`, seen(plus), JSON.stringify(plus?.box)); }
      await pressTop(/^Phát hành app, /); await sleep(2500); look('chat');
      { const list = find(/^Mạc Kim Chi, .*Hẹn bạn tuần sau/).filter(seen), said = find(/^Chiều họp lúc 14 giờ/).filter(seen); check(`${at}${beside ? 'the list stays beside the chat' : 'the chat has the whole screen'}`, beside ? list.length > 0 && said.some((n) => n.box[0] > list[0].box[2] - 2) : now.stack.at(-1) === 'talk', JSON.stringify([list[0]?.box, said[0]?.box])); }
      await typed('chao ca nha minh gui them mot dong that dai de xem o soan cao len the nao nhe'); { const field = box(), send = find(/^Gửi$/).at(-1); look('dang-go'); check(`${at}the box and Send stand on the screen over the keyboard`, seen(field) && seen(send), JSON.stringify([field?.box, send?.box, keys()])); }
      { sh('input', 'keyevent', 'KEYCODE_MOVE_END'); sh('input', 'keyevent', ...Array(90).fill('67')); await sleep(800); } await keyboardDown(); await pressTop(/^Đính kèm tệp hoặc ảnh$/); look('them-tep'); await back();
      await pressTop(/^Biểu tượng cảm xúc$/); look('cam-xuc'); await back(); await keyboardDown();
      await hold(/^Chiều họp lúc 14 giờ/); look('giu-tin'); for (const one of [/^Trả lời$/, /^Tạo task$/, /^Sao chép nội dung$/]) { let there = find(one).filter(seen); if (!there.length) { await pull(0.5, 0.9, 0.6); there = find(one).filter(seen); } check(`${at}in the sheet, ${one}`, there.length > 0, names().slice(-200)); }
      const column = (what, re) => { const one = find(re).filter((n) => n.press || n.cls === 'EditText').at(-1); check(`${at}${what} is no wider than a column`, one && (one.box[2] - one.box[0]) / dp <= 700, `${one && Math.round((one.box[2] - one.box[0]) / dp)} dp`); };
      await pressTop(/^Tạo task$/); await sleep(1500); look('tao-task'); column('creating a task', /^Tạo task$/); await keyboardDown(); await pressTop(/^Dự án/); await sleep(1500); look('chon-du-an'); await back(); { const make = find(/^Tạo task$/).filter((n) => n.press).at(-1); check(`${at}Create stands on the screen`, seen(make), JSON.stringify(make?.box)); } await back();
      check(`${at}back in the chat`, now.stack.at(-1) === 'talk', JSON.stringify(now.stack));
      await pressTop(/^Thông tin$/); await sleep(1500); look('thong-tin'); column('the details', /^Đỗ Hoài An/); await pull(beside ? 0.75 : 0.5, 0.8, 0.25); look('thong-tin-duoi'); await pull(beside ? 0.75 : 0.5, 0.25, 0.9); await pressTop(/^Tìm/); await sleep(1500); look('tim-trong-cuoc'); column('the search in it', /^Tìm trong/); await keyboardDown();
      await start('dark'); await pressTop(/^Tạ Quang Dũng, /); await sleep(1500); look('da-roi');
      await start(); await pressTop(/^Chat mới$/); await sleep(1500); look('chat-moi'); column('starting a chat', /^Hồ Tuyết Lan/); await pressTop(/^Hồ Tuyết Lan/); await pressTop(/^Mạc Kim Chi/); await sleep(800); look('chon-hai'); { const field = nodes().filter((n) => n.cls === 'EditText').at(-1); tap(...middle(field)); await sleep(3500); sh('input', 'text', 'nhom'); await sleep(1000); look('ten-nhom'); const make = find(/^Tạo nhóm$/).sort((a, b) => b.box[1] - a.box[1])[0]; check(`${at}Create group stands on the screen over the keyboard`, seen(make), JSON.stringify([make?.box, keys()])); } await keyboardDown();
      await start(); { const field = nodes().filter((n) => n.cls === 'EditText')[0]; tap(...middle(field)); await sleep(3000); sh('input', 'text', 'hop'); await sleep(2500); look('tim'); } await keyboardDown();
   };
   if (name === 'fold') {
      const SHUT = ['1080x2520', 420], OPEN = ['2184x1968', 360];
      await scene(...OPEN, 1); at = 'mo-'; await walk(true);
      // Folded and unfolded in the middle of it. VI: Gập lại rồi mở ra giữa chừng.
      await start(); await pressTop(/^Phát hành app, /); await sleep(2500); await typed('dang viet do'); await keyboardDown(); await pull(0.75, 0.35, 0.75); const place = () => find(/^Ghi chú số \d+ của tuần trước\.$|^Nút Tải thêm/).filter(seen).map(({ text, what }) => text || what);
      const before = place(); await scene(...SHUT, 1); at = 'gap-'; await sleep(1500); look('gap-giua-chung'); check('folded: the same chat, with what was being written', now.stack.at(-1) === 'talk' && /^dang viet do$/i.test(box()?.text ?? ''), JSON.stringify([now.stack, box()?.text])); const shut = place(); check('folded: near the same place', !before.length || before.some((one) => shut.includes(one)), JSON.stringify([before, shut]));
      await back(); check('folded: Back leads to the list', now.stack.at(-1) === 'people', JSON.stringify(now.stack)); await pressTop(/^Phát hành app, /); await sleep(2000);
      await scene(...OPEN, 1); at = 'mo-lai-'; look('mo-giua-chung'); check('unfolded: the list beside the chat again', find(/^Mạc Kim Chi, .*Hẹn bạn tuần sau/).filter(seen).length > 0 && /^dang viet do$/i.test(box()?.text ?? ''), JSON.stringify([now.stack, box()?.text]));
      await pressTop(/^Thông tin$/); await sleep(1200); await scene(...SHUT, 1); at = 'gap-'; look('thong-tin-khi-gap'); check('folded on the details: still there', now.stack.at(-1) === 'people-info', JSON.stringify(now.stack)); await back(); check('and Back leads to the chat', now.stack.at(-1) === 'talk', JSON.stringify(now.stack));
   } else if (name === 'small') {
      await scene('720x1600', 320, 1); at = 'nho-'; await walk(false); await scene('720x1600', 320, 1.5); at = 'nho-chu-1.5-'; await walk(false);
   } else if (name === 'large') {
      await scene('2340x1080', 420, 1); at = 'ngang-'; await walk(false); await scene('1080x2340', 420, 2); at = 'chu-2-'; await walk(false);
   } else {
      await scene(size, Number(density), 1); await walk(true);
      // A new chat begun from the list while another is open. VI: Mở trang chat mới từ danh sách khi đang có một cuộc mở.
      await start(); await pressTop(/^Phát hành app, /); await sleep(2000); await pressTop(/^Chat mới$/); await sleep(1500); look('chat-moi-canh-danh-sach'); await tell({ says: ['release', 'an', 'Tin khi khong nhin'] }); await sleep(1500); { const row = find(/^Phát hành app, /).filter(seen)[0]; check('a message of a chat out of sight counts as unread', /chưa đọc/.test(row?.what ?? ''), row?.what); } await back(); await sleep(800); look('quay-lai'); console.log('ok   seen after Back', JSON.stringify(now.stack), names().slice(-300));
      await scene(size.split('x').reverse().join('x'), Number(density), 1); at = 'xoay-'; await start(); await pressTop(/^Đỗ Hoài An, /); await sleep(2000); look('xoay'); check('turned: the list beside the chat', find(/^Phát hành app, /).filter(seen).length > 0 && find(/^Thiết kế · Đây là đầu/).filter(seen).length > 0, names().slice(-300));
      await scene(size, Number(density), 1.5); at = 'chu-1.5-'; await walk(true);
   }
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const to = new URL('./wide.run.mjs', import.meta.url);
writeFileSync(to, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(to);

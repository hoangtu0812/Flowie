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

   const notes = () => find(/^Ghi chú số \d+ của tuần trước\.$/).filter(seen).filter((n) => n.cls === 'TextView').map(({ text, box: [, y] }) => [Number(/\d+/.exec(text)[0]), Math.round(y / dp)]).sort((a, b) => a[1] - b[1]);
   // Each change of the screen, a few times: what was read stays in sight. VI: Mỗi lần đổi màn hình, vài lượt: chỗ đang đọc vẫn còn trên màn hình.
   const turns = async (what, one, other) => {
      for (let round = 1; round <= 4; round++) {
         at = ''; await scene(...one, 1); await start(); await pressTop(/^Phát hành app, /); await sleep(2500); for (let i = 0; i < round + 1; i++) await pull(w > h * 1.05 && one[3] ? 0.75 : 0.5, 0.3, 0.75); await sleep(1500);
         const before = notes(); await scene(...other, 1); await sleep(1000); const after = notes(); const kept = before.some(([n]) => after.some(([m]) => m === n)); check(`${what}, round ${round}: what was read is still there`, before.length > 0 && kept, JSON.stringify([before, after])); if (!kept || round === 1) shot(`${what}-${round}`);
         await scene(...one, 1); await sleep(1000); const again = notes(); check(`${what}, round ${round}: and when it is turned back`, before.length > 0 && before.some(([n]) => again.some(([m]) => m === n)), JSON.stringify([before, again]));
      }
      await scene(...one, 1); await start(); await pressTop(/^Mạc Kim Chi, /); await sleep(2000); await start(); await pressTop(/^Phát hành app, /); await sleep(2500); for (let i = 0; i < 4; i++) await pull(one[3] ? 0.75 : 0.5, 0.7, 0.3); await scene(...other, 1); await sleep(1000); const end = find(/^Chiều họp lúc 14 giờ/).filter(seen); check(`${what}: at the end it stays at the end`, end.length > 0, names().slice(-300));
   };
   // Typing goes on while the people arrive. No dump before they do: the grey rows never stand still. VI: Vẫn gõ tiếp được khi danh sách người tới. Không dò màn hình trước lúc đó: các hàng xám luôn chuyển động.
   for (const [size, mark] of [['2340x1080', 'ngang'], ['1080x2340', 'doc']]) {
      const up = () => /mInputShown=true/.test(sh('dumpsys', 'input_method'));
      await scene(size, 420, 1); await tell({ slow: 0 }); await start(); await pressTop(/^Chat mới$/); await sleep(1500); const spot = middle(nodes().filter((n) => n.cls === 'EditText').filter(seen).at(-1)); await start(); await tell({ slow: 25000 });
      const from = Date.now(); await pressTop(/^Chat mới$/); tap(...spot); await sleep(3000); sh('input', 'text', 'la'); await sleep(1500); const early = up(), took = Date.now() - from; shot(`${mark}-dang-tai`); check(`${mark}: typing began before the people came`, early && took < 24000, `${took} ms`);
      await sleep(Math.max(0, 30000 - (Date.now() - from))); const still = up(); sh('input', 'text', 'n'); await sleep(1500); shot(`${mark}-da-tai`); const field = nodes().filter((n) => n.cls === 'EditText').map(({ text }) => text); check(`${mark}: the keyboard stays and typing goes on`, still && field.includes('lan'), JSON.stringify({ still, field })); check(`${mark}: the people are there`, find(/^Hồ Tuyết Lan/).length > 0, names().slice(-200));
      await keyboardDown(); await tell({ slow: 0 });
   }
   await scene('2340x1080', 420, 1); await start(); await pressTop(/^Chat mới$/); await sleep(1500);
   const put = (all, re) => all.filter((n) => re.test(n.what || n.text)).map((n) => n.box.map((v) => Math.round(v / dp))).at(-1);
   const where = (what, hides) => { shot(what); const all = tree(), field = all.filter((n) => n.cls === 'EditText' && n.box[2] - n.box[0] > w * 0.8).map((n) => n.box.map((v) => Math.round(v / dp))).at(-1), button = put(all, /^(Nhắn tin|Tạo nhóm)$/); const up = /mInputShown=true/.test(sh('dumpsys', 'input_method')); check(`${what}: the box typed in is in sight, over the button`, field && button && field[3] <= button[1] && field[3] - field[1] >= 30 && (!hides || up), JSON.stringify({ field, button, up, list: all.filter((n) => n.scroll).map((n) => n.box.map((v) => Math.round(v / dp))).at(-1) })); };
   await typed('lan'); where('ngang-tim-nguoi', true); await pressTop(/^Hồ Tuyết Lan/); await keyboardDown(); shot('ngang-chon-mot'); await pull(0.5, 0.45, 0.75); await pressTop(/^Xoá chữ tìm kiếm$/); await keyboardDown(); await sleep(800);
   for (let i = 0; i < 6 && !find(/^Mạc Kim Chi/).filter(seen).filter((n) => n.press && n.box[3] < h * 0.78).length; i++) await pull(0.5, 0.7, 0.5); await pressTop(/^Mạc Kim Chi/); shot('ngang-chon-hai'); for (let i = 0; i < 6 && !nodes().filter((n) => n.cls === 'EditText' && n.box[2] - n.box[0] > w * 0.9).filter(seen).length; i++) await pull(0.5, 0.45, 0.65);
   console.log('ok   seen', names().slice(-400)); { const field = nodes().filter((n) => n.cls === 'EditText').at(-1); tap(...middle(field)); await sleep(3500); sh('input', 'text', 'nhom%sngang'); await sleep(1000); where('ngang-ten-nhom', true); check('the name is typed', nodes().some((n) => n.cls === 'EditText' && /^nhom ngang$/i.test(n.text)), names().slice(-200)); } await pressTop(/^Tạo nhóm$/); await sleep(2500); check('the group is made', now.stack.at(-1) === 'talk' && find(/^nhom ngang$/i).length > 0, JSON.stringify(now.stack)); await keyboardDown();
   // Upright it is as it was. VI: Dựng dọc thì như cũ.
   await scene('1080x2340', 420, 1); await start(); await pressTop(/^Chat mới$/); await sleep(1500); await pressTop(/^Hồ Tuyết Lan/); await pressTop(/^Mạc Kim Chi/); { const field = nodes().filter((n) => n.cls === 'EditText').at(-1); tap(...middle(field)); await sleep(3500); where('doc-ten-nhom', true); } await keyboardDown();
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const to = new URL('./turn.run.mjs', import.meta.url);
writeFileSync(to, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(to);

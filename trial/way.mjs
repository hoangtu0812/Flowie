// Signing in with the browser, and Chat over the network (DTD-2336). Temporary. VI: Đăng nhập bằng trình duyệt, và Chat qua mạng (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(0, 700), middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const CHAT = /^Chat với mọi người|^Chat với đồng nghiệp|^Trò chuyện/, top = () => find(CHAT).filter((n) => n.press && n.box[2] > n.box[0] && n.box[0] >= 0), press = async (one, what) => { check(what, !!one, names()); if (one) tap(...middle(one)); await sleep(2000); };
   for (const [size, density, scale] of [['1080x2340', '420', '1.0'], ['720x1280', '360', '2.0']]) {
      sh('wm', 'size', size); sh('wm', 'density', density); sh('settings', 'put', 'system', 'font_scale', scale); await sleep(5000); sh('am', 'start', '-n', `${P}/.MainActivity`); await sleep(5000); const at = `${size} ${scale}: `, W = Number(size.split('x')[0]);
      await tell({ settings: { language: 'vi', theme: 'light' } }); shot('ghep-doi'); check(`${at}this way of reading sees the button too`, nodes('--compressed').some((n) => CHAT.test(n.what))); const gear = find(/^Cài đặt$/).filter((n) => n.press)[0], one = top()[0]; check(`${at}Chat stands beside Settings on the first page`, one && gear && one.box[2] <= gear.box[0] + 2 && gear.box[2] <= W && Math.abs(one.box[1] - gear.box[1]) < 30, JSON.stringify([one?.box, gear?.box]));
      await press(one, `${at}it can be pressed`); check(`${at}it opens the chat`, now.stack.join() === 'pair,people' && find(/^Đăng nhập Flowie để chat$/).length > 0, JSON.stringify(now.stack)); shot('vao-chat');
      await press(find(/^Quay lại/).filter((n) => n.press)[0], `${at}there is a way back`); check(`${at}back is the first page, with the button`, now.stack.join() === 'pair' && top().length === 1, JSON.stringify([now.stack, top().length]));
      await press(top()[0], `${at}again`); sh('input', 'keyevent', '4'); await sleep(2500); check(`${at}the phone's own Back does the same`, now.stack.join() === 'pair' && /flowie/.test(sh('dumpsys', 'activity', 'activities').match(/topResumedActivity=.*/)?.[0] ?? ''), JSON.stringify(now.stack));
   }
   await tell({ computer: true }); await sleep(2500); shot('da-ghep'); check('with a computer: its page has the button', now.stack.join() === 'home' && top().length === 1, JSON.stringify([now.stack, names()])); await tell({ pair: true }); await sleep(1500); shot('ghep-them'); const first = await (async () => { const all = nodes('--compressed'); return all; })(), drawn = first; check('with a computer: pairing another one has no such button', now.stack.join() === 'home,pair' && !drawn.some((n) => CHAT.test(n.what)) && drawn.some((n) => /^Trên máy tính$/.test(n.what || n.text)), JSON.stringify([now.stack, drawn.map((n) => n.what || n.text).filter(Boolean)]));
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./way.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

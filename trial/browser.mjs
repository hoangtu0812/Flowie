// New chats, groups and mentions (DTD-2336). Temporary. VI: Chat mới, nhóm và nhắc tên (DTD-2336). Tạm thời.
import { readFileSync, writeFileSync } from 'node:fs';
const common = readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
const body = async () => {
   const names = () => nodes().map((one) => one.text || one.what).filter(Boolean).join(' / ').slice(-1200);
   const middle = ({ box: [x, y, X, Y] }) => [Math.round((x + X) / 2), Math.round((y + Y) / 2)];
   const hold = async (re) => { const one = find(re).at(-1); if (!one) { bad++; console.log(`FAIL nothing to hold: ${re} ${names()}`); return; } const [x, y] = middle(one).map(String); sh('input', 'swipe', x, y, x, y, '900'); await sleep(1800); };
   // The top screen is listed last. VI: Màn trên cùng được liệt kê cuối.
   const pressTop = async (re) => { for (let i = 0; i < 4; i++) { const all = find(re), one = all.filter((n) => n.press).at(-1) ?? all.at(-1); if (one) { tap(...middle(one)); await sleep(1500); return one; } await sleep(700); } bad++; console.log(`FAIL no ${re}: ${names()}`); };
   const boxes = () => nodes().filter((n) => n.cls === 'CheckBox').map((n) => n.what.split(',')[0]);
   const tops = (re) => find(re).sort((a, b) => b.box[1] - a.box[1]);
   const onScreen = (one) => one && one.box[0] >= 0 && one.box[2] <= W && one.box[3] <= H;
   const { createServer } = await import('node:http'); let posts = 0;
   createServer((ask, answer) => { const url = new URL(ask.url, 'http://x'), slow = Number(url.searchParams.get('slow') ?? 0);
      if (ask.method === 'POST') { posts++; ask.resume(); setTimeout(() => answer.writeHead(303, { location: 'flowie://signed-in?code=c0de&state=5tate', 'cache-control': 'no-store' }).end(), slow); return; }
      answer.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'strict-origin', 'cache-control': 'no-store' }).end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Trial</title><h1>Cho phep app?</h1><form method="post" action="/codes?slow=${slow}"><input type="hidden" name="state" value="5tate"><button style="font-size:28px;padding:20px 40px">Cho phep</button></form>`); }).listen(18317);
   sh('sh', '-c', `'echo "_ --disable-fre --no-first-run --no-default-browser-check" > /data/local/tmp/chrome-command-line'`); sh('am', 'set-debug-app', '--persistent', 'com.android.chrome');
   const top = () => sh('dumpsys', 'activity', 'activities').match(/topResumedActivity=.*/)?.[0] ?? '';
   await tell({ settings: { language: 'vi', theme: 'light' } });
   for (const slow of [0, 3000, 9000]) { const before = posts; await tell({ browser: `http://10.0.2.2:18317/auth/app?slow=${slow}` }); await sleep(slow ? 5000 : 15000); shot(`trinh-duyet-${slow}`); console.log('ok   seen', top());
      for (const re of [/^(Use without an account|Accept & continue|No thanks|Got it|No, thanks)$/]) if (find(re).length) { await pressTop(re); await sleep(3000); }
      await pressTop(/^Cho phep$/i); await sleep(slow + 4000); shot(`sau-khi-cho-phep-${slow}`); console.log('ok   seen', slow, posts - before, top(), JSON.stringify(now.web)); if (!/flowie/i.test(top())) console.log('ok   seen', names());
      check(`303 after ${slow} ms leads back to the app with the code`, /flowie/i.test(top()) && now.web.result?.type === 'success' && now.web.result.url === 'flowie://signed-in?code=c0de&state=5tate' && posts - before === 1, JSON.stringify(now.web)); if (!/flowie/i.test(top())) { sh('am', 'start', '-n', 'vn.com.bsr.flowie.mobile/.MainActivity'); await sleep(2000); } }
   await tell({ browser: 'http://10.0.2.2:18317/auth/app' }); await sleep(5000); sh('input', 'keyevent', '4'); await sleep(3000); check('going back instead tells the app', /flowie/i.test(top()) && ['dismiss', 'cancel'].includes(now.web.result?.type), top() + JSON.stringify(now.web));
   await tell({ browser: 'http://10.0.2.2:18317/auth/app' }); await sleep(5000); sh('input', 'keyevent', '3'); await sleep(2000); sh('monkey', '-p', 'vn.com.bsr.flowie.mobile', '-c', 'android.intent.category.LAUNCHER', '1'); await sleep(3000); shot('mo-lai-app-giua-chung'); console.log('ok   seen', 'from the home screen', top(), JSON.stringify(now.web));
   check('the app never closed by itself', !/FATAL/.test(run('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).toString()));
   console.log(`${bad} failed`); process.exit(bad ? 1 : 0);
};
const at = new URL('./browser.run.mjs', import.meta.url);
writeFileSync(at, `${common.slice(common.indexOf('import {'), common.indexOf('// The list.'))}\nawait (${body.toString()})();\n`); await import(at);

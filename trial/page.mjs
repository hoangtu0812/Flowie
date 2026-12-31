// The pages of the trial: `page` makes each kind of request a development page makes and posts what worked, `speed` downloads.
// VI: Các trang của bản thử: `page` tạo từng loại yêu cầu mà trang phát triển hay dùng rồi gửi lại điều gì chạy được, `speed` tải file.
export const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/a.css"><script src="/a.js"></script><img id="i" src="/a.svg"><iframe src="/frame"></iframe><p>trial</p>
<script>
const out = {}, other = location.protocol + '//' + location.hostname + ':8123';
const test = async (name, run) => {
   try { out[name] = await Promise.race([run(), new Promise((_, no) => setTimeout(() => no(Error('timeout')), 6000))]); }
   catch (cause) { out[name] = 'FAILED ' + cause.message; }
};
const socket = (address) => new Promise((yes, no) => {
   const one = new WebSocket(address);
   one.onopen = () => one.send('hello');
   one.onmessage = ({ data }) => { one.close(); yes(data === 'hello'); };
   one.onerror = () => no(Error('socket'));
});
addEventListener('load', async () => {
   await test('script', async () => window.scriptRan === true);
   await test('style', async () => getComputedStyle(document.body).color === 'rgb(1, 2, 3)');
   await test('image', async () => document.getElementById('i').naturalWidth === 7);
   await test('module', async () => (await import('/m.js')).ran);
   await test('get', async () => (await (await fetch('/data')).json()).method === 'GET');
   await test('redirect', async () => (await fetch('/go')).url.endsWith('/data'));
   await test('post', async () => (await (await fetch('/data', { method: 'POST', body: 'x'.repeat(200000) })).json()).length === 200000);
   await test('socket', () => socket('ws://' + location.host + '/ws'));
   await test('events', () => new Promise((yes, no) => { const one = new EventSource('/events'); one.onmessage = () => (one.close(), yes(true)); one.onerror = () => no(Error('events')); }));
   await test('worker', () => new Promise((yes, no) => { const one = new Worker('/w.js'); one.onmessage = ({ data }) => yes(data); one.onerror = () => no(Error('worker')); }));
   await test('otherGet', async () => (await fetch(other + '/data')).ok);
   await test('otherPreflight', async () => (await fetch(other + '/data', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-trial': '1' }, body: '{}' })).ok);
   await test('otherCookies', async () => (await fetch(other + '/data', { credentials: 'include' })).ok);
   await test('otherSocket', () => socket(other.replace('http', 'ws') + '/ws'));
   // Last, as from then on the worker makes this page's requests. VI: Làm cuối, vì từ đó worker tạo các yêu cầu của trang này.
   await test('serviceWorker', async () => {
      if (!navigator.serviceWorker) return 'none here';
      const ready = new Promise((yes) => (navigator.serviceWorker.oncontrollerchange = yes));
      const one = await navigator.serviceWorker.register('/s.js');
      await ready;
      const same = (await fetch('/data?by=service')).ok;
      const across = await fetch(other + '/data?by=service').then((got) => got.ok, () => false);
      await one.unregister();
      return same && across ? true : 'same port ' + same + ', other port ' + across;
   });
   out.secureContext = isSecureContext;
   out.cookies = document.cookie;
   out.agent = navigator.userAgent.replace(/[0-9a-f]{64}/, 'TOKEN');
   await fetch('/done', { method: 'POST', body: JSON.stringify(out) });
});
</script>`;

export const service = `addEventListener('install', () => skipWaiting());
addEventListener('activate', (event) => event.waitUntil(clients.claim()));
addEventListener('fetch', (event) => event.request.url.includes('by=service') && event.respondWith(fetch(event.request.url)));`;

export const worker = `Promise.all([fetch('/data').then((one) => one.ok), fetch(location.protocol + '//' + location.hostname + ':8123/data').then((one) => one.ok), new Promise((yes) => {
   const one = new WebSocket('ws://' + location.host + '/ws');
   one.onopen = () => one.send('hello');
   one.onmessage = () => yes(true);
   one.onerror = () => yes(false);
})]).then((all) => postMessage(all.every(Boolean)));`;

export const speed = `<!doctype html><script>
addEventListener('load', async () => {
   const began = performance.now();
   const body = (await fetch('/big?mb=50')).body.getReader();
   let size = 0;
   for (let part; !(part = await body.read()).done; ) size += part.value.length;
   const seconds = (performance.now() - began) / 1000;
   await fetch('/done', { method: 'POST', body: JSON.stringify({ mb: size / 1048576, seconds, rate: size / 1048576 / seconds }) });
});
</script>`;

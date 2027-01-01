// For trials only: the script on the machine of the emulator says what to do. VI: Chỉ để chạy thử: script trên máy chạy máy ảo cho biết phải làm gì.
const store = require('./src/store');
const { act, calls } = require('./trial-computer');
let did = 0, busy = false;
async function turn() {
   const { loaded, stack, toast } = store.getState();
   const now = { did, loaded, stack: stack.map(({ name, job, card }) => [name, job, card].filter(Boolean).join(' ')), calls, toast: toast?.text };
   const text = await (await fetch(`http://10.0.2.2:18316/turn?now=${encodeURIComponent(JSON.stringify(now))}`)).text();
   if (!text) return;
   const want = JSON.parse(text);
   if (want.id === did) return;
   await act(want);
   did = want.id;
}
setInterval(() => { if (busy) return; busy = true; void turn().catch((cause) => console.warn('trial', String(cause?.stack ?? cause))).finally(() => { busy = false; }); }, 300);

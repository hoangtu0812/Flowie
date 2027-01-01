// For trials only, never in the app. VI: Chỉ để chạy thử, không bao giờ nằm trong app.
const { usePeople, attachFiles } = require('./src/people.generated');
const store = require('./src/store');
let did = 0, busy = false;
async function turn() {
   const { outgoing, unread, threads, chosen, drafts, state } = usePeople.getState();
   const thread = threads[chosen];
   const now = { did, tray: chosen ? (drafts[chosen]?.files ?? []).map(({ file, done }) => `${file.name} ${done ? 'up' : 'on its way'}`) : [], text: drafts[chosen]?.text ?? '', stage: state.stage, online: state.online, ended: state.ended, me: state.me?.name, wrong: state.wrong?.vi, loaded: store.getState().loaded, stack: store.getState().stack.map(({ name }) => name), chosen, unread, drafts: Object.values(drafts).map((one) => one?.text), outgoing: outgoing.map(({ error }) => error ?? 'waits'), messages: thread?.messages.length, last: thread?.messages.at(-1)?.content, newAfter: thread?.newAfter, files: thread?.messages.flatMap((one) => one.attachments).length, toast: store.getState().toast?.text };
   const text = await (await fetch(`http://10.0.2.2:18316/turn?now=${encodeURIComponent(JSON.stringify(now))}`)).text();
   if (!text) return;
   const want = JSON.parse(text);
   if (want.id === did) return;
   if (want.settings) await store.setSettings(want.settings);
   // As after pairing: a computer is there, and its page is shown. VI: Như sau khi ghép đôi: đã có một máy tính, và trang của nó hiện ra.
   if (want.computer) { const key = 'A'.repeat(43) + '='; Object.assign(store.getState(), { hosts: [{ id: 'h1', name: 'May thu', endpoints: ['ws://127.0.0.1:9'], desktopKey: key, secret: key, public: key, pairedAt: Date.now() }] }); store.showHost('h1'); }
   if (want.pair) store.navigate({ name: 'pair' });
   if (want.people) { while (store.getState().stack.length > 1) store.back(); await new Promise((r) => setTimeout(r, 300)); store.navigate({ name: 'people' }); }
   // As if it came from the picker. VI: Như thể được chọn từ hộp chọn tệp.
   if (want.attach) { const { name, type, size } = want.attach; attachFiles(chosen, [{ name, type, size, arrayBuffer: async () => new Uint8Array(size).fill(65).buffer }]); }
   did = want.id;
}
setInterval(() => { if (busy) return; busy = true; void turn().catch((cause) => console.warn('trial', String(cause))).finally(() => { busy = false; }); }, 300);

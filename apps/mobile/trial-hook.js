// For trials only, never in the app. VI: Chỉ để chạy thử, không bao giờ nằm trong app.
const { usePeople, attachFiles } = require('./src/people.generated');
const store = require('./src/store');
let did = 0, busy = false; const began = Date.now();
// How long things take, on the phone's own clock. VI: Mỗi việc mất bao lâu, theo đồng hồ của điện thoại.
const times = { lag: 0 }, was = {}; let beat = Date.now(), chosenAt = 0;

// Looked at, not subscribed to: what throws in a subscriber would stop the app's own code. VI: Chỉ nhìn, không đăng ký nghe: lỗi trong một hàm nghe sẽ làm dừng chính mã của app.
setInterval(() => { const at = Date.now(); times.lag = Math.max(times.lag, at - beat - 50); beat = at; try { const s = usePeople.getState(), thread = s.threads[s.chosen]; if (s.state.stage !== was.stage) times[(was.stage = s.state.stage)] = at; if (!was.listed && s.conversations) { was.listed = true; times.listed = at; } times.count = s.conversations?.length; if (s.chosen !== was.chosen) { was.chosen = s.chosen; chosenAt = at; } if (thread?.status === 'ready' && was.ready !== s.chosen) { was.ready = s.chosen; times.ready = at - chosenAt; times.messages = thread.messages.length; } } catch (cause) { times.oops = String(cause); } }, 50);
async function turn() {
   const { outgoing, unread, threads, chosen, drafts, state } = usePeople.getState();
   const thread = threads[chosen];
   const now = { did, times, felt: globalThis.felt ?? [], up: Date.now() - began, front: require('react-native').AppState.currentState, tray: chosen ? (drafts[chosen]?.files ?? []).map(({ file, done }) => `${file.name} ${done ? 'up' : 'on its way'}`) : [], text: drafts[chosen]?.text ?? '', stage: state.stage, online: state.online, ended: state.ended, me: state.me?.name, wrong: state.wrong?.vi, loaded: store.getState().loaded, stack: store.getState().stack.map(({ name }) => name), chosen, unread, drafts: Object.values(drafts).map((one) => one?.text), outgoing: outgoing.map(({ error }) => error ?? 'waits'), messages: thread?.messages.length, last: thread?.messages.at(-1)?.content, newAfter: thread?.newAfter, files: thread?.messages.flatMap((one) => one.attachments).length, toast: store.getState().toast?.text };
   const text = await (await fetch(`http://${require('react-native').Platform.OS === 'ios' ? '127.0.0.1' : '10.0.2.2'}:18316/turn?now=${encodeURIComponent(JSON.stringify(now))}`)).text();
   if (!text) return;
   const want = JSON.parse(text);
   if (want.id === did) return;
   if (want.reset) times.lag = 0;
   if (want.settings) await store.setSettings(want.settings);
   if (want.people) { while (store.getState().stack.length > 1) store.back(); await new Promise((r) => setTimeout(r, 300)); store.navigate({ name: 'people' }); }
   // As if it came from the picker. VI: Như thể được chọn từ hộp chọn tệp.
   if (want.attach) { const { name, type, size } = want.attach; attachFiles(chosen, [{ name, type, size, arrayBuffer: async () => new Uint8Array(size).fill(65).buffer }]); }
   did = want.id;
}
setInterval(() => { if (busy) return; busy = true; void turn().catch((cause) => console.warn('trial', String(cause))).finally(() => { busy = false; }); }, 300);

// For trials only, never in the app: the script on the machine of the emulator says what to do, and is told how things are.
// VI: Chỉ để chạy thử, không bao giờ nằm trong app: script trên máy chạy máy ảo cho biết phải làm gì, và được báo lại tình hình.
const { server } = require('./src/people-server');
const { usePeople } = require('./src/people.generated');
const store = require('./src/store');
const agent = require('./trial-agent');
const { AppState, Linking } = require('react-native');
const web = { urls: [], states: [] };
Linking.addEventListener('url', ({ url }) => web.urls.push(url));
AppState.addEventListener('change', (now) => web.states.push(now));
let did = 0, busy = false;
async function turn() {
   const { outgoing, unread, threads, chosen } = usePeople.getState();
   const thread = threads[chosen];
   const now = { did, web, photos: agent.draftPhotos(), loaded: store.getState().loaded, stack: store.getState().stack.map(({ name }) => name), chosen, unread, outgoing: outgoing.map(({ error }) => error ?? 'waits'), messages: thread?.messages.length, older: thread?.hasOlder, read: thread?.conversation?.lastReadSeq, last: thread?.messages.at(-1)?.content, toast: store.getState().toast?.text, sends: server.calls.filter(([name]) => name === 'send').length };
   const text = await (await fetch(`http://10.0.2.2:18316/turn?now=${encodeURIComponent(JSON.stringify(now))}`)).text();
   if (!text) return;
   const want = JSON.parse(text);
   if (want.id === did) return;
   if (want.settings) await store.setSettings(want.settings);
   if (want.says) server.says(...want.says);
   if (want.next) server.next.push(...want.next);
   if (want.tells) server.tells(want.tells);
   if (want.people) { while (store.getState().stack.length > 1) store.back(); await new Promise((r) => setTimeout(r, 300)); store.navigate({ name: 'people' }); }
   if (want.agent) { while (store.getState().stack.length > 1) store.back(); await new Promise((r) => setTimeout(r, 300)); agent.openAgentChat(); }
   if (want.browser) { web.result = undefined; web.urls.length = web.states.length = 0; void require('expo-web-browser').openAuthSessionAsync(want.browser, 'flowie://signed-in').then((result) => { web.result = result; }, (cause) => { web.result = { type: 'thrown', url: String(cause) }; }); }
   did = want.id;
}
setInterval(() => { if (busy) return; busy = true; void turn().catch((cause) => console.warn('trial', String(cause))).finally(() => { busy = false; }); }, 300);

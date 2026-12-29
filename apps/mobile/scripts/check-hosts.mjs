// Checks src/store.ts with a stand-in for the link: the addresses a computer tells are saved with it, whatever became of its row meanwhile,
// and a computer that was forgotten does not come back.
// VI: Kiểm tra src/store.ts với bản giả của kết nối: các địa chỉ máy tính báo được lưu cùng nó, dù dòng của nó đã đổi thế nào trong lúc đó, và
// VI: máy đã quên thì không quay lại.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';

const [WIFI, TAIL] = ['ws://192.168.1.5:6780', 'ws://100.101.102.103:6780'];
const saved = new Map([['flowie.hosts', JSON.stringify([{ id: 'pc', name: 'PC', endpoints: [WIFI], desktopKey: 'k', pairedAt: 1 }])]]);
const links = [];
globalThis.standIn = { saved, links };
// The phone's own parts and the link are not here; this is what store.ts uses of them. VI: Các phần của điện thoại và kết nối không có ở đây; đây là những gì store.ts dùng.
const STAND_INS = {
   'expo-file-system': 'export class File {} export const Paths = {};',
   'expo-secure-store':
      'const { saved } = globalThis.standIn; export const getItemAsync = async (key) => saved.get(key) ?? null; export const setItemAsync = async (key, text) => void saved.set(key, text); export const deleteItemAsync = async (key) => void saved.delete(key);',
   'expo-network': 'export const addNetworkStateListener = () => {}; export const getNetworkStateAsync = async () => ({});',
   react: 'export const useSyncExternalStore = () => {};',
   'react-native':
      "export const AppState = { addEventListener() {} }; export const Dimensions = { get: () => ({ width: 400, height: 800 }), addEventListener() {} }; export const Linking = {}; export const Platform = { OS: 'android', select: (one) => one.android }; export const useWindowDimensions = () => ({});",
   '../app.json': "export const expo = { version: '99.0.0' };",
   './link': `export class LostAnswer extends Error {} export const pairingFrom = () => {};
      export class Link {
         constructor(pairing, onEvent, onStatus, onAddresses) { Object.assign(this, { pairing, onStatus, onAddresses }); globalThis.standIn.links.push(this); }
         connect() { return Promise.resolve('unreachable'); }
         call() { return new Promise(() => {}); }
         close() {}
      }`,
};
registerHooks({
   resolve: (name, context, next) =>
      STAND_INS[name]
         ? { url: `data:text/javascript,${encodeURIComponent(STAND_INS[name])}`, shortCircuit: true }
         : next(name.startsWith('.') && !/\.\w+$/.test(name.replace('.generated', '')) ? `${name}.ts` : name, context),
   load: (url, context, next) =>
      url.endsWith('.ts')
         ? { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } }).outputText }
         : next(url, context),
});
// The check for a new version stays off the network. VI: Việc kiểm tra bản mới không ra mạng.
globalThis.fetch = () => Promise.reject(new Error('no network'));
const { forget, getState, load, reconnect, rename } = await import('../src/store.ts');
const kept = () => JSON.parse(saved.get('flowie.hosts')).map(({ id, label, endpoints }) => ({ id, label, endpoints }));

await load();
await rename('pc', 'Home');
links[0].onAddresses([WIFI, TAIL]);
links[0].onStatus('online');
await new Promise(setImmediate);
assert.deepEqual(kept(), [{ id: 'pc', label: 'Home', endpoints: [WIFI, TAIL] }]);
await rename('pc', 'Desk');
assert.deepEqual(kept(), [{ id: 'pc', label: 'Desk', endpoints: [WIFI, TAIL] }]);
// A new link starts from what was told. VI: Kết nối mới bắt đầu từ những gì đã được báo.
reconnect('pc');
assert.deepEqual(links.at(-1).pairing.endpoints, [WIFI, TAIL]);

await forget('pc');
links.at(-1).onAddresses([WIFI]);
links.at(-1).onStatus('online');
await new Promise(setImmediate);
assert.deepEqual([getState().hosts, kept()], [[], []]);
console.log('ok: hosts');
process.exit();

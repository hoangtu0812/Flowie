// Words that wait to be shown with others (DTD-2397), when their chat is opened again or its daemon goes meanwhile: the interface's own store,
// with a main process played here. VI: Chữ đang chờ để hiện chung (DTD-2397), khi chat của nó được mở lại hoặc daemon mất trong lúc đó: chính
// VI: store của giao diện, với tiến trình chính được diễn ở đây.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder, ui;
const heard = new Map();
let open;
const kept = new Map();
globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.electronOfTest = {
   ipcRenderer: {
      on: (channel, listener) => heard.set(channel, listener),
      invoke: (channel) => (channel === 'chat:open' ? new Promise((done) => (open = (value) => done({ ok: true, value }))) : new Promise(() => {})),
   },
};
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-chat-reopen-unit-'));
   const file = join(folder, 'store.mjs');
   const electron = {
      name: 'electron',
      setup(at) {
         at.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'played' }));
         at.onLoad({ filter: /.*/, namespace: 'played' }, () => ({ contents: 'module.exports = globalThis.electronOfTest' }));
      },
   };
   await build({ entryPoints: ['src/ai-ui/store.ts'], bundle: true, format: 'esm', platform: 'browser', outfile: file, logLevel: 'silent', plugins: [electron], define: { 'process.env.NODE_ENV': '"test"' } });
   ui = await import(pathToFileURL(file).href);
   ui.listenToChats();
});
after(() => rm(folder, { recursive: true, force: true }));

const later = (ms) => new Promise((done) => setTimeout(done, ms));
const words = (id, text) => ({ kind: 'text', id, text });
const says = (chatId, record, order) => heard.get('ai:chat:record')({}, chatId, record, order);
const shown = (chatId) => ui.useChats.getState()[chatId].records.filter(({ kind }) => kind === 'text').map(({ text }) => text);
const at = (seq) => ({ epoch: 'd1', seq });
async function opened(chatId, records, order, meanwhile) {
   const opening = ui.openChat(chatId, 'w1');
   meanwhile?.();
   open({ chatId, status: 'working', turnStartedAt: 1, records, order });
   await opening;
}

test('a chat opened again while its words come in has every one of them, each at its newest', async () => {
   await opened('c1', [words('t1', 'a')], at(1));
   says('c1', words('t1', 'a b'), at(2));
   says('c1', words('t1', 'a b c'), at(3));
   says('c1', words('t2', 'x'), at(4));
   assert.deepEqual(shown('c1'), ['a b'], 'the rest waits');
   await opened('c1', [words('t1', 'a b c'), words('t2', 'x y')], at(5), () => {
      says('c1', words('t2', 'x y'), at(5));
      says('c1', words('t3', 'new'), at(6));
   });
   assert.deepEqual(shown('c1'), ['a b c', 'x y', 'new']);
   says('c1', words('t3', 'new words'), at(7));
   await later(150);
   assert.deepEqual(shown('c1'), ['a b c', 'x y', 'new words']);
});

test('words that waited since before the open do not come over a snapshot that says no place', async () => {
   await opened('c2', [words('t1', 'a')]);
   says('c2', words('t1', 'a b'));
   says('c2', words('t1', 'a b c'));
   await opened('c2', [words('t1', 'a b c d')]);
   await later(150);
   assert.deepEqual(shown('c2'), ['a b c d']);
});

test('words that wait when the daemon goes stand in the chat, before the end of the turn', async () => {
   await opened('c3', [words('t1', 'a')], at(1));
   says('c3', words('t1', 'a b'), at(2));
   says('c3', words('t2', 'last'), at(3));
   ui.sessionsGone();
   const { state, records } = ui.useChats.getState().c3;
   assert.deepEqual(records.map(({ kind, text }) => text ?? kind), ['a b', 'last', 'turn']);
   assert.equal(state.status, 'idle');
   await later(150);
   assert.equal(ui.useChats.getState().c3.records.length, 3);
});

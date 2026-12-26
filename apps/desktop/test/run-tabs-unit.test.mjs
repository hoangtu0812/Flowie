// The tabs of an automation's runs (run-tabs.ts): what the bell counts and what Activity lists.
// VI: Các tab của những lần chạy của automation (run-tabs.ts): chuông đếm gì và Activity liệt kê gì.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const built = buildSync({ entryPoints: [fileURLToPath(new URL('../src/ai-ui/run-tabs.ts', import.meta.url))], bundle: true, format: 'cjs', write: false }).outputFiles[0].text;
const module = { exports: {} };
new Function('module', 'exports', built)(module, module.exports);
const { countUnread, listed, told } = module.exports;

const tab = (id, automation, createdAt) => ({ id, automation, createdAt });

test('the bell counts the unread runs of one automation once', () => {
   const tabs = [tab('a1', 'a', 1), tab('a2', 'a', 2), tab('b1', 'b', 1), tab('chat', undefined, 0)];
   const result = (tabId, read = false) => ({ id: `r-${tabId}`, tabId, read });
   assert.equal(countUnread([result('a1'), result('a2'), result('b1'), result('chat'), result('gone')], tabs), 4);
   assert.equal(countUnread([result('a1', true), result('a2')], tabs), 1);
   assert.equal(countUnread([result('a1', true)], tabs), 0);
   // Without its tab a run still counts with the others. VI: Không còn tab thì lần chạy vẫn được đếm chung với các lần kia.
   const closed = { ...result('a0'), run: { automation: 'a', chatId: 'c0' } };
   assert.equal(countUnread([result('a1'), closed], tabs), 1);
   assert.equal(countUnread([result('a1', true), closed], tabs), 1);
});

test('how a run ended is told once: not by a chat at work, not again after a result, but when the chat was only read', () => {
   const results = [{ tabId: 'a1', at: 5 }];
   for (const [state, tabId, at, expected] of [[undefined, 'b1', 5, false], ['working', 'b1', 5, true], ['waiting', 'b1', 5, true], ['failed', 'b1', 5, false], ['done', 'a1', 5, true], ['failed', 'a1', 6, false]]) {
      assert.equal(told(state && { state }, results, tabId, at), expected, `${state} ${tabId} ${at}`);
   }
});

test('of the runs without a tab Activity lists the newest unread one of each automation', () => {
   const closed = (id, automation, at, read = false) => ({ id, at, read, run: { automation, chatId: id } });
   const results = [closed('a3', 'a', 3, true), closed('a2', 'a', 2), { id: 'chat', at: 1, read: true }, closed('a1', 'a', 1), closed('b1', 'b', 1)];
   assert.deepEqual(listed(results).map(({ id }) => id), ['a2', 'chat', 'b1']);
});

// The tabs of an automation's runs (run-tabs.ts): which are closed, and what the bell counts.
// VI: Các tab của những lần chạy của automation (run-tabs.ts): tab nào được đóng, và chuông đếm gì.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const built = buildSync({ entryPoints: [fileURLToPath(new URL('../src/ai-ui/run-tabs.ts', import.meta.url))], bundle: true, format: 'cjs', write: false }).outputFiles[0].text;
const module = { exports: {} };
new Function('module', 'exports', built)(module, module.exports);
const { countUnread, olderRuns } = module.exports;

const tab = (id, automation, createdAt) => ({ id, automation, createdAt });

test('of each automation only the newest finished run keeps its tab, never at the cost of one unread, waiting or in use', () => {
   const tabs = [tab('a1', 'a', 1), tab('a2', 'a', 2), tab('a3', 'a', 3), tab('a4', 'a', 4), tab('a5', 'a', 5), tab('b1', 'b', 1), tab('mine', undefined, 0)];
   const older = (going, kept) => olderRuns(tabs, ({ id }) => !going.includes(id), ({ id }) => kept.includes(id)).map(({ id }) => id);
   assert.deepEqual(older([], []), ['a1', 'a2', 'a3', 'a4']);
   assert.deepEqual(older(['a5'], []), ['a1', 'a2', 'a3'], 'one still going replaces nothing');
   assert.deepEqual(older(['a2'], ['a3']), ['a1', 'a4']);
});

test('the bell counts the unread runs of one automation once', () => {
   const tabs = [tab('a1', 'a', 1), tab('a2', 'a', 2), tab('b1', 'b', 1), tab('chat', undefined, 0)];
   const result = (tabId, read = false) => ({ id: `r-${tabId}`, tabId, read });
   assert.equal(countUnread([result('a1'), result('a2'), result('b1'), result('chat'), result('gone')], tabs), 4);
   assert.equal(countUnread([result('a1', true), result('a2')], tabs), 1);
   assert.equal(countUnread([result('a1', true)], tabs), 0);
});

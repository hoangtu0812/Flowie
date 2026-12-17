// What a Waiting item shows in the Home column list without the app (DTD-1738): the first line of its note, short.
// VI: Việc Waiting hiện gì trong danh sách ở cột Home, không cần app (DTD-1738): dòng đầu của note, cho ngắn.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let items;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-items-unit-'));
   const file = join(folder, 'bot-items.mjs');
   await build({ entryPoints: ['src/ai-ui/bot-items.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
   items = await import(pathToFileURL(file).href);
});
after(() => rm(folder, { recursive: true, force: true }));

test('what a waiting item waits for is the first line of its note, without markdown marks', () => {
   assert.equal(items.waitingOn('PR #12 to be merged\nthen deploy'), 'PR #12 to be merged');
   assert.equal(items.waitingOn('\n\n- **CI** on `main`'), 'CI on main');
   assert.equal(items.waitingOn('> https://example.com/pull/7'), 'https://example.com/pull/7');
});

test('no note, or a note of blanks, says nothing; a long line is cut with an ellipsis', () => {
   assert.equal(items.waitingOn(undefined), '');
   assert.equal(items.waitingOn('  \n * \n'), '');
   const cut = items.waitingOn('a'.repeat(100), 20);
   assert.equal(cut.length, 20);
   assert.ok(cut.endsWith('…'));
});

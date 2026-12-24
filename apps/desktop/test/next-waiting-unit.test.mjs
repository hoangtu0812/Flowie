// The order "Go to the agent waiting on you longest" follows. VI: Thứ tự của phím "tới agent đang chờ bạn lâu nhất".
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { build } from 'esbuild';

test('the agent waiting longest comes first, then the next, and round again', async () => {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-waiting-unit-'));
   try {
      const file = join(folder, 'inbox.mjs');
      await build({ entryPoints: ['src/ai-ui/inbox.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
      const { nextWaiting } = await import(pathToFileURL(file).href);
      const one = (paneKey, state, stateStartedAt) => ({ paneKey, state, stateStartedAt });
      const all = [one('late', 'waiting', 30), one('busy', 'working', 1), one('early', 'blocked', 10)];
      const next = (visited) => nextWaiting(all, visited)?.paneKey;
      assert.deepEqual([next(''), next('early'), next('late'), next('gone')], ['early', 'late', 'early', 'early']);
      assert.equal(nextWaiting([one('busy', 'working', 1)], ''), undefined);
   } finally {
      await rm(folder, { recursive: true, force: true });
   }
});

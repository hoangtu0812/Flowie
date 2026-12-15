import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import agents from '../dist/agents.js';
import { installAgent } from '../ci/agent/install.mjs';

test('what an agent still needs is found, in order', async (t) => {
   const { folder, env, missing } = await installAgent(t);
   Object.assign(process.env, env);
   const check = () => agents.whatIsMissing('claude', folder);
   assert.equal(await check(), undefined);
   for (const name of ['flowie', 'sign-in', 'program']) {
      await missing(name);
      assert.equal(await check(), name);
   }
});

test('a program the repository brings along is not run', async (t) => {
   const { folder, env } = await installAgent(t);
   Object.assign(process.env, env);
   await writeFile(join(folder, 'claude.cmd'), '@exit 1\r\n');
   await writeFile(join(folder, 'claude'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
   assert.equal(await agents.whatIsMissing('claude', folder), undefined);
});

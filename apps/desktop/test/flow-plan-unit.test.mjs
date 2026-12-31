// What each agent may do for a step under both choices of how commands run (DTD-2428), so a button never says one thing and runs another.
// VI: Mỗi agent được làm gì ở một bước theo cả hai lựa chọn cách chạy lệnh (DTD-2428), để nút không nói một đằng chạy một nẻo.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { build } from 'esbuild';

test('the access of every agent under each choice, with and without one of its own', async () => {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-plan-unit-'));
   try {
      const outfile = join(folder, 'flow-plan.mjs');
      await build({ entryPoints: ['src/ai/flow-plan.ts'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
      const { accessFor, asksStill } = await import(pathToFileURL(outfile).href);
      // For a code step and a test step: not chosen, `ask`, `alone`, and whether it goes on asking then.
      // VI: Cho bước code và bước test: chưa chọn, `ask`, `alone`, và khi đó nó có còn hỏi không.
      const table = {
         claude: { code: ['edit', 'edit', 'auto', false], test: ['ask', 'ask', 'auto', false] },
         codex: { code: ['ask', 'ask', 'edit', false], test: ['ask', 'ask', 'edit', false] },
         antigravity: { code: ['edit', 'edit', 'edit', true], test: ['ask', 'ask', 'ask', true] },
         opencode: { code: ['edit', 'edit', 'edit', true], test: ['ask', 'ask', 'ask', true] },
      };
      for (const [agent, kinds] of Object.entries(table)) {
         for (const [kind, wanted] of Object.entries(kinds)) {
            assert.deepEqual([...[undefined, 'ask', 'alone'].map((choice) => accessFor(kind, agent, undefined, choice)), asksStill(kind, agent, undefined, 'alone')], wanted, `${agent} ${kind}`);
            assert.ok(![undefined, 'ask'].some((choice) => asksStill(kind, agent, undefined, choice)));
            // Its agent or model alone is no access of its own. VI: Chỉ đặt agent hay model thì chưa phải là đặt quyền riêng.
            assert.equal(accessFor(kind, agent, { agent, model: 'x' }, 'ask'), wanted[1]);
            for (const choice of [undefined, 'ask', 'alone']) {
               for (const access of ['read', 'ask', 'edit', 'auto', 'full']) assert.equal(accessFor(kind, agent, { access }, choice), access === 'auto' && agent !== 'claude' ? 'edit' : access, `${agent} ${kind} ${access} ${choice}`);
               assert.equal(asksStill(kind, agent, { access: 'ask' }, choice), false);
            }
         }
         // The choice is only about steps that write or test code. VI: Lựa chọn chỉ nói về bước viết hay thử code.
         for (const kind of ['ba', 'rc', 'rs', 'doc', 'cmd', 'dep', 'own']) assert.equal(new Set([undefined, 'ask', 'alone'].map((choice) => accessFor(kind, agent, undefined, choice))).size, 1, `${agent} ${kind}`);
      }
   } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
   }
});

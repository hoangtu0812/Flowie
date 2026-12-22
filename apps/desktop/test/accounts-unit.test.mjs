// `flowie account list`: what it says of each agent, and which model stands for each tier.
// VI: `flowie account list`: nó nói gì về từng agent, và model nào ứng với mỗi bậc.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { accountOf, tiersOf } = require('../dist/ai/accounts.js');
const { show } = require('../dist/cli.js');
const list = (...ids) => [{ value: 'default', label: 'Default · Sol' }, ...ids.map((value) => ({ value, label: value }))];

test('each tier takes the newest model whose name fits, a missing one the tier below, and the person may choose', () => {
   const codex = list('gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-astra', 'gpt-6-luna', 'gpt-5.6-luna');
   assert.deepEqual(tiersOf('codex', codex), { cheap: 'gpt-6-luna', good: 'gpt-6.1-terra', strong: 'gpt-6.2-sol', strongest: 'gpt-6.3-astra' });
   assert.deepEqual(tiersOf('claude', list('opus', 'sonnet')), { cheap: 'sonnet', good: 'sonnet', strong: 'opus', strongest: 'opus' });
   assert.deepEqual(
      tiersOf('antigravity', list('gemini-4-neon', 'gemini-4-carbon', 'gemini-helium', 'gemini-4-hydrogen', 'gemini-pro-orchestrator-neon')),
      { cheap: 'gemini-4-hydrogen', good: 'gemini-helium', strong: 'gemini-4-carbon', strongest: 'gemini-4-neon' }
   );
   // A choice the agent does not offer is passed over. VI: Lựa chọn mà agent không có thì bỏ qua.
   const chosen = tiersOf('codex', codex, { codex: { good: 'gpt-6.2-sol', cheap: 'gone', strong: 5 } });
   assert.deepEqual([chosen.good, chosen.cheap, chosen.strong], ['gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.2-sol']);
   for (const broken of [null, 'x', [], { codex: null }]) assert.equal(tiersOf('codex', codex, broken).good, 'gpt-6.1-terra');
   assert.equal(tiersOf('opencode', list('a/b')), undefined);
   assert.equal(tiersOf('codex', list()), undefined);
});

test('sign-in and usage are told apart: signed out, expired, turned off, stale numbers', () => {
   const info = { id: 'claude', name: 'Claude Code', installed: true };
   const windows = [{ key: 'session', label: '5 hours', usedPercent: 41.6, resetsAt: Date.UTC(2026, 11, 22) }];
   const of = (usage) => accountOf(info, [], usage && { agent: 'claude', windows: [], checkedAt: 0, ...usage });
   assert.deepEqual([of({ windows, checkedAt: 1 }).signedIn, of({ problem: 'not-signed-in' }).signedIn, of({ problem: 'expired', windows }).signedIn], [true, false, false]);
   assert.deepEqual([of({ problem: 'network' }).signedIn, of({ problem: 'network', windows }).signedIn], [null, true]);
   assert.deepEqual(of({ windows }).usage, [{ window: '5 hours', usedPercent: 42, resetsAt: '2026-12-22T00:00:00.000Z' }]);
   assert.equal(of(undefined).usageProblem, 'off-in-settings');
   const text = show('account.list', [of({ windows, plan: 'Claude Max' }), accountOf({ ...info, name: 'Codex', installed: false }, [], undefined)]);
   assert.match(text, /^Claude Code \(claude\): signed in, Claude Max\n {3}usage: 5 hours 42% used, resets 2026-12-22T00:00:00\.000Z\n/);
   assert.match(text, /Codex: not installed$/);
});

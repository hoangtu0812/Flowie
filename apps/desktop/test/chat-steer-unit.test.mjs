// A message sent while the agent works, when the chat's messages do not wait (Settings › Bots, DTD-1797): Claude Code
// and Codex read it in the turn that runs, once; a chat whose messages wait keeps it for the next turn.
// VI: Tin gửi khi agent đang làm, khi tin của chat không phải chờ (Settings › Bot, DTD-1797): Claude Code và Codex đọc nó
// VI: ngay trong lượt đang chạy, một lần; chat có tin phải chờ thì giữ nó cho lượt sau.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url));
let folder;
let Chats;
let bundled;
const open = [];

before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-chat-steer-unit-')));
   process.env.FLOWIE_CLAUDE_PATH = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
   process.env.FLOWIE_CODEX_PATH = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
   process.env.FAKE_CLAUDE_LOG = join(folder, 'claude.log');
   const electron = join(folder, 'electron.cjs');
   writeFileSync(electron, "exports.app = { getVersion: () => '0.0.0-test' };");
   bundled = join(APP, 'node_modules', '.flowie-test', `chat-steer-${process.pid}.cjs`);
   await build({
      entryPoints: [join(APP, 'src', 'ai', 'chat.ts')],
      bundle: true,
      format: 'cjs',
      platform: 'node',
      outfile: bundled,
      logLevel: 'silent',
      alias: { electron },
      external: ['@anthropic-ai/claude-agent-sdk'],
   });
   ({ Chats } = createRequire(import.meta.url)(bundled));
});
after(async () => {
   for (const one of open) one.closeAll();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
   if (bundled) await rm(bundled, { force: true });
});

const run = async (agent, steers) => {
   const chats = new Chats(join(folder, 'journals'), () => {}, async () => folder, undefined, undefined, undefined, () => steers);
   open.push(chats);
   const id = randomUUID();
   chats.open(id, 'r::/w', agent);
   const records = () => chats.recordsOf(id);
   const says = (text) => records().some((one) => one.kind === 'text' && one.text.includes(text));
   await chats.message(id, 'work in steps');
   await until('the first step', () => says('Step one.'));
   await chats.message(id, 'also the docs');
   return { chats, id, records, says };
};

for (const agent of ['claude', 'codex']) {
   test(`${agent} reads a message in the turn that runs`, async () => {
      const { chats, id, records, says } = await run(agent, true);
      assert.deepEqual(chats.stateOf(id).queued, []);
      await until('the second step', () => says('Step two, told: also the docs.'));
      await until('the turn to end', () => chats.stateOf(id).status === 'idle');
      assert.deepEqual(records().filter(({ kind }) => kind === 'user').map(({ text }) => text), ['work in steps', 'also the docs']);
      assert.equal(records().filter(({ kind }) => kind === 'turn').length, 1);
      // Idle again, the next message opens a turn as usual. VI: Rảnh lại thì tin sau mở lượt như thường.
      await chats.message(id, 'hello again');
      await until('the next turn', () => records().filter(({ kind }) => kind === 'turn').length === 2);
   });
}

test('a chat whose messages wait keeps it for the next turn', async () => {
   const { chats, id, records, says } = await run('claude', false);
   assert.deepEqual(chats.stateOf(id).queued.map(({ text }) => text), ['also the docs']);
   await until('both turns', () => records().filter(({ kind }) => kind === 'turn').length === 2);
   assert.ok(says('Step two, told: nothing.'));
});

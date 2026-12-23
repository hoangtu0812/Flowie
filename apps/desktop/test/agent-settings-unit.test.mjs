// Settings › Agents (DTD-1796, DTD-1826): what a new chat starts with, which saved chats go with a deleted worktree,
// which CLI version counts as newer, and when the computer is kept awake.
// VI: Settings › Agent (DTD-1796, DTD-1826): chat mới bắt đầu với gì, chat đã lưu nào bị xóa cùng worktree, bản CLI nào
// VI: tính là mới hơn, và khi nào giữ máy thức.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const APP = fileURLToPath(new URL('..', import.meta.url));
let folder, bundled, all;

before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-agent-settings-')));
   process.env.FLOWIE_CLAUDE_PATH = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
   process.env.FLOWIE_CODEX_PATH = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
   const electron = join(folder, 'electron.cjs');
   writeFileSync(electron, "exports.app = { getVersion: () => '0.0.0-test' }; exports.net = {}; exports.powerSaveBlocker = {};");
   bundled = join(APP, 'node_modules', '.flowie-test', `agent-settings-${process.pid}.cjs`);
   await build({
      stdin: {
         contents: ['ai/chat', 'ai/agent-settings', 'ai/agent-updates', 'agent-care'].map((file) => `export * from ${JSON.stringify(join(APP, 'src', file))};`).join('\n'),
         resolveDir: APP,
      },
      bundle: true, format: 'cjs', platform: 'node', outfile: bundled, logLevel: 'silent',
      alias: { electron },
      external: ['@anthropic-ai/claude-agent-sdk'],
   });
   all = createRequire(import.meta.url)(bundled);
});
after(async () => {
   await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
   if (bundled) await rm(bundled, { force: true });
});

const settings = (change = {}) => ({ ...all.AGENTS_DEFAULTS, ...change });
const chats = (name, of) => new all.Chats(join(folder, name), () => {}, async () => folder, undefined, undefined, undefined, undefined, (agent) => all.chatStart(of(), agent));

test('a new Claude chat starts on Sonnet with medium effort and asks; another agent keeps its own model', () => {
   const run = chats('fresh', () => settings());
   const { model, effort, permissionMode } = run.open(randomUUID(), 'w', 'claude');
   assert.deepEqual({ model, effort, permissionMode }, { model: 'sonnet', effort: 'medium', permissionMode: 'default' });
   const codex = run.open(randomUUID(), 'w', 'codex');
   assert.equal(codex.model, 'default');
   run.closeAll();
});

test('the settings change new chats only; an agent’s own permission wins, and Auto is only for Claude Code', () => {
   let now = settings();
   const run = chats('changed', () => now);
   const old = randomUUID();
   run.open(old, 'w', 'claude');
   run.close(old);
   now = settings({ permission: 'auto', each: { claude: { model: 'opus', effort: 'high' }, antigravity: { permission: 'plan' } } });
   assert.equal(run.open(old, 'w', 'claude').model, 'sonnet', 'the older chat keeps its choice');
   const fresh = run.open(randomUUID(), 'w', 'claude');
   assert.deepEqual([fresh.model, fresh.effort, fresh.permissionMode], ['opus', 'high', 'auto']);
   assert.equal(run.open(randomUUID(), 'w', 'codex').permissionMode, 'default');
   assert.equal(run.open(randomUUID(), 'w', 'antigravity').permissionMode, 'plan');
   run.closeAll();
});

test('deleting a worktree’s chats leaves every other chat and unreadable files', () => {
   const run = chats('forget', () => settings());
   const [mine, mineToo, other] = [randomUUID(), randomUUID(), randomUUID()];
   for (const [id, place] of [[mine, 'gone'], [mineToo, 'gone'], [other, 'kept']]) run.open(id, place, 'claude');
   run.close(mineToo);
   const broken = join(folder, 'forget', `${randomUUID()}.json`);
   writeFileSync(broken, '{');
   assert.deepEqual(run.forgetWorktree('gone').sort(), [mine, mineToo].sort());
   assert.equal(existsSync(join(folder, 'forget', `${mine}.json`)), false);
   run.close(other);
   assert.equal(JSON.parse(readFileSync(join(folder, 'forget', `${other}.json`), 'utf8')).worktreeId, 'kept');
   assert.ok(existsSync(broken));
});

test('a newer version is one with a higher number, and an answer that is no version is left out', async () => {
   assert.equal(all.isNewer('2.10.0', '2.9.9'), true);
   assert.equal(all.isNewer('2.9.9', '2.10.0'), false);
   assert.equal(all.isNewer('2.1.0', '2.1.0'), false);
   assert.equal(all.isNewer(undefined, '1.0.0'), false);
   const asked = [];
   const found = await all.latestVersions(async (url) => {
      asked.push(url);
      if (url.includes('codex')) return { ok: true, json: async () => ({ latest: 'soon' }) };
      if (url.includes('opencode')) throw new Error('offline');
      return { ok: true, json: async () => ({ latest: '2.0.1', stable: '2.0.1' }) };
   }, 'http://registry.test');
   assert.deepEqual(found, { claude: '2.0.1' });
   assert.equal(asked.length, 3, 'Antigravity is on no registry');
});

test('the computer stays awake while agents work, always, or never', () => {
   const kind = (awake, busy, screen = false) => all.awakeKind({ awake, screen }, busy);
   assert.equal(kind('agents', false), undefined);
   assert.equal(kind('agents', true), 'prevent-app-suspension');
   assert.equal(kind('always', false, true), 'prevent-display-sleep');
   assert.equal(kind('off', true, true), undefined);
});

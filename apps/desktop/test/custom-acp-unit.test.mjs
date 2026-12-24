import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { programInShim } from '../dist/ai/agent-path.js';
import { chatStart, modeFor, AGENTS_DEFAULTS } from '../dist/ai/agent-settings.js';
import { commandWords, customId, isCustom, isCustomAgent } from '../dist/ai/custom-agent.js';

const { acpAllows, inFolder } = createRequire(import.meta.url)('../dist/ai/chat-acp.js');

const folder = mkdtempSync(join(tmpdir(), 'flowie-acp-'));
const outside = mkdtempSync(join(tmpdir(), 'flowie-acp-outside-'));
after(() => [folder, outside].forEach((one) => rmSync(one, { recursive: true, force: true })));

test('a command is a program and its arguments, with quotes and no shell', () => {
   assert.deepEqual(commandWords('gemini --experimental-acp'), ['gemini', '--experimental-acp']);
   assert.deepEqual(commandWords('"C:\\Program Files\\a b\\agent.exe" acp --name=\'x y\''), ['C:\\Program Files\\a b\\agent.exe', 'acp', '--name=x y']);
   assert.deepEqual(commandWords('agent a&b $HOME'), ['agent', 'a&b', '$HOME']);
   for (const bad of ['', '   ', '"open', "agent 'x", '""']) assert.equal(commandWords(bad), undefined, bad);
});

test('an id comes from the name, is not used twice, and settings take only whole agents', () => {
   assert.equal(customId('Trợ lý Đẹp', []), 'acp-tro-ly-dep');
   assert.equal(customId('Gemini', ['acp-gemini']), 'acp-gemini-2');
   assert.equal(customId('日本', []), 'acp-agent');
   assert.ok(isCustom(customId('x'.repeat(40), ['acp-' + 'x'.repeat(30)])));
   assert.ok(!isCustom('claude') && !isCustom('acp-') && !isCustom('acp-../x'));
   const agent = { id: 'acp-gemini', name: 'Gemini', command: 'gemini acp' };
   assert.ok(isCustomAgent(agent));
   for (const bad of [null, {}, { ...agent, id: 'claude' }, { ...agent, name: ' ' }, { ...agent, command: '"' }, { ...agent, command: 'a\nb' }, { ...agent, more: 1 }]) {
      assert.ok(!isCustomAgent(bad), JSON.stringify(bad));
   }
});

test('an added agent starts asking where it has no Auto or Plan', () => {
   assert.equal(modeFor('acp-gemini', 'plan'), 'default');
   assert.equal(modeFor('acp-gemini', 'acceptEdits'), 'acceptEdits');
   assert.equal(modeFor('codex', 'plan'), 'plan');
   assert.equal(modeFor('codex', 'auto'), 'default');
   assert.equal(chatStart({ ...AGENTS_DEFAULTS, permission: 'plan' }, 'acp-gemini').permissionMode, 'default');
});

test('the shim of npx names its script', () => {
   const shim = 'SET "NODE_EXE=%~dp0\\node.exe"\r\nSET "NPX_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npx-cli.js"\r\n"%NODE_EXE%" "%NPX_CLI_JS%" %*';
   assert.equal(programInShim('C:/node', shim), join('C:/node', 'node_modules\\npm\\bin\\npx-cli.js'));
});

test('Accept edits allows edits of named files inside the worktree only, and Full access allows all', () => {
   mkdirSync(join(folder, 'src'));
   mkdirSync(join(folder, '.git'));
   writeFileSync(join(folder, 'src', 'a.ts'), '');
   // A junction needs no right on Windows. VI: Junction không cần quyền gì trên Windows.
   symlinkSync(outside, join(folder, 'link'), 'junction');
   symlinkSync(join(outside, 'gone'), join(folder, 'nowhere'), 'junction');
   for (const file of ['src/a.ts', 'src/new/deep.ts', join(folder, 'b.ts')]) assert.ok(inFolder(folder, file), file);
   for (const file of ['../x.ts', join(outside, 'x.ts'), 'link/x.ts', 'link/new/x.ts', 'nowhere/x.ts', '.git/hooks/pre-commit', 'src/.GIT/config', '.']) {
      assert.ok(!inFolder(folder, file), file);
   }
   const edit = (...paths) => ({ kind: 'edit', content: paths.map((path) => ({ type: 'diff', path, newText: '' })) });
   const allows = (mode, call) => acpAllows(mode, call, folder);
   assert.ok(allows('acceptEdits', edit('src/a.ts')));
   assert.ok(allows('acceptEdits', { kind: 'edit', locations: [{ path: 'src/a.ts' }] }));
   for (const call of [edit(), edit('src/a.ts', '../x.ts'), { kind: 'execute', content: edit('src/a.ts').content }, { kind: 'edit', locations: [{}] }, {}]) {
      assert.ok(!allows('acceptEdits', call), JSON.stringify(call));
   }
   for (const mode of ['default', 'auto', 'plan']) assert.ok(!allows(mode, edit('src/a.ts')), mode);
   assert.ok(allows('bypassPermissions', { kind: 'execute' }));
});

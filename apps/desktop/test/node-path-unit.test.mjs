// The Node Flowie starts scripts with never comes from the folder it works in (DTD-2126).
// VI: Node mà Flowie dùng để chạy script không bao giờ lấy từ thư mục đang làm việc (DTD-2126).
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { cmdShim, nodeOn, ownEnv } = require('../dist/ai/node-path.js');
const { writeHookFiles } = require('../dist/ai/terminal-agents.js');

test('node is taken by its full path from PATH, never from the folder a command runs in', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-node-'));
   await mkdir(join(folder, 'tools'));
   await Promise.all([writeFile(join(folder, 'node.exe'), ''), writeFile(join(folder, 'tools', 'node.exe'), '')]);
   const before = process.cwd();
   process.chdir(folder);
   try {
      const real = join(folder, 'tools');
      assert.equal(nodeOn(['', '.', 'tools', real].join(delimiter)), join(real, 'node.exe'));
      assert.equal(nodeOn(`"${real}"`), join(real, 'node.exe'));
      assert.match(nodeOn('.'), /not-found/);
   } finally {
      process.chdir(before);
   }
});

test('flowie.cmd runs from a folder with Vietnamese letters and spaces', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
   const folder = join(await mkdtemp(join(tmpdir(), 'flowie-shim-')), 'Tú Phạm');
   await mkdir(folder);
   const [script, shim] = [join(folder, 'say.js'), join(folder, '..', 'flowie.cmd')];
   await writeFile(script, 'console.log(process.argv.slice(2).join("|"))');
   const { text, env } = cmdShim([process.execPath, script]);
   await writeFile(shim, text);
   const said = execFileSync('cmd.exe', ['/d', '/c', shim, 'one', 'two words'], { env: { ...process.env, ...env } }).toString().trim();
   assert.equal(said, 'one|two words');
});

test('Claude Code gets a hook line every shell can run, and Codex the full path', async () => {
   const home = await mkdtemp(join(tmpdir(), 'flowie-hooks-'));
   const { claudeSettings, notify } = writeHookFiles(home, ['C:\\Program Files\\nodejs\\node.exe', 'C:\\A B\\cli.js']);
   const { hooks } = JSON.parse(await readFile(claudeSettings, 'utf8'));
   assert.equal(hooks.Stop[0].hooks[0].command, 'node "C:/A B/cli.js" hook claude');
   assert.equal(notify[0], 'C:/Program Files/nodejs/node.exe');
});

test('what the Claude SDK sets for Flowie does not reach terminals and git', () => {
   const before = process.env.NoDefaultCurrentDirectoryInExePath;
   process.env.NoDefaultCurrentDirectoryInExePath = '1';
   assert.equal(ownEnv().NoDefaultCurrentDirectoryInExePath, before);
   if (before === undefined) delete process.env.NoDefaultCurrentDirectoryInExePath;
});

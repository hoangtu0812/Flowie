// How a terminal's command is read and written for an agent, without the app (DTD-2080).
// VI: Lệnh của terminal được đọc và viết cho agent thế nào, không cần app (DTD-2080).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const folder = await mkdtemp(join(tmpdir(), 'flowie-commands-'));
after(() => rm(folder, { recursive: true, force: true }));
await build({ entryPoints: ['src/ai-ui/command-words.ts'], bundle: true, format: 'esm', outfile: join(folder, 'out.mjs'), logLevel: 'silent' });
const { readCommand, commandForAgent } = await import(pathToFileURL(join(folder, 'out.mjs')).href);

test('a command is read from both shells, on one line, and one cut in a letter still shows', () => {
   assert.equal(readCommand('C;cmdline_url=echo%20%27xin%20ch%C3%A0o%27%0Als'), "echo 'xin chào' ls");
   assert.equal(readCommand('C;cmdline=git log --format=%h; ls'), 'git log --format=%h; ls');
   assert.equal(readCommand('C;cmdline_url=ch%C3'), 'ch%C3');
   assert.equal(readCommand('C'), '');
});

test('an agent gets the command, how it ended and the end of a long output, which cannot close its own block', () => {
   assert.equal(commandForAgent('npm test', 1, 'boom', false), 'Terminal command (failed with code 1):\n```\n$ npm test\nboom\n```\n');
   assert.equal(commandForAgent('ls', 0, '', true), 'Lệnh trong terminal (chạy xong):\n```\n$ ls\n```\n');
   const long = commandForAgent('x', 0, Array.from({ length: 500 }, (_, index) => `line ${index}`).join('\n'), false);
   assert.match(long, /the end of its output/);
   assert.doesNotMatch(long, /line 299\n/);
   assert.match(long, /line 300\n[\s\S]*line 499\n/);
   assert.match(commandForAgent('cat', 0, '```\nx\n```', false), /^````$/m);
});

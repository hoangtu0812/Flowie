// The files `@` offers: git's list in a repository, and every file without the dot folders in a folder outside
// git, such as a bot's home.
// VI: Các file mà `@` gợi ý: danh sách của git trong repository, và mọi file trừ thư mục chấm ở thư mục ngoài
// VI: git, như nhà của bot.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const { listFiles } = require('../dist/ai/source.js');
const homes = [];

after(() => Promise.all(homes.map((home) => rm(home, { recursive: true, force: true, maxRetries: 5 }))));

async function folder() {
   const home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-files-')));
   homes.push(home);
   await mkdir(join(home, 'memory'));
   await mkdir(join(home, '.hidden'));
   await writeFile(join(home, 'SOUL.md'), 'soul');
   await writeFile(join(home, 'memory', 'today.md'), 'note');
   await writeFile(join(home, '.hidden', 'secret.txt'), 'x');
   return home;
}

test('a folder outside git lists its files, relative with /, without dot folders', async () => {
   const home = await folder();
   assert.deepEqual((await listFiles(home)).sort(), ['SOUL.md', 'memory/today.md']);
});

test('a repository lists what git lists, ignored files left out', async () => {
   const home = await folder();
   execFileSync('git', ['init', '-q'], { cwd: home });
   await writeFile(join(home, '.gitignore'), 'memory/\n');
   assert.deepEqual((await listFiles(home)).sort(), ['.gitignore', '.hidden/secret.txt', 'SOUL.md']);
});

// Search in files and the palette's order (DTD-2013). VI: Tìm trong file và thứ tự của bảng lệnh (DTD-2013).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const { searchFiles } = createRequire(import.meta.url)('../dist/ai/search.js');
let folder, root, plain;

before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-search-'));
   root = join(folder, 'repo');
   plain = join(folder, 'plain');
   await Promise.all([mkdir(join(root, 'src'), { recursive: true }), mkdir(plain)]);
   execFileSync('git', ['-C', root, 'init', '-q']);
   await writeFile(join(root, '.gitignore'), 'built/\n');
   await mkdir(join(root, 'built'));
   await writeFile(join(root, 'built/out.js'), 'retries\n');
   await writeFile(join(root, 'src/a.ts'), 'const Retries = 3;\r\n\r\nuse(retries, a.b);\r\n');
   await writeFile(join(root, 'src/tên có dấu.md'), 'retries: số lần thử\n');
   await writeFile(join(root, 'bin.dat'), Buffer.from('retries\0\n'));
   await writeFile(join(root, 'long.js'), `${'x'.repeat(5000)}needle${'y'.repeat(5000)}\n`);
   await writeFile(join(root, 'many.txt'), 'plenty\n'.repeat(1500));
   await writeFile(join(plain, 'note.txt'), 'retries\n');
});
after(() => rm(folder, { recursive: true, force: true }));

test('tracked and new files are searched, without ignored and binary ones, as plain text', async () => {
   const { lines, more } = await searchFiles(root, 'retries');
   assert.equal(more, false);
   assert.deepEqual(
      lines.map(({ path, line, column }) => [path, line, column]).sort(),
      [['src/a.ts', 1, 7], ['src/a.ts', 3, 5], ['src/tên có dấu.md', 1, 1]]
   );
   assert.equal(lines.find(({ line }) => line === 3).text, 'use(retries, a.b);');
   assert.equal((await searchFiles(root, 'a.b')).lines.length, 1);
   assert.equal((await searchFiles(root, 'axb')).lines.length, 0);
   assert.equal((await searchFiles(root, '--untracked')).lines.length, 0);
   assert.deepEqual(await searchFiles(root, '  '), { lines: [], more: false });
});

test('a long line is cut around the find, and a search stops at 1,000 lines', async () => {
   const [found] = (await searchFiles(root, 'needle')).lines;
   assert.equal(found.column, 5001);
   assert.ok(found.text.length <= 300 && found.text.includes('needle'));
   const many = await searchFiles(root, 'plenty');
   assert.equal(many.lines.length, 1000);
   assert.equal(many.more, true);
});

test('a folder without git is searched too', async () => {
   assert.deepEqual((await searchFiles(plain, 'retries')).lines.map(({ path }) => path), ['note.txt']);
});

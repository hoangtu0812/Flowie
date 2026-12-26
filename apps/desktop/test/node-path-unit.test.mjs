// The Node Flowie starts scripts with never comes from the folder it works in (DTD-2126).
// VI: Node mà Flowie dùng để chạy script không bao giờ lấy từ thư mục đang làm việc (DTD-2126).
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';

const { nodeOn } = createRequire(import.meta.url)('../dist/ai/node-path.js');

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
      assert.equal(nodeOn('.'), 'node');
   } finally {
      process.chdir(before);
   }
});

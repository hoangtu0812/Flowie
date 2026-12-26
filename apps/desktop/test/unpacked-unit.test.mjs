// The files outside the installed archive are run by plain Node, which cannot read inside it: whatever they load must be
// outside too, or the installed `flowie` command stops at once while every test from the source passes.
// VI: Các file nằm ngoài gói nén của bản cài do Node thường chạy, vốn không đọc được bên trong gói: thứ chúng nạp cũng phải nằm
// VI: ngoài, nếu không lệnh `flowie` của bản cài dừng ngay trong khi mọi test chạy từ mã nguồn vẫn qua.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url));

test('every file of the app that an unpacked file loads is unpacked too', () => {
   const listed = [...readFileSync(join(APP, 'electron-builder.yml'), 'utf8').matchAll(/^ {3}- (dist\/\S+\.js)\r?$/gm)].map(([, file]) => file);
   assert.ok(listed.includes('dist/cli.js'));
   for (const file of listed) {
      const path = join(APP, file);
      for (const [, name] of readFileSync(path, 'utf8').matchAll(/\b(?:require|import)\("(\.[^"]+)"\)/g)) {
         const loaded = relative(APP, createRequire(path).resolve(join(dirname(path), name))).replaceAll('\\', '/');
         assert.ok(listed.includes(loaded), `${file} loads ${loaded}`);
      }
   }
});

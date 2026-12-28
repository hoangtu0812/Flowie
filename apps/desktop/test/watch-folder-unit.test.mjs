// A watched folder that is deleted (DTD-2216): on Windows its watch goes on reporting for ever and took most of a processor core.
// VI: Thư mục đang được theo dõi bị xoá (DTD-2216): trên Windows việc theo dõi cứ báo mãi và ngốn gần trọn một nhân CPU.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
const root = mkdtempSync(join(tmpdir(), 'flowie-watch-'));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const soon = (what, read) => until(what, read, 15_000, 20);
// Changes something again and again until it is heard of: macOS starts to watch a moment after it was asked to, and what changed before is
// not told. VI: Cứ thay đổi tới khi được báo: macOS bắt đầu theo dõi sau khi được yêu cầu một lúc, và không báo thứ đã đổi trước đó.
const untilHeard = (what, change, read) => until(what, () => read() || void change(), 15_000, 500);
const folder = (name) => (mkdirSync(join(root, name)), join(root, name));
// The processor time of this process while nothing should happen. VI: Thời gian CPU của tiến trình này trong lúc không có gì phải xảy ra.
async function quiet() {
   const from = process.cpuUsage();
   await wait(1500);
   const { user, system } = process.cpuUsage(from);
   assert.ok(user + system < 200_000, `${Math.round((user + system) / 1000)} ms of processor time in 1.5 s`);
}

test('the themes folder is deleted: the pane is told, nothing goes on, and a folder made again counts from the next read', async () => {
   const { ThemeStore } = require('../dist/ai/themes.js');
   // Its full name, so that only the endless reports are measured here. VI: Tên đầy đủ, để ở đây chỉ đo việc báo mãi không dứt.
   const themes = realpathSync.native(folder('themes'));
   let told = 0;
   const store = new ThemeStore(themes, () => told++);
   store.watch();
   const edit = () => writeFileSync(join(themes, 'a.json'), String(Math.random()));
   await untilHeard('a change', edit, () => told > 0);
   await wait(300);
   told = 0;
   rmSync(themes, { recursive: true });
   await quiet();
   await soon('the pane is told', () => told > 0);
   folder('themes');
   await wait(300);
   told = 0;
   assert.equal(store.active(), null);
   await untilHeard('a change in the new folder', edit, () => told > 0);
});

test('a folder that is deleted, or replaced by another, is heard of once and no more; other changes go on', async () => {
   const { watchFolder } = require('../dist/watch-folder.js');
   for (const again of [false, true]) {
      const names = [];
      let gone = 0;
      const one = folder(`one-${again}`);
      watchFolder(one, (name) => names.push(name), () => gone++);
      const change = () => {
         writeFileSync(join(one, 'a.txt'), 'a');
         rmSync(join(one, 'a.txt'));
         writeFileSync(join(one, 'b.txt'), String(Math.random()));
      };
      await untilHeard('both files', change, () => names.includes('a.txt') && names.includes('b.txt'));
      assert.equal(gone, 0);
      rmSync(one, { recursive: true });
      // Windows may hold the name until the watch is closed. VI: Windows có thể giữ tên đó tới khi việc theo dõi được đóng.
      if (again) try { mkdirSync(one); } catch (cause) { assert.equal(cause.code, 'EPERM'); }
      await soon('the end', () => gone > 0);
      const heard = names.length;
      await quiet();
      assert.deepEqual([gone, names.length], [1, heard]);
   }
   assert.throws(() => watchFolder(join(root, 'none'), () => {}), { code: 'ENOENT' });
});

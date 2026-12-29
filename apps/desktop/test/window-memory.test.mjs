// What the window keeps while nothing changes: it stays open for days, so a little at every look adds up to gigabytes (DTD-2358).
// VI: Những gì cửa sổ giữ lại khi không có gì đổi: nó mở suốt nhiều ngày, nên mỗi lần nhìn giữ thêm một ít là thành hàng GB (DTD-2358).
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';

let work, pane;
before(async () => {
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'diff', path: 'big.txt' }],
      make: (repository, git) => {
         const file = join(repository, 'big.txt');
         writeFileSync(file, 'one\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'one line');
         writeFileSync(file, Array.from({ length: 5000 }, (_none, n) => `line ${n} ${'x'.repeat(190)}`).join('\n'));
      },
   });
   pane = work.pane;
});
after(() => work?.end());

test('a long diff left open takes no more memory, however often it is read again', async () => {
   await pane.getByText('line 7 xxx').first().waitFor();
   const page = await pane.context().newCDPSession(pane);
   await page.send('Performance.enable');
   const heap = async () => {
      for (let i = 0; i < 3; i++) await page.send('HeapProfiler.collectGarbage');
      const { metrics } = await page.send('Performance.getMetrics');
      return metrics.find(({ name }) => name === 'JSHeapUsedSize').value / 1_048_576;
   };
   // One reading first, so what the first one sets up is not counted. VI: Cho đọc một lần trước, để không tính những gì lần đầu dựng lên.
   await pane.waitForTimeout(6000);
   const first = await heap();
   // Four more readings of 1 MB, five seconds apart. VI: Thêm bốn lần đọc 1 MB, cách nhau năm giây.
   await pane.waitForTimeout(21_000);
   const more = (await heap()) - first;
   assert.ok(more < 1.5, `the window kept ${more.toFixed(1)} MB more after four readings`);
});

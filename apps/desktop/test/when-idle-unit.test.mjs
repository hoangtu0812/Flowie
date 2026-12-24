// "Update when agents finish": a moment between two queued turns is not the end, an agent that begins again starts the
// wait over, and a cancelled wait never goes on.
// VI: "Cập nhật khi agent xong": khoảnh khắc giữa hai lượt xếp hàng chưa phải là xong, agent làm tiếp thì chờ lại từ đầu, và
// VI: việc chờ đã huỷ thì không bao giờ chạy tiếp.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { whenIdle } = createRequire(import.meta.url)('../dist/when-idle.js');

test('waits for a lasting quiet, and not after it is cancelled', (t) => {
   t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
   // Step by step, so the clock is right at each look. VI: Từng bước nhỏ, để đồng hồ đúng ở mỗi lần xem.
   const pass = (ms) => {
      for (let at = 0; at < ms; at += 100) t.mock.timers.tick(100);
   };
   let busy = 1;
   let done = 0;
   whenIdle(() => busy, () => done++);
   pass(10_000);
   assert.equal(done, 0);
   busy = 0;
   pass(2000);
   busy = 1;
   pass(500);
   busy = 0;
   pass(3000);
   assert.equal(done, 0);
   pass(1000);
   assert.equal(done, 1);
   pass(10_000);
   assert.equal(done, 1);

   const cancel = whenIdle(() => busy, () => done++);
   pass(1000);
   cancel();
   pass(10_000);
   assert.equal(done, 1);
});

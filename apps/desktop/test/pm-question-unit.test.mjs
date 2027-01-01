// What the room makes of a bot's question with answers to press (DTD-2444): open while its job names the card, and then what was pressed.
// VI: Phòng dựng gì từ câu hỏi của bot kèm câu trả lời để bấm (DTD-2444): còn mở khi việc còn nêu thẻ, rồi ghi đã bấm gì.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

let folder, items, ROOMS;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-pm-question-'));
   const load = async (path, name) => {
      const outfile = join(folder, `${name}.mjs`);
      await build({ entryPoints: [path], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
      return import(pathToFileURL(outfile).href);
   };
   [items, { ROOMS }] = await Promise.all([load('src/ai-ui/pm-items.ts', 'items'), load('test/pm-room-sample.ts', 'sample')]);
});
after(() => rm(folder, { recursive: true, force: true }));

const LINE = { n: 1, at: 1, kind: 'choices', job: 'job-140', task: { identifier: 'KV-140', title: 'Bảng phí' }, by: { vi: 'Code', en: 'Code' }, card: 'card-1', text: 'Phí giao ra đảo?', options: ['Như đất liền', 'Để trống'] };
const asking = () => {
   const [job, ...rest] = ROOMS.working.jobs;
   return { ...ROOMS.working, jobs: [{ ...job, state: 'ask', now: undefined, steps: job.steps.map((step, at) => (at ? step : { ...step, state: 'ask', card: 'card-1' })) }, ...rest] };
};
const drawn = (room, lines) => items.itemsOf(room, lines).filter(({ kind }) => kind === 'choices').map(({ open, chosen }) => [open, chosen]);

test('the card is open while its job names it, and then tells what was pressed, or that nothing was', () => {
   assert.deepEqual(drawn(asking(), [LINE]), [[true, undefined]]);
   assert.deepEqual(drawn(ROOMS.working, [LINE, { n: 2, at: 2, kind: 'say', text: 'Để trống', card: 'card-1' }]), [[false, 'Để trống']]);
   assert.deepEqual(drawn(ROOMS.working, [LINE, { n: 2, at: 2, kind: 'say', text: 'Để trống' }]), [[false, undefined]], 'typed words are no press');
   // A second question of the same job has a card of its own. VI: Câu hỏi thứ hai của cùng việc có thẻ riêng.
   assert.deepEqual(drawn(asking(), [{ ...LINE, card: 'card-0' }, { ...LINE, n: 2 }]), [[false, undefined], [true, undefined]]);
});

test('the job waits for the person, by the bot that asks', () => {
   const room = asking();
   assert.equal(items.countsOf(room).vi, '3 việc, 1 chờ bạn');
   assert.deepEqual(items.standingOf(room.jobs[0], room), { vi: 'Code hỏi bạn một câu', en: 'Code has a question for you' });
   assert.equal(items.roleIn(room.jobs[0]), 'code');
   assert.equal(items.whereOf(room.jobs[0]).en, 'step 1 of 4');
   // Its own question comes before it. VI: Câu hỏi của chính việc đứng trước.
   const both = { ...room.jobs[0], asks: ROOMS.trouble.jobs[0].asks };
   assert.equal(items.standingOf(both, room).vi, 'Code hết lượt dùng. Ai làm tiếp?');
});

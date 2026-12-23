import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOverdue } from '../features/issues/due-date';
import { dayIn } from '../features/shared/date-format';
import { mergeHits } from '../features/issues/search';

test('an issue is overdue from the day after its due date, unless it is finished', () => {
   const issue = (dueDate: string | undefined, category: 'started' | 'completed' | 'canceled') => ({
      dueDate,
      status: { category },
   });
   const today = dayIn('Asia/Ho_Chi_Minh', new Date('2026-12-22T17:30:00Z'));
   assert.equal(today, '2026-12-23');
   assert.equal(isOverdue(issue('2026-12-22T00:00:00', 'started'), today), true);
   assert.equal(isOverdue(issue('2026-12-23T00:00:00', 'started'), today), false);
   assert.equal(isOverdue(issue('2026-12-22', 'completed'), today), false);
   assert.equal(isOverdue(issue('2026-12-22', 'canceled'), today), false);
   assert.equal(isOverdue(issue(undefined, 'started'), today), false);
});

test('search hits are listed once with the typed identifier first', () => {
   const hit = (number: number) => ({ id: `${number}`, identifier: `GEN-${number}`, title: 'x' });
   const hits = mergeHits('gen-1', [hit(12), hit(11)], [hit(1), hit(12)]);
   assert.deepEqual(
      hits.map(({ identifier }) => identifier),
      ['GEN-1', 'GEN-12', 'GEN-11']
   );
});

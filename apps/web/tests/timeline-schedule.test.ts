import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overlaps, shiftsFor } from '../features/projects/details/timeline-schedule';

type Issue = {
   id: string;
   createdAt: string;
   startDate?: string | null;
   targetDate?: string | null;
   dueDate?: string | null;
   done?: boolean;
};
const issue = (id: string, startDate?: string, targetDate?: string, done?: boolean): Issue => ({
   id,
   createdAt: '2026-11-01',
   startDate,
   targetDate,
   done,
});
const frozen = (item: Issue) => Boolean(item.done);
const dates = (shifts: ReturnType<typeof shiftsFor<Issue>>) =>
   Object.fromEntries(shifts.map((shift) => [shift.issue.id, [shift.startDate, shift.targetDate]]));

test('a chain moves later, keeping each length across a weekend', () => {
   const issues = [
      issue('a', '2027-01-04', '2027-01-08'),
      issue('b', '2027-01-06', '2027-01-07'),
      issue('c', '2027-01-07', '2027-01-07'),
   ];
   const links = [
      { from: 'b', to: 'c' },
      { from: 'a', to: 'b' },
   ];
   assert.deepEqual(dates(shiftsFor(issues, links, frozen)), {
      // The 9th is a Saturday: weekends count. VI: Ngày 9 là thứ Bảy: tính cả cuối tuần.
      b: ['2027-01-09', '2027-01-10'],
      c: ['2027-01-11', '2027-01-11'],
   });
});

test('only work that can move is moved', () => {
   const blocker = issue('a', '2027-01-04', '2027-01-08');
   const later = issue('later', '2027-02-01', '2027-02-02');
   const done = issue('done', '2027-01-05', '2027-01-06', true);
   const undated = issue('undated');
   const startOnly = issue('start', '2027-01-05');
   const dueOnly = { ...issue('due'), dueDate: '2027-01-08' };
   const issues = [blocker, later, done, undated, startOnly, dueOnly];
   const links = issues.slice(1).map((item) => ({ from: 'a', to: item.id }));
   assert.deepEqual(dates(shiftsFor(issues, links, frozen)), {
      start: ['2027-01-09', undefined],
      due: [undefined, '2027-01-09'],
   });
   assert.equal(overlaps(issue('open', '2027-01-04'), later), false);
});

test('a loop already stored does not hang', () => {
   const issues = [issue('a', '2027-01-04', '2027-01-05'), issue('b', '2027-01-04', '2027-01-05')];
   const links = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a' },
   ];
   assert.equal(shiftsFor(issues, links, frozen).length, 2);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startsOpen, unloadedByGroup } from '../features/issues/status-groups';
import { bulkQuery } from '../features/issues/bulk-query';

test('only status groups with work to do start open', () => {
   const open = (name: string, category: string) => startsOpen({ name, category }, []);
   for (const [name, category] of [
      ['Todo', 'unstarted'],
      ['In Progress', 'started'],
      ['Technical Review', 'started'],
      ['Backlog', 'backlog'],
      ['Blocked', 'started'],
      ['Đang làm', 'started'],
   ])
      assert.equal(open(name, category), true, name);
   for (const [name, category] of [
      ['Done', 'completed'],
      ['Shipped', 'completed'],
      ['Canceled', 'canceled'],
      ['Duplicate', 'canceled'],
      ['Paused', 'started'],
      ['Product Feedback', 'started'],
      ['Idea', 'backlog'],
      ['Triage', 'triage'],
   ])
      assert.equal(open(name, category), false, name);
   assert.equal(startsOpen(undefined, []), true, 'other groupings stay open');
});

test('filtering on a status opens it; excluding one does not', () => {
   const done = { name: 'Done', category: 'completed' };
   assert.equal(startsOpen(done, [{ columnId: 'status', operator: 'is' }]), true);
   assert.equal(startsOpen(done, [{ columnId: 'statusType', operator: 'is any of' }]), true);
   assert.equal(startsOpen(done, [{ columnId: 'status', operator: 'is not' }]), false);
   assert.equal(startsOpen(done, [{ columnId: 'priority', operator: 'is' }]), false);
});

test('unloaded counts are the totals minus the loaded issues', () => {
   const issues = ['a', 'a', 'b', 'new'].map((id) => ({
      status: { id },
      priority: { id: 'low' },
      subProjectLabels: id === 'b' ? [{ id: 'x' }, { id: 'y' }] : [],
   }));
   const total = (id: string, count: number, subId: string | null = null) => ({ id, subId, count });
   const byStatus = [total('a', 5), total('b', 1), total('c', 2)];
   assert.deepEqual(unloadedByGroup(byStatus, issues, 'status'), { a: 3, c: 2 });
   assert.deepEqual(unloadedByGroup(undefined, issues, 'status'), {});
   assert.deepEqual(unloadedByGroup([total('all', 9)], issues, 'none'), { all: 5 });
   assert.deepEqual(unloadedByGroup([total('unassigned', 6)], issues, 'assignee'), {
      unassigned: 2,
   });
   // An issue counts in each of its sub projects, and once in the group around them.
   // VI: Issue được đếm ở từng sub project của nó, và một lần trong nhóm chứa chúng.
   assert.deepEqual(
      unloadedByGroup(
         [total('b', 2), total('b', 2, 'x'), total('b', 1, 'y'), total('a', 2, 'no-sub-project')],
         issues,
         'status',
         'subProject'
      ),
      { 'b': 1, 'b/x': 1 }
   );
});

test('bulk changes and exports skip finished issues only when the list hides them', () => {
   assert.deepEqual(bulkQuery('finished=last&group=status&subGroup=assignee'), {});
   assert.deepEqual(bulkQuery('finished=hide'), {
      categories: ['triage', 'backlog', 'unstarted', 'started'],
   });
   assert.deepEqual(bulkQuery('finished=hide&categories=started,completed'), {
      categories: ['started'],
   });
   assert.throws(() => bulkQuery('finished=hide&categories=completed'));
});

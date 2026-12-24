import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionProblem, toDecision, type PartDraft } from '../features/intake/triage-draft';

const draft = (fields: Partial<PartDraft> = {}): PartDraft => ({
   key: 'k',
   part: ' Xuất Excel ',
   outcome: 'create',
   projectId: 'p1',
   issueType: 'BUG',
   priority: 'HIGH',
   description: ' Mô tả ',
   note: '',
   explanation: '',
   body: ' Chung ',
   attachmentIds: ['a'],
   ...fields,
});

test('titles follow the part until they are typed in', () => {
   assert.deepEqual(toDecision(draft()), {
      position: undefined,
      part: 'Xuất Excel',
      action: 'create',
      projectId: 'p1',
      issue: { issueType: 'BUG', title: 'Xuất Excel', description: 'Mô tả', priority: 'HIGH' },
      public: { title: 'Xuất Excel', body: 'Chung', attachmentIds: ['a'] },
   });
   assert.equal(toDecision(draft({ title: 'Lỗi nội bộ' })).public?.title, 'Lỗi nội bộ');
   assert.equal(
      toDecision(draft({ title: 'Lỗi nội bộ', publicTitle: 'Xuất' })).public?.title,
      'Xuất'
   );
   // A title typed for an issue that is no longer being made stays internal.
   // VI: Tiêu đề đã nhập cho issue không còn được tạo thì vẫn là nội bộ.
   const repeated = draft({
      outcome: 'duplicate',
      title: 'Lỗi nội bộ',
      issue: { id: 'i1', identifier: 'A-1', title: 'x' },
      note: ' n ',
   });
   assert.deepEqual(toDecision(repeated), {
      position: undefined,
      part: 'Xuất Excel',
      action: 'duplicate',
      issueId: 'i1',
      note: 'n',
      explanation: undefined,
      public: { title: 'Xuất Excel', body: 'Chung', attachmentIds: ['a'] },
   });
});

test('a closed part sends only its reason', () => {
   assert.deepEqual(
      toDecision(draft({ position: 2, outcome: 'invalid', explanation: ' Đúng thiết kế ' })),
      {
         position: 2,
         part: 'Xuất Excel',
         action: 'close',
         outcome: 'invalid',
         explanation: 'Đúng thiết kế',
      }
   );
});

test('what is missing is named before anything is sent', () => {
   assert.equal(decisionProblem(draft()), undefined);
   assert.equal(decisionProblem(draft({ part: ' ' })), 'write what this part asks for.');
   assert.match(decisionProblem(draft({ title: 'a' }))!, /title/);
   assert.match(decisionProblem(draft({ publicTitle: ' ' }))!, /title/);
   assert.match(decisionProblem(draft({ description: 'a'.repeat(9_501) }))!, /shorten/);
   assert.match(decisionProblem(draft({ outcome: 'duplicate' }))!, /choose the issue/);
   assert.match(decisionProblem(draft({ outcome: 'declined' }))!, /explanation/);
});

// The to-do list on the phone says what Desktop's does. VI: Danh sách việc trên điện thoại nói đúng như trên Desktop.
import assert from 'node:assert/strict';
import { planOf } from '../src/plan.ts';

const create = (subject, id) => ({ kind: 'tool', name: 'TaskCreate', input: { subject }, result: `Task #${id} created successfully` });
const update = (taskId, status) => ({ kind: 'tool', name: 'TaskUpdate', input: { taskId, status } });
const turn = { kind: 'turn' };
const list = [create('Read', 1), create('Write', 2), create('Drop', 3), update('1', 'completed'), update('2', 'in_progress'), update('3', 'deleted')];
assert.deepEqual(planOf(list), [{ text: 'Read', status: 'done' }, { text: 'Write', status: 'now' }]);
assert.deepEqual(planOf([{ kind: 'tool', name: 'TodoWrite', input: { todos: [{ content: 'One', status: 'pending' }] } }]), [{ text: 'One', status: 'todo' }]);
// Done lists go with the next message, others once a later turn leaves them alone; a subagent's list is not the chat's.
// VI: Danh sách đã xong mất khi có tin kế tiếp, danh sách khác mất khi lượt sau không đụng tới; danh sách của subagent không phải của chat.
assert.deepEqual(planOf([...list, update('2', 'completed'), turn, { kind: 'user' }]), []);
assert.equal(planOf([...list, turn, { kind: 'user' }]).length, 2);
assert.deepEqual(planOf([...list, turn, { kind: 'user' }, turn]), []);
assert.deepEqual(planOf([{ ...create('Sub', 9), parent: 'x' }]), []);
console.log('ok check-plan');

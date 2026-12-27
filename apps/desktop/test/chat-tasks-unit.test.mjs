// How the tasks given to a chat stand, from its messages, turns and queue (DTD-2132).
// VI: Các task giao cho một chat đang ra sao, suy từ tin nhắn, lượt và hàng đợi của nó (DTD-2132).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import module from '../dist/ai/chat-tasks.js';

const status = (state, task) => ({ state, task, stateStartedAt: 7 });
test('a terminal’s task follows its agent, and one cut off mid-turn was stopped', () => {
   const { heldBy } = module;
   assert.equal(heldBy(undefined, status('working')), undefined);
   const given = heldBy(undefined, status('idle', 'A-1'));
   assert.deepEqual(given, { id: 'A-1', state: 'queued', at: 7 });
   const working = heldBy(given, status('working', 'A-1'));
   assert.equal(working.state, 'working');
   // The same object while nothing changes, so nothing is drawn again. VI: Vẫn là object cũ khi không có gì đổi, nên không vẽ lại.
   assert.equal(heldBy(working, status('working', 'A-1')), working);
   assert.equal(heldBy(working, status('blocked', 'A-1')).state, 'asks');
   assert.equal(heldBy(working, status('idle', 'A-1')).state, 'stopped');
   const done = heldBy(working, status('done', 'A-1'));
   assert.equal(heldBy(done, status('idle', 'A-1')), done);
   // A daemon that started again does not know the task; the tab does. VI: Daemon vừa chạy lại không biết task; tab thì biết.
   assert.equal(heldBy(done, status('working')).id, 'A-1');
   assert.equal(heldBy(done, status('working', null)), undefined);
   assert.deepEqual(heldBy(done, status('working', 'A-2')), { id: 'A-2', state: 'working', at: 7 });
});

const user = (task, more) => ({ kind: 'user', id: 'u', text: 'x', at: 1, task, ...more });
const turn = (at, more) => ({ kind: 'turn', id: 't', ms: 1, isError: false, at, ...more });
const states = (records, state = {}) => (module.tasksIn(records, { queued: [], status: 'idle', ...state }) ?? []).map(({ id, state, at }) => [id, state, at]);

test('a turn’s end is how its task stands, and other turns change nothing', () => {
   assert.equal(module.tasksIn([user(), turn(2)], { queued: [], status: 'idle' }), undefined);
   assert.deepEqual(states([user('A-1'), turn(5), user('A-2'), turn(6, { isError: true }), user('A-3'), turn(7, { isError: true, stopped: true }), user(), turn(8)]), [['A-1', 'done', 5], ['A-2', 'failed', 6], ['A-3', 'stopped', 7]]);
   assert.deepEqual(states([user('A-1'), { kind: 'notice', id: 'n', text: 'x', tone: 'error', ms: 3 }, user(), turn(9)]), [['A-1', 'failed', undefined]]);
   // An error said beside a turn that goes on does not end it. VI: Lỗi được nói bên lề một lượt còn chạy thì không kết thúc lượt đó.
   assert.deepEqual(states([user('A-1'), { kind: 'notice', id: 'n', text: 'x', tone: 'error' }, turn(9)]), [['A-1', 'done', 9]]);
});

test('only the running turn’s task works or asks, a joined word belongs to it, and one waiting is queued', () => {
   const running = { status: 'working', turnStartedAt: 20 };
   assert.deepEqual(states([user('A-1'), turn(5), user('A-2'), user(undefined, { joined: true })], running), [['A-1', 'done', 5], ['A-2', 'working', 20]]);
   assert.deepEqual(states([user('A-2')], { ...running, status: 'waiting' }), [['A-2', 'asks', 20]]);
   assert.deepEqual(states([user('A-1'), turn(5), user()], running), [['A-1', 'done', 5]]);
   assert.deepEqual(states([user('A-1'), turn(5), user()], { ...running, queued: [{ id: 'q', text: 'x', task: 'A-1' }, { id: 'r', text: 'y' }] }), [['A-1', 'queued', undefined]]);
   assert.deepEqual(states([user('A-1')], { ...running, queued: [{ id: 'q', text: 'x', task: 'A-1' }] }), [['A-1', 'working', 20]]);
   // A turn whose end never came, as after a crash. VI: Lượt không bao giờ có kết thúc, như sau khi bị sập.
   assert.deepEqual(states([user('A-1')]), [['A-1', 'failed', undefined]]);
});

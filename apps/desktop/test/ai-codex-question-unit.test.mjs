// How Codex's questions to the person reach the chat and how the answers go back (DTD-1762): a typed answer
// holding ", " is sent whole, not split in two, and a secret question is flagged for a masked box while its
// answer stays out of the chat's records. No window: the engine runs against a stand-in room and connection.
// VI: Câu hỏi của Codex tới người dùng vào chat ra sao và đáp án quay về thế nào (DTD-1762): câu tự gõ có ", " được
// VI: gửi nguyên, không tách đôi, câu hỏi bí mật được đánh dấu để dùng ô che chữ còn đáp án không vào bản ghi của
// VI: chat. Không cần cửa sổ: engine chạy với room và connection giả.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { CodexEngine } = require('../dist/ai/chat-codex.js');

function ask(questions) {
   const added = [];
   const settled = [];
   const replies = [];
   const room = {
      add: (record) => added.push(record),
      settle: (...args) => settled.push(args),
      status: () => {},
      find: () => undefined,
   };
   const engine = new CodexEngine(room);
   engine.connection = { reply: (rpcId, result) => replies.push([rpcId, result]) };
   engine.request(7, 'item/tool/requestUserInput', { questions });
   return { engine, id: added[0].id, record: added[0], settled, replies };
}

const questions = [
   { id: 'db', header: 'DB', question: 'Which database?', isOther: true, isSecret: false, options: [{ label: 'Postgres', description: '' }] },
   { id: 'when', header: 'When', question: 'When?', isOther: true, isSecret: false, options: null },
   { id: 'token', header: 'Token', question: 'Which token?', isOther: false, isSecret: true, options: null },
];

test('a question without options shows as a typed box and a secret one is flagged', () => {
   const { record } = ask(questions);
   assert.deepEqual(
      record.input.questions.map(({ question, options, secret }) => [question, options.length, secret]),
      [['Which database?', 1, undefined], ['When?', 0, undefined], ['Which token?', 0, true]]
   );
});

test('a typed answer with a comma goes to Codex whole, one answer per question', () => {
   const { engine, id, replies } = ask(questions);
   engine.answer(id, {
      decision: 'allow',
      answers: { 'Which database?': 'Postgres 16, with pgvector', 'When?': 'next week, maybe', 'Which token?': 'a, b' },
   });
   assert.deepEqual(replies, [
      [7, { answers: { db: { answers: ['Postgres 16, with pgvector'] }, when: { answers: ['next week, maybe'] }, token: { answers: ['a, b'] } } }],
   ]);
});

test('the answers never reach the chat records, and Skip sends none', () => {
   const answered = ask(questions);
   answered.engine.answer(answered.id, { decision: 'allow', answers: { 'Which token?': 'hunter2' } });
   assert.deepEqual(answered.settled, [[answered.id, 'allowed', undefined]]);
   assert.ok(!JSON.stringify(answered.record).includes('hunter2'));
   const skipped = ask(questions);
   skipped.engine.answer(skipped.id, { decision: 'deny' });
   assert.deepEqual(skipped.replies, [[7, { answers: {} }]]);
});

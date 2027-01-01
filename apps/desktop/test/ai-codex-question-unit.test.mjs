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
const { CodexEngine, codexPolicy } = require('../dist/ai/chat-codex.js');

function ask(questions, method = 'item/tool/requestUserInput', params = { questions }) {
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
   engine.connection = { reply: (rpcId, result) => replies.push([rpcId, result]), refuse: (rpcId) => replies.push([rpcId, 'refused']) };
   engine.request(7, method, params);
   return { engine, id: added[0]?.id, record: added[0], settled, replies };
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

// DTD-2406: left out, some versions of Codex answer their own requests. VI: DTD-2406: không gửi thì có bản Codex tự trả lời yêu cầu của mình.
test('every mode that asks says the person answers, and Full access asks nobody', () => {
   const who = (mode) => codexPolicy(mode, '/work').approvalsReviewer;
   assert.deepEqual(['default', 'acceptEdits', 'plan'].map(who), ['user', 'user', 'user']);
   assert.deepEqual([codexPolicy('bypassPermissions', '/work').approvalPolicy, who('bypassPermissions')], ['never', undefined]);
});

test('leave to call an MCP tool is asked of the person, and the answer goes back the way Codex takes it', async () => {
   const elicit = (_meta) => ask([], 'mcpServer/elicitation/request', { serverName: 'files', mode: 'form', message: 'Allow the files MCP server to run tool "save"?', requestedSchema: { type: 'object', properties: {} }, _meta });
   const save = { codex_approval_kind: 'mcp_tool_call', tool_name: 'save', tool_params: { path: 'a.txt' } };
   const { record } = elicit(save);
   assert.deepEqual([record.toolName, record.input, record.description, record.state], ['mcp__files__save', { path: 'a.txt' }, 'Allow the files MCP server to run tool "save"?', 'pending']);
   const said = (decision) => {
      const { engine, id, replies } = elicit(save);
      engine.answer(id, { decision });
      return replies;
   };
   assert.deepEqual(said('allow'), [[7, { action: 'accept', content: null, _meta: null }]]);
   assert.deepEqual(said('allow-session'), [[7, { action: 'accept', content: null, _meta: { persist: 'session' } }]]);
   assert.deepEqual(said('deny'), [[7, { action: 'decline', content: null, _meta: null }]]);
   const stopped = elicit(save);
   stopped.engine.room.cancel = () => {};
   await stopped.engine.stop();
   assert.deepEqual(stopped.replies, [[7, { action: 'cancel', content: null, _meta: null }]]);
   // A form of the server's own has no place in the chat. VI: Biểu mẫu của riêng server không có chỗ trong chat.
   assert.deepEqual(elicit(null).replies, [[7, 'refused']]);
});

// What the button of the PM's room says of a yes for the whole session (DTD-2444): never less than what is really let through. VI: Nút trong phòng PM nói gì về lời đồng ý cho cả phiên (DTD-2444): không bao giờ nói hẹp hơn thứ thật sự được phép.
test('a request says how far a yes for the session reaches, and nothing when that is not certain', () => {
   const command = (more) => ask([], 'item/commandExecution/requestApproval', { command: 'npm test', cwd: '/x', ...more }).record.lasts;
   assert.deepEqual([command(), command({ networkApprovalContext: { host: 'example.com' } }), command({ command: null })], ['same', undefined, undefined]);
   const { lastsOf } = require('../dist/ai/chat-claude.js');
   const rule = (...contents) => ({ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: contents.map((ruleContent) => ({ toolName: 'Bash', ruleContent })) });
   assert.deepEqual(
      [[rule('npm test')], [rule('npm test:*')], [rule('npm test', 'npm run *')], [], undefined, [rule(undefined)]].map((suggestions) => lastsOf('Bash', 'npm test', suggestions)),
      ['same', 'like', 'like', 'any', 'any', 'any']
   );
   // What lets through more than commands of this tool has no words on the button, so it is not offered. VI: Thứ cho phép nhiều hơn lệnh của công cụ này thì nút không nói được, nên không mời chọn.
   const other = { ...rule('npm test'), rules: [{ toolName: 'Edit' }] };
   for (const more of [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }, { type: 'addDirectories', directories: ['/y'], destination: 'session' }, { ...rule('npm test'), behavior: 'deny' }, other])
      assert.deepEqual([lastsOf('Bash', 'npm test', [more]), lastsOf('Bash', 'npm test', [rule('npm test'), more])], [undefined, undefined]);
   assert.equal(lastsOf('PowerShell', 'npm test', [rule('npm test')]), undefined, 'a rule of another shell');
   assert.equal(lastsOf('PowerShell', 'npm test', [{ ...rule(), rules: [{ toolName: 'PowerShell', ruleContent: 'npm test' }] }]), 'same');
   // The star of a command is a wildcard once it stands in a rule. VI: Dấu sao của lệnh thành ký tự đại diện khi nằm trong quy tắc.
   assert.equal(lastsOf('Bash', 'rm build/*', [rule('rm build/*')]), 'like');
});

test('a command is said to run tests only when it does that and nothing else', () => {
   const { isShell, runsTests } = require('../dist/ai/shell-tool.js');
   assert.deepEqual(['Bash', 'PowerShell', 'Edit'].map(isShell), [true, true, false]);
   for (const command of ['npm test', 'npm test -- orders', 'pnpm run test', 'yarn test', 'npx vitest run a.test.ts', 'pnpm exec jest', 'npx playwright test', 'pytest -q', 'node --test', ' npm test ']) assert.ok(runsTests(command), command);
   for (const command of ['rm -rf test', 'git push origin test', 'cat test', 'npm testify', 'npx playwright install', 'npm test && git push', 'npm test; rm a', 'npm test | tee a', 'npm test\nrm a', 'npm test $(rm a)', 'npm test `rm a`', 'npm test > a', '']) assert.ok(!runsTests(command), command);
});

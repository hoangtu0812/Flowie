// What the chat works out without the app: the agent's to-do list (DTD-1820), and how tokens and cost are written (DTD-1829).
// VI: Những gì chat suy ra mà không cần app: danh sách việc của agent (DTD-1820), và cách ghi token cùng chi phí (DTD-1829).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let planOf, short, money, toolAsked;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-chat-activity-unit-'));
   const file = join(folder, 'activity.mjs');
   await build({ entryPoints: ['src/ai-ui/chat/activity.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
   ({ planOf, short, money, toolAsked } = await import(pathToFileURL(file).href));
});
after(() => rm(folder, { recursive: true, force: true }));

const user = { kind: 'user', text: 'go' };
const end = { kind: 'turn', isError: false };
const tool = (name, input, more = {}) => ({ kind: 'tool', name, input, done: true, ...more });
const create = (id, subject) => tool('TaskCreate', { subject }, { result: `Task #${id} created successfully: ${subject}` });
const update = (taskId, input) => tool('TaskUpdate', { taskId, ...input });
const shown = (records) => planOf(records).map(({ text, status }) => `${status} ${text}`);

test("Claude Code's tasks, one change at a time", () => {
   const records = [user, create(1, 'a'), create(2, 'b'), create(3, 'c'), update('1', { status: 'completed' }), update('2', { status: 'in_progress', subject: 'b2' }), update('3', { status: 'deleted' })];
   assert.deepEqual(shown(records), ['done a', 'now b2']);
   // Still being made, refused, or a subagent's own list. VI: Còn đang tạo, bị từ chối, hoặc danh sách riêng của subagent.
   const other = [tool('TaskCreate', { subject: 'x' }), { ...update('1', { status: 'pending' }), isError: true }, { ...create(4, 'y'), parent: 't' }];
   assert.deepEqual(shown([...records, ...other]), ['done a', 'now b2']);
});

test('a whole list, as older Claude Code and the other agents send it', () => {
   assert.deepEqual(shown([user, tool('TodoWrite', { todos: [{ content: 'a', status: 'in_progress' }] })]), ['now a']);
   const plan = tool('UpdatePlan', { plan: [{ step: 'a', status: 'completed' }, { step: 'b', status: 'inProgress' }] });
   assert.deepEqual(shown([user, plan]), ['done a', 'now b']);
});

test('a list goes once it is finished or left behind, not when the turn was stopped', () => {
   const made = [user, create(1, 'a')];
   const stopped = { kind: 'turn', isError: true };
   assert.deepEqual(shown([...made, update('1', { status: 'completed' }), end]), ['done a']);
   assert.deepEqual(shown([...made, update('1', { status: 'completed' }), end, user]), []);
   assert.deepEqual(shown([...made, stopped, user]), ['todo a']);
   assert.deepEqual(shown([...made, end, user, end]), []);
   assert.deepEqual(shown([...made, end, { kind: 'switch' }]), []);
});

test('tokens and cost are written short, with the decimals of the language', () => {
   assert.deepEqual([0, 940, 1000, 6240, 99_960, 186_000, 999_499, 999_500, 1_240_000].map((count) => short(count, 'en')), ['0', '940', '1k', '6.2k', '100k', '186k', '999k', '1M', '1.2M']);
   assert.equal(short(6240, 'vi'), '6,2k');
   assert.deepEqual([0, 0.004, 0.42, 12.5].map((usd) => money(usd, 'en')), ['$0.00', '<$0.01', '$0.42', '$12.50']);
});

test('a request belongs to the call it was asked for, also when the same command is asked again', () => {
   const run = (id) => ({ ...tool('Bash', { command: 'npm test' }), id });
   const ask = (id) => ({ kind: 'approval', id, toolName: 'Bash', input: { command: 'npm test', cwd: '/x' } });
   const records = [user, run('c:1'), ask('a:1'), run('c:2'), ask('a:2')];
   assert.deepEqual([toolAsked(records, ask('a:1')).id, toolAsked(records, ask('a:2')).id], ['c:1', 'c:2']);
   // One id for both, as Claude Code has; and a call written down only after it was allowed.
   // VI: Cả hai cùng một id, như Claude Code; và lần gọi chỉ được ghi sau khi đã cho phép.
   assert.equal(toolAsked([run('t1'), run('t2'), ask('t1')], ask('t1')).id, 't1');
   assert.equal(toolAsked([ask('a:1'), run('c:1'), run('c:2')], ask('a:1')).id, 'c:1');
   assert.equal(toolAsked([user, ask('a:1')], ask('a:1')), undefined);
});

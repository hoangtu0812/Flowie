// What the Tasks tile shows of the tasks it read, and where a bar of its chart stands (DTD-2132).
// VI: Ô Tasks hiện gì từ các task đã đọc, và thanh trên biểu đồ của nó nằm ở đâu (DTD-2132).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const folder = await mkdtemp(join(tmpdir(), 'flowie-tasks-'));
const file = join(folder, 'out.mjs');
await build({ entryPoints: ['src/ai-ui/task-view.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
const { byStatus, choicesOf, dayNumber, isoOf, rangeOf, shownTasks, spanOf, statusColor, ticksOf, todayIso } = await import(pathToFileURL(file).href);
await rm(folder, { recursive: true, force: true });

const plain = (text) => text.toLowerCase();
const task = (identifier, more = {}) => ({ id: identifier, identifier, title: `Task ${identifier}`, priority: 'NONE', assigneeId: null, statusName: 'Todo', category: 'UNSTARTED', dueDate: null, updatedAt: '2026-01-01', ...more });
const ids = (tasks) => tasks.map(({ identifier }) => identifier);
const all = { mine: false, priority: '', done: false };

test('finished tasks are hidden, the most pressing come first, and each filter narrows', () => {
   const tasks = [
      task('A-1', { category: 'COMPLETED' }),
      task('A-2', { priority: 'LOW', dueDate: '2026-01-01' }),
      task('A-3', { priority: 'URGENT', assigneeId: 'me' }),
      task('A-4', { priority: 'LOW', dueDate: '2025-12-01', title: 'Export the report' }),
   ];
   assert.deepEqual(ids(shownTasks(tasks, all, '', 'me', plain)), ['A-3', 'A-4', 'A-2']);
   assert.deepEqual(ids(shownTasks(tasks, { ...all, done: true }, '', 'me', plain)).length, 4);
   assert.deepEqual(ids(shownTasks(tasks, { ...all, mine: true }, '', 'me', plain)), ['A-3']);
   // Without knowing who the person is, "Mine" hides nothing. VI: Khi chưa biết người dùng là ai, "Của tôi" không giấu gì.
   assert.equal(shownTasks(tasks, { ...all, mine: true }, '', undefined, plain).length, 3);
   assert.deepEqual(ids(shownTasks(tasks, { ...all, priority: 'LOW' }, 'EXPORT', 'me', plain)), ['A-4']);
   assert.deepEqual(ids(shownTasks(tasks, all, 'a-2', 'me', plain)), ['A-2']);
});

test('a task in several sub projects is found under each, and a choice stays offered when no task has it any more', () => {
   const [web, phone, bug] = ['Web', 'Mobile', 'Bug'].map((name) => ({ id: name.toLowerCase(), name }));
   const tasks = [task('A-1', { subProjects: [web, phone], labels: [bug] }), task('A-2', { subProjects: [web], labels: [] }), task('A-3')];
   assert.deepEqual(ids(shownTasks(tasks, { ...all, subProject: web }, '', 'me', plain)), ['A-1', 'A-2']);
   assert.deepEqual(ids(shownTasks(tasks, { ...all, subProject: phone }, '', 'me', plain)), ['A-1']);
   assert.deepEqual(ids(shownTasks(tasks, { ...all, subProject: web, label: bug }, '', 'me', plain)), ['A-1']);
   assert.deepEqual(choicesOf(tasks, 'subProjects', undefined), [phone, web]);
   assert.deepEqual(choicesOf([], 'labels', bug), [bug]);
   assert.deepEqual(choicesOf(tasks.slice(2), 'labels', undefined), []);
});

test('columns keep the team’s order, share a name, and hold a status the team does not list', () => {
   const statuses = [{ name: 'Todo', category: 'UNSTARTED' }, { name: 'Doing', category: 'STARTED' }, { name: 'Done', category: 'COMPLETED' }, { name: 'Todo', category: 'UNSTARTED' }];
   const columns = (done) => byStatus([task('A-1', { statusName: 'Doing' }), task('A-2', { statusName: 'Elsewhere' })], { statuses }, done).map(({ name, tasks }) => [name, tasks.length]);
   assert.deepEqual(columns(false), [['Todo', 0], ['Doing', 1], ['Elsewhere', 1]]);
   assert.deepEqual(columns(true), [['Todo', 0], ['Doing', 1], ['Done', 0], ['Elsewhere', 1]]);
});

test('a status has the web’s colour by its name, else by its category', () => {
   assert.equal(statusColor(' technical REVIEW ', 'STARTED'), '#22c55e');
   assert.equal(statusColor('Đang kiểm thử', 'STARTED'), statusColor('In Progress', 'STARTED'));
   assert.equal(statusColor('Todo', 'UNSTARTED'), 'var(--muted-foreground)');
});

test('a bar runs from the start to the expected end, else to the due day, and never backwards', () => {
   const days = (dates) => {
      const span = spanOf({ startDate: null, targetDate: null, dueDate: null, ...dates });
      return span && [isoOf(span.from), isoOf(span.to)];
   };
   assert.deepEqual(days({ startDate: '2026-02-27', targetDate: '2026-03-02', dueDate: '2026-04-01' }), ['2026-02-27', '2026-03-02']);
   assert.deepEqual(days({ startDate: '2026-02-27', dueDate: '2026-02-28' }), ['2026-02-27', '2026-02-28']);
   assert.deepEqual(days({ startDate: '2026-02-27', targetDate: '2026-02-01' }), ['2026-02-27', '2026-02-27']);
   for (const without of [{}, { startDate: '2026-02-27' }, { dueDate: '2026-02-27' }, { startDate: undefined, dueDate: '2026-02-27' }]) assert.equal(days(without), undefined);
   assert.equal(dayNumber('2026-03-01') - dayNumber('2026-02-28'), 1);
   assert.equal(todayIso(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('the chart reaches every bar but at most a year each way, and names its days', () => {
   const today = dayNumber('2026-06-10');
   const range = rangeOf([{ from: today - 40, to: today + 90 }, { from: today - 9000, to: today + 1 }], today);
   assert.deepEqual([range.from - today, range.to - today], [-366, 97]);
   assert.deepEqual(rangeOf([], today), { from: today - 14, to: today + 45 });
   assert.deepEqual(ticksOf({ from: today - 10, to: today + 25 }, 'quarter', today).map(isoOf), ['2026-06-01', '2026-07-01']);
   assert.deepEqual(ticksOf({ from: today, to: today + 13 }, 'month', today).map(isoOf), ['2026-06-15', '2026-06-22']);
   assert.ok(ticksOf({ from: today - 3, to: today + 3 }, 'week', today).includes(today));
});

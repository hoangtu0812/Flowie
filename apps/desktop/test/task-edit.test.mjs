// Changing Flowie tasks in the real app against a stand-in server that keeps versions and retry keys as the real one does (DTD-2273):
// a card dragged to another column, the status menu by keyboard, comments, a new task, and what happens when each of them fails.
// VI: Sửa task Flowie trong app thật với server giả có giữ version và khoá thử lại như server thật (DTD-2273): kéo thẻ sang cột khác, menu
// VI: trạng thái bằng bàn phím, bình luận, task mới, và điều gì xảy ra khi từng việc đó không thành.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fakeFlowie } from './fake-flowie.mjs';
import { painted, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const STATUS = { Triage: 'TRIAGE', Todo: 'UNSTARTED', 'In Progress': 'STARTED', 'Technical Review': 'STARTED', Done: 'COMPLETED' };
const FULL = ['context:read', 'projects:read', 'issues:read', 'comments:read', 'issues:write', 'issues:transition', 'comments:write'];
const stamp = () => new Date(Date.UTC(2026, 0, 1) + (clock += 1000)).toISOString();
let clock = 0;
let work, flowie, tasks, comments, scopes;
const done = new Map();
const refuse = (statusCode, message, more = {}) => ({ ...more, statusCode, message });
// As application.py does: rights, then an answer already given for this key, then the version. VI: Như application.py: quyền, rồi câu trả lời đã có cho key này, rồi version.
const write = (needs, act) => (args) => {
   if (needs.some((scope) => !scopes.includes(scope))) return refuse(403, 'This connection does not have the required scope.');
   const { idempotencyKey: key, ...rest } = args;
   assert.ok(key.length >= 8 && key.length <= 128);
   const known = done.get(key);
   if (known) return known.args === JSON.stringify(rest) ? known.answer : refuse(409, 'This idempotency key was already used with different arguments.');
   const answer = act(rest);
   if (!answer.statusCode) done.set(key, { args: JSON.stringify(rest), answer });
   return answer;
};
const ids = () => tasks.map(({ statusName, identifier }) => `${identifier} ${statusName}`);

const tile = () => work.pane.locator('[data-tasks]');
const column = (name) => tile().locator(`[data-column="${name}"]`);
const inColumn = (id, name) => column(name).locator(`[data-task="${id}"]`).waitFor();
const card = (id) => work.pane.locator(`[data-task-card="${id}"]`);
const asked = (tool) => flowie.state.asked.filter((one) => one.tool === tool);
const problem = () => work.pane.locator('[data-problem]');
async function hold(id, target) {
   const { mouse } = work.pane;
   const [from, to] = [await tile().locator(`[data-task="${id}"]`).boundingBox(), await target.boundingBox()];
   await mouse.move(from.x + 20, from.y + 12);
   await mouse.down();
   await mouse.move(from.x + 40, from.y + 30, { steps: 3 });
   await mouse.move(to.x + to.width / 2, to.y + Math.min(to.height / 2, 200), { steps: 8 });
}
const open = async (id) => {
   await tile().locator(`[data-task="${id}"]`).click();
   await card(id).waitFor();
   await painted(work.pane);
};
const shut = async (id) => {
   await card(id).getByRole('button', { name: 'Close' }).click();
   await card(id).waitFor({ state: 'detached' });
};

before(async () => {
   scopes = FULL;
   tasks = ['Sign in with a passkey', 'Export the report', 'Cart keeps its items'].map((title, index) => ({
      id: `i${index + 1}`, identifier: `SH-${index + 1}`, title, priority: 'MEDIUM', projectId: 'p1', teamId: 't1', assigneeId: null, statusName: 'Todo', category: 'UNSTARTED',
      startDate: null, targetDate: null, dueDate: null, updatedAt: stamp(), version: 1,
   }));
   // The server's times are UTC without saying so. VI: Giờ của server là UTC nhưng không ghi rõ.
   comments = Array.from({ length: 23 }, (_, index) => ({ id: `c${index}`, issueId: 'i1', authorId: index % 2 ? 'u1' : 'gone', content: `Remark **${index}**`, parentCommentId: index === 22 ? 'c21' : null, createdAt: new Date(Date.now() - (30 - index) * 60_000).toISOString().replace('Z', '') }));
   flowie = await fakeFlowie({
      get_my_access: () => ({ workspaceId: 'w1', scopes, userId: 'u1', userName: 'Minh', writesEnabled: true }),
      list_projects: () => ({ items: [{ id: 'p1', name: 'Shop', identifier: 'SH', teamId: 't1' }, { id: 'p2', name: 'Everybody', identifier: 'EV', teamId: null }], nextCursor: null }),
      list_teams: () => ({ items: [{ id: 't1', name: 'Web' }, { id: 't2', name: 'Stock' }], nextCursor: null }),
      get_project_repositories: () => ({ items: [] }),
      list_issue_options: ({ teamId }) => ({ statuses: Object.entries(STATUS).map(([name, category]) => ({ id: name, name, category })), labels: [], members: teamId === 't2' ? [{ id: 'u3', name: 'Hoa' }] : [{ id: 'u1', name: 'Minh' }, { id: 'u2', name: 'Lan' }] }),
      search_issues: ({ category, updatedAfter }) => ({ items: tasks.filter((one) => (!category || one.category === category) && (!updatedAfter || category || one.updatedAt >= updatedAfter)), nextCursor: null }),
      get_issue_context: ({ issueId }) => {
         const { identifier, title, priority, statusName } = tasks.find((one) => one.identifier === issueId);
         return { issue: { identifier, title, priority, statusId: statusName, teamId: 't1', description: `All about ${title}.` }, comments: { items: [] }, documents: { items: [] } };
      },
      list_comments: ({ issueId, limit, cursor }) => {
         if (!scopes.includes('comments:read')) return refuse(403, 'This connection does not have the required scope.');
         const found = comments.filter((one) => one.issueId === issueId).toReversed();
         const from = Number(cursor ?? 0);
         return { items: found.slice(from, from + limit), nextCursor: from + limit < found.length ? String(from + limit) : null };
      },
      transition_issue: write(['issues:transition', 'comments:write'], ({ issueId, expectedVersion, status, reason }) => {
         const task = tasks.find((one) => one.id === issueId);
         if (task.version !== expectedVersion) return refuse(409, 'The record changed.', { currentVersion: task.version });
         assert.ok(reason.length >= 3);
         Object.assign(task, { statusName: status, category: STATUS[status], version: task.version + 1, updatedAt: stamp() });
         return { data: { id: task.id, version: task.version, status: { id: status, name: status, category: STATUS[status] } } };
      }),
      add_comment: write(['comments:write'], ({ issueId, content }) => {
         const comment = { id: `c${comments.length}`, issueId, authorId: 'u1', content, parentCommentId: null, createdAt: new Date().toISOString().replace('Z', '') };
         comments.push(comment);
         return { data: { id: comment.id, issueId } };
      }),
      create_issue: write(['issues:write'], (fields) => {
         const number = tasks.length + 1;
         const task = { id: `i${number}`, identifier: `SH-${number}`, startDate: null, targetDate: null, statusName: 'Todo', category: 'UNSTARTED', updatedAt: stamp(), version: 1, ...fields };
         tasks.push(task);
         return { data: { id: task.id, identifier: task.identifier } };
      }),
   });
   work = await openWorkspaceApp({ make: (repository, git) => (git('commit', '-qm', 'first', '--allow-empty'), undefined), tabs: [{ contentType: 'tasks', label: 'Tasks' }] });
   work.pane.setDefaultTimeout(15_000);
   await tile().getByRole('button', { name: 'Open Flowie settings' }).click();
   const settings = work.pane.locator('[data-settings]');
   await settings.locator('[data-flowie-address]').fill(flowie.address);
   await settings.locator('[data-flowie-token]').fill('token-one');
   await settings.getByRole('button', { name: 'Check connection' }).click();
   await settings.locator('[data-flowie-answer="good"]').waitFor();
   await settings.getByRole('button', { name: 'Link', exact: true }).click();
   await work.pane.getByRole('radio', { name: /Shop/ }).check();
   await work.pane.getByRole('dialog').getByRole('button', { name: 'Link', exact: true }).click();
   await settings.locator('[data-linked-project]').getByText('Shop').waitFor();
   await settings.getByRole('button', { name: 'Close' }).click();
   await inColumn('SH-1', 'Todo');
});
after(async () => {
   await work?.end();
   await flowie?.stop();
});

test('a card held over another column says where it goes, Escape changes nothing, and a drop changes the status', async () => {
   await hold('SH-1', column('In Progress'));
   await work.pane.locator('[data-task-drag]').getByText('Move SH-1 to In Progress').waitFor();
   await work.shot('task-move');
   await work.pane.keyboard.press('Escape');
   await work.pane.mouse.up();
   assert.equal(asked('transition_issue').length, 0);
   // Its own column takes nothing. VI: Cột của chính nó thì không nhận.
   await hold('SH-1', column('Todo'));
   assert.equal(await work.pane.locator('[data-status-target]').count(), 0);
   await work.pane.mouse.up();
   assert.equal(asked('transition_issue').length, 0);

   await hold('SH-1', column('In Progress'));
   await work.pane.mouse.up();
   await inColumn('SH-1', 'In Progress');
   await until('the server has it', () => ids()[0] === 'SH-1 In Progress');
   assert.equal(await work.pane.getByRole('dialog').count(), 0);
   assert.equal(asked('transition_issue').length, 1);
});

test('a column out of sight is reached by holding the card at the edge of the board', async () => {
   const board = tile().locator('[data-board]');
   await work.pane.evaluate(() => document.head.insertAdjacentHTML('beforeend', '<style id="wide">[data-column]{min-width:600px!important}</style>'));
   assert.ok(await board.evaluate((one) => one.scrollWidth > one.clientWidth + 600));
   const { x, y, width } = await board.boundingBox();
   const from = await tile().locator('[data-task="SH-2"]').boundingBox();
   const { mouse } = work.pane;
   await mouse.move(from.x + 20, from.y + 12);
   await mouse.down();
   await mouse.move(x + width - 24, y + 100, { steps: 6 });
   await until('the last column', () => board.evaluate((one) => one.scrollLeft + one.clientWidth >= one.scrollWidth - 2));
   await work.pane.locator('[data-status-target="Technical Review"]').waitFor();
   await work.pane.keyboard.press('Escape');
   await mouse.up();
   await work.pane.evaluate(() => document.getElementById('wide').remove());
   assert.equal(asked('transition_issue').length, 1);
});

test('the status is changed from the card with the keyboard, twice in a row', async () => {
   await open('SH-2');
   const button = card('SH-2').getByRole('button', { name: /^Status: Todo/ });
   await button.focus();
   await work.pane.keyboard.press('Enter');
   const menu = work.pane.getByRole('menu', { name: 'Change the status' });
   await menu.waitFor();
   assert.deepEqual(await menu.getByRole('menuitem').allInnerTexts(), Object.keys(STATUS));
   await work.shot('task-status-menu');
   // Escape closes the list and not the card. VI: Escape đóng danh sách chứ không đóng thẻ.
   await work.pane.keyboard.press('Escape');
   await menu.waitFor({ state: 'detached' });
   assert.equal(await card('SH-2').count(), 1);
   await work.pane.keyboard.press('Enter');
   for (let step = 0; step < 3; step++) await work.pane.keyboard.press('Tab');
   await work.pane.keyboard.press('Enter');
   await card('SH-2').getByRole('button', { name: /^Status: In Progress/ }).waitFor();
   // The second step before the first is answered. VI: Bước thứ hai khi bước đầu chưa có câu trả lời.
   await work.pane.keyboard.press('Enter');
   await menu.getByRole('menuitem', { name: 'Technical Review' }).click();
   await card('SH-2').getByRole('button', { name: /^Status: Technical Review/ }).waitFor();
   await until('the server has both', () => ids()[1] === 'SH-2 Technical Review' && tasks[1].version === 3);
   await shut('SH-2');
   await inColumn('SH-2', 'Technical Review');
});

test('a task changed elsewhere goes back, is read again and is not written over', async () => {
   Object.assign(tasks[2], { title: 'Cart keeps its items for a week', version: 2, updatedAt: stamp() });
   await hold('SH-3', column('In Progress'));
   await work.pane.mouse.up();
   await problem().getByText('changed elsewhere').waitFor();
   await column('Todo').getByText('for a week').waitFor();
   assert.equal(ids()[2], 'SH-3 Todo');
   // Seen as it is now, it can be moved. VI: Đã thấy bản hiện tại thì chuyển được.
   await hold('SH-3', column('In Progress'));
   await work.pane.mouse.up();
   await until('it moved', () => ids()[2] === 'SH-3 In Progress');
   await inColumn('SH-3', 'In Progress');
});

test('with no answer the card goes back and says so, and what the server did do shows by itself', async () => {
   flowie.state.lose.add('transition_issue');
   await open('SH-3');
   await card('SH-3').getByRole('button', { name: /^Status/ }).click();
   await work.pane.getByRole('menuitem', { name: 'Todo' }).click();
   await card('SH-3').locator('[data-refused]').getByText('cannot be reached').waitFor();
   flowie.state.lose.clear();
   // The server did do it, and the tile finds out by itself. VI: Thật ra server đã làm, và ô tự thấy điều đó.
   await card('SH-3').getByRole('button', { name: /^Status: Todo/ }).waitFor();
   assert.equal(tasks[2].version, 4);
   await shut('SH-3');
});

test('comments are read newest first, older on request, and one is sent once even when its answer is lost', async () => {
   await open('SH-1');
   const all = card('SH-1').locator('[data-comment]');
   await until('the newest twenty', async () => (await all.count()) === 20);
   assert.match(await all.last().innerText(), /Minh|outside/);
   assert.match(await all.last().innerText(), /[78] min[\s\S]*Remark 22/);
   await card('SH-1').getByRole('button', { name: 'Show older comments' }).click();
   await until('all of them', async () => (await all.count()) === 23);
   assert.match(await all.first().innerText(), /Remark 0/);
   assert.equal(await card('SH-1').getByRole('button', { name: 'Show older comments' }).count(), 0);

   const words = card('SH-1').getByRole('textbox', { name: 'Write a comment' });
   await words.fill('Works on **my** phone');
   flowie.state.lose.add('add_comment');
   await words.press('Control+Enter');
   await card('SH-1').locator('[data-write-comment]').getByText('cannot be reached').waitFor();
   assert.equal(await words.inputValue(), 'Works on **my** phone');
   flowie.state.lose.clear();
   // Closed and opened again, the words are still there. VI: Đóng rồi mở lại, chữ vẫn còn.
   await shut('SH-1');
   await open('SH-1');
   assert.equal(await words.inputValue(), 'Works on **my** phone');
   await card('SH-1').getByRole('button', { name: /^Send comment/ }).click();
   await until('the box is empty', async () => (await words.inputValue()) === '');
   await card('SH-1').getByText('Works on my phone').waitFor();
   assert.equal(comments.filter(({ content }) => content.startsWith('Works on')).length, 1);
   assert.equal(new Set(asked('add_comment').map(({ args }) => args.idempotencyKey)).size, 1);
   await until('the new one is in sight', () => all.last().evaluate((one) => one.getBoundingClientRect().bottom <= one.closest('.overflow-auto').getBoundingClientRect().bottom + 1));
   await work.shot('task-comments');
   await shut('SH-1');
});

test('a new task keeps what was typed when it fails, is made once, and its card opens', async () => {
   await tile().getByRole('button', { name: 'New task' }).click();
   const form = work.pane.locator('[data-new-task]');
   await form.waitFor();
   await painted(work.pane);
   await form.getByLabel('Title').fill('Pay with a gift card');
   await form.getByLabel('Description').fill('At the **till**.');
   await form.getByLabel('Priority').selectOption('HIGH');
   await form.getByLabel('Assignee').selectOption({ label: 'Lan' });
   await form.getByLabel('Due').fill('2027-03-04');
   await work.shot('task-new');
   flowie.state.lose.add('create_issue');
   await form.getByLabel('Title').press('Control+Enter');
   await form.getByText('cannot be reached').waitFor();
   flowie.state.lose.clear();
   await work.pane.keyboard.press('Escape');
   await form.waitFor({ state: 'detached' });
   await tile().getByRole('button', { name: 'New task' }).click();
   assert.equal(await form.getByLabel('Title').inputValue(), 'Pay with a gift card');
   assert.equal(await form.getByLabel('Due').inputValue(), '2027-03-04');
   await form.getByRole('button', { name: /^Create task/ }).click();
   await card('SH-4').getByRole('heading', { name: 'Pay with a gift card' }).waitFor();
   assert.equal(tasks.length, 4);
   const { title, description, priority, assigneeId, dueDate, projectId, teamId } = tasks[3];
   assert.deepEqual({ title, description, priority, assigneeId, dueDate, projectId, teamId }, { title: 'Pay with a gift card', description: 'At the **till**.', priority: 'HIGH', assigneeId: 'u2', dueDate: '2027-03-04', projectId: 'p1', teamId: 't1' });
   await shut('SH-4');
   await inColumn('SH-4', 'Todo');
   await tile().getByRole('button', { name: 'New task' }).click();
   assert.equal(await form.getByLabel('Title').inputValue(), '');
   await form.getByRole('button', { name: 'Cancel' }).click();
});

test('a token that may only read says what it lacks and leads to a new one', async () => {
   scopes = FULL.slice(0, 3);
   await hold('SH-4', column('In Progress'));
   await work.pane.mouse.up();
   await problem().getByText('may not do this').waitFor();
   await inColumn('SH-4', 'Todo');
   await work.app.evaluate(({ shell }) => void (globalThis.opened = [], shell.openExternal = async (url) => void globalThis.opened.push(url)));
   await open('SH-4');
   await card('SH-4').getByText('The token may not read comments.').waitFor();
   const lacks = card('SH-4').locator('[data-missing-rights]');
   await lacks.getByText('lacks: Change task status, Write comments, Read comments.').waitFor();
   assert.equal(await card('SH-4').getByRole('button', { name: /^Status/ }).isDisabled(), true);
   assert.equal(await card('SH-4').locator('[data-write-comment]').count(), 0);
   await work.shot('task-read-only');
   await lacks.getByRole('button', { name: 'Create a token on the web' }).click();
   assert.deepEqual(await until('the page opens', () => work.app.evaluate(() => globalThis.opened.length && globalThis.opened)), [`${flowie.address}/team-one/settings/mcp`]);
   await shut('SH-4');
   await tile().getByRole('button', { name: 'New task' }).click();
   const form = work.pane.locator('[data-new-task]');
   await form.getByLabel('Title').fill('Not allowed');
   await form.locator('[data-missing-rights]').getByText('Create and edit tasks').waitFor();
   assert.equal(await form.getByRole('button', { name: /^Create task/ }).isDisabled(), true);
   await form.getByLabel('Title').press('Control+Enter');
   await form.getByRole('alert').getByText('may not do this').waitFor();
   assert.equal(await form.getByLabel('Title').inputValue(), 'Not allowed');
   // To the settings with the form out of the way, and the words kept. VI: Tới cài đặt mà form không che, và chữ còn nguyên.
   await form.getByRole('button', { name: 'Open Flowie settings' }).click();
   await work.pane.locator('[data-settings] [data-flowie-token]').waitFor();
   assert.equal(await form.count(), 0);
   assert.equal(tasks.length, 4);
});

test('in a project open to every team a new task is made in the team chosen, with that team’s people', async () => {
   scopes = FULL;
   const settings = work.pane.locator('[data-settings]');
   await settings.getByRole('button', { name: 'Change', exact: true }).click();
   await work.pane.getByRole('radio', { name: /Everybody/ }).check();
   await work.pane.getByRole('dialog').getByRole('button', { name: 'Link', exact: true }).click();
   await settings.locator('[data-linked-project]').getByText('Everybody').waitFor();
   await settings.getByRole('button', { name: 'Close' }).click();
   await inColumn('SH-1', 'In Progress');
   await tile().getByRole('button', { name: 'New task' }).click();
   const form = work.pane.locator('[data-new-task]');
   await form.getByLabel('Team').selectOption({ label: 'Stock' });
   await form.getByLabel('Assignee').selectOption({ label: 'Hoa' });
   await form.getByLabel('Title').fill('Count the shelves');
   await form.getByRole('button', { name: /^Create task/ }).click();
   await card('SH-5').waitFor();
   assert.deepEqual([tasks[4].teamId, tasks[4].assigneeId, tasks[4].projectId], ['t2', 'u3', 'p2']);
});

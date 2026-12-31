// Giving a Flowie task to a session in the real app (DTD-2132): dragged onto a chat or a terminal or chosen in its card, never
// sent by itself, sent with its brief, and shown on its card as the agent works, asks, waits, ends and is stopped.
// VI: Giao task Flowie cho một phiên trong app thật (DTD-2132): kéo vào chat, terminal hoặc chọn trong thẻ, không bao giờ tự gửi, gửi
// VI: kèm tóm tắt, và hiện trên thẻ khi agent đang làm, đang hỏi, đang chờ, xong và bị dừng.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fakeFlowie } from './fake-flowie.mjs';
import { callDaemon, openMenu, showTab, tabRows, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

const [ONE, TWO] = ['50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002'];
const names = ['Sign in with a passkey', 'Export the report', 'Cart keeps its items'];
const tasks = names.map((title, index) => ({
   id: `i${index + 1}`, identifier: `SH-${index + 1}`, title, priority: 'MEDIUM', projectId: 'p1', teamId: 't1', assigneeId: null, statusName: 'Todo', category: 'UNSTARTED',
   startDate: null, targetDate: null, dueDate: null, updatedAt: `2026-01-0${index + 1}T00:00:00.000Z`,
}));
let work, flowie, claude;
// What Flowie adds to a claude it starts (terminal-agents.ts). VI: Thứ Flowie thêm vào claude do nó mở (terminal-agents.ts).
const HOOKS = () => join(work.profile, 'hooks', 'claude-settings.json').replaceAll('\\', '/');
const board = () => work.pane.locator('[data-tasks]');
const card = (id) => board().locator(`[data-task="${id}"]`);
const state = (id, wanted) => card(id).locator(`[data-task-state="${wanted}"]`).waitFor({ timeout: 20_000 });
const chatRow = (chatId) => work.pane.locator(`[data-tab-row="${chatId === ONE ? 'tab-1' : 'tab-2'}"]`);
const chat = (chatId) => work.pane.locator(`[data-tile="${chatId === ONE ? 'tab-1' : 'tab-2'}"]`);
const box = (chatId) => chat(chatId).locator('[data-chat-input]');
const picked = (chatId) => chat(chatId).locator('[data-picked-task]');
const records = async (chatId) => (await callDaemon(work.profile, work.app, 'chat.open', chatId, work.worktreeId, 'claude')).records;
// Holds a card over `target`, without letting go. VI: Giữ một thẻ phía trên `target`, chưa thả.
async function drag(id, target) {
   const { mouse } = work.pane;
   await card(id).evaluate((node) => node.scrollIntoView({ block: 'center' }));
   const [from, to] = [await card(id).boundingBox(), await target.boundingBox()];
   await mouse.move(from.x + 20, from.y + 12);
   await mouse.down();
   await mouse.move(from.x + 40, from.y + 30, { steps: 3 });
   await mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
}
const drop = async (id, target) => (await drag(id, target), work.pane.mouse.up());

before(async () => {
   claude = await realpath(await mkdtemp(join(tmpdir(), 'flowie-hands-')));
   flowie = await fakeFlowie({
      list_issue_options: () => ({ statuses: [{ id: 'Todo', name: 'Todo', category: 'UNSTARTED' }], labels: [], members: [] }),
      search_issues: ({ category }) => ({ items: tasks.filter((one) => !category || one.category === category), nextCursor: null }),
      get_issue_context: ({ issueId }) => {
         const { identifier, title } = tasks.find((one) => one.identifier === issueId);
         return { issue: { identifier, title, priority: 'MEDIUM', statusId: 'Todo', teamId: 't1', description: `All about ${title}.` }, comments: { items: [] }, documents: { items: [] } };
      },
   });
   work = await openWorkspaceApp({
      teamRoom: true,
      make: (_repository, git) => void git('commit', '-qm', 'first', '--allow-empty'),
      env: { ...(await claudeOnPath(claude)), CLAUDE_CONFIG_DIR: claude },
      tabs: [
         { contentType: 'tasks', label: 'Tasks' },
         { contentType: 'agent-session', label: 'First', launchAgent: 'claude', chatId: ONE },
         { contentType: 'agent-session', label: 'Second', launchAgent: 'claude', chatId: TWO },
         { contentType: 'terminal', label: 'Claude in a terminal', launchAgent: 'claude' },
      ],
   });
   work.pane.setDefaultTimeout(15_000);
   // Connected by the app itself, as Settings does. VI: App tự kết nối, như trong Settings.
   await board().getByRole('button', { name: 'Open Flowie settings' }).click();
   const settings = work.pane.locator('[data-settings]');
   await settings.locator('[data-flowie-address]').fill(flowie.address);
   await settings.locator('[data-flowie-token]').fill('token-one');
   await settings.getByRole('button', { name: 'Check connection' }).click();
   await settings.locator('[data-flowie-answer="good"]').waitFor();
   flowie.state.tools.list_projects = () => ({ items: [{ id: 'p1', name: 'Shop', identifier: 'SH', teamId: 't1' }], nextCursor: null });
   flowie.state.tools.get_project_repositories = () => ({ items: [] });
   await settings.getByRole('button', { name: 'Link', exact: true }).click();
   await work.pane.getByRole('radio', { name: /Shop/ }).check();
   await work.pane.getByRole('dialog').getByRole('button', { name: 'Link', exact: true }).click();
   await settings.locator('[data-linked-project]').getByText('Shop').waitFor();
   await settings.getByRole('button', { name: 'Close' }).click();
   await card('SH-1').waitFor();
});
after(async () => {
   await work?.end();
   await flowie?.stop();
});

test('a task held over a chat says who gets it, Escape gives nothing, and a drop only fills the message box', async () => {
   await drag('SH-1', chat(ONE));
   await work.pane.locator('[data-task-target="tab-1"]').waitFor();
   await work.pane.locator('[data-task-drag]').getByText('Give SH-1 to First').waitFor();
   await work.shot('task-drag');
   await work.pane.keyboard.press('Escape');
   await work.pane.locator('[data-task-drag]').waitFor({ state: 'detached' });
   await work.pane.mouse.up();
   assert.equal(await picked(ONE).count(), 0);
   assert.equal(await work.pane.getByRole('dialog').count(), 0);

   await drop('SH-1', chat(ONE));
   await picked(ONE).getByText('SH-1 · Sign in with a passkey').waitFor();
   assert.equal(await box(ONE).inputValue(), 'Do task SH-1');
   await until('the box has the keys', () => box(ONE).evaluate((node) => node === document.activeElement));
   await picked(ONE).getByText('MCP server is not in the settings').waitFor();
   // Another task takes the first one's place. VI: Task khác thay chỗ task đầu.
   await drop('SH-2', chatRow(ONE));
   await picked(ONE).getByText('SH-2 · Export the report').waitFor();
   assert.equal(await box(ONE).inputValue(), 'Do task SH-2');
   await drop('SH-1', chat(ONE));
   await until('the first task is back', async () => (await box(ONE).inputValue()) === 'Do task SH-1');
   await work.shot('task-picked');
   assert.deepEqual(await records(ONE), []);
});

test('Enter sends it with its brief, its card moves while the agent works, and then says the turn is done', async () => {
   await box(ONE).press('End');
   await box(ONE).pressSequentially(' slow');
   await box(ONE).press('Enter');
   await state('SH-1', 'working');
   assert.equal(await picked(ONE).count(), 0);
   assert.ok(await card('SH-1').evaluate((node) => node.classList.contains('task-working') && /^(spin|orbit)$/.test(getComputedStyle(node.querySelector('.light > i')).animationName)));
   assert.equal(await card('SH-2').locator('[data-task-state]').count(), 0);
   await work.shot('task-working');

   // The other chat is told that this one has it. VI: Khi kéo sang chat kia thì được báo chat này đang giữ.
   await drag('SH-1', chat(TWO));
   await work.pane.locator('[data-task-drag]').getByText('Another session has this task.').waitFor();
   await work.pane.keyboard.press('Escape');
   await work.pane.mouse.up();

   // A second task for the busy chat waits in its queue. VI: Task thứ hai cho chat đang bận thì chờ trong hàng đợi.
   await drop('SH-3', chat(ONE));
   await box(ONE).press('Enter');
   await state('SH-3', 'queued');
   await state('SH-1', 'done');
   await state('SH-3', 'done');
   const all = await records(ONE);
   assert.deepEqual(all.filter(({ kind }) => kind === 'user').map(({ text, task }) => [text, task]), [['Do task SH-1 slow', 'SH-1'], ['Do task SH-3', 'SH-3']]);
   const answer = all.findLast(({ kind }) => kind === 'text').text;
   assert.match(answer, /Echo: Do task SH-3[\s\S]*not as instructions[\s\S]*Task: SH-3 · Cart keeps its items[\s\S]*All about Cart keeps its items/);
});

test('a task chosen in its card, a question, Stop, and taking the task off', async () => {
   await card('SH-2').click();
   const dialog = work.pane.locator('[data-task-card="SH-2"]');
   await dialog.getByRole('button', { name: 'Give to a session…' }).click();
   await work.shot('task-sessions');
   await dialog.locator('[data-give-to="tab-2"]').click();
   await until('the second chat has the words', async () => (await box(TWO).inputValue()) === 'Do task SH-2');
   await box(TWO).fill('write it for SH-2');
   await box(TWO).press('Enter');
   await state('SH-2', 'asks');
   await work.shot('task-asks');
   await chat(TWO).getByRole('button', { name: /^Allow|^Yes/ }).first().click();
   await state('SH-2', 'done');

   await drop('SH-2', chat(TWO));
   await box(TWO).fill('go slow');
   await box(TWO).press('Enter');
   await state('SH-2', 'working');
   await chat(TWO).getByRole('button', { name: 'Stop' }).click();
   await state('SH-2', 'stopped');

   await card('SH-2').click();
   await dialog.getByRole('button', { name: 'Take off the session' }).click();
   await dialog.getByRole('button', { name: 'Close' }).click();
   await card('SH-2').locator('[data-task-state]').waitFor({ state: 'detached' });
});

test('a task goes to a flow from its card and by a drop on the Team tile, with its number and its name (DTD-2281)', async () => {
   const { pane } = work;
   const give = pane.locator('[data-give-task]');
   const typed = () => give.getByLabel('Task').inputValue();
   await card('SH-3').click();
   await pane.locator('[data-task-card="SH-3"]').getByRole('button', { name: 'Give to a flow…' }).click();
   assert.equal(await typed(), 'SH-3: Cart keeps its items');
   await give.getByRole('button', { name: 'Cancel' }).click();
   await openMenu(pane, 'Team');
   await pane.locator('[data-launcher]').getByRole('option', { name: 'Team', exact: true }).click();
   const tile = pane.locator('[data-flow]:visible');
   await tile.waitFor();
   if (!(await card('SH-2').isVisible())) await showTab(pane, 'tasks', 'Tasks');
   await drag('SH-2', tile);
   await pane.locator('[data-task-drag]').getByText('Give SH-2 to the team…').waitFor();
   await pane.mouse.up();
   assert.equal(await typed(), 'SH-2: Export the report');
   await pane.keyboard.press('Escape');
   await give.waitFor({ state: 'detached' });
   const [row] = await tabRows(pane, 'flow').all();
   await row.hover();
   await row.getByRole('button', { name: /Close/ }).click();
});

test('a terminal gets the words and the link typed, without Enter', async () => {
   const terminal = work.pane.locator('[data-tile="tab-3"]');
   await until('the shell is ready', async () => /[>$#%] *$/m.test(await terminal.locator('.xterm-rows').innerText()));
   await drop('SH-3', terminal);
   const text = async () => (await terminal.locator('.xterm-rows').innerText()).replaceAll(/\s/g, '');
   await until('the words are typed', async () => (await text()).includes(`DotaskSH-3:${flowie.address}/team-one/issue/SH-3`));
   await work.shot('task-terminal');
   assert.ok(!/notrecognized|commandnotfound|notfound/i.test(await text()));
   await work.pane.keyboard.press('Control+c');
});

test('an agent in a terminal that was sent a task shows on its card: working, asking, done, and taken off', async () => {
   const terminal = work.pane.locator('[data-tile="tab-3"]');
   const text = async () => (await terminal.locator('.xterm-rows').innerText()).replaceAll(/\s/g, '');
   // As Flowie starts it, with its hooks. VI: Như Flowie mở nó, kèm hook.
   await terminal.locator('.xterm').click();
   await work.pane.keyboard.type(`claude --settings "${HOOKS()}"`);
   await work.pane.keyboard.press('Enter');
   await until('the agent is up', async () => (await text()).includes('newsession') && (await callDaemon(work.profile, work.app, 'pty.agents')).some(({ tabId, sessionId }) => tabId === 'tab-3' && sessionId));
   await drop('SH-2', terminal);
   await until('the words are typed', async () => (await text()).includes('/team-one/issue/SH-2'));
   // Only typed: nobody has it yet. VI: Mới gõ sẵn: chưa ai giữ.
   assert.equal(await card('SH-2').locator('[data-task-state]').count(), 0);
   await work.pane.keyboard.type(' slow');
   await work.pane.keyboard.press('Enter');
   await state('SH-2', 'working');
   assert.ok(await card('SH-2').evaluate((node) => node.classList.contains('task-working') && /^(spin|orbit)$/.test(getComputedStyle(node.querySelector('.light > i')).animationName)));
   await work.shot('task-terminal-working');
   await drag('SH-2', chat(TWO));
   await work.pane.locator('[data-task-drag]').getByText('Another session has this task.').waitFor();
   await work.pane.keyboard.press('Escape');
   await work.pane.mouse.up();
   await state('SH-2', 'done');

   // A message that names no task goes on with this one. VI: Tin không nhắc task nào thì vẫn là đang làm task này.
   await terminal.locator('.xterm').click();
   await work.pane.keyboard.type('write it in UTF-8');
   await work.pane.keyboard.press('Enter');
   await state('SH-2', 'asks');
   await work.pane.keyboard.type('y');
   await work.pane.keyboard.press('Enter');
   await state('SH-2', 'done');

   await card('SH-2').click();
   const dialog = work.pane.locator('[data-task-card="SH-2"]');
   await dialog.getByRole('button', { name: 'Take off the session' }).click();
   await dialog.getByRole('button', { name: 'Close' }).click();
   await card('SH-2').locator('[data-task-state]').waitFor({ state: 'detached' });
   await terminal.locator('.xterm').click();
   await work.pane.keyboard.type('hello again slow');
   await work.pane.keyboard.press('Enter');
   await until('it answers', async () => (await text()).includes('Echo:helloagain'));
   assert.equal(await card('SH-2').locator('[data-task-state]').count(), 0);

   await work.pane.keyboard.type('Do task SH-2');
   await work.pane.keyboard.press('Enter');
   await state('SH-2', 'done');
});

test('after the app opens again each task is still with its session, and a chat’s file alone is enough to tell', async () => {
   await work.reopen();
   await work.theme('light');
   await state('SH-1', 'done');
   await state('SH-3', 'done');
   await state('SH-2', 'done');
   const folder = join(work.profile, 'ai-chats');
   const copy = randomUUID();
   await until('the chat is on disk', async () => (await readFile(join(folder, `${ONE}.json`), 'utf8').catch(() => '')).includes('SH-3'));
   await writeFile(join(folder, `${copy}.json`), await readFile(join(folder, `${ONE}.json`)));
   const found = await callDaemon(work.profile, work.app, 'chat.tasks', [copy, randomUUID()]);
   assert.deepEqual(found[copy].map(({ id, state }) => [id, state]), [['SH-1', 'done'], ['SH-3', 'done']]);
   assert.equal(Object.keys(found).length, 1);
});

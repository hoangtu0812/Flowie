// The Tasks tile in the real app against a stand-in Flowie (DTD-2132): the three views, the filters, a task's card, changes read by
// themselves, the server gone and back, an old server, and many tasks at once.
// VI: Ô Tasks trong app thật với một Flowie giả (DTD-2132): ba cách xem, bộ lọc, thẻ của task, tự đọc thay đổi, server mất rồi có
// VI: lại, server cũ, và rất nhiều task cùng lúc.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fakeFlowie } from './fake-flowie.mjs';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const day = (from) => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000 + from * 86_400_000).toISOString().slice(0, 10);
const STATUS = { Todo: 'UNSTARTED', 'In Progress': 'STARTED', 'Technical Review': 'STARTED', Done: 'COMPLETED' };
const task = (number, title, statusName, more = {}) => ({
   id: `i${number}`, identifier: `SH-${number}`, title, priority: 'MEDIUM', projectId: 'p1', teamId: 't1', assigneeId: null, statusName, category: STATUS[statusName], startDate: null, targetDate: null, dueDate: null,
   updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, number)).toISOString(), ...more,
});
let work, flowie, tasks;
const tile = () => work.pane.locator('[data-tasks]');
const shownIds = () => tile().locator('[data-task]').evaluateAll((all) => all.map((one) => one.dataset.task).toSorted());
const view = (name) => tile().getByRole('button', { name, exact: true }).click();
const asked = (tool) => flowie.state.asked.filter((one) => one.tool === tool);

before(async () => {
   tasks = [
      task(1, 'Sign in with a passkey', 'In Progress', { priority: 'HIGH', assigneeId: 'u1', startDate: `${day(-3)}T00:00:00.000Z`, targetDate: `${day(2)}T00:00:00.000Z`, dueDate: `${day(4)}T00:00:00.000Z`, subProjectLabels: [{ id: 's1', name: 'Web' }, { id: 's2', name: 'Mobile' }], labels: [{ id: 'l1', name: 'Security' }] }),
      task(2, 'Export the report as a spreadsheet', 'Todo', { priority: 'URGENT', assigneeId: 'u2', dueDate: `${day(-1)}T00:00:00.000Z` }),
      task(3, 'Cart keeps its items', 'Todo', { subProjectLabels: [{ id: 's1', name: 'Web' }], labels: [], startDate: day(3), dueDate: day(10) }),
      task(4, 'Old login page is gone', 'Done'),
      task(5, 'Search answers while typing', 'Technical Review', { startDate: day(-12), targetDate: day(-4) }),
   ];
   flowie = await fakeFlowie({
      list_projects: () => ({ items: [{ id: 'p1', name: 'Shop', identifier: 'SH', teamId: 't1' }], nextCursor: null }),
      get_project_repositories: () => ({ items: [] }),
      list_issue_options: () => ({ statuses: Object.entries(STATUS).map(([name, category]) => ({ id: name, name, category })), labels: [], members: [{ id: 'u1', name: 'Minh' }, { id: 'u2', name: 'Lan' }] }),
      search_issues: ({ category, updatedAfter, cursor, limit }) => {
         const found = tasks.filter((one) => (!category || one.category === category) && (!updatedAfter || category || one.updatedAt >= updatedAfter));
         const from = Number(cursor ?? 0);
         return { items: found.slice(from, from + limit), nextCursor: from + limit < found.length ? String(from + limit) : null };
      },
      get_issue_context: ({ issueId }) => {
         const { identifier, title, priority, statusName } = tasks.find((one) => one.identifier === issueId);
         return { issue: { identifier, title, priority, statusId: statusName, teamId: 't1', description: 'People sign in **without** a password.' }, comments: { items: [] }, documents: { items: [] } };
      },
   });
   work = await openWorkspaceApp({ make: (repository, git) => (git('commit', '-qm', 'first', '--allow-empty'), undefined), tabs: [{ contentType: 'tasks', label: 'Tasks' }] });
   work.pane.setDefaultTimeout(15_000);
});
after(async () => {
   await work?.end();
   await flowie?.stop();
});

test('without a connection the tile leads to the settings, and without a link to the choice of a project', async () => {
   await tile().getByText('Flowie is not connected').waitFor();
   await tile().getByRole('button', { name: 'Open Flowie settings' }).click();
   const settings = work.pane.locator('[data-settings]');
   await settings.locator('[data-flowie-address]').fill(flowie.address);
   await settings.locator('[data-flowie-token]').fill('token-one');
   await settings.getByRole('button', { name: 'Check connection' }).click();
   await settings.locator('[data-flowie-answer="good"]').waitFor();
   await settings.getByRole('button', { name: 'Close' }).click();
   await tile().getByText('This project is not linked').waitFor();
   assert.equal(asked('search_issues').length, 0);
   await tile().getByRole('button', { name: 'Link a project' }).click();
   const dialog = work.pane.getByRole('dialog');
   await dialog.getByRole('radio', { name: /Shop/ }).check();
   await dialog.getByRole('button', { name: 'Link', exact: true }).click();
   await dialog.waitFor({ state: 'detached' });
   await tile().locator('[data-board]').waitFor();
});

test('the board has the team’s columns in order, without finished tasks until they are asked for', async () => {
   assert.deepEqual(await tile().locator('[data-column]').evaluateAll((all) => all.map((one) => one.dataset.column)), ['Todo', 'In Progress', 'Technical Review']);
   assert.deepEqual(await shownIds(), ['SH-1', 'SH-2', 'SH-3', 'SH-5']);
   await tile().getByRole('status').filter({ hasText: '4 unfinished tasks' }).waitFor();
   const late = tile().locator('[data-task="SH-2"]');
   // Its text, drawn or not yet: a card out of sight has no inner text. VI: Chữ của thẻ, đã vẽ hay chưa: thẻ ngoài tầm nhìn không có innerText.
   assert.match(await late.textContent(), /Urgent[\s\S]*Lan[\s\S]*Overdue/);
   assert.equal(await late.locator('[data-late]').count(), 1);
   assert.equal(await tile().locator('[data-task="SH-1"] [data-late]').count(), 0);
   await work.shot('tasks-board');
   await tile().getByRole('button', { name: 'Finished' }).click();
   await tile().locator('[data-column="Done"] [data-task="SH-4"]').waitFor();
   await tile().getByRole('button', { name: 'Finished' }).click();
   await tile().locator('[data-column="Done"]').waitFor({ state: 'detached' });
});

test('finished tasks asked for while another read runs are read after it', async () => {
   const { search_issues } = flowie.state.tools;
   let release;
   flowie.state.tools.search_issues = async (args) => (await new Promise((done) => (release = done)), search_issues(args));
   await new Promise((done) => setTimeout(done, 5_100));
   await work.pane.evaluate(() => window.dispatchEvent(new Event('focus')));
   await until('a read is waiting', () => release);
   flowie.state.tools.search_issues = search_issues;
   await tile().getByRole('button', { name: 'Finished' }).click();
   release();
   await tile().locator('[data-column="Done"] [data-task="SH-4"]').waitFor({ timeout: 5_000 });
   await tile().getByRole('button', { name: 'Finished' }).click();
});

test('search, mine and priority narrow the tasks, and no match offers to clear them', async () => {
   const box = tile().getByRole('textbox', { name: 'Find an id or a title' });
   await box.fill('sh-3');
   await until('one task is found by its id', async () => (await shownIds()).join() === 'SH-3');
   await box.fill('nothing like this');
   await tile().getByRole('button', { name: 'Clear the filters' }).click();
   await tile().getByRole('button', { name: 'Mine' }).click();
   await until('only mine', async () => (await shownIds()).join() === 'SH-1');
   await tile().getByRole('button', { name: 'Mine' }).click();
   await tile().getByRole('combobox', { name: 'Priority' }).selectOption('URGENT');
   await until('only the urgent', async () => (await shownIds()).join() === 'SH-2');
   await tile().getByRole('combobox', { name: 'Priority' }).selectOption('');
});

test('a task for the web and the phone is found under both sub projects, and labels narrow further', async () => {
   const choose = (name) => (value) => tile().getByRole('combobox', { name }).selectOption(value);
   const [inside, label] = [choose('Sub project'), choose('Label')];
   assert.deepEqual(await tile().getByRole('combobox', { name: 'Sub project' }).locator('option').allInnerTexts(), ['Any sub project', 'Mobile', 'Web']);
   await inside({ label: 'Web' });
   await until('the tasks of the web', async () => (await shownIds()).join() === 'SH-1,SH-3');
   await work.shot('tasks-filters');
   await label({ label: 'Security' });
   await until('with the label too', async () => (await shownIds()).join() === 'SH-1');
   await label('');
   await inside({ label: 'Mobile' });
   await until('the tasks of the phone', async () => (await shownIds()).join() === 'SH-1');
   await tile().getByRole('textbox', { name: 'Find an id or a title' }).fill('nothing like this');
   await tile().getByRole('button', { name: 'Clear the filters' }).click();
   await until('all are back', async () => (await shownIds()).length === 4);
});

test('the list groups by status, and a task opens its card and its page on the web', async () => {
   await view('List');
   await tile().locator('[data-list]').waitFor();
   assert.deepEqual(await tile().locator('[data-task]').evaluateAll((all) => all.map((one) => `${one.dataset.task} ${one.querySelector('[data-status]').dataset.status}`).toSorted()), ['SH-1 In Progress', 'SH-2 Todo', 'SH-3 Todo', 'SH-5 Technical Review']);
   assert.equal(await tile().locator('[data-task="SH-5"] [data-status]').evaluate((one) => getComputedStyle(one).color), 'rgb(34, 197, 94)');
   await work.shot('tasks-list');
   await tile().locator('[data-task="SH-1"]').click();
   const card = work.pane.locator('[data-task-card="SH-1"]');
   await card.getByText('without', { exact: true }).waitFor();
   assert.match(await card.innerText(), /SH-1 · In Progress · High[\s\S]*Minh/);
   await work.shot('tasks-card');
   await work.app.evaluate(({ shell }) => void (globalThis.opened = [], shell.openExternal = async (url) => void globalThis.opened.push(url)));
   await card.getByRole('button', { name: 'Open on the web' }).click();
   assert.deepEqual(await until('the page opens', () => work.app.evaluate(() => globalThis.opened.length && globalThis.opened)), [`${flowie.address}/team-one/issue/SH-1`]);
   await card.getByRole('button', { name: 'Close' }).click();
   await card.waitFor({ state: 'detached' });
});

test('the chart draws a bar from start to end, today in sight, and keeps tasks without dates below', async () => {
   await view('Gantt');
   const bar = tile().locator('[data-gantt] [data-from]');
   await bar.first().waitFor();
   assert.deepEqual((await bar.evaluateAll((all) => all.map(({ dataset }) => [dataset.task, dataset.from, dataset.to]))).toSorted(), [['SH-1', day(-3), day(2)], ['SH-3', day(3), day(10)], ['SH-5', day(-12), day(-4)]]);
   assert.deepEqual(await tile().locator('[data-undated] [data-task]').evaluateAll((all) => all.map((one) => one.dataset.task)), ['SH-2']);
   assert.deepEqual((await tile().locator('[data-gantt] [data-status]:not([data-undated] *)').evaluateAll((all) => all.map((one) => `${one.dataset.status} ${getComputedStyle(one).boxShadow.match(/rgb\([^)]*\)/)[0]}`))).filter((one) => !one.startsWith('Todo')), ['Technical Review rgb(34, 197, 94)', 'In Progress rgb(250, 204, 21)']);
   const width = async () => (await tile().locator('[data-task="SH-1"]').boundingBox()).width;
   const month = await width();
   await work.shot('tasks-gantt');
   await tile().getByRole('combobox', { name: 'Time scale' }).selectOption('week');
   await until('a week is wider', async () => (await width()) > month * 2);
   await tile().getByRole('combobox', { name: 'Time scale' }).selectOption('month');
});

test('a change is read by itself, without reading every task again', async () => {
   const before = asked('search_issues').length;
   Object.assign(tasks[2], { title: 'Cart keeps its items for a week', statusName: 'In Progress', category: 'STARTED', updatedAt: '2026-01-02T00:00:00.000Z' });
   await view('Board');
   await new Promise((done) => setTimeout(done, 5_100));
   await work.pane.evaluate(() => window.dispatchEvent(new Event('focus')));
   await tile().locator('[data-column="In Progress"] [data-task="SH-3"]').filter({ hasText: 'for a week' }).waitFor();
   const more = asked('search_issues').slice(before);
   assert.equal(more.length, 1);
   assert.deepEqual([more[0].args.category, more[0].args.updatedAfter], [undefined, tasks[4].updatedAt]);
});

test('with the server gone the last tasks stay and say when they were read, and trying again mends it', async () => {
   await flowie.stop();
   await tile().getByRole('button', { name: 'Read the tasks again' }).click();
   const trouble = tile().getByRole('alert');
   await trouble.filter({ hasText: 'Showing what was read at' }).waitFor();
   assert.equal((await shownIds()).length, 4);
   await work.shot('tasks-offline');
   await flowie.start();
   await trouble.getByRole('button', { name: 'Try again' }).click();
   await trouble.waitFor({ state: 'detached' });
   flowie.state.token = 'token-two';
   await tile().getByRole('button', { name: 'Read the tasks again' }).click();
   await trouble.getByRole('button', { name: 'Open Flowie settings' }).waitFor();
   flowie.state.token = 'token-one';
});

test('a server without start dates is said, and what each project’s tile was set to outlives a restart', async () => {
   for (const one of tasks) (delete one.startDate, delete one.targetDate);
   await view('Gantt');
   await tile().getByRole('button', { name: 'Read the tasks again' }).click();
   await tile().getByRole('status').filter({ hasText: 'does not send start dates' }).waitFor();
   assert.equal(await tile().locator('[data-undated] [data-task]').count(), 4);
   await until('the tab is on disk', async () => (await readFile(join(work.profile, 'ai-workspace.json'), 'utf8')).includes('"tasks"'));
   await work.reopen();
   await work.theme('light');
   await tile().locator('[data-gantt]').waitFor();
});

test('600 tasks scroll without holding the window', async () => {
   tasks = Array.from({ length: 600 }, (_, index) => task(index + 1, `Task number ${index + 1} with a title of a usual length`, ['Todo', 'In Progress', 'Technical Review'][index % 3], { startDate: day(index % 60), targetDate: day((index % 60) + 5), assigneeId: 'u2' }));
   await tile().getByRole('button', { name: 'Read the tasks again' }).click();
   await tile().getByRole('status').filter({ hasText: '600 unfinished tasks' }).waitFor();
   // The middle frame of 60, and the longest. `busy`: how long the app was at work in the middle one. `rest`: the middle frame right after, with
   // nothing to do. With `slow`, the whole tile is laid out again at each step.
   // VI: Khung hình đứng giữa trong 60 khung, và khung lâu nhất. `busy`: app bận bao lâu trong khung đứng giữa. `rest`: khung đứng giữa ngay sau đó,
   // VI: khi không có việc gì. Với `slow`, cả ô bị dàn trang lại ở mỗi bước.
   const scroll = (box, slow = false) =>
      tile().locator(box).first().evaluate(async (node, slow) => {
         const whole = node.closest('[data-tasks]');
         const frame = () => new Promise((done) => requestAnimationFrame(done));
         // Runs once the frame under way is drawn. VI: Chạy khi khung hình đang làm đã vẽ xong.
         const { port1, port2 } = new MessageChannel();
         const drawn = () => new Promise((done) => ((port1.onmessage = () => done(performance.now())), port2.postMessage(0)));
         await frame();
         let last = await frame();
         const [all, works, idle] = [[], [], []];
         for (let step = 0; step < 60; step++) {
            const from = performance.now();
            node.scrollTop += 150;
            if (slow) whole.style.letterSpacing = `${(step % 2) / 10}px`;
            works.push((await drawn()) - from);
            const now = await frame();
            all.push(now - last);
            last = now;
         }
         whole.style.letterSpacing = '';
         await frame();
         for (let [step, before] = [0, await frame()]; step < 20; step++) {
            const now = await frame();
            idle.push(now - before);
            before = now;
         }
         port1.close();
         for (const one of [all, works, idle]) one.sort((one, other) => one - other);
         return { middle: all[30], longest: all[59], busy: works[30], rest: idle[10] };
      }, slow);
   // A smooth frame is 17 ms; laid out whole at each step, the middle one was 33 ms or more on every machine measured. One
   // pause of a shared test machine makes one long frame, up to 450 ms on macOS, so the longest is only printed.
   // VI: Khung hình mượt là 17 ms; khi dàn lại cả danh sách ở mỗi bước, khung đứng giữa từ 33 ms trở lên trên mọi máy đã đo. Máy
   // VI: test dùng chung khựng một lần thì có một khung dài, tới 450 ms trên macOS, nên khung lâu nhất chỉ được in ra.
   const SMOOTH = 25;
   // The macOS machines draw at half the rate for a while, also with nothing to do (16 to 32 ms a frame). So a slow result is measured again in a
   // view opened anew, and the fastest of three counts: a list that is slow is slow each time, as the last check proves. `busy` and `rest` tell whose
   // fault a slow one was. VI: Máy macOS có lúc chỉ vẽ nửa nhịp, kể cả khi không có việc gì (16 tới 32 ms một khung). Nên kết quả chậm được đo lại trên
   // VI: màn hình mở mới, và lấy lần nhanh nhất trong ba lần: danh sách chậm thật thì lần nào cũng chậm, như phép kiểm cuối chứng minh. `busy` và `rest`
   // VI: cho biết lần chậm là do đâu.
   const measure = async (name, box, slow = false) => {
      const tries = [];
      while (tries.length < 3 && !tries.some(({ middle }) => middle < SMOOTH)) {
         if (tries.length) await view(name === 'Board' ? 'List' : 'Board');
         await view(name);
         const one = await scroll(box, slow);
         tries.push(one);
         console.log(`${name}${slow ? ' laid out whole' : ''}: ${Object.entries(one).map(([what, ms]) => `${what} ${Math.round(ms)} ms`).join(', ')}`);
      }
      return Math.min(...tries.map(({ middle }) => middle));
   };
   for (const [name, box] of [['List', '[data-list]'], ['Gantt', '[data-gantt]'], ['Board', '[data-column] > div']]) {
      const middle = await measure(name, box);
      assert.ok(middle < SMOOTH, `${name} held the window for ${middle} ms at most steps`);
   }
   // The measure still sees a slow list. VI: Cách đo vẫn nhận ra một danh sách chậm.
   const slow = await measure('Gantt', '[data-gantt]', true);
   assert.ok(slow > SMOOTH, `laid out whole at each step, the middle frame was only ${slow} ms`);
});

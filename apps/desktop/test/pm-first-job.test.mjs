// The first job of a new person on the real app and daemon (DTD-2457, DTD-2441): an agent that is not signed in or is out of usage, a project without a
// commit, the task made in Flowie on the yes, and all that waits for the person told once, on the computer and a paired phone. Only the agent and the Flowie server are played.
// VI: Việc đầu tiên của một người mới trên app và daemon thật (DTD-2457, DTD-2441): agent chưa đăng nhập hoặc hết lượt, dự án chưa có commit, và task được
// VI: tạo trong Flowie khi đồng ý, và mọi thứ chờ người dùng được báo đúng một lần, trên máy tính và một điện thoại đã ghép. Chỉ có agent và máy chủ Flowie là đóng giả.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fakeFlowie } from './fake-flowie.mjs';
import { freePort } from './free-port.mjs';
import { P, phone as pair } from './phone.mjs';
import { callDaemon, contentSize, openMenu, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

let work, flowie, bin, wish, refuses, notices, log, phone;
const room = () => work.pane.locator('[data-pm-room]:visible');
const side = () => work.pane.locator('[data-pm-side]:visible');
const counts = () => room().locator('[data-pm-counts]').innerText();
const jobs = async () => (await callDaemon(work.profile, work.app, 'pm.rooms'))[0].jobs;
const daemon = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
// What the computer told since the last look, and what it and the phone list as waiting. VI: Những gì máy tính đã báo từ lần xem trước, và những gì máy tính và điện thoại ghi là đang chờ.
let read = 0;
const told = async () => {
   const all = (await readFile(notices, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
   return all.slice(read, (read = all.length));
};
const listed = () => work.pane.locator('[data-needs]:visible').allInnerTexts();
const onPhone = async () => {
   const [{ plans, jobs }] = (await phone.call('mobile.home', undefined, { desks: true, flows: true, rooms: true })).rooms;
   return [...plans.map(({ id }) => id), ...jobs.flatMap(({ problem, steps }) => [...(problem ? [problem.en] : []), ...steps.flatMap(({ question }) => question ?? [])])];
};
const tell = async (words) => {
   await room().locator('[data-pm-input]').click();
   await work.pane.keyboard.type(words);
   await work.pane.keyboard.press('Enter');
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-first-'));
   [wish, refuses, notices, log] = ['wish', 'refuses', 'notices.log', 'claude.log'].map((name) => join(bin, name));
   const port = await freePort();
   await writeFile(wish, '');
   flowie = await fakeFlowie({
      get_my_access: () => ({ workspaceId: 'w1', scopes: ['context:read', 'projects:read', 'issues:read', 'issues:write', 'comments:read'], userId: 'u1', userName: 'Minh', writesEnabled: true }),
      list_projects: () => ({ items: [{ id: 'p1', name: 'Shop', identifier: 'SH', teamId: 't1' }], nextCursor: null }),
      list_teams: () => ({ items: [{ id: 't1', name: 'Web' }], nextCursor: null }),
      get_project_repositories: () => ({ items: [] }),
      list_issue_options: () => ({ statuses: [{ id: 'Todo', name: 'Todo', category: 'UNSTARTED' }], labels: [], members: [{ id: 'u1', name: 'Minh' }] }),
      search_issues: () => ({ items: [], nextCursor: null }),
      create_issue: ({ title }) => ({ data: { id: 'i9', identifier: 'SH-9', title } }),
   });
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_CLAUDE_REFUSES: refuses, FAKE_CLAUDE_LOG: log, FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_NOTIFY_LOG: notices, FLOWIE_NOTIFY_GATHER_MS: '300', FLOWIE_NOTIFY_FOCUS: 'test', FLOWIE_MOBILE_PORT: String(port) },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'tasks', label: 'Tasks' }],
      make: () => {},
   });
   work.pane.setDefaultTimeout(30_000);
   await contentSize(work.app, work.pane, 1440, 900);
   await daemon('mobile.enable', true);
   phone = await pair(port, P.decodeOffer((await daemon('mobile.offer')).url));
   // Connected and linked as a person does it. VI: Kết nối và liên kết đúng như người dùng làm.
   const tasks = work.pane.locator('[data-tasks]');
   await tasks.getByRole('button', { name: 'Open Flowie settings' }).click();
   const settings = work.pane.locator('[data-settings]');
   await settings.locator('[data-flowie-address]').fill(flowie.address);
   await settings.locator('[data-flowie-token]').fill('token-one');
   await settings.getByRole('button', { name: 'Check connection' }).click();
   await settings.locator('[data-flowie-answer="good"]').waitFor();
   await settings.getByRole('button', { name: 'Close' }).click();
   await tasks.getByRole('button', { name: 'Link a project' }).click();
   const dialog = work.pane.getByRole('dialog');
   await dialog.getByRole('radio', { name: /Shop/ }).check();
   await dialog.getByRole('button', { name: 'Link', exact: true }).click();
   await dialog.waitFor({ state: 'detached' });
   await openMenu(work.pane, 'PM');
   await work.pane.locator('[data-launcher]').getByText('PM', { exact: true }).first().click();
});
after(async () => {
   phone?.socket.close();
   await work?.end();
   await flowie?.stop();
   await rm(bin, { recursive: true, force: true });
});

test('a PM that is not signed in says so and where to sign in, and one out of usage is known as that', async () => {
   await writeFile(refuses, 'Not logged in · Please run /login');
   await tell('Is anybody there?');
   await room().getByText('The PM failed: Claude Code is not signed in. Open a Terminal tile, run `claude` and type `/login`. Your message is kept; press Try again or write a new one.').waitFor();
   const bar = room().locator('[data-pm-bar="failed"]');
   await bar.getByText('Claude is not signed in, so the PM cannot answer. Sign in, then press Try again.').waitFor();
   await bar.getByRole('button', { name: 'Open a terminal', exact: true }).waitFor();
   // Signed in meanwhile: the message that was kept is answered, and nothing has to be written again. VI: Trong lúc đó đã đăng nhập: tin được giữ lại có trả lời, không phải viết lại gì.
   await rm(refuses);
   await bar.getByRole('button', { name: 'Try again', exact: true }).click();
   await until('it answers', async () => (await daemon('pm.rooms'))[0].pm.state === 'rest');
   await bar.waitFor({ state: 'detached' });
   // Anything else is told in the agent's words, without a key that stands in them. VI: Lỗi khác thì báo bằng lời của agent, không kèm khoá nằm trong đó.
   await writeFile(refuses, 'The proxy said no to token=abcdef0123456789');
   await tell('And now?');
   await room().getByText('The PM failed: The proxy said no to token=[hidden]. Your message is kept').waitFor();
   await writeFile(refuses, "You've hit your limit · resets 11pm");
   await tell('Once more?');
   await room().locator('[data-pm-bar="limit"]').waitFor();
   await rm(refuses);
});

test('asked from the computer and from a phone, the PM reads the open tasks of the linked project, and the reason when it cannot', async () => {
   const empty = flowie.state.tools.search_issues;
   const task = (id, category, more) => ({ id, identifier: `SH-${id}`, title: `Task ${id}`, priority: 'NONE', projectId: 'p1', teamId: 't1', statusName: category === 'STARTED' ? 'Doing' : 'Todo', category, dueDate: null, updatedAt: '2026-12-30T00:00:00', version: 1, ...more });
   const board = [task(1, 'UNSTARTED'), task(2, 'UNSTARTED', { dueDate: '2026-12-01T00:00:00', priority: 'HIGH', assigneeId: 'u1' }), task(3, 'STARTED')];
   flowie.state.tools.search_issues = ({ category }) => ({ items: board.filter((one) => one.category === category), nextCursor: null });
   const ran = async () => (await readFile(log, 'utf8')).split('\n').filter((line) => line.startsWith('ran ')).map((line) => JSON.parse(line.slice(4)));
   const before = flowie.state.asked.length;
   const answers = async (count) => until('the PM has its answer', async () => {
      const all = await ran();
      return all.length >= count && (await daemon('pm.rooms'))[0].pm.state === 'rest' && all;
   });
   await writeFile(wish, 'flowie task list');
   await tell('Còn bao nhiêu task chưa làm?');
   const [first] = await answers(1);
   assert.equal(first.failed, false, first.content);
   assert.match(first.content, /project "Shop"[\s\S]*Open tasks: 3; past their due date: 1;[\s\S]*"Todo" 2, "Doing" 1[\s\S]*\n- SH-2 "Task 2": "Todo", priority high, due 2026-12-01 \(late\), for the person you talk to\n/);
   await writeFile(wish, 'flowie task list --overdue');
   await phone.call('mobile.tellPm', (await daemon('pm.rooms'))[0].desk, 'Task nào quá hạn?');
   const late = (await answers(2))[1];
   assert.match(late.content, /Of these, 1 past their due date/);
   // The server is gone: the reason, and no number. VI: Không tới được máy chủ: có lý do, không có con số.
   await flowie.stop();
   await tell('Nên làm việc nào trước?');
   const gone = (await answers(3))[2];
   await flowie.start();
   assert.deepEqual([gone.failed, /The server cannot be reached[\s\S]*do not guess a number/.test(gone.content), /Open tasks/.test(gone.content)], [true, true, false], gone.content);
   const asked = flowie.state.asked.slice(before);
   assert.ok(asked.filter(({ tool }) => tool === 'search_issues').every(({ args }) => args.projectId === 'p1'));
   assert.deepEqual(asked.filter(({ tool }) => /^(create|update|add|finish|start|transition)_/.test(tool)), [], 'nothing is written');
   flowie.state.tools.search_issues = empty;
   await writeFile(wish, '');
});

test('a job that cannot begin says what to do, waits for the person and is tried again by one press, with its task made once', async () => {
   const fresh = async (what) => until(what, async () => { const now = await told(); return now.length > 0 && now; });
   await daemon('app.focus', false);
   await told();
   await writeFile(wish, 'flowie plan propose --task "Write the notes" --goal "Notes for readers" --do "Do it" --flow "Đường ngắn" --brief "c1: Ask which port first" --brief "rc: Read them" --brief "dep: Deploy"');
   await tell('Please write the notes');
   const yes = room().getByRole('button', { name: 'Go ahead', exact: true });
   await yes.waitFor();
   await writeFile(wish, '');
   assert.equal(flowie.state.asked.filter(({ tool }) => tool === 'create_issue').length, 0, 'no task before the yes');

   // The card is told once, by what it is and not as an agent that finished, and a press on the notice leads to it. VI: Thẻ được báo một lần, đúng nó là gì chứ không phải một agent đã xong, và bấm thông báo thì tới thẻ.
   await until('the PM rests', async () => (await daemon('pm.rooms'))[0].pm.state === 'rest');
   const [first, ...more] = await fresh('the plan is told');
   assert.deepEqual([first.kind, first.title, first.body, more], ['needs', 'Kế hoạch chờ bạn đồng ý', 'Write the notes', []]);
   assert.deepEqual([(await listed()).map((line) => /^Plan: Write the notes/.test(line)), await onPhone()], [[true], [first.place.flow]]);
   // Phones from before know no plan among the needs, so the turn still reaches them as a result, marked for the newer ones. VI: Điện thoại bản trước không biết kế hoạch là thứ đang chờ, nên lượt này vẫn tới dưới dạng kết quả, có dấu cho bản mới.
   const { values: [result] } = await until('the turn reaches the phone', () => phone.events.findLast(({ channel }) => channel === 'mobile:result'));
   assert.deepEqual([result.told, result.room], [true, first.place.worktreeId]);
   await work.pane.keyboard.press('Control+t');
   await daemon('notify.open', first.place);
   await work.pane.locator(`[data-card="${first.place.flow}"].pm-flash`).waitFor();
   // A plain answer of the PM while the card is open is told, as the PM's. VI: Khi thẻ còn mở mà PM trả lời bằng lời thì vẫn báo, mang tên PM.
   await tell('How long is it?');
   assert.deepEqual((await fresh('the answer is told')).map(({ title, place }) => [title.split(' · ')[0], place.room]), [['PM nhắn bạn', true]]);

   await room().getByRole('radio', { name: 'Run by itself' }).check();
   await yes.click();
   const row = room().locator('[data-pm-jobs] [data-job]');
   await row.getByText('The project has no commit yet, so no branch can begin from it. Make the first commit, then try again.').waitFor();
   await until('it counts as waiting for the person', async () => (await counts()) === '1 job, 1 for you');
   const stuck = (await fresh('the job is told')).filter(({ kind }) => kind === 'needs');
   assert.deepEqual(stuck.map(({ title }) => title), ['Việc chưa bắt đầu được · SH-9 Write the notes']);
   assert.equal((await onPhone()).length, 1);
   assert.match((await listed()).join(), /^SH-9 · Could not begin: The project has no commit yet/);
   await work.pane.keyboard.press('Control+t');
   await daemon('notify.open', stuck[0].place);
   const again = side().getByRole('button', { name: 'Try again', exact: true });
   await again.waitFor();
   const [{ id }] = await jobs();

   await writeFile(join(work.repository, 'readme.md'), '# Read me\n');
   work.git('add', '-A');
   work.git('commit', '-q', '-m', 'first');
   await writeFile(wish, 'flowie job ask SH-9 --step c1 --text "Which port should the notes name?" --option "8080" --option "9090"');
   await again.click();

   // The question of a bot: one notice, one line on each, and the press leads to its card. VI: Câu hỏi của bot: một thông báo, mỗi bên một dòng, và bấm thì tới thẻ của nó.
   await until('the card of the question is there', async () => (await jobs())[0]?.steps.some(({ card }) => card), 90_000);
   await writeFile(wish, '');
   await until('the PM rests', async () => (await daemon('pm.rooms'))[0].pm.state === 'rest');
   const asked = (await fresh('the question is told')).filter(({ title }) => !title.startsWith('PM nhắn bạn'));
   assert.deepEqual(asked.map(({ title, body }) => [title, body]), [['Quy trình cần bạn · SH-9', 'Code 1 hỏi: Which port should it use?']]);
   await until('both list it', async () => (await listed()).length === 1);
   assert.deepEqual([(await listed())[0].includes('asks: Which port should it use?'), await onPhone()], [true, ['Which port should it use?']]);
   await work.pane.keyboard.press('Control+t');
   await daemon('notify.open', asked[0].place);
   await work.pane.locator('[data-card].pm-flash').getByText('Which port should the notes name?').waitFor();

   await writeFile(wish, 'flowie job tell SH-9 --step c1 --text "It is port 8080"');
   await side().getByRole('button', { name: '8080', exact: true }).click();
   const run = await until('it is over', async () => (await daemon('flow.runs')).find(({ endedAt }) => endedAt), 90_000);
   assert.deepEqual([run.state, run.task.identifier, (await jobs()).map((job) => job.id).includes(id)], ['done', 'SH-9', true]);
   assert.match(run.branch, /SH-9-Write-the-notes$/);
   const made = flowie.state.asked.filter(({ tool }) => tool === 'create_issue').map(({ args }) => [args.projectId, args.title, args.description]);
   assert.deepEqual(made, [['p1', 'Write the notes', 'Notes for readers\n\n- Do it']]);
   await until('nothing waits any more', async () => !(await listed()).length && !(await onPhone()).length);
   assert.deepEqual((await told()).filter(({ title }) => !title.startsWith('PM nhắn bạn')), [], 'its bots are not told one by one');
});

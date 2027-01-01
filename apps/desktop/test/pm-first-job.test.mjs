// The first job of a new person on the real app and daemon (DTD-2457, DTD-2441): an agent that is not signed in or is out of usage, a project without a
// commit, and the task made in Flowie on the yes. Only the agent and the Flowie server are played.
// VI: Việc đầu tiên của một người mới trên app và daemon thật (DTD-2457, DTD-2441): agent chưa đăng nhập hoặc hết lượt, dự án chưa có commit, và task được
// VI: tạo trong Flowie khi đồng ý. Chỉ có agent và máy chủ Flowie là đóng giả.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fakeFlowie } from './fake-flowie.mjs';
import { callDaemon, contentSize, openMenu, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

let work, flowie, bin, wish, refuses;
const room = () => work.pane.locator('[data-pm-room]:visible');
const side = () => work.pane.locator('[data-pm-side]:visible');
const counts = () => room().locator('[data-pm-counts]').innerText();
const jobs = async () => (await callDaemon(work.profile, work.app, 'pm.rooms'))[0].jobs;
const tell = async (words) => {
   await room().locator('[data-pm-input]').click();
   await work.pane.keyboard.type(words);
   await work.pane.keyboard.press('Enter');
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-first-'));
   [wish, refuses] = [join(bin, 'wish'), join(bin, 'refuses')];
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
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_CLAUDE_REFUSES: refuses, FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'tasks', label: 'Tasks' }],
      make: () => {},
   });
   work.pane.setDefaultTimeout(30_000);
   await contentSize(work.app, work.pane, 1440, 900);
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
   await openMenu(work.pane, 'Team');
   await work.pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
});
after(async () => {
   await work?.end();
   await flowie?.stop();
   await rm(bin, { recursive: true, force: true });
});

test('a PM that is not signed in says so and where to sign in, and one out of usage is known as that', async () => {
   await writeFile(refuses, 'Not logged in · Please run /login');
   await tell('Is anybody there?');
   await room().getByText('The PM failed: Claude Code is not signed in. Open a Terminal tile, run `claude` and type `/login`. Your message is kept; write again to retry.').waitFor();
   // Anything else is told in the agent's words, without a key that stands in them. VI: Lỗi khác thì báo bằng lời của agent, không kèm khoá nằm trong đó.
   await writeFile(refuses, 'The proxy said no to token=abcdef0123456789');
   await tell('And now?');
   await room().getByText('The PM failed: The proxy said no to token=[hidden]. Your message is kept').waitFor();
   await writeFile(refuses, "You've hit your limit · resets 11pm");
   await tell('Once more?');
   await room().locator('[data-pm-bar="limit"]').waitFor();
   await rm(refuses);
});

test('a job that cannot begin says what to do, waits for the person and is tried again by one press, with its task made once', async () => {
   await writeFile(wish, 'flowie plan propose --task "Write the notes" --goal "Notes for readers" --do "Do it" --flow "Đường ngắn" --brief "c1: It is port 8080" --brief "rc: Read them" --brief "dep: Deploy"');
   await tell('Please write the notes');
   const yes = room().getByRole('button', { name: 'Go ahead', exact: true });
   await yes.waitFor();
   await writeFile(wish, '');
   assert.equal(flowie.state.asked.filter(({ tool }) => tool === 'create_issue').length, 0, 'no task before the yes');
   await room().getByRole('radio', { name: 'Run by itself' }).check();
   await yes.click();
   const row = room().locator('[data-pm-jobs] [data-job]');
   await row.getByText('The project has no commit yet, so no branch can begin from it. Make the first commit, then try again.').waitFor();
   await until('it counts as waiting for the person', async () => (await counts()) === '1 job, 1 for you');
   await row.getByRole('button', { name: 'Look at SH-9' }).click();
   const again = side().getByRole('button', { name: 'Try again', exact: true });
   await again.waitFor();
   const [{ id }] = await jobs();

   await writeFile(join(work.repository, 'readme.md'), '# Read me\n');
   work.git('add', '-A');
   work.git('commit', '-q', '-m', 'first');
   await again.click();
   const run = await until('it is over', async () => (await callDaemon(work.profile, work.app, 'flow.runs')).find(({ endedAt }) => endedAt), 90_000);
   assert.deepEqual([run.state, run.task.identifier, (await jobs()).map((job) => job.id).includes(id)], ['done', 'SH-9', true]);
   assert.match(run.branch, /SH-9-Write-the-notes$/);
   const made = flowie.state.asked.filter(({ tool }) => tool === 'create_issue').map(({ args }) => [args.projectId, args.title, args.description]);
   assert.deepEqual(made, [['p1', 'Write the notes', 'Notes for readers\n\n- Do it']]);
});

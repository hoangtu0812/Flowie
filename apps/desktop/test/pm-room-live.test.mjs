// The PM's room on the real daemon (DTD-2429, DTD-2430), nothing answered by the test: the person writes, presses the plan's button, the job runs to
// the merge that waits for them, and they press that too. Only the agent and GitHub are played.
// VI: Phòng PM trên daemon thật (DTD-2429, DTD-2430), bài test không tự trả lời gì: người dùng viết, bấm nút trên kế hoạch, và việc chạy tới chỗ chờ họ
// VI: gộp, rồi họ bấm gộp. Chỉ có agent và GitHub là đóng giả.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { callDaemon, contentSize, openMenu, pressTile, tabRows, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

let work, bin, wish, full;
const room = () => work.pane.locator('[data-pm-room]:visible');
const jobs = () => room().locator('[data-pm-jobs] [data-job]');

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-live-'));
   wish = join(bin, 'wish');
   await writeFile(wish, '');
   const pulls = join(bin, 'gh.json');
   await writeFile(pulls, JSON.stringify({ created: [], real: true, checks: [{ name: 'build', conclusion: 'SUCCESS' }] }));
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_FLOW_HOLD: join(bin, 'hold'), FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_GIT_HOSTING: 'github', FLOWIE_GH_PATH: fileURLToPath(new URL('fixtures/fake-gh.mjs', import.meta.url)), FAKE_GH_STATE: pulls },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         git('init', '-q', '--bare', '-b', 'main', join(bin, 'origin.git'));
         git('remote', 'add', 'origin', join(bin, 'origin.git'));
         git('push', '-q', 'origin', 'HEAD:main');
         git('fetch', '-q', 'origin');
         git('remote', 'set-head', 'origin', 'main');
      },
   });
   work.pane.setDefaultTimeout(30_000);
   await contentSize(work.app, work.pane, 1440, 900);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

// From words to the PM to the press that begins the job; `holds`: words the card must have. VI: Từ lời nhắn PM tới lần bấm cho việc bắt đầu; `holds`: chữ mà thẻ phải có.
const give = async (app, holds, brief = 'It is port 8080') => {
   const { pane } = app;
   const here = pane.locator('[data-pm-room]:visible');
   await openMenu(pane, 'PM');
   await pane.locator('[data-launcher]').getByText('PM', { exact: true }).first().click();
   // This brief makes the played agent leave a file, so there is a commit to merge. VI: Đề bài này làm agent đóng giả để lại một file, nên có commit để gộp.
   await writeFile(wish, `flowie plan propose --task "Write the notes" --goal "Notes for readers" --do "Do it" --flow "Đường ngắn" --brief "c1: ${brief}" --brief "rc: Read them" --brief "dep: Open the pull request"`);
   await here.locator('[data-pm-input]').click();
   await pane.keyboard.type('Please write the notes');
   await pane.keyboard.press('Enter');
   const yes = here.getByRole('button', { name: 'Go ahead', exact: true });
   await yes.waitFor();
   if (holds) await here.locator('[data-plan-out]').getByText(holds).waitFor();
   await here.getByRole('radio', { name: 'Run by itself' }).check();
   // The PM is woken when a job ends and would propose it again. VI: PM được đánh thức khi việc kết thúc và sẽ đề nghị lại.
   await writeFile(wish, '');
   await here.getByText('Please write the notes', { exact: true }).first().waitFor();
   assert.deepEqual(await callDaemon(app.profile, app.app, 'flow.runs'), [], 'nothing runs before the press');
   await yes.click();
   return yes;
};

test('a message, a plan, one press, and a job that runs until the merge, which the person presses', async () => {
   // Its bot stays at work until this file is gone. VI: Bot của nó cứ làm việc tới khi file này mất.
   const hold = join(bin, 'hold');
   await writeFile(hold, '');
   const yes = await give(work);
   await jobs().first().waitFor();
   // The room tells the work of its bots: they take no line in the list and no place on the shelf, and the thread opens the session of each.
   // VI: Phòng đã kể việc của các bot: chúng không chiếm dòng ở danh sách, không chiếm chỗ ở khay, và luồng việc mở được phiên của từng bot.
   const { pane } = work;
   await until('its bot has a chat', async () => (await callDaemon(work.profile, work.app, 'flow.runs'))[0]?.steps.find(({ id, chatId }) => id === 'c1' && chatId));
   await jobs().first().getByRole('button').first().click();
   await pane.locator('[data-pm-side]:visible').getByRole('tab', { name: 'Chart' }).click();
   await pane.locator('[data-pm-side]:visible [data-step="c1"][data-state="run"]').waitFor();
   assert.deepEqual([await tabRows(pane, 'agent-session').count(), await pane.locator('[data-shelved]').count()], [0, 0]);
   await pane.locator('[data-pm-side]:visible [data-step="c1"]').getByRole('button').click();
   const session = pane.locator('[data-tile][data-tab-kind="agent-session"]:visible');
   await session.waitFor();
   assert.equal(await tabRows(pane, 'agent-session').count(), 1, 'what the person has open is in the list');
   await pressTile(session, 'Close tile');
   await session.waitFor({ state: 'detached' });
   assert.equal(await tabRows(pane, 'agent-session').count(), 0);
   assert.equal((await callDaemon(work.profile, work.app, 'flow.runs'))[0].steps.find(({ id }) => id === 'c1').state, 'run', 'its bot works on');
   await pane.locator('[data-pm-side]:visible').getByRole('button', { name: 'Close' }).click();
   await rm(hold);
   await until('it waits for the person', async () => (await room().locator('[data-pm-counts]').innerText()) === '1 job, 1 for you', 90_000);
   assert.equal(await yes.count(), 0, 'the plan is not asked twice');
   await room().locator('[data-given]').getByText('You agreed · Write the notes').waitFor();
   assert.equal(await room().getByText('replaced by the one below').count(), 0, 'the choice of how commands run came with the yes');
   // The service the work is merged on is in the room, for the plan to name that step. VI: Phòng có dịch vụ nơi phần việc được gộp, để kế hoạch nêu bước đó.
   await until('the room knows the service', async () => (await callDaemon(work.profile, work.app, 'pm.rooms'))[0].on === 'github');
   const [run] = await callDaemon(work.profile, work.app, 'flow.runs');
   const [ask] = run.asks;
   assert.deepEqual(run.asks.map(({ merge }) => merge?.into), ['main']);
   // The real press, with GitHub refusing once: its words are on the new card, and the next press merges the commit on it.
   // VI: Lần bấm thật, GitHub từ chối một lần: lời của nó nằm trên thẻ mới, và lần bấm sau gộp đúng commit trên thẻ đó.
   const pulls = join(bin, 'gh.json');
   const refuse = async (refuses) => writeFile(pulls, JSON.stringify({ ...JSON.parse(await readFile(pulls, 'utf8')), refuses }));
   await refuse('The base branch policy prohibits the merge.');
   const press = (id) => room().locator(`[data-card="${id}"]`).getByRole('button', { name: 'Merge', exact: true }).click();
   await press(ask.id);
   const again = await until('it asks again', async () => (await callDaemon(work.profile, work.app, 'flow.runs'))[0].asks.find(({ id }) => id !== ask.id), 90_000);
   await room().locator(`[data-card="${again.id}"]`).getByText(/The last try did not go through: .*prohibits the merge/).waitFor();
   assert.equal(again.commit, ask.commit);
   await refuse();
   await press(again.id);
   // Both presses are in the talk, as the daemon wrote them down. VI: Cả hai lần bấm đều có trong cuộc trò chuyện, đúng như daemon đã ghi.
   await until('both presses are told', async () => (await room().getByText('You pressed “Merge” · see the thread').count()) === 2);
   await room().getByText('Write the notes was merged · see the thread').click({ timeout: 90_000 });
   await work.pane.locator('[data-pm-side]:visible').getByText('Pull request #7 · merged').waitFor();
   const { merged } = JSON.parse(await readFile(pulls, 'utf8'));
   assert.ok(merged.includes(ask.commit), 'GitHub was given the commit on the card');
   await work.pane.locator('[data-pm-side]:visible').getByRole('button', { name: 'Close' }).click();
});

test('in a project on neither GitHub nor Azure DevOps the job ends with its branch, and the room says so', async () => {
   const alone = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   try {
      alone.pane.setDefaultTimeout(30_000);
      await contentSize(alone.app, alone.pane, 1440, 900);
      await give(alone, 'The project is on neither GitHub nor Azure DevOps, so the job ends with its branch');
      const here = alone.pane.locator('[data-pm-room]:visible');
      const run = await until('it is over', async () => (await callDaemon(alone.profile, alone.app, 'flow.runs')).find(({ endedAt }) => endedAt), 90_000);
      assert.deepEqual([run.state, run.asks, (await callDaemon(alone.profile, alone.app, 'pm.rooms'))[0].on], ['done', [], undefined]);
      const result = here.locator(`[data-result="${run.id}"]`);
      await result.getByText(`The work is on the branch ${run.branch}, not merged.`).waitFor();
      await result.locator('[data-see-changes]').click();
      await here.locator('[data-changed-file]').first().waitFor();
      await result.getByRole('button', { name: 'See the thread' }).click();
      // The press merges in the person's own folder, and only when nothing of theirs is in the way. VI: Lần bấm gộp ngay trong thư mục của người dùng, và chỉ khi không vướng gì của họ.
      const file = join(alone.repository, 'readme.md');
      const before = alone.git('rev-parse', 'HEAD').trim();
      await writeFile(file, '# Mine\n');
      const go = result.getByRole('button', { name: 'Merge into main on this computer', exact: true });
      await go.click();
      await result.getByRole('alert').getByText(/Nothing was merged\. The folder of the project has changes that are not committed: readme\.md\./).waitFor();
      assert.deepEqual([await readFile(file, 'utf8'), alone.git('rev-parse', 'HEAD').trim()], ['# Mine\n', before]);
      await writeFile(file, '# Read me\n');
      // The person wrote the same file meanwhile: a press gives it back to the bot, which settles it, and merging takes another. VI: Trong lúc đó người dùng viết cùng file: một lần bấm giao lại cho bot giải quyết, và gộp vẫn cần bấm lần nữa.
      await writeFile(join(alone.repository, 'port.md'), '9090\n');
      alone.git('add', '-A');
      alone.git('commit', '-q', '-m', 'mine');
      const mine = alone.git('rev-parse', 'HEAD').trim();
      await go.click();
      await result.getByRole('alert').getByText(/main changed the same lines as this job in port\.md/).waitFor();
      await result.getByRole('button', { name: 'Ask the PM to redo it on the newest main', exact: true }).click();
      const settled = await until('it is over again', async () => (await callDaemon(alone.profile, alone.app, 'flow.runs')).find(({ endedAt, commit }) => endedAt && commit !== run.commit), 90_000);
      assert.deepEqual([alone.git('rev-parse', 'HEAD').trim(), await readFile(join(alone.repository, 'port.md'), 'utf8')], [mine, '9090\n'], 'nothing is merged by itself');
      await go.click();
      await result.getByText(/^Into main on this computer at/).waitFor();
      assert.deepEqual([alone.git('merge-base', '--is-ancestor', settled.commit, 'HEAD'), (await readFile(join(alone.repository, 'port.md'), 'utf8')).trim(), alone.git('status', '--porcelain').trim(), await result.count()], ['', '8080', '', 1]);
      // The job that ended wakes the PM, which answers first. VI: Việc vừa xong gọi PM dậy, và PM trả lời trước đã.
      await until('the PM is free', async () => (await here.locator('[data-pm-counts]').innerText()) === 'free');
      const side = alone.pane.locator('[data-pm-side]:visible');
      await side.getByRole('tab', { name: 'Chart' }).click();
      await side.locator('[data-step][data-state="skip"]').getByText('The project is on neither GitHub nor Azure DevOps, so the job ends with its branch').waitFor();
   } finally {
      await alone.end();
   }
});

test('a command that hangs is stopped from the thread, and its bot goes on another way', async () => {
   const own = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_QUIET_MS: '2000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   try {
      own.pane.setDefaultTimeout(30_000);
      await contentSize(own.app, own.pane, 1440, 900);
      await give(own, undefined, 'Build it with the slow command');
      const here = own.pane.locator('[data-pm-room]:visible');
      await here.locator('[data-quiet]').waitFor();
      await here.locator('[data-job]').first().getByRole('button').first().click();
      const stuck = own.pane.locator('[data-pm-side]:visible [data-stuck="c1"]');
      await stuck.getByText('pnpm build --filter shop', { exact: true }).waitFor();
      await stuck.getByRole('button', { name: 'Stop it, have Code 1 try another way' }).click();
      await here.getByText('You stopped the command of Code 1. It will try another way.').waitFor();
      const run = await until('the job goes on to its end', async () => (await callDaemon(own.profile, own.app, 'flow.runs')).find(({ endedAt }) => endedAt), 90_000);
      assert.deepEqual([run.state, run.steps.find(({ id }) => id === 'c1').state], ['done', 'done']);
   } finally {
      await own.end();
   }
});

test('an access the person chose for a bot stays when the project lets commands run alone', async () => {
   const side = work.pane.locator('[data-pm-side]:visible');
   const code = side.locator('[data-pm-role="code"]');
   const commands = (name) => side.locator('[data-pm-commands]').getByRole('radio', { name });
   const chosen = async () => (await callDaemon(work.profile, work.app, 'pm.rooms')).find(({ desk }) => desk === work.worktreeId).team.find(({ id }) => id === 'code');
   const now = (access, own) => until(`${access}${own ? ' of its own' : ''}`, async () => {
      const role = await chosen();
      return role.access === access && !!role.set?.access === own && (await code.getByLabel('Access').inputValue()) === (own ? access : '');
   });
   await room().getByRole('button', { name: 'See the team' }).click();
   await commands('Ask me each time').click();
   await code.getByRole('button').first().click();
   await now('edit', false);
   await code.getByText('As the project: Edit files').waitFor({ state: 'attached' });
   // The same as what the project gives now, and still the person's own. VI: Trùng với mức dự án đang cho, mà vẫn là mức của riêng người dùng.
   await code.getByLabel('Access').selectOption('edit');
   await now('edit', true);
   await commands('Run by itself').click();
   await until('the project chose', () => commands('Run by itself').isChecked());
   await now('edit', true);
   await code.getByLabel('Access').selectOption('');
   await now('auto', false);
   // A model set for it stays when the access changes. VI: Model đã đặt cho nó vẫn còn khi đổi quyền.
   await callDaemon(work.profile, work.app, 'pm.team', work.worktreeId, 'code', { model: 'opus', access: 'edit' });
   await now('edit', true);
   await code.getByLabel('Access').selectOption('ask');
   await now('ask', true);
   assert.equal((await chosen()).model, 'opus');
});

test('a name saved for the PM is in the room at once, and the model its chat reported stands beside the choice', async () => {
   const pm = async () => (await callDaemon(work.profile, work.app, 'pm.rooms')).find(({ desk }) => desk === work.worktreeId).pm;
   assert.deepEqual([(await pm()).name, (await pm()).runs], [undefined, 'claude-opus-5-6']);
   const tile = work.pane.locator('[data-flow]:visible');
   await work.pane.locator('[data-pm-side]:visible').getByRole('button', { name: 'See and change the flows' }).click();
   await tile.locator('[data-team-tab]').click();
   await tile.locator('[data-team-bot="@lead"]').click();
   await tile.getByRole('button', { name: 'Model: As the agent is set · claude-opus-5-6' }).waitFor();
   await tile.getByLabel('Name', { exact: true }).fill('An');
   await tile.getByRole('button', { name: 'Save', exact: true }).click();
   await until('it is kept', async () => (await pm()).name?.en === 'An');
   // Nothing else happens meanwhile that would have the window read the room again. VI: Trong lúc đó không có gì khác khiến cửa sổ đọc lại phòng.
   await tile.getByRole('button', { name: 'Back to the room' }).click();
   await until('the head has it', async () => (await room().locator('[data-pm-name]').innerText()) === 'An', 5000);
   assert.equal(await room().locator('[data-pm-input]').getAttribute('placeholder'), 'Message An');
});

// As a job looks that was begun before there was a PM: a chat of its own leads it. VI: Đúng như một việc bắt đầu từ trước khi có PM: chat riêng dẫn nó.
const ledByChat = async (app, title) => {
   const run = await callDaemon(app.profile, app.app, 'flow.start', { flow: full, task: { title }, worktreeId: app.worktreeId, desk: app.worktreeId, fresh: true, agent: 'claude', permissionMode: 'acceptEdits' });
   return run.id;
};
const runOf = async (app, id) => (await callDaemon(app.profile, app.app, 'flow.runs')).find((run) => run.id === id);

test('a job a chat led before there was a PM is answered in the room, and stays among the past ones', async () => {
   const { pane } = work;
   full = (await callDaemon(work.profile, work.app, 'flow.list', 'en', work.worktreeId)).find(({ steps }) => steps.some(({ kind }) => kind === 'gate'));
   const id = await ledByChat(work, 'Cancel an order');
   const line = room().locator(`[data-pm-jobs] [data-job="${id}"]`);
   await line.getByText('own chat leads').waitFor();
   const asked = await until('it asks', async () => (await runOf(work, id)).asks[0], 60_000);
   await room().locator('[data-pm-feed]').locator(`[data-card="${asked.id}"]`).getByRole('button', { name: 'Approve and go on' }).click();
   await until('the answer reached it', async () => !(await runOf(work, id)).asks.some((ask) => ask.id === asked.id));
   await line.getByRole('button').first().click();
   const side = pane.locator('[data-pm-side]:visible');
   await side.getByText('Do the part ba').first().waitFor();
   await side.locator('[data-team-composer]').waitFor();
   await side.getByRole('button', { name: 'Stop', exact: true }).click();
   await pane.getByRole('alertdialog').getByRole('button', { name: 'Give up' }).click();
   await until('it is over', async () => (await runOf(work, id)).endedAt);
   await room().getByRole('button', { name: 'Past jobs' }).click();
   await side.locator(`[data-past="${id}"]`).click();
   await side.getByText('Do the part ba').first().waitFor();
});

test('without Claude Code and Codex the room says so, sends nothing, and a job already here can be stopped', async () => {
   const other = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { agents: { each: { claude: { off: true }, codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   try {
      other.pane.setDefaultTimeout(30_000);
      await contentSize(other.app, other.pane, 1440, 900);
      const here = other.pane.locator('[data-pm-room]:visible');
      await openMenu(other.pane, 'PM');
      await other.pane.locator('[data-launcher]').getByText('PM', { exact: true }).first().click();
      await here.locator('[data-pm-bar="missing"]').getByText(/The PM needs Claude Code or Codex/).waitFor();
      await here.locator('[data-pm-input]').fill('Anyone there?');
      await here.locator('[data-pm-input]').press('Enter');
      assert.equal(await here.getByRole('button', { name: 'Send' }).getAttribute('aria-disabled'), 'true');
      assert.equal(await here.locator('[data-pm-input]').inputValue(), 'Anyone there?');
      assert.deepEqual(await callDaemon(other.profile, other.app, 'pm.log', other.worktreeId, 0), []);
      const id = await ledByChat(other, 'Round the tax');
      await here.locator(`[data-pm-jobs] [data-job="${id}"]`).getByRole('button').first().click();
      await here.locator('[data-pm-side]').getByRole('button', { name: 'Stop', exact: true }).click();
      await other.pane.getByRole('alertdialog').getByRole('button', { name: 'Give up' }).click();
      await until('it is over', async () => (await runOf(other, id)).endedAt);
   } finally {
      await other.end();
   }
});

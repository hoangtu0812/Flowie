// The team's own page in the real app (DTD-2329): a change of a bot lands in every flow it stands in with one Save and one Undo, what differs
// between flows is shown and not written over, the PM's defaults fill in "Give a task", and words written before the first task open that
// dialog and stay in the box when it is cancelled.
// VI: Trang riêng của đội trong app thật (DTD-2329): đổi một bot thì đổi ở mọi quy trình có nó với một lần Lưu và một lần Hoàn tác, chỗ các
// VI: quy trình khác nhau được hiện ra chứ không bị ghi đè, mặc định của PM được điền vào hộp Giao task, và lời viết trước task đầu tiên mở hộp
// VI: đó và vẫn ở trong ô khi bấm huỷ.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, contentSize, openMenu, until } from './wait.mjs';

let work, bin;
const tile = () => work.pane.locator('[data-flow]:visible');
const button = (name) => tile().getByRole('button', { name, exact: true });
const dialog = () => work.pane.locator('[data-give-task]');
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const saved = () => call('flow.saved', work.worktreeId, 'en');
const of = ({ flows }, id) => flows.flatMap(({ steps }) => steps.filter((one) => one.id === id));
const shot = async (name) => process.env.FLOWIE_SHOTS && work.pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `team-setup-${name}.png`) });
const choose = async (label, option) => {
   await tile().locator('[data-bot-form]').getByRole('button', { name: new RegExp(`^${label}`) }).click();
   await work.pane.getByRole('option', { name: option }).or(work.pane.getByRole('menuitemradio', { name: option })).first().click();
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-team-'));
   work = await openWorkspaceApp({
      teamRoom: true,
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   work.pane.setDefaultTimeout(20_000);
   await contentSize(work.app, work.pane, 1440, 900);
   // A project of two flows, as the bots here stand in both alike. VI: Một dự án có hai quy trình, vì các bot ở đây đứng trong cả hai như nhau.
   const { flows, rev } = await saved();
   await call('flow.save', work.worktreeId, flows.slice(0, 2), rev);
   await openMenu(work.pane, 'Team');
   await work.pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('words before the first task open the dialog and stay when it is cancelled', async () => {
   const { pane } = work;
   const box = tile().getByLabel('What the team is to do');
   await box.fill('Round the tax down');
   await shot('first-words');
   await pane.keyboard.press('Enter');
   assert.equal(await dialog().getByLabel('Task').inputValue(), 'Round the tax down');
   await dialog().getByRole('button', { name: 'Cancel' }).click();
   assert.equal(await box.inputValue(), 'Round the tax down');
   assert.deepEqual(await call('flow.runs'), [], 'nothing began');
});

test('the page says that it loads, and what went wrong with a way to try again', async () => {
   // The first read is held, then fails; later ones go through. VI: Lần đọc đầu bị giữ lại rồi hỏng; các lần sau chạy bình thường.
   await work.app.evaluate(({ webContents }) => {
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      const own = handlers.get('daemon:call');
      handlers.set('daemon:call', (event, method, ...rest) => {
         if (method !== 'flow.saved') return own(event, method, ...rest);
         handlers.set('daemon:call', own);
         return new Promise((_, fail) => (globalThis.failFlows = () => fail(new Error('the disk is away'))));
      });
   });
   await button('Set up the team and the flows').click();
   await tile().getByRole('status').getByText('Loading the team and the flows…').waitFor();
   await shot('loading');
   await work.app.evaluate(() => globalThis.failFlows());
   const alert = tile().getByRole('alert');
   await alert.getByText(/^The flows of the project could not be read\..*the disk is away/).waitFor();
   await shot('failed');
   await alert.getByRole('button', { name: 'Try again' }).click();
   await tile().locator('[data-team-setup]').waitFor();
   assert.equal(await alert.count(), 0);
});

test('a bot is changed in every flow it stands in, with one Undo', async () => {
   await tile().locator('[data-team-bot]').first().waitFor();
   const names = await tile().locator('[data-team-bot]').allInnerTexts();
   assert.equal(names[0], 'PM');
   await shot('pm');
   await tile().locator('[data-team-bot="rc"]').click();
   await tile().locator('[data-stands="2"]').getByText('A change here changes 2 flows.').waitFor();
   const what = tile().getByLabel('Instructions');
   await what.fill('Read it twice.');
   await shot('tester');
   assert.deepEqual(of(await saved(), 'rc').map((one) => one.what === 'Read it twice.'), [false, false], 'nothing is written before Save');
   await button('Save').click();
   await until('both flows have it', async () => of(await saved(), 'rc').every((one) => one.what === 'Read it twice.'));
   const long = of(await saved(), 'rc').map(({ name }) => name);
   await tile().getByLabel('Name', { exact: true }).fill('Second reader');
   assert.match(await tile().locator('[data-team-bot="rc"]').innerText(), /Second reader/);
   await button('Undo (Ctrl+Z)').click();
   assert.equal(await tile().locator('[data-team-bot="rc"]').innerText(), 'Tester');
   assert.deepEqual(of(await saved(), 'rc').map(({ name }) => name), long);
});

test('what differs between two flows is shown, and one is chosen for both', async () => {
   const now = await saved();
   const [one, other] = now.flows.map((flow) => flow.steps.find(({ id }) => id === 'c1'));
   one.what = 'Write tests first.';
   other.what = 'Only wording.';
   await button('Back to the room').click();
   await call('flow.save', work.worktreeId, now.flows, now.rev);
   await button('Set up the team and the flows').click();
   await tile().locator('[data-team-bot="c1"]').click();
   const differs = tile().locator('[data-differs]');
   await differs.getByText('Instructions: not the same in every flow. Choose one for all 2.').waitFor();
   await shot('differs');
   assert.equal(await tile().getByLabel('Instructions').count(), 0, 'no box that would write over the other');
   await differs.getByRole('button', { name: /Only wording/ }).click();
   assert.equal(await tile().getByLabel('Instructions').inputValue(), 'Only wording.');
   await button('Save').click();
   await until('both have it', async () => of(await saved(), 'c1').every((step) => step.what === 'Only wording.'));
   // On another agent in one flow, "Automatic" becomes what that agent can do, and Save is not refused. VI: Ở một quy trình bot chạy agent khác thì "Tự động" thành mức agent đó làm được, và Lưu không bị từ chối.
   const mixed = await saved();
   mixed.flows[1].steps.find(({ id }) => id === 'c1').agent = 'codex';
   await button('Back to the room').click();
   await call('flow.save', work.worktreeId, mixed.flows, mixed.rev);
   await button('Set up the team and the flows').click();
   await tile().locator('[data-team-bot="c1"]').click();
   await differs.getByText('Agent: not the same in every flow. Choose one for all 2.').waitFor();
   await choose('Access', /^Automatic/);
   await button('Save').click();
   await until('each has what its agent can do', async () => of(await saved(), 'c1').map(({ agent, access }) => `${agent} ${access}`).join() === 'claude auto,codex edit');
   await shot('agents-differ');
   await differs.getByRole('button', { name: /Claude Code/ }).click();
   await button('Save').click();
   await until('one agent again', async () => of(await saved(), 'c1').every(({ agent }) => agent === 'claude'));
});

test('a bot is taken out of every flow only after a yes, and Add a bot opens the board', async () => {
   await tile().locator('[data-team-bot="dep"]').click();
   await button('Remove this bot…').click();
   await shot('remove');
   await button('Keep').click();
   await tile().locator('[data-team-bot="dep"]').waitFor();
   await button('Remove this bot…').click();
   await button('Remove').click();
   await tile().locator('[data-team-bot="dep"]').waitFor({ state: 'detached' });
   await button('Undo (Ctrl+Z)').click();
   await tile().locator('[data-team-bot="dep"]').waitFor();
   await button('Add a bot').click();
   await tile().locator('[data-flow-board]').waitFor();
   await until('the kinds of steps are at hand', () => work.pane.evaluate(() => !!document.activeElement?.closest('[data-new-step]')));
   await tile().locator('[data-team-tab]').click();
});

test('the PM and the tasks at once are kept, and the dialog is filled with that PM', async () => {
   await tile().locator('[data-team-bot="@lead"]').click();
   await choose('Access', /^Edit files/);
   await button('Save').click();
   await until('the PM is kept', async () => (await saved()).pm?.permission === 'acceptEdits');
   assert.equal((await saved()).pm.agent, 'claude');
   await tile().getByRole('group', { name: 'Tasks at the same time' }).getByRole('button', { name: '2' }).click();
   await tile().locator('[data-most="2"]').getByText('usage and memory grow about 2 times').waitFor();
   await shot('two');
   await button('Back to the room').click();
   await work.pane.keyboard.press('Escape');
   await tile().getByLabel('What the team is to do').press('Enter');
   const access = dialog().getByRole('combobox').filter({ has: work.pane.locator('option[value=acceptEdits]') });
   await until('the access is filled in', async () => (await access.inputValue()) === 'acceptEdits');
   await shot('dialog');
   await dialog().getByRole('radio', { name: /^Short/ }).click();
   await dialog().getByRole('button', { name: 'Give', exact: true }).click();
   const run = await until('it runs', async () => (await call('flow.runs'))[0], 60_000);
   assert.equal(run.task.title, 'Round the tax down');
   await tile().getByLabel('What the team is to do').waitFor({ state: 'detached' });
});

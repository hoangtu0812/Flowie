// A worker shown on the desk of the chat that gave it work (DTD-2195), in the real app: beside that chat in all three layouts, never in its
// place when the desk is full, on a desk of its own when the person asks, and found again after a restart.
// VI: Worker hiện trên bàn của chat đã giao việc cho nó (DTD-2195), trong app thật: cạnh chat đó ở cả ba bố cục, không bao giờ chiếm chỗ của
// VI: chat khi bàn đã đầy, ở bàn riêng khi người dùng yêu cầu, và vẫn đúng chỗ sau khi mở lại app.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, goToDesk, openMenu, tabRows, until } from './wait.mjs';

const LEAD = '50000000-0000-4000-8000-000000002195';
let work, bin;
const pane = () => work.pane;
const saved = async () => JSON.parse(await readFile(join(work.profile, 'orchestration.json'), 'utf8'));
const row = (name) => tabRows(pane(), 'agent-session', name).first();
const go = (name) => row(name).getByRole('button').first().click();
const tiles = () => pane().locator('[data-tile]:visible');
const front = () => pane().locator('[data-tile][data-front]:visible');
const layout = () => pane().evaluate(() => JSON.parse(localStorage.getItem('flowie.developer')));
const idOf = (name) => row(name).getAttribute('data-tab-row');
const shows = async (name) => (await tiles().evaluateAll((all) => all.map((one) => one.dataset.tile))).includes(await idOf(name));
const size = (width, height) => work.app.evaluate(({ BaseWindow }, [width, height]) => BaseWindow.getAllWindows()[0].setContentSize(width, height), [width, height]);
async function choose(words) {
   await pane().locator('[data-title-bar]').getByRole('button', { name: /^Command palette/ }).click();
   await pane().getByRole('combobox', { name: 'Command palette' }).fill(words);
   await pane().keyboard.press('Enter');
}
const start = (name, coordinator = `chat:${LEAD}`) => callDaemon(work.profile, work.app, 'orch.person', 'worker.start', { task: 'hold for approval', name, worktree: 'new-child', parent: work.worktreeId }, coordinator);
const workerOf = async (name) => (await saved()).workers.find((one) => one.name === name);
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane().waitForTimeout(600);
   await work.shot(`worker-desk-${name}`);
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-worker-desk-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'agent-session', launchAgent: 'claude', chatId: LEAD, label: 'Lead', customLabel: 'Lead' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane().setDefaultTimeout(20_000);
   await size(1500, 900);
   await tiles().first().locator('[data-chat-input]').waitFor();
   for (const name of ['first-part', 'second-part']) {
      await start(name);
      await row(name).waitFor();
   }
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('in each layout a worker comes beside the chat, and the desk stays', async () => {
   for (const [index, name] of ['Loose tiles', 'Joined', 'Tabs at the side'].entries()) {
      await choose(`layout ${name}`);
      await go('first-part');
      await until(`${name}: beside the chat`, async () => (await shows('Lead')) && (await shows('first-part')));
      assert.equal(await tiles().count(), 2, name);
      assert.equal(await front().getAttribute('data-tile'), await idOf('first-part'));
      assert.equal(await pane().locator('[data-worktree-tab]').count(), 1, `${name}: no other desk was opened`);
      // Whose files it works on is said on its bar. VI: Thanh của ô ghi nó làm việc trên file của ai.
      const { worktreeId } = await workerOf('first-part');
      assert.equal(await front().locator('[data-works-in]').getAttribute('data-works-in'), worktreeId);
      assert.match(await front().locator('[data-works-in]').getAttribute('title'), /^Works in the worktree .*first-part.*\nBranch ./);
      assert.equal(await tiles().first().locator('[data-works-in]').count(), 0, 'and not on the desk’s own');
      await shot(index);
      // Put away, it is on this desk's shelf. VI: Khi cất đi, nó nằm trong khay của bàn này.
      await choose('Put the tile on the shelf');
      await until(`${name}: on the shelf`, async () => (await tiles().count()) === 1 && (await pane().locator(`[data-shelved="${await idOf('first-part')}"]:visible`).count()) === 1);
   }
   await choose('layout Loose tiles');
});

test('a second one shares the side of the first, and a full desk keeps the chat', async () => {
   await go('first-part');
   await go('second-part');
   await until('all three', async () => (await tiles().count()) === 3);
   const order = await tiles().evaluateAll((all) => all.map((one) => ({ id: one.dataset.tile, left: one.getBoundingClientRect().left })));
   assert.equal(order.toSorted((a, b) => a.left - b.left)[0].id, await idOf('Lead'));
   await shot('three');
   for (const words of ['Git', 'Processes', 'New terminal']) {
      await openMenu(pane(), words);
      await pane().keyboard.press('Enter');
   }
   await until('six tiles', async () => (await tiles().count()) === 6);
   await start('third-part');
   await row('third-part').waitFor();
   await go('third-part');
   await until('the third', () => shows('third-part'));
   assert.equal(await tiles().count(), 6);
   assert.ok(await shows('Lead'));
   assert.equal(await shows('second-part'), false, 'the worker that came last gave way');
   assert.equal((await workerOf('second-part')).status, 'running');
   assert.equal(await pane().locator(`[data-shelved="${await idOf('second-part')}"]:visible`).count(), 1);
});

test('a desk of its own is made on request, keeps what was typed, and is where the worker is found from then on', async () => {
   await front().locator('[data-chat-input]').fill('Half a thought');
   // Pressed until its desk is there: the button goes with the first press. VI: Bấm tới khi có bàn của nó: nút mất ngay sau cú bấm đầu.
   await until('its own desk', async () => (await pane().locator('[data-worktree-tab]').count()) === 2 || void (await front().getByRole('button', { name: 'Open its own desk' }).click({ timeout: 2_000 }).catch(() => {})));
   await until('it is alone there', async () => (await tiles().count()) === 1);
   assert.equal(await front().locator('[data-chat-input]').innerText().catch(() => '') || await front().locator('[data-chat-input]').inputValue(), 'Half a thought');
   assert.equal(await front().locator('[data-works-in]').count(), 0);
   assert.equal((await workerOf('third-part')).status, 'running');
   await shot('own');
   await goToDesk(pane(), 'main');
   await until('back at the chat', () => shows('Lead'));
   assert.equal(await shows('third-part'), false);
   await go('third-part');
   await until('at its own desk again', async () => (await tiles().count()) === 1 && (await shows('third-part')));
});

test('both places come back after a restart, and closing the chat moves nothing', async () => {
   await goToDesk(pane(), 'main');
   await go('first-part');
   await until('beside the chat', () => shows('first-part'));
   const [first, second, third] = await Promise.all(['first-part', 'second-part', 'third-part'].map(idOf));
   const before = await layout();
   assert.deepEqual(before.shownOn, { [first]: work.worktreeId, [second]: work.worktreeId, [third]: (await workerOf('third-part')).worktreeId });
   await work.reopen();
   pane().setDefaultTimeout(20_000);
   await until('the desk as it was', async () => (await shows('Lead')) && (await shows('first-part')));
   assert.deepEqual((await layout()).shownOn, before.shownOn);
   assert.equal(await front().locator('[data-works-in]').count(), 1);
   const count = await tiles().count();
   await pane().locator('[data-tab-row]:not([data-worker-row])', { hasText: 'Lead' }).hover();
   await pane().locator('[data-tab-row]:not([data-worker-row])', { hasText: 'Lead' }).getByRole('button', { name: /^Close/ }).click();
   await until('the chat is closed', async () => (await tiles().count()) === count - 1);
   assert.ok(await pane().locator(`[data-tile="${first}"]:visible`).count(), 'the worker keeps its tile');
   assert.equal((await layout()).shownOn[first], work.worktreeId);
   // Closed, its line goes. VI: Đóng tab thì dòng của nó mất.
   await pane().locator(`[data-tab-row="${first}"]`).hover();
   await pane().locator(`[data-tab-row="${first}"]`).getByRole('button', { name: /^Close/ }).click();
   await until('its line is gone', async () => !((await layout()).shownOn[first]));
});

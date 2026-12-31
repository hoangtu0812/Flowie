// A worker shown on the desk of the chat that gave it work (DTD-2195), in the real app: beside that chat in all three layouts, never in its
// place when the desk is full, and found again after a restart. A project is one desk (DTD-2401), so a worker in a worktree of its own is on it
// too. The right column follows the tile in front.
// VI: Worker hiện trên bàn của chat đã giao việc cho nó (DTD-2195), trong app thật: cạnh chat đó ở cả ba bố cục, không bao giờ chiếm chỗ của
// VI: chat khi bàn đã đầy, và vẫn đúng chỗ sau khi mở lại app. Mỗi dự án là một bàn (DTD-2401), nên worker ở worktree riêng cũng nằm trên bàn đó.
// VI: Cột phải đi theo ô đang ở trước.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, claudeOnPath, deskOf, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, goToDesk, openMenu, openRight, readJson, tabRows, until } from './wait.mjs';

const LAYOUTS = ['Loose tiles', 'Joined', 'Tabs at the side'];
const LEAD = '50000000-0000-4000-8000-000000002195';
let work, bin, hosted;
const pane = () => work.pane;
const saved = async () => JSON.parse(await readFile(join(work.profile, 'orchestration.json'), 'utf8'));
const row = (name) => tabRows(pane(), 'agent-session', name).first();
const go = (name) => row(name).getByRole('button').first().click();
const tiles = () => pane().locator('[data-tile]:visible');
const front = () => pane().locator('[data-tile][data-front]:visible');
const layout = () => pane().evaluate(() => JSON.parse(localStorage.getItem('flowie.developer')));
const idOf = (name) => row(name).getAttribute('data-tab-row');
const tileIds = () => tiles().evaluateAll((all) => all.map((one) => one.dataset.tile).sort());
const shows = async (name) => (await tileIds()).includes(await idOf(name));
const size = (width, height) => work.app.evaluate(({ BaseWindow }, [width, height]) => BaseWindow.getAllWindows()[0].setContentSize(width, height), [width, height]);
async function choose(words) {
   await pane().locator('[data-title-bar]').getByRole('button', { name: /^Command palette/ }).click();
   await pane().getByRole('combobox', { name: 'Command palette' }).fill(words);
   await pane().keyboard.press('Enter');
}
const start = (name, coordinator = `chat:${LEAD}`) => callDaemon(work.profile, work.app, 'orch.person', 'worker.start', { task: 'hold for approval', name, worktree: 'new-child', parent: work.worktreeId }, coordinator);
const workerOf = async (name) => (await saved()).workers.find((one) => one.name === name);
// Another tile comes to the front by its key. VI: Một ô khác lên trước bằng phím.
async function another() {
   const before = await front().getAttribute('data-tile');
   for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) if ((await front().getAttribute('data-tile')) === before) await press(key);
   return (await front().getAttribute('data-tile')) !== before;
}
const press = (key) => pane().keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Alt+${key}`);
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane().waitForTimeout(600);
   await work.shot(`worker-desk-${name}`);
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-worker-desk-'));
   hosted = join(bin, 'gh.json');
   // Each worktree has a pull request of its own. VI: Mỗi worktree có một pull request riêng.
   await writeFile(hosted, JSON.stringify({ created: [['test/first-part', 7], ['main', 8]].map(([head, number]) => ({ number, head, base: 'release', title: head, draft: false })) }));
   work = await openWorkspaceApp({
      env: {
         ...(await claudeOnPath(bin)),
         FLOWIE_GH_PATH: join(APP, 'test', 'fixtures', 'fake-gh.mjs'),
         FLOWIE_GIT_HOSTING: 'github',
         FAKE_GH_STATE: hosted,
      },
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      projects: ['stock'],
      tabs: [{ contentType: 'agent-session', launchAgent: 'claude', chatId: LEAD, label: 'Lead', customLabel: 'Lead' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         await writeFile(join(repository, 'notes.txt'), 'as it was\n');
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
   for (const [index, name] of LAYOUTS.entries()) {
      await choose(`layout ${name}`);
      await go('first-part');
      await until(`${name}: beside the chat`, async () => (await shows('Lead')) && (await shows('first-part')));
      assert.equal(await tiles().count(), 2, name);
      assert.equal(await front().getAttribute('data-tile'), await idOf('first-part'));
      assert.equal(await pane().locator('[data-worktree-tab]').count(), 1, `${name}: no other desk was opened`);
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
   // From the chat, so they are the desk's own. VI: Mở từ chat, nên chúng là của chính bàn này.
   await go('Lead');
   for (const words of ['Git', 'Processes', 'New terminal']) {
      await openMenu(pane(), words);
      await pane().keyboard.press('Enter');
   }
   await until('six tiles', async () => (await tiles().count()) === 6);
   await start('third-part');
   // Under the chat: known as a worker. VI: Đã nằm dưới chat: app đã biết nó là worker.
   await pane().locator('[data-worker-row]', { hasText: 'third-part' }).waitFor();
   await go('third-part');
   await until('the third', () => shows('third-part'));
   assert.equal(await tiles().count(), 6);
   assert.ok(await shows('Lead'));
   await until('the worker that came last gave way', async () => !(await shows('second-part')));
   assert.equal((await workerOf('second-part')).status, 'running');
   assert.equal(await pane().locator(`[data-shelved="${await idOf('second-part')}"]:visible`).count(), 1);
});

test('the right column follows the tile in front, and what it asks about stays with its worktree', async () => {
   await goToDesk(pane(), 'Checkout');
   await go('first-part');
   const { worktreeId } = await workerOf('first-part');
   const folder = worktreeId.slice(worktreeId.indexOf('::') + 2);
   await writeFile(join(folder, 'part.md'), 'The first part\n');
   await writeFile(join(work.repository, 'own.md'), 'The desk\n');
   // The card of the workers that ask elsewhere lies over the head of the column. VI: Thẻ của các worker đang hỏi ở nơi khác nằm đè lên đầu cột.
   const card = pane().locator('[data-reply-card]');
   const hidden = () => until('no card', async () => !(await card.count()) || void (await card.getByRole('button', { name: 'Hide card' }).click({ timeout: 2_000 }).catch(() => {})));
   await hidden();
   await openRight(pane());
   const right = pane().locator('[data-right-sidebar]');
   const where = right.locator('[data-column-where] [data-where]');
   const message = right.locator('textarea');
   const at = async (name) => (await go(name), await hidden(), await until(`the column at ${name}`, async () => (await right.getByText(name === 'Lead' ? 'own.md' : 'part.md').count()) === 1 && (await where.getAttribute('data-where')) === (name === 'Lead' ? work.worktreeId : worktreeId)));
   await at('first-part');
   assert.equal(await where.getAttribute('data-where'), worktreeId);
   assert.equal(await where.innerText(), 'test/first-part');
   // What is typed is kept for each. VI: Chữ đang gõ được giữ riêng cho từng worktree.
   await message.fill('Add the first part');
   await at('Lead');
   assert.equal(await message.inputValue(), '');
   await message.fill('Half a message');
   await at('first-part');
   assert.equal(await message.inputValue(), 'Add the first part');
   await shot('column');
   // A commit goes to the worktree it was pressed in, wherever the person goes next. VI: Commit vào đúng worktree lúc bấm, dù người dùng đi đâu ngay sau đó.
   const last = (cwd) => execFileSync('git', ['log', '-1', '--format=%s'], { cwd, encoding: 'utf8' }).trim();
   await right.getByRole('button', { name: 'Commit all' }).click();
   await at('Lead');
   await until('the commit', async () => last(folder) === 'Add the first part');
   assert.equal(last(work.repository), 'first');
   assert.equal(await message.inputValue(), 'Half a message');
   await go('first-part');
   await until('its box is empty', async () => (await where.getAttribute('data-where')) === worktreeId && (await message.inputValue()) === '');
   // A question that is open names its worktree, and stays with it while another tile comes to the front.
   // VI: Câu hỏi đang mở ghi tên worktree của nó, và ở lại với worktree đó khi ô khác lên trước.
   await right.getByRole('button', { name: /^Undo the commit/ }).click();
   const asks = right.locator('[data-undo]');
   assert.equal(await asks.locator('[data-where]').getAttribute('data-where'), worktreeId);
   await shot('asks');
   assert.ok(await another());
   assert.equal(await where.getAttribute('data-where'), worktreeId, 'the column waits for the answer');
   await asks.getByRole('button', { name: 'Undo', exact: true }).click();
   await until('undone there', async () => last(folder) === 'first');
   await until('and then the column follows', async () => (await where.getAttribute('data-where')) === work.worktreeId);
   assert.equal(await message.inputValue(), 'Half a message');
   // So does a push, though the person has left before it ends. VI: Push cũng vậy, dù người dùng đã rời đi trước khi nó xong.
   const remote = join(work.folder, 'remote.git');
   execFileSync('git', ['init', '-q', '--bare', remote]);
   work.git('remote', 'add', 'origin', remote);
   await at('first-part');
   await right.getByRole('button', { name: 'Publish branch' }).click();
   await at('Lead');
   const pushed = () => execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], { cwd: remote, encoding: 'utf8' }).trim();
   await until('the push', async () => !!pushed());
   assert.equal(pushed(), 'test/first-part');
   // A merge cannot be taken back, so only the pull request asked about is merged. VI: Merge thì không lấy lại được, nên chỉ pull request được hỏi mới bị merge.
   await right.getByRole('button', { name: 'Checks' }).click();
   await right.getByRole('button', { name: 'Refresh' }).click();
   await right.getByText('#8').first().waitFor();
   await go('first-part');
   await right.getByText('#7').first().waitFor();
   await right.getByRole('button', { name: 'Merge…' }).click();
   const merge = pane().getByRole('dialog').filter({ hasText: 'Merge #7?' });
   assert.equal(await merge.locator('[data-where]').getAttribute('data-where'), worktreeId);
   await merge.getByRole('radio', { name: 'Squash into one commit' }).waitFor();
   assert.equal(await another(), false, 'its dialog keeps the keys from the tiles');
   await merge.getByRole('button', { name: 'Merge', exact: true }).click();
   await until('merged', async () => (await readJson(hosted))?.merged);
   assert.equal((await readJson(hosted)).merged[2], '7');
   await right.getByRole('button', { name: 'Source Control' }).click();
   // The keys follow too: Git opened from the worker is that of its worktree, on the desk in sight.
   // VI: Phím tắt cũng đi theo: Git mở từ worker là của worktree nó, ngay trên bàn đang xem.
   await at('first-part');
   await right.getByRole('button', { name: /^Hide right sidebar/ }).click();
   await press('g');
   await until('Git of the worker', async () => (await front().getAttribute('data-tab-kind')) === 'git');
   assert.equal(await tabRows(pane(), 'git').locator('[data-branch]').getAttribute('data-branch'), 'test/first-part');
   assert.ok(await pane().locator('[data-worktree-tab]').count() === 1, 'no other desk was opened');
   await tabRows(pane(), 'git', 'first-part').first().hover();
   await tabRows(pane(), 'git', 'first-part').first().getByRole('button', { name: /^Close/ }).click();
});

// Only a worker of another project has a desk to go to: one of the same project is on it already.
// VI: Chỉ worker của dự án khác mới có bàn để về: worker cùng dự án thì đã ở trên bàn đó.
test('a worker in another project comes beside the chat, says where it works, and goes to the desk of its project on request', async () => {
   const stock = deskOf(work.worktreeId, 'stock');
   await goToDesk(pane(), 'Checkout');
   await callDaemon(work.profile, work.app, 'orch.person', 'worker.start', { task: 'hold for approval', name: 'far-part', worktree: stock }, `chat:${LEAD}`);
   await pane().locator('[data-worker-row]', { hasText: 'far-part' }).waitFor();
   await go('far-part');
   await until('beside the chat', async () => (await shows('Lead')) && (await shows('far-part')));
   assert.equal(await front().locator('[data-works-in]').getAttribute('data-works-in'), stock);
   assert.match(await front().locator('[data-works-in]').getAttribute('title'), /^Works in the worktree stock\nBranch ./);
   await front().locator('[data-chat-input]').fill('Half a thought');
   // Pressed until the desk is there: the button goes with the first press. VI: Bấm tới khi có bàn đó: nút mất ngay sau cú bấm đầu.
   await until('the desk of its project', async () => (await pane().locator('[data-worktree-tab]').count()) === 2 || void (await front().getByRole('button', { name: 'Open its own desk' }).click({ timeout: 2_000 }).catch(() => {})));
   await until('it is alone there', async () => (await tiles().count()) === 1 && (await shows('far-part')));
   assert.equal(await front().locator('[data-chat-input]').inputValue(), 'Half a thought');
   assert.equal(await front().locator('[data-works-in]').count(), 0);
   assert.equal((await workerOf('far-part')).status, 'running');
   await goToDesk(pane(), 'Checkout');
   await until('back at the chat', () => shows('Lead'));
   assert.equal(await shows('far-part'), false);
   await go('far-part');
   await until('at the desk of its project again', async () => (await tiles().count()) === 1 && (await shows('far-part')));
   await work.reopen();
   pane().setDefaultTimeout(20_000);
   await until('there after a restart too', async () => (await tiles().count()) === 1 && (await shows('far-part')));
   // By its line: the card of the worker that waits may lie over the buttons of the tile. VI: Bằng dòng của nó: thẻ của worker đang chờ có thể che các nút của ô.
   await row('far-part').hover();
   await row('far-part').getByRole('button', { name: /^Close/ }).click();
   // An emptied desk stays while it is in sight. VI: Bàn đã trống vẫn ở lại khi còn đang xem.
   await goToDesk(pane(), 'Checkout');
   await until('its desk is gone', async () => (await pane().locator('[data-worktree-tab]').count()) === 1);
});

test('in each layout a file, Git and a terminal opened from a worker are its own, and the desk outlives a restart', async () => {
   const notes = (folder) => readFile(join(folder, 'notes.txt'), 'utf8');
   for (const [index, name] of LAYOUTS.entries()) {
      const worker = `layout-${index}`;
      await choose(`layout ${name}`);
      await goToDesk(pane(), 'Checkout');
      await start(worker);
      // Under the chat, and not only there: which chat gave the work is read a moment after the tab.
      // VI: Đã nằm dưới chat, chứ không chỉ mới hiện: chat nào giao việc được đọc sau khi có tab một chút.
      await pane().locator('[data-worker-row]', { hasText: worker }).waitFor();
      await go(worker);
      await until(`${name}: beside the chat`, async () => (await shows('Lead')) && (await shows(worker)));
      const { worktreeId } = await workerOf(worker);
      const folder = worktreeId.slice(worktreeId.indexOf('::') + 2);
      const opened = async (kind) => {
         await until(`${name}: its ${kind}`, async () => (await front().getAttribute('data-tab-kind')) === kind);
         assert.equal(await pane().locator('[data-tab-row][data-row-on] [data-branch]').getAttribute('data-branch'), `test/${worker}`);
         assert.ok(await shows('Lead'));
      };
      await openMenu(pane(), 'notes.txt');
      await pane().locator('[data-launcher]').getByText('notes.txt').first().waitFor();
      await pane().keyboard.press('Enter');
      await opened('file');
      await front().getByText('as it was').dblclick();
      const box = front().getByRole('textbox', { name: 'notes.txt' });
      await box.fill(`changed by ${worker}\n`);
      await box.press('Control+s');
      await until(`${name}: saved`, async () => (await notes(folder)).trim() === `changed by ${worker}`);
      assert.equal((await notes(work.repository)).trim(), 'as it was');
      await go(worker);
      await press('g');
      await opened('git');
      await go(worker);
      await press('t');
      await opened('terminal');
      // At its corner: the card of the worker that waits may lie over the middle. VI: Bấm ở góc: thẻ của worker đang chờ có thể che phần giữa.
      await front().locator('.xterm-screen').click({ position: { x: 20, y: 20 } });
      await pane().keyboard.type('echo made > made.txt');
      await pane().keyboard.press('Enter');
      await until(`${name}: made there`, () => existsSync(join(folder, 'made.txt')));
      assert.ok(!existsSync(join(work.repository, 'made.txt')));
      await shot(`all-${index}`);
      const main = await tileIds();
      const { shownOn } = await layout();
      await work.reopen();
      pane().setDefaultTimeout(20_000);
      await until(`${name}: the desk as it was`, async () => (await tileIds()).join() === main.join());
      assert.deepEqual((await layout()).shownOn, shownOn);
      assert.equal((await workerOf(worker)).status, 'running');
   }
   await choose('layout Loose tiles');
});

test('its place comes back after a restart, and closing the chat moves nothing', async () => {
   await goToDesk(pane(), 'Checkout');
   await go('first-part');
   await until('beside the chat', () => shows('first-part'));
   const [first, second] = await Promise.all(['first-part', 'second-part'].map(idOf));
   const before = await layout();
   assert.deepEqual([first, second].map((id) => before.shownOn[id]), [work.worktreeId, work.worktreeId]);
   await work.reopen();
   pane().setDefaultTimeout(20_000);
   await until('the desk as it was', async () => (await shows('Lead')) && (await shows('first-part')));
   assert.deepEqual((await layout()).shownOn, before.shownOn);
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

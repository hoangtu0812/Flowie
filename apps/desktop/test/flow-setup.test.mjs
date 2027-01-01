// Setting up a flow in the real app (DTD-2282), by the click path from the Flow tile: a step is dragged from the row onto a line, moved,
// joined by its dot, undone, removed with the keyboard; the trial stops at the deploy; an agent's proposal shows what differs and is
// saved only after the person took it over and pressed Save; the next task uses what was saved.
// VI: Thiết lập một quy trình trong app thật (DTD-2282), theo đường bấm từ ô Quy trình: kéo một bước từ hàng trên thả lên dây, di chuyển, nối
// VI: bằng chấm, hoàn tác, xoá bằng bàn phím; chạy thử dừng ở deploy; đề xuất của agent hiện phần khác biệt và chỉ được lưu sau khi người
// VI: dùng áp dụng rồi bấm Lưu; task kế tiếp dùng bản đã lưu.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, openBranches, openMenu, showTab, tabRows, until, zoomTile } from './wait.mjs';

let work, bin, answer, place;
const tile = () => work.pane.locator('[data-flow]:visible');
const board = () => tile().locator('[data-flow-board]');
const step = (id) => board().locator(`[data-board-step="${id}"]`);
const button = (name) => tile().getByRole('button', { name, exact: true });
const lines = async () => (await board().locator('[data-board-line]').evaluateAll((all) => all.map((one) => one.dataset.boardLine))).sort();
const steps = async () => board().locator('[data-board-step]').evaluateAll((all) => all.map((one) => one.dataset.boardStep));
const stored = () => callDaemon(work.profile, work.app, 'flow.saved', place, 'en');
const middle = async (locator) => {
   const { x, y, width, height } = await locator.boundingBox();
   return [x + width / 2, y + height / 2];
};
const drag = async (from, to, { hold = false } = {}) => {
   const { mouse } = work.pane;
   await mouse.move(...from);
   await mouse.down();
   await mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
   await mouse.move(...to, { steps: 6 });
   if (!hold) await mouse.up();
};
const shots = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'vi'], ['dark', 'vi'], ['light', 'en']]) {
      await work.theme(scheme, lang);
      await work.pane.waitForTimeout(500);
      await work.shot(`flow-setup-${name}-${scheme}-${lang}`);
   }
   await work.theme('light');
   await work.pane.waitForTimeout(300);
};
const pick = async (label, option) => {
   await tile().getByRole('button', { name: new RegExp(`^${label}: `) }).click();
   await tile().getByRole('option', { name: option }).click();
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-setup-'));
   answer = join(bin, 'answer.json');
   work = await openWorkspaceApp({
      teamRoom: true,
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_ANSWER: answer },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'AGENTS.md'), '# Rules\nRun the tests before a review.\n');
         await mkdir(join(repository, '.github', 'workflows'), { recursive: true });
         await writeFile(join(repository, '.github', 'workflows', 'ci.yml'), 'on: push\n');
         await writeFile(join(repository, '.env'), 'SECRET=never-sent\n');
         await writeFile(join(repository, '.gitignore'), '.env\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         git('worktree', 'add', '-q', '-b', 'fix/stock', join(repository, '..', 'stock'));
      },
      // A second worktree of the project, made by Flowie. VI: Worktree thứ hai của dự án, do Flowie tạo.
      seed: async (profile, worktreeId) => {
         const file = join(profile, 'ai-workspace.json');
         const saved = JSON.parse(await readFile(file, 'utf8'));
         const other = worktreeId.replace(/checkout$/, 'stock');
         saved.worktreeMeta = { [other]: { flowieCreatedAt: 1 } };
         await writeFile(file, JSON.stringify(saved));
      },
   });
   work.pane.setDefaultTimeout(20_000);
});
after(async () => {
   await writeFile(answer, '{}').catch(() => {});
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a step is dragged onto a line, moved, joined and taken back', async () => {
   const { pane } = work;
   await openMenu(pane, 'Team');
   await pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   await button('Set up the team and the flows').click();
   await tile().locator('[data-flow-tab]', { hasText: 'Full' }).click();
   await step('dep').waitFor();
   place = work.worktreeId;
   assert.equal(await tile().locator('[data-flow-tab][aria-pressed=true]').innerText(), 'Full');
   assert.deepEqual(await steps(), ['in', 'ba', 'g1', 'c1', 'c2', 'rc', 'rs', 'g2', 'dep']);
   assert.equal(await button('Save').isDisabled(), true);
   // In Vietnamese the tile, the list at the left and the flows that come with the app all are. VI: Ở tiếng Việt thì ô, danh sách bên trái và các quy trình có sẵn đều là tiếng Việt.
   await work.theme('light', 'vi');
   await tile().locator('[data-flow-tab]').getByText('Đầy đủ', { exact: true }).waitFor();
   assert.equal(await tile().locator('[data-flow-tab]').nth(1).innerText(), 'Đường ngắn');
   assert.equal(await step('g1').getAttribute('title'), 'Duyệt yêu cầu');
   assert.equal(await button('Lưu').isDisabled(), true, 'a change of language is no change to save');
   await tabRows(pane).filter({ hasText: 'Đội' }).first().waitFor();
   assert.equal(await tabRows(pane).filter({ hasText: 'Team' }).count(), 0);
   assert.equal(await tile().getByRole('button', { name: 'Về phòng chat' }).locator('svg').isVisible(), true);
   await work.theme('light');
   await tile().locator('[data-flow-tab]').getByText('Full', { exact: true }).waitFor();
   await shots('board');

   // Dropped on the plus of the line from c1 to rc. VI: Thả lên dấu cộng của dây từ c1 tới rc.
   const plus = board().locator('[data-insert="c1-rc"]');
   await drag(await middle(tile().locator('[data-new-step="test"]')), await middle(plus), { hold: true });
   await pane.locator('[data-flow-ghost].in').waitFor();
   assert.match(await plus.getAttribute('class'), /over/);
   await pane.mouse.up();
   await step('test1').waitFor();
   const after = await lines();
   assert.ok(after.includes('c1-test1') && after.includes('test1-rc') && after.includes('test1-c1') && !after.includes('c1-rc'), after.join());
   assert.equal(await step('test1').getAttribute('aria-pressed'), 'true');
   await shots('step');

   // Moved by hand; one Undo brings it back, Redo repeats it. VI: Dời bằng tay; một lần Hoàn tác đưa nó về, Làm lại thì lặp lại.
   const at = async () => step('test1').evaluate((node) => [node.parentElement.style.left, node.parentElement.style.top].map(parseFloat));
   const before = await at();
   const from = await middle(step('test1'));
   await drag(from, [from[0] + 20, from[1] + 90]);
   const moved = await at();
   assert.ok(moved[1] > before[1] + 60 && moved[1] % 10 === 0, `${before} -> ${moved}`);
   await button('Undo (Ctrl+Z)').click();
   assert.deepEqual(await at(), before);
   await button('Redo (Ctrl+Shift+Z)').click();
   assert.deepEqual(await at(), moved);

   // The dot at its right, pulled back to an earlier step, makes the line that sends work back. VI: Chấm bên phải kéo về bước trước tạo dây trả việc.
   await button('Fit it all').click();
   await drag(await middle(board().locator('[data-port="g2"]')), await middle(step('ba')));
   await board().locator('[data-line-label="g2-ba"]').getByText('Not good enough · 3 rounds at most').waitFor();
   await pick('Rounds', /^2 rounds/);
   await board().locator('[data-line-label="g2-ba"]').getByText('2 rounds at most').waitFor();
   await shots('line');
   // Escape gives a drag up, and nothing is written. VI: Escape bỏ việc kéo, và không gì được ghi.
   const known = await lines();
   await drag(await middle(board().locator('[data-port="in"]')), await middle(step('dep')), { hold: true });
   await pane.keyboard.press('Escape');
   await pane.mouse.up();
   assert.deepEqual(await lines(), known);
   // A drag that ends leaves presses unheard until its timer has run; this one runs after it. VI: Kéo vừa dứt thì cú bấm chưa được nhận cho tới khi bộ hẹn giờ của nó chạy; bộ hẹn giờ này chạy sau nó.
   await pane.evaluate(() => new Promise((done) => setTimeout(done)));

   // By keyboard: chosen, moved, removed, and all of it undone. VI: Bằng bàn phím: chọn, dời, xoá, rồi hoàn tác hết.
   await step('test1').focus();
   await pane.keyboard.press('ArrowRight');
   await pane.keyboard.press('ArrowRight');
   assert.equal((await at())[0], moved[0] + 20);
   await pane.keyboard.press('Enter');
   await pane.keyboard.press('Delete');
   await step('test1').waitFor({ state: 'detached' });
   assert.ok((await lines()).includes('c1-rc'), 'what stood round it is joined again');
   for (let count = 0; count < 3; count += 1) await pane.keyboard.press('Control+z');
   assert.ok(!(await lines()).includes('g2-ba') || (await steps()).includes('test1'));
   while (!(await button('Undo (Ctrl+Z)').isDisabled())) await button('Undo (Ctrl+Z)').click();
   assert.deepEqual(await steps(), ['in', 'ba', 'g1', 'c1', 'c2', 'rc', 'rs', 'g2', 'dep']);
   assert.equal(await button('Save').isDisabled(), true, 'back to what is saved');
});

test('a step is set up by pickers with icons, zoom and tidy work, and what cannot run is refused with the reason', async () => {
   const { pane } = work;
   await step('c1').click();
   await tile().getByLabel('Name of the step').fill('Build it');
   await step('c1').getByText('Build it').waitFor();
   await pick('Model', /Opus/);
   await pick('Access', /^Ask first/);
   await tile().getByRole('button', { name: /^Icon: / }).click();
   assert.equal(await tile().getByRole('option').count(), 24);
   assert.equal(await tile().getByRole('option').locator('svg').count(), 24);
   await shots('icons');
   await tile().getByRole('option', { name: 'bug', exact: true }).click();
   await tile().getByRole('switch', { name: 'Wait for my approval before it starts' }).click();
   await step('c1').locator('xpath=..').locator('[data-holds]').waitFor();
   const zoom = () => board().locator('[data-zoom]').innerText();
   const before = await zoom();
   await button('Zoom in').click();
   assert.notEqual(await zoom(), before);
   await button('Tidy up').click();

   // The deploy of the short flow has no gate before it, so its switch cannot be turned off. VI: Deploy của đường ngắn không có chốt đứng trước, nên không tắt được công tắc của nó.
   await tile().locator('[data-flow-tab]', { hasText: 'Short' }).click();
   await step('dep').click();
   const hold = tile().getByRole('switch', { name: 'Wait for my approval before it starts' });
   assert.deepEqual([await hold.isDisabled(), await hold.getAttribute('aria-checked')], [true, 'true']);

   await button('Try it out').click();
   await tile().locator('[data-flow-trial="ask"]').getByText('Deploy: waits for you').waitFor();
   assert.equal(await step('dep').getAttribute('data-state'), 'ask');
   await pane.waitForTimeout(1200);
   assert.equal(await step('dep').getAttribute('data-state'), 'ask', 'it stays there until the person presses');
   await shots('trial');
   await button('Approve').click();
   await tile().locator('[data-flow-trial="end"]').waitFor();
   await button('Go on editing').click();

   await button('New flow').click();
   await tile().getByText('The board is empty.').waitFor();
   await shots('empty');
   await button('Save').click();
   await tile().getByRole('alert').getByText('“New flow” was not saved: The flow has no step.').waitFor();
   assert.equal((await stored()).rev, 0, 'nothing was written');
   // Built from empty: a press adds, a press on the dot asks what comes next. VI: Dựng từ trống: bấm để thêm, bấm vào chấm thì hỏi bước kế tiếp.
   await tile().locator('[data-new-step="code"]').click();
   await step('code1').waitFor();
   await pane.mouse.click(...(await middle(board().locator('[data-port="code1"]'))));
   await tile().getByRole('menuitem', { name: /^Deploy/ }).click();
   await until('the two are joined', async () => (await lines()).join() === 'code1-dep1');
   await tile().locator('[data-flow-board]').click({ position: { x: 20, y: 20 } });
   await tile().getByLabel('Name of the flow').fill('Quick');
   await button('Make it the default').click();
   await button('Save').click();
   await tile().locator('[data-flow-saved]').waitFor();
   const { flows, rev } = await stored();
   assert.deepEqual([rev, flows.map(({ name, main }) => [name, !!main])], [1, [['Full', false], ['Short', false], ['Small job', false], ['Quick', true]]]);
   const c1 = flows[0].steps.find(({ id }) => id === 'c1');
   assert.deepEqual([c1.name, c1.access, c1.icon, c1.hold], ['Build it', 'ask', 'bug', true]);
});

test('an agent only proposes: the person sees what differs, applies it, and saves it; one that drops a gate is refused', async () => {
   const { pane } = work;
   await tile().locator('[data-flow-tab]', { hasText: 'Full' }).click();
   await tile().getByRole('button', { name: 'Ask an agent' }).click();
   await shots('ask');
   const { flows: [full] } = await stored();
   const say = async (words) => {
      await tile().getByLabel('Describe the flow').fill(words);
      await pane.keyboard.press('Enter');
   };
   const give = (next, more = {}) => writeFile(answer, JSON.stringify({ text: 'I propose this:', list: ['Tests run before the review'], new: false, flow: next, ...more }));

   // It tries to take the gate of the deploy away. VI: Nó thử bỏ chốt của deploy.
   await give({ ...full, steps: full.steps.filter(({ id }) => id !== 'g2'), links: [...full.links.filter(({ a, b }) => a !== 'g2' && b !== 'g2'), { a: 'rc', b: 'dep', kind: 'ok' }, { a: 'rs', b: 'dep', kind: 'ok' }] });
   await say('Ship faster');
   await tile().getByRole('alert').getByText('it takes away your approval at “Approve the deploy”').waitFor();
   assert.equal(await tile().locator('[data-flow-offer]').count(), 0);
   const asked = JSON.parse(readFileSync(`${answer}.asked`, 'utf8'));
   assert.deepEqual(asked.argv.slice(3, 5), ['--tools', ''], 'the agent has no tool');
   assert.ok(!asked.cwd.includes(work.repository ?? 'no-such-folder'), 'and does not stand in the project');

   // From the guides, with a step that asks for more than it may have. VI: Theo hướng dẫn, với một bước xin nhiều quyền hơn mức được có.
   const next = {
      ...full,
      steps: [...full.steps.map((one) => (one.id === 'rc' ? { ...one, access: 'full', what: 'Read twice.' } : one)), { id: 'lint', kind: 'cmd', name: 'Lint and test', agent: 'claude', tier: 'cheap', access: 'ask', what: 'Run the tests.', src: 'AGENTS.md, line 2' }],
      links: [...full.links.filter(({ id }) => id !== 'c1-rc'), { a: 'c1', b: 'lint', kind: 'ok' }, { a: 'lint', b: 'rc', kind: 'ok' }],
   };
   await rm(answer);
   await tile().locator('[data-from-guides]').click();
   await button('Stop the agent').waitFor();
   await shots('building');
   await give(next);
   const offer = tile().locator('[data-flow-offer]');
   await offer.getByText('1 new, 1 changed, other lines').waitFor();
   const question = JSON.parse(readFileSync(`${answer}.asked`, 'utf8')).diff;
   assert.ok(question.includes('=== AGENTS.md') && question.includes('=== .github/workflows/ci.yml') && !question.includes('never-sent'));
   await tile().locator('[data-held-back]').getByText('The access of “Code review” stays as it was.').waitFor();
   assert.match(await step('lint').locator('xpath=..').getAttribute('class'), /new/);
   await offer.getByRole('button', { name: 'See what differs' }).click();
   const differences = tile().locator('[data-differences]');
   await differences.locator('[data-difference=new]').getByText('Taken from AGENTS.md, line 2').waitFor();
   await differences.locator('[data-difference=changed]').getByText('Read twice.').waitFor();
   await shots('offer');
   assert.equal(await button('Save').isDisabled(), true, 'a proposal cannot be saved as it is');
   assert.equal((await stored()).rev, 1);

   await offer.getByRole('button', { name: 'Apply' }).click();
   await offer.waitFor({ state: 'detached' });
   await step('lint').click();
   await tile().locator('[data-source]').getByText('Taken from AGENTS.md, line 2').waitFor();
   assert.equal((await stored()).rev, 1, 'applied is not saved');
   await button('Save').click();
   await tile().locator('[data-flow-saved]').waitFor();
   const { flows, rev } = await stored();
   assert.equal(rev, 2);
   assert.equal(flows[0].steps.find(({ id }) => id === 'rc').access, 'read');

   // Stopped: no answer, and the board stays. VI: Bị dừng: không có câu trả lời, và bảng vẽ giữ nguyên.
   await rm(answer);
   await tile().getByRole('button', { name: 'Ask an agent' }).click();
   await say('Something else');
   await button('Stop the agent').click();
   await tile().getByText('The agent was stopped.').waitFor();
   assert.equal(existsSync(answer), false);
});

test('the next task uses what was saved, and less motion stops the lines', async () => {
   const { pane } = work;
   const flows = tile().getByRole('button', { name: 'Back to the room' });
   await flows.click();
   await tile().getByRole('button', { name: 'Give a task' }).first().click();
   const dialog = pane.locator('[data-give-task]');
   await until('the saved flows', async () => (await dialog.getByRole('radiogroup').first().getByRole('radio').count()) === 4);
   assert.equal(await dialog.getByRole('radio', { name: /^Quick/ }).getAttribute('aria-checked'), 'true', 'the default is chosen');
   await shots('give');
   await dialog.getByRole('button', { name: 'Edit the flows of this project' }).click();
   await board().waitFor();
   await tile().locator('[data-flow-tab]', { hasText: 'Full' }).click();
   await button('Try it out').click();
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await until('nothing moves', () => tile().evaluate((node) => node.getAnimations({ subtree: true }).every((one) => one.effect.getTiming().iterations !== Infinity)));
   await tile().locator('[data-flow-trial="ask"]').waitFor();
   await pane.emulateMedia({ reducedMotion: null });
   await button('Stop').click();
});

// A project has one room and one board (DTD-2400), whichever branch it is asked from. VI: Một dự án có một phòng và một bảng vẽ (DTD-2400), dù gọi từ nhánh nào.
test('what was drawn while on a branch that is gone since is still there and is saved', async () => {
   const { pane } = work;
   await openBranches(pane, 'Checkout');
   await pane.getByRole('button', { name: 'New chat on fix/stock' }).click();
   await pane.locator('[data-tile][data-front]:visible [data-chat-input]').waitFor();
   await openMenu(pane, 'Team');
   await pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   await until('the room comes to the front', async () => (await pane.locator('[data-tile][data-front]:visible').getAttribute('data-tab-kind')) === 'flow');
   assert.equal(await tabRows(pane, 'flow').count(), 1, 'the one room of the project');
   await zoomTile(tile());
   if (await button('Set up the team and the flows').count()) await button('Set up the team and the flows').click();
   await tile().locator('[data-flow-tab]', { hasText: 'Short' }).click();
   await tile().getByRole('button', { name: 'Details' }).click();
   await tile().getByLabel('Name of the flow').fill('Dropped');
   await button('Discard').click();
   await tile().locator('[data-flow-tab]', { hasText: 'Dropped' }).waitFor({ state: 'detached' });
   await tile().getByLabel('Name of the flow').fill('Drawn in stock');
   const { rev } = await stored();
   work.git('worktree', 'remove', '--force', join(work.repository, '..', 'stock'));
   // The room goes to the shelf and comes back. VI: Phòng vào khay rồi trở lại.
   await tabRows(pane, 'agent-session', 'fix/stock').first().locator('[data-row-open]').click();
   // On its way there only a still picture of it is drawn, with the same words, for a third of a second. VI: Trên đường vào khay chỉ có hình tĩnh của nó, cùng những chữ đó, trong một phần ba giây.
   await until('it is on the shelf', async () => (await pane.locator('[data-ghost]').count()) === 0);
   await showTab(pane, 'flow');
   await tile().locator('[data-flow-tab]', { hasText: 'Drawn in stock' }).waitFor();
   await button('Save').click();
   await until('it is saved', async () => (await stored()).rev === rev + 1);
   assert.ok((await stored()).flows.some(({ name }) => name === 'Drawn in stock'));
});

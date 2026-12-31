// "Follow the step at work" in the real app (DTD-2282): the session beside the Flow tile goes with the step at work, in the one tile the
// flow opened; a press on a step pins it. That tile is left alone while the pointer or the focus is in it, while it holds words that were
// not sent, and while its session waits for the person.
// VI: "Theo bước đang chạy" trong app thật (DTD-2282): phiên cạnh ô Quy trình đi theo bước đang làm, trong đúng một ô mà quy trình đã mở;
// VI: bấm vào một bước là ghim nó. Ô đó được để yên khi con trỏ hay tiêu điểm ở trong, khi còn chữ chưa gửi, và khi phiên của nó đang chờ người dùng.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, openMenu, until } from './wait.mjs';

let work, bin, hold;
const passed = [];
const NAMES = ['One', 'Two', 'Three', 'Four', 'Asks', 'Six'];
const flow = () => work.pane.locator('[data-flow]:visible');
const step = (index) => flow().locator(`[data-step="s${index}"]`);
const follow = () => flow().locator('[data-follow]');
const pressed = async () => (await follow().getAttribute('aria-pressed')) === 'true';
const input = () => work.pane.locator('[data-tile]:visible [data-chat-input]').last();
const tiles = () => work.pane.locator('[data-tile]:visible').evaluateAll((all) => all.map((one) => one.dataset.tile));
const parts = () => work.pane.locator('[data-tile]:visible [data-chat]').evaluateAll((all) => all.map((one) => /Do the part (s\d)/.exec(one.textContent)?.[1]).filter(Boolean));
const beside = (index) => until(`only the session of s${index} beside`, async () => (await parts()).join() === `s${index}`, 60_000);
// Lets the steps up to this one be done, and waits for the next to work. VI: Cho các bước tới bước này xong, rồi chờ bước kế tiếp làm việc.
const pass = async (index) => {
   passed.push(NAMES[index - 1]);
   await writeFile(hold, passed.join('\n'));
   await until(`s${index + 1} works`, async () => ['run', 'ask'].includes(await step(index + 1).getAttribute('data-state')), 60_000);
};
// Longer than the tile takes to look again, twice over. VI: Lâu hơn hai lần thời gian ô xem lại.
const stays = async (index) => {
   await work.pane.waitForTimeout(2600);
   assert.deepEqual(await parts(), [`s${index}`]);
};
const away = () => work.pane.mouse.move(2, 2);

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-follow-'));
   hold = join(bin, 'hold');
   await writeFile(hold, '');
   work = await openWorkspaceApp({
      teamRoom: true,
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_HOLD: hold, FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   work.pane.setDefaultTimeout(20_000);
   const steps = NAMES.map((name, index) => ({ id: `s${index + 1}`, kind: 'own', name, agent: 'claude', tier: 'cheap', access: 'ask', what: 'Do it.', icon: 'spark' }));
   const links = steps.slice(1).map(({ id }, index) => ({ a: `s${index + 1}`, b: id, kind: 'ok' }));
   await callDaemon(work.profile, work.app, 'flow.save', work.worktreeId, [{ name: 'Row', use: 'Tests', main: true, steps, links }], 0);
});
after(async () => {
   await rm(hold, { force: true }).catch(() => {});
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('the session beside goes with the step at work, in the tile the flow opened and in no other', async () => {
   const { pane } = work;
   await openMenu(pane, 'Claude');
   await pane.locator('[data-launcher]').getByRole('option', { name: /^New Claude.* agent$/ }).click();
   await input().waitFor();
   const [mine] = await tiles();
   await openMenu(pane, 'Team');
   await pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   await flow().getByRole('button', { name: 'Give a task' }).last().click();
   const dialog = pane.locator('[data-give-task]');
   await dialog.getByRole('radio', { name: /^Row/ }).waitFor();
   await dialog.getByLabel('Task').fill('Walk the row');
   await dialog.getByRole('button', { name: 'Give', exact: true }).click();
   await flow().getByRole('button', { name: 'Chart', exact: true }).click();
   await until('s1 works', async () => (await step(1).getAttribute('data-state')) === 'run', 60_000);
   assert.equal(await pressed(), false, 'nobody asked for it yet');
   assert.deepEqual(await parts(), []);
   await follow().click();
   await away();
   await beside(1);
   assert.equal(await pressed(), true);
   const before = await tiles();
   assert.equal(before.length, 3);
   if (process.env.FLOWIE_SHOTS) for (const scheme of ['light', 'dark']) {
      await work.theme(scheme, 'vi');
      await pane.waitForTimeout(500);
      await work.shot(`flow-follow-${scheme}-vi`);
   }
   await work.theme('light');
   await away();
   await pass(1);
   await beside(2);
   const now = await tiles();
   assert.equal(now.length, 3, 'the old session went to the shelf, it was not left beside');
   assert.ok(now.includes(mine), 'the chat of the person stands where it stood');
   assert.deepEqual(now.filter((id) => !before.includes(id)).length, 1);

   // A step pressed is pinned, and the button is there to follow again. VI: Bấm một bước là ghim, và nút vẫn đó để theo lại.
   await step(2).click();
   await until('following ended', async () => !(await pressed()));
   await away();
   await pass(2);
   await stays(2);
   await follow().click();
   await away();
   await beside(3);
});

test('the tile stays as it is while the person is in it, has words there, or is asked there', async () => {
   const { pane } = work;
   const chat = pane.locator('[data-tile]:visible', { has: pane.locator('[data-chat]', { hasText: 'Do the part s3' }) });
   // The pointer in it. VI: Con trỏ ở trong nó.
   await chat.hover();
   await pass(3);
   await stays(3);
   // Words not sent, with pointer and focus elsewhere. VI: Có chữ chưa gửi, còn con trỏ và tiêu điểm ở nơi khác.
   await chat.locator('[data-chat-input]').click();
   await pane.keyboard.type('And then');
   await away();
   await stays(3);
   await follow().focus();
   await stays(3);
   await chat.locator('[data-chat-input]').click();
   // The focus alone. VI: Chỉ riêng tiêu điểm.
   await pane.keyboard.press('ControlOrMeta+a');
   await pane.keyboard.press('Delete');
   await away();
   await stays(3);
   await follow().focus();
   await beside(4);

   // Its step is done and the next one works, but the session still asks the person: it stays until they answered.
   // VI: Bước của nó đã xong và bước sau đang làm, nhưng phiên vẫn hỏi người dùng: nó ở lại tới khi họ trả lời.
   await pass(4);
   await beside(5);
   await pass(5);
   const allow = pane.locator('[data-tile]:visible', { has: pane.locator('[data-chat]', { hasText: 'Do the part s5' }) }).getByRole('button', { name: /^(Allow|Allow once|Yes)/ }).first();
   await allow.waitFor();
   await follow().focus();
   await stays(5);
   assert.equal(await pressed(), true, 'it still follows');
   await allow.click();
   await away();
   await follow().focus();
   await beside(6);
});

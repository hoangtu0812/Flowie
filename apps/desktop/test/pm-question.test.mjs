// The question of a bot with answers to press (DTD-2444) on the real app and daemon; only the agents are played. A press is the person's words to the
// PM and never a yes, not even when it says one while a plan waits. With FLOWIE_TEST_EVIDENCE every look is kept as a picture.
// VI: Câu hỏi của bot kèm câu trả lời để bấm (DTD-2444) trên app và daemon thật; chỉ agent là đóng giả. Bấm là lời người dùng nói với PM và không bao
// VI: giờ là lời đồng ý, kể cả khi chữ trên nút nói vậy lúc một kế hoạch đang chờ. Có FLOWIE_TEST_EVIDENCE thì mỗi kiểu hiện được lưu thành ảnh.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { callDaemon, contentSize, openMenu, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

const EVIDENCE = process.env.FLOWIE_TEST_EVIDENCE && join(process.env.FLOWIE_TEST_EVIDENCE, 'pm-question');
const QUESTION = 'Phí giao ra đảo tính thế nào?';
let work, bin, wish;
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const now = async () => (await call('pm.rooms')).find(({ desk }) => desk === work.worktreeId);
const lines = async (kind) => (await call('pm.log', work.worktreeId, 0)).filter((line) => line.kind === kind);
const room = () => work.pane.locator('[data-pm-room]:visible');
const feed = () => room().locator('[data-pm-feed]');
const thread = () => room().locator('[data-pm-thread]');
const button = (name, inside) => inside.getByRole('button', { name, exact: true });
const plan = (task, brief) => `flowie plan propose --task "${task}" --goal "Khách thấy phí giao trước khi đặt." --do "Thêm bảng phí" --flow "Đường ngắn" --brief "c1: ${brief}" --brief "rc: Read the change" --brief "dep: Open the pull request"`;
// The PM proposes this job, the person agrees, and then the PM does `next` once the bot of the job has asked.
// VI: PM đề nghị việc này, người dùng đồng ý, rồi PM làm `next` khi bot của việc đã hỏi.
const begin = async (task, next, ...how) => {
   await writeFile(wish, plan(task, 'Ask which port first'));
   await call('pm.send', work.worktreeId, 'Please do it', []);
   const shown = await until('the plan', async () => (await now()).plans.find((one) => [one.task.identifier, one.task.title].includes(task)), 60_000);
   await until('the PM rests', async () => (await now()).pm.state === 'rest', 60_000);
   await writeFile(wish, next);
   await call('pm.agree', work.worktreeId, { id: shown.id, rev: shown.rev, hash: shown.hash }, ...how);
   return until('the question', async () => (await lines('choices')).find((line) => [line.task.identifier, line.task.title].includes(task)), 60_000);
};
const looks = async (name, press) => {
   for (const scheme of ['light', 'dark']) for (const lang of ['vi', 'en']) for (const wide of [1440, 620]) {
      await work.theme(scheme, lang);
      await contentSize(work.app, work.pane, wide, 900);
      await press().scrollIntoViewIfNeeded();
      await until(`${name} can be pressed: ${scheme} ${lang} ${wide}`, () => press().evaluate((node) => {
         const box = node.getBoundingClientRect();
         const whole = node.closest('[data-pm-room]');
         return whole.scrollWidth <= whole.clientWidth && [box.left + 3, box.right - 3].every((x) => document.elementFromPoint(x, box.y + box.height / 2)?.closest('button') === node);
      }));
      if (!EVIDENCE) continue;
      mkdirSync(EVIDENCE, { recursive: true });
      await work.pane.screenshot({ path: join(EVIDENCE, `${name}-${scheme}-${lang}-${wide}.png`) });
   }
   await work.theme('light', 'en');
   await contentSize(work.app, work.pane, 1440, 900);
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-question-'));
   wish = join(bin, 'wish');
   const hold = join(bin, 'hold');
   await Promise.all([writeFile(wish, ''), writeFile(hold, '')]);
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_FLOW_HOLD: hold, FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   work.pane.setDefaultTimeout(30_000);
   await work.theme('light', 'en');
   await contentSize(work.app, work.pane, 1440, 900);
   await openMenu(work.pane, 'Team');
   await work.pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   await call('pm.open', work.worktreeId);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('the question stands in the talk and in the thread, and the press of an answer closes it and says which', async () => {
   const { card, job } = await begin('KV-140', `flowie job ask KV-140 --step c1 --text "${QUESTION}" --option "Như đất liền" --option "Để trống, báo sau"`, 'ask');
   const open = feed().locator(`[data-card="${card}"]`);
   await open.waitFor();
   assert.deepEqual([await open.getByRole('heading').innerText(), await open.getByRole('button').allInnerTexts()], [QUESTION, ['Như đất liền', 'Để trống, báo sau']]);
   assert.equal(await feed().locator(`[data-ask-job="${job}"]`).innerText(), 'KV-140 needs an answer from you.');
   const row = room().locator(`[data-job="${job}"]`);
   await row.getByText('Code 1 has a question for you', { exact: true }).waitFor();
   assert.match(await room().locator('[data-pm-counts]').innerText(), /1 job, 1 for you$/);
   assert.equal(await room().locator('[data-head-bot="code"] [data-bot-picture="ask"]').count(), 1, 'the bot that asks is awake');
   assert.equal(await feed().locator('[data-bot-picture="ask"]').count(), 1, 'the PM shows it once, at the card');
   await button('Answer KV-140', row).click();
   await until('the card has the keyboard', () => open.evaluate((node) => node === document.activeElement));
   await looks('cau-hoi', () => button('Như đất liền', open));

   await row.getByRole('button', { name: 'KV-140' }).first().click();
   const inThread = thread().locator(`[data-choices="${card}"]`);
   await inThread.waitFor();
   await looks('luong-viec', () => button('Như đất liền', inThread));
   await room().locator('[data-pm-side]').getByRole('button', { name: 'Close', exact: true }).click();

   await writeFile(wish, 'flowie job tell KV-140 --step c1 --text "It is port 8080"');
   // Twice in a row is one answer. VI: Bấm hai lần liền vẫn là một câu trả lời.
   await button('Để trống, báo sau', open).dblclick();
   await open.waitFor({ state: 'detached' });
   await feed().getByText(`${QUESTION} Để trống, báo sau`).waitFor();
   assert.equal(await feed().locator(`[data-ask-job="${job}"]`).innerText(), 'About KV-140.');
   assert.deepEqual((await lines('say')).filter((line) => line.card).map((line) => [line.text, line.card]), [['Để trống, báo sau', card]]);
   await until('the job goes on', async () => (await now()).jobs.find(({ id }) => id === job).state === 'run', 60_000);
   await feed().getByText(QUESTION).scrollIntoViewIfNeeded();
   if (EVIDENCE) await work.pane.screenshot({ path: join(EVIDENCE, 'da-tra-loi.png') });
});

test('an answer that reads like a yes agrees to no plan that waits beside it', async () => {
   await until('the PM rests', async () => (await now()).pm.state === 'rest', 60_000);
   const { card } = await begin('KV-141', `${plan('KV-142', 'Do it')}\nflowie job ask KV-141 --step c1 --text "Làm luôn phần đảo chứ?" --option "Làm đi" --option "Để sau"`);
   const [waits] = await until('the other plan', async () => { const { plans } = await now(); return plans.length === 1 && plans; });
   assert.equal(waits.task.identifier, 'KV-142');
   const jobs = (await now()).jobs.length;
   await writeFile(wish, '');
   await button('Làm đi', feed().locator(`[data-card="${card}"]`)).click();
   await until('it was sent', async () => (await lines('say')).some((line) => line.card === card && line.text === 'Làm đi'));
   await until('the PM rests', async () => (await now()).pm.state === 'rest', 60_000);
   const after = await now();
   assert.deepEqual([after.plans.map(({ id, rev }) => [id, rev]), after.jobs.length], [[[waits.id, waits.rev]], jobs]);
   assert.equal((await lines('plan-end')).filter(({ plan: id }) => id === waits.id).length, 0);
});

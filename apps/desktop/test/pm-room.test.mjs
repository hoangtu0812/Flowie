// The room of a project's PM in the real app (DTD-2429), by clicks and typing. The daemon does not answer `pm.` yet, so this test answers in
// its place, in the main process and only here, with the made-up rooms of pm-room-sample.ts, and writes down what the window asked for.
// VI: Phòng PM của một dự án trong app thật (DTD-2429), bằng bấm và gõ. Daemon chưa trả lời các lệnh `pm.`, nên bài test này trả lời thay, trong
// VI: tiến trình chính và chỉ ở đây, bằng các phòng bịa của pm-room-sample.ts, và ghi lại những gì cửa sổ đã hỏi.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { contentSize, openMenu, until, zoomTile } from './wait.mjs';

let work, bin, ROOMS, JOURNAL, plan;
const room = () => work.pane.locator('[data-pm-room]:visible');
const jobs = () => room().locator('[data-job]');
const side = () => room().locator('[data-pm-side]');
const input = () => room().locator('[data-pm-input]');
const card = (id) => room().locator(`[data-card="${id}"]`);
const button = (name, inside = room()) => inside.getByRole('button', { name, exact: true });

// What the daemon would answer from now on; the window is told that something changed. VI: Từ giờ daemon sẽ trả lời gì; cửa sổ được báo là có thay đổi.
const put = async (at, lines = [], more = {}) => {
   const next = JSON.parse(JSON.stringify({ room: { ...at, desk: work.worktreeId }, lines, runs: [], logs: {}, ...more }));
   await work.app.evaluate(({ webContents }, state) => {
      globalThis.pm = { ...globalThis.pm, ...state };
      webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('flow:changed');
   }, next);
};
// What was left out reads as null. VI: Tham số không gửi thì đọc ra null.
const asked = (method) => work.app.evaluate((_, name) => JSON.parse(JSON.stringify(globalThis.pm.asked.filter(([one]) => one === name).map(([, ...rest]) => rest))), method);
const told = async (method, count = 1) => until(`${method} asked`, async () => { const all = await asked(method); return all.length >= count && all.at(-1); });
const EVIDENCE = process.env.FLOWIE_TEST_EVIDENCE && join(process.env.FLOWIE_TEST_EVIDENCE, 'pm-room');
const shot = async (name) => {
   if (!EVIDENCE) return;
   mkdirSync(EVIDENCE, { recursive: true });
   await work.pane.screenshot({ path: join(EVIDENCE, `${name}.png`) });
};

// The run of KV-131 with what its bots said. VI: Lần chạy của KV-131 cùng những gì các bot đã nói.
const w = (vi, en) => ({ vi, en });
const runOf = (job) => ({
   id: job.id, rev: 1, flow: { name: job.flow }, task: job.task, worktreeId: work.worktreeId, desk: work.worktreeId, lead: job.lead ?? '', agent: 'claude', state: job.asks.length ? 'ask' : 'run', round: 1, startedAt: job.startedAt, asks: job.asks,
   steps: job.steps.map(({ role: _role, ...step }) => ({ ...step, icon: 'code', agent: step.kind === 'gate' ? undefined : 'claude', access: 'edit', what: '' })),
   links: job.steps.slice(1).map(({ id }, at) => ({ id: `l${at}`, a: job.steps[at].id, b: id, kind: 'ok' })),
});
const logOf = (job) => [
   { kind: 'start', flow: job.flow, task: job.task, agent: 'claude', steps: job.steps.map(({ id, kind, name }) => ({ id, kind, name, icon: 'code' })) },
   { kind: 'brief', step: 'c1', round: 1, text: 'Cho khách huỷ đơn khi đơn chưa giao. Thêm test.' },
   { kind: 'report', step: 'c1', text: 'Đã thêm nút Huỷ đơn và 6 test.', commit: '4f1c2aa0b7d94c1e8a35f0d2c6b7e8f901234567', changed: { files: [{ path: 'src/orders/cancel.ts', plus: 42, minus: 3 }] } },
   { kind: 'brief', step: 'rc', round: 1, text: 'Đọc lại phần huỷ đơn, chú ý đơn đã thanh toán.' },
].map((one, at) => ({ n: at + 1, at: job.startedAt + at * 60_000, ...one }));

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-app-'));
   const sample = join(bin, 'sample.mjs');
   await build({ entryPoints: ['test/pm-room-sample.ts'], bundle: true, format: 'esm', platform: 'node', outfile: sample, logLevel: 'silent' });
   ({ ROOMS, JOURNAL, plan } = await import(pathToFileURL(sample).href));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', agents: { each: { antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   work.pane.setDefaultTimeout(20_000);
   await contentSize(work.app, work.pane, 1440, 900);
   await work.app.evaluate(({ webContents }) => {
      globalThis.pm = { asked: [], room: undefined, lines: [], runs: [], logs: {} };
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      const own = handlers.get('daemon:call');
      handlers.set('daemon:call', async (event, method, ...args) => {
         const { room, lines, runs, logs } = globalThis.pm;
         if (method === 'pm.rooms') return { value: room ? [room] : [] };
         if (method === 'pm.log') return { value: lines.filter(({ n }) => n > args[1]) };
         if (method === 'flow.runs') return { value: runs };
         if (method === 'flow.log') return { value: (logs[args[0]] ?? []).filter(({ n }) => n > args[1]) };
         if (method.startsWith('pm.') || ['flow.answer', 'flow.stop', 'flow.unqueue', 'flow.most'].includes(method)) {
            globalThis.pm.asked.push([method, ...args]);
            if (globalThis.pm.fail === method) return { error: { vi: 'Không gửi được.', en: 'It could not be sent.' } };
            return { value: method === 'pm.open' ? { chatId: 'pm-chat' } : null };
         }
         return own(event, method, ...args);
      });
   });
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('the room opens with the PM and its box at once, and a suggestion is sent', async () => {
   await put(ROOMS.first);
   await openMenu(work.pane, 'Team');
   await work.pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   await room().getByRole('heading', { name: /^Hello, I am the PM of Checkout$/ }).waitFor();
   await zoomTile(room());
   assert.equal(await room().locator('[data-pm-counts]').innerText(), 'free');
   assert.equal(await input().isVisible(), true);
   assert.equal(await jobs().count(), 0);
   assert.equal((await told('pm.open'))[0], work.worktreeId);
   await button('Who is on the team?').click();
   assert.deepEqual((await told('pm.send')).slice(1), ['Who is on the team?', [], null]);
});

test('typed words go to the PM, and words that could not be sent stay in the box', async () => {
   await put(ROOMS.working);
   await jobs().first().waitFor();
   await input().click();
   await work.pane.keyboard.type('What is KV-131');
   await work.pane.keyboard.press('Shift+Enter');
   await work.pane.keyboard.type('stuck on?');
   await work.app.evaluate(() => void (globalThis.pm.fail = 'pm.send'));
   await work.pane.keyboard.press('Enter');
   await told('pm.send', 2);
   await work.pane.getByText('It could not be sent.').first().waitFor();
   assert.equal(await input().inputValue(), 'What is KV-131\nstuck on?');
   await work.app.evaluate(() => void (globalThis.pm.fail = undefined));
   await button('Send').click();
   assert.deepEqual((await told('pm.send', 3)).slice(1), ['What is KV-131\nstuck on?', [], null]);
   await until('the box is empty', async () => (await input().inputValue()) === '');
});

test('the head and the strip say what really runs, with the jobs in the order of the app', async () => {
   assert.equal(await room().locator('[data-pm-counts]').innerText(), '3 jobs, 2 running');
   assert.deepEqual(await jobs().evaluateAll((all) => all.map(({ dataset }) => [dataset.job, dataset.state])), [['job-140', 'run'], ['job-131', 'run'], ['job-152', 'queue']]);
   await put(ROOMS.mixed);
   await jobs().filter({ hasText: 'own chat leads' }).waitFor();
   assert.match(await jobs().first().innerText(), /meets KV-131 in 1 file/);
   assert.match(await jobs().last().innerText(), /begins after KV-131/);
});

test('a plan is agreed to by its button, or by words written while its card is in sight', async () => {
   await put(ROOMS.plan, JOURNAL.slice(0, 3));
   await card('plan-152').waitFor();
   assert.match(await card('plan-152').innerText(), /Edit files/, 'it says what each bot may do');
   await input().fill('');
   await input().click();
   await work.pane.keyboard.type('go ahead');
   await work.pane.keyboard.press('Enter');
   const shown = { id: 'plan-152', rev: 1, hash: 'hash-152-1' };
   assert.deepEqual((await told('pm.send', 4)).slice(1), ['go ahead', [], shown]);
   await until('the box is empty', async () => (await input().inputValue()) === '');
   // The plan changes while the person writes: their words are no yes to the new one. VI: Kế hoạch đổi khi người dùng đang gõ: lời họ không phải lời đồng ý cho bản mới.
   await work.pane.keyboard.type('go');
   const next = plan('152', 'Lọc đơn theo ngày', { rev: 2, hash: 'hash-152-2' });
   await put({ ...ROOMS.plan, plans: [next] }, [...JOURNAL.slice(0, 3), { n: 4, at: JOURNAL[2].at + 1, kind: 'plan', plan: next }]);
   await room().getByText('This plan for KV-152 no longer holds, as it changed.').waitFor();
   await work.pane.keyboard.type(' ahead');
   await work.pane.keyboard.press('Enter');
   assert.deepEqual((await told('pm.send', 5)).slice(1), ['go ahead', [], null]);
   await button('Go ahead', card('plan-152')).click();
   assert.deepEqual(await told('pm.agree'), [work.worktreeId, { ...shown, rev: 2, hash: 'hash-152-2' }]);
   await button('Drop it', card('plan-152')).click();
   assert.deepEqual(await told('pm.drop'), [work.worktreeId, 'plan-152']);
   // With two open, words name neither. VI: Khi có hai kế hoạch đang mở thì lời gõ không chỉ kế hoạch nào.
   await put(ROOMS.twoPlans, JOURNAL.slice(0, 2));
   await card('plan-147').waitFor();
   await input().click();
   await work.pane.keyboard.type('do both');
   await work.pane.keyboard.press('Enter');
   assert.equal((await told('pm.send', 6))[3], null);
});

test('the first plan asks how commands run, and is given out only after that', async () => {
   await put(ROOMS.choose, JOURNAL.slice(0, 3));
   const go = button('Go ahead', card('plan-152'));
   await until('it cannot be given out yet', () => go.isDisabled());
   await card('plan-152').getByRole('button', { name: 'Ask me before each command' }).click();
   assert.deepEqual(await told('pm.commands'), [work.worktreeId, 'ask']);
   await put({ ...ROOMS.choose, commands: 'ask' }, JOURNAL.slice(0, 3));
   await until('it can be given out', () => go.isEnabled());
   assert.equal(await card('plan-152').locator('[data-pm-commands]').count(), 0);
});

test('a deploy is let go by its button only, with the commit that was shown', async () => {
   const [first] = ROOMS.approve.jobs;
   await put(ROOMS.approve, JOURNAL, { runs: [runOf(first)], logs: { [first.id]: logOf(first) } });
   assert.equal(await jobs().first().getAttribute('data-job'), 'job-131');
   await until('one waits', async () => (await room().locator('[data-pm-counts]').innerText()) === '2 jobs, 1 running, 1 for you');
   await room().locator('[data-pm-feed]').evaluate((box) => box.scrollTo(0, 0));
   await button('Look at KV-131').click();
   await until('the card has the keyboard', () => card('ask-1').evaluate((node) => node === document.activeElement));
   await card('ask-1').getByText('Only you can press this', { exact: true }).waitFor();
   await button('Deploy', card('ask-1')).click();
   assert.deepEqual(await told('flow.answer'), ['job-131', 'ask-1', 'yes', first.asks[0].commit]);
});

test('the thread has what the bots said and the chart, and Escape gives the keyboard back', async () => {
   const [, second] = ROOMS.working.jobs;
   await put(ROOMS.working, JOURNAL.slice(0, 2), { runs: [runOf(second)], logs: { [second.id]: logOf(second) } });
   const line = jobs().filter({ hasText: 'KV-131' }).getByRole('button').first();
   await line.focus();
   await work.pane.keyboard.press('Enter');
   await side().getByText('Đã thêm nút Huỷ đơn và 6 test.').waitFor();
   await side().locator('[data-pm-now]').getByText(/Code review: reading the cancelling again/).waitFor();
   assert.equal(await side().getByText('Coder', { exact: true }).count(), 0, 'the bots go by the same names as in the strip');
   await side().getByRole('tab', { name: 'Chart' }).click();
   await side().locator('[data-step="rc"][data-state="run"]').waitFor();
   await side().getByRole('tab', { name: 'Messages' }).click();
   await button('Stop', side()).click();
   assert.deepEqual(await told('pm.pause'), [work.worktreeId, 'job-131']);
   await work.pane.keyboard.press('Escape');
   await until('the thread is closed', async () => (await side().count()) === 0);
   await until('the keyboard is back on its line', () => line.evaluate((node) => node === document.activeElement));
});

test('a paused job goes on, or is given up after a question', async () => {
   await put(ROOMS.paused);
   await jobs().filter({ hasText: 'KV-131' }).getByRole('button').first().click();
   await button('Go on', side()).click();
   assert.deepEqual(await told('pm.resume'), [work.worktreeId, 'job-131']);
   await button('Give up', side()).click();
   const question = work.pane.getByRole('alertdialog');
   await question.getByText('Give up KV-131?').waitFor();
   await work.pane.keyboard.press('Escape');
   await until('the question is closed', async () => (await question.count()) === 0);
   assert.equal(await side().count(), 1, 'Escape closed the question only');
   await button('Give up', side()).click();
   await button('Give up', question).click();
   assert.deepEqual(await told('flow.stop'), ['job-131']);
   await side().getByRole('button', { name: 'Close' }).click();
});

test('a job that stopped by an error is run again from its thread', async () => {
   const [job] = ROOMS.working.jobs;
   await put({ ...ROOMS.working, jobs: [{ ...job, state: 'broken', now: undefined, steps: job.steps.map((step, at) => (at ? step : { ...step, state: 'fail' })) }] });
   await button('Look at KV-140').click();
   await button('Run again', side()).click();
   assert.deepEqual(await told('pm.resume', 2), [work.worktreeId, 'job-140']);
   await side().getByRole('button', { name: 'Close' }).click();
});

test('questions are answered by their buttons, and a PM out of usage changes agent', async () => {
   await put(ROOMS.trouble);
   await button('Answer KV-147').click();
   await button('One more round for Code', card('ask-3')).click();
   assert.deepEqual((await told('flow.answer', 2)).slice(0, 3), ['job-147', 'ask-3', 'more']);
   await put(ROOMS.pmLimit);
   await room().locator('[data-pm-bar="limit"]').getByRole('button', { name: /^Run the PM on Codex/ }).click();
   assert.deepEqual((await told('pm.choose')).slice(0, 2), [work.worktreeId, 'codex']);
});

test('the team: how many jobs at once, and the access of a bot', async () => {
   await put(ROOMS.working);
   await button('See the team').click();
   await side().getByRole('group', { name: 'Jobs at once' }).getByRole('button', { name: '3' }).click();
   assert.deepEqual(await told('flow.most'), [work.worktreeId, 3]);
   await side().locator('[data-pm-role="code"]').getByRole('button').first().click();
   await side().locator('[data-pm-role="code"]').getByLabel('Access').selectOption('ask');
   const [, role, set] = await told('pm.team');
   assert.equal(role, 'code');
   assert.equal(set.access, 'ask');
   await side().locator('[data-pm-commands]').getByRole('button', { name: /^Run them alone/ }).click();
   assert.deepEqual(await told('pm.commands', 2), [work.worktreeId, 'alone']);
   await side().locator('[data-pm-role="@lead"]').getByRole('button').first().click();
   assert.equal(await side().locator('[data-pm-role="@lead"]').getByLabel('Access').count(), 0, 'the PM only reads, and that is not a setting');
   await button('See the team').click();
   await until('the team is closed', async () => (await side().count()) === 0);
});

test('“Give a task” elsewhere puts the task in the box and sends nothing', async () => {
   const { pane } = work;
   const sent = (await asked('pm.send')).length;
   await input().fill('Please look');
   await openMenu(pane, 'Give a task to a flow');
   await pane.keyboard.press('Enter');
   await until('the box has the keyboard', () => input().evaluate((node) => node === document.activeElement));
   assert.equal(await pane.locator('[data-give-task]').count(), 0);
   assert.equal(await input().inputValue(), 'Please look');
   assert.equal((await asked('pm.send')).length, sent);
   await input().fill('');
});

test('narrow, the thread lies over the room; nothing moves while the room is out of sight', async () => {
   const [, second] = ROOMS.working.jobs;
   await put(ROOMS.working, JOURNAL.slice(0, 2), { runs: [runOf(second)], logs: { [second.id]: logOf(second) } });
   await contentSize(work.app, work.pane, 620, 900);
   await jobs().filter({ hasText: 'KV-131' }).getByRole('button').first().click();
   await side().waitFor();
   assert.equal(await room().evaluate((node) => node.querySelector(':scope > section').inert), true);
   assert.equal(await room().evaluate((node) => node.scrollWidth <= node.clientWidth), true, 'nothing is cut at the side');
   await button('Close', side()).click();
   await contentSize(work.app, work.pane, 1440, 900);
   const dots = () => room().evaluate((node) => node.getAnimations({ subtree: true }).filter((one) => one.effect.getTiming().iterations === Infinity).map((one) => one.effect.target.closest('.team-dots') !== null));
   assert.deepEqual([...new Set(await dots())], [true], 'only the dots of who works repeat');
   const time = () => room().evaluate((node) => node.getAnimations({ subtree: true }).map((one) => Number(one.currentTime)).join());
   const was = await time();
   await until('the dots move', async () => (await time()) !== was);
   // As the app says when its window is put away. VI: Như app báo khi cửa sổ được cất đi.
   const seen = (on) => work.app.evaluate(({ webContents }, shown) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:shown', shown), on);
   await seen(false);
   await work.pane.waitForTimeout(700);
   const still = await time();
   await work.pane.waitForTimeout(1500);
   assert.equal(await time(), still);
   await seen(true);
   await until('they move again', async () => (await time()) !== still);
});

test('pictures, to lay beside the approved ones', { skip: !EVIDENCE }, async () => {
   const { pane } = work;
   const run = (job) => ({ runs: [runOf(job)], logs: { [job.id]: logOf(job) } });
   const [first] = ROOMS.approve.jobs;
   const [, second] = ROOMS.working.jobs;
   for (const [scheme, lang] of [['light', 'vi'], ['dark', 'en']]) {
      await work.theme(scheme, lang);
      const take = async (name) => (await pane.waitForTimeout(350), await shot(`${name}-${scheme}`));
      for (const [name, at, lines, more] of [
         ['1-vao-phong', ROOMS.first, []], ['4-chon-lenh', ROOMS.choose, JOURNAL.slice(0, 3)], ['4-ke-hoach', ROOMS.plan, JOURNAL.slice(0, 3)], ['5-ba-task', ROOMS.working, JOURNAL.slice(0, 7)], ['7-chot-duyet', ROOMS.approve, JOURNAL], ['8-loi', ROOMS.trouble, JOURNAL.slice(0, 2)],
         ['8-pm-het', ROOMS.pmLimit, JOURNAL.slice(0, 2)], ['9-viec-nho', ROOMS.paused, JOURNAL.slice(0, 7)], ['10-doi', ROOMS.mixed, JOURNAL.slice(0, 7), run(second)],
      ]) {
         await put(at, lines, more);
         if (name === '10-doi') await room().locator('[data-pm-team]').click();
         await take(name);
      }
      await room().locator('[data-pm-team]').click();
      await put(ROOMS.working, JOURNAL.slice(0, 7), run(second));
      await jobs().filter({ hasText: 'KV-131' }).getByRole('button').first().click();
      await take('5-luong');
      await side().getByRole('tab').nth(1).click();
      await take('5-so-do');
      await side().getByRole('tab').first().click();
      await contentSize(work.app, pane, 620, 900);
      await take('5-hep-luong');
      await pane.keyboard.press('Escape');
      await put(ROOMS.approve, JOURNAL, run(first));
      await take('5-hep');
      await contentSize(work.app, pane, 1440, 900);
   }
});

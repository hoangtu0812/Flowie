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
import { contentSize, openMenu, tabRows, until, zoomTile } from './wait.mjs';

let work, bin, ROOMS, JOURNAL, plan, merge;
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
   ({ ROOMS, JOURNAL, plan, merge } = await import(pathToFileURL(sample).href));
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
         if (method.startsWith('pm.') || ['flow.answer', 'flow.tell', 'flow.changes', 'flow.running', 'flow.unstick', 'flow.stop', 'flow.unqueue', 'flow.most'].includes(method)) {
            globalThis.pm.asked.push([method, ...args]);
            if (method === 'pm.open' && globalThis.pm.hold) await new Promise((go) => void (globalThis.pm.release = go));
            if (globalThis.pm.fail === method) return { error: { vi: 'Không gửi được.', en: 'It could not be sent.' } };
            return { value: method === 'pm.open' ? { chatId: 'pm-chat' } : method === 'flow.changes' ? globalThis.pm.changes : method === 'flow.running' ? (globalThis.pm.running ?? []) : null };
         }
         return own(event, method, ...args);
      });
      // The one chat of a bot, opened and answered. VI: Chat duy nhất của một bot, được mở và trả lời.
      for (const name of ['chat:open', 'chat:answer']) {
         const real = handlers.get(name);
         handlers.set(name, async (event, chatId, ...args) => {
            if (chatId !== 'code-chat') return real(event, chatId, ...args);
            if (name === 'chat:open') return { value: { ...globalThis.pm.chat, records: [globalThis.pm.request] } };
            globalThis.pm.asked.push([name, chatId, ...args]);
            return { value: null };
         });
      }
   });
   await work.app.evaluate((_, [worktreeId, request]) => {
      globalThis.pm.chat = { chatId: 'code-chat', worktreeId, agent: 'claude', status: 'waiting', model: '', permissionMode: 'default', effort: 'default', models: [], others: [], canFork: false, commands: [], queued: [] };
      globalThis.pm.request = request;
   }, [work.worktreeId, REQUEST]);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('the room opens with the PM and its box at once, and a suggestion is sent', async () => {
   await put(ROOMS.first);
   await openMenu(work.pane, 'PM');
   await work.pane.locator('[data-launcher]').getByText('PM', { exact: true }).first().click();
   await room().getByRole('heading', { name: /^Hello, I am the PM of Checkout$/ }).waitFor();
   await zoomTile(room());
   assert.equal(await room().locator('[data-pm-counts]').innerText(), 'free');
   assert.equal(await input().isVisible(), true);
   assert.equal(await jobs().count(), 0);
   assert.equal((await told('pm.open'))[0], work.worktreeId);
   // Without Flowie there is no list of tasks to ask about. VI: Không có Flowie thì không có danh sách task để hỏi.
   await button('What can Checkout do?').waitFor();
   await button('Find me a small fault worth fixing first').waitFor();
   await button('I want to add a small feature').click();
   assert.deepEqual((await told('pm.send')).slice(1), ['I want to add a small feature', [], null, null]);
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
   assert.deepEqual((await told('pm.send', 3)).slice(1), ['What is KV-131\nstuck on?', [], null, null]);
   await until('the box is empty', async () => (await input().inputValue()) === '');
});

test('the head and the strip say what really runs, with the jobs in the order of the app', async () => {
   assert.equal(await room().locator('[data-pm-counts]').innerText(), '3 jobs');
   assert.deepEqual(await jobs().evaluateAll((all) => all.map(({ dataset }) => [dataset.job, dataset.state])), [['job-140', 'run'], ['job-131', 'run'], ['job-152', 'queue']]);
   await put(ROOMS.mixed);
   await jobs().filter({ hasText: 'own chat leads' }).waitFor();
   assert.match(await jobs().first().innerText(), /meets KV-131 in 1 file/);
   assert.match(await jobs().last().innerText(), /begins after KV-131/);
});

test('a job with a long name still shows what it does, in Vietnamese and English, wide and narrow (DTD-2457)', async () => {
   const title = 'Rà lại toàn bộ cách tính phí giao hàng cho đơn nhiều kho và sửa các chỗ làm tròn sai trong báo cáo đối soát cuối tháng';
   await put({ ...ROOMS.working, jobs: ROOMS.working.jobs.map((job) => ({ ...job, task: { ...job.task, title } })) });
   for (const lang of ['vi', 'en']) {
      await work.theme('light', lang);
      for (const wide of [620, 1000, 1440]) {
         await contentSize(work.app, work.pane, wide, 900);
         const seen = () => work.pane.locator('[data-pm-jobs]:visible [data-job] > button').evaluateAll((rows) => rows.map((row) => {
            const words = [...row.querySelectorAll('span.truncate')].at(-1);
            return words.scrollWidth <= words.clientWidth + 1 || words.clientWidth >= 120;
         }));
         await until(`the state is read at ${wide} (${lang})`, async () => { const all = await seen(); return all.length > 0 && all.every(Boolean); });
      }
   }
   await work.theme('light', 'en');
});

test('a plan is agreed to by its button, or by words written while its card is in sight', async () => {
   await put(ROOMS.plan, JOURNAL.slice(0, 3));
   await card('plan-152').waitFor();
   // The desk, its room in the list, the head and the words above the card all show that it waits. VI: Bàn, dòng phòng ở danh sách, đầu phòng và lời phía trên thẻ đều cho thấy kế hoạch đang chờ.
   assert.equal(await room().locator('[data-line="pm"] [data-bot-picture="ask"]').count(), 1);
   await work.pane.locator('[data-worktree-tab] [data-waiting]').waitFor();
   await card('plan-152').locator('[data-plan-briefs] summary').click();
   assert.match(await card('plan-152').innerText(), /Edit files/, 'it says what each bot may do');
   await input().fill('');
   await input().click();
   await work.pane.keyboard.type('go ahead');
   await work.pane.keyboard.press('Enter');
   const shown = { id: 'plan-152', rev: 1, hash: 'hash-152-1' };
   assert.deepEqual((await told('pm.send', 4)).slice(1), ['go ahead', [], shown, null]);
   await until('the box is empty', async () => (await input().inputValue()) === '');
   // The plan changes while the person writes: their words are no yes to the new one. VI: Kế hoạch đổi khi người dùng đang gõ: lời họ không phải lời đồng ý cho bản mới.
   await work.pane.keyboard.type('go');
   const next = plan('152', 'Lọc đơn theo ngày', { rev: 2, hash: 'hash-152-2' });
   await put({ ...ROOMS.plan, plans: [next] }, [...JOURNAL.slice(0, 3), { n: 4, at: JOURNAL[2].at + 1, kind: 'plan', plan: next }]);
   await room().getByText('The first plan, replaced by the one below').waitFor();
   await work.pane.keyboard.type(' ahead');
   await work.pane.keyboard.press('Enter');
   assert.deepEqual((await told('pm.send', 5)).slice(1), ['go ahead', [], null, null]);
   await button('Go ahead', card('plan-152')).click();
   assert.deepEqual(await told('pm.agree'), [work.worktreeId, { ...shown, rev: 2, hash: 'hash-152-2' }, null]);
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

test('the first yes of a project waits until the person chose how commands run, which is chosen for nobody', async () => {
   const agrees = (await asked('pm.agree')).length;
   await put(ROOMS.choose, JOURNAL.slice(0, 3));
   const at = card('plan-152');
   const choice = at.locator('[data-plan-choice]');
   const run = (name) => choice.getByRole('radio', { name });
   await run('Run by itself').waitFor();
   assert.deepEqual([await run('Run by itself').isChecked(), await run('Ask me each time').isChecked()], [false, false], 'neither is chosen for the person');
   assert.equal(await choice.getAttribute('data-plan-choice'), 'none');
   // Pressed too early, it leads to the question and starts nothing. VI: Bấm quá sớm thì được dẫn tới câu hỏi, không gì bắt đầu.
   assert.equal(await button('Go ahead', at).getAttribute('aria-disabled'), 'true', 'a screen reader hears that it is not ready');
   await button('Go ahead', at).click({ force: true });
   await until('the question has the keyboard', () => choice.evaluate((node) => node.contains(document.activeElement)));
   // Each such press shows the choice, and it goes by itself. VI: Lần bấm nào như vậy cũng chỉ ra chỗ chọn, rồi tự tắt.
   const shines = () => choice.evaluate((node) => node.getAnimations().length);
   await until('it goes by itself', async () => (await shines()) === 0);
   await button('Go ahead', at).click({ force: true });
   await until('it is shown again', async () => (await shines()) === 1);
   assert.equal((await asked('pm.agree')).length, agrees);
   await at.locator('[data-plan-briefs] summary').click();
   assert.match(await at.locator('[data-plan-step="c1"]').innerText(), /Claude · changes files in its own branch; runs commands the way you choose below/);
   assert.match(await at.locator('[data-plan-step="rc"]').innerText(), /Codex · Read only/, 'a bot that runs no code has one access');
   await run('Run by itself').check();
   await button('Go ahead', at).click();
   assert.deepEqual(await told('pm.agree', agrees + 1), [work.worktreeId, { id: 'plan-152', rev: 1, hash: 'hash-152-1' }, 'alone']);
   await run('Ask me each time').check();
   await button('Go ahead', at).click();
   assert.equal((await told('pm.agree', agrees + 2))[2], 'ask');
   assert.equal((await asked('pm.commands')).length, 0, 'one press, one call');
   assert.equal(await at.getByText(/still asks before each command/).count(), 0);
   assert.equal(await at.getByText(/Codex asks before/).count(), 0);
   await put(ROOMS.chooseCodex, JOURNAL.slice(0, 3));
   await at.getByText('If each command is asked, Codex asks before it changes files or reaches the network. Commands that only read run by themselves in a locked sandbox.').waitFor();
   await put(ROOMS.chooseAsks, JOURNAL.slice(0, 3));
   await at.getByText(/^Antigravity still asks before each command/).waitFor();
   await put(ROOMS.plan, JOURNAL.slice(0, 3));
   await choice.waitFor({ state: 'detached' });
   assert.equal(await button('Go ahead', at).count(), 1, 'it is asked once only');
});

test('beside that choice the card says whether the main branch is protected, and what could not be checked is not called safe', async () => {
   const sources = (await asked('pm.source')).length;
   const lock = card('plan-152').locator('[data-lock]');
   const says = async ({ on = 'github', ...source }, state, words) => {
      await put({ ...ROOMS.choose, on, source: { ...ROOMS.choose.source, ...source } }, JOURNAL.slice(0, 3));
      await until(`the line says ${state}`, async () => (await lock.getAttribute('data-lock')) === state);
      assert.match(await lock.innerText(), words);
   };
   await says({ locked: 'yes' }, 'yes', /^The branch main on GitHub is protected: no bot can push to it directly\.$/);
   await says({ locked: 'no', on: 'azure' }, 'no', /^The branch main on Azure DevOps is not protected: a wrong command could push to it\. How to protect it$/);
   await says({ locked: 'unknown' }, 'unknown', /^Could not check whether main is protected\. Take it that it is not\. Check again$/);
   await button('Check again', lock).click();
   await told('pm.source', sources + 1);
   // A project on neither service has no such branch. VI: Dự án không nằm trên dịch vụ nào thì không có nhánh như vậy.
   await put({ ...ROOMS.choose, on: undefined, source: { branch: 'main', commit: ROOMS.choose.source.commit, at: Date.now(), why: 'local' } }, JOURNAL.slice(0, 3));
   await lock.waitFor({ state: 'detached' });
});

test('a plan is read in a few lines, names who does it, and marks what changed since the version before', async () => {
   await put(ROOMS.small);
   const small = card('plan-160');
   await small.waitFor();
   assert.deepEqual(await small.locator('[data-plan-do] li').allInnerTexts(), ['Đổi chữ trên nút ở trang giỏ hàng']);
   assert.match((await small.locator('[data-plan-who]').innerText()).replace(/\s+/g, ' '), /^Who .+ Quick review You merge$/, 'no deploy in the small flow');
   await small.getByText('A small job has no deploy. Write to me if you want one.', { exact: true }).waitFor();
   assert.equal(await tabRows(work.pane, 'flow').first().locator('[data-pm-waits]').innerText(), '1 for you', 'a plan waits for the person too');
   assert.equal(await room().locator('.team-head [data-bot-picture="ask"]').count(), 1);
   assert.equal(await small.locator('[data-plan-briefs]').evaluate((node) => node.open), false, 'what each bot is told is folded');
   const makes = small.getByRole('checkbox', { name: 'Create a Flowie task from this, project Shop' });
   assert.equal(await makes.isChecked(), true);
   await makes.click();
   assert.deepEqual(await told('pm.newTask'), [work.worktreeId, 'plan-160', false]);
   await put(ROOMS.changed);
   const next = card('plan-152');
   await next.locator('[data-changed]').waitFor();
   assert.deepEqual(await next.locator('[data-changed]').allInnerTexts().then((all) => all.map((one) => one.replace(/\s+/g, ' ').trim())), ['Ghi khoảng ngày vào địa chỉ trang để tải lại vẫn còn changed Nhớ bộ lọc trên máy của người dùng']);
   assert.match(await next.locator('[data-plan-goal]').innerText(), /changed/);
   assert.match(await next.locator('[data-plan-mind]').innerText(), /Đơn đặt trước 2026[\s\S]*changed/);
   await put(ROOMS.folder);
   await next.locator('[data-plan-mind]').getByText('The plan was made from your folder, at least 14 commits behind main. The bots work on the newest main.', { exact: true }).waitFor();
});

test('narrow, the button of a long plan is in sight without scrolling', async () => {
   await contentSize(work.app, work.pane, 620, 900);
   try {
      for (const at of [ROOMS.choose, { ...ROOMS.choose, flowie: 'Shop', jobs: ROOMS.working.jobs, plans: ROOMS.choose.plans.map((one) => ({ ...one, mind: ['a', 'b', 'c', 'd'].map((word) => `${word} `.repeat(90)), todo: ['e', 'f', 'g', 'h'].map((word) => `${word} `.repeat(90)) })) }]) {
         await put(ROOMS.first);
         await put(at);
         const act = card('plan-152').locator('[data-plan-act]');
         await act.waitFor();
         const seen = () => act.evaluate((node) => {
            const [box, feed] = [node.getBoundingClientRect(), node.closest('[data-pm-feed]').getBoundingClientRect()];
            const yes = node.querySelector('button').getBoundingClientRect();
            return box.top >= feed.top && yes.bottom <= feed.bottom + 1 && document.elementFromPoint(yes.x + yes.width / 2, yes.y + yes.height / 2)?.closest('button') === node.querySelector('button');
         });
         await until('the button is in sight', seen);
         // Also while the person reads from the top of the card. VI: Cả khi người dùng đang đọc từ đầu thẻ.
         await card('plan-152').evaluate((node) => node.scrollIntoView({ block: 'start' }));
         await until('it stays in sight', seen);
         assert.equal(await room().evaluate((node) => node.scrollWidth <= node.clientWidth), true, 'nothing is cut at the side');
      }
   } finally {
      await contentSize(work.app, work.pane, 1440, 900);
   }
});

test('the head says which code the PM reads and how old it is, and a press fetches it again', async () => {
   const sources = (await asked('pm.source')).length;
   await put(ROOMS.working);
   const reads = room().locator('[data-pm-reads]');
   await reads.getByText(/^reads main, fetched [45] min ago$/).waitFor();
   await reads.click();
   assert.deepEqual(await told('pm.source', sources + 1), [work.worktreeId]);
   await put(ROOMS.stale);
   await reads.getByText(/^main could not be fetched; this is from 3 h 1[01] min ago$/).waitFor();
   await room().locator('[data-stale]').getByText(/New jobs begin from the one that is here/).waitFor();
   await put({ ...ROOMS.stale, source: { ...ROOMS.stale.source, why: 'denied' } });
   await reads.getByText(/^the git account may not read main; this is from/).waitFor();
   await room().locator('[data-stale]').waitFor();
   await put(ROOMS.folder);
   await reads.getByText('reads your folder, at least 14 commits behind main', { exact: true }).waitFor();
   await put({ ...ROOMS.folder, source: { branch: 'main', why: 'folder' } });
   await reads.getByText('reads your own folder', { exact: true }).waitFor();
});

test('a job says its step, round and minutes, and a bot with nothing new is said to be quiet', async () => {
   await put(ROOMS.quiet);
   await jobs().first().getByText(/^Code: quiet for (9|10) min$/).waitFor();
   assert.match(await jobs().first().locator('[data-where]').innerText(), /^step 1 of 4 · round 2 · 2[23] min$/);
   assert.equal(await jobs().first().locator('.team-dots').count(), 0, 'it does not look busy');
   assert.match(await jobs().last().locator('[data-where]').innerText(), /^step 2 of 4 · [45] min$/);
   await room().locator('[data-quiet="job-140"]').getByText(/nothing new for/).waitFor();
   await button('Look at KV-140').click();
   await side().locator('[data-pm-thread="job-140"]').waitFor();
   await side().locator('[data-pm-now]').getByText(/quiet for/).waitFor();
   assert.equal(await side().locator('[data-pm-now] .team-dots').count(), 0, 'nor does its thread');
   // No command is known to run, so none is shown and there is nothing to stop. VI: Không biết có lệnh nào đang chạy nên không hiện lệnh nào và không có gì để ngắt.
   await told('flow.running');
   assert.equal(await side().locator('[data-stuck]').count(), 0);
   await side().getByRole('button', { name: 'Close' }).click();
   await work.app.evaluate(() => void (globalThis.pm.running = [{ id: 'run-7', step: 'c1', command: 'pnpm build --filter shop', since: Date.now() - 9 * 60_000, last: 'Collecting page data…' }]));
   await button('Look at KV-140').click();
   const stuck = side().locator('[data-stuck="c1"]');
   await stuck.getByText('pnpm build --filter shop', { exact: true }).waitFor();
   assert.match(await stuck.innerText(), /^Running for (9|10) min\s+pnpm build --filter shop\s+Last line, (9|10) min ago: “Collecting page data…”\s+Stop it, have Code try another way$/);
   await shot('5-lenh-dang-chay');
   await stuck.getByRole('button').click();
   assert.deepEqual(await told('flow.unstick'), ['job-140', 'c1', 'run-7']);
   await stuck.waitFor({ state: 'detached' });
   await work.app.evaluate(() => void (globalThis.pm.running = undefined));
   await side().getByRole('button', { name: 'Close' }).click();
});

// What git would say of a job. VI: Điều git sẽ nói về một việc.
const DIFF = 'diff --git a/src/cart/fee.ts b/src/cart/fee.ts\nindex 1..2 100644\n--- a/src/cart/fee.ts\n+++ b/src/cart/fee.ts\n@@ -1,2 +1,2 @@\n export const fee = 1;\n-export const old = 2;\n+export const zone = 3;\n';
test('what a job changed is read beside its card, before the merge and after it', async () => {
   const [now, lines, of] = merging('ask');
   await put(now, lines, { ...of, runs: of.runs.map((run) => ({ ...run, commit: merge.commit })), changes: { text: DIFF } });
   const see = card(merge.id).locator('[data-see-changes]');
   assert.match((await see.innerText()).replace(/\s+/g, ' '), /^See the changes \+212 ?−18$/);
   await see.click();
   const file = side().locator('[data-changed-file="src/cart/fee.ts"]');
   await file.getByText('export const zone = 3;').waitFor();
   assert.match((await file.locator('summary').innerText()).replace(/\s+/g, ' '), /^src\/cart\/fee\.ts ?\+1 ?−1$/);
   assert.deepEqual(await told('flow.changes'), ['job-140']);
   assert.equal(await side().getByRole('tab', { name: 'Changes' }).getAttribute('aria-selected'), 'true');
   await side().getByRole('button', { name: 'Close' }).click();
   // Only what stands in the way is a line of its own; what passed is one line, the rest is folded. VI: Chỉ thứ cản trở mới có dòng riêng; phần đạt gom một dòng, còn lại gấp lại.
   assert.deepEqual(await card(merge.id).locator('[data-fact]').allInnerTexts(), ['Code review: passed. No conflict with main.']);
   assert.equal(await card(merge.id).locator('[data-tech]').evaluate((node) => node.open), false);
});

test('a job that is over is one card, and the plan that was agreed to stays folded', async () => {
   const [over] = ROOMS.done.jobs;
   const agreed = plan('131', over.task.title, { newTask: 'Shop' });
   const lines = [
      { n: 301, kind: 'plan', plan: agreed }, { n: 302, kind: 'plan-end', plan: agreed.id, how: 'agreed', consent: { how: 'press', by: 'desktop' } }, { n: 303, kind: 'job', job: over.id, task: over.task, what: 'began' },
      { n: 304, kind: 'task', plan: agreed.id, job: over.id, why: w('Flowie chưa trả lời.', 'Flowie did not answer.') }, { n: 305, kind: 'job', job: over.id, task: over.task, what: 'merged' }, { n: 306, kind: 'job', job: over.id, task: over.task, what: 'done' },
   ].map((line) => ({ at: Date.now(), ...line }));
   await put(ROOMS.first);
   await work.pane.reload();
   await room().waitFor();
   await put(ROOMS.done, lines, { runs: [{ ...runOf(over), state: 'done', commit: merge.commit }], logs: { [over.id]: logOf(over) } });
   const given = room().locator('[data-given="plan-131"]');
   await given.getByText('You agreed').waitFor();
   assert.equal(await given.locator('[data-plan-do]').count(), 0);
   await button('See the plan again', given).click();
   await given.locator('[data-plan-do]').waitFor();
   const again = (await asked('pm.newTask')).length;
   await given.locator('[data-no-task]').getByText('The task was not made: Flowie did not answer. The job runs on without an id.').waitFor();
   await button('Try again', given).click();
   assert.deepEqual(await told('pm.newTask', again + 1), [work.worktreeId, 'plan-131', true]);
   const result = room().locator('[data-result="job-131"]');
   assert.match((await result.innerText()).replace(/\s+/g, ' '), /^Done: KV-131 .*Merged Pull request #12, into main Deploy Over at \d\d:\d\d, as the Deploy bot reports Took 47 min, 2 rounds of review See the changes See the thread/);
   assert.equal(await room().getByText(/was merged · see the thread/).count(), 0, 'the merge is told once');
   await result.getByText('Your own folder is still on the branch main. Flowie does not bring this change into it.').waitFor();
   // The window reads only lines newer than those it has, so the next tests begin from none. VI: Cửa sổ chỉ đọc dòng mới hơn dòng đã có, nên các bài sau bắt đầu lại từ không có dòng nào.
   await put(ROOMS.first);
   await work.pane.reload();
   await room().waitFor();
});

test('a deploy is let go by its button only, with the commit that was shown', async () => {
   const [first] = ROOMS.approve.jobs;
   await put(ROOMS.approve, JOURNAL, { runs: [runOf(first)], logs: { [first.id]: logOf(first) } });
   await until('it is first', async () => (await jobs().first().getAttribute('data-job')) === 'job-131');
   await until('one waits', async () => (await room().locator('[data-pm-counts]').innerText()) === '2 jobs, 1 for you');
   await room().locator('[data-pm-feed]').evaluate((box) => box.scrollTo(0, 0));
   await button('Look at KV-131').click();
   await until('the card has the keyboard', () => card('ask-1').evaluate((node) => node === document.activeElement));
   await card('ask-1').getByText('Only you can press this', { exact: true }).waitFor();
   await button('Deploy', card('ask-1')).click();
   assert.deepEqual(await told('flow.answer'), ['job-131', 'ask-1', 'yes', first.asks[0].commit, null]);
});

// Two jobs wait for a yes to a deploy at once. Every card names its own job, question and commit, whichever is first, and one that is gone takes no other
// along. VI: Hai việc cùng chờ duyệt deploy. Thẻ nào cũng nêu đúng việc, câu hỏi và commit của mình, dù việc nào đứng trước, và thẻ đã mất không kéo theo thẻ khác.
test('with two deploys waiting, each button lets go only the job of its own card', async () => {
   const [first, plain] = ROOMS.approve.jobs;
   const [one] = first.asks;
   // The second is asked by the deploy step itself. VI: Câu thứ hai do chính bước deploy hỏi.
   const second = { ...first, id: plain.id, task: plain.task, asks: [{ ...one, id: 'ask-2', why: 'start', commit: '9b2d7c1e04a65f38bb21c0d9e7a4f6512c3d8e90', title: w('Cho deploy KV-140?', 'Deploy KV-140?') }] };
   let count = (await asked('flow.answer')).length;
   const press = async (job, inside) => {
      const [{ id, commit, title }] = job.asks;
      await inside.getByText(title.en, { exact: true }).waitFor();
      await inside.getByText('Only you can press this', { exact: true }).waitFor();
      await button('Deploy', inside).click();
      assert.deepEqual(await told('flow.answer', ++count), [job.id, id, 'yes', commit, null]);
   };
   for (const order of [[first, second], [second, first]]) {
      await put({ ...ROOMS.approve, jobs: order }, JOURNAL, { runs: order.map(runOf), logs: Object.fromEntries(order.map((job) => [job.id, logOf(job)])) });
      await until('their order', async () => (await jobs().evaluateAll((all) => all.map(({ dataset }) => dataset.job))).join() === order.map(({ id }) => id).join());
      for (const job of order) {
         const [{ id }] = job.asks;
         await button(`Look at ${job.task.identifier}`).click();
         await until('its card has the keyboard', () => card(id).evaluate((node) => node === document.activeElement));
         await press(job, card(id));
         // The same card in the thread of the job. VI: Cùng thẻ đó trong luồng của việc.
         await jobs().filter({ hasText: job.task.identifier }).getByRole('button').first().click();
         assert.equal(await side().locator('[data-ask-card]').count(), 1, 'its thread has no card of another job');
         await press(job, side().locator(`[data-ask-card="${id}"]`));
         await side().getByRole('button', { name: 'Close' }).click();
      }
   }
   await put({ ...ROOMS.approve, jobs: [second, { ...first, state: 'run', asks: [] }] }, JOURNAL, { runs: [runOf(second)], logs: { [second.id]: logOf(second) } });
   await card('ask-1').waitFor({ state: 'detached' });
   await press(second, card('ask-2'));
   assert.equal((await asked('flow.answer')).length, count, 'one press, one answer');
});

// KV-140 at its merge: asked, on its way, and in the main branch. VI: KV-140 ở bước gộp: đang hỏi, đang gộp, và đã vào nhánh chính.
const PULL = { number: 12, url: 'https://github.com/acme/shop/pull/12', state: 'open' };
const merging = (state, more) => {
   const [job, other] = ROOMS.working.jobs;
   const steps = [...job.steps.slice(0, 2).map((step) => ({ ...step, state: 'done' })), { id: 'flowie:merge', role: 'gate', kind: 'gate', name: w('Gộp', 'Merge'), state }, { ...job.steps[3], state: 'idle' }];
   const one = { ...job, state: state === 'ask' ? 'ask' : 'run', now: undefined, steps, asks: state === 'ask' ? [{ ...merge, step: 'flowie:merge' }] : [], ...more };
   return [{ ...ROOMS.working, jobs: [one, other] }, [...JOURNAL.slice(0, 2), { n: 3, at: JOURNAL[1].at, kind: 'ask', job: one.id, ask: { ...merge, step: 'flowie:merge' } }], { runs: [runOf(one)], logs: { [one.id]: logOf(one) } }];
};
const overlapping = () => ({ overlaps: [{ job: 'job-131', task: ROOMS.working.jobs[1].task, files: ['src/orders/total.ts'] }] });
const note = w('Pull request #12: chờ “build”', 'Pull request #12: waits for “build”');
const onItsWay = (more) => merging('run', { pull: PULL, now: { step: 'flowie:merge', role: 'gate', words: note, since: 1 }, ...more });

test('a merge is let go by its own button only; why it was refused stays on the card, to press again', async () => {
   const [answers, sent] = [(await asked('flow.answer')).length, (await asked('pm.send')).length];
   await put(...merging('ask', overlapping()));
   const go = button('Merge', card(merge.id));
   await go.waitFor();
   assert.match(await jobs().first().innerText(), /waits for your merge/);
   assert.equal(await room().locator('[data-ask-job="job-140"]').innerText(), 'KV-140 waits for your merge.');
   await card(merge.id).getByText('Only you can press this', { exact: true }).waitFor();
   assert.equal(await card(merge.id).getByRole('button', { name: 'Stop the flow' }).count(), 0, 'its thread has that');
   // Typed words are for the PM. VI: Lời gõ là gửi cho PM.
   await input().click();
   await work.pane.keyboard.type('merge it');
   await work.pane.keyboard.press('Enter');
   await told('pm.send', sent + 1);
   assert.equal((await asked('pm.merge')).length, 0);
   // A notice of an earlier test goes by itself after some seconds; none may come from this press. VI: Thông báo của bài trước tự mất sau vài giây; lần bấm này không được sinh ra thông báo nào.
   await until('no notice is left', async () => (await work.pane.locator('[data-problem]').count()) === 0);
   await work.app.evaluate(() => void (globalThis.pm.fail = 'pm.merge'));
   await go.click();
   await card(merge.id).getByRole('alert').getByText('It could not be sent.', { exact: true }).waitFor();
   await until('it can be pressed again', async () => (await go.getAttribute('aria-disabled')) !== 'true');
   assert.equal(await work.pane.locator('[data-problem]').count(), 0, 'said on the card only');
   await work.app.evaluate(() => void (globalThis.pm.fail = undefined));
   await go.focus();
   await work.pane.keyboard.press('Enter');
   assert.deepEqual(await told('pm.merge', 2), [work.worktreeId, 'job-140', merge.id, merge.commit]);
   await until('the reason is gone', async () => (await card(merge.id).getByRole('alert').count()) === 0);
   // The thread has the same card. VI: Luồng việc có cùng thẻ đó.
   await jobs().first().getByRole('button').first().click();
   await side().locator('[data-pm-links] [data-meets]').getByText('meets KV-131 in 1 file: src/orders/total.ts').waitFor();
   const inThread = side().locator(`[data-ask-card="${merge.id}"]`);
   await button('Merge', inThread).click();
   assert.deepEqual(await told('pm.merge', 3), [work.worktreeId, 'job-140', merge.id, merge.commit]);
   assert.equal((await asked('flow.answer')).length, answers, 'a merge is no answer among others');
   // Sent back with the person's own words, and with nothing before they wrote any. VI: Trả lại kèm đúng lời của người dùng, chưa viết gì thì chưa gửi gì.
   await button('Send back', inThread).click();
   await until('the box has the keyboard', () => inThread.locator('[data-why]').evaluate((node) => node === document.activeElement));
   assert.equal(await button('Send to Code', inThread).getAttribute('aria-disabled'), 'true');
   await work.pane.keyboard.press('Escape');
   assert.equal(await inThread.locator('[data-why]').count(), 0, 'Escape closes the box');
   assert.equal(await side().count(), 1, 'and not the thread');
   await button('Send back', inThread).click();
   // The keys of the box for the PM. VI: Cùng phím với ô nhắn PM.
   await work.pane.keyboard.type('The button is too small');
   await work.pane.keyboard.press('Shift+Enter');
   await work.pane.keyboard.type('Make it 40 px');
   await work.pane.keyboard.press('Enter');
   assert.deepEqual(await told('flow.answer', answers + 1), ['job-140', merge.id, 'back', merge.commit, 'The button is too small\nMake it 40 px']);
   await side().getByRole('button', { name: 'Close' }).click();
});

// In each look the two cards that let something begin or go in: their button can be reached, and only a press on it counts.
// VI: Ở mỗi kiểu hiện, hai thẻ cho bắt đầu việc hoặc cho gộp: nút của chúng bấm tới được, và chỉ bấm nút mới tính.
test('light and dark, wide and narrow, in Vietnamese and English: only a press on the button begins a job or merges it', async () => {
   const count = async () => Promise.all(['pm.agree', 'pm.merge', 'flow.answer'].map(async (method) => (await asked(method)).length));
   const reached = (at) => until('the button can be pressed', () => at.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const whole = node.closest('[data-pm-room]');
      return whole.scrollWidth <= whole.clientWidth && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('button') === node;
   }));
   const type = async (words) => {
      const sent = (await asked('pm.send')).length;
      await input().click();
      await work.pane.keyboard.type(words);
      await work.pane.keyboard.press('Enter');
      await told('pm.send', sent + 1);
      await until('the box is empty', async () => (await input().inputValue()) === '');
   };
   const [at, , of] = merging('ask');
   try {
      for (const scheme of ['light', 'dark']) for (const lang of ['vi', 'en']) for (const wide of [1440, 620]) {
         await work.theme(scheme, lang);
         await contentSize(work.app, work.pane, wide, 900);
         const [go, merges] = lang === 'vi' ? ['Làm đi', 'Gộp'] : ['Go ahead', 'Merge'];
         const before = await count();
         await put(ROOMS.plan, JOURNAL.slice(0, 3));
         const yes = button(go, card('plan-152'));
         await yes.waitFor();
         await yes.scrollIntoViewIfNeeded();
         await reached(yes);
         await shot(`lam-di-${scheme}-${lang}-${wide}`);
         await type(lang === 'vi' ? 'gộp đi' : 'merge it');
         assert.deepEqual(await count(), before, 'words and a card in sight begin nothing here');
         await yes.scrollIntoViewIfNeeded();
         await yes.click();
         assert.deepEqual(await told('pm.agree', before[0] + 1), [work.worktreeId, { id: 'plan-152', rev: 1, hash: 'hash-152-1' }, null]);
         // Agreed to: folded, with nothing left to press a second time. VI: Đã đồng ý: thẻ gấp lại, không còn gì để bấm lần hai.
         await put(ROOMS.working, JOURNAL.slice(0, 6));
         await room().getByText(lang === 'vi' ? /^Bạn đã đồng ý/ : /^You agreed/).waitFor();
         assert.equal(await room().getByRole('button', { name: lang === 'vi' ? /^(Làm đi|Thôi)$/ : /^(Go ahead|Drop it)$/ }).count(), 0);
         await put(at, [], of);
         const press = button(merges, card(merge.id));
         await press.scrollIntoViewIfNeeded();
         await reached(press);
         await shot(`gop-${scheme}-${lang}-${wide}`);
         await type(lang === 'vi' ? 'gộp đi' : 'merge it');
         assert.deepEqual(await count(), [before[0] + 1, before[1], before[2]], 'words merge nothing');
         await press.scrollIntoViewIfNeeded();
         await press.click();
         assert.deepEqual(await told('pm.merge', before[1] + 1), [work.worktreeId, 'job-140', merge.id, merge.commit]);
         assert.deepEqual(await count(), [before[0] + 1, before[1] + 1, before[2]], 'one press, one call');
      }
   } finally {
      await work.theme('light', 'en');
      await contentSize(work.app, work.pane, 1440, 900);
   }
});

test('a press that finds the card closed says why in a notice', async () => {
   await put(...merging('ask'));
   await button('Merge', card(merge.id)).waitFor();
   const [next] = merging('run');
   // The window is not told; it finds out by reading again. VI: Cửa sổ không được báo; nó biết khi đọc lại.
   await work.app.evaluate((_, [at, desk]) => Object.assign(globalThis.pm, { fail: 'pm.merge', room: { ...at, desk } }), [JSON.parse(JSON.stringify(next)), work.worktreeId]);
   await button('Merge', card(merge.id)).click();
   await work.pane.getByText('It could not be sent.').first().waitFor();
   assert.equal(await card(merge.id).count(), 0);
   await work.app.evaluate(() => void (globalThis.pm.fail = undefined));
});

test('while it merges the room says what is waited for, and the thread has the pull request', async () => {
   // A job of its own with lines the window has not read. VI: Một việc riêng với những dòng cửa sổ chưa đọc.
   const own = { id: 'job-160', task: { identifier: 'KV-160', title: 'In phiếu giao hàng' } };
   const [now, , of] = onItsWay(own);
   const journal = [{ kind: 'ask', ask: merge }, { kind: 'answer', ask: merge.id, label: w('Gộp', 'Merge'), by: 'desktop' }, { kind: 'job', task: own.task, what: 'merged' }].map((line, index) => ({ n: 101 + index, at: Date.now(), job: own.id, ...line }));
   await put(now, journal.slice(0, 2), of);
   await jobs().first().getByText('merging · pull request #12: waits for “build”').waitFor();
   await room().getByText('You pressed “Merge” · see the thread').click();
   const link = side().locator('[data-pull="open"]');
   assert.equal(await link.innerText(), 'Pull request #12 · open');
   await work.app.evaluate(({ shell }) => { shell.openExternal = async (url) => void globalThis.pm.asked.push(['opened', url]); });
   await link.click();
   assert.deepEqual(await told('opened'), [PULL.url]);
   await room().locator('[data-merging]').getByRole('button', { name: 'Open pull request #12' }).click();
   assert.deepEqual(await told('opened', 2), [PULL.url]);
   await side().locator('[data-pm-now]').getByText('merging · pull request #12: waits for “build”').waitFor();
   await side().getByRole('tab', { name: 'Chart' }).click();
   await side().locator('[data-step="flowie:merge"][data-state="run"]').getByText('pull request #12: waits for “build”').waitFor();
   const [at, , more] = merging('done', { ...own, pull: { ...PULL, state: 'merged' } });
   await put(at, journal, more);
   await side().locator('[data-pull="merged"]').getByText('Pull request #12 · merged').waitFor();
   await room().getByText('KV-160 was merged · see the thread').waitFor();
   await side().getByRole('button', { name: 'Close' }).click();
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
   await side().locator('[data-step="rc"][data-state="run"]').getByText('reading the cancelling again').waitFor();
   assert.deepEqual(await side().locator('[data-step]').evaluateAll((all) => all.map(({ dataset }) => `${dataset.step} ${dataset.state}`)), ['c1 done', 'rc run', 'g1 idle', 'dep idle']);
   await side().getByRole('tab', { name: 'Messages' }).click();
   await button('Pause', side()).click();
   assert.deepEqual(await told('pm.pause'), [work.worktreeId, 'job-131']);
   // Drawn twice, so a button that lost the keyboard while it was under way would have lost it by now. VI: Đã vẽ hai lần, nên nút nào mất bàn phím trong lúc đang gửi thì tới đây đã mất.
   await work.pane.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
   assert.equal(await button('Pause', side()).evaluate((node) => node === document.activeElement), true, 'the button keeps the keyboard');
   await work.pane.keyboard.press('Escape');
   await until('the thread is closed', async () => (await side().count()) === 0);
   await until('the keyboard is back on its line', () => line.evaluate((node) => node === document.activeElement));
});

// Two coders side by side, two checks that wait for one of them each, and a review that sent the work back once.
// VI: Hai bot code chạy cùng lúc, hai bước kiểm mà mỗi bước chờ một bot, và một lần review trả việc về.
const branching = () => {
   const [, job] = ROOMS.working.jobs;
   const base = runOf(job);
   const step = (id, kind, name, state, more) => ({ id, kind, name: w(name, name), state, icon: 'code', agent: 'claude', access: 'edit', what: '', ...more });
   const steps = [step('ba', 'ba', 'BA', 'done'), step('c1', 'code', 'Code', 'run', { chatId: 'code-chat', worktreeId: work.worktreeId }), step('c2', 'code', 'Code 2', 'done'), step('rc', 'rc', 'Review', 'idle'), step('test', 'test', 'Test', 'done'), step('g1', 'gate', 'You approve', 'idle')];
   const link = (a, b) => ({ id: `${a}-${b}`, a, b, kind: 'ok' });
   const links = [link('ba', 'c1'), link('ba', 'c2'), link('c1', 'rc'), link('c2', 'test'), link('rc', 'g1'), link('test', 'g1'), { id: 'back', a: 'rc', b: 'c1', kind: 'fail', round: 2, rounds: 3, active: true, to: 'c1' }];
   const now = { ...job, steps: steps.map(({ id, kind, name, state }) => ({ id, role: id === 'c2' ? 'code-2' : id === 'c1' ? 'code' : kind, kind, name, state })), now: { step: 'c1', role: 'code', words: w('Đang sửa lỗi review tìm ra', 'Putting right what the review found'), since: job.startedAt } };
   const log = [...logOf(job), { n: 9, at: job.startedAt + 300_000, kind: 'report', step: 'rc', verdict: 'fail', text: 'Đơn đúng 5 kg bị tính thêm 4.000 đ.' }];
   return [{ ...ROOMS.working, jobs: [now] }, JOURNAL.slice(0, 2), { runs: [{ ...base, steps, links }], logs: { [job.id]: log } }];
};

test('the chart tells steps side by side, whom a step waits for and work that was sent back', async () => {
   await put(...branching());
   await until('the only job', async () => (await jobs().count()) === 1);
   await jobs().first().getByRole('button').first().click();
   await side().getByRole('tab', { name: 'Chart' }).click();
   const step = (id) => side().locator(`[data-step="${id}"]`);
   await step('rc').getByText('sent back', { exact: true }).waitFor();
   assert.deepEqual(await side().locator('[data-step]').evaluateAll((all) => all.map(({ dataset }) => `${dataset.step} ${'beside' in dataset}`)), ['ba false', 'c1 true', 'c2 true', 'rc true', 'test true', 'g1 false']);
   assert.match(await step('rc').innerText(), /after Code · Đơn đúng 5 kg/);
   assert.match(await step('test').innerText(), /after Code 2 · /);
   assert.doesNotMatch(await step('g1').innerText(), /after/, 'it waits for all just above it, as the line says');
   assert.match(await step('c1').innerText(), /putting right what the review found/);
   await side().getByText('Review sent it back to Code once. This is round 2 of at most 3.', { exact: true }).waitFor();
   assert.equal(await step('ba').getByRole('button').count(), 0, 'nothing to open');
   await side().getByRole('button', { name: 'Close' }).click();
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

test('a job at work, and one that waits for its merge, can be given up too, away from the merge and after a question', async () => {
   const stops = (await asked('flow.stop')).length;
   const question = work.pane.getByRole('alertdialog');
   for (const [at, [state, job]] of [[ROOMS.working, 'job-140'], [merging('ask'), 'job-140']].entries()) {
      await put(...[state].flat());
      await room().locator(`[data-job="${job}"]`).getByRole('button').first().click();
      const give = button('Give up', side());
      await give.waitFor();
      assert.equal(await side().locator('[data-ask-card]').getByRole('button', { name: 'Give up' }).count(), 0, 'not beside the merge');
      await shot(`give-up-${at}`);
      await give.click();
      await question.getByText('Give up KV-140?').waitFor();
      assert.equal((await asked('flow.stop')).length, stops + at, 'nothing before the yes');
      await button('Give up', question).click();
      assert.deepEqual(await told('flow.stop', stops + at + 1), [job]);
      await side().getByRole('button', { name: 'Close' }).click();
   }
});

test('a plan says at once what keeps this computer from merging, also when nothing else is asked, and a press looks again', async () => {
   const sources = (await asked('pm.source')).length;
   const unready = w('GitHub CLI (gh) chưa đăng nhập. Chạy `gh auth login` trong terminal.', 'The GitHub CLI (gh) is not signed in. Run `gh auth login` in a terminal.');
   const at = (sample) => ({ ...sample, source: { ...sample.source, locked: 'unknown', unready } });
   await put(at(ROOMS.plan), JOURNAL.slice(0, 3));
   const line = card('plan-152').locator('[data-plan-unready]');
   await line.getByText('This computer cannot merge yet: The GitHub CLI (gh) is not signed in. Run `gh auth login` in a terminal. The bots can still work up to the merge.', { exact: true }).waitFor();
   await shot('unready');
   await button('Check again', card('plan-152')).click();
   assert.deepEqual(await told('pm.source', sources + 1), [work.worktreeId]);
   // With the choice of commands on the card it is said once, with one button. VI: Khi thẻ có cả phần chọn cách chạy lệnh thì vẫn nói một lần, với một nút.
   await put(at(ROOMS.choose), JOURNAL.slice(0, 3));
   await card('plan-152').locator('[data-lock="unknown"]').waitFor();
   assert.deepEqual([await line.count(), await button('Check again', card('plan-152')).count()], [1, 1]);
   await put(ROOMS.plan, JOURNAL.slice(0, 3));
   await line.waitFor({ state: 'detached' });
});

test('the first time the code is fetched the room says so, and what becomes of a message sent meanwhile', async () => {
   const { source: _, ...first } = ROOMS.first;
   await put({ ...first, fetching: true });
   await room().getByText('Fetching the code for the first time…', { exact: true }).waitFor();
   assert.equal(await room().locator('[data-pm-holds]').count(), 0);
   const [opens, sent] = [(await asked('pm.open')).length, (await asked('pm.send')).length];
   await work.app.evaluate(() => void (globalThis.pm.hold = true));
   await say('ai:resync', true);
   await told('pm.open', opens + 1);
   await input().click();
   await work.pane.keyboard.type('hello');
   await work.pane.keyboard.press('Enter');
   await room().getByText('This is sent once the code is here.', { exact: true }).waitFor();
   await shot('first-fetch');
   assert.equal((await asked('pm.send')).length, sent);
   await work.app.evaluate(() => {
      globalThis.pm.hold = false;
      globalThis.pm.release();
   });
   assert.equal((await told('pm.send', sent + 1))[1], 'hello');
   await put(ROOMS.working);
   await room().locator('[data-pm-reads="first"]').waitFor({ state: 'detached' });
   assert.equal(await room().locator('[data-pm-holds]').count(), 0);
});

test('the card of a deploy says what its bot will do: short words at once, long ones behind a press', async () => {
   const [job, ...others] = ROOMS.approve.jobs;
   const told = (brief) => put({ ...ROOMS.approve, jobs: [{ ...job, asks: [{ ...job.asks[0], brief }] }, ...others] }, JOURNAL);
   await told('Run `deploy.ps1 staging`, then open the home page and look for errors.');
   const words = card('ask-1').locator('[data-deploy-brief]');
   await words.getByText('What the deploy bot will do', { exact: true }).waitFor();
   await words.getByText('Run `deploy.ps1 staging`, then open the home page and look for errors.', { exact: true }).waitFor();
   await shot('deploy-short');
   const long = 'Copy the files to the server. '.repeat(20).trim();
   await told(long);
   await until('it is folded', () => words.evaluate((node) => node.tagName === 'DETAILS' && !node.open));
   await words.locator('summary').click();
   await words.getByText(long, { exact: true }).waitFor();
   await told(undefined);
   await words.waitFor({ state: 'detached' });
});

test('a job that stopped by an error is run again from its thread', async () => {
   const [job] = ROOMS.working.jobs;
   await put({ ...ROOMS.working, jobs: [{ ...job, state: 'broken', now: undefined, steps: job.steps.map((step, at) => (at ? step : { ...step, state: 'fail' })) }] });
   await button('Look at KV-140').click();
   await button('Run again', side()).click();
   assert.deepEqual(await told('pm.resume', 2), [work.worktreeId, 'job-140']);
   await side().getByRole('button', { name: 'Close' }).click();
});

// The chat of a bot at work, which asks to run a command. VI: Chat của một bot đang làm, xin chạy một lệnh.
const REQUEST = { kind: 'approval', id: 'run-1', toolName: 'Bash', input: { command: 'npm test -- orders', description: 'Runs the tests of the orders' }, lasts: 'like', state: 'pending' };
const asking = () => {
   const [job, ...rest] = ROOMS.working.jobs;
   const waits = { ...job, steps: job.steps.map((step, at) => (at ? step : { ...step, state: 'ask', chatId: 'code-chat', worktreeId: work.worktreeId })) };
   return { at: { ...ROOMS.working, jobs: [rest[0], job, rest[1]] }, more: { runs: [runOf(waits)], logs: { [job.id]: logOf(job).slice(0, 2) } } };
};
const say = (channel, ...values) => work.app.evaluate(({ webContents }, [name, rest]) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send(name, ...rest), [channel, values]);

// Claude Code runs commands with PowerShell on Windows. VI: Trên Windows, Claude Code chạy lệnh bằng PowerShell.
const POWERSHELL = { ...REQUEST, toolName: 'PowerShell', input: { command: 'Remove-Item -Recurse test', description: 'Removes the old results' }, lasts: undefined };
test('a command of PowerShell has the same card, and a yes that reaches further than its words is not offered', async () => {
   const { at, more } = asking();
   const kept = await work.app.evaluate((_, request) => { const was = globalThis.pm.request; globalThis.pm.request = request; return was; }, POWERSHELL);
   await put(at, JOURNAL.slice(0, 2), more);
   await jobs().first().getByText(/Code asks to run: Remove-Item -Recurse test/).waitFor();
   const request = room().locator('[data-pm-feed] [data-card="run-1"]');
   assert.equal(await request.getByRole('heading').innerText(), 'Let Code run this command?');
   assert.deepEqual(await request.getByRole('button').allInnerTexts(), ['Run it', 'No']);
   assert.equal(await room().locator('[data-line="bot"] [data-ask-job="job-140"]').innerText(), 'KV-140: Code needs to run a command.');
   await work.app.evaluate((_, request) => void (globalThis.pm.request = request), kept);
   await say('ai:chat:record', 'code-chat', REQUEST);
   await jobs().first().getByText(/Code asks to run: npm test -- orders/).waitFor();
});

test('the card of a command is as wide as a card of the PM in a narrow room', async () => {
   const { at, more } = asking();
   await put({ ...at, jobs: [ROOMS.approve.jobs[0], at.jobs[1]] }, JOURNAL, more);
   await contentSize(work.app, work.pane, 620, 900);
   const wide = async (id) => (await room().locator(`[data-pm-feed] [data-card="${id}"]`).boundingBox()).width;
   await until('both are as wide', async () => Math.abs((await wide('run-1')) - (await wide('ask-1'))) < 2);
   await contentSize(work.app, work.pane, 1440, 900);
});

test('a bot that asks to run a command is answered in the talk, or in its thread', async () => {
   const { at, more } = asking();
   await put(at, JOURNAL.slice(0, 2), more);
   await jobs().first().getByText(/Code asks to run: npm test -- orders/).waitFor();
   assert.equal(await jobs().first().getAttribute('data-job'), 'job-140', 'it is first');
   assert.equal(await room().locator('[data-pm-counts]').innerText(), '3 jobs, 1 for you');
   assert.equal(await room().locator('[data-head-bot="code"] [data-bot-picture="ask"]').count(), 1, 'the head does not draw it asleep');
   assert.equal(await work.pane.locator('[data-reply-card]').count(), 0);
   // The talk says it too, with what the bot wrote about it. VI: Cuộc trò chuyện cũng nói, kèm điều bot đã ghi.
   await button('Answer KV-140').click();
   const request = room().locator('[data-pm-feed] [data-card="run-1"]');
   assert.equal(await room().locator('[data-line="bot"] [data-ask-job="job-140"]').innerText(), 'KV-140: Code needs to run the tests.');
   assert.equal(await request.locator('[data-bot-why]').innerText(), 'Code wrote: “Runs the tests of the orders”. It runs in the branch of this job.');
   assert.equal(await side().count(), 0);
   await until('the request has the keyboard', () => request.evaluate((node) => node === document.activeElement));
   // One title and three buttons, which say how far a yes reaches; what is not known for certain is not offered. VI: Một tiêu đề và ba nút, nói rõ lời đồng ý rộng tới đâu; điều chưa biết chắc thì không mời chọn.
   assert.equal(await request.getByRole('heading').innerText(), 'Let Code run this command?');
   assert.deepEqual(await request.getByRole('button').allInnerTexts(), ['Run it', 'Commands like it for Code’s whole session', 'No']);
   assert.equal(await request.getByRole('textbox').count(), 0);
   await room().locator('[data-line="bot"]').getByRole('button', { name: 'KV-140' }).click();
   await side().locator('[data-bot-card="run-1"]').waitFor();
   assert.equal(await side().locator('[data-pm-now]').count(), 0, 'nothing says that it is at work');
   // Typed words go to the PM and answer nothing. VI: Lời gõ đi tới PM và không trả lời yêu cầu nào.
   const sent = (await asked('pm.send')).length;
   await input().click();
   await work.pane.keyboard.type('yes, run it');
   await work.pane.keyboard.press('Enter');
   await told('pm.send', sent + 1);
   assert.equal((await asked('chat:answer')).length, 0);
   await request.getByRole('button', { name: 'Run it', exact: true }).click();
   const [chatId, id, answer] = await told('chat:answer');
   assert.deepEqual([chatId, id, answer.decision], ['code-chat', 'run-1', 'allow']);
   await say('ai:chat:record', 'code-chat', { ...REQUEST, state: 'allowed' });
   await say('ai:chat:state', 'code-chat', { ...(await work.app.evaluate(() => globalThis.pm.chat)), status: 'working' });
   await until('it runs again', async () => (await room().locator('[data-pm-counts]').innerText()) === '3 jobs');
   assert.equal(await request.count(), 0);
   await until('the keyboard stays in the room', () => room().evaluate((node) => node.contains(document.activeElement)));
   // The next one comes while the window looks on. VI: Yêu cầu kế tiếp tới khi cửa sổ đang mở.
   await say('ai:chat:record', 'code-chat', { ...REQUEST, id: 'run-2', input: { command: 'npm run lint' }, lasts: undefined });
   await say('ai:chat:state', 'code-chat', await work.app.evaluate(() => globalThis.pm.chat));
   const next = side().locator('[data-bot-card="run-2"]');
   await next.waitFor();
   assert.deepEqual(await next.getByRole('button').allInnerTexts(), ['Run it', 'No']);
   await next.getByRole('button', { name: 'No', exact: true }).click();
   assert.equal((await told('chat:answer', 2))[2].decision, 'deny');
   await side().getByRole('button', { name: 'Close' }).click();
   await say('ai:chat:record', 'code-chat', { ...REQUEST, id: 'run-2', state: 'denied' });
});

test('the choice picked on the card goes with the typed words, in a field of its own', async () => {
   await put(ROOMS.first);
   await put(ROOMS.choose);
   const at = card('plan-152');
   await at.getByRole('radio', { name: 'Ask me each time' }).check();
   const send = async (words) => {
      const sent = (await asked('pm.send')).length;
      await input().click();
      await work.pane.keyboard.type(words);
      await work.pane.keyboard.press('Enter');
      return (await told('pm.send', sent + 1)).slice(1);
   };
   assert.deepEqual(await send('go ahead'), ['go ahead', [], { id: 'plan-152', rev: 1, hash: 'hash-152-1' }, 'ask']);
   // Chosen already, or no card in sight: nothing goes with it. VI: Đã chọn rồi, hoặc không có thẻ nào đang hiện: không gửi kèm gì.
   await put(ROOMS.plan);
   await at.locator('[data-plan-choice]').waitFor({ state: 'detached' });
   assert.equal((await send('go ahead'))[3], null);
   await put(ROOMS.working);
   await at.waitFor({ state: 'detached' });
   assert.deepEqual((await send('go ahead')).slice(2), [null, null]);
});

test('the head has the bots at work, also the last of a large team', async () => {
   const [job] = ROOMS.working.jobs;
   const team = [...ROOMS.working.team.slice(0, 5), { ...ROOMS.working.team[3], id: 'rs', kind: 'rs', name: w('Review bảo mật', 'Security review') }, ROOMS.working.team[5]];
   await put({ ...ROOMS.working, team, jobs: [{ ...job, now: { ...job.now, step: 'dep', role: 'dep' } }] });
   const heads = () => room().locator('[data-head-bot]').evaluateAll((all) => all.map((one) => `${one.dataset.headBot} ${one.innerText.trim()}`));
   await until('Deploy is there', async () => (await heads()).join() === 'ba Analyst,code Code,code-2 Code 2,rc Review,dep Deploy');
});

test('a small change is read on the merge card of a small job, a large one behind its button', async () => {
   for (const [plus, count] of [[3, 1], [30, 0]]) {
      const [now, lines, of] = merging('ask', { flow: 'Việc nhỏ' });
      now.jobs[0].asks = [{ ...now.jobs[0].asks[0], merge: { into: 'main', plus, minus: 1 } }];
      await put(now, lines, { ...of, changes: { text: DIFF } });
      await card(merge.id).getByRole('button', { name: 'Merge', exact: true }).waitFor();
      await until(`${plus} lines`, async () => (await card(merge.id).locator('[data-few]').count()) === count && (await card(merge.id).locator('[data-see-changes]').count()) === 1 - count);
   }
});

test('the deploy after a merge names the pull request that is in', async () => {
   const [job] = ROOMS.approve.jobs;
   await put({ ...ROOMS.approve, jobs: [{ ...job, pull: { ...PULL, state: 'merged', into: 'main' } }] });
   await card('ask-1').getByText('Pull request #12 is in main.', { exact: true }).waitFor();
});

// A step that stopped twice.
// VI: Một bước dừng hai lần.
const STUCK = { id: 'ask-9', at: Date.now(), step: 'c1', why: 'stuck', title: w('Code dừng hai lần. Làm gì tiếp?', 'Code stopped twice. What next?'), text: w('Phần đã làm còn nguyên.', 'What was done is still there.'), facts: [], options: [{ id: 'again', main: true, label: w('Chạy lại', 'Run it again') }, { id: 'agent:codex', label: w('Codex làm tiếp', 'Codex goes on') }, { id: 'me', label: w('Tôi tự xử lý', 'I will deal with it') }, { id: 'stop', label: w('Dừng', 'Stop it') }] };
const stopped = () => { const [job, ...rest] = ROOMS.working.jobs; return { ...ROOMS.working, jobs: [{ ...job, state: 'broken', now: undefined, asks: [STUCK], steps: job.steps.map((step, at) => (at ? step : { ...step, state: 'fail' })) }, ...rest] }; };

test('a step that stopped twice asks with the choices of the app', async () => {
   const answers = (await asked('flow.answer')).length;
   await put(stopped());
   await jobs().filter({ hasText: 'KV-140' }).getByRole('button').first().click();
   await side().locator('[data-ask-card="ask-9"]').waitFor();
   assert.equal(await button('Run again', side()).count(), 0, 'the question has that choice already');
   await button('Codex goes on', side().locator('[data-ask-card="ask-9"]')).click();
   assert.deepEqual((await told('flow.answer', answers + 1)).slice(0, 3), ['job-140', 'ask-9', 'agent:codex']);
   await side().getByRole('button', { name: 'Close' }).click();
});

test('a pull request the service keeps open is a press away, and nothing there merges it', async () => {
   await work.app.evaluate(({ shell }) => { shell.openExternal = async (url) => void globalThis.pm.asked.push(['opened', url]); });
   const ask = { id: 'ask-10', at: Date.now(), step: 'flowie:merge', why: 'stuck', facts: [], title: w('Pull request #12 vẫn chưa được gộp. Bạn xem giúp?', 'Pull request #12 is still not merged. Can you look?'), text: w('Mở nó để xem còn thiếu gì.', 'Open it to see what is missing.'), options: [{ id: 'again', label: w('Hiện lại thẻ gộp', 'Show the merge card again') }, { id: 'stop', label: w('Dừng luồng', 'Stop the flow') }] };
   const [at, , of] = merging('ask', { pull: PULL, asks: [ask] });
   const opens = (await asked('opened')).length;
   await put(at, [...JOURNAL.slice(0, 2), { n: 3, at: JOURNAL[1].at, kind: 'ask', job: 'job-140', ask }], of);
   await button('Open pull request #12', card('ask-10')).click();
   assert.deepEqual(await told('opened', opens + 1), [PULL.url]);
   assert.equal(await button('Merge', card('ask-10')).count(), 0);
});

test('questions are answered by their buttons, and a PM out of usage changes agent', async () => {
   await put(ROOMS.trouble);
   const about = (job) => room().locator(`[data-ask-job="${job}"]`);
   await until('why it stands still', async () => (await about('job-140').innerText()) === 'KV-140 stands still: no usage left.');
   assert.equal(await about('job-147').innerText(), 'KV-147 needs a decision from you.');
   await about('job-147').getByRole('button', { name: 'KV-147' }).click();
   await side().getByText('Trang đơn hàng mở chậm').first().waitFor();
   await side().getByRole('button', { name: 'Close' }).click();
   // Each way on says what it costs. VI: Mỗi cách đi tiếp nói rõ cái giá của nó.
   await card('ask-2').getByRole('button', { name: 'Codex goes on' }).getByText('Another bot reads what was done and goes on; it uses your Codex usage.').waitFor();
   await card('ask-2').getByRole('button', { name: 'Wait until 14:00' }).getByText('The same bot goes on, with nothing to read again.').waitFor();
   assert.equal(await button('Answer KV-140').innerText(), 'Choose');
   // A job without a number goes by its title. VI: Việc không có mã thì gọi bằng tên.
   const [, other] = ROOMS.trouble.jobs;
   await put({ ...ROOMS.trouble, jobs: [ROOMS.trouble.jobs[0], { ...other, task: { title: other.task.title } }] });
   await until('it is called by its title', async () => (await about('job-147').innerText()) === 'Trang đơn hàng mở chậm needs a decision from you.');
   // One that is closed does not say any more that the job waits. VI: Câu đã đóng thì không còn nói là việc đang chờ.
   await put(ROOMS.working, JOURNAL);
   await until('it is only named', async () => (await about('job-131').innerText()) === 'About KV-131.');
   await put(ROOMS.trouble);
   await button('Answer KV-147').click();
   const answers = (await asked('flow.answer')).length;
   await button('One more round for Code', card('ask-3')).click();
   assert.deepEqual((await told('flow.answer', answers + 1)).slice(0, 3), ['job-147', 'ask-3', 'more']);
   await put(ROOMS.pmLimit);
   await room().locator('[data-pm-bar="limit"]').getByText(/what you write waits\.$/).waitFor();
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
   assert.deepEqual(set, { access: 'ask' }, 'the agent goes on following the flow');
   await side().locator('[data-pm-role="code"]').getByText('Lower access takes effect at once.').waitFor();
   await side().locator('[data-pm-commands]').getByRole('radio', { name: /^Run by itself/ }).click();
   assert.deepEqual(await told('pm.commands'), [work.worktreeId, 'alone']);
   // Another agent keeps an access the person chose, and brings none along where the project decides. VI: Đổi agent thì giữ mức người dùng đã chọn, và không mang theo mức nào khi dự án quyết định.
   for (const [at, own] of [true, undefined].entries()) {
      await put({ ...ROOMS.working, team: ROOMS.working.team.map((one) => (one.id === 'code' ? { ...one, agent: 'codex', access: 'ask', set: { agent: 'codex', ...(own && { access: 'ask' }) } } : one)) });
      await until('the access shown', async () => (await side().locator('[data-pm-role="code"]').getByLabel('Access').inputValue()) === (own ? 'ask' : ''));
      await side().locator('[data-pm-role="code"]').getByLabel('Agent').selectOption('claude');
      const [, , sent] = await told('pm.team', at + 2);
      assert.deepEqual([sent.agent, sent.access], ['claude', own && 'ask']);
   }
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
   // A slow machine draws one more step before the word arrives, so the mark is taken once nothing moved for eight beats (beat.ts), counted in the page: a page that is
   // busy is late with these too, while a clock outside it would take that for standing still. VI: Máy chậm còn vẽ thêm một nhịp trước khi lời báo tới, nên chỉ lấy mốc khi đã
   // VI: qua tám nhịp (beat.ts) mà không gì chuyển động, đếm ngay trong trang: trang bận thì các nhịp này cũng trễ theo, còn đồng hồ bên ngoài sẽ tưởng là đã đứng yên.
   const beats = () => work.pane.evaluate(() => new Promise((done) => { let left = 8; const timer = setInterval(() => { if (--left) return; clearInterval(timer); done(); }, 125); }));
   let still;
   await until('the dots stop', async () => {
      const before = await time();
      await beats();
      return (still = await time()) === before;
   });
   await beats();
   assert.equal(await time(), still);
   await seen(true);
   await until('they move again', async () => (await time()) !== still);
});

test('with a thread open beside the talk, the name of the room and where its jobs stand are still read whole', async () => {
   const [, job] = ROOMS.working.jobs;
   await put(ROOMS.working, [], { runs: [runOf(job)], logs: { [job.id]: logOf(job) } });
   await contentSize(work.app, work.pane, 1280, 800);
   await jobs().filter({ hasText: 'KV-131' }).getByRole('button').first().click();
   await side().waitFor();
   const cut = () => room().evaluate((node) => [...node.querySelectorAll('h2 .truncate, [data-pm-counts], [data-job] .truncate')].filter((one) => one.scrollWidth > one.clientWidth + 1 && !one.closest('[data-pm-side]')).map((one) => one.textContent));
   await until('nothing is cut', async () => (await cut()).length === 0);
   await side().getByRole('button', { name: 'Close' }).click();
   await contentSize(work.app, work.pane, 1440, 900);
});

test('the line of the room in the list is the PM, with its dots and what waits', async () => {
   const { pane } = work;
   const row = tabRows(pane, 'flow').first();
   await put(ROOMS.first);
   await until('it is free', async () => (await row.getAttribute('data-state')) === null);
   assert.equal(await row.locator('.team-dots').count(), 0);
   await put(ROOMS.working);
   await row.getByRole('button', { name: /^PM\s*3 jobs$/ }).waitFor();
   assert.equal(await row.locator('.team-dots').count(), 1);
   assert.equal(await row.locator('[data-bot-picture="wait"]').count(), 1);
   await put(ROOMS.approve, JOURNAL);
   await row.locator('[data-pm-waits]').getByText('1 for you', { exact: true }).waitFor();
   assert.equal(await row.locator('[data-bot-picture="ask"]').count(), 1);
   assert.equal(await row.locator('.team-dots').count(), 0);
   // A bot's own request counts here too. VI: Yêu cầu của chính bot cũng được tính ở đây.
   const { at, more } = asking();
   // Its chat is known by now, so a new request comes as the daemon sends it. VI: Lúc này chat của nó đã được biết, nên yêu cầu mới tới như daemon gửi.
   await put(at, JOURNAL.slice(0, 2), more);
   await row.getByRole('button', { name: /^PM\s*3 jobs$/ }).waitFor();
   await say('ai:chat:record', 'code-chat', { ...REQUEST, id: 'run-3' });
   await row.getByRole('button', { name: /3 jobs, 1 for you/ }).waitFor();
   await say('ai:chat:record', 'code-chat', { ...REQUEST, id: 'run-3', state: 'denied' });
   await row.getByRole('button', { name: /^PM\s*3 jobs$/ }).waitFor();
   const filter = pane.locator('[data-list-filter]');
   await filter.fill('pm');
   await pane.locator('[data-found="1"]').waitFor();
   assert.equal(await row.isVisible(), true);
   await filter.fill('');
   assert.equal(await row.getByRole('button', { name: 'Close PM' }).count(), 1);
   // The shared desk has no project and so no PM. VI: Bàn chung không có dự án nên không có PM.
   await pane.getByRole('button', { name: 'Shared desk', exact: true }).first().click();
   await openMenu(pane, 'Team');
   await pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   const other = tabRows(pane, 'flow', 'Team');
   await other.waitFor();
   assert.equal(await other.locator('[data-bot-picture]').count(), 0);
   await other.hover();
   await other.getByRole('button', { name: 'Close Team' }).click();
   const opens = (await asked('pm.open')).length;
   await row.getByRole('button').first().click();
   await room().waitFor();
   await told('pm.open', opens + 1);
});

test('a project shows its PM in the list before its room is open, and the room opens there', async () => {
   const { pane } = work;
   await put(ROOMS.approve, JOURNAL);
   await openMenu(pane, 'Terminal');
   await pane.locator('[data-launcher]').getByText('New terminal', { exact: true }).first().click();
   await tabRows(pane, 'terminal').first().waitFor();
   const row = tabRows(pane, 'flow').first();
   await row.hover();
   await row.getByRole('button', { name: 'Close PM' }).click();
   // The tile slides out first. VI: Ô trượt ra trước đã.
   await room().waitFor({ state: 'detached' });
   const closed = pane.locator(`[data-pm-row="${work.worktreeId}"]`);
   await closed.locator('[data-pm-waits]').getByText('1 for you', { exact: true }).waitFor();
   assert.equal(await pane.locator('[data-pm-row]').count(), 1, 'the shared desk has none');
   const top = (await closed.boundingBox()).y;
   // Before the daemon told of the rooms the line is there too: one that came later would move the list under a press. VI: Trước khi daemon cho biết các phòng, dòng này cũng đã có: nếu hiện trễ, nó làm danh sách nhảy ngay lúc bấm.
   await work.app.evaluate(() => void (globalThis.pm.room = undefined));
   await say('flow:changed');
   await closed.locator('[data-pm-waits]').waitFor({ state: 'detached' });
   assert.equal((await closed.boundingBox()).y, top);
   const named = structuredClone(ROOMS.approve);
   await put({ ...named, pm: { ...named.pm, name: { vi: 'An', en: 'An' } } }, JOURNAL);
   await closed.getByText(/^An\b/).first().waitFor();
   await put(ROOMS.approve, JOURNAL);
   await closed.getByText(/^PM\b/).first().waitFor();
   await shot('pm-row-closed');
   // Folded, the project itself says what waits. VI: Thu gọn thì chính dòng dự án cho biết có gì đang chờ.
   const head = pane.locator(`[data-go-desk="${work.worktreeId}"]`);
   assert.equal(await head.locator('[data-pm-waits]').count(), 0);
   await pane.locator(`[data-fold="${work.worktreeId}"]`).click();
   await head.locator('[data-pm-waits]').getByText('1 for you', { exact: true }).waitFor();
   await shot('pm-row-folded');
   await pane.locator(`[data-fold="${work.worktreeId}"]`).click();
   await closed.click();
   await room().waitFor();
   assert.equal(await closed.count(), 0);
   assert.equal((await row.boundingBox()).y, top, 'above the terminal, where it stood');
   await pane.getByRole('button', { name: /^Close Terminal/ }).first().click({ force: true });
});

test('after the daemon started again nothing is sent before the PM is open, and the words stay', async () => {
   // Its chat is known all the while. VI: Chat của phòng lúc nào cũng đã biết.
   await put(ROOMS.working, JOURNAL.slice(0, 2));
   const [opens, sent] = [(await asked('pm.open')).length, (await asked('pm.send')).length];
   await work.app.evaluate(() => void (globalThis.pm.hold = true));
   await say('ai:resync', true);
   await told('pm.open', opens + 1);
   await input().click();
   await work.pane.keyboard.type('still there?');
   await work.pane.keyboard.press('Enter');
   await work.pane.waitForTimeout(500);
   assert.equal((await asked('pm.send')).length, sent);
   assert.equal(await input().inputValue(), 'still there?');
   assert.equal((await asked('pm.open')).length, opens + 1, 'one opening is enough');
   await work.app.evaluate(() => {
      globalThis.pm.hold = false;
      globalThis.pm.release();
   });
   assert.equal((await told('pm.send', sent + 1))[1], 'still there?');
   await until('the box is empty', async () => (await input().inputValue()) === '');
});

// Two jobs at work, one of them merging, with its thread open: everything in the room that ever repeats is in sight.
// VI: Hai việc đang chạy, một việc đang gộp, với luồng của nó mở: mọi thứ có thể lặp lại trong phòng đều đang hiện.
const busy = async () => {
   await put(...onItsWay());
   await until('two at work', async () => (await room().locator('[data-pm-counts]').innerText()) === '2 jobs');
   if (!(await side().count())) await jobs().first().getByRole('button').first().click();
   await side().locator('[data-pm-now] .team-dots').waitFor();
};

test('with less motion nothing moves, and where each job stands can still be seen', async () => {
   const { pane } = work;
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   try {
      await busy();
      const still = async (what) => assert.deepEqual(await pane.evaluate(() => document.getAnimations().filter(({ playState }) => playState !== 'finished').map((one) => `${one.animationName ?? one.transitionProperty} ${one.effect.target.className}`)), [], what);
      const seen = () => room().evaluate((node) => [...node.querySelectorAll('.team-dots i, [data-bot-picture] i')].map((one) => getComputedStyle(one).opacity + getComputedStyle(one).backgroundPosition).join());
      await until('what came in has settled', () => pane.evaluate(() => document.getAnimations().every(({ playState }) => playState === 'finished')));
      const was = await seen();
      await pane.waitForTimeout(700);
      assert.equal(await seen(), was);
      await still('two jobs at work');
      assert.deepEqual(await jobs().evaluateAll((all) => all.map(({ dataset }) => dataset.state)), ['run', 'run']);
      assert.equal(await jobs().locator('[data-bot-picture="work"]').count(), 2);
      assert.equal(await jobs().first().locator('.team-dots').isVisible(), true, 'the dots stand still, they do not go');
      assert.match(await jobs().first().innerText(), /merging · pull request #12: waits for “build”/);
      if (EVIDENCE) await shot('giam-chuyen-dong');
      await button('Close', side()).click();
      // The card a button leads to is marked by a line that does not move. VI: Thẻ mà nút dẫn tới được đánh dấu bằng một đường viền đứng yên.
      await put(...merging('ask'));
      await button('Look at KV-140').click();
      await until('the card is marked', () => card(merge.id).evaluate((node) => node === document.activeElement));
      await still('a card that waits');
      assert.match(await jobs().first().innerText(), /waits for your merge/);
      assert.equal(await jobs().first().locator('[data-bot-picture="ask"]').count(), 1);
   } finally {
      await pane.emulateMedia({ reducedMotion: 'no-preference' });
   }
});

// The same room with and without its motion, by the processor time of all processes of the app, so an idle app and a slow machine count for
// nothing. Motion is asked for by name, as the computers of CI have it turned off in Windows. The quietest of three rounds each way, as other work can only add to them. VI: Cùng một phòng khi có và không có chuyển động, đo bằng thời gian xử lý của
// VI: mọi tiến trình của app, nên phần app chạy không và máy chậm không bị tính. Chuyển động được bật rõ ràng, vì máy CI tắt nó trong Windows. Mỗi bên lấy lượt thấp nhất trong ba lượt, vì việc khác chỉ có thể cộng thêm.
test('what moves in the room takes less than 3% of one core', async () => {
   const { pane } = work;
   const used = () => work.app.evaluate(({ app }) => app.getAppMetrics().reduce((all, { cpu }) => all + cpu.cumulativeCPUUsage, 0));
   const share = async () => {
      await pane.waitForTimeout(1000);
      const [from, since] = [await used(), performance.now()];
      await pane.waitForTimeout(8000);
      return ((await used()) - from) / (performance.now() - since) * 100_000;
   };
   await busy();
   const [moving, still] = [[], []];
   for (let round = 0; round < 3; round += 1) {
      await pane.emulateMedia({ reducedMotion: 'no-preference' });
      const lit = () => room().locator('.team-dots i').evaluateAll((all) => all.map((one) => getComputedStyle(one).opacity).join());
      const was = await lit();
      await until('the dots step', async () => (await lit()) !== was);
      moving.push(await share());
      await pane.emulateMedia({ reducedMotion: 'reduce' });
      still.push(await share());
   }
   await pane.emulateMedia({ reducedMotion: 'no-preference' });
   await button('Close', side()).click();
   const words = `motion ${(Math.min(...moving) - Math.min(...still)).toFixed(2)}% of one core (moving ${moving.map((one) => one.toFixed(2)).join(', ')}; still ${still.map((one) => one.toFixed(2)).join(', ')})`;
   console.log(`[pm room cpu] ${words}`);
   assert.ok(Math.min(...moving) - Math.min(...still) < 3, words);
});

test('pictures, to lay beside the approved ones', { skip: !EVIDENCE }, async () => {
   const { pane } = work;
   const run = (job) => ({ runs: [runOf(job)], logs: { [job.id]: logOf(job) } });
   const [first] = ROOMS.approve.jobs;
   const [, second] = ROOMS.working.jobs;
   const bot = asking();
   for (const [scheme, lang] of [['light', 'vi'], ['dark', 'en']]) {
      // The journal is read from its first line again, so the pictures begin with an empty room.
      // VI: Nhật ký được đọc lại từ dòng đầu, nên ảnh bắt đầu từ một phòng trống.
      await put(ROOMS.first);
      await pane.reload();
      await room().waitFor();
      await work.theme(scheme, lang);
      await room().getByText(lang === 'vi' ? /mình là PM/ : /I am the PM/).waitFor();
      const take = async (name) => {
         await pane.waitForTimeout(350);
         await shot(`${name}-${scheme}`);
         if (['1-vao-phong', '5-ba-task', '7-chot-duyet'].includes(name)) await pane.locator('[data-desk-list]').screenshot({ path: join(EVIDENCE, `cot-trai-${name}-${scheme}.png`) });
      };
      for (const [name, at, lines, more] of [
         ['1-vao-phong', ROOMS.first, []], ['8-loi', ROOMS.trouble, JOURNAL.slice(0, 2)], ['8-pm-het', ROOMS.pmLimit, JOURNAL.slice(0, 2)],
         ['8-dung-hai-lan', stopped(), JOURNAL.slice(0, 2)], ['4-chon-lenh', ROOMS.choose, JOURNAL.slice(0, 3)], ['4-chon-lenh-van-hoi', ROOMS.chooseAsks, JOURNAL.slice(0, 3)], ['4-chon-lenh-codex', ROOMS.chooseCodex, JOURNAL.slice(0, 3)], ['4-ke-hoach', ROOMS.plan, JOURNAL.slice(0, 3)], ['4-viec-nho', ROOMS.small, []], ['4-ke-hoach-sua', ROOMS.changed, []], ['4-thu-muc', ROOMS.folder, []], ['5-im-lang', ROOMS.quiet, []], ['1-mat-mang', ROOMS.stale, []], ['5-ba-task', ROOMS.working, JOURNAL.slice(0, 7)], ['9-viec-nho', ROOMS.paused, JOURNAL.slice(0, 7)], ['10-doi', ROOMS.mixed, JOURNAL.slice(0, 7), run(second)],
      ]) {
         await put(at, lines, more);
         if (name === '10-doi') await room().locator('[data-pm-team]').click();
         await take(name);
         if (['4-chon-lenh-van-hoi', '4-chon-lenh', '5-im-lang', '8-dung-hai-lan'].includes(name)) {
            await contentSize(work.app, pane, 620, 900);
            await take(`${name}-hep`);
            await contentSize(work.app, pane, 1440, 900);
         }
      }
      await room().locator('[data-pm-team]').click();
      await put(ROOMS.working, JOURNAL.slice(0, 7), run(second));
      await jobs().filter({ hasText: 'KV-131' }).getByRole('button').first().click();
      await take('5-luong');
      await side().getByRole('tab').nth(1).click();
      await take('5-so-do');
      await put(...branching());
      await take('10-so-do');
      await put(ROOMS.working, JOURNAL.slice(0, 7), run(second));
      await side().getByRole('tab').first().click();
      await contentSize(work.app, pane, 620, 900);
      await take('5-hep-luong');
      await pane.keyboard.press('Escape');
      await put(ROOMS.approve, JOURNAL, run(first));
      await take('5-hep');
      await contentSize(work.app, pane, 1440, 900);
      await take('7-chot-duyet');
      await put({ ...ROOMS.approve, jobs: [{ ...first, asks: [{ ...first.asks[0], why: 'start' }] }, ...ROOMS.approve.jobs.slice(1)] }, JOURNAL, run(first));
      await take('7-deploy');
      await put(ROOMS.quiet, JOURNAL.slice(0, 2), run(ROOMS.quiet.jobs[0]));
      await jobs().first().getByRole('button').first().click();
      await take('5-im-lang-luong');
      await pane.keyboard.press('Escape');
      // The merge: asked, refused, narrow, and on its way. VI: Lúc gộp: đang hỏi, bị từ chối, cửa sổ hẹp, và đang gộp.
      await put(...merging('ask', overlapping()));
      await take('7-gop');
      await work.app.evaluate(() => void (globalThis.pm.fail = 'pm.merge'));
      await card(merge.id).locator('button').first().click();
      await card(merge.id).getByRole('alert').waitFor();
      await take('7-gop-loi');
      await contentSize(work.app, pane, 620, 900);
      await take('7-gop-hep');
      await contentSize(work.app, pane, 1440, 900);
      await work.app.evaluate(() => void (globalThis.pm.fail = undefined));
      await work.app.evaluate((_, request) => void (globalThis.pm.request = request), REQUEST);
      await put(bot.at, JOURNAL, bot.more);
      await jobs().filter({ hasText: 'npm test' }).getByRole('button').first().click();
      await side().locator('[data-bot-card="run-1"]').waitFor();
      await pane.waitForTimeout(1800);
      await take('8-bot-xin-lenh');
      await say('ai:chat:record', 'code-chat', POWERSHELL);
      await side().locator('[data-bot-card="run-1"]').getByText('Remove-Item -Recurse test').first().waitFor();
      await take('8-bot-powershell');
      await say('ai:chat:record', 'code-chat', REQUEST);
      await pane.keyboard.press('Escape');
      // Last, as its lines stay in the talk: the window reads only numbers it has not seen. VI: Đứng cuối vì các dòng của nó ở lại trong cuộc trò chuyện: cửa sổ chỉ đọc số chưa thấy.
      const [at, , more] = onItsWay();
      await put(at, [{ n: 101, at: Date.now(), kind: 'ask', job: 'job-140', ask: merge }, { n: 102, at: Date.now(), kind: 'answer', job: 'job-140', ask: merge.id, label: w('Gộp', 'Merge'), by: 'desktop' }], more);
      await jobs().first().getByRole('button').first().click();
      await room().getByText(lang === 'vi' ? 'Bạn đã bấm “Gộp” · xem luồng việc' : 'You pressed “Merge” · see the thread').waitFor();
      await take('7-dang-gop');
      await pane.keyboard.press('Escape');
      const [over] = ROOMS.done.jobs;
      await put(ROOMS.done, [{ n: 111, at: Date.now(), kind: 'job', job: over.id, task: over.task, what: 'done' }], { runs: [{ ...runOf(over), state: 'done', commit: merge.commit }], logs: { [over.id]: logOf(over) }, changes: { text: DIFF } });
      await take('11-xong');
      await room().locator('[data-result] [data-see-changes]').click();
      await side().locator('[data-changed-file]').waitFor();
      await take('11-thay-doi');
      await pane.keyboard.press('Escape');
      // Each begins from an empty room, as its lines are its own. VI: Mỗi cảnh bắt đầu từ phòng trống, vì các dòng là của riêng nó.
      const began = { ...plan('131', 'Khách huỷ được đơn trước khi giao'), task: { title: 'Khách huỷ được đơn trước khi giao' } };
      const fix = { ...second, round: 2, steps: second.steps.map((step) => (step.id === 'c1' ? { ...step, state: 'run' } : step)) };
      const at9 = Date.now();
      const [small, smallLines, smallMore] = merging('ask', { flow: 'Việc nhỏ' });
      small.jobs[0].asks = [{ ...small.jobs[0].asks[0], merge: { into: 'main', plus: 3, minus: 1 } }];
      for (const [name, room_, lines, more] of [
         ['2-hoi', ROOMS.first, [{ n: 1, at: at9, kind: 'say', text: 'Khách đã huỷ được đơn chưa?' }, { n: 2, at: at9, kind: 'said', text: 'Chưa. Trang đơn hàng chỉ có nút “Liên hệ cửa hàng”.\n\n[orders/detail.tsx:48](orders/detail.tsx:48) [orders/status.ts:12](orders/status.ts:12)' }]],
         ['3-khong-kiem-duoc', { ...ROOMS.choose, on: 'github', source: { ...ROOMS.choose.source, locked: 'unknown' } }, JOURNAL.slice(0, 3)],
         ['6-tu-choi-task', { ...ROOMS.working, jobs: [fix] }, [
            { n: 0.5, at: at9, kind: 'say', text: 'Cho khách tự huỷ đơn trước khi giao nhé' }, { n: 1, at: at9, kind: 'plan', plan: began }, { n: 2, at: at9, kind: 'plan-end', plan: began.id, how: 'agreed' },
            { n: 3, at: at9, kind: 'task', plan: began.id, job: fix.id, why: w('tài khoản Flowie này không có quyền tạo.', 'this Flowie account may not create tasks.') },
            { n: 4, at: at9, kind: 'back', job: fix.id, task: fix.task, by: w('Review code', 'Code review'), why: 'Đơn đã trả tiền mà huỷ hai lần thì bị đánh dấu hai lần.', round: 2, of: 3, step: 'c1', to: w('Code', 'Code') },
         ]],
         ['8-bot-hoi', bot.at, JOURNAL.slice(0, 2), bot.more],
         ['9-nho-gop', small, smallLines, { ...smallMore, changes: { text: DIFF } }],
      ]) {
         await put(ROOMS.first);
         await pane.reload();
         await room().waitFor();
         await work.theme(scheme, lang);
         await put(room_, lines, more);
         await pane.waitForTimeout(600);
         await take(name);
      }
   }
});

// By name everywhere the PM is shown. What only its role says, such as what a PM may do, keeps the word. VI: Mọi chỗ hiện PM đều ghi tên. Câu chỉ nói về vai trò, như PM được làm gì, thì giữ chữ PM.
test('a name given to the PM is shown in the head, the tab, the list, the box, the team and its threads, and a long one is cut', async () => {
   await put(ROOMS.working, JOURNAL.slice(0, 2));
   assert.equal(await room().locator('[data-pm-name]').innerText(), 'PM');
   const named = (name, more) => ({ ...ROOMS.working, pm: { ...ROOMS.working.pm, name: w(name, name), ...more } });
   const [job] = ROOMS.working.jobs;
   const own = { ...job, now: { ...job.now, step: 'in', role: 'in' } };
   const log = logOf(job).map((line) => (line.kind === 'start' ? { ...line, steps: [{ id: 'in', kind: 'in', name: w('Trưởng nhóm', 'Lead'), icon: 'crown' }, ...line.steps] } : line));
   await put({ ...named('An', { state: 'work' }), jobs: [own] }, JOURNAL.slice(0, 2), { runs: [runOf(job)], logs: { [job.id]: log } });
   await until('the head', async () => (await room().locator('[data-pm-name]').innerText()) === 'An');
   assert.equal(await room().locator('[data-pm-counts]').innerText(), 'answering, 1 job');
   assert.equal(await input().getAttribute('placeholder'), 'Message An');
   assert.match(await tabRows(work.pane, 'flow').innerText(), /^An/);
   await room().locator('[data-pm-busy]').getByText('An is answering').waitFor({ state: 'attached' });
   await jobs().getByText('An: changing files').waitFor();
   await jobs().first().getByRole('button').first().click();
   await side().getByText('Cho khách huỷ đơn khi đơn chưa giao. Thêm test.').waitFor();
   await until('its thread', async () => /\bAn\b/.test(await side().innerText()));
   assert.doesNotMatch(await side().innerText(), /\bPM\b/);
   await room().locator('[data-pm-team]').click();
   const lead = side().locator('[data-pm-role]').first();
   assert.match(await lead.innerText(), /^An\s+Talks with you, makes plans\. Only reads code\.$/);
   await shot('ten-pm');
   await side().getByRole('button', { name: 'Close' }).click();
   await put(named('An', { state: 'failed' }), JOURNAL.slice(0, 2));
   await room().locator('[data-pm-bar="failed"]').getByText(/^An’s last turn failed/).waitFor();
   const long = 'Nguyen Thi Minh Khai phu trach ban hang va giao nhan';
   await put(named(long), JOURNAL.slice(0, 2));
   await contentSize(work.app, work.pane, 620, 900);
   const fits = (one) => one.evaluate((node) => ({ cut: node.scrollWidth > node.clientWidth, ellipsis: getComputedStyle(node).textOverflow }));
   // The tile slides to its new place first. VI: Ô trượt về chỗ mới trước đã.
   await until('the tile is in its place', async () => { const { x, width } = await room().boundingBox(); return x >= 0 && x + width <= 620; });
   await until('it is cut', async () => (await fits(room().locator('[data-pm-name]'))).cut);
   assert.equal((await fits(room().locator('[data-pm-name]'))).ellipsis, 'ellipsis');
   const head = await room().locator('header').boundingBox();
   const team = await room().locator('[data-pm-team]').boundingBox();
   const title = await room().locator('header h2').boundingBox();
   assert.ok(title.x + title.width <= team.x && team.x + team.width <= head.x + head.width, 'nothing is pushed out');
   assert.ok((await input().boundingBox()).height < 40, 'the empty box stays one line high');
   await shot('ten-pm-dai');
   await contentSize(work.app, work.pane, 1440, 900);
});

// Every job has a branch, also one that only analysed. VI: Việc nào cũng có nhánh, kể cả việc chỉ phân tích.
test('a job that is over names its branch only when a commit was made there', async () => {
   const [job] = ROOMS.working.jobs;
   const over = { ...job, state: 'done', now: undefined, endedAt: job.startedAt + 1, steps: job.steps.map((step) => ({ ...step, state: 'done' })) };
   const at = { ...ROOMS.working, jobs: [over] };
   const lines = [...JOURNAL, { n: 201, at: Date.now(), kind: 'job', job: job.id, task: job.task, what: 'done' }];
   const line = room().locator('[data-pm-feed] [data-line="job"]').last();
   const run = { ...runOf(over), state: 'done', endedAt: over.endedAt };
   await put(at, lines, { runs: [run] });
   await line.getByText('KV-140').waitFor();
   assert.doesNotMatch(await line.innerText(), new RegExp(job.branch));
   await put(at, lines, { runs: [{ ...run, commit: '4f1c2aa0b7d94c1e8a35f0d2c6b7e8f901234567' }] });
   await line.getByText(job.branch).waitFor();
});

test('a job on no service is merged on this computer by the button of its result; why it was refused stays there', async () => {
   const [job] = ROOMS.working.jobs;
   const commit = '4f1c2aa0b7d94c1e8a35f0d2c6b7e8f901234567';
   const over = { ...job, id: 'job-210', goal: 'Phí giao hàng theo vùng.', state: 'done', now: undefined, endedAt: job.startedAt + 1, steps: job.steps.map((step) => ({ ...step, state: 'done' })), here: { commit } };
   const at = (here) => [{ ...ROOMS.working, jobs: [{ ...over, here }] }, [{ n: 205, at: Date.now(), kind: 'job', job: over.id, task: job.task, what: 'done' }], { runs: [{ ...runOf(over), state: 'done', commit }] }];
   await put(...at({ commit }));
   const result = room().locator('[data-result="job-210"]');
   const go = button('Merge into main on this computer', result);
   await result.getByText('Only you can press it. It changes the files in your own folder and pushes nothing.').waitFor();
   await work.app.evaluate(() => void (globalThis.pm.fail = 'pm.mergeHere'));
   await go.click();
   await result.getByRole('alert').getByText('It could not be sent.').waitFor();
   await work.app.evaluate(() => void (globalThis.pm.fail = undefined));
   await shot('merge-here-refused');
   await go.click();
   assert.deepEqual(await told('pm.mergeHere', 2), [work.worktreeId, 'job-210', commit]);
   // After a conflict the bot can settle it, by a press of its own. VI: Sau khi gặp xung đột thì có nút riêng để bot giải quyết.
   await put(...at({ commit, clash: ['src/fees.ts'] }));
   await result.getByText('main changed the same lines as this job in src/fees.ts. Given back, a bot settles it in the worktree of this job, and then you press Merge.').waitFor();
   await shot('merge-here-clash');
   await button('Ask the PM to redo it on the newest main', result).click();
   assert.deepEqual(await told('pm.redoHere', 1), [work.worktreeId, 'job-210', commit]);
   assert.equal((await asked('pm.mergeHere')).length, 2);
   await put(...at({ commit, done: { into: 'main', at: Date.now() } }));
   await result.getByText(/^Into main on this computer at \d\d:\d\d\. It was pushed nowhere\.$/).waitFor();
   assert.deepEqual([await go.count(), await result.getByRole('alert').count()], [0, 0]);
});

// Late in the file, as the window reads only lines after the last it knows. VI: Nằm gần cuối file, vì cửa sổ chỉ đọc các dòng sau dòng cuối nó đã biết.
test('in a low window typed words still go with a long plan whose buttons are in sight, and not with one out of sight', async () => {
   await contentSize(work.app, work.pane, 1000, 480);
   try {
      const long = { ...ROOMS.plan.plans[0], mind: ['a', 'b', 'c', 'd', 'e', 'f'].map((word) => `${word} `.repeat(300)) };
      await put(ROOMS.first);
      await put({ ...ROOMS.plan, plans: [long] }, [{ n: 801, at: Date.now(), kind: 'say', text: 'word '.repeat(2000) }, { n: 802, at: Date.now(), kind: 'plan', plan: long }]);
      await card('plan-152').waitFor();
      const where = () => card('plan-152').evaluate((node) => {
         const [box, feed] = [node.getBoundingClientRect(), node.closest('[data-pm-feed]').getBoundingClientRect()];
         const yes = node.querySelector('[data-plan-act] button').getBoundingClientRect();
         return { middleAbove: box.top + box.height / 2 < feed.top, buttonSeen: yes.top >= feed.top && yes.bottom <= feed.bottom + 1, below: box.top >= feed.bottom, at: { card: [box.top, box.bottom], feed: [feed.top, feed.bottom], scroll: [node.closest('[data-pm-feed]').scrollTop, node.closest('[data-pm-feed]').scrollHeight] } };
      });
      const sends = async () => {
         const sent = (await asked('pm.send')).length;
         await input().fill('');
         await input().click();
         await work.pane.keyboard.type('go ahead');
         await work.pane.keyboard.press('Enter');
         const [, words, , shown] = await told('pm.send', sent + 1);
         assert.equal(words, 'go ahead');
         await until('the box is empty', async () => (await input().inputValue()) === '');
         return shown;
      };
      await until('the end of the plan is in sight, its middle is not', async () => { const at = await where(); return at.buttonSeen && at.middleAbove; });
      assert.deepEqual(await sends(), { id: 'plan-152', rev: 1, hash: 'hash-152-1' });
      // Scrolled once, just after a message was sent: the room must not pull the person back to its end.
      // VI: Chỉ cuộn một lần, ngay sau khi gửi tin: phòng không được kéo người dùng về cuối.
      await until('the message is above', async () => (await where()).at.scroll[1] > 2000);
      await room().locator('[data-pm-feed]').evaluate((node) => void (node.scrollTop = 0));
      const stays = async (when) => {
         await new Promise((resolve) => setTimeout(resolve, 500));
         const now = await where();
         assert.ok(now.below && now.at.scroll[0] === 0, `${when}: ${JSON.stringify(now)}`);
      };
      await stays('scrolled up');
      assert.equal(await sends(), null);
      await stays('sent from up there');
   } finally {
      await contentSize(work.app, work.pane, 1440, 900);
   }
});

// Last, as it puts another tile beside the room. VI: Đứng cuối vì nó đặt thêm một ô cạnh phòng.
test('a press on a step that has begun opens its session beside the room', async () => {
   await put(...branching());
   await until('the only job', async () => (await jobs().count()) === 1);
   await jobs().first().getByRole('button').first().click();
   await side().getByRole('tab').nth(1).click();
   assert.equal(await work.pane.locator('[data-tile][data-tab-kind="agent-session"]:visible').count(), 0);
   await side().locator('[data-step="c1"]').getByRole('button').click();
   await work.pane.locator('[data-tile][data-tab-kind="agent-session"]:visible').waitFor();
   assert.equal(await room().count(), 1, 'the room stays');
});

// Also puts a tile beside the room. VI: Cũng đặt thêm một ô cạnh phòng.
test('who deals with a job themselves opens its worktree from the card', async () => {
   await side().getByRole('button', { name: 'Close' }).click();
   const ready = { ...STUCK, id: 'ask-11', options: [{ id: 'ready', main: true, label: w('Tôi sửa xong, kiểm tiếp', 'I am done, go on') }] };
   const now = stopped();
   await put({ ...now, jobs: [{ ...now.jobs[0], worktreeId: work.worktreeId, asks: [ready] }] }, [{ n: 800, at: Date.now(), kind: 'ask', job: now.jobs[0].id, ask: ready }]);
   const terminals = work.pane.locator('[data-tile][data-tab-kind="terminal"]:visible');
   const before_ = await terminals.count();
   await button('Open a terminal in the worktree', card('ask-11')).click();
   await until('a terminal beside the room', async () => (await terminals.count()) === before_ + 1);
   assert.equal(await room().count(), 1, 'the room stays');
});

// Last, as its line has the highest number and the window reads only those after it.
// VI: Đứng cuối, vì dòng của nó có số lớn nhất và cửa sổ chỉ đọc các dòng sau nó.
test('work a check sent back is told once, with its job and whether it was put right', async () => {
   const [, job] = ROOMS.working.jobs;
   const line = { n: 901, at: Date.now(), kind: 'back', job: job.id, task: job.task, by: w('Review code', 'Code review'), why: 'A paid order is flagged twice.', round: 2, of: 3, step: 'c1', to: w('Code', 'Code') };
   const back = (state) => ({ ...ROOMS.working, jobs: [{ ...job, round: 2, steps: job.steps.map((step) => (step.id === 'c1' ? { ...step, state } : step)) }] });
   const says = (words) => until(words, async () => (await room().locator('[data-back]').allInnerTexts()).join().trim() === `KV-131: Review sent it back: A paid order is flagged twice. ${words}, round 2 of 3.`);
   await put(back('run'), [line]);
   await says('Code is on it');
   await put(back('done'), [line]);
   await says('Code fixed it');
   await put({ ...ROOMS.first, pm: ROOMS.working.pm }, [line]);
   await says('Sent back to Code');
});

test('while one job merges, the button of the next says whom it waits for, and is lit again after it', async () => {
   const second = { id: 'job-170', task: { identifier: 'KV-170', title: 'In phiếu giao hàng' }, asks: [{ ...merge, id: 'ask-170', step: 'flowie:merge', title: w('Gộp KV-170 vào main?', 'Merge KV-170 into main?') }] };
   const [{ jobs: [next] }] = merging('ask', second);
   const at = (first) => [{ ...ROOMS.working, jobs: [next, first] }, [], { runs: [], logs: {} }];
   const merges = (await asked('pm.merge')).length;
   const go = button('Merge', card('ask-170'));
   await put(...at(onItsWay()[0].jobs[0]));
   await card('ask-170').getByText('KV-140 is being merged. You can press this after it.').waitFor();
   assert.equal(await go.getAttribute('aria-disabled'), 'true');
   await go.click({ force: true });
   assert.equal((await asked('pm.merge')).length, merges);
   assert.match(await room().locator('[data-pm-counts]').innerText(), /1 for you/, 'it still waits for the person');
   // One that cannot go on by itself holds nobody up. VI: Việc không tự đi tiếp được thì không giữ ai lại.
   await put(...at({ ...onItsWay()[0].jobs[0], state: 'broken', now: undefined }));
   await until('it can be pressed', async () => (await go.getAttribute('aria-disabled')) !== 'true');
   await go.click();
   assert.deepEqual(await told('pm.merge', merges + 1), [work.worktreeId, 'job-170', 'ask-170', merge.commit]);
});

test('what was sent back is shown with the words of the person, and a job is named once for the lines about it', async () => {
   const [job] = ROOMS.working.jobs;
   const line = (n, more) => ({ n, at: Date.now(), job: job.id, ...more });
   await put(ROOMS.working, [
      line(951, { kind: 'ask', ask: { ...merge, id: 'ask-951' } }), line(952, { kind: 'answer', ask: 'ask-951', label: w('Trả lại Code', 'Back to Code'), words: 'Use the words of the shop.', by: 'desktop' }),
      line(953, { kind: 'ask', ask: { ...merge, id: 'ask-953' } }), line(954, { kind: 'answer', ask: 'ask-953', label: w('Gộp', 'Merge'), by: 'desktop' }),
   ]);
   // Only the two lines of this test are looked at, as the talk keeps those of the tests before. VI: Chỉ xem hai dòng của bài này, vì cuộc trò chuyện còn giữ dòng của các bài trước.
   const [sent, next] = [/Use the words of the shop\./, /You pressed “Merge”/].map((words) => room().locator('article[data-line="ask"]').filter({ hasText: words }).last());
   await sent.locator('[data-sent-words]').getByText('Use the words of the shop.', { exact: true }).waitFor();
   await next.waitFor();
   assert.deepEqual([await sent.getByText('About KV-140.').count(), await next.getByText('About KV-140.').count()], [1, 0]);
});

test('a plan that was dropped can still be read, and says that no code was touched', async () => {
   const gone = plan('180', 'Đổi màu nút', {});
   await put(ROOMS.working, [{ n: 961, at: Date.now(), kind: 'plan', plan: gone }, { n: 962, at: Date.now(), kind: 'plan-end', plan: gone.id, how: 'dropped' }]);
   const line = room().locator('[data-given="plan-180"]');
   await line.getByText('The plan for KV-180 was dropped; nobody has touched the code.').waitFor();
   assert.equal(await line.locator('[data-plan-do]').count(), 0);
   await button('See the plan again', line).click();
   await line.locator('[data-plan-do]').waitFor();
   assert.equal(await line.getByRole('button', { name: 'Go ahead' }).count(), 0, 'it is only read');
});

test('a plan whose flow has no security review says so, and one that has it does not', async () => {
   const without = plan('190', 'Đổi màu nút');
   const rs = { ...without.steps[1], id: 'rs', kind: 'rs', name: w('Review bảo mật', 'Security review') };
   await put({ ...ROOMS.plan, plans: [without] });
   await card('plan-190').locator('[data-plan-unreviewed]').getByText('This flow has no security review.').waitFor();
   await put({ ...ROOMS.plan, plans: [{ ...without, rev: 2, steps: [...without.steps, rs] }] });
   await room().locator('[data-card="plan-190"][data-rev="2"]').waitFor();
   assert.equal(await card('plan-190').locator('[data-plan-unreviewed]').count(), 0);
});

test('a paused job is not among what needs the person, whatever it will ask', async () => {
   const [now, , of] = merging('ask');
   const needs = work.pane.locator('[data-needs^="flow:"]');
   await put(now, [], of);
   await until('its question is in the list', async () => (await needs.count()) === 1);
   await put({ ...now, jobs: now.jobs.map((job, at) => (at ? job : { ...job, state: 'paused', paused: 'person' })) }, [], { ...of, runs: of.runs.map((run) => ({ ...run, paused: 'person' })) });
   await until('it is not, while paused', async () => (await needs.count()) === 0);
   assert.equal(await room().locator('[data-pm-counts]').innerText(), '2 jobs');
   await jobs().filter({ hasText: 'KV-140' }).getByText('paused').waitFor();
});

test('the merge card of a paused job says so and lets it go on, and its button merges only after that', async () => {
   const [now, , of] = merging('ask');
   const at = (more) => put({ ...now, jobs: now.jobs.map((job, index) => (index ? job : { ...job, ...more })) }, [], of);
   const [merges, resumes] = [(await asked('pm.merge')).length, (await asked('pm.resume')).length];
   await at({ state: 'paused', paused: 'person' });
   const go = button('Merge', card(merge.id));
   await card(merge.id).getByText('This job is paused. Let it go on, then you can merge.').waitFor();
   assert.equal(await go.getAttribute('aria-disabled'), 'true');
   await go.click({ force: true });
   await shot('merge-paused');
   await button('Go on', card(merge.id)).click();
   const [, job] = await told('pm.resume', resumes + 1);
   assert.deepEqual([job, (await asked('pm.merge')).length], [now.jobs[0].id, merges]);
   // One the room set aside goes on by itself. VI: Việc mà phòng tạm gác thì tự chạy tiếp.
   await at({ state: 'paused', paused: 'room' });
   await card(merge.id).getByText('This job gave up its place and goes on by itself.').waitFor();
   assert.equal(await button('Go on', card(merge.id)).count(), 0);
   await at({});
   await until('it can be pressed', async () => (await go.getAttribute('aria-disabled')) !== 'true');
   assert.equal(await card(merge.id).locator('[data-still]').count(), 0);
});

test('the first words of the PM promise a deploy only where the project has a service', async () => {
   const hello = room().locator('[data-pm-hello]');
   const visit = async (more) => {
      await put({ ...ROOMS.first, ...more });
      await work.pane.reload();
      await room().waitFor();
   };
   await visit({});
   await hello.getByText(/Merging and deploying always wait for your press\.$/).waitFor();
   await visit({ on: undefined });
   await hello.getByText(/Merging always waits for your press\.$/).waitFor();
});

test('what goes on by itself calls nobody, and a PM that cannot run leaves its bot’s question to the person (DTD-2473)', async () => {
   await contentSize(work.app, work.pane, 1440, 900);
   await put(ROOMS.alone);
   await until('it is not for the person', async () => (await room().locator('[data-pm-counts]').innerText()) === '1 job');
   assert.equal(await button('Answer KV-140').count(), 0);
   assert.equal(await room().locator('[data-ask-job="job-140"]').innerText(), 'KV-140 goes on by itself.');
   await card('ask-4').getByText('Code is out of usage and goes on by itself at 14:00').waitFor();
   await shot('tu-di-tiep');
   const answers = (await asked('flow.answer')).length;
   await button('Stop the flow', card('ask-4')).click();
   assert.deepEqual((await told('flow.answer', answers + 1)).slice(0, 3), ['job-140', 'ask-4', 'stop']);

   await put(ROOMS.asksYou, [{ n: 901, at: Date.now(), kind: 'choices', job: 'job-140', task: ROOMS.asksYou.jobs[0].task, by: { vi: 'Code', en: 'Code' }, card: 'card-9', text: 'Phí giao ra đảo tính thế nào?\nTheo cân hay theo đơn?', options: [] }]);
   const bar = room().locator('[data-pm-bar="failed"]');
   await bar.getByText('Claude is not signed in, so the PM cannot answer. Sign in, then press Try again.').waitFor();
   const box = card('card-9').getByRole('textbox', { name: 'Answer Code' });
   await box.fill('Theo cân');
   await shot('bot-hoi-thang');
   await box.press('Enter');
   assert.deepEqual(await told('flow.tell'), ['job-140', 'c1', 'Theo cân']);
   const chosen = (await asked('pm.choose')).length;
   await button('Try again', bar).click();
   assert.deepEqual((await told('pm.choose', chosen + 1)).slice(0, 2), [work.worktreeId, 'claude']);
   await button('Open a terminal', bar).waitFor();
});

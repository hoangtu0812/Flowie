// A task through a flow from a phone (DTD-2284), in the real app with its daemon: a phone reads the saved flows, gives a task to one, reads the
// run with no folder of the computer in it, and approves the deploy at the commit it was shown.
// VI: Một task đi qua quy trình từ điện thoại (DTD-2284), trong app thật cùng daemon: điện thoại đọc các quy trình đã lưu, giao task cho một quy
// VI: trình, đọc lần chạy mà không thấy thư mục nào của máy tính, và duyệt deploy đúng commit nó đã thấy.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { freePort } from './free-port.mjs';
import { P, phone as pair } from './phone.mjs';
import { callDaemon, goToDesk, openMenu, showTab, until, zoomTile } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

let work, bin, phone, main, wish;
const home = () => phone.call('mobile.home', undefined, { desks: true, flows: true });
const asked = (why) => until(why, async () => (await home()).flows.runs[0]?.asks[0], 90_000);
const daemon = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);

// Holds what the window saves of its tabs, as on a slow computer, and lets the last of it through again.
// VI: Giữ lại phần tab mà cửa sổ lưu, như trên máy chậm, rồi cho lần lưu cuối đi tiếp.
const holdSaves = (on) => work.app.evaluate(({ webContents }, on) => {
   const { ipc } = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
   if (on) {
      globalThis.saves = { own: ipc.listeners('session:set') };
      ipc.removeAllListeners('session:set');
      ipc.on('session:set', (...given) => (globalThis.saves.last = given));
      return;
   }
   const { own, last } = globalThis.saves;
   ipc.removeAllListeners('session:set');
   for (const one of own) ipc.on('session:set', one);
   if (last) for (const one of own) one(...last);
}, on);

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-phone-flows-'));
   const port = await freePort();
   wish = join(bin, 'wish');
   await writeFile(wish, '');
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_ANSWER: join(bin, 'answer.json'), FAKE_FLOW_PM: wish, FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_MOBILE_PORT: String(port) },
      settings: { defaultAgent: 'claude', agents: { permission: 'acceptEdits', each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   await daemon('mobile.enable', true);
   phone = await pair(port, P.decodeOffer((await daemon('mobile.offer')).url));
   main = (await home()).worktrees[0];
});
after(async () => {
   phone?.socket.close();
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a phone gives a task to a saved flow, and approves its deploy at the commit it was shown', async () => {
   assert.equal((await phone.call('mobile.home', undefined, { desks: true })).flows, undefined, 'only a phone that asks gets the flows');
   assert.deepEqual((await home()).flows, { runs: [], deploy: true });
   const saved = await phone.call('mobile.flows', main.id, 'en');
   const short = saved.flows.findIndex(({ name }) => /^Short/.test(name));
   await assert.rejects(phone.call('mobile.flows', 'x::C:/elsewhere', 'en'), /no such worktree/);
   await assert.rejects(phone.call('mobile.startFlow', main.id, { flow: short, rev: saved.rev + 1, task: { title: 'x' }, fresh: false }), /just changed/);
   for (const method of ['flow.start', 'flow.answer']) await assert.rejects(phone.call(method), /Not allowed/);
   const made = await phone.call('mobile.startFlow', main.id, { flow: short, rev: saved.rev, task: { identifier: 'KV-7', title: 'Fix the total' }, fresh: true, lang: 'en' });
   const ask = await asked('a question of the flow');
   const { flows, worktrees } = await home();
   const [run] = flows.runs;
   assert.match(JSON.stringify(run), /Short/, 'in the language of the phone');
   assert.deepEqual([run.id, run.worktreeId, run.task], [made.runId, made.worktreeId, { identifier: 'KV-7', title: 'Fix the total' }]);
   assert.ok(run.worktreeId !== main.id && worktrees.some(({ id }) => id === run.worktreeId), 'in a worktree of its own');
   assert.ok(phone.events.some(({ channel }) => channel === 'flow:changed'));
   // Only the id of a worktree, which every phone has had, names a folder. VI: Chỉ id của worktree, thứ điện thoại nào cũng đã có, là nêu thư mục.
   const words = JSON.stringify(run, (key, value) => (key === 'worktreeId' ? undefined : value)).replaceAll('\\\\', '/').toLowerCase();
   const folder = run.worktreeId.split('::')[1];
   for (const place of [folder, await realpath(folder)]) assert.ok(!words.includes(place.replaceAll('\\', '/').toLowerCase()), 'a folder of the computer');

   assert.deepEqual([ask.deploy, /^[0-9a-f]{40}$/.test(ask.commit)], [true, true]);
   await assert.rejects(phone.call('mobile.answerFlow', run.id, ask.id, 'yes', '0'.repeat(40)), /The code changed/);
   assert.equal((await home()).flows.runs[0].asks[0].id, ask.id, 'the question stays');
   // The switch of the Mobile page: the phone hears of it at once and its yes is refused until it is on again.
   // VI: Công tắc ở trang Mobile: điện thoại biết ngay, và lời đồng ý của nó bị từ chối cho tới khi bật lại.
   await work.pane.getByRole('button', { name: 'Mobile', exact: true }).click();
   const allow = work.pane.locator('[data-mobile-page]').getByRole('switch', { name: 'Let phones approve a deploy' });
   phone.events.length = 0;
   await allow.click();
   await until('the phone to hear that it may not', async () => (await home()).flows.deploy === false && phone.events.some(({ channel }) => channel === 'mobile:changed'));
   await assert.rejects(phone.call('mobile.answerFlow', run.id, ask.id, 'yes', ask.commit), /does not let phones approve a deploy/);
   await assert.rejects(phone.call('mobile.allowDeploy', true), /Not allowed/);
   await allow.click();
   await until('the phone to hear that it may', async () => (await home()).flows.deploy);
   await goToDesk(work.pane, 'Checkout');
   await work.pane.locator('[data-mobile-page]').waitFor({ state: 'detached' });
   // The same question stands open in the PM's room on the computer, and the phone's answer closes it there. VI: Cùng câu hỏi đó đang mở trong phòng PM trên máy tính, và câu trả lời từ điện thoại đóng nó ở đó.
   await openMenu(work.pane, 'Team');
   await work.pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   const buttons = work.pane.locator(`[data-pm-room]:visible [data-pm-feed] [data-card="${ask.id}"] button`);
   await buttons.first().waitFor();
   await phone.call('mobile.answerFlow', run.id, ask.id, 'yes', ask.commit);
   await until('the card is closed on the computer', async () => (await buttons.count()) === 0);
   await assert.rejects(phone.call('mobile.answerFlow', run.id, ask.id, 'yes', ask.commit), /answered already/);
   await until('the run ended', async () => (await home()).flows.runs[0].state === 'done', 90_000);
   const log = (await readFile(join(work.profile, 'mobile-audit.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
   const answers = log.filter(({ event, method }) => event === 'result' && method === 'mobile.answerFlow');
   assert.deepEqual(answers.map(({ name, args, done }) => [name, args[2], !!done]), [['Test phone', 'yes', false], ['Test phone', 'yes', false], ['Test phone', 'yes', true], ['Test phone', 'yes', false]]);
   assert.ok(!JSON.stringify(log).includes('Fix the total'), 'the words of a task stay out of the log');
});

test('a phone saves the flows of a project and has one proposed, by the same rules as the computer', async () => {
   const now = await phone.call('mobile.flows', main.id, 'en');
   // The drawing board is open on the computer, with nothing changed on it. VI: Bảng vẽ đang mở trên máy tính và chưa ai sửa gì.
   const { pane } = work;
   await openMenu(pane, 'Team');
   await pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   await zoomTile(pane.locator('[data-flow]:visible'));
   await pane.getByRole('button', { name: 'See the team', exact: true }).click();
   await pane.getByRole('button', { name: 'See and change the flows', exact: true }).click();
   await pane.locator('[data-flow-tab]').first().click();
   await pane.locator('[data-flow-tab]').getByText('Short', { exact: true }).waitFor();
   const flows = structuredClone(now.flows);
   Object.assign(flows[1], { name: 'My way', use: 'PRIVATE' });
   flows[1].steps[0].x = 40;
   flows[1].steps[0].y = 90;
   const { rev } = await phone.call('mobile.saveFlows', main.id, flows, now.rev);
   await pane.locator('[data-flow-tab]').getByText('My way', { exact: true }).waitFor({ timeout: 20_000 });
   const kept = await phone.call('mobile.flows', main.id, 'en');
   assert.deepEqual([kept.rev, kept.flows[1].name, kept.flows[1].steps[0].x, kept.flows[1].steps[0].y], [rev, 'My way', 40, 90]);
   await assert.rejects(phone.call('mobile.saveFlows', main.id, flows, now.rev), /just saved elsewhere/);
   const [ring] = structuredClone(flows);
   ring.links.push({ id: 'ring', a: ring.links[0].b, b: ring.links[0].a, kind: 'ok' });
   await assert.rejects(phone.call('mobile.saveFlows', main.id, [ring], rev), /ring without a limit/);
   await assert.rejects(phone.call('mobile.saveFlows', main.id, [{ ...flows[0], use: 'x'.repeat(1_000_001) }], rev), /too long/);
   await assert.rejects(phone.call('mobile.saveFlows', 'x::C:/elsewhere', flows, rev), /no such worktree/);
   assert.equal((await phone.call('mobile.flows', main.id, 'en')).rev, rev, 'nothing refused was saved');

   const { models, tiers } = await phone.call('mobile.flowModels', 'claude');
   assert.ok(models.length && Object.values(tiers).every((one) => models.some(({ value }) => value === one)));
   assert.equal(await phone.call('mobile.flowModels', 'codex'), null, 'an agent that is off');

   const answer = join(bin, 'answer.json');
   const next = structuredClone(flows[1]);
   next.steps[0].what = 'Write less code.';
   await writeFile(answer, JSON.stringify({ text: 'I propose this:', new: false, flow: next }));
   const wish = { agent: 'claude', words: 'PRIVATE', guides: false, lang: 'en', talk: [], flow: flows[1] };
   const offer = await phone.call('mobile.buildFlow', 'b1', main.id, wish);
   assert.deepEqual([offer.by, offer.flow.steps[0].what, offer.fresh], ['claude', 'Write less code.', false]);
   assert.equal((await phone.call('mobile.flows', main.id, 'en')).rev, rev, 'a proposal changes nothing');
   // Stopped by the phone that asked. VI: Chính điện thoại đã nhờ thì dừng được.
   await rm(answer);
   await rm(`${answer}.asked`);
   const stopped = assert.rejects(phone.call('mobile.buildFlow', 'b2', main.id, wish), /was stopped/);
   await until('the agent was asked', () => existsSync(`${answer}.asked`));
   await phone.call('mobile.stopFlowBuild', 'b2');
   await stopped;
   assert.ok(!(await readFile(join(work.profile, 'mobile-audit.log'), 'utf8')).includes('PRIVATE'), 'the words of a flow stay out of the log');
});

test('a task a phone gives waits in the queue of its desk, says why, and goes on as the same one (DTD-2329)', async () => {
   const saved = await phone.call('mobile.flows', main.id, 'en');
   const give = (title, from = main.id) => phone.call('mobile.startFlow', from, { flow: 0, rev: saved.rev, task: { title }, fresh: true, lang: 'en' });
   const waits = async () => (await home()).flows.runs.filter(({ waiting }) => waiting).map(({ id, task, steps }) => [id, task.title, steps[0].note.en]);
   // One at a time, as the person sets it on the computer. VI: Mỗi lúc một task, như người dùng đặt trên máy tính.
   await daemon('flow.most', main.id, 1);
   await holdSaves(true);
   const first = await give('Round the tax');
   assert.equal(first.waiting, undefined);
   const seen = await home();
   assert.deepEqual([seen.worktrees.some(({ id }) => id === first.worktreeId), seen.flows.runs.some(({ worktreeId }) => worktreeId === first.worktreeId)], [false, true], 'the phone has the run before the window saved the tab of its worktree');
   assert.equal((await phone.call('mobile.flows', first.worktreeId, 'en')).rev, saved.rev);
   // Any other place is refused, also a folder that is there. VI: Mọi nơi khác đều bị từ chối, kể cả thư mục có thật.
   for (const place of [`${main.id.split('::')[0]}::${bin}`, `${first.worktreeId}x`, `none::${first.worktreeId.split('::')[1]}`, 'desk', '']) {
      for (const [method, ...args] of [['mobile.flows', place, 'en'], ['mobile.startFlow', place, { flow: 0, rev: saved.rev, task: { title: 'No' } }], ['mobile.saveFlows', place, saved.flows, saved.rev], ['mobile.buildFlow', 'b1', place, { agent: 'claude', words: 'x' }]]) {
         await assert.rejects(phone.call(method, ...args), /no such worktree/, `${method} ${place}`);
      }
   }
   // The third is given from the page of the first, which works in a worktree of its own. VI: Task thứ ba được giao từ trang của task đầu, vốn làm ở worktree riêng.
   const [second, third] = [await give('Sort the orders'), await give('Print the bill', first.worktreeId)];
   assert.deepEqual([second.waiting, second.worktreeId, third.waiting, third.worktreeId], [true, main.id, true, first.worktreeId]);
   await holdSaves(false);
   assert.deepEqual(await waits(), [[second.runId, 'Sort the orders', 'Number 1. This desk works on 1 at a time.'], [third.runId, 'Print the bill', 'Number 2. This desk works on 1 at a time.']]);
   // On the computer all three stand in the PM's room of that project, the first with its Stop. VI: Trên máy tính cả ba nằm trong phòng PM của dự án đó, task đầu có nút Dừng.
   const { pane } = work;
   const room = pane.locator('[data-flow]:visible');
   await goToDesk(pane, 'Checkout');
   // The tile stands where the test before left it, at the drawing board. VI: Ô đang ở bảng vẽ, nơi test trước để lại.
   await showTab(pane, 'flow');
   await zoomTile(room);
   await room.getByRole('button', { name: 'Back to the room', exact: true }).click();
   for (const title of ['Sort the orders', 'Print the bill']) await room.locator('[data-pm-jobs] [data-job][data-state="queue"]').getByText(title).waitFor();
   await room.locator(`[data-pm-jobs] [data-job="${first.runId}"]`).getByRole('button').first().click();
   await room.locator('[data-pm-side]').getByRole('button', { name: 'Stop', exact: true }).waitFor();
   for (const method of ['flow.next', 'flow.unqueue', 'flow.most', 'flow.give', 'flow.stop']) await assert.rejects(phone.call(method, main.id, 3), /Not allowed/);
   await daemon('flow.stop', first.runId);
   await until('the phone hears why the queue is held', async () => /Number 1\. The queue is held, as the task before was stopped/.test((await waits())[0][2]));
   await daemon('flow.next', main.id);
   const run = await until('the next task runs', async () => (await home()).flows.runs.find(({ id, waiting }) => id === second.runId && !waiting), 90_000);
   assert.deepEqual([run.task.title, !!run.lead, run.worktreeId === main.id], ['Sort the orders', true, false]);
   assert.deepEqual((await waits()).map(([id, , note]) => [id, note]), [[third.runId, 'Number 1. This desk works on 1 at a time.']]);
   await daemon('flow.unqueue', main.id, third.runId);
   await daemon('flow.stop', second.runId);
});

test('“làm đi” from a phone reaches the PM and stands in the room, and is no yes to the plan that waits', async () => {
   const here = async () => (await daemon('pm.rooms')).find(({ desk }) => desk === main.id);
   const said = async () => (await daemon('pm.log', main.id, 0)).filter(({ kind }) => kind === 'said').length;
   const given = async () => [(await daemon('flow.runs')).length, (await here()).jobs.filter(({ state }) => state === 'queue').length];
   // Chosen already, so nothing but the yes is missing. VI: Đã chọn cách chạy lệnh, nên chỉ còn thiếu lời đồng ý.
   await daemon('pm.commands', main.id, 'alone');
   const { chatId } = await daemon('pm.open', main.id);
   const { flows } = await daemon('flow.saved', main.id, 'en');
   const briefs = (flows.find((one) => one.main) ?? flows[0]).steps.filter(({ kind }) => kind !== 'in' && kind !== 'gate').map(({ id }) => `--brief "${id}: Do it"`);
   await writeFile(wish, `flowie plan propose --task "Write the notes" --goal "Notes for readers" --do "Do it" ${briefs.join(' ')}`);
   await daemon('pm.send', main.id, 'Please write the notes', []);
   const [plan] = await until('a plan waits', async () => ((await here()).plans.length && (await said()) ? (await here()).plans : undefined), 60_000);
   const [before, answers] = [await given(), await said()];
   await writeFile(wish, '');
   await phone.call('chat.message', chatId, 'làm đi');
   const line = work.pane.locator('[data-pm-room]:visible [data-line="me"]').filter({ hasText: 'làm đi' });
   await line.getByText('from the phone Test phone').waitFor();
   await until('the PM answered it', async () => (await said()) > answers, 60_000);
   assert.deepEqual(await given(), before, 'nothing began and nothing waits its turn');
   assert.deepEqual((await here()).plans.map(({ id, rev }) => [id, rev]), [[plan.id, plan.rev]], 'the plan still waits for the person');
   await daemon('pm.drop', main.id, plan.id);
   // The PM goes on in another chat while the phone still holds this one. VI: PM chuyển sang chat khác trong lúc điện thoại còn giữ chat này.
   await daemon('pm.choose', main.id, 'claude');
   const heard = await said();
   await daemon('pm.send', main.id, 'And now?', []);
   await until('another chat answered', async () => (await here()).pm.chatId !== chatId && (await said()) > heard, 60_000);
   await phone.call('chat.message', chatId, 'still here');
   await work.pane.locator('[data-pm-room]:visible [data-line="me"]').filter({ hasText: 'still here' }).getByText('from the phone Test phone').waitFor();
   await until('the PM answered the old chat too', async () => (await said()) > heard + 1, 60_000);
});

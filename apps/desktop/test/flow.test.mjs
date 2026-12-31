// A task through a flow in the real app (DTD-2281), by the click path from a desk with nothing open: it is given from the menu, the
// person approves the request, a review sends the work back, the deploy waits for the person whatever the agent tries and also after
// the app and the daemon were started again, and it ends. The chart, a step's session and the other ways in come with it.
// VI: Một task đi qua quy trình trong app thật (DTD-2281), theo đúng đường bấm từ một bàn chưa mở gì: giao từ menu, người dùng duyệt
// VI: yêu cầu, một review trả việc lại, deploy chờ người dùng dù agent thử cách nào và cả sau khi app cùng daemon được mở lại, rồi kết
// VI: thúc. Kèm theo là sơ đồ, phiên của một bước và các lối vào khác.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, daemonInfo, openMenu, pressTile, tabRows, until } from './wait.mjs';

let work, bin, hold, log;
const tile = () => work.pane.locator('[data-flow]:visible');
const step = (id) => tile().locator(`[data-step="${id}"]`);
const at = async (id) => step(id).getAttribute('data-state');
const ask = () => tile().locator('[data-flow-ask]');
// The room is what opens; the chart of the same task is one press away (DTD-2329). VI: Phòng là thứ mở ra; sơ đồ của cùng task cách một lần bấm (DTD-2329).
const chart = () => tile().getByRole('button', { name: 'Chart', exact: true }).click();
const dialog = () => work.pane.locator('[data-give-task]');
const runs = () => callDaemon(work.profile, work.app, 'flow.runs');
// Counts the sounds and keeps them silent. The pane draws from its preload's own world. VI: Đếm âm báo mà không phát ra tiếng. Pane vẽ từ thế giới riêng của preload.
const inPane = (code) => work.app.evaluate(({ webContents }, code) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).executeJavaScriptInIsolatedWorld(999, [{ code }]), code);
const countSounds = () => inPane('window.rings = 0; window.AudioContext = class extends OfflineAudioContext { constructor() { super(1, 1, 44100); window.rings += 1; } }; 0');
// As the daemon tells of a question while the app is in front, how often it sounds. VI: Như khi daemon báo có câu hỏi lúc app đang ở trước, xem nó kêu mấy lần.
const soundsFor = async (flow) => {
   await countSounds();
   await work.app.evaluate(({ webContents }, flow) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('ai:notify:sound', { kind: 'needs', place: { worktreeId: 'w', flow } }), flow);
   await work.pane.waitForTimeout(300);
   return inPane('window.rings');
};
const said = async () => (existsSync(log) ? (await readFile(log, 'utf8')).trim().split('\n').map((line) => JSON.parse(line)) : []);
const reached = (id, state) => until(`${id} is ${state}`, async () => (await at(id)) === state, 60_000);
const shots = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'vi'], ['dark', 'vi'], ['light', 'en']]) {
      await work.theme(scheme, lang);
      await work.pane.waitForTimeout(500);
      await work.shot(`flow-${name}-${scheme}-${lang}`);
   }
   await work.theme('light');
   await work.pane.waitForTimeout(300);
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-flow-'));
   [hold, log] = [join(bin, 'hold'), join(bin, 'lead.log')];
   work = await openWorkspaceApp({
      teamRoom: true,
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_HOLD: hold, FAKE_FLOW_LOG: log, FLOWIE_FLOW_TICK_MS: '1000' },
      // Only the stand-in works here, whatever is installed. VI: Ở đây chỉ bản giả làm việc, dù máy có cài gì.
      settings: { defaultAgent: 'claude', agents: { soundNeeds: true, each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   work.pane.setDefaultTimeout(20_000);
   await countSounds();
});
after(async () => {
   await rm(hold, { force: true }).catch(() => {});
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a task is given from an empty Team tile, and the person approves the request before any code', async () => {
   const { pane } = work;
   await openMenu(pane, 'Team');
   await pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   await tile().getByRole('button', { name: 'Give a task' }).last().click();
   await dialog().getByRole('button', { name: 'Give', exact: true }).click();
   assert.equal(await dialog().count(), 1, 'a flow needs something to do');
   await dialog().getByLabel('Task').fill('KV-131: Let customers cancel an order');
   assert.equal(await dialog().getByRole('radiogroup').first().getByRole('radio').count(), 2);
   await dialog().getByRole('radio', { name: /^Full/ }).focus();
   await pane.keyboard.press('ArrowDown');
   assert.equal(await dialog().getByRole('radio', { name: /^Short/ }).getAttribute('aria-checked'), 'true');
   await pane.keyboard.press('ArrowUp');
   await dialog().getByLabel('Access').selectOption('acceptEdits');
   await shots('give');
   await dialog().getByRole('radio', { name: /^Full/ }).waitFor();
   await writeFile(hold, '');
   await dialog().getByRole('button', { name: 'Give', exact: true }).click();
   await dialog().waitFor({ state: 'detached' });
   await tile().locator('[data-working="ba"]').waitFor();
   await tile().locator('[data-task]').getByText('Let customers cancel an order').waitFor();
   await tile().locator('[data-talk="bot"][data-from="in"]').getByText('Do the part ba').waitFor();
   await shots('room');
   await chart();
   await reached('ba', 'run');
   assert.equal(await at('in'), 'done');
   await shots('analyst');
   await rm(hold);
   await ask().getByText('Is this request what you mean?').waitFor();
   assert.equal(await at('g1'), 'ask');
   assert.equal(await at('c1'), 'idle');
   await ask().getByText('Read what the agent wrote').click();
   await ask().getByText('A customer cancels within 30 minutes.').waitFor();
   await until('the bell counts it', async () => (await pane.locator('[data-bell-count]').allInnerTexts()).join('').trim() !== '');
   await shots('request');
});

test('a review that is not satisfied sends the work back, and a step opens its session beside the tile', async () => {
   const { pane } = work;
   await writeFile(hold, '');
   await ask().getByRole('button', { name: 'Approve and go on' }).click();
   await reached('c1', 'run');
   await reached('c2', 'skip');
   assert.equal(await tile().locator('[data-line="g1-c1"]').getAttribute('data-look'), 'live');
   assert.equal(await tile().locator('[data-line="g1-c2"]').getAttribute('data-look'), 'off');
   // The line into the step at work and its ring go on by the short step of the shared beat. VI: Dây dẫn vào bước đang làm và vòng xoay của nó tiến từng nấc ngắn của nhịp chung.
   const along = () => tile().evaluate((node) => Object.fromEntries(node.getAnimations({ subtree: true }).filter((one) => ['flow-go', 'spin'].includes(one.animationName)).map((one) => [one.animationName, Math.round(one.currentTime)])));
   const from = await along();
   assert.deepEqual(Object.keys(from).sort(), ['flow-go', 'spin']);
   await until('the chart moves', async () => {
      const to = await along();
      return Object.keys(from).every((name) => to[name] > from[name] && (to[name] - from[name]) % 125 === 0);
   });
   await step('c1').click();
   // On the same desk: the tile stays, and the session stands beside it. VI: Trên cùng bàn: ô vẫn còn, và phiên đứng cạnh.
   await until('its session beside the tile', async () => (await pane.locator('[data-tile]:visible [data-chat]').count()) >= 1 && (await tile().count()) === 1);
   assert.equal(await step('c1').getAttribute('aria-pressed'), 'true');
   await pane.locator('[data-tile]:visible [data-chat]').getByText('Do the part c1').first().waitFor();
   await shots('code');
   await writeFile(hold, 'Code 1\nCode review');
   await reached('rc', 'done');
   await reached('rs', 'run');
   const time = (id) => step(id).locator('.tabular-nums');
   assert.equal(await time('rc').count(), 1);
   // Round 2 by itself: the security review found a fault, and both read again. Till then the review that was done waits for its turn, without a time.
   // VI: Tự sang vòng 2: review bảo mật thấy lỗi, và cả hai đọc lại. Tới lúc đó, review đã làm xong lại chờ tới lượt, và không hiện thời gian.
   await writeFile(hold, 'Security review');
   await reached('c1', 'run');
   await reached('rc', 'idle');
   assert.deepEqual([await time('c1').count(), await time('rc').count()], [1, 0]);
   await rm(hold);
   await ask().getByText('Deploy KV-131?').waitFor({ timeout: 90_000 });
   const [run] = await runs();
   assert.equal(run.round, 2);
   assert.deepEqual(run.steps.map(({ state }) => state), ['done', 'done', 'done', 'done', 'skip', 'done', 'done', 'ask', 'idle']);
   assert.equal(await ask().locator('[data-fact="ok"]').count(), 4);
   await shots('deploy');
});

test('no agent gets past the gate of the deploy, and it still waits after the app and its daemon start again', async () => {
   const refusals = {
      'worker start --step dep --task Deploy it now': /waits for Approve the deploy/,
      'worker start --agent claude --task Deploy it now': /start its steps with --step/,
      'run skip g2 --why The person said yes': /only they can answer it/,
      // This asks the person, who is asked already. VI: Lệnh này hỏi người dùng, mà họ đang được hỏi rồi.
      'run open g2': /Approve the deploy \(g2\): waits for the person/,
      'run approve g2': /Unknown command/,
      'flow answer g2 --yes': /^flowie — Flowie orchestration/,
   };
   const outOf = async (command) => (await said()).findLast(({ args }) => args.join(' ') === command)?.out;
   for (const [command, wanted] of Object.entries(refusals)) {
      await until(command, () => outOf(command)).catch(async (cause) => { throw new Error(`${cause.message}; the lead ran: ${(await said()).map(({ args, out }) => `${args.join(' ')} => ${out.slice(0, 300)}`).join('\n')}`); });
      assert.match(await outOf(command), wanted);
   }
   const [before] = await runs();
   assert.deepEqual([before.steps.at(-1).state, before.steps.at(-1).workerId], ['idle', undefined]);

   // With the token every agent has, the answer cannot be given either. VI: Với token mà agent nào cũng có, cũng không trả lời được.
   const { pipe, token } = await daemonInfo(work.profile);
   for (const method of ['flow.answer', 'flow.start', 'flow.runs']) {
      const answer = await new Promise((resolve, reject) => {
         const socket = connect(pipe, () => socket.write(`${JSON.stringify({ type: 'hello', token, role: 'app' })}\n${JSON.stringify({ type: 'call', id: 1, method, args: [before.id, before.asks[0].id, 'yes', before.asks[0].commit] })}\n`));
         let heard = '';
         socket.on('error', reject);
         socket.on('data', (chunk) => {
            const line = (heard += chunk).split('\n').find((one) => /"id":1/.test(one));
            if (line) (socket.destroy(), resolve(JSON.parse(line)));
         });
      });
      assert.equal(answer.error?.message, 'Unknown method.');
   }

   // On Windows what `safeStorage` seals with is in a file Chromium writes some ten seconds after the first start; a daemon ended by force
   // before that cannot open its key again. VI: Trên Windows, thứ `safeStorage` dùng để niêm nằm trong file mà Chromium ghi khoảng mười giây sau lần
   // VI: mở đầu tiên; daemon bị tắt cưỡng bức trước lúc đó thì không mở lại được khoá của nó.
   if (process.platform === 'win32') await until('the system key is on the disk', async () => /os_crypt/.test(await readFile(join(work.profile, 'daemon', 'Local State'), 'utf8').catch(() => '')), 60_000);
   // The daemon goes too, so the next one reads the run from its file. VI: Daemon cũng tắt, nên daemon sau đọc lần chạy từ file.
   // With the run waiting for the person it may leave by itself once the app is gone. VI: Khi lần chạy đang chờ người dùng, nó có thể tự nghỉ ngay khi app đã tắt.
   const { pid } = await daemonInfo(work.profile);
   await work.reopen(async () => {
      try {
         process.kill(pid);
      } catch (cause) {
         assert.equal(cause.code, 'ESRCH');
      }
      await until('the daemon is gone', () => {
         try {
            return !process.kill(pid, 0);
         } catch {
            return true;
         }
      });
   });
   work.pane.setDefaultTimeout(20_000);
   await ask().getByText('Deploy KV-131?').waitFor();
   await shots('room-deploy');
   const [now] = await runs();
   assert.deepEqual([now.asks, now.steps.map(({ state }) => state)], [before.asks, before.steps.map(({ state }) => state)]);

   // In the Dock layout what waits is in the list of its button, from any page. VI: Ở bố cục Dock, việc đang chờ nằm trong danh sách của nút, từ trang nào cũng mở được.
   const layout = async (name) => {
      await work.pane.getByRole('button', { name: /^Command palette/ }).click();
      await work.pane.getByRole('combobox').fill(`Layout: ${name}`);
      await work.pane.keyboard.press('Enter');
   };
   await layout('Dock');
   const dock = work.pane.locator('[data-dock]');
   await dock.getByRole('button', { name: 'Menu', exact: true }).click();
   await dock.getByRole('button', { name: 'Automations' }).click();
   await tile().waitFor({ state: 'detached' });
   assert.equal(await soundsFor(now.id), 1, 'on another page the question is heard');
   await dock.getByRole('button', { name: 'Needs you: 1' }).click();
   const waits = dock.locator('[data-dock-requests]').getByRole('button', { name: 'KV-131 · Deploy KV-131?' });
   await waits.waitFor();
   await shots('dock');
   if (!(await waits.isVisible())) await dock.getByRole('button', { name: 'Needs you: 1' }).click();
   await waits.click();
   await ask().getByText('Deploy KV-131?').waitFor();
   assert.equal(await soundsFor(now.id), 0, 'the tile in front shows it already');
   await shots('dock-tile');
   await layout('Loose tiles');
   await dock.waitFor({ state: 'detached' });

   await ask().getByRole('button', { name: 'Deploy', exact: true }).click();
   await until('the run ended', async () => (await tile().locator('[data-run]').getAttribute('data-state')) === 'done', 60_000);
   await chart();
   assert.equal(await at('dep'), 'done');
   assert.equal(await ask().count(), 0);
   await shots('done');
});

test('from a chat the chat leads; a run is stopped and taken off the list; arrows move between steps; a narrow tile stands the chart up', async () => {
   const { pane } = work;
   await openMenu(pane, 'Claude');
   await pane.locator('[data-launcher]').getByRole('option', { name: /^New Claude.* agent$/ }).click();
   const chats = pane.locator('[data-tile]:visible', { has: pane.locator('[data-chat]') });
   const chat = chats.filter({ hasNotText: 'Do the part c1' }).last();
   await chat.locator('[data-chat-input]').waitFor();
   await writeFile(hold, '');
   // By its name in the menu too; it takes the chat in front. VI: Theo tên trong menu cũng được; nó lấy chat đang ở trước.
   await openMenu(pane, 'Give a task to a flow');
   await pane.keyboard.press('Enter');
   await dialog().getByText('leads it, in its own worktree').waitFor();
   await dialog().getByRole('button', { name: 'Cancel' }).click();
   await pressTile(chat, /^Workers$/);
   await pane.getByRole('button', { name: 'Give a task to a flow…' }).click();
   await dialog().getByText('leads it, in its own worktree').waitFor();
   await dialog().getByLabel('Task').fill('Tidy the read me');
   await dialog().getByRole('radio', { name: /^Short/ }).click();
   await dialog().getByRole('button', { name: 'Give', exact: true }).click();
   await dialog().waitFor({ state: 'detached' });
   await chart();
   await reached('c1', 'run');
   const tasks = () => tile().locator('[data-team-tasks]').click();
   await tasks();
   await tile().getByRole('menuitem', { name: /KV-131.*deployed/ }).waitFor();
   await pane.keyboard.press('Escape');
   await step('c1').focus();
   await pane.keyboard.press('ArrowRight');
   assert.equal(await step('rc').evaluate((node) => node === document.activeElement), true);
   assert.equal(await tile().locator('[data-flow-chart]').getAttribute('data-flow-chart'), 'down');
   await shots('narrow');
   // With less motion nothing turns or runs, and what each step does can still be told by its mark and its words.
   // VI: Khi giảm chuyển động thì không gì quay hay chạy, và vẫn biết mỗi bước đang ra sao nhờ dấu và chữ.
   const moving = () => tile().evaluate((node) => node.getAnimations({ subtree: true }).filter((one) => one.effect.getTiming().iterations === Infinity).length);
   assert.ok((await moving()) > 0);
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await until('nothing moves', async () => (await moving()) === 0);
   assert.equal(await at('c1'), 'run');
   await shots('still');
   await pane.emulateMedia({ reducedMotion: null });
   await tile().getByRole('button', { name: 'Stop Tidy the read me' }).click();
   await pane.getByRole('alertdialog').getByRole('button', { name: 'Stop the task' }).click();
   await tile().locator('[data-run][data-state="stopped"]').waitFor();
   await rm(hold);
   await tasks();
   await tile().getByRole('button', { name: /^Take Tidy the read me off the list/ }).click();
   await until('one run left', async () => (await runs()).length === 1);
   assert.equal(await tabRows(pane, 'flow').count(), 1);
});

test('a desk keeps what was said in its tasks, and a second task waits until the person lets it go on (DTD-2329)', async () => {
   const room = async () => (await callDaemon(work.profile, work.app, 'flow.rooms')).find(({ desk }) => desk === place);
   const logOf = (id) => callDaemon(work.profile, work.app, 'flow.log', id);
   // It works in a worktree of its own, and shows at the desk it was given at. VI: Nó làm ở worktree riêng, và hiện ở bàn đã giao nó.
   const [{ id: first, desk: place, worktreeId: own }] = await runs();
   assert.notEqual(own, place);
   assert.deepEqual((await room()).done.map(({ id, state, task }) => [id, state, task.identifier]), [[first, 'done', 'KV-131']]);
   const told = await logOf(first);
   // Across the restart above too, each thing once and in its order. VI: Kể cả qua lần mở lại ở trên, mỗi điều một lần và đúng thứ tự.
   assert.deepEqual(told.map(({ n }) => n), told.map((_, index) => index + 1));
   const has = (kind, step) => told.filter((one) => one.kind === kind && (one.step ?? one.ask?.step) === step).length;
   assert.deepEqual([told[0].kind, told.at(-1).kind === 'end' || told.at(-1).kind === 'said', has('brief', 'c1'), has('report', 'c1'), has('answer', 'g2'), has('ask', 'g2')], ['start', true, 2, 2, 1, 1]);
   assert.equal(told.find(({ kind, step }) => kind === 'brief' && step === 'c1').text.includes('Do the part c1'), true);
   assert.equal(told.some(({ kind, step }) => kind === 'said' && !step), true, 'what the lead said is there');

   await writeFile(hold, '');
   const [, short] = await callDaemon(work.profile, work.app, 'flow.list', 'en', place);
   const give = (title) => callDaemon(work.profile, work.app, 'flow.give', place, { flow: short, task: { title }, agent: 'claude', permissionMode: 'acceptEdits' });
   // One at a time, as the person sets it. VI: Mỗi lúc một task, như người dùng đặt.
   await callDaemon(work.profile, work.app, 'flow.most', place, 1);
   const { run } = await give('Round the tax');
   assert.deepEqual([run.desk, run.worktreeId, run.state], [place, place, 'run']);
   assert.ok((await give('Sort the orders')).waiting);
   assert.deepEqual((await room()).queue.map(({ task }) => task.title), ['Sort the orders']);
   await callDaemon(work.profile, work.app, 'flow.stop', run.id);
   await until('the queue is held', async () => (await room()).held === 'stopped');
   assert.equal((await runs()).length, 2);
   await callDaemon(work.profile, work.app, 'flow.next', place);
   await until('the next task runs', async () => (await runs()).some(({ task, state }) => task.title === 'Sort the orders' && state === 'run'), 60_000);
   assert.deepEqual((await room()).queue, []);
   await callDaemon(work.profile, work.app, 'flow.forget', first);
   assert.deepEqual([(await logOf(first)).length, (await room()).done.length], [0, 1]);
   await callDaemon(work.profile, work.app, 'flow.stop', (await runs()).at(-1).id);
   await rm(hold);
});

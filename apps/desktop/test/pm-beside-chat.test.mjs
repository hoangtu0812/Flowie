// The room of a project's PM and a conversation with a colleague at one desk (DTD-2423, DTD-2417): two kinds of tile that were made apart. Their
// names, the shelf, the page of Chat over the desk, and the layout after the app opens again. The server and the jobs are made up.
// VI: Phòng PM của dự án và cuộc trò chuyện với đồng nghiệp trên cùng một bàn (DTD-2423, DTD-2417): hai loại ô được làm riêng. Kiểm tra tên, khay,
// VI: trang Chat nằm trên bàn, và bố cục sau khi app mở lại. Máy chủ và các việc đều là giả.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { fakePeople } from './fixtures/fake-people.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { contentSize, openMenu, tabRows, until } from './wait.mjs';

let work, fake, bin, ROOMS, JOURNAL;
const room = () => work.pane.locator('[data-pm-room]:visible');
const chat = () => work.pane.locator('[data-tab-kind="people"]:visible');
const page = () => work.pane.locator('[data-people="open"]');
const chatButton = () => work.pane.locator('[data-desk-list]').getByRole('button', { name: /^Chat(,|$)/ }).last();
const side = async () => {
   const [one, other] = [await room().boundingBox(), await chat().boundingBox()];
   return one && other && one.width > 200 && other.width > 200 && (one.x + one.width <= other.x + 1 || other.x + other.width <= one.x + 1);
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-pm-chat-'));
   const sample = join(bin, 'sample.mjs');
   await build({ entryPoints: ['test/pm-room-sample.ts'], bundle: true, format: 'esm', platform: 'node', outfile: sample, logLevel: 'silent' });
   ({ ROOMS, JOURNAL } = await import(pathToFileURL(sample).href));
   fake = await fakePeople();
   fake.say('direct', 'binh', 'Can customers cancel an order now?');
   fake.say('direct', 'me', 'The bots are on it');
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FLOWIE_PEOPLE_RETRY_MS: '300', FLOWIE_PEOPLE_BEAT_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, people: { address: fake.url }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (_repository, git) => void git('commit', '-q', '--allow-empty', '-m', 'first'),
   });
   work.pane.setDefaultTimeout(20_000);
   await contentSize(work.app, work.pane, 1440, 900);
});
after(async () => {
   await work?.end();
   fake.close();
   await rm(bin, { recursive: true, force: true });
});

test('a conversation opens beside the room, each under its own name', async () => {
   const { pane } = work;
   await openMenu(pane, 'Team');
   await pane.locator('[data-launcher]').getByText('Team', { exact: true }).first().click();
   await room().waitFor();
   await chatButton().click();
   await pane.locator('[data-people]').getByRole('button', { name: 'Sign in', exact: true }).click();
   const inWindow = (code) => work.app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript(code, true), code);
   await until('the sign-in page', () => inWindow('!!document.querySelector("#microsoft")').catch(() => false));
   await inWindow('document.querySelector("#microsoft").click()').catch(() => {});
   await page().waitFor();
   assert.equal(await room().count(), 0, 'the page of Chat lies over the desk');
   await pane.locator('[data-conversation="direct"]').click();
   await page().getByRole('button', { name: 'Open beside an agent chat' }).click();
   await chat().getByText('The bots are on it').waitFor();
   await until('side by side', side);
   await tabRows(pane, 'flow', 'PM').waitFor();
   await tabRows(pane, 'people', 'Trần Bình').waitFor();
});

test('words typed in one do not reach the other', async () => {
   const { pane } = work;
   await room().locator('[data-pm-input]').click();
   await pane.keyboard.type('for the PM');
   const message = chat().getByRole('textbox', { name: /^Message / });
   await message.click();
   await pane.keyboard.type('for Bình');
   assert.equal(await message.inputValue(), 'for Bình');
   assert.match(await room().locator('[data-pm-input]').evaluate((box) => box.value ?? box.innerText), /^for the PM\s*$/);
   await message.press('Enter');
   await until('sent', () => fake.conversations.get('direct').messages.at(-1).content === 'for Bình');
});

test('the launcher and the shelf know the conversation by the person', async () => {
   const { pane } = work;
   await openMenu(pane, 'Trần');
   await pane.locator('[data-launcher]').getByRole('option', { name: /Trần Bình/ }).first().click();
   await pane.locator('[data-launcher]').waitFor({ state: 'detached' });
   await until('the conversation is in front', () => chat().evaluate((tile) => !!(tile.closest('[data-tile]') ?? tile).matches('[data-front]')));
   await pane.keyboard.press('ControlOrMeta+Alt+s');
   const chip = pane.locator('[data-shelf]:visible [data-shelved]');
   await chip.getByText('Trần Bình').waitFor();
   assert.equal(await chip.getByRole('button', { name: 'Close Trần Bình', exact: true }).count(), 1);
   await room().waitFor();
   await chip.getByRole('button').first().click();
   await chat().waitFor();
   await tabRows(pane, 'flow', 'PM').getByRole('button').first().click();
   await room().waitFor();
});

test('both are where they were after the app opens again', async () => {
   const rows = () => work.pane.locator('[data-tab-row]').evaluateAll((all) => all.map((row) => row.dataset.kind));
   const before = await rows();
   await until('side by side', side);
   await work.reopen();
   work.pane.setDefaultTimeout(20_000);
   await contentSize(work.app, work.pane, 1440, 900);
   await chat().getByText('for Bình').waitFor();
   assert.deepEqual(await rows(), before);
   await room().waitFor();
   await until('side by side again', side);
   await tabRows(work.pane, 'people', 'Trần Bình').waitFor();
});

// The room shows what its bots ask; while the page of Chat lies over it, the card in the corner has to (ReplyCard.tsx).
// VI: Phòng hiện điều các bot của nó hỏi; khi trang Chat nằm trên phòng thì thẻ ở góc phải làm việc đó (ReplyCard.tsx).
test('a request of a bot is in the room, and in the corner while the page of Chat covers the room', async () => {
   const { pane } = work;
   const card = () => pane.locator('[data-reply-card]');
   const [job] = ROOMS.working.jobs;
   const steps = job.steps.map((step, at) => (at ? step : { ...step, state: 'ask', chatId: 'code-chat', worktreeId: work.worktreeId }));
   const request = (id, command) => ({ kind: 'approval', id, toolName: 'Bash', input: { command }, state: 'pending' });
   const chatNow = { chatId: 'code-chat', worktreeId: work.worktreeId, agent: 'claude', status: 'waiting', model: '', permissionMode: 'default', effort: 'default', models: [], others: [], canFork: false, commands: [], queued: [] };
   const tell = (...events) => work.app.evaluate(({ webContents }, events) => {
      const window = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      for (const event of events) window.send(...event);
   }, events);
   await work.app.evaluate(({ webContents }, { room, run, chat, request }) => {
      globalThis.answers = [];
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      const instead = (channel, answer) => {
         const own = handlers.get(channel);
         handlers.set(channel, (event, first, ...rest) => answer(first, rest) ?? own(event, first, ...rest));
      };
      instead('daemon:call', (method) => (method === 'pm.rooms' ? { value: [room] } : method === 'flow.runs' ? { value: [run] } : undefined));
      instead('chat:open', (chatId) => (chatId === 'code-chat' ? { value: { ...chat, records: [request] } } : undefined));
      instead('chat:answer', (chatId, rest) => (chatId === 'code-chat' ? (globalThis.answers.push(rest), { value: null }) : undefined));
   }, JSON.parse(JSON.stringify({
      room: { ...ROOMS.working, desk: work.worktreeId, jobs: [{ ...job, steps }] },
      run: { id: job.id, rev: 1, flow: { name: job.flow }, task: job.task, worktreeId: work.worktreeId, desk: work.worktreeId, lead: '', agent: 'claude', state: 'run', round: 1, startedAt: job.startedAt, asks: [], links: [], steps: steps.map(({ role: _role, ...step }) => ({ ...step, icon: 'code', agent: 'claude', access: 'edit', what: '' })) },
      chat: chatNow,
      request: request('run-1', 'npm test -- orders'),
   })));
   // Its tab is on the shelf, as every bot's is. VI: Tab của nó nằm trên khay, như tab của mọi bot.
   await tell(['ai:orch:open', { worktreeId: work.worktreeId, chatId: 'code-chat', agent: 'claude', worker: 'Code' }], ['flow:changed']);
   await tabRows(pane, 'agent-session', 'Code').waitFor();
   await room().getByText(/asks to run: npm test -- orders/).waitFor();
   assert.equal(await card().count(), 0, 'the room shows it');

   await chatButton().click();
   await page().waitFor();
   await card().getByText('npm test -- orders').waitFor();
   assert.equal(await room().count(), 0);
   const [over, box] = [await card().boundingBox(), await page().boundingBox()];
   assert.ok(over.y + 1 >= box.y + box.height || over.x >= box.x + box.width || over.x + over.width <= box.x, `the card covers the page of Chat: ${JSON.stringify([over, box])}`);

   // Back at the desk the room has it again, and only the room. VI: Về lại bàn thì phòng lại hiện nó, và chỉ phòng hiện.
   await pane.locator('[data-people-list]').getByRole('button').first().click();
   await room().getByText(/asks to run: npm test -- orders/).waitFor();
   await card().waitFor({ state: 'detached' });

   await chatButton().click();
   await card().getByRole('button', { name: 'Allow', exact: true }).click();
   const answers = await until('it is answered', () => work.app.evaluate(() => globalThis.answers.length && globalThis.answers));
   assert.deepEqual(answers.map(([id, { decision }]) => [id, decision]), [['run-1', 'allow']]);
   await tell(['ai:chat:record', 'code-chat', { ...request('run-1', 'npm test -- orders'), state: 'allowed' }], ['ai:chat:state', 'code-chat', { ...chatNow, status: 'working' }]);
   await card().waitFor({ state: 'detached' });
   await pane.locator('[data-people-list]').getByRole('button').first().click();
   await room().waitFor();
});

const EVIDENCE = process.env.FLOWIE_TEST_EVIDENCE && join(process.env.FLOWIE_TEST_EVIDENCE, 'pm-beside-chat');
test('pictures, to lay beside the approved ones', { skip: !EVIDENCE }, async () => {
   mkdirSync(EVIDENCE, { recursive: true });
   const { pane } = work;
   await work.app.evaluate(({ webContents }, state) => {
      const window = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      const own = window.ipc._invokeHandlers.get('daemon:call');
      window.ipc._invokeHandlers.set('daemon:call', (event, method, ...args) => method === 'pm.rooms' ? { value: [state.room] } : method === 'pm.log' ? { value: state.lines.filter(({ n }) => n > args[1]) } : method === 'pm.open' ? { value: { chatId: 'pm-chat' } } : own(event, method, ...args));
      window.send('flow:changed');
   }, JSON.parse(JSON.stringify({ room: { ...ROOMS.approve, desk: work.worktreeId }, lines: JOURNAL })));
   await room().locator('[data-job]').first().waitFor();
   for (const [scheme, lang] of [['light', 'vi'], ['dark', 'en']]) {
      await work.theme(scheme, lang);
      for (const [name, width] of [['wide', 1440], ['narrow', 820]]) {
         await contentSize(work.app, pane, width, 900);
         await pane.waitForTimeout(700);
         await pane.screenshot({ path: join(EVIDENCE, `beside-${name}-${scheme}.png`) });
      }
      await contentSize(work.app, pane, 1440, 900);
      await pane.locator('[data-desk-list]').getByRole('button', { name: /^Chat(,|$)/ }).last().click();
      await page().waitFor();
      await pane.waitForTimeout(700);
      await pane.screenshot({ path: join(EVIDENCE, `page-${scheme}.png`) });
      await pane.locator('[data-people-list]').getByRole('button').first().click();
      await room().waitFor();
   }
});

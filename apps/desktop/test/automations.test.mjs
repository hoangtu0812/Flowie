// Automations in the real app (DTD-2122): one that belonged to a bot goes on in that bot's folder, a new one stands on its own
// in a project, and one runs with the window closed and is found afterwards.
// VI: Automation trong app thật (DTD-2122): automation từng thuộc về bot vẫn chạy trong thư mục của bot đó, automation mới đứng
// VI: riêng trong một dự án, và một automation chạy lúc cửa sổ đóng rồi vẫn tìm lại được.
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { appKeyOf } from './app-key.mjs';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, daemonInfo, pressTile, showTab, tabRows, until } from './wait.mjs';

const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const TOMORROW = Date.now() + 86_400_000;
let work, saved, refuses;
const pane = () => work.pane;
const row = (name) => pane().locator(`[data-automation-row="${name}"]`);
const openForm = async (name) => {
   await row(name).getByRole('button').first().click();
   await pane().getByRole('dialog').waitFor();
};
const openPage = () => pane().getByRole('button', { name: 'Automations', exact: true }).first().click();
const shown = (words) => pane().locator('[data-chat]:visible').getByText(words).first().waitFor();
const daemon = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const kept = async (name) => JSON.parse(await readFile(join(work.profile, name), 'utf8'));
const named = async (name) => Object.values((await kept('ai-workspace.json')).session.tabsByWorktree).flat().filter(({ customLabel }) => customLabel?.replace(/^.* · /, '') === name);

before(async () => {
   // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
   const bin = await mkdtemp(join(tmpdir(), 'flowie-automations-bin-'));
   if (process.platform === 'win32') await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
   else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   refuses = join(bin, 'refuses');
   work = await openWorkspaceApp({
      env: { FAKE_CLAUDE_REFUSES: refuses, FLOWIE_CLAUDE_PATH: FAKE, PATH: `${bin}${delimiter}${process.env.PATH}`, FLOWIE_AUTOMATION_TICK_MS: '1000' },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
      seed: async (profile) => {
         await mkdir(join(profile, '..', 'bots', 'nunu'), { recursive: true });
         const chat = { chatId: 'home', title: 'Home', kind: 'home', createdAt: 1 };
         const bot = {
            id: 'b1', folder: 'nunu', name: 'Nunu', agent: 'claude', model: 'opus', effort: 'high', permissionMode: 'plan', homeChatId: 'home', itemsStaleDays: 5, homeTurns: 0, createdAt: 1,
            chats: [chat], look: { on: false, every: 'every-4h', weekdaysOnly: false, focus: '', failures: 0 }, tidy: { on: false, at: '03:00', failures: 0 },
         };
         const automation = { id: 'a1', botId: 'b1', name: 'Morning report', prompt: 'where are you', enabled: true, runsIn: 'home', schedule: { kind: 'daily', time: '09:00' }, nextRunAt: TOMORROW, runs: [], createdAt: 1 };
         saved = [automation];
         await writeFile(join(profile, 'bots.json'), JSON.stringify({ bots: [bot], items: [], suggestions: [], dismissed: [], automations: saved }));
      },
   });
   work.pane.setDefaultTimeout(20_000);
});
after(() => work?.end());

test('an automation of a bot goes on as it was, in the folder of the bot, and opens a chat of its own', async () => {
   await openPage();
   await row('Morning report').getByText(/Daily at 09:00/).waitFor();
   const [one] = await kept('automations.json');
   assert.deepEqual([one.enabled, one.nextRunAt, one.model, one.effort, one.permissionMode, one.owner], [true, TOMORROW, 'opus', 'high', 'plan', 'Nunu']);
   assert.deepEqual((await kept('bots.json')).automations, saved);

   await openForm('Morning report');
   const dialog = pane().getByRole('dialog');
   assert.equal(await dialog.getByLabel('Runs in').locator('option:checked').innerText().then((words) => words.trim()), 'Nunu’s folder');
   await dialog.getByLabel('Model').locator('option[value="opus"]').waitFor({ state: 'attached' });
   assert.deepEqual([await dialog.getByLabel('Model').inputValue(), await dialog.getByLabel('Effort').inputValue(), await dialog.getByLabel('Permissions').inputValue()], ['opus', 'high', 'plan']);
   await work.shot('automation-converted');
   await dialog.getByRole('button', { name: 'Save' }).click();
   await dialog.waitFor({ state: 'detached' });
   assert.equal((await kept('automations.json'))[0].folder, one.folder);

   await row('Morning report').getByRole('button', { name: 'Run now' }).click();
   await shown(/In .*\/bots\/nunu now\./);
   await work.shot('automation-run-bot');
});

test('a new one needs no bot: it runs in the project chosen, with the agent, model and permissions chosen', async () => {
   await openPage();
   await pane().getByRole('button', { name: 'New automation' }).click();
   const dialog = pane().getByRole('dialog');
   await dialog.getByLabel('Name', { exact: true }).fill('Look at the code');
   await dialog.getByPlaceholder('What the agent does on each run').fill('where are you');
   await dialog.getByLabel('Runs in').selectOption({ label: 'Checkout' });
   await dialog.getByLabel('Model').selectOption('opus');
   await dialog.getByLabel('Effort').selectOption('low');
   await dialog.getByLabel('Permissions').selectOption('bypassPermissions');
   await work.shot('automation-new');
   await work.theme('dark', 'vi');
   await pane().waitForTimeout(400);
   await work.shot('automation-new-dark-vi');
   await work.theme('light');
   // What Save refuses is said in the form, which stays as it was filled in. VI: Điều Save từ chối được nói ngay trong form, và form giữ nguyên những gì đã điền.
   const kind = dialog.locator('select:has(option[value=cron])');
   await kind.selectOption('cron');
   await dialog.locator('input.font-mono').fill('9 o’clock');
   await dialog.getByRole('button', { name: 'Save' }).click();
   await dialog.getByRole('alert').getByText(/cron/i).waitFor();
   await work.shot('automation-refused');
   await kind.selectOption('daily');
   await dialog.getByRole('button', { name: 'Save' }).click();
   await row('Look at the code').getByText('Checkout', { exact: false }).first().waitFor();
   await work.shot('automations-page');
   const made = (await daemon('automations.list')).find(({ name }) => name === 'Look at the code');
   assert.deepEqual([made.model, made.effort, made.permissionMode, made.project, made.folder, made.owner], ['opus', 'low', 'bypassPermissions', work.repository.replaceAll('\\', '/'), undefined, undefined]);
   await row('Look at the code').getByRole('button', { name: 'Run now' }).click();
   await shown(/In .*\/checkout now\./);
   await work.shot('automation-run-project');
});

test('one runs with the window closed, and its chat opens from the page afterwards', async () => {
   await daemon('automations.create', { name: 'Night work', prompt: 'where are you', schedule: { kind: 'once', at: Date.now() + 15_000 }, project: 'home' });
   const night = async () => (await kept('automations.json')).find(({ name }) => name === 'Night work');
   let closed;
   await work.reopen(async () => {
      closed = Date.now();
      await until('the run', async () => (await night()).runs.length === 1, 60_000);
   });
   assert.ok((await night()).runs[0].at > closed, 'it ran while the window was closed');
   work.pane.setDefaultTimeout(20_000);
   await openPage();
   assert.equal(await row('Night work').getByRole('checkbox').isChecked(), false);
   await row('Night work').getByTitle('Open the last run').click();
   await shown(/In .* now\./);
   assert.equal((await night()).runs.length, 1);
   assert.deepEqual((await kept('bots.json')).automations, saved);
});
test('runs from while the window was closed show themselves: what waits needs the person, what finished is unread, once an automation', async () => {
   // Nothing in sight takes them, so they wait on the shelf unread. VI: Không ô nào đang thấy nhận chúng, nên chúng chờ trong khay, chưa đọc.
   const bell = () => pane().getByRole('button', { name: /^Activity/ }).first();
   const made = async (name, prompt) => (await daemon('automations.create', { name, prompt, schedule: { kind: 'daily', time: '09:00' }, project: work.repository })).id;
   const [asks, hourly, quiet] = [await made('Asks first', 'write the notes'), await made('Every hour', 'where are you'), await made('Nothing new', 'say nothing')];
   const runs = async (name) => (await kept('automations.json')).find((one) => one.name === name).runs;
   await bell().click();
   if (await pane().getByRole('button', { name: 'Mark all read' }).isEnabled()) await pane().getByRole('button', { name: 'Mark all read' }).click();
   // The key comes from the app, which is closed then. VI: Khoá lấy từ app, lúc đó đã đóng.
   const key = await appKeyOf(work.app);
   await work.reopen(async () => {
      for (const id of [asks, hourly, hourly, hourly, quiet]) await callDaemon(work.profile, { evaluate: async () => key }, 'automations.run', id);
      await until('the runs that can end', async () => [...(await runs('Every hour')), ...(await runs('Nothing new'))].filter(({ status }) => status === 'finished').length === 4, 60_000);
   });
   work.pane.setDefaultTimeout(20_000);
   await until('two on the bell', async () => (await pane().locator('[data-bell-count]').allInnerTexts())[0] === '2');
   await pane().locator('[data-needs]').getByText('Asks first').waitFor();
   await bell().click();
   await pane().getByText(/Claude Code · .*\d\d:\d\d · Asks first wants your approval/).waitFor();
   // Of three finished ones the newest keeps its tab, though none was read; the others are one line. VI: Trong ba lần đã xong, lần mới
   // VI: nhất giữ tab, dù chưa lần nào được đọc; các lần kia gộp một dòng.
   await until('one tab for them', async () => (await named('Every hour')).length === 1);
   assert.equal((await named('Every hour'))[0].chatId, (await runs('Every hour'))[0].chatId);
   assert.equal((await named('Asks first')).length, 1);
   await until('one line for the older ones', async () => (await pane().getByText(/Claude Code finished · (.*\d\d:\d\d · )?Every hour/).count()) === 2);
   assert.equal((await pane().locator('[data-bell-count]').allInnerTexts())[0], '2');
   assert.equal(await pane().getByText(/Nothing new/).count(), 0, 'one with nothing to tell is only in its list');
   await work.shot('automation-runs-after-closed');

   await openPage();
   await row('Asks first').getByText(/waiting for you/).waitFor();
   await row('Every hour').getByText(/\(finished\)/).waitFor();
   await work.theme('dark', 'vi');
   await row('Asks first').getByText(/đang chờ bạn/).waitFor();
   await work.shot('automation-status-dark-vi');
   await work.theme('light');

   // Its list says which were not read; one opened from there is read, and stays. VI: Danh sách của nó ghi lần nào chưa đọc; lần mở từ đó thì đã đọc, và ở lại.
   await openForm('Every hour');
   const list = pane().getByRole('dialog').getByText(/by hand · finished/);
   assert.deepEqual((await list.allInnerTexts()).map((text) => text.endsWith('not read')), [true, true, true]);
   await work.shot('automation-not-read');
   await list.last().click();
   await shown(/In .*\/checkout now\./);
   await openPage();
   await openForm('Every hour');
   assert.deepEqual((await list.allInnerTexts()).map((text) => text.endsWith('not read')), [true, true, false]);
   await pane().getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
   await until('the older one stays open', async () => (await named('Every hour')).length === 2);
});

test('an older run leaves its tab only when a newer one opens, and never one in a tile or with a file attached', async () => {
   const { id } = await daemon('automations.create', { name: 'Side by side', prompt: 'where are you', schedule: { kind: 'daily', time: '09:00' }, project: work.repository });
   const runs = async () => (await kept('automations.json')).find((one) => one.id === id).runs;
   const next = async () => {
      const { chatId } = await daemon('automations.run', id);
      await until('the run finished', async () => (await runs())[0].status === 'finished');
      await until('its tab', async () => (await named('Side by side')).some((tab) => tab.chatId === chatId));
      return chatId;
   };
   const open = async () => (await named('Side by side')).map(({ chatId }) => chatId);
   const first = await next();
   await showTab(pane(), undefined, 'Side by side');
   await shown(/In .*\/checkout now\./);
   const second = await next();
   assert.deepEqual(await open(), [first, second], 'the first stands in a tile');
   // Told apart by the time each started. VI: Phân biệt bằng giờ mỗi lần bắt đầu.
   for (const { customLabel } of await named('Side by side')) assert.match(customLabel, /^\d\d\/\d\d,? \d\d:\d\d · Side by side$/);
   const third = await next();
   await until('the second gone', async () => (await open()).join() === [first, third].join());
   // Reading one, and time, close nothing. VI: Đọc một lần chạy, hay thời gian trôi qua, không đóng gì.
   await tabRows(pane(), undefined, 'Side by side').nth(1).getByRole('button').first().click();
   await pane().waitForTimeout(1500);
   assert.deepEqual(await open(), [first, third]);
   // Put away with a file attached it stays too. VI: Cất đi khi đã đính kèm file thì nó cũng ở lại.
   const front = pane().locator('[data-tile][data-front]:visible');
   await front.locator('[data-attach-input]').setInputFiles([{ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
   await front.getByText('plan.txt').first().waitFor();
   await work.shot('automation-side-by-side');
   await pressTile(front, /^Put on the shelf/);
   const fourth = await next();
   assert.deepEqual((await open()).slice(-2), [third, fourth]);
});

test('a run stays while a worker it started is out, and gets its report; with its tab closed the person is told and opens it again', async () => {
   const { id } = await daemon('automations.create', { name: 'With help', prompt: 'start a held worker named part-one', schedule: { kind: 'daily', time: '09:00' }, project: work.repository });
   const runs = async () => (await kept('automations.json')).find((one) => one.id === id).runs;
   const worker = async (name) => (await kept('orchestration.json')).workers.find((one) => one.name === name);
   const open = async () => (await named('With help')).map(({ chatId }) => chatId);
   const next = async (prompt) => {
      if (prompt) await daemon('automations.update', id, { prompt });
      const { chatId } = await daemon('automations.run', id);
      await until('the run finished', async () => (await runs())[0].status === 'finished');
      await until('its tab', async () => (await open()).includes(chatId));
      return chatId;
   };
   // Its worker's request is answered; the turn then ends without `done`, which is reported to the run. VI: Yêu cầu của worker được trả lời; lượt sau đó kết thúc mà không có `done`, và điều này được báo cho lần chạy.
   const letGo = async (name) => {
      const { chatId } = await worker(name);
      const { records } = await until('its request', async () => {
         const chat = await daemon('chat.open', chatId, (await worker(name)).worktreeId, 'claude');
         return chat.records.some(({ kind, state }) => kind === 'approval' && state === 'pending') && chat;
      });
      await daemon('chat.answer', chatId, records.findLast(({ kind }) => kind === 'approval').id, { decision: 'allow' });
   };
   const told = async (chatId) => (await kept('orchestration.json')).mail.some(({ to, type, read }) => to === `chat:${chatId}` && type === 'turn_ended' && read);

   const first = await next();
   const second = await next('where are you');
   await pane().waitForTimeout(1000);
   assert.deepEqual(await open(), [first, second], 'its worker still runs');
   const under = pane().locator('[data-worker-row]', { hasText: 'part-one' });
   await under.waitFor();
   await work.shot('automation-with-worker');
   await letGo('part-one');
   await until('the report read by the run', () => told(first));
   await daemon('orch.person', 'worker.stop', { id: (await worker('part-one')).id }, `chat:${first}`);
   const third = await next();
   await until('the first gone', async () => !(await open()).includes(first));

   const fourth = await next('start a held worker named part-two');
   await until('the third gone', async () => !(await open()).includes(third));
   const own = pane().locator(`[data-tab-row="${(await named('With help')).find(({ chatId }) => chatId === fourth).id}"]`);
   await own.hover();
   await own.getByRole('button', { name: /^Close/ }).click();
   await until('its tab closed', async () => !(await open()).includes(fourth));
   // Under the pointer the list stays as it is. VI: Khi con trỏ đang ở trên, danh sách đứng yên.
   await pane().mouse.move(700, 300);
   await letGo('part-two');
   const news = pane().locator('button[data-needs]', { hasText: /part-two[\s\S]*has news/ });
   await news.waitFor();
   assert.equal(await told(fourth), false);
   await work.shot('automation-worker-has-news');
   await news.click();
   await until('the report read once it is open again', () => told(fourth));
   await until('its tab, under its name', async () => (await open()).includes(fourth));
   await pane().mouse.move(700, 300);
   await pane().locator('[data-orchestration=update]:visible', { hasText: 'part-two' }).waitFor();
   await news.waitFor({ state: 'detached' });
   await daemon('orch.person', 'worker.stop', { id: (await worker('part-two')).id }, `chat:${fourth}`);
});

test('a run that waited when the sessions ended is news once, and one whose project is away shows itself when that is back', async () => {
   const file = join(work.profile, 'ai-workspace.json');
   const key = await appKeyOf(work.app);
   const off = { evaluate: async () => key };
   const asks = await daemon('automations.create', { name: 'Cut off', prompt: 'write the notes', schedule: { kind: 'daily', time: '09:00' }, project: work.repository });
   const away = await daemon('automations.create', { name: 'Away', prompt: 'where are you', schedule: { kind: 'daily', time: '09:00' }, project: work.repository });
   await daemon('automations.run', asks.id);
   await pane().locator('[data-needs]').getByText('Cut off').waitFor();
   let repos;
   await work.reopen(async () => {
      await callDaemon(work.profile, off, 'automations.run', away.id);
      await until('its end', async () => (await kept('automations.json')).find(({ id }) => id === away.id).runs[0]?.status === 'finished');
      process.kill((await daemonInfo(work.profile)).pid);
      const saved = await kept('ai-workspace.json');
      repos = saved.repos;
      await writeFile(file, JSON.stringify({ ...saved, repos: [] }));
   });
   work.pane.setDefaultTimeout(20_000);
   await pane().waitForTimeout(2000);
   assert.equal((await named('Away')).length, 0);
   await work.reopen(async () => writeFile(file, JSON.stringify({ ...(await kept('ai-workspace.json')), repos })));
   work.pane.setDefaultTimeout(20_000);
   await until('the tab of the one that was away', async () => (await named('Away')).length === 1);
   await pane().getByRole('button', { name: /^Activity/ }).first().click();
   await pane().getByText(/Claude Code .* · Cut off/).first().waitFor();
   await work.shot('automation-cut-off');
   await openPage();
   await openForm('Cut off');
   await pane().getByRole('dialog').getByText(/by hand · stopped.*not read/).waitFor();
   await pane().getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
   await pane().getByRole('button', { name: /^Activity/ }).first().click();
   await pane().getByRole('button', { name: 'Mark all read' }).click();
   await work.reopen();
   work.pane.setDefaultTimeout(20_000);
   await pane().waitForTimeout(2000);
   await openPage();
   await openForm('Cut off');
   assert.equal(await pane().getByRole('dialog').getByText(/not read/).count(), 0, 'news once');
   await pane().getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
   await row('Cut off').getByTitle('Open the last run').click();
   await pane().locator('[data-chat]:visible').getByText(/^(Interrupted after|Failed after) /).last().waitFor();
   await shown('Not answered');
   assert.equal(await pane().locator('[data-chat]:visible').getByText('Wrote').count(), 0, 'nothing was written');
   await work.shot('automation-cut-off-chat');
   await work.theme('dark', 'vi');
   await work.shot('automation-cut-off-chat-dark-vi');
});

test('a run that Claude Code refuses, as when it is signed out, has failed and was not stopped, with the reason once in its chat (DTD-2457)', async () => {
   await work.theme('light', 'en');
   const words = 'Not logged in · Please run /login';
   await writeFile(refuses, words);
   await daemon('automations.create', { name: 'Signed out', prompt: 'where are you', schedule: { kind: 'once', at: Date.now() + 2000 }, project: 'home' });
   const run = await until('the run has ended', async () => {
      const last = (await kept('automations.json')).find(({ name }) => name === 'Signed out')?.runs.at(-1);
      return last && !['started', 'working'].includes(last.status) && last;
   }, 60_000);
   assert.equal(run.status, 'failed');
   await openPage();
   await row('Signed out').getByTitle('Open the last run').click();
   await shown(words);
   await shown(/Failed after/);
   assert.equal(await pane().locator('[data-chat]:visible').getByText(words).count(), 1);
   await rm(refuses);
});

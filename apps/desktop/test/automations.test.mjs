// Automations in the real app (DTD-2122): one that belonged to a bot goes on in that bot's folder, a new one stands on its own
// in a project, and one runs with the window closed and is found afterwards.
// VI: Automation trong app thật (DTD-2122): automation từng thuộc về bot vẫn chạy trong thư mục của bot đó, automation mới đứng
// VI: riêng trong một dự án, và một automation chạy lúc cửa sổ đóng rồi vẫn tìm lại được.
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, until } from './wait.mjs';

const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const TOMORROW = Date.now() + 86_400_000;
let work, saved;
const pane = () => work.pane;
const row = (name) => pane().locator(`[data-automation-row="${name}"]`);
const openPage = () => pane().getByRole('button', { name: 'Automations', exact: true }).first().click();
const shown = (words) => pane().locator('[data-chat]:visible').getByText(words).first().waitFor();
const daemon = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const kept = async (name) => JSON.parse(await readFile(join(work.profile, name), 'utf8'));

before(async () => {
   // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
   const bin = await mkdtemp(join(tmpdir(), 'flowie-automations-bin-'));
   if (process.platform === 'win32') await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
   else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   work = await openWorkspaceApp({
      env: { FLOWIE_CLAUDE_PATH: FAKE, PATH: `${bin}${delimiter}${process.env.PATH}`, FLOWIE_BOT_TICK_MS: '1000' },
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
   assert.deepEqual([one.enabled, one.nextRunAt, one.model, one.effort, one.permissionMode, one.botName], [true, TOMORROW, 'opus', 'high', 'plan', 'Nunu']);
   assert.deepEqual((await kept('bots.json')).automations, saved);

   await row('Morning report').getByRole('button').first().click();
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
   await dialog.getByRole('button', { name: 'Save' }).click();
   await row('Look at the code').getByText('Checkout', { exact: false }).first().waitFor();
   await work.shot('automations-page');
   const made = (await daemon('automations.list')).find(({ name }) => name === 'Look at the code');
   assert.deepEqual([made.model, made.effort, made.permissionMode, made.project, made.folder, made.botId], ['opus', 'low', 'bypassPermissions', work.repository.replaceAll('\\', '/'), undefined, undefined]);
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

// Getting new worktrees ready in the real app (DTD-2275): what a project gives once, an agent that waits for it, a worker that waits
// and starts by itself after the command is run again, and a command cut off by quitting.
// VI: Chuẩn bị worktree mới trong app thật (DTD-2275): những gì dự án khai một lần, agent chờ việc đó, worker chờ rồi tự bắt đầu sau khi
// VI: lệnh được chạy lại, và lệnh bị cắt ngang khi thoát app.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, goToDesk, newWorktree, painted, projectMenu, readJson, tabRows, until } from './wait.mjs';

const LEAD = '50000000-0000-4000-8000-000000002275';
let work, bin, say;
const pane = () => work.pane;
const dialog = () => pane().getByRole('dialog');
const bar = () => pane().locator('[data-prepare]:visible');
const press = (where, name) => where.getByRole('button', { name, exact: true }).click();
const saved = () => readJson(join(work.profile, 'ai-workspace.json'));
const made = async (name) => Object.entries((await saved()).worktreeMeta).find(([id]) => id.endsWith(`/${name}`))?.[0];
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane().waitForTimeout(600);
   await work.shot(`prepare-${name}`);
};
// The command waits for this file: "ok" ends it well, "bad" with code 3. VI: Lệnh chờ file này: "ok" thì xong, "bad" thì lỗi mã 3.
const tell = (words) => writeFileSync(say, words);
// Puts another of the four layouts on. VI: Bật một trong bốn bố cục khác.
const layout = async (name) => {
   await pane().getByRole('button', { name: /^Command palette/ }).click();
   await painted(pane());
   await pane().getByRole('combobox').fill(`layout ${name}`);
   await pane().keyboard.press('Enter');
};
const settings = async () => {
   await projectMenu(pane(), 'Checkout');
   await pane().getByText('Set up new worktrees…').click();
   await dialog().waitFor();
};
const create = async (words) => {
   await newWorktree(pane());
   await dialog().locator('select').nth(1).selectOption('claude');
   await dialog().getByRole('textbox').first().fill(words);
   await pane().keyboard.press('Control+Enter');
   await dialog().waitFor({ state: 'detached' });
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-prepare-app-'));
   say = join(bin, 'say');
   writeFileSync(join(bin, 'install.mjs'), `import { existsSync, readFileSync } from 'node:fs';
console.log('Installing 12 packages');
setInterval(() => {
   const words = existsSync(${JSON.stringify(say)}) && readFileSync(${JSON.stringify(say)}, 'utf8');
   if (words === 'ok') console.log('Installed with ' + readFileSync('.env', 'utf8')), process.exit(0);
   if (words === 'bad') console.error('The registry did not answer'), process.exit(3);
}, 50);`);
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', branchPrefix: 'none', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'agent-session', launchAgent: 'claude', chatId: LEAD, label: 'Lead', customLabel: 'Lead' }],
      make: async (repository, git) => {
         writeFileSync(join(repository, '.gitignore'), '.env\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         writeFileSync(join(repository, '.env'), 'KEY=main');
      },
   });
   pane().setDefaultTimeout(20_000);
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1400, 880));
   await pane().locator('[data-chat-input]').first().waitFor();
});
after(async () => {
   await work?.end();
   if (bin) await rm(bin, { recursive: true, force: true, maxRetries: 5 });
});

test('the setup is given once per project, and a path outside it is refused by name', async () => {
   await settings();
   await dialog().getByRole('textbox', { name: /^Files to copy/ }).fill('.env\n../secret');
   await dialog().getByRole('textbox', { name: /^Command to run/ }).fill(`node "${join(bin, 'install.mjs')}"`);
   await press(dialog(), 'Save');
   await dialog().getByRole('alert').filter({ hasText: '../secret is outside the project.' }).waitFor();
   await dialog().getByRole('textbox', { name: /^Files to copy/ }).fill('.env\nconfig/none.local');
   await shot('dialog');
   await press(dialog(), 'Save');
   await dialog().waitFor({ state: 'detached' });
   await until('it is kept', async () => (await saved()).repos[0].prepare?.files.length === 2);
});

test('an agent opened with a worktree waits for the command, then opens with what it was asked', async () => {
   await create('Tidy the shop');
   await bar().getByText('Setting up the worktree').waitFor();
   await bar().getByText('Not copied, config/none.local: is not in the main worktree').waitFor();
   await press(bar(), 'Show output');
   await bar().getByText('Installing 12 packages').waitFor();
   await shot('running');
   const id = await until('it is saved', () => made('Tidy-the-shop'));
   assert.equal(readFileSync(join(id.split('::')[1], '.env'), 'utf8'), 'KEY=main');
   assert.equal((await saved()).session.tabsByWorktree[id]?.length ?? 0, 0, 'no agent yet');
   tell('ok');
   await pane().locator('[data-chat]:visible, [data-tile]:visible').getByText('Tidy the shop').first().waitFor();
   await bar().getByText('The worktree is set up').waitFor();
   assert.equal(await bar().getByRole('button', { name: 'Run again' }).count(), 0);
   await press(bar(), 'Close');
   await bar().waitFor({ state: 'detached' });
});

test('a worker waits, its coordinator hears of a failure, and it starts by itself once the command has worked', async () => {
   tell('');
   await goToDesk(pane(), 'Checkout');
   const row = () => tabRows(pane(), 'agent-session', 'part').first();
   await callDaemon(work.profile, work.app, 'orch.person', 'worker.start', { task: 'hold for approval', name: 'part', worktree: 'new-child', parent: work.worktreeId }, `chat:${LEAD}`);
   await row().getByText('Waits for worktree setup').waitFor();
   tell('bad');
   await row().getByText('Cannot start').waitFor();
   const mail = async () => (await readJson(join(work.profile, 'orchestration.json'))).mail;
   const blocked = await until('its coordinator is told', async () => (await mail()).find(({ type }) => type === 'blocked'));
   assert.match(blocked.text, /exit code 3[^]*The registry did not answer/);
   const { worktreeId } = (await readJson(join(work.profile, 'orchestration.json'))).workers[0];
   assert.ok(existsSync(worktreeId.split('::')[1]), 'the worktree is still there');
   await row().getByRole('button').first().click();
   await until('its own desk', async () => (await bar().count()) || void (await pane().locator('[data-tile][data-front]:visible').getByRole('button', { name: 'Open its own desk' }).click({ timeout: 2_000 }).catch(() => {})));
   await bar().getByText('The setup command failed (code 3)').waitFor();
   await press(bar(), 'Show output');
   await bar().getByText('The registry did not answer').waitFor();
   await shot('failed');
   if (process.env.FLOWIE_SHOTS) {
      await work.theme('dark', 'vi');
      await shot('failed-dark-vi');
      await work.theme('light');
      await until('English again', () => pane().evaluate(() => document.documentElement.lang === 'en'));
   }
   // With the Dock it stands between the tiles and the bar at the foot, and covers neither. VI: Với Dock, nó đứng giữa các ô và thanh ở đáy, không che cái nào.
   await layout('Dock');
   await pane().locator('[data-dock-bar]').waitFor();
   const edges = (locator) => locator.evaluate((one) => (({ top, bottom }) => ({ top, bottom }))(one.getBoundingClientRect()));
   await until('it is between them', async () => {
      const [setup, foot] = [await edges(bar()), await edges(pane().locator('[data-dock-bar]'))];
      const tiles = await Promise.all((await pane().locator('[data-tile]:visible').all()).map(edges));
      return tiles.length > 0 && tiles.every(({ bottom }) => bottom <= setup.top) && setup.bottom <= foot.top;
   });
   await shot('dock');
   if (process.env.FLOWIE_SHOTS) {
      await work.theme('dark');
      await shot('dock-dark');
      await work.theme('light');
   }
   tell('ok');
   await press(bar(), 'Run again');
   await until('the worker has its task', async () => (await readJson(join(work.profile, 'orchestration.json'))).workers[0].setup === undefined);
   await pane().locator('[data-tile]:visible').getByText('hold for approval').first().waitFor();
   await layout('Loose tiles');
   await pane().locator('[data-dock-bar]').waitFor({ state: 'detached' });
});

test('quitting stops the command; opened again, the worktree says so and the waiting agent still has its request', async () => {
   // The project's desk may still tell of other branches. VI: Bàn của dự án có thể vẫn đang báo về các nhánh khác.
   const bar = () => pane().locator('[data-prepare]:visible', { hasText: 'Count-the-stock' });
   tell('');
   await create('Count the stock');
   await bar().getByText('Setting up the worktree').waitFor();
   await until('it is saved', () => made('Count-the-stock'));
   await work.reopen();
   pane().setDefaultTimeout(20_000);
   await until('its desk', async () => (await bar().count()) || void (await goToDesk(pane(), 'Checkout').catch(() => {})));
   await bar().getByText('The setup command was stopped').waitFor();
   assert.equal(await bar().getByRole('button', { name: 'Close' }).count(), 0, 'closing would lose the request');
   await press(bar(), 'Open Claude now');
   await pane().locator('[data-tile]:visible').getByText('Count the stock').first().waitFor();
   await press(bar(), 'Close');
   await bar().waitFor({ state: 'detached' });
});

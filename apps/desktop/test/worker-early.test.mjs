// A worker pressed the moment its line appears, before the app has read who gave it work (DTD-2261), in the real app.
// VI: Worker được bấm ngay lúc dòng của nó vừa hiện, khi app chưa đọc được ai đã giao việc cho nó (DTD-2261), trong app thật.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, tabRows, until } from './wait.mjs';

const LEAD = '50000000-0000-4000-8000-000000002261';
let work, bin;
before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-worker-early-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'agent-session', launchAgent: 'claude', chatId: LEAD, label: 'Lead', customLabel: 'Lead' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   await work.pane.locator('[data-chat-input]:visible').waitFor();
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

// Presses the next line that appears, from within the page: a press sent from here arrives too late. Says whether it was in time.
// VI: Bấm dòng kế tiếp vừa hiện, từ trong trang: cú bấm gửi từ đây tới nơi thì đã muộn. Cho biết có bấm kịp không.
const pressNext = (then) =>
   work.pane.evaluate((then) => {
      window.pressed = undefined;
      const known = new Set([...document.querySelectorAll('[data-tab-row]')].map((one) => one.dataset.tabRow));
      const press = (id) => document.querySelector(`[data-tab-row="${id}"] button`).click();
      new MutationObserver((_, watch) => {
         const row = [...document.querySelectorAll('[data-tab-row]')].find((one) => !known.has(one.dataset.tabRow));
         if (!row) return;
         watch.disconnect();
         const { tabRow: id } = row.dataset;
         window.pressed = { id, early: !row.hasAttribute('data-worker-row') };
         press(id);
         if (then) press(then);
      }).observe(document.body, { childList: true, subtree: true });
   }, then);
const start = (name) => callDaemon(work.profile, work.app, 'orch.person', 'worker.start', { task: 'hold for approval', name, worktree: 'new-child', parent: work.worktreeId }, `chat:${LEAD}`);
const inSight = () => work.pane.locator('[data-tile]:visible').evaluateAll((all) => all.map((one) => one.dataset.tile));

test('it comes beside the chat that gave it work, unless the person has gone on', async () => {
   const lead = await tabRows(work.pane, 'agent-session', 'Lead').first().getAttribute('data-tab-row');
   await pressNext(lead);
   await start('left-at-once');
   const left = await until('the first press', () => work.pane.evaluate(() => window.pressed));
   assert.ok(left.early, 'pressed before it stood under its chat');
   await work.pane.locator('[data-worker-row]', { hasText: 'left-at-once' }).waitFor();
   assert.deepEqual(await inSight(), [lead], 'the person who went back to the chat stays there');
   await pressNext();
   await start('stayed-with');
   const stayed = await until('the second press', () => work.pane.evaluate(() => window.pressed));
   assert.ok(stayed.early, 'pressed before it stood under its chat');
   await until('both in sight', async () => (await inSight()).toSorted().join() === [lead, stayed.id].toSorted().join());
   assert.equal(await work.pane.locator('[data-tile][data-front]:visible').getAttribute('data-tile'), stayed.id);
   const { worktreeId } = JSON.parse(await readFile(join(work.profile, 'orchestration.json'), 'utf8')).workers.find(({ name }) => name === 'stayed-with');
   assert.ok(!(await work.pane.locator('[data-worktree-tab]').evaluateAll((all) => all.map((one) => one.dataset.worktreeTab))).includes(worktreeId), 'no desk of its own is left');
});

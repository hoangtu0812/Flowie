// A worker pressed the moment its line appears, before the app has read who gave it work (DTD-2261), in the real app.
// VI: Worker được bấm ngay lúc dòng của nó vừa hiện, khi app chưa đọc được ai đã giao việc cho nó (DTD-2261), trong app thật.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, openMenu, tabRows, until } from './wait.mjs';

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
   // Who gave the work is held back while `gate` is closed. VI: Thông tin ai giao việc bị giữ lại khi `gate` còn đóng.
   await work.app.evaluate(({ webContents }) => {
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      const call = handlers.get('daemon:call');
      handlers.set('daemon:call', async (event, method, ...args) => {
         const said = await call(event, method, ...args);
         if (method === 'orch.workers') await globalThis.gate;
         return said;
      });
   });
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

// Presses the next line that appears, and then another tab if one is named, from within the page: both at once.
// VI: Bấm dòng kế tiếp vừa hiện, rồi một tab khác nếu có, từ trong trang: cả hai cùng lúc.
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
// Starts a worker whose line is pressed before the app knows who gave it work. VI: Mở một worker mà dòng của nó được bấm trước khi app biết ai giao việc.
async function pressed(name, then) {
   await pressNext(then);
   await work.app.evaluate(() => void (globalThis.gate = new Promise((open) => (globalThis.open = open))));
   await callDaemon(work.profile, work.app, 'orch.person', 'worker.start', { task: 'hold for approval', name, worktree: 'new-child', parent: work.worktreeId }, `chat:${LEAD}`);
   const { id, early } = await until(`${name} pressed`, () => work.pane.evaluate(() => window.pressed));
   await work.app.evaluate(() => globalThis.open());
   assert.ok(early, 'pressed before it stood under its chat');
   return id;
}
const front = () => work.pane.locator('[data-tile][data-front]:visible').getAttribute('data-tile');
const inSight = () => work.pane.locator('[data-tile]:visible').evaluateAll((all) => all.map((one) => one.dataset.tile));

test('it comes beside the chat that gave it work, unless the person has gone on', async () => {
   const lead = await tabRows(work.pane, 'agent-session', 'Lead').first().getAttribute('data-tab-row');
   const left = await pressed('left-at-once', lead);
   await work.pane.locator('[data-worker-row]', { hasText: 'left-at-once' }).waitFor();
   // Its worktree is of the same project, so the first press opened it on this desk; the chat went back to is the one in front.
   // VI: Worktree của nó thuộc cùng dự án, nên cú bấm đầu đã mở nó trên bàn này; chat vừa quay lại là ô đang ở trước.
   assert.deepEqual((await inSight()).toSorted(), [lead, left].toSorted());
   assert.equal(await front(), lead, 'the person who went back to the chat stays there');
   const stayed = await pressed('stayed-with');
   await until('all in sight', async () => (await inSight()).toSorted().join() === [lead, left, stayed].toSorted().join());
   assert.equal(await front(), stayed);
   const { worktreeId } = JSON.parse(await readFile(join(work.profile, 'orchestration.json'), 'utf8')).workers.find(({ name }) => name === 'stayed-with');
   assert.ok(!(await work.pane.locator('[data-worktree-tab]').evaluateAll((all) => all.map((one) => one.dataset.worktreeTab))).includes(worktreeId), 'no desk of its own is left');
});

test('on a full desk what was in the tile in front keeps its place, and the worker that came last gives way', async () => {
   for (const words of ['Git', 'Processes', 'New terminal']) {
      await openMenu(work.pane, words);
      await work.pane.keyboard.press('Enter');
   }
   await until('six tiles', async () => (await inSight()).length === 6);
   const [before, terminal] = [await inSight(), await front()];
   const last = await tabRows(work.pane, 'agent-session', 'stayed-with').first().getAttribute('data-tab-row');
   const added = await pressed('came-to-a-full-desk');
   await until('it is beside its chat', async () => !(await inSight()).includes(last));
   assert.deepEqual((await inSight()).toSorted(), [...before.filter((id) => id !== last), added].toSorted());
   assert.ok((await inSight()).includes(terminal));
});

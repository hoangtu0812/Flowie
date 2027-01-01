// What stands in one row of the list on the left never lies over another part of it (DTD-2439), measured in the real app: an agent in a
// terminal has two lines as a chat has, and what stays on one line is cut. Names and branches are made up.
// VI: Các phần trong một dòng của danh sách bên trái không bao giờ đè lên nhau (DTD-2439), đo trong app thật: agent trong terminal có hai hàng
// VI: như chat, còn dòng một hàng thì cắt bớt chữ. Tên và nhánh đều là bịa.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { callDaemon, contentSize, tabRows, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

const LEAD = '40000000-0000-4000-8000-000000002439';
const LONG = 'Round the delivery fee down before the tax is added to the order';
const BRANCHES = { code: 'kv-131-round-the-delivery-fee-before-tax', plain: 'spike-of-the-new-price-table-for-regions' };
const CUT = 'Interrupted: the session stopped before this turn ended.';
let work, bin;
const row = (id) => work.pane.locator(`[data-tab-row="${id}"]`);

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-rows-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'agent-session', launchAgent: 'claude', chatId: LEAD, label: LONG }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         for (const name of Object.values(BRANCHES)) git('worktree', 'add', '-q', '-b', name, join(repository, '..', name));
      },
      seed: async (profile, worktreeId) => {
         const file = join(profile, 'ai-workspace.json');
         const saved = JSON.parse(await readFile(file, 'utf8'));
         const main = saved.repos[0].path;
         const task = (id) => ({ id, state: 'working', at: 1 });
         const tab = (id, place, more) => ({ id, worktreeId: place, customLabel: null, createdAt: 1, contentType: 'terminal', label: LONG, ...more });
         for (const [key, name] of Object.entries(BRANCHES)) {
            const place = `repo::${main.slice(0, main.lastIndexOf('/'))}/${name}`;
            saved.session.tabsByWorktree[place] = [
               // The task is in the name of one branch and not of the other. VI: Mã task có trong tên một nhánh, và không có trong tên nhánh kia.
               tab(`agent-${key}`, place, { launchAgent: 'claude', task: task('KV-131') }),
               tab(`typed-${key}`, place, { task: task('KV-131') }),
               tab(`shell-${key}`, place),
               tab(`git-${key}`, place, { contentType: 'git' }),
            ];
         }
         saved.session.tabsByWorktree[worktreeId].push(tab('agent-main', worktreeId, { launchAgent: 'claude' }), tab('shell-main', worktreeId));
         await writeFile(file, JSON.stringify(saved));
      },
   });
   work.pane.setDefaultTimeout(20_000);
   await contentSize(work.app, work.pane, 1440, 900);
   await row('agent-code').waitFor();
   // An agent typed by hand, as its hooks report it, and one whose turn was cut off. VI: Agent được gõ tay, như hook của nó báo, và một agent bị ngắt giữa lượt.
   const status = (tabId, more) => work.app.evaluate(({ webContents }, entry) => void webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('ai:agent:status', entry),
      { paneKey: `${tabId}:main`, tabId, worktreeId: work.worktreeId, agent: 'claude', state: 'working', title: LONG, stateStartedAt: Date.now() - 3_700_000, updatedAt: Date.now(), ...more });
   for (const id of ['agent-code', 'agent-plain', 'typed-code', 'agent-main']) await status(id);
   await status('typed-plain', { state: 'failed', detail: CUT });
   // Work is given by a chat that is open. VI: Chỉ chat đang mở mới giao được việc.
   await row('tab-0').locator('[data-row-open]').click();
   await work.pane.locator('[data-tile][data-front]:visible [data-chat-input]').waitFor();
   await callDaemon(work.profile, work.app, 'orch.person', 'worker.start', { task: 'hold for approval', name: 'check-the-fee-table-of-every-region', worktree: 'new-child', parent: work.worktreeId }, `chat:${LEAD}`);
   await work.pane.locator('[data-worker-row]').waitFor();
   await work.pane.locator('[data-workers-fold]').waitFor();
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

// The words and marks of a row by where they are seen, cut to what holds them; those of one line may not meet, and none leaves the row.
// VI: Chữ và dấu của một dòng theo chỗ nhìn thấy, đã cắt theo khung chứa; các phần cùng hàng không được chạm nhau, và không phần nào ra khỏi dòng.
const faults = () => work.pane.evaluate(() => {
   const wrong = [];
   for (const row of document.querySelectorAll('[data-desk-list] [data-tab-row]')) {
      const whole = row.getBoundingClientRect();
      const parts = [];
      const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
         const mark = node.nodeType === 1 && node.tagName.toLowerCase() === 'svg' && !node.parentElement.closest('svg');
         if (!mark && !(node.nodeType === 3 && node.data.trim())) continue;
         const holder = node.parentElement;
         if (holder.closest('.sr-only, svg') || !holder.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
         const range = document.createRange();
         range.selectNode(node);
         const { left, top, right, bottom } = range.getBoundingClientRect();
         const seen = { what: mark ? 'mark' : node.data, left, top, right, bottom };
         for (let box = holder; box !== row; box = box.parentElement) {
            if (getComputedStyle(box).overflowX === 'visible') continue;
            const at = box.getBoundingClientRect();
            seen.left = Math.max(seen.left, at.left);
            seen.right = Math.min(seen.right, at.right);
         }
         if (seen.right - seen.left > 0.5) parts.push(seen);
      }
      for (const [index, one] of parts.entries()) {
         if (one.left < whole.left - 0.5 || one.right > whole.right + 0.5) wrong.push(`${row.dataset.tabRow}: “${one.what}” leaves the row`);
         for (const other of parts.slice(index + 1)) {
            if (Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1 && Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 3) wrong.push(`${row.dataset.tabRow}: “${one.what}” lies over “${other.what}”`);
         }
      }
   }
   return wrong;
});
const lines = (id) => row(id).evaluate((one) => one.getBoundingClientRect().height);

test('no part of a row lies over another, in each layout, at rest and under the pointer', async () => {
   const ids = ['agent-main', ...['code', 'plain'].flatMap((key) => ['agent', 'typed', 'shell', 'git'].map((kind) => `${kind}-${key}`))];
   const wrong = [];
   for (const layout of ['Loose tiles', 'Joined', 'Dock', 'Tabs at the side']) {
      await work.pane.locator('[data-title-bar], [data-dock]').first().getByRole('button', { name: /^Command palette/ }).first().click();
      await work.pane.getByRole('combobox').fill(`layout ${layout}`);
      await work.pane.keyboard.press('Enter');
      await until('the list is there', () => row('agent-code').isVisible());
      await work.pane.mouse.move(900, 500);
      await work.pane.waitForTimeout(500);
      if (process.env.FLOWIE_TEST_EVIDENCE) await work.pane.locator('[data-desk-list]').screenshot({ path: join(process.env.FLOWIE_TEST_EVIDENCE, 'list-rows', `${layout.split(' ')[0].toLowerCase()}.png`) });
      wrong.push(...(await faults()).map((one) => `${layout}, ${one}`));
      for (const id of [...ids, 'tab-0']) {
         await row(id).hover();
         wrong.push(...(await faults()).filter((one) => one.startsWith(`${id}:`)).map((one) => `${layout}, under the pointer, ${one}`));
      }
   }
   assert.deepEqual([...new Set(wrong)], []);
});

test('an agent in a terminal has its name on one line, and its branch and task on the next, as a chat has', async () => {
   await work.pane.locator('[data-title-bar], [data-dock]').first().getByRole('button', { name: /^Command palette/ }).first().click();
   await work.pane.getByRole('combobox').fill('layout Loose tiles');
   await work.pane.keyboard.press('Enter');
   await until('two lines each', async () => (await lines('agent-plain')) === (await lines('tab-0')) && (await lines('typed-plain')) === (await lines('tab-0')));
   assert.ok((await lines('shell-plain')) < (await lines('tab-0')), 'a terminal without an agent keeps one line');
   const place = row('agent-plain').locator('[data-branch]');
   assert.match(await place.innerText(), /KV-131$/);
   assert.ok(await place.locator('[data-task]').evaluate((one) => one.scrollWidth <= one.clientWidth), 'the branch gives way before the short code does');
   assert.doesNotMatch(await row('agent-code').locator('[data-branch]').innerText(), /KV-131$/, 'not twice where the branch says it');
   const [name, under] = [await row('agent-plain').locator('[data-row-open] > span').first().boundingBox(), await place.boundingBox()];
   assert.ok(under.y >= name.y + name.height - 1, 'the branch is under the name');
   await row('typed-plain').getByText('Interrupted', { exact: true }).waitFor();
   assert.equal(await tabRows(work.pane, 'terminal').count(), 8);
});

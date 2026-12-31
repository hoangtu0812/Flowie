// The list by project, in the real app (DTD-2401): the two buttons of a project, the filter, finished chats, the branches and repositories of
// a project, a chat on a branch of its own, and what is told the first time after the upgrade.
// VI: Danh sách theo dự án, trong app thật (DTD-2401): hai nút của một dự án, ô lọc, chat đã xong, các nhánh và repository của một dự án, chat ở
// VI: nhánh riêng, và thông tin trong lần mở đầu sau khi nâng cấp.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { branchMenu, branchRow, contentSize, goToDesk, openBranches, pressTile, projectMenu, readJson, tabRows, until } from './wait.mjs';
import { claudeOnPath, deskOf, openWorkspaceApp } from './workspace-app.mjs';

const MAC = process.platform === 'darwin';
const DAY = 86_400_000;
const chatId = (number) => `60000000-0000-4000-8000-00000000000${number}`;
let work, bin;
const pane = () => work.pane;
const list = () => pane().locator('[data-desk-list]');
const row = (name) => list().locator('[data-tab-row]', { hasText: name });
const name = (project) => list().locator('[data-go-desk]', { hasText: project });
const arrow = (project) => list().locator('[data-desk-section]').filter({ has: pane().locator('[data-go-desk]', { hasText: project }) }).locator('[data-fold]');
const at = (project) => until(`at ${project}`, async () => (await name(project).getAttribute('aria-current')) === 'true');
const filter = () => list().locator('[data-list-filter]');
const front = () => pane().locator('[data-tile][data-front]:visible');
const dialog = () => pane().getByRole('dialog');
const saved = () => readJson(join(work.profile, 'ai-workspace.json'));
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'en'], ['dark', 'vi']]) {
      await work.theme(scheme, lang);
      await pane().waitForTimeout(600);
      await work.shot(`projects-${name}-${scheme}-${lang}`);
   }
   await work.theme('light', 'en');
   await until('English again', () => pane().evaluate(() => document.documentElement.lang === 'en'));
};
async function layout(words) {
   await pane().getByRole('button', { name: /^Command palette/ }).click();
   await pane().getByRole('combobox', { name: 'Command palette' }).fill(`layout ${words}`);
   await pane().keyboard.press('Enter');
}
const journal = (id, worktreeId, text, task) => JSON.stringify({ chatId: id, worktreeId, agent: 'claude', started: true, queued: [], records: [{ kind: 'user', id: 'u', text, at: 1, task }, { kind: 'text', id: 'a', text: `About ${text}`, at: 2 }, { kind: 'turn', id: 't', at: 3 }] });

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-projects-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude', branchPrefix: 'none', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      projects: ['stock', 'empty'],
      upgraded: true,
      tabs: [{ contentType: 'agent-session', launchAgent: 'claude', chatId: chatId(1), label: 'Shipping fee', customLabel: 'Shipping fee' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         for (const branch of ['banner', 'KV-140-region']) git('worktree', 'add', '-q', '-b', branch, join(repository, '..', branch));
      },
      seed: async (profile, worktreeId) => {
         const state = await readJson(join(profile, 'ai-workspace.json'));
         const [banner, region, stock] = [worktreeId.replace(/checkout$/, 'banner'), worktreeId.replace(/checkout$/, 'KV-140-region'), deskOf(worktreeId, 'stock')];
         state.worktreeMeta = { [banner]: { flowieCreatedAt: 1 }, [region]: { flowieCreatedAt: 1 } };
         const chat = (number, place, label) => ({ id: `chat-${number}`, worktreeId: place, contentType: 'agent-session', launchAgent: 'claude', chatId: chatId(number), label, customLabel: label, createdAt: 1 });
         Object.assign(state.session.tabsByWorktree, { [banner]: [chat(2, banner, 'Sale banner'), chat(3, banner, 'Old banner notes')], [region]: [chat(4, region, 'Fee by region')], [stock]: [{ id: 'stock-0', worktreeId: stock, customLabel: null, createdAt: 1, label: 'Git', contentType: 'git' }] });
         await writeFile(join(profile, 'ai-workspace.json'), JSON.stringify(state));
         // Two days old and at rest: put away as finished. VI: Đã nghỉ hai ngày: được cất vì đã xong.
         const chats = join(profile, 'ai-chats');
         await mkdir(chats, { recursive: true });
         const file = join(chats, `${chatId(3)}.json`);
         await writeFile(file, journal(chatId(3), banner, 'the notes', 'KV-7'));
         await utimes(file, (Date.now() - 2 * DAY) / 1000, (Date.now() - 2 * DAY) / 1000);
      },
   });
   pane().setDefaultTimeout(15_000);
   await contentSize(work.app, pane(), 1440, 900);
   await list().waitFor();
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a project shows its chats with the branch of each, one long finished is folded away, and a project with nothing open too', async () => {
   await row('Shipping fee').waitFor();
   assert.equal(await row('Shipping fee').locator('[data-branch]').innerText(), 'main');
   assert.equal(await row('Sale banner').locator('[data-branch]').innerText(), 'banner');
   // Never laid out before, the desk shows all of them; one that a tile shows is not put away. VI: Bàn chưa từng được sắp nên hiện cả bốn; chat đang ở ô thì không bị cất.
   await row('Old banner notes').getByRole('button').first().click();
   await front().getByText('About the notes').waitFor();
   assert.equal(await list().locator('[data-finished]').count(), 0);
   await pressTile(front(), /^Put on the shelf/);
   assert.equal(await list().locator('[data-desk-section]').count(), 3, 'the shared desk and the two projects with something open');
   const finished = list().getByRole('button', { name: '1 finished chat' });
   await finished.waitFor();
   assert.equal(await row('Old banner notes').count(), 0);
   await shot('list');
   await finished.click();
   await row('Old banner notes').getByRole('button').first().click();
   await front().getByText('About the notes').waitFor();
   await finished.waitFor({ state: 'detached' });
   assert.equal(await row('Old banner notes').count(), 1, 'in a tile it is with the others');
   await list().getByRole('button', { name: '1 project with nothing open' }).waitFor();
});

test('with the tabs at the side the name leads to a project with nothing open and folds nothing, and the arrow only folds', async () => {
   await layout('Tabs at the side');
   await pane().locator('[role=tablist][aria-label="Desks"]').waitFor({ state: 'hidden' });
   const idle = list().getByRole('button', { name: '1 project with nothing open' });
   await idle.click();
   assert.equal(await arrow('empty').getAttribute('aria-expanded'), 'true');
   assert.equal(await name('empty').getAttribute('title'), 'Go to empty');
   assert.equal(await arrow('empty').getAttribute('title'), 'Fold what is under it');
   assert.ok((await arrow('empty').boundingBox()).width >= 24, 'wide enough to press');
   await name('empty').click();
   await at('empty');
   await front().getByRole('heading', { name: 'What goes in this tile?' }).waitFor();
   assert.equal(await arrow('empty').getAttribute('aria-expanded'), 'true');
   await arrow('Checkout').click();
   await until('folded', async () => (await row('Shipping fee').count()) === 0);
   assert.equal(await name('empty').getAttribute('aria-current'), 'true', 'the arrow leads nowhere');
   assert.equal(await arrow('Checkout').getAttribute('aria-label'), 'Unfold Checkout');
   await name('Checkout').focus();
   await pane().keyboard.press('Enter');
   await at('Checkout');
   assert.equal(await arrow('Checkout').getAttribute('aria-expanded'), 'false');
   await pane().keyboard.press('Shift+Tab');
   await pane().keyboard.press('Space');
   await row('Shipping fee').waitFor();
   await shot('side');
   await layout('Loose tiles');
});

test('the filter finds chats by branch and by name, finished ones too, and Escape clears it', async () => {
   await filter().click();
   const chips = list().locator('[data-filter-chips] button');
   await until('the branches and the task offered', async () => (await chips.allInnerTexts()).join() === 'banner,KV-140-region,KV-7');
   await chips.last().click();
   await until('the one chat that has the task', async () => (await list().locator('[data-tab-row]').count()) === 1 && (await row('Old banner notes').count()) === 1);
   await chips.last().click();
   await until('all of them again', async () => (await list().locator('[data-tab-row]').count()) === 5);
   await chips.first().click();
   assert.equal(await filter().inputValue(), 'banner');
   await until('the two of that branch', async () => (await list().locator('[data-tab-row]').count()) === 2);
   assert.equal(await list().locator('[data-found]').getAttribute('data-found'), '2');
   assert.equal(await list().locator('[data-desk-section]').count(), 1, 'only the project they are in');
   await shot('filter');
   await filter().fill('kv-140');
   await until('the one of that task', async () => (await list().locator('[data-tab-row]').allInnerTexts()).join().includes('Fee by region') && (await list().locator('[data-tab-row]').count()) === 1);
   await pane().keyboard.press('Escape');
   await until('all of them', async () => (await list().locator('[data-tab-row]').count()) === 5);
   assert.equal(await filter().inputValue(), '');
   // The branches offered are still under the box: the press that takes the focus away must reach its row.
   // VI: Các nhánh gợi ý còn ở dưới ô: cú bấm làm ô mất focus vẫn phải tới được dòng của nó.
   await chips.first().waitFor();
   await row('Fee by region').click();
   await until('the row pressed is the one in sight', async () => (await row('Fee by region').getAttribute('data-row-on')) === 'true');
   await chips.first().waitFor({ state: 'detached' });
});

test('Ctrl N asks for the project, Enter takes the one in sight, and the first message makes a branch of its own', async () => {
   await goToDesk(pane(), 'Checkout');
   await pane().evaluate(() => document.activeElement?.blur());
   await pane().keyboard.press(`${MAC ? 'Meta' : 'Control'}+n`);
   const menu = pane().locator('[data-new-chat-menu]:visible');
   await menu.waitFor();
   await until('the project in sight has the keys', () => pane().evaluate(() => !!document.activeElement.closest('[data-new-chat-in][data-current]')));
   await shot('new-chat');
   await menu.locator('[data-current] button').press('Enter');
   await front().locator('[data-start]').waitFor();
   const [main, own] = ['Main branch', 'Own branch'].map((words) => front().locator('[data-start]').getByRole('button', { name: words }));
   assert.equal(await main.getAttribute('aria-pressed'), 'true');
   await front().locator('[data-chat-input]').fill('Free shipping over 50');
   await own.click();
   assert.match(await front().locator('[data-start-hint]').innerText(), /^Flowie makes a branch, named after your first message, from the newest main(?: branch)? when you send\./);
   await shot('own-branch');
   await front().locator('[data-chat-input]').press('Enter');
   const folder = join(work.folder, 'free-shipping-over-50');
   await until('its folder', async () => existsSync(folder) || Object.keys((await saved()).worktreeMeta).some((id) => /free-shipping-over-50$/i.test(id)), 30_000);
   await front().getByText('Free shipping over 50').first().waitFor();
   await until('its row names the branch', async () => /free-shipping-over-50/i.test(await list().locator('[data-tab-row][data-row-on] [data-branch]').innerText()));
   assert.equal(work.git('status', '--porcelain'), '', 'the main folder is as it was');
   await until('the box no longer asks where', async () => (await front().locator('[data-start]').count()) === 0);
});

test('a branch is deleted from the branches of its project after the usual question, and its chat can still be read', async () => {
   await writeFile(join(work.folder, 'banner', 'draft.txt'), 'not committed');
   await openBranches(pane(), 'Checkout');
   assert.match(await pane().locator('[data-branch-row]').first().innerText(), /^main\s+The main folder/);
   await shot('branches');
   await branchMenu(pane(), 'main');
   await pane().getByRole('button', { name: 'Open folder' }).waitFor();
   assert.equal(await pane().getByRole('button', { name: 'Delete worktree…' }).count(), 0);
   await pane().keyboard.press('Escape');
   await pane().getByRole('button', { name: 'Open folder' }).waitFor({ state: 'detached' });
   await branchMenu(pane(), 'banner');
   await pane().getByRole('button', { name: 'Delete worktree…' }).click();
   await dialog().getByText('1 uncommitted file(s) will be lost.').waitFor();
   // Escape answers the question on top; the branches stay. VI: Escape trả lời câu hỏi ở trên cùng; hộp các nhánh vẫn còn.
   await pane().keyboard.press('Escape');
   await dialog().getByText('1 uncommitted file(s) will be lost.').waitFor({ state: 'detached' });
   assert.ok(existsSync(join(work.folder, 'banner', 'draft.txt')));
   await branchMenu(pane(), 'banner');
   await pane().getByRole('button', { name: 'Delete worktree…' }).click();
   await dialog().getByText('1 uncommitted file(s) will be lost.').waitFor();
   // Written while the question is open: said, and asked about again. VI: Được ghi trong lúc đang hỏi: phải nói ra và hỏi lại.
   await writeFile(join(work.folder, 'banner', 'late.txt'), 'not committed');
   await dialog().getByRole('button', { name: 'Delete', exact: true }).click();
   await dialog().getByRole('alert').getByText(/^Not deleted/).waitFor();
   await dialog().getByText('2 uncommitted file(s) will be lost.').waitFor();
   assert.ok(existsSync(join(work.folder, 'banner', 'late.txt')));
   // Deleting may take a second or a minute, so what the dialog says meanwhile is noted as it changes. VI: Việc xoá có thể mất một giây hay một phút,
   // VI: nên ghi lại những gì hộp thoại nói trong lúc đó mỗi khi nó đổi.
   await pane().evaluate(() => {
      window.saidDeleting = new Set();
      new MutationObserver(() => {
         for (const one of document.querySelectorAll('[role=dialog] [role=status], [role=dialog] [role=alert], [role=dialog] button:disabled')) window.saidDeleting.add(one.textContent);
      }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
   });
   await dialog().getByRole('button', { name: 'Delete', exact: true }).click();
   await until('the folder gone', () => !existsSync(join(work.folder, 'banner')), 30_000);
   const saidDeleting = await pane().evaluate(() => [...window.saidDeleting]);
   assert.ok(saidDeleting.includes('Deleting the worktree…') && saidDeleting.includes('Deleting…'), saidDeleting.join(' | '));
   assert.ok(!saidDeleting.some((words) => words.startsWith('Not deleted')), 'not said while it is being deleted');
   await until('it left the branches', async () => (await branchRow(pane(), 'banner').count()) === 0);
   await pane().getByRole('button', { name: 'Done' }).click();
   await row('Old banner notes').getByText('worktree gone').waitFor();
   await row('Old banner notes').getByRole('button').first().click();
   await front().getByText('About the notes').waitFor();
});

test('a repository joins a project with its chats and tiles, says which one a branch is of, and can be taken out again', async () => {
   await projectMenu(pane(), 'Checkout');
   await pane().getByRole('button', { name: /^Repos of this project/ }).click();
   const repos = pane().locator('[data-repos-of]');
   await repos.getByRole('button', { name: 'stock' }).click();
   await until('two in it', async () => (await repos.locator('[data-repo]').count()) === 2);
   await shot('repos');
   await repos.getByRole('button', { name: 'Done' }).click();
   assert.equal(await name('stock').count(), 0);
   assert.match(await name('Checkout').innerText(), /2 repos?/);
   assert.equal(await row('Shipping fee').locator('[data-branch]').innerText(), 'Checkout · main');
   await tabRows(pane(), 'git').first().waitFor();
   await openBranches(pane(), 'Checkout');
   assert.deepEqual(await pane().locator('[data-branches-of] h3').allInnerTexts(), ['Checkout', 'stock']);
   await pane().getByRole('button', { name: 'Done' }).click();
   await projectMenu(pane(), 'Checkout');
   await pane().getByRole('button', { name: /^Repos of this project/ }).click();
   await repos.locator('[data-repo="stock"]').getByRole('button', { name: 'Take out' }).click();
   await until('one in it', async () => (await repos.locator('[data-repo]').count()) === 1);
   await repos.getByRole('button', { name: 'Done' }).click();
   await name('stock').click();
   await at('stock');
   await pane().locator('[data-tile="stock-0"]:visible').waitFor();
});

test('after the upgrade each old desk is named once, "Show me" finds its chat, and the gear opens the note again', async () => {
   const region = work.worktreeId.replace(/checkout$/, 'KV-140-region');
   // What the version before kept, one desk for each branch. VI: Những gì bản trước giữ, mỗi nhánh một bàn.
   await pane().evaluate(([main, region]) => {
      const one = (id) => ({ root: { id }, active: id });
      localStorage.setItem('flowie.developer.before-projects', JSON.stringify({ at: 1, tiles: { [main]: one('tab-0'), [region]: one('chat-4') }, shownOn: {}, activeTabByWorktree: { [region]: 'chat-4' }, activeWorktreeId: region }));
      localStorage.removeItem('flowie.developer.before-projects.seen');
   }, [work.worktreeId, region]);
   await work.reopen();
   pane().setDefaultTimeout(15_000);
   const told = () => pane().locator('[data-upgraded]');
   await told().waitFor();
   assert.match(await told().innerText(), /Your 2 old desks are now 1 project\./);
   assert.equal(await told().locator('[data-came-from="2"]').count(), 1);
   await shot('upgraded');
   await told().getByRole('button', { name: 'Show me' }).click();
   await told().waitFor({ state: 'detached' });
   await until('its branch in the filter', async () => (await filter().inputValue()) === 'KV-140-region');
   await list().locator('[data-tab-row][data-glow]', { hasText: 'Fee by region' }).waitFor();
   await work.reopen();
   pane().setDefaultTimeout(15_000);
   await list().waitFor();
   await pane().waitForTimeout(500);
   assert.equal(await told().count(), 0, 'only once');
   await list().getByRole('button', { name: 'Settings' }).click();
   await pane().getByRole('menuitem', { name: 'Where are my old desks?' }).click();
   await told().waitFor();
});

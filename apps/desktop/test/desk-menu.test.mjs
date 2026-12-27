// What the list says and does about whole desks, in the real app (DTD-2110): closing every tab of one, the child worktrees that
// rest, a worktree on no branch, and what the list and the right column do when a desk or its tile in front has neither.
// VI: Danh sách nói gì và làm gì với cả một bàn, trong app thật (DTD-2110): đóng mọi tab của bàn, các worktree con đang nghỉ,
// VI: worktree không ở nhánh nào, và danh sách cùng cột phải làm gì khi bàn hoặc ô đang ở trước không có thứ cần hiện.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';
const CHILDREN = ['docs', 'perf', 'spike'];
let work;
const list = () => work.pane.locator('[data-desk-list]');
const row = (name) => list().locator('[data-tab-row]', { hasText: name });
const desk = (name) => list().locator('[data-desk-section]', { has: work.pane.locator(`button:has-text("${name}")`) }).first();
const tiles = () => work.pane.locator('[data-tile]:visible');
const tabs = (count) => until(`${count} tabs`, async () => (await list().locator('[data-tab-row]').count()) === count);
const closeAll = async (name) => {
   await desk(name).locator('button').first().hover();
   await desk(name).getByRole('button', { name: /^(Worktree|Desk) actions$/ }).click();
   await work.pane.getByRole('button', { name: 'Close all tabs of this desk' }).click();
};
const alive = (pid) => {
   try {
      return process.kill(pid, 0);
   } catch {
      return false;
   }
};

before(async () => {
   work = await openWorkspaceApp({
      settings: { usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'terminal', label: 'Server' }, { contentType: 'git', label: 'Git' }, { contentType: 'file', path: 'readme.md', label: 'readme.md' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
         for (const name of CHILDREN) git('worktree', 'add', '-q', '-b', name, join(repository, '..', name));
         git('worktree', 'add', '-q', '--detach', join(repository, '..', 'loose'));
      },
      // The three were made from the main worktree in this app, as agents do. VI: Ba worktree được tạo từ worktree chính trong app này, như các agent vẫn làm.
      seed: async (profile, worktreeId) => {
         const file = join(profile, 'ai-workspace.json');
         const saved = JSON.parse(await readFile(file, 'utf8'));
         const ids = [...CHILDREN, 'loose'].map((name) => worktreeId.replace(/checkout$/, name));
         saved.worktreeMeta = Object.fromEntries(ids.map((id) => [id, { flowieCreatedAt: 1 }]));
         saved.worktreeLineageById = Object.fromEntries(ids.slice(0, 3).map((id) => [id, { worktreeId: id, parentWorktreeId: worktreeId, origin: 'manual', createdAt: 1 }]));
         await writeFile(file, JSON.stringify(saved));
      },
   });
   work.pane.setDefaultTimeout(15_000);
   await list().waitFor();
   await tabs(3);
});
after(() => work?.end());

test('child worktrees with nothing open are one line until it is pressed; one on no branch shows its commit', async () => {
   const rows = list().locator('[data-worktree-row]');
   await list().getByRole('button', { name: '3 idle child worktrees' }).waitFor();
   assert.equal(await rows.count(), 1);
   assert.equal(await rows.locator('[data-commit]').innerText(), work.git('rev-parse', 'HEAD').slice(0, 8));
   await work.shot('desk-idle');
   await list().getByRole('button', { name: '3 idle child worktrees' }).click();
   assert.deepEqual((await rows.allInnerTexts()).map((one) => one.split(/\s/)[0]), ['loose', ...CHILDREN]);
   await rows.filter({ hasText: 'docs' }).getByRole('button').first().click();
   await list().getByRole('button', { name: '2 idle child worktrees' }).waitFor();
   await work.pane.locator('[data-worktree-tab]', { hasText: 'checkout' }).click();
});

test('a name left as it was goes on following the program', async () => {
   const button = row('Server').getByRole('button').first();
   for (const leave of ['Enter', 'Tab']) {
      await button.press('F2');
      await list().getByRole('textbox', { name: 'Tab name' }).press(leave);
      await list().getByRole('textbox', { name: 'Tab name' }).waitFor({ state: 'detached' });
   }
   await button.press('F2');
   await list().getByRole('textbox', { name: 'Tab name' }).fill('Mine');
   await work.pane.keyboard.press('Enter');
   await row('Mine').waitFor();
   const labels = async () => Object.values(JSON.parse(await readFile(join(work.profile, 'ai-workspace.json'), 'utf8')).session.tabsByWorktree).flat().map(({ customLabel }) => customLabel);
   await until('only the name that was typed is kept', async () => (await labels()).filter(Boolean).join() === 'Mine');
});

test('Ctrl L opens the history alone on the shared desk, and nothing on a page or on the desk after it', async () => {
   const right = work.pane.locator('[data-right-sidebar]');
   await work.pane.locator('[data-desk-tab]').click();
   await work.pane.keyboard.press(`${KEY}+l`);
   await right.locator('[data-session-history]').waitFor();
   assert.equal(await right.getByRole('button', { name: 'Explorer' }).count(), 0, 'the rest is about a worktree');
   await work.pane.keyboard.press(`${KEY}+l`);
   await right.waitFor({ state: 'detached' });
   await list().getByRole('button', { name: 'Automations' }).click();
   await work.pane.keyboard.press(`${KEY}+l`);
   await work.pane.locator('[data-worktree-tab]', { hasText: 'checkout' }).click();
   await tiles().first().waitFor();
   assert.equal(await right.count(), 0);
});

test('with an empty tile in front the list still shows where that desk is', async () => {
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 330));
   const seen = (locator) => locator.evaluate((one) => {
      const [box, room] = [one.getBoundingClientRect(), one.closest('[data-desk-list]').getBoundingClientRect()];
      return box.top >= room.top && box.bottom <= room.bottom - 40;
   });
   await list().locator('[data-worktree-row]').last().scrollIntoViewIfNeeded();
   await work.pane.getByRole('button', { name: 'Split down' }).click();
   await work.pane.locator('[data-desk-tab]').click();
   await until('the shared desk in sight', () => seen(list().locator('[aria-current]').first()));
   await work.pane.locator('[data-worktree-tab]', { hasText: 'checkout' }).click();
   await until('the desk of the empty tile in sight', () => seen(list().locator('[aria-current]').first()));
   assert.equal(await list().locator('[data-row-on]').count(), 0);
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 800));
});

test('a menu closes when a smaller window hides the row it belongs to', async () => {
   await list().locator('[data-worktree-row]').last().hover();
   await list().locator('[data-worktree-row]').last().getByRole('button', { name: 'Worktree actions' }).click();
   await work.pane.locator('.pop-in').waitFor();
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 330));
   await work.pane.locator('.pop-in').waitFor({ state: 'detached' });
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 800));
});

test('closing every tab of a desk asks first while something runs there, and then stops it', async () => {
   const file = join(work.profile, 'running.pid');
   await row('Mine').getByRole('button').first().click();
   await work.pane.locator('[data-tile][data-front] .xterm-screen').click();
   await work.pane.keyboard.type(`node -e "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)" "${file.replaceAll('\\', '/')}"`);
   await work.pane.keyboard.press('Enter');
   await until('the command runs', () => existsSync(file));
   const pid = Number(readFileSync(file, 'utf8'));
   const dialog = work.pane.getByRole('dialog').filter({ hasText: 'Close 3 tabs of Checkout · main?' });
   await closeAll('checkout');
   assert.match(await dialog.innerText(), /still running and will be stopped/);
   await work.shot('desk-close-all');
   await dialog.getByRole('button', { name: 'Cancel' }).click();
   await dialog.waitFor({ state: 'detached' });
   await tabs(3);
   assert.ok(alive(pid), 'nothing was stopped');
   // A file with changes asks too, before anything stops. VI: File có thay đổi chưa lưu cũng hỏi, trước khi thứ gì bị dừng.
   const front = work.pane.locator('[data-tile][data-front]');
   await row('readme.md').getByRole('button').first().click();
   await front.getByRole('button', { name: 'Edit', exact: true }).click();
   await front.getByRole('textbox', { name: 'readme.md' }).fill('mine');
   await closeAll('checkout');
   await dialog.getByRole('button', { name: 'Stop and close all' }).click();
   const unsaved = work.pane.getByText('Your changes are lost if you do not save them.').locator('..');
   await unsaved.getByRole('button', { name: 'Cancel' }).click();
   await tabs(3);
   assert.ok(alive(pid), 'still nothing was stopped');
   await closeAll('checkout');
   await dialog.getByRole('button', { name: 'Stop and close all' }).click();
   await unsaved.getByRole('button', { name: 'Don’t save' }).click();
   await tabs(0);
   await until('the command stopped', () => !alive(pid));
});

test('a shell that only waits is not counted, also one the app came back to', async () => {
   await work.pane.keyboard.press(`${KEY}+Alt+t`);
   await tabs(1);
   const shell = () => work.pane.locator('[data-tile][data-front]:visible .xterm-rows');
   await until('its prompt', async () => /checkout/.test((await shell().innerText()).replaceAll('\n', '')));
   await work.reopen();
   work.pane.setDefaultTimeout(15_000);
   await tabs(1);
   await until('the prompt again', async () => /checkout/.test((await shell().innerText()).replaceAll('\n', '')));
   await closeAll('checkout');
   await tabs(0);
   assert.equal(await work.pane.getByRole('dialog').count(), 0);
});

test('with nothing running they close at once, and closed tabs come back', async () => {
   for (const key of ['g', 'c']) await work.pane.keyboard.press(`${KEY}+Alt+${key}`);
   await tabs(2);
   await closeAll('checkout');
   await tabs(0);
   assert.equal(await work.pane.getByRole('dialog').count(), 0);
   await work.pane.keyboard.press(`${KEY}+Shift+T`);
   await tabs(1);
});

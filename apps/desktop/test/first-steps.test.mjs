// What a new person meets first, in the real app (DTD-2125): a project just added is on screen, an automation can start from an example,
// a request never covers a page's own buttons, and nothing is offered in words that has no button.
// VI: Những gì người mới gặp đầu tiên, trong app thật (DTD-2125): dự án vừa thêm hiện ngay trên màn hình, automation bắt đầu được từ một
// VI: ví dụ, yêu cầu của agent không che nút nào của trang, và không câu chữ nào mời làm điều không có nút.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { openMenu, until } from './wait.mjs';

let work, pane;
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'en'], ['dark', 'vi']]) {
      await work.theme(scheme, lang);
      await pane.waitForTimeout(600);
      await work.shot(`first-${name}-${scheme}-${lang}`);
   }
   await work.theme('light');
   await pane.waitForTimeout(300);
};

before(async () => {
   work = await openWorkspaceApp({
      env: { FLOWIE_CLAUDE_PATH: join(APP, 'test', 'fixtures', 'fake-claude.mjs') },
      tabs: [{ contentType: 'agent-session', chatId: '50000000-0000-4000-8000-000000002125', launchAgent: 'claude', label: 'Notes', customLabel: 'Notes' }],
      settings: { usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
});
after(() => work?.end());

test('an empty Automations page has examples, and each fills in the form', async () => {
   await pane.getByRole('button', { name: 'Automations', exact: true }).click();
   await shot('automations');
   await pane.getByRole('button', { name: 'Weekly dependency check' }).click();
   const dialog = pane.getByRole('dialog');
   assert.equal(await dialog.getByLabel('Name').inputValue(), 'Weekly dependency check');
   assert.match(await dialog.locator('textarea').inputValue(), /out of date/);
   assert.equal(await dialog.locator('select:visible').first().inputValue(), 'weekly');
   await dialog.getByRole('button', { name: 'Cancel' }).click();
   await pane.getByRole('button', { name: 'Nightly tests' }).click();
   assert.equal(await dialog.locator('input[type=time]').inputValue(), '21:00');
   // It asks which project before it can be saved. VI: Nó hỏi dự án nào trước khi lưu được.
   const place = dialog.getByLabel('Runs in');
   assert.equal(await place.locator('option:checked').innerText(), 'Choose a project…');
   assert.equal(await dialog.getByRole('button', { name: 'Save' }).isDisabled(), true);
   await place.selectOption({ label: 'Checkout' });
   assert.equal(await dialog.getByRole('button', { name: 'Save' }).isDisabled(), false);
   await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('a request that comes up over a page stands below it, not on its buttons', async () => {
   await pane.locator('[data-tab-row="tab-0"]').getByRole('button').first().click();
   const box = pane.locator('[data-tile]:visible [data-chat-input]');
   await box.fill('please write the notes');
   await box.press('Enter');
   await pane.locator('[data-tile]:visible [data-approval]').waitFor();
   for (const [width, height] of [[1280, 800], [1280, 560], [760, 600]]) {
      await work.app.evaluate(({ BaseWindow }, size) => BaseWindow.getAllWindows()[0].setContentSize(...size), [width, height]);
      await until('the window', () => pane.evaluate(([width, height]) => innerWidth === width && innerHeight === height, [width, height]));
      if (width < 1000) await pane.keyboard.press('Escape');
      await pane.getByRole('button', { name: 'Automations', exact: true }).click();
      const card = pane.locator('[data-reply-card]');
      await card.getByRole('button', { name: 'Allow', exact: true }).waitFor();
      const page = await pane.locator('[data-automations]').boundingBox();
      // It rises 8 px as it comes. VI: Nó trượt 8 px khi hiện ra.
      await until('the card is below the page', async () => (await card.boundingBox()).y >= page.y + page.height);
      await shot(`card-${width}-${height}`);
      // With the form open both can be read and pressed. VI: Khi form mở, đọc và bấm được cả hai.
      await pane.getByRole('button', { name: 'New automation' }).click();
      const dialog = pane.getByRole('dialog');
      await dialog.waitFor();
      const [asks, form] = [await card.boundingBox(), await dialog.boundingBox()];
      assert.ok(form.x + form.width <= asks.x || form.y >= asks.y + asks.height, 'they stand apart');
      await dialog.getByLabel('Name').fill('Half filled');
      await card.getByText('Edit notes.md?').click();
      await card.getByRole('button', { name: 'Allow', exact: true }).click({ trial: true });
      await card.getByRole('textbox').fill('');
      assert.equal(await card.getByRole('textbox').evaluate((one) => one === document.activeElement), true);
      await dialog.getByRole('button', { name: 'Save' }).scrollIntoViewIfNeeded();
      await shot(`card-form-${width}-${height}`);
      assert.equal(await dialog.getByLabel('Name').inputValue(), 'Half filled');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
   }
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 800));
   await until('the window', () => pane.evaluate(() => innerWidth === 1280));
   await work.theme('light', 'vi');
   for (const name of ['Cho phép', 'Cho phép cả phiên này', 'Từ chối']) await pane.locator('[data-reply-card]').getByRole('button', { name, exact: true }).waitFor();
   await work.theme('light', 'en');
});

test('Settings has its Vietnamese name in the menu and at the top of its page', async () => {
   await work.theme('light', 'vi');
   await pane.getByRole('button', { name: 'Menu cài đặt' }).click();
   await pane.getByRole('menuitem', { name: 'Cài đặt', exact: true }).click();
   await pane.locator('[data-breadcrumb]').getByText('Cài đặt', { exact: true }).waitFor();
   await work.shot('first-settings-vi');
   await work.theme('light');
   await pane.getByRole('button', { name: 'Close', exact: true }).first().click();
});

test('a Git project just added shows its PM in the list, and a press opens its room', async () => {
   const other = join(work.folder, 'with-git');
   await mkdir(other);
   for (const args of [['init', '-q', '-b', 'main'], ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'first']]) execFileSync('git', ['-C', other, ...args]);
   await work.app.evaluate(({ dialog }, path) => void (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })), other);
   await pane.getByRole('button', { name: 'Add project' }).click();
   const section = pane.locator('[data-desk-section]', { hasText: 'with-git' });
   await section.locator('[data-pm-row]').click();
   await pane.locator('[data-pm-room]:visible').waitFor();
});

test('a project just added is on screen, and the shared desk offers no worker it cannot start', async () => {
   const other = join(work.folder, 'other-place');
   await mkdir(other);
   await pane.locator('[data-desk-tab]').click();
   await openMenu(pane, 'Workers');
   await pane.keyboard.press('Enter');
   const workers = pane.locator('[data-workers]:visible');
   await workers.getByText(/No workers yet/).waitFor();
   assert.doesNotMatch(await workers.innerText(), /do it yourself/);
   await shot('workers');
   await work.app.evaluate(({ dialog }, path) => void (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })), other);
   await pane.getByRole('button', { name: 'Add project' }).click();
   await pane.locator('[data-worktree-tab]', { hasText: 'other-place' }).waitFor();
   await pane.locator('[data-block]:visible').first().waitFor();
   assert.equal(await workers.count(), 0, 'the shared desk is left');
   await shot('project');
});

test('a folder without Git says what its PM needs, and has its room once it is a Git project (DTD-2473)', async () => {
   const other = join(work.folder, 'other-place');
   const row = pane.locator('[data-desk-section]', { hasText: 'other-place' }).locator('[data-pm-row]');
   assert.match(await row.innerText(), /^PM\s+needs Git$/);
   await row.click();
   const needs = pane.locator('[data-needs-git]:visible');
   await needs.getByRole('heading', { name: 'The PM needs a project with Git' }).waitFor();
   await shot('needs-git');
   const check = needs.getByRole('button', { name: 'Check again' });
   await check.click();
   await pane.getByText('other-place is not a Git project.').waitFor();
   execFileSync('git', ['-C', other, 'init', '-q', '-b', 'main']);
   await check.click();
   await pane.getByText('other-place has no commit yet. Make the first commit, then try again.').waitFor();
   await needs.getByRole('button', { name: 'Open a terminal' }).waitFor();
   execFileSync('git', ['-C', other, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'first']);
   await check.click();
   await pane.locator('[data-pm-room]:visible').waitFor();
   assert.equal(await needs.count(), 0);
});

test('whoever goes on to a form while a project is still being added keeps the form', async () => {
   const slow = join(work.folder, 'slow-place');
   await mkdir(slow);
   await pane.locator('[data-worktree-tab]', { hasText: 'other-place' }).click();
   await work.app.evaluate(({ dialog }, path) => void (dialog.showOpenDialog = () => new Promise((done) => (globalThis.picked = () => done({ canceled: false, filePaths: [path] })))), slow);
   await pane.getByRole('button', { name: 'Add project' }).click();
   await until('the folder is asked for', () => work.app.evaluate(() => !!globalThis.picked));
   await pane.getByRole('button', { name: 'Automations', exact: true }).click();
   await pane.getByRole('button', { name: 'New automation' }).click();
   await pane.getByRole('dialog').getByLabel('Name').fill('Half filled');
   await work.app.evaluate(() => globalThis.picked());
   // With nothing open there and the person elsewhere, it is among the projects put away. VI: Chưa mở gì ở đó và người dùng đang ở chỗ khác, nên nó nằm trong các dự án được gấp lại.
   await pane.locator('[data-idle="1"]').waitFor();
   await pane.waitForTimeout(500);
   assert.equal(await pane.getByRole('dialog').getByLabel('Name').inputValue(), 'Half filled');
});

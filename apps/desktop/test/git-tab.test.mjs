// The Git tab and reviewing a diff in the real app (DTD-2012): the graph, a commit's diff, a worktree from a commit, part of a
// file staged and taken back, notes that reach the chat's box, the Viewed mark, undo, merging and running checks again.
// VI: Tab Git và review diff trong app thật (DTD-2012): sơ đồ, diff của một commit, worktree từ một commit, stage và bỏ stage
// VI: một phần file, ghi chú vào tới ô nhập của chat, dấu Đã xem, hoàn tác, merge và chạy lại check.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { openRight, readJson, tabRows, until } from './wait.mjs';

let work, pane, git, state, answer = true, asked = '';
const tab = (kind) => tabRows(pane, kind);
// Not in the copy of a pane that fades out as another takes its tile. VI: Không tính bản sao mờ dần của pane khi pane khác vào ô của nó.
const commit = (words) => pane.locator('[data-pane]:not([data-pane=""]) [data-commit]', { hasText: words });
const diff = () => pane.locator('[data-diff]:visible');
// Git takes the file away for a moment as it writes it anew. VI: Git bỏ file đi một lúc khi ghi lại nó.
// Git writes a file anew by taking it away first, so for a moment it is gone or not all there: nothing is said then.
// VI: Git ghi lại một file bằng cách bỏ nó đi trước, nên có lúc file vắng hoặc chưa đủ: khi đó không trả lời gì.
const whole = (name) => {
   try {
      const text = readFileSync(join(work.repository, name), 'utf8');
      return /29 = 29;/.test(text) ? text : undefined;
   } catch {
      return undefined;
   }
};
const total = () => whole('total.ts');
const line = (text) => diff().locator('[data-row]', { hasText: text });

before(async () => {
   state = join(await mkdtemp(join(tmpdir(), 'flowie-gh-')), 'gh.json');
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'git', label: 'Git' }],
      env: {
         FLOWIE_GH_PATH: join(APP, 'test', 'fixtures', 'fake-gh.mjs'),
         FLOWIE_GIT_HOSTING: 'github',
         FAKE_GH_STATE: state,
         FAKE_GH_CHECKS: JSON.stringify([
            { name: 'build', conclusion: 'SUCCESS', status: 'COMPLETED' },
            { name: 'test', conclusion: 'FAILURE', status: 'COMPLETED', detailsUrl: 'https://github.com/acme/web/actions/runs/42/job/7' },
         ]),
      },
      make: async (repository, git) => {
         const put = (file, text) => writeFile(join(repository, file), text);
         const save = (message) => (git('add', '-A'), git('commit', '-q', '-m', message));
         await put('total.ts', Array.from({ length: 30 }, (_one, index) => `const line${index} = ${index};`).join('\n') + '\n');
         await put('pick.ts', Array.from({ length: 30 }, (_one, index) => `const pick${index} = ${index};`).join('\n') + '\n');
         save('first version');
         git('tag', 'v1.0');
         git('checkout', '-q', '-b', 'side');
         await put('side.ts', 'export const side = 1;\n');
         save('work on the side');
         git('checkout', '-q', 'main');
         await put('readme.md', '# Read me\n');
         save('write a readme');
         git('merge', '-q', '--no-ff', '-m', 'merge the side', 'side');
         git('clone', '-q', '--bare', repository, join(repository, '..', 'origin.git'));
         git('remote', 'add', 'origin', join(repository, '..', 'origin.git'));
         git('push', '-q', '-u', 'origin', 'main');
         const text = readFileSync(join(repository, 'total.ts'), 'utf8');
         await put('total.ts', text.replace('const line3 = 3;', 'const line3 = 33;').replace('const line5 = 5;', 'const line5 = 55;').replace('const line25 = 25;', 'const line25 = 2525;'));
         await put('pick.ts', readFileSync(join(repository, 'pick.ts'), 'utf8').replace(/pick(3|5|9) = \d/g, 'pick$1 = $1$1'));
      },
   });
   ({ pane, git } = work);
   pane.on('dialog', (dialog) => {
      asked = dialog.message();
      void (answer ? dialog.accept() : dialog.dismiss());
   });
   await openRight(pane);
});
after(async () => {
   await work?.end();
   if (state) await rm(join(state, '..'), { recursive: true, force: true });
});

test('the graph shows every commit with its branches and tags, and changes not committed on top', async () => {
   const rows = pane.locator('[data-git] [data-commit]');
   await until('all rows', async () => (await rows.count()) === 5);
   assert.deepEqual(await rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-commit'))), ['work', ...git('log', '--graph', '--all', '--format=%H').match(/[\da-f]{40}/g)]);
   await rows.first().getByText('Uncommitted changes').waitFor();
   // Not innerText: a row that is not painted yet has none (content-visibility).
   // VI: Không dùng innerText: hàng chưa được vẽ thì không có (content-visibility).
   assert.equal(await pane.locator('[data-ref="head"]').textContent(), 'main');
   assert.equal(await pane.locator('[data-ref="tag"]').textContent(), 'v1.0');
   assert.equal(await rows.nth(1).locator('svg[aria-hidden] circle').count(), 1);
   await work.shot('git-light');
   await pane.locator('[data-git]').getByRole('button', { name: 'Find a commit' }).click();
   await pane.getByRole('textbox', { name: 'Search commits' }).fill('readme test');
   await until('one row', async () => (await rows.count()) === 1);
   await pane.getByRole('textbox', { name: 'Search commits' }).fill('');
});

test('a commit shows what it changed, opens its diff, and starts a worktree', async () => {
   await commit('merge the side').click();
   const details = pane.locator('[data-commit-details]');
   await details.getByRole('button', { name: /side\.ts/ }).click();
   await line('export const side = 1;').waitFor();
   assert.equal(await diff().getByRole('button', { name: /Stage/ }).count(), 0);
   await tab('git').click();
   await work.theme('dark');
   await work.shot('git-dark');
   await work.theme('light');
   await commit('first version').click();
   await details.getByRole('button', { name: 'New worktree from here' }).click();
   const base = pane.getByRole('textbox', { name: 'Base' });
   assert.equal(await base.inputValue(), git('rev-parse', 'v1.0'));
   await pane.keyboard.press('Escape');
});

test('a block and a picked line are staged; a line is discarded after a question, and undone', async () => {
   await pane.locator('[data-commit="work"]').click();
   await pane.locator('[data-right-sidebar]').getByTitle('total.ts').click();
   await diff().getByRole('button', { name: 'Stage block' }).nth(1).click();
   await until('the second block staged', () => git('diff', '--cached', '--stat', '--numstat').startsWith('1\t1\ttotal.ts'));
   assert.match(git('diff', '--cached'), /\+const line25 = 2525;/);
   await until('one block left', async () => (await diff().getByRole('button', { name: 'Stage block' }).count()) === 1);

   const choose = (text) => line(text).locator('span').last().click({ clickCount: 3 });
   await choose('const line3 = 33;');
   await diff().getByRole('button', { name: 'Stage selected lines' }).click();
   await until('the line staged', () => /\+const line3 = 33;/.test(git('diff', '--cached')));
   assert.doesNotMatch(git('diff', '--cached'), /^-const line3 = 3;/m);
   // The diff is read again after a stage, which clears what is picked. VI: Diff được đọc lại sau khi stage, và lựa chọn bị bỏ.
   // The pick is cleared when the stage is over, not when its buttons go: a reading of the diff in the middle takes them away sooner, and a line picked then
   // would be cleared too. Every button is off until it is over. VI: Lựa chọn bị bỏ khi stage xong, không phải khi các nút của nó mất: diff được đọc giữa chừng làm nút
   // VI: mất sớm hơn, và dòng chọn lúc đó cũng bị bỏ theo. Mọi nút đều tắt cho tới khi xong.
   await until('the stage is over', async () => (await diff().getByRole('button', { name: 'Stage selected lines' }).count()) === 0 && (await diff().getByRole('button', { name: 'Stage block' }).isEnabled()));

   answer = false;
   await choose('const line5 = 55;');
   await diff().getByRole('button', { name: 'Discard selected lines' }).click();
   await until('the question', () => /Discard 1 changed line of total\.ts\?/.test(asked));
   assert.match(readFileSync(join(work.repository, 'total.ts'), 'utf8'), /line5 = 55/);
   answer = true;
   await diff().getByRole('button', { name: 'Discard selected lines' }).click();
   await until('discarded', () => !/line5 = 55/.test(total() ?? 'line5 = 55'));
   assert.match(readFileSync(join(work.repository, 'total.ts'), 'utf8'), /line25 = 2525/);
   // It says what it will undo first, and Cancel does nothing. VI: Nói trước sẽ hoàn tác gì, và Cancel thì không làm gì.
   const undo = diff().getByRole('button', { name: 'Undo discarding total.ts' });
   await undo.click();
   const asks = diff().getByRole('alertdialog', { name: 'Undo' });
   await asks.getByText('Undo discarding total.ts?').waitFor();
   await asks.getByText('What was discarded comes back into the file.').waitFor();
   await work.shot('diff-undo');
   await asks.getByRole('button', { name: 'Cancel' }).click();
   await asks.waitFor({ state: 'detached' });
   assert.doesNotMatch(readFileSync(join(work.repository, 'total.ts'), 'utf8'), /line5 = 55/);
   await undo.click();
   await asks.getByRole('button', { name: 'Undo', exact: true }).click();
   await until('back', () => /line5 = 55/.test(total()));
});

// Beside the diff of total.ts, in a tile of its own. VI: Nằm cạnh diff của total.ts, trong ô riêng.
const picks = () => pane.locator('[data-diff="pick.ts"]:visible');
const rows = (text) => picks().locator('[data-row]', { hasText: text });
test('a line picked while another is being staged stays picked, and the button acts on it', async () => {
   await pane.locator('[data-right-sidebar]').getByTitle('pick.ts').click();
   const pick = (text) => rows(text).locator('span').last().click({ clickCount: 3 });
   const discard = picks().getByRole('button', { name: 'Discard selected lines' });
   // The stage is done and its answer is held back. VI: Stage đã xong và câu trả lời của nó bị giữ lại.
   await work.app.evaluate(({ webContents }) => {
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      const own = handlers.get('git:rows');
      const held = new Promise((go) => void (globalThis.letGo = go));
      handlers.set('git:rows', async (...all) => {
         const value = await own(...all);
         await held;
         return value;
      });
   });
   await pick('const pick3 = 33;');
   await picks().getByRole('button', { name: 'Stage selected lines' }).click();
   await until('the line staged', () => /\+const pick3 = 33;/.test(git('diff', '--cached')));
   await pick('const pick5 = 55;');
   await discard.waitFor();
   assert.equal(await discard.isEnabled(), false, 'not while the stage runs');
   await work.app.evaluate(() => globalThis.letGo());
   await until('the stage is over', () => discard.isEnabled());
   answer = true;
   await discard.click();
   await until('discarded', () => !/pick5 = 55/.test(whole('pick.ts') ?? 'pick5 = 55'));
   assert.match(whole('pick.ts'), /pick3 = 33;[^]*pick9 = 99;/, 'no other line');
});

test('a picked line stays picked when the file changes below it, and is given up when it moves', async () => {
   const choice = picks().getByRole('button', { name: 'Discard selected lines' });
   const file = join(work.repository, 'pick.ts');
   await until('the diff without the line', async () => (await rows('const pick5 = 55;').count()) === 0 && (await picks().getByRole('button', { name: 'Stage block' }).first().isEnabled()));
   await rows('const pick9 = 99;').locator('span').last().click({ clickCount: 3 });
   await choice.waitFor();
   await appendFile(file, 'const below = 1;\n');
   await picks().getByRole('button', { name: 'Reload' }).click();
   await rows('const below = 1;').waitFor();
   assert.equal(await choice.count(), 1);
   assert.equal((await pane.evaluate(() => String(getSelection()))).trim(), 'const pick9 = 99;');
   // Each row now holds another line: the button must not act on what came to lie there. VI: Mỗi hàng nay là một dòng khác: nút không được làm trên thứ vừa tới chỗ đó.
   await writeFile(file, readFileSync(file, 'utf8').replace('const pick7 = 7;', 'const above = 1;\nconst pick7 = 7;'));
   await picks().getByRole('button', { name: 'Reload' }).click();
   await rows('const above = 1;').waitFor();
   await until('nothing is picked', async () => (await choice.count()) === 0);
   assert.equal(await pane.evaluate(() => String(getSelection())), '');
   await tab('diff').filter({ hasText: 'pick.ts' }).getByRole('button', { name: /^Close/ }).click();
   await picks().waitFor({ state: 'detached' });
});

test('Viewed holds until the file changes', async () => {
   await until('the diff again', () => line('const line5 = 55;').isVisible());
   const viewed = diff().getByRole('checkbox', { name: 'Viewed' });
   await viewed.check();
   await pane.getByText('1 viewed').waitFor();
   await appendFile(join(work.repository, 'total.ts'), 'const added = 1;\n');
   await until('unchecked', async () => !(await viewed.isChecked()));
   await until('no count', async () => (await pane.getByText('1 viewed').count()) === 0);
});

test('notes on lines gather, are edited, and go to the box of the chat unsent', async () => {
   const add = async (text, words) => {
      const row = line(text);
      await row.hover();
      await row.getByRole('button', { name: /Add a note on line/ }).click();
      await diff().getByRole('textbox', { name: 'Note' }).fill(words);
      await diff().getByRole('button', { name: 'Add note' }).click();
   };
   await add('const line5 = 55;', 'Why 55?');
   await add('const added = 1;', 'Not needed');
   const card = diff().locator('[data-note]', { hasText: 'Why 55?' });
   await card.getByText(/Your note · line \d+/).waitFor();
   await card.getByRole('button', { name: 'Edit' }).click();
   await diff().getByRole('textbox', { name: 'Note' }).fill('Why 55? Use a constant.');
   await work.shot('diff-notes');
   await diff().getByRole('button', { name: 'Save' }).click();
   await diff().getByRole('button', { name: 'Send 2 comments to Claude' }).click();
   const box = pane.locator('[data-chat] textarea:visible, [data-pane] textarea:visible').last();
   await until('the notes in the box', async () => /Use a constant\.[\s\S]*Not needed/.test(await box.inputValue()));
   assert.match(await box.inputValue(), /`total\.ts:\d+`\n```diff\n[\s\S]*\+const line5 = 55;/);
   await until('nothing left to send', async () => (await diff().getByRole('button', { name: 'No comments yet' }).count()) === 1);
});

test('fetch and pull bring in new commits, and undo takes the pull back', async () => {
   git('stash', '-q');
   const other = join(work.folder, 'other');
   git('clone', '-q', join(work.folder, 'origin.git'), other);
   writeFileSync(join(other, 'new.ts'), 'new\n');
   for (const args of [['add', '-A'], ['commit', '-q', '-m', 'from someone else'], ['push', '-q']]) git('-C', other, ...args);
   await tab('git').click();
   const view = pane.locator('[data-git]');
   await view.getByRole('button', { name: 'Fetch' }).click();
   await view.getByText('↓1').waitFor();
   await view.getByRole('button', { name: 'Pull' }).click();
   await until('pulled', () => git('log', '-1', '--format=%s') === 'from someone else');
   // From the keyboard, in the list of commits. VI: Bằng bàn phím, trong danh sách commit.
   // It is there while the pull still reads what came, and can be pressed after that. VI: Nút có ngay khi pull còn đang đọc phần mới về, và bấm được sau đó.
   await until('undo can be pressed', () => view.getByRole('button', { name: 'Undo the pull' }).isEnabled());
   await view.getByRole('listbox').first().focus();
   await pane.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
   await view.getByText('Undo the pull?').waitFor();
   await work.shot('git-undo');
   await pane.keyboard.press('Enter');
   await until('taken back', () => git('log', '-1', '--format=%s') === 'merge the side');
});

test('merging asks first with the state of the checks, and failed checks run again', async () => {
   writeFileSync(state, JSON.stringify({ created: [{ number: 7, head: 'main', base: 'release', title: 'Change totals', draft: false }] }));
   await openRight(pane);
   await pane.locator('[data-right-sidebar]').getByRole('button', { name: 'Checks' }).click();
   const checks = pane.locator('[data-checks]');
   await checks.getByRole('button', { name: 'Re-run failed' }).click();
   const read = () => JSON.parse(readFileSync(state, 'utf8'));
   await until('rerun', async () => (await readJson(state))?.reruns?.length === 1);
   assert.deepEqual(read().reruns, [['42', '--failed']]);
   await until('ready again', () => checks.getByRole('button', { name: 'Merge…' }).isEnabled());
   await checks.getByRole('button', { name: 'Merge…' }).click();
   await pane.getByText('Some checks are failing.').waitFor();
   await pane.getByText('Into release, at commit aaaaaaaaa. The branch is kept.').waitFor();
   assert.equal(read().merged, undefined);
   await pane.getByRole('radio', { name: 'Squash into one commit' }).waitFor();
   await work.shot('merge');
   await pane.getByRole('button', { name: 'Merge', exact: true }).click();
   await until('merged', async () => (await readJson(state))?.merged);
   assert.deepEqual(read().merged, ['pr', 'merge', '7', '--squash', '--match-head-commit', 'a'.repeat(40)]);
   await until('no longer open', async () => (await checks.getByRole('button', { name: 'Merge…' }).count()) === 0);
});

test('the name of the branch opens the others; the list on the left follows, also when a terminal switched', async () => {
   const view = pane.locator('[data-git]');
   const left = () => pane.locator('[data-desk-list]').innerText();
   const now = () => git('branch', '--show-current');
   const name = view.locator('[data-tile-name]');
   const dialog = pane.getByRole('dialog');
   const box = dialog.getByRole('textbox', { name: 'Find a branch, or a new name' });
   writeFileSync(join(work.repository, 'readme.md'), 'mine');
   await name.click();
   await dialog.getByRole('button', { name: /^main/ }).waitFor();
   assert.equal(await dialog.getByRole('button', { name: /^main/ }).isEnabled(), false);
   await work.shot('switch-branch');
   await dialog.getByRole('button', { name: /^side/ }).click();
   await dialog.getByText(/1 file is not committed/).waitFor();
   assert.equal(now(), 'main');
   git('checkout', '-q', '--', 'readme.md');
   await dialog.getByRole('button', { name: /^side/ }).click();
   await dialog.waitFor({ state: 'detached' });
   assert.equal(now(), 'side');
   await until('the tile and the list say so', async () => (await name.innerText()).trim() === 'side' && /side/.test(await left()));
   await name.click();
   await box.fill('fresh-start');
   await dialog.getByRole('button', { name: /^New branch fresh-start/ }).waitFor();
   await pane.keyboard.press('Enter');
   await dialog.waitFor({ state: 'detached' });
   assert.deepEqual([now(), git('rev-parse', 'HEAD')], ['fresh-start', git('rev-parse', 'origin/main')]);
   git('switch', '-q', 'side');
   await until('the list follows the terminal', async () => /side/.test(await left()) && !/fresh-start/.test(await left()));
   // A branch that stands in another worktree leads there. VI: Nhánh đang ở worktree khác thì dẫn tới đó.
   git('worktree', 'add', '-q', join(work.folder, 'elsewhere'), 'fresh-start');
   await pane.evaluate(() => dispatchEvent(new Event('focus')));
   await name.click();
   await dialog.getByRole('button', { name: /fresh-start.*open in worktree/ }).click();
   await dialog.waitFor({ state: 'detached' });
   assert.equal(now(), 'side');
});

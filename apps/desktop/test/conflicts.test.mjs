// Conflicts in the real app (DTD-2274): from the pull request that says so to a finished merge without a terminal, giving one up,
// handing the files to an agent, and a merge or a cherry-pick begun outside the app.
// VI: Xung đột trong app thật (DTD-2274): từ pull request báo xung đột tới khi merge xong mà không cần terminal, huỷ merge, giao file
// VI: cho agent, và merge hay cherry-pick bắt đầu bên ngoài app.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { openRight, until } from './wait.mjs';

let work, pane, git, state, asked = '', answer = true, start;
const right = () => pane.locator('[data-right-sidebar]');
const merge = () => right().locator('[data-merge]');
const file = (path) => merge().locator(`[data-conflict="${path}"]`);
const open = (path) => file(path).locator('button[aria-expanded]').click();
const press = (where, name) => where.getByRole('button', { name, exact: true }).click();
const read = (path) => readFileSync(join(work.repository, path), 'utf8');
const bring = async () => {
   await press(right(), 'Checks');
   await press(right().locator('[data-pr-conflict]'), 'Bring main into this branch');
};

before(async () => {
   state = join(await mkdtemp(join(tmpdir(), 'flowie-gh-')), 'gh.json');
   writeFileSync(state, JSON.stringify({ created: [{ number: 7, head: 'work', base: 'main', title: 'New prices', draft: false, mergeable: 'CONFLICTING' }] }));
   work = await openWorkspaceApp({
      env: { FLOWIE_GH_PATH: join(APP, 'test', 'fixtures', 'fake-gh.mjs'), FLOWIE_GIT_HOSTING: 'github', FAKE_GH_STATE: state },
      make: async (repository, git) => {
         const save = (files, message) => {
            for (const [path, text] of Object.entries(files)) writeFileSync(join(repository, path), text);
            git('add', '-A');
            git('commit', '-q', '-m', message);
         };
         const prices = (first, last) => `const price = ${first};\n\n// The rate is the same for all.\nconst rate = 1;\n\nconst total = ${last};\n`;
         save({ 'prices.ts': prices(1, 'price'), 'readme.md': '# Shop\n', 'other.ts': 'one\n' }, 'start');
         git('switch', '-q', '-c', 'work');
         save({ 'prices.ts': prices(20, 'price * rate'), 'readme.md': '# Shop of mine\n' }, 'new prices');
         git('switch', '-q', 'main');
         save({ 'prices.ts': prices(30, 'price + rate'), 'readme.md': '# The shop\n', 'other.ts': 'two\n' }, 'work of others');
         git('clone', '-q', '--bare', repository, join(repository, '..', 'origin.git'));
         git('reset', '-q', '--hard', 'HEAD~1');
         git('remote', 'add', 'origin', join(repository, '..', 'origin.git'));
         git('switch', '-q', 'work');
      },
   });
   ({ pane, git } = work);
   start = git('rev-parse', 'HEAD');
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

test('the branch the pull request goes into is brought in after a question, and not over changes', async () => {
   writeFileSync(join(work.repository, 'other.ts'), 'not committed\n');
   answer = false;
   await bring();
   assert.match(asked, /^Merge the newest main from origin into this branch\?/);
   assert.equal(git('status', '--porcelain'), 'M other.ts');
   answer = true;
   await bring();
   await right().getByRole('alert').getByText(/1 file is not committed, so nothing was merged/).waitFor();
   await work.shot('conflict-checks');
   git('checkout', '-q', '--', 'other.ts');
   await bring();
   await merge().getByText('Merging origin/main into work').waitFor();
   await merge().getByText('2 files in conflict').waitFor();
   assert.equal(await right().getByPlaceholder('Message (Ctrl+Enter to commit)').count(), 0);
   // The list of staged files has only the one git put together. VI: Danh sách đã stage chỉ có file git tự ghép được.
   await right().getByRole('button', { name: /^Staged Changes 1/ }).waitFor();
   assert.equal(await merge().getByRole('button', { name: 'Finish merge' }).isEnabled(), false);
});

test('a side is chosen place by place, the file opens at the conflict, and the merge is finished', async () => {
   await open('prices.ts');
   const places = file('prices.ts').locator('[data-clash]');
   await until('both places', async () => (await places.count()) === 2);
   assert.match(await places.first().innerText(), /const price = 20;[\s\S]*const price = 30;/);
   await work.shot('conflict-places');
   await press(places.first(), 'Keep both');
   await until('one place left', async () => (await places.count()) === 1);
   assert.match(read('prices.ts'), /const price = 20;\nconst price = 30;/);
   await press(file('prices.ts'), 'Open prices.ts');
   await pane.locator('[data-pane]:visible', { hasText: '<<<<<<<' }).first().waitFor();
   await press(places.first(), 'Take origin/main’s');
   await merge().getByText('1 file in conflict').waitFor();
   assert.equal(read('prices.ts'), 'const price = 20;\nconst price = 30;\n\n// The rate is the same for all.\nconst rate = 1;\n\nconst total = price + rate;\n');
   await open('readme.md');
   await press(file('readme.md'), 'Keep this branch’s');
   await merge().getByText('No file is in conflict.').waitFor();
   await work.shot('conflict-ready');
   await press(merge(), 'Finish merge');
   await merge().waitFor({ state: 'detached' });
   await right().getByPlaceholder('Message (Ctrl+Enter to commit)').waitFor();
   assert.equal(git('log', '-1', '--format=%B'), "Merge remote-tracking branch 'origin/main' into work");
   assert.equal(git('status', '--porcelain'), '');
   assert.equal(read('readme.md') + read('other.ts'), '# Shop of mine\ntwo\n');
});

test('giving up asks first and brings back what was there', async () => {
   git('reset', '-q', '--hard', start);
   await bring();
   await merge().getByText('2 files in conflict').waitFor();
   answer = false;
   await press(merge(), 'Abort merge');
   assert.match(asked, /Everything edited or staged since it began is lost/);
   assert.notEqual(git('status', '--porcelain'), '');
   answer = true;
   await press(merge(), 'Abort merge');
   await merge().waitFor({ state: 'detached' });
   assert.deepEqual([git('rev-parse', 'HEAD'), git('status', '--porcelain'), read('readme.md')], [start, '', '# Shop of mine\n']);
});

test('a merge begun in a terminal shows by itself; a dark window reads as well', async () => {
   assert.throws(() => git('merge', '-q', 'origin/main'));
   await merge().getByText('Merging origin/main into work').waitFor();
   await work.theme('dark', 'vi');
   await merge().getByText('Đang merge origin/main vào work').waitFor();
   await open('prices.ts');
   await until('both places', async () => (await file('prices.ts').locator('[data-clash]').count()) === 2);
   await work.shot('conflict-dark');
   await work.theme('light');
   git('merge', '--abort');
   await merge().waitFor({ state: 'detached' });
});

test('during a cherry-pick the files are listed and can be given to an agent, unsent', async () => {
   assert.throws(() => git('cherry-pick', 'origin/main'));
   await merge().getByText('A cherry-pick is in progress').waitFor();
   await open('readme.md');
   await merge().getByText('Upper part').waitFor();
   for (const name of ['Keep both', 'Finish merge', 'Abort merge']) assert.equal(await merge().getByRole('button', { name }).count(), 0);
   await press(merge(), 'Give to Claude');
   const box = pane.locator('[data-chat] textarea:visible, [data-pane] textarea:visible').last();
   await until('the files in the box', async () => /A cherry-pick on `work`[\s\S]*- `prices\.ts`\n- `readme\.md`[\s\S]*Do not commit/.test(await box.inputValue()));
   await work.shot('conflict-agent');
});

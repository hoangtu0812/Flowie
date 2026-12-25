// A terminal that goes to another project's folder, in the real app (DTD-2070): the line that says so, and the button that takes
// the running terminal to that project's desk with the tiles beside it.
// VI: Terminal đi sang thư mục của dự án khác, trong app thật (DTD-2070): dòng báo, và nút đưa terminal đang chạy sang bàn của dự
// VI: án đó cùng các ô bên cạnh.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

const WINDOWS = process.platform === 'win32';
let work, pane;
const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const kinds = () => pane.locator('[data-tile]:visible').evaluateAll((all) => all.map((one) => one.dataset.tabKind ?? '').sort());
const notice = () => tile('terminal').locator('[data-elsewhere]');
const desk = () => pane.locator('[role=tab][aria-selected=true][data-worktree-tab], [role=tab][aria-selected=true][data-desk-tab]').innerText();
const screen = async () => (await tile('terminal').locator('.xterm-rows').innerText()).replaceAll('\n', '');
const type = async (line) => {
   await tile('terminal').locator('.xterm-screen').click();
   await pane.keyboard.type(line);
   await pane.keyboard.press('Enter');
};
const go = (folder) => type(`cd '${folder}'`);
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane.waitForTimeout(600);
   await work.shot(`terminal-${name}-light`);
   await work.theme('dark');
   await pane.waitForTimeout(500);
   await work.shot(`terminal-${name}-dark`);
   await work.theme('light');
};

before(async () => {
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'terminal', label: 'Terminal' }, { contentType: 'git', label: 'Git' }, { contentType: 'processes', label: 'Processes' }],
      make: async (repository, git) => {
         await mkdir(join(repository, 'inside'));
         await writeFile(join(repository, 'inside', 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'the first project');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   const second = join(work.folder, 'second');
   await mkdir(join(second, 'deep'), { recursive: true });
   await mkdir(join(work.folder, 'loose'));
   const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-C', second, ...args]);
   git('init', '-q', '-b', 'main');
   git('commit', '-q', '--allow-empty', '-m', 'the second project');
});
after(() => work?.end());

test('a terminal in another project says so, and only then', async () => {
   await pane.locator('[data-mode]').getByRole('button', { name: 'Developer', exact: true }).click();
   await until('the three tiles', async () => (await kinds()).length === 3);
   await until('the shell', async () => /checkout/.test(await screen()));
   await type(WINDOWS ? "$kept = 'the same shell'" : "kept='the same shell'");
   await go(join(work.repository, 'inside'));
   await until('the folder inside', async () => /inside/.test(await screen()));
   assert.equal(await notice().count(), 0);
   await go(join(work.folder, 'second', 'deep'));
   await notice().getByText('This terminal is in second').waitFor();
   await shot('notice');
   // A folder of no project and not in git is nobody's desk. VI: Thư mục không thuộc dự án nào và không trong git thì không có bàn nào.
   await go(join(work.folder, 'loose'));
   await notice().waitFor({ state: 'detached' });
   await go(join(work.folder, 'second'));
   await notice().waitFor();
   await go(work.repository);
   await notice().waitFor({ state: 'detached' });
});

test('one press adds the project and takes the running terminal there, with Git and Processes beside it', async () => {
   await go(join(work.folder, 'second', 'deep'));
   await notice().getByRole('button', { name: 'Add second and move there' }).click();
   await until('the desk of the second project', async () => (await desk()) === 'second');
   assert.deepEqual(await kinds(), ['git', 'processes', 'terminal']);
   assert.equal(await notice().count(), 0);
   await tile('git').getByText('the second project').first().waitFor();
   await until('what the terminal printed before', async () => /deep/.test(await screen()));
   await type('echo "still: $kept"');
   await until('the same shell', async () => /still: the same shell/.test(await screen()));
   await shot('moved');
   // The desk it left keeps the others. VI: Bàn cũ còn các ô khác.
   await pane.locator('[data-worktree-tab]', { hasText: 'checkout' }).click();
   await until('the desk it left', async () => (await kinds()).join() === 'git,processes');
   await tile('git').getByText('the first project').first().waitFor();
   await pane.locator('[data-worktree-tab]', { hasText: 'second' }).click();
});

test('the daemon knows its new desk, and it is there after a restart', async () => {
   const kept = join(work.profile, 'terminal-history');
   await until('the terminal kept under its new project', async () => {
      const files = await Promise.all((await readdir(kept)).map(async (name) => JSON.parse(await readFile(join(kept, name), 'utf8'))));
      return files.length === 1 && files[0].worktreeId.endsWith('/second');
   });
   await pane.waitForTimeout(500);
   await work.reopen();
   pane = work.pane;
   await tile('terminal').waitFor();
   assert.equal(await desk(), 'second');
   // Its screen is back, so keys reach the shell. VI: Màn hình đã trở lại nên phím tới được shell.
   await until('what it had printed', async () => /still: the same shell/.test(await screen()));
   await type('echo "after: $kept"');
   await until('the same shell', async () => /after: the same shell/.test(await screen()));
});

test('at a desk that has tiles they stay, and "Stay here" ends the notice', async () => {
   await go(work.repository);
   await notice().getByRole('button', { name: 'Move to Checkout’s desk' }).click();
   await until('the first desk', async () => (await desk()) === 'Checkout' && (await kinds()).join() === 'git,processes,terminal');
   await go(join(work.folder, 'second'));
   await notice().getByRole('button', { name: 'Stay here' }).click();
   assert.equal(await notice().count(), 0);
   assert.equal(await desk(), 'Checkout');
});

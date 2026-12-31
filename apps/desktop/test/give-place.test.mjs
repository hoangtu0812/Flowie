// "Give a task" where no Git project is at hand (DTD-2326): the project is chosen or added in the dialog itself, what was typed and chosen
// stays through a cancelled choice, a refused folder and the question which Flowie project it is, and the task then runs in that project.
// VI: "Giao task" khi chưa có sẵn dự án Git (DTD-2326): dự án được chọn hoặc thêm ngay trong hộp thoại, những gì đã gõ và đã chọn vẫn còn sau khi
// VI: huỷ chọn, sau khi thư mục bị từ chối và sau câu hỏi về dự án Flowie, rồi task chạy trong dự án đó.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, contentSize, openMenu, until } from './wait.mjs';

let work, bin, hold, notes;
const dialog = () => work.pane.locator('[data-give-task]');
const where = () => dialog().locator('[data-give-where]');
const add = () => where().getByRole('button', { name: 'Add a project from this computer…' });
const give = () => dialog().getByRole('button', { name: 'Give', exact: true });
const repos = async () => JSON.parse(await readFile(join(work.profile, 'ai-workspace.json'), 'utf8')).repos;
const open = async () => {
   await openMenu(work.pane, 'Give a task to a flow');
   await work.pane.keyboard.press('Enter');
   await dialog().waitFor();
};
// What the system's own folder window answers next; undefined is Cancel. VI: Cửa sổ chọn thư mục của hệ thống sẽ trả lời gì; undefined là bấm Huỷ.
const folderWindow = (path) => work.app.evaluate(({ dialog }, path) => void (dialog.showOpenDialog = async () => ({ canceled: !path, filePaths: path ? [path] : [] })), path);
const git = (folder, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-C', folder, ...args], { stdio: 'ignore' });
// The question which Flowie project the folder is, over the dialog. VI: Câu hỏi thư mục là dự án Flowie nào, nằm trên hộp thoại.
const skipLink = async (folder) => {
   const link = work.pane.getByRole('dialog').filter({ hasText: 'Link to a Flowie project' });
   await link.getByText(`The folder ${folder} was just added.`).waitFor();
   await work.pane.keyboard.press('Escape');
   await link.waitFor({ state: 'detached' });
};
// Colours and dialogs glide; the picture is taken once they rest. VI: Màu và hộp thoại chuyển dần; chụp khi chúng đã đứng yên.
const shot = async (name, scheme = 'light') => {
   if (!process.env.FLOWIE_SHOTS) return;
   await work.theme(scheme);
   await work.pane.waitForTimeout(600);
   await work.shot(`give-place-${name}-${scheme}`);
   await work.theme('light');
};
const kept = async () => {
   assert.equal(await dialog().getByLabel('Task').inputValue(), 'Cancel an order');
   assert.equal(await dialog().getByRole('radio', { name: /^Short/ }).getAttribute('aria-checked'), 'true');
   assert.equal(await dialog().getByLabel('Access').inputValue(), 'acceptEdits');
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-place-'));
   hold = join(bin, 'hold');
   await writeFile(hold, '');
   // Connected to a Flowie that does not answer: each project added is asked about. VI: Đang kết nối một Flowie không trả lời: mỗi dự án thêm vào đều bị hỏi.
   work = await openWorkspaceApp({
      teamRoom: true,
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_HOLD: hold, FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' }, flowie: { address: 'http://127.0.0.1:9/flowie', workspace: { id: 'w1', name: 'Team one', slug: 'team-one' } } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
      // The only project is a plain folder; the repository is on the disk and not in the app. VI: Dự án duy nhất là một thư mục thường; repository nằm trên đĩa mà chưa có trong app.
      seed: async (profile) => {
         notes = join(profile, '..', 'notes');
         await mkdir(notes);
         const path = notes.replaceAll('\\', '/');
         const file = join(profile, 'ai-workspace.json');
         const state = JSON.parse(await readFile(file, 'utf8'));
         state.repos = [{ id: 'notes', path, displayName: 'notes', badgeColor: '#3b82f6', addedAt: 1, kind: 'folder' }];
         state.session = { activeWorktreeId: `notes::${path}`, tabsByWorktree: {}, activeTabByWorktree: {} };
         await writeFile(file, JSON.stringify(state));
      },
   });
   work.pane.setDefaultTimeout(20_000);
   await contentSize(work.app, work.pane, 1440, 900);
});
after(async () => {
   await rm(hold, { force: true }).catch(() => {});
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('with no Git project the dialog asks for one; a cancelled choice and a folder no flow can run in change nothing', async () => {
   await open();
   await where().getByText('there is none here yet').waitFor();
   assert.equal(await give().isDisabled(), true);
   await dialog().getByLabel('Task').fill('Cancel an order');
   await dialog().getByRole('radio', { name: /^Short/ }).click();
   await dialog().getByLabel('Access').selectOption('acceptEdits');
   await shot('none');
   await shot('none', 'dark');
   await folderWindow();
   await add().click();
   await until('the choice over', () => add().isEnabled());
   assert.equal(await where().getByRole('alert').count(), 0);
   await kept();
   const [plain, empty] = [join(work.folder, 'plain-papers'), join(work.folder, 'just-begun')];
   await Promise.all([mkdir(plain), mkdir(empty)]);
   git(empty, 'init', '-q');
   await folderWindow(empty);
   await add().click();
   await where().getByRole('alert').getByText('just-begun has no commit yet').waitFor();
   await folderWindow(plain);
   await add().click();
   await where().getByRole('alert').getByText('plain-papers is not a Git project').waitFor();
   assert.equal(await give().isDisabled(), true);
   await kept();
   assert.deepEqual((await repos()).map(({ id }) => id), ['notes'], 'what was refused did not become a project');
   await shot('refused');
   await shot('refused', 'dark');
});

test('a project added there is chosen, Escape in the question about its Flowie project keeps the task, and Enter gives it', async () => {
   const { pane } = work;
   await folderWindow(work.repository);
   await add().click();
   await skipLink('checkout');
   await where().waitFor({ state: 'detached' });
   assert.equal(await dialog().getByLabel('Project').evaluate((select) => select.selectedOptions[0].text), 'checkout');
   assert.equal(await dialog().getByRole('radio', { name: /^Own branch/ }).getAttribute('aria-checked'), 'true');
   await kept();
   await until('the task has the keys', () => dialog().getByLabel('Task').evaluate((input) => input === document.activeElement));
   // Its own flows are asked for at once, from a daemon that must know the project already. VI: Quy trình của dự án được hỏi ngay, từ một daemon phải biết dự án rồi.
   await pane.waitForTimeout(500);
   assert.deepEqual(await dialog().getByRole('alert').allInnerTexts(), []);
   await shot('chosen');
   await shot('chosen', 'dark');
   await pane.keyboard.press('Enter');
   await dialog().waitFor({ state: 'detached' });
   const run = await until('the run', async () => (await callDaemon(work.profile, work.app, 'flow.runs')).find(({ task }) => task.title === 'Cancel an order'), 60_000);
   const added = (await repos()).find(({ displayName }) => displayName === 'checkout');
   assert.ok(run.worktreeId.startsWith(`${added.id}::`), run.worktreeId);
   assert.notEqual(run.worktreeId, `${added.id}::${added.path}`, 'in a worktree of its own');
   assert.ok(run.desk.startsWith('notes::'), 'and in the room of the desk it was given at');
   await pane.locator('[data-flow]:visible').getByText('Cancel an order').first().waitFor();
});

test('a desk of a plain folder offers the projects there are and takes none by itself; one made a repository since is taken', async () => {
   // One task at once here, so the next one waits. VI: Ở đây mỗi lúc một task, nên task kế phải chờ.
   const { desk } = (await callDaemon(work.profile, work.app, 'flow.runs')).find(({ task }) => task.title === 'Cancel an order');
   await callDaemon(work.profile, work.app, 'flow.most', desk, 1);
   await open();
   await where().getByText('this desk has none').waitFor();
   // The task before is still at work at this desk, so the next one waits in line. VI: Task trước vẫn đang làm ở bàn này, nên task kế phải xếp hàng.
   const queue = dialog().getByRole('button', { name: 'Queue', exact: true });
   assert.equal(await queue.isDisabled(), true);
   await dialog().getByRole('radio').first().waitFor();
   await shot('choose');
   await shot('choose', 'dark');
   await where().getByRole('button', { name: 'checkout' }).click();
   await until('it can be given', () => queue.isEnabled());
   assert.equal(await dialog().getByLabel('Project').evaluate((select) => select.selectedOptions[0].text), 'checkout');
   await writeFile(join(notes, 'a.txt'), 'a\n');
   git(notes, 'init', '-q');
   git(notes, 'add', '-A');
   git(notes, 'commit', '-qm', 'first');
   await folderWindow(notes);
   await dialog().getByLabel('Project').selectOption({ label: 'Add another project…' });
   await skipLink('notes');
   await until('the folder as a project with Git', async () => (await repos()).find(({ id }) => id === 'notes').kind === 'git');
   await until('it is chosen', async () => (await dialog().getByLabel('Project').evaluate((select) => select.selectedOptions[0].text)) === 'notes');
   assert.equal((await repos()).length, 2, 'no project was added twice');
   await dialog().getByRole('button', { name: 'Cancel' }).click();
});

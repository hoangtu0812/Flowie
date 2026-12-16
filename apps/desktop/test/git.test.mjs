import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { branches, createWorkspace, findRepository, remoteName } from '../dist/git.js';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const server = createServer((request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end(`<title>Flowie ${request.url}</title>`);
});
let home, mine, colleague, roots, app, page, pane;

const git = (folder, ...args) =>
   execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@localhost', ...args], {
      cwd: folder,
      encoding: 'utf8',
      stdio: 'pipe',
   }).trim();
const commit = (folder, name, text = name) => {
   writeFileSync(join(folder, name), text);
   git(folder, 'add', name);
   git(folder, 'commit', '-q', '-m', name);
};
const menuItem = (act) =>
   app.evaluate(({ Menu }, act) => {
      const item = Menu.getApplicationMenu().getMenuItemById('workspace');
      if (act) item.click();
      return item.enabled;
   }, act);
const isOpen = () =>
   app.evaluate(({ BaseWindow }) =>
      BaseWindow.getAllWindows()[0].contentView.children.some(
         (view) => view.getVisible() && view.webContents.getURL().startsWith('file:')
      )
   );
const until = async (what, check) => {
   for (let turn = 0; turn < 100; turn++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   assert.fail(`waited too long for: ${what}`);
};
const answerDialog = (name, value) =>
   app.evaluate(
      ({ dialog }, { name, value }) => {
         dialog[name] = async (_window, options) => {
            global.asked = options;
            return value;
         };
      },
      { name, value }
   );
const workspaces = () => pane.locator('#tree .workspace');
const ready = (part) => pane.locator(`${part}[aria-busy='false']`).waitFor();
// Those buttons are only drawn under the mouse. VI: Các nút này chỉ hiện khi rê chuột tới.
const act = (key) => pane.locator(`[data-key^='${key}:']`).first().click();
const askedFor = () => app.evaluate(() => global.asked);
// The New session form: an agent from its list, a separate branch or not.
// VI: Form New session: chọn agent trong danh sách, có nhánh riêng hay không.
const chooseAgent = async (agent) => {
   await pane.locator('#agent-button').click();
   await pane.locator(`#agent-list [data-agent='${agent}'][aria-disabled='false']`).click();
};
const separate = (on) => pane.locator("#create [name='separate']").setChecked(on);

before(async () => {
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie git ')));
   roots = join(home, 'flowie-workspaces');
   mine = join(home, 'đồ án');
   colleague = join(home, 'colleague');
   await mkdir(mine);
   git(home, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
   git(mine, 'init', '-q', '-b', 'main');
   git(mine, 'remote', 'add', 'origin', join(home, 'origin.git'));
   git(mine, 'config', 'user.name', 'Test');
   git(mine, 'config', 'user.email', 'test@localhost');
   commit(mine, 'first.txt');
   git(mine, 'push', '-q', '-u', 'origin', 'main');
   git(home, 'clone', '-q', 'origin.git', 'colleague');

   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${join(home, 'profile')}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`,
      },
   });
   page = await app.firstWindow();
   await page.waitForFunction(() => document.title.startsWith('Flowie'));
   await app.evaluate(({ app: electron }, path) => electron.setPath('home', path), home);
});

after(async () => {
   // Anything still running is stopped with the app. VI: Mọi thứ còn chạy đều dừng cùng app.
   await app?.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1)).catch(() => {});
   await app?.close().catch(() => {});
   stopDaemon(join(home, 'profile'));
   server.closeAllConnections();
   server.close();
   await rm(home, { recursive: true, force: true, maxRetries: 5 });
});

test('the workspace is there only while signed in', async () => {
   const address = page.url();
   assert.equal(await menuItem(), true);
   await page.goto(`${address}/auth/login`);
   await until('menu off', async () => !(await menuItem()));
   await page.evaluate(() => window.flowieDesktop.openWorkspace('DTD-12'));
   await menuItem(true);
   await new Promise((resolve) => setTimeout(resolve, 500));
   assert.equal(await isOpen(), false);

   // Signing in does not load a new page.
   // VI: Đăng nhập không tải trang mới.
   await page.evaluate((url) => history.pushState({}, '', url), `${address}/team/inbox`);
   await until('menu on', menuItem);
   const opened = app.waitForEvent('window');
   await menuItem(true);
   pane = await opened;
   await until('pane', isOpen);
   await page.evaluate((url) => history.pushState({}, '', url), `${address}/auth/login`);
   await until('pane closed', async () => !(await isOpen()));
   await page.evaluate((url) => history.pushState({}, '', url), `${address}/team/inbox`);
   await until('menu on', menuItem);
   await menuItem(true);
   await until('pane', isOpen);
});

test('a folder that is not a git repository is added only after asking', async () => {
   await mkdir(join(home, 'plain'));
   const add = async (path, response = 1) => {
      await answerDialog('showOpenDialog', { filePaths: path ? [path] : [] });
      await answerDialog('showMessageBox', { response });
      await pane.locator('#projects [data-add-repository]').first().click();
      await ready('#projects');
   };
   await add(join(home, 'plain'));
   assert.match((await askedFor()).message, /không phải repository git/);
   assert.equal(await pane.locator('#no-repositories').isVisible(), true);
   await add();
   assert.equal(await pane.locator('#problem').isVisible(), false);
   await add(join(home, 'plain'), 0);
   assert.deepEqual(await pane.locator('#tree summary').allTextContents(), ['plain']);
   assert.match(await pane.locator('#tree').innerText(), /Not git|Không phải git/);
   await act('forget');
   await pane.locator('#no-repositories').waitFor();

   await mkdir(join(mine, 'sub'));
   await add(join(mine, 'sub'));
   await add(mine);
   assert.deepEqual(await pane.locator('#tree summary').allTextContents(), ['đồ án']);
});

test('a task opens as a new folder and branch only after the person agrees', async () => {
   // The person is in the middle of something, and a colleague has pushed since.
   // VI: Người dùng đang làm dở, và đồng nghiệp vừa push thêm.
   git(mine, 'checkout', '-q', '-b', 'my-work');
   writeFileSync(join(mine, 'first.txt'), 'half done');
   commit(colleague, 'newest.txt');
   git(colleague, 'push', '-q');

   for (const bad of ['../DTD-1', 'DTD-1;id', '-DTD-1', 'DTD 1', '', { a: 1 }, 'dtd-1']) {
      await page.evaluate((task) => window.flowieDesktop.openWorkspace(task), bad);
   }
   await new Promise((resolve) => setTimeout(resolve, 500));
   assert.equal(await pane.locator('#create').isVisible(), false);

   await page.evaluate(() => window.flowieDesktop.openWorkspace('DTD-12'));
   await pane.locator('#create').waitFor();
   const value = (name) => pane.locator(`#create [name='${name}']`).inputValue();
   assert.deepEqual([await value('task'), await value('branch')], ['DTD-12', 'feature/dtd-12']);
   // By default a session runs in the folder as it is. VI: Mặc định phiên chạy thẳng trong thư mục.
   assert.equal(await pane.locator("#create [name='separate']").isChecked(), false);
   assert.equal(await pane.locator("#create [name='base']").getAttribute('placeholder'), 'main');
   assert.deepEqual(existsSync(roots) ? readdirSync(roots) : [], []);

   await chooseAgent('terminal');
   await separate(true);
   await pane.locator("#create [name='branch']").fill('a..b');
   await pane.locator('#create .main').click();
   await pane.locator('#create-problem:visible').waitFor();
   assert.match(await pane.locator('#create-problem').textContent(), /không hợp lệ: a\.\.b/);
   await pane.locator("#create [name='branch']").fill('feature/dtd-12');
   await pane.locator('#create .main').click();
   await workspaces().waitFor();

   const folder = join(roots, 'đồ án', 'DTD-12');
   assert.equal(readFileSync(join(folder, 'newest.txt'), 'utf8'), 'newest.txt');
   assert.equal(git(folder, 'branch', '--show-current'), 'feature/dtd-12');
   assert.equal(git(mine, 'branch', '--show-current'), 'my-work');
   assert.equal(readFileSync(join(mine, 'first.txt'), 'utf8'), 'half done');
   assert.equal(await pane.locator('#create').isVisible(), false);

   // Asking for the same task again shows what is there.
   // VI: Mở lại cùng task thì hiện cái đã có.
   await pane.reload();
   await page.evaluate(() => window.flowieDesktop.openWorkspace('DTD-12'));
   await pane.locator(".workspace[aria-current='true']").waitFor();
   assert.equal(await pane.locator('#create').isVisible(), false);
   // Its terminal ran on in the session daemon while the pane reloaded, and is shown again.
   // VI: Terminal của nó vẫn chạy trong daemon phiên khi pane tải lại, và được hiện lại.
   const kept = pane.locator('.place:not([hidden]) .tab', { hasText: 'Terminal' });
   await kept.waitFor();
   await kept.locator('.icon').click();
   await pane.locator('.place:not([hidden]) .tab').waitFor({ state: 'detached' });
});

test('a session runs in the folder itself, or on a branch that is there or named anew', async () => {
   git(colleague, 'push', '-q', 'origin', 'HEAD:refs/heads/theirs');
   const create = async (fill) => {
      await act('new');
      await chooseAgent('terminal');
      await fill();
      await pane.locator('#create .main').click();
      await pane.locator('#create').waitFor({ state: 'hidden' });
      await ready('#projects');
   };
   const before = await workspaces().count();
   await create(() => separate(false));
   assert.equal(await workspaces().count(), before + 1);
   assert.deepEqual(readdirSync(join(roots, 'đồ án')), ['DTD-12']);

   // A branch on origin is opened as it is there. VI: Nhánh có trên origin được mở đúng như trên đó.
   await create(async () => {
      await separate(true);
      await pane.locator("#create [name='branch']").fill('theirs');
   });
   const theirs = join(roots, 'đồ án', 'theirs');
   assert.equal(git(theirs, 'branch', '--show-current'), 'theirs');
   assert.equal(git(theirs, 'rev-parse', 'HEAD'), git(colleague, 'rev-parse', 'HEAD'));
   await create(async () => {
      await separate(true);
      await pane.locator("#create [name='branch']").fill('feature/thu-nghiem');
   });
   const own = join(roots, 'đồ án', 'thu-nghiem');
   assert.equal(git(own, 'branch', '--show-current'), 'feature/thu-nghiem');
   assert.equal(await workspaces().count(), before + 3);

   // Sessions in a branch folder of their own may take it with them; one in the folder only goes.
   // VI: Phiên trong thư mục nhánh riêng có thể xoá luôn thư mục đó; phiên chạy thẳng thì chỉ bỏ phiên.
   for (const name of ['theirs', 'thu-nghiem']) {
      await answerDialog('showMessageBox', { response: 0 });
      await pane.locator('.workspace', { hasText: name }).locator("[data-key^='remove:']").click();
      await until(`${name} gone`, () => !existsSync(join(roots, 'đồ án', name)));
      await ready('#projects');
   }
   await answerDialog('showMessageBox', { response: 0 });
   await pane
      .locator('.workspace', { hasText: /^\s*đồ án/ })
      .first()
      .locator("[data-key^='remove:']")
      .click();
   await ready('#projects');
   assert.match((await askedFor()).detail, /The folders stay on this computer/);
   assert.equal(await workspaces().count(), before);
   assert.equal(existsSync(mine), true);
   await pane.locator('.card').click();
});

test('changes are read, chosen, committed and pushed in the pane', async () => {
   const folder = join(roots, 'đồ án', 'DTD-12');
   const strange = '<img src=x onerror=window.ran=1>';
   writeFileSync(join(folder, 'first.txt'), `${strange}\nif (admin\u202e) {}`);
   writeFileSync(join(folder, 'báo cáo 12.txt'), 'một\n');
   writeFileSync(join(folder, 'mine only.txt'), 'x');
   const names = () => pane.locator("#changed [data-name='name']").allTextContents();
   const count = (what) => pane.locator(`#${what}`).textContent();

   // The right side opens on Home; Git is one click away. VI: Cột phải mở ở Home; Git cách một cú bấm.
   await pane.locator("[data-side='changes']").click();
   await pane.locator('#reload').click();
   await ready('#changes');
   await until('three files', async () => (await names()).length === 3);
   assert.deepEqual(await names(), ['first.txt', 'báo cáo 12.txt', 'mine only.txt']);

   await pane.locator('#changed li', { hasText: 'first.txt' }).locator('button').click();
   await pane.locator('.line.added').first().waitFor();
   assert.deepEqual(await pane.locator('.line.added code').allTextContents(), [
      `+${strange}`,
      '+if (admin‹U+202E›) {}',
   ]);
   assert.equal(await pane.locator('main img').count(), 0);
   assert.equal(await pane.evaluate(() => window.ran), undefined);
   // No agent runs, so a note has nowhere to go. VI: Không có agent nào chạy nên ghi chú không có chỗ tới.
   await pane.locator('.line.added [data-line]').first().click();
   await pane.locator('.note textarea').fill('x');
   await pane.locator('.note .main').click();
   assert.match(await pane.locator('.note').innerText(), /Chưa có agent nào đang chạy/);
   await pane.locator('.tab .icon').click();
   assert.equal(await pane.locator('.line').count(), 0);

   await pane.locator('#changed li', { hasText: 'mine only' }).locator('input').uncheck();
   assert.equal(await count('chosen'), '2');
   const message = pane.locator("#commit [name='message']");
   await message.fill('DTD-12 báo cáo');
   await pane.locator("#commit [value='commit']").click();
   await until('committed', async () => (await names()).join() === 'mine only.txt');
   assert.equal(await count('unpushed'), '1');
   assert.equal(git(folder, 'log', '-1', '--format=%s'), 'DTD-12 báo cáo');
   assert.match(await pane.locator('#commits').innerText(), /DTD-12 báo cáo/);
   assert.equal(await message.inputValue(), '');
   assert.equal(await pane.locator('#changed li input').isChecked(), false);
   assert.equal(await pane.locator('#commit .main').isEnabled(), false);

   await pane.locator("[data-all='true']").click();
   await until('all changes', async () => (await names()).length === 3);
   assert.deepEqual(await names(), ['báo cáo 12.txt', 'first.txt', 'mine only.txt']);
   assert.equal(await pane.locator('#commit').isVisible(), false);

   const pushed = (subject) =>
      until(
         'pushed',
         async () =>
            (await count('unpushed')) === '0' &&
            git(home, '--git-dir=origin.git', 'log', '-1', '--format=%s', 'feature/dtd-12') ===
               subject
      );
   await pane.locator('#push').click();
   await pushed('DTD-12 báo cáo');
   assert.equal(await pane.locator('#push').isEnabled(), false);

   // Both at once. VI: Làm cả hai cùng lúc.
   await pane.locator("[data-all='false']").click();
   await until('one file', async () => (await names()).length === 1);
   await pane.locator('#choose-all input').check();
   await message.fill('DTD-12 phần còn lại');
   await pane.locator('#commit .main').click();
   await pushed('DTD-12 phần còn lại');

   // This repository is neither on GitHub nor on Azure DevOps.
   // VI: Repository này không nằm trên GitHub hay Azure DevOps.
   await pane.locator('#request').click();
   await pane.locator('#changes-problem:visible').waitFor();
   assert.match(await pane.locator('#changes-problem').textContent(), /GitHub và Azure DevOps/);
   assert.equal(await pane.locator('#pull-request').isVisible(), false);
});

test('files of the workspace are found and read', async () => {
   await pane.locator("[data-side='files']").click();
   await pane.locator('#find-file').fill('CÁO');
   await until('the file', async () => (await pane.locator('#tree-files button').count()) === 1);
   await pane.locator('#tree-files button').click();
   await pane.locator('.line').first().waitFor();
   assert.equal(await pane.locator('.line code').first().textContent(), 'một');
   await pane.locator("[data-side='changes']").click();
});

test('removing a workspace asks first, and commits stay in the branch', async () => {
   const folder = join(roots, 'đồ án', 'DTD-12');
   commit(folder, 'kept.txt');
   writeFileSync(join(folder, 'lost.txt'), 'x');
   const remove = async (response) => {
      await answerDialog('showMessageBox', { response });
      await act('remove');
      await ready('#projects');
   };
   await act('forget');
   await pane.locator('#problem:visible').waitFor();
   await remove(2);
   const { detail, defaultId, cancelId, buttons } = await askedFor();
   assert.match(detail, /^.*DTD-12\n\n1 file chưa commit(.|\n)*1 commit chưa push/);
   assert.deepEqual([defaultId, cancelId, buttons.length], [2, 2, 3]);
   assert.equal(readFileSync(join(folder, 'lost.txt'), 'utf8'), 'x');
   await remove(0);
   await until('folder gone', () => !existsSync(folder));
   assert.equal(git(mine, 'log', '-1', '--format=%s', 'feature/dtd-12'), 'kept.txt');

   await page.evaluate(() => window.flowieDesktop.openWorkspace('DTD-12'));
   await pane.locator('#create').waitFor();
   await chooseAgent('terminal');
   await separate(true);
   await pane.locator('#create .main').click();
   await workspaces().waitFor();
   assert.equal(existsSync(join(folder, 'kept.txt')), true);

   // A folder deleted by hand can still be taken off the list.
   // VI: Thư mục bị xoá bằng tay vẫn bỏ được khỏi danh sách.
   await rm(folder, { recursive: true, maxRetries: 10 });
   await remove(0);
   assert.equal(await workspaces().count(), 0);
   await act('forget');
   await pane.locator('#no-repositories').waitFor();
   assert.equal(existsSync(mine), true);
});

test('strange task codes and branches never reach git or the disk', async () => {
   const before = readdirSync(home).sort().join();
   const create = (name, base, branch, from = 'task') =>
      createWorkspace(roots, mine, { from, name, base, branch });
   for (const task of [
      '..',
      '../../x',
      'DTD-1/../..',
      'DTD-1 ',
      '-1',
      'DTD-1\n',
      '',
      undefined,
      {},
   ]) {
      await assert.rejects(create(task, 'main', 'x'), /task code/, `${task}`);
      if (task !== '-1')
         await assert.rejects(create(task, 'main', 'x', 'name'), /letters/, `${task}`);
   }
   const names = [
      '--upload-pack=touch pwned',
      '-f',
      'a b',
      'a;b',
      '../x',
      'a..b',
      'x.lock',
      '@{-1}',
   ];
   for (const name of [...names, 'main:refs/heads/x', 'a\n', '', undefined]) {
      await assert.rejects(create('DTD-1', name, 'x'), /branch name/, `base ${name}`);
      await assert.rejects(create('DTD-1', 'main', name), /branch name/, `branch ${name}`);
      await assert.rejects(create('', 'main', name, 'branch'), /branch name/, `own ${name}`);
   }
   assert.equal(readdirSync(home).sort().join(), before);
   assert.deepEqual(readdirSync(join(roots, 'đồ án')), []);
   assert.equal(git(mine, 'worktree', 'list').split('\n').length, 1);
});

test('a worktree leads to its repository, and addresses lose their passwords', async () => {
   const other = join(home, 'other');
   git(mine, 'worktree', 'add', '-q', other, 'main');
   assert.equal(await findRepository(other), mine);
   git(mine, 'worktree', 'remove', other);
   for (const [url, name] of [
      ['https://me:p@ss@github.com/bsr/flowie.git', 'github.com/bsr/flowie'],
      ['git@github.com:bsr/flowie.git', 'github.com:bsr/flowie'],
      ['https://bsr@dev.azure.com/bsr/x/_git/y', 'dev.azure.com/bsr/x/_git/y'],
   ]) {
      assert.equal(remoteName(url), name);
   }
});

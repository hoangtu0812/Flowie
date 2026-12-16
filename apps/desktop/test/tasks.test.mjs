import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const STRANGE = '<img src=x onerror=window.ran=1>';
const issue = (identifier, title, project = { id: 'p1', name: 'Flowie' }) => ({
   identifier,
   title,
   status: { name: 'Todo', color: 'red; background-image: url(/stolen)' },
   project,
});
const ALL = [issue('DTD-12', 'Lọc task'), issue('DTD-13', STRANGE), issue('IBP-7', 'Excel', null)];

// Like Flowie: short sign-ins in a cookie only the server reads, renewed with another cookie.
// VI: Giống Flowie: phiên ngắn nằm trong cookie chỉ server đọc được, gia hạn bằng một cookie khác.
let signIn = 1;
let down = false;
const asked = [];
const cookie = (name, value) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax`;
const server = createServer((request, response) => {
   const url = new URL(request.url, 'http://flowie');
   const way = url.pathname.replace('/flowie/api/v1/', '');
   const json = (value, status = 200) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(value));
   };
   if (way === url.pathname) {
      response.setHeader('Set-Cookie', [cookie('access', signIn), cookie('refresh', 'yes')]);
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      return response.end('<html lang="vi"><title>Flowie</title>');
   }
   const cookies = request.headers.cookie ?? '';
   asked.push(`${request.method} ${way}${url.search}`);
   if (down) return json({}, 503);
   if (way === 'auth/refresh') {
      if (!cookies.includes('refresh=yes')) return json({}, 401);
      response.setHeader('Set-Cookie', cookie('access', signIn));
      return json({});
   }
   if (!cookies.includes(`access=${signIn}`)) return json({}, 401);
   const query = url.searchParams.get('query')?.toLowerCase();
   if (way === 'workspaces/me') {
      return json({
         data: ['other', 'team'].map((slug) => ({ workspace: { id: `id-${slug}`, slug } })),
      });
   }
   if (way === 'issues') {
      const found = ALL.filter(({ title }) => !query || title.toLowerCase().includes(query));
      return json({ data: found, meta: { total: query ? found.length : 40 } });
   }
   if (way === 'projects') return json({ data: [{ id: 'p1', name: 'Flowie' }] });
   const found = ALL.find(({ identifier }) => way === `issues/lookup/${identifier}`);
   return found ? json({ data: found }) : json({}, 404);
});
let home, app, page, pane, flowie;

const codes = () => pane.locator('#task-list code').allTextContents();
const until = async (what, check) => {
   for (let turn = 0; turn < 100; turn++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   assert.fail(`waited too long for: ${what}\n${asked.join('\n')}`);
};

before(async () => {
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-tasks-')));
   const git = (folder, ...args) =>
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@localhost', ...args], {
         cwd: folder,
         stdio: 'pipe',
      });
   const repository = join(home, 'app');
   await mkdir(join(home, 'origin'));
   git(join(home, 'origin'), 'init', '-q', '-b', 'main');
   git(join(home, 'origin'), 'commit', '-q', '--allow-empty', '-m', 'first');
   git(home, 'clone', '-q', 'origin', 'app');
   for (const name of ['DTD-12', 'XX-1']) {
      const folder = join(home, 'flowie-workspaces', 'app', name);
      git(repository, 'worktree', 'add', '-q', '-b', name.toLowerCase(), folder);
   }
   const profile = join(home, 'profile');
   await mkdir(profile);
   await writeFile(join(profile, 'repositories.json'), JSON.stringify([repository]));
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   flowie = `http://127.0.0.1:${server.address().port}/flowie`;
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: flowie },
   });
   page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await app.evaluate(({ app: electron }, path) => electron.setPath('home', path), home);
   await page.evaluate(() => history.pushState({}, '', '/flowie/team/inbox'));
   // From here the sign-in of the page is too old. VI: Từ đây phiên của trang đã hết hạn.
   signIn = 2;
   const opened = app.waitForEvent('window');
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   pane = await opened;
   // The Flowie task list is kept for a later integration and opens only when asked.
   // VI: Danh sách task Flowie được giữ cho lần tích hợp sau và chỉ mở khi được gọi.
   await pane.waitForLoadState('domcontentloaded');
   await pane.evaluate(() => document.getElementById('show-tasks').click());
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

test('tasks are read with the sign-in of the app, which is renewed once', async () => {
   await pane.locator('#task-list li').first().waitFor();
   assert.deepEqual(await codes(), ['DTD-12', 'DTD-13', 'IBP-7']);
   assert.equal(asked.filter((way) => way.startsWith('POST')).length, 1);
   assert.ok(
      asked.some((way) => /^GET issues\?workspaceId=id-team&.*scope=assigned/.test(way)),
      asked.join('\n')
   );
   assert.equal(await pane.locator('#task-count').textContent(), '40');
   assert.match(await pane.locator('#more-tasks').innerText(), /3\/40/);
   // Words of other people stay words. VI: Chữ do người khác viết vẫn chỉ là chữ.
   assert.equal(await pane.locator('#task-list .title').nth(1).textContent(), STRANGE);
   assert.equal(await pane.locator('main img').count(), 0);
   assert.ok(!asked.some((way) => way.includes('stolen')));
   // The workspace page itself has no sign-in. VI: Chính trang workspace không có phiên đăng nhập.
   assert.equal(await pane.evaluate(() => document.cookie), '');
   const mine = await app.evaluate(
      async ({ session }) =>
         (await session.fromPartition('persist:workspace').cookies.get({})).length
   );
   assert.equal(mine, 0);
});

test('a workspace carries its task, and the task opens beside it', async () => {
   const cards = pane.locator('#tree .card strong');
   await until('the title', async () =>
      (await cards.allTextContents()).includes('DTD-12 Lọc task')
   );
   assert.ok((await cards.allTextContents()).includes('XX-1'));
   await pane.locator('#task-list li', { hasText: 'DTD-12' }).locator('[data-task]').click();
   // The right side opens on Home; the task's words are under Git. VI: Cột phải mở ở Home; chữ của task nằm ở Git.
   await pane.locator("[data-side='changes']").click();
   await pane.locator("#commit [name='message']").waitFor({ state: 'attached' });
   assert.equal(await pane.locator("#commit [name='message']").inputValue(), 'Lọc task (DTD-12)');
   assert.match(await pane.locator('#task-words').textContent(), /DTD-12 · Todo/);
   // Beside the workspace, in the same window, so the work stays where it is.
   // VI: Cạnh workspace, trong cùng cửa sổ, nên phần việc đang làm vẫn ở nguyên đó.
   const windows = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);
   const before = await windows();
   const [task] = await Promise.all([
      app.waitForEvent('window'),
      pane.locator('#open-task').click(),
   ]);
   await until('the task', () => task.url() === `${flowie}/team/issue/DTD-12`);
   assert.equal(await windows(), before);
   await pane.locator('#task-panel:not([hidden])').waitFor();
   await pane.locator('#task-panel-close').click();
   await pane.locator('#task-panel').waitFor({ state: 'hidden' });
   await pane.locator('#branch', { hasText: /./ }).waitFor();
});

test('searching, choosing a project and jumping find the right ones', async () => {
   await pane.evaluate(() => document.getElementById('show-tasks').click());
   await pane.locator('#find-task').fill('excel');
   await until('one task', async () => (await codes()).join() === 'IBP-7');
   await pane.locator('#find-task').fill('');
   await pane.locator("[data-tasks='project']").click();
   await until('the project', () => asked.some((way) => way.includes('projectId=p1')));
   await pane.locator("[data-tasks='open']").click();
   await until('those with a workspace', async () => (await codes()).join() === 'DTD-12');

   await pane.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+Shift+K');
   const options = pane.locator('#jumps li');
   await pane.locator('#quick input').fill('excel');
   await options.first().waitFor();
   assert.match(await options.first().innerText(), /IBP-7 Excel/);
   await pane.keyboard.press('Enter');
   await pane.locator('#create').waitFor();
   const value = (name) => pane.locator(`#create [name='${name}']`).inputValue();
   assert.deepEqual([await value('task'), await value('branch')], ['IBP-7', 'feature/ibp-7']);
   await pane.locator('#cancel').click();
});

test('a server that does not answer is said, and the rest goes on', async () => {
   down = true;
   await pane.locator("[data-tasks='mine']").click();
   await pane.locator('#tasks-problem:visible').waitFor();
   assert.match(await pane.locator('#tasks-problem').innerText(), /HTTP 503/);
   await pane.locator('.card').first().click();
   await pane.locator('#branch', { hasText: /./ }).waitFor();
});

test('the sidebar sees the workspaces, never their folders, and shows one where it says', async () => {
   const layout = () =>
      app.evaluate(({ BaseWindow }) => {
         const views = BaseWindow.getAllWindows()[0].contentView.children;
         const pane = views.find((view) => view.webContents.getURL().endsWith('workspace.html'));
         return {
            page: views[0].getVisible(),
            pane: pane.getVisible() && Object.values(pane.getBounds()),
         };
      });
   await pane.locator('#close').click();
   await page.evaluate(() => {
      window.trees = [];
      window.flowieDesktop.workspaces.onChange((tree) => window.trees.push(tree));
   });
   const tree = async () => page.evaluate(() => window.trees.at(-1));
   await until('the tree', async () => (await tree())?.repositories?.[0]?.workspaces?.length === 2);
   const { repositories } = await tree();
   assert.equal(repositories[0].name, 'app');
   const [first, second] = repositories[0].workspaces;
   assert.deepEqual([first.task, first.title, first.branch], ['DTD-12', 'Lọc task', 'dtd-12']);
   assert.equal(second.branch, 'xx-1');
   assert.match(first.id, /^[0-9a-f-]{36}$/);
   // No folder, by any spelling. VI: Không có thư mục nào, dù viết kiểu gì.
   const text = JSON.stringify(await page.evaluate(() => window.trees));
   const slash = String.fromCharCode(92);
   for (const spelling of [
      home,
      home.replaceAll(slash, '/'),
      home.replaceAll(slash, slash + slash),
   ]) {
      assert.ok(!text.includes(spelling), spelling);
   }

   // Something the app never gave does nothing. VI: Thứ app chưa từng cấp thì không làm gì.
   const bridge = (call, ...values) =>
      page.evaluate(
         ([call, values]) => window.flowieDesktop.workspaces[call](...values),
         [call, values]
      );
   await bridge('setBounds', { x: 240, y: 8, width: 600, height: 400 });
   for (const id of ['', 'nope', home, { id: first.id }]) await bridge('show', id);
   await until('nothing shown', async () => (await layout()).pane === false);

   // Shown, the workspace covers the whole window with its own navigation, as Orca does; the box the
   // page reports changes nothing.
   // VI: Khi hiện, workspace phủ cả cửa sổ với điều hướng riêng, như Orca; khung trang báo không đổi gì.
   const whole = async () =>
      (
         await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getContentSize())
      ).join();
   const covers = async () => {
      const { page: flowie, pane: box } = await layout();
      return !flowie && box && box.slice(2).join() === (await whole()) && box[0] === 0;
   };
   await bridge('show', first.id);
   await until('the whole window', covers);
   assert.equal(await pane.locator('#projects').isVisible(), true);
   // The open workspace carries its own two actions. VI: Workspace đang mở có sẵn hai thao tác của nó.
   assert.ok(await pane.locator('#folder-here').isVisible());
   assert.ok(await pane.locator('#remove-here').isVisible());
   await until('marked as shown', async () => (await tree()).shown === first.id);
   await bridge('setBounds', null);
   assert.ok(await covers());

   await bridge('hide');
   await until('hidden', async () => (await layout()).pane === false);
   assert.equal((await layout()).page, true);
   assert.equal((await tree()).shown, undefined);
   // Ctrl+J opens it again. VI: Ctrl+J mở lại.
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   await until('the whole window again', covers);

   // + of the sidebar opens the New session form at once. VI: Nút + của sidebar mở ngay form Phiên mới.
   await page.evaluate(() => window.flowieDesktop.openWorkspace());
   await pane.locator('#create[open]').waitFor();
   await pane.locator('#cancel').click();

   // The rail's first button leads to the welcome, not the task table.
   // VI: Nút đầu của rail dẫn về màn chào, không phải bảng task.
   await pane.locator('#rail-home').click();
   await until('welcome', () => pane.locator('#welcome').isVisible());
   assert.equal(await pane.locator('#tasks').isVisible(), false);
   assert.equal(await pane.locator('#welcome-agents .agent-card').count(), 3);

   // The folder comes from the system's picker, here a stand-in for it.
   // VI: Thư mục đến từ hộp chọn của hệ điều hành, ở đây là bản giả của nó.
   const other = join(home, 'other');
   execFileSync('git', ['clone', '-q', join(home, 'origin'), other], { stdio: 'pipe' });
   await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
   }, other);
   await bridge('addFolder');
   await until('two folders', async () => (await tree()).repositories.length === 2);
   assert.deepEqual(
      (await tree()).repositories.map(({ name }) => name),
      ['app', 'other']
   );
});

// Upgrades Flowie Desktop from a released version to this checkout on the same made-up data, and back, to show that nothing is lost where
// each project is one desk (DTD-2398). desktop-installers.yml runs it by hand (`upgrade_from`), one part at a time:
// - `tabs`: the old app, the new one twice, the old one, the new one, while three terminals and a chat that waits for approval go on;
// - `queue`: the update comes while tasks run and wait; the person then stops each task, and the next one must begin;
// - `finish`: the same, but each task ends by itself;
// - `chat`: a person signed in to Chat, which up to 0.59.0 was a page of the web, stays signed in and that page leaves nothing (DTD-2421).
// FLOWIE_OLD_DESKTOP is apps/desktop of a checkout of the released tag, built like this one. Both must carry different version numbers, as
// after a release: the app replaces an idle daemon only when its version is another one.
// VI: Nâng cấp Flowie Desktop từ một bản đã phát hành lên bản checkout này trên cùng dữ liệu giả, rồi quay lại, để chứng minh không mất gì khi mỗi
// VI: dự án là một bàn (DTD-2398). desktop-installers.yml chạy nó bằng tay (`upgrade_from`), từng phần một:
// VI: - `tabs`: app cũ, app mới hai lần, app cũ, app mới, trong lúc ba terminal và một chat chờ duyệt vẫn tiếp tục;
// VI: - `queue`: bản cập nhật tới khi đang có task chạy và task chờ; sau đó người dùng dừng từng task, và task kế phải bắt đầu;
// VI: - `finish`: như trên, nhưng mỗi task tự kết thúc;
// VI: - `chat`: người đang đăng nhập Chat, tới bản 0.59.0 còn là một trang của web, vẫn đăng nhập và trang đó không để lại gì (DTD-2421).
// VI: FLOWIE_OLD_DESKTOP là apps/desktop của bản checkout ở tag đã phát hành, build như bản này. Hai bản phải mang số phiên bản khác nhau, như
// VI: sau khi phát hành: app chỉ thay daemon đang rảnh khi daemon đó mang số phiên bản khác.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { _electron } from '@playwright/test';
import { fakePeople, keptByPages } from '../test/fixtures/fake-people.mjs';
import { freePort } from '../test/free-port.mjs';
import { electronNaming, endApp, letGo, stopApp, stopDaemon } from '../test/stop-daemon.mjs';
import * as here from '../test/wait.mjs';
import { APP, claudeOnPath } from '../test/workspace-app.mjs';

// Before anything is awaited, so that it runs before the runner looks for what was left. VI: Đặt trước mọi await, để chạy trước khi bộ chạy test tìm thứ còn sót.
let app, pane, running, use;
after(() => endApp({ profile, running, server, folder }));
const { callDaemon, daemonInfo, painted, readJson, until } = here;
const PART = process.env.FLOWIE_UPGRADE;
assert.ok(['tabs', 'queue', 'finish', 'chat'].includes(PART), 'FLOWIE_UPGRADE is tabs, queue, finish or chat');
const OLD = process.env.FLOWIE_OLD_DESKTOP;
assert.ok(OLD, 'FLOWIE_OLD_DESKTOP is apps/desktop of the released version');
const versionOf = async (desktop) => (await readJson(join(desktop, 'package.json'))).version;
// The list on the left is not the same in both, so each app is used with the helpers of its own tests.
// VI: Danh sách bên trái của hai bản không giống nhau, nên mỗi app được dùng với helper của chính bộ test của nó.
const APPS = {
   old: { path: OLD, version: await versionOf(OLD), ...(await import(pathToFileURL(join(OLD, 'test', 'wait.mjs')).href)) },
   new: { path: APP, version: await versionOf(APP), ...here },
};
// From 0.59.0 on a project is one desk in the old version too, so its tasks wait in one queue from the start.
// VI: Từ bản 0.59.0, ở bản cũ mỗi dự án cũng đã là một bàn, nên các task của nó chờ trong một hàng ngay từ đầu.
const BY_PROJECT = existsSync(join(OLD, 'src', 'ai-ui', 'upgrade.ts'));
assert.notEqual(APPS.old.version, APPS.new.version, 'the two apps carry different version numbers');

const folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-tools-')));
const [profile, bin, hold] = ['profile', 'bin', 'hold'].map((name) => join(folder, name));
const path = (name) => join(folder, name).replaceAll('\\', '/');
for (const name of ['profile', 'bin', 'checkout', 'lib']) await mkdir(join(folder, name));
const git = (name, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-C', join(folder, name), ...args], { stdio: 'pipe' });
for (const name of ['checkout', 'lib']) {
   git(name, 'init', '-q', '-b', 'main');
   await writeFile(join(folder, name, 'readme.md'), `# ${name}\n`);
   git(name, 'add', '-A');
   git(name, 'commit', '-q', '-m', 'first');
}
for (const name of ['fix-total', 'tidy']) git('checkout', 'worktree', 'add', '-q', '-b', name, join(folder, name));
const [MAIN, FIX, TIDY, LIB] = [`repo::${path('checkout')}`, `repo::${path('fix-total')}`, `repo::${path('tidy')}`, `lib::${path('lib')}`];

const chatId = (number) => `50000000-0000-4000-8000-00000000240${number}`;
const tab = (id, worktreeId, label, more) => ({ id, worktreeId, label, customLabel: null, createdAt: Number(id.slice(1)), ...more });
const chat = (id, worktreeId, number, label) => tab(id, worktreeId, label, { contentType: 'agent-session', chatId: chatId(number), launchAgent: 'claude' });
const terminal = (id, worktreeId) => tab(id, worktreeId, 'Terminal', { contentType: 'terminal' });
const tabs = {
   [MAIN]: [chat('t1', MAIN, 1, 'Plan the week'), terminal('t2', MAIN)],
   [FIX]: [terminal('t3', FIX), chat('t4', FIX, 2, 'Fix the total'), tab('t5', FIX, 'Git', { contentType: 'git' })],
   [TIDY]: [chat('t6', TIDY, 3, 'Tidy up'), terminal('t7', TIDY)],
   [LIB]: [chat('t8', LIB, 4, 'Library notes')],
};
const ALL = Object.values(tabs).flat().map(({ id }) => id);
const PROJECTS = { [MAIN]: ALL.filter((id) => id !== 't8'), [LIB]: ['t8'] };
await writeFile(join(profile, 'ai-workspace.json'), JSON.stringify({
   schemaVersion: 1,
   repos: [['repo', 'checkout', 'Checkout'], ['lib', 'lib', 'Library']].map(([id, name, displayName]) => ({ id, path: path(name), displayName, badgeColor: '#3b82f6', addedAt: 1, kind: 'git' })),
   settings: { workspaceDir: folder, prompt: 'mine' },
   session: { activeWorktreeId: MAIN, tabsByWorktree: tabs, activeTabByWorktree: Object.fromEntries(Object.entries(tabs).map(([id, all]) => [id, all[0].id])) },
}));

const server = createServer((_request, answer) => answer.end('x'));
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const env = {
   ...process.env,
   ...(await claudeOnPath(bin)),
   FAKE_FLOW_HOLD: hold,
   FLOWIE_FLOW_TICK_MS: '1000',
   FLOWIE_DESKTOP_LANG: 'en',
   FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`,
   FLOWIE_BOTS_DIR: join(folder, 'bots'),
   FLOWIE_THEMES_DIR: join(folder, 'themes'),
   FLOWIE_MOBILE_PORT: String(await freePort()),
   FLOWIE_GIT_HOSTING: 'none',
};

async function open(which) {
   use = APPS[which];
   app = await _electron.launch({ args: [use.path, `--user-data-dir=${profile}`], env });
   running = app.process();
   await until('the workspace opens', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   pane.setDefaultTimeout(20_000);
   // A version that tells once what became of the desks does so over everything else. VI: Bản có thông tin một lần về các bàn cũ thì hiện nó đè lên mọi thứ.
   const told = pane.locator('[data-upgraded]');
   await pane.addLocatorHandler(told, () => told.getByRole('button', { name: 'Got it' }).click(), { noWaitAfter: true });
   await pane.locator('[data-tab-row]').first().waitFor();
   await until('the tiles', () => pane.locator('[data-tile]:visible').count());
}
async function quit() {
   // The first button: quit, keep them running. VI: Nút đầu: thoát, phiên vẫn chạy.
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 0));
   const ended = new Promise((done, fail) => {
      const late = setTimeout(() => fail(new Error('the app did not quit within 30 s')), 30_000);
      running.once('exit', () => (clearTimeout(late), done()));
   });
   await app.evaluate(({ app }) => void setTimeout(() => app.quit()));
   await ended;
   letGo(running);
}
const row = (id) => pane.locator(`[data-tab-row="${id}"]`);
const tile = (id) => pane.locator(`[data-tile="${id}"]:visible`);
async function show(id) {
   await row(id).getByRole('button').first().click();
   await tile(id).waitFor();
}
const call = (method, ...args) => callDaemon(profile, app, method, ...args);

if (PART === 'tabs') test(`${APPS.old.version} to this version and back keeps every tab, terminal and chat`, tabsGoOn);
else if (PART === 'chat') test(`who is signed in to Chat in ${APPS.old.version} stays so, and its page of the web leaves nothing`, peopleStaySignedIn);
else test(`tasks that run and wait while ${APPS.old.version} is updated ${PART === 'finish' ? 'go on by themselves' : 'go on as each one is stopped'}`, queueGoesOn);

async function tabsGoOn() {
   const counts = join(folder, 'counts.mjs');
   // Windows refuses the rename while this test reads the file; the next second tells the count then.
   // VI: Windows từ chối đổi tên đúng lúc bài thử đang đọc file; khi đó giây sau sẽ báo số đếm.
   await writeFile(counts, `import { renameSync, writeFileSync } from 'node:fs';
      let n = 0;
      const file = process.argv[2];
      setInterval(() => {
         writeFileSync(file + '.new', JSON.stringify({ pid: process.pid, n: ++n }));
         try { renameSync(file + '.new', file); } catch (error) { if (error.code !== 'EPERM') throw error; }
         process.stdout.write('\\x1b]0;work ' + n + '\\x07');
      }, 1000);`);
   const count = (id) => readJson(join(folder, `${id}.json`));
   const notes = join(folder, 'fix-total', 'notes.md');
   const allow = () => tile('t4').getByRole('button', { name: 'Allow', exact: true });

   await open('old');
   const pids = {};
   for (const [desk, id, place] of [['Checkout', 't2', 'checkout'], ['fix-total', 't3', 'fix-total'], ['tidy', 't7', 'tidy']]) {
      await use.goToDesk(pane, desk);
      await show(id);
      await until(`the shell of ${place}`, async () => (await tile(id).locator('.xterm-rows').innerText()).replaceAll(/\s/g, '').includes(place));
      await tile(id).locator('.xterm-screen').click();
      await pane.keyboard.type(`node "${path('counts.mjs')}" "${path(`${id}.json`)}"`);
      await pane.keyboard.press('Enter');
      pids[id] = (await until(`the terminal of ${place} counts`, () => count(id))).pid;
   }
   await use.goToDesk(pane, 'Library');
   await tile('t8').waitFor();
   await use.goToDesk(pane, 'fix-total');
   await show('t4');
   await call('chat.open', chatId(2), FIX, 'claude', path('fix-total'));
   await call('chat.message', chatId(2), 'please write the notes', []);
   await tile('t4').getByText(/wants to edit notes.md/).first().waitFor();
   const daemon = await daemonInfo(profile);
   assert.equal(daemon.version, APPS.old.version);

   const look = async (stage) => {
      // Something lost shows only once the app has had the time to save its own idea of the session.
      // VI: Thứ bị mất chỉ lộ ra khi app đã kịp lưu cách hiểu của nó về phiên.
      await pane.waitForTimeout(3000);
      const { session } = await readJson(join(profile, 'ai-workspace.json'));
      assert.deepEqual(Object.values(session.tabsByWorktree).flat().map(({ id }) => id).toSorted(), ALL, `${stage}: every tab is there once`);
      for (const id of Object.keys(pids)) {
         const was = await count(id);
         const now = await until(`${stage}: ${id} goes on`, async () => {
            const one = await count(id);
            return one?.n > was.n && one;
         });
         assert.equal(now.pid, pids[id], `${stage}: ${id} is the same process`);
      }
      assert.equal((await daemonInfo(profile)).pid, daemon.pid, `${stage}: the daemon with the work goes on`);
      if (use === APPS.new) await onDesksOfProjects(stage);
      await show('t4');
      await allow().waitFor();
      assert.equal(existsSync(notes), false, `${stage}: the chat still waits`);
      console.log(`ok: ${stage}`);
   };
   await look('old');
   await quit();
   for (const [stage, which] of [['new', 'new'], ['new again', 'new'], ['back to old', 'old'], ['new once more', 'new']]) {
      await open(which);
      await look(stage);
      if (stage === 'new') await branchMenuSaysWhy();
      if (stage !== 'new once more') await quit();
   }
   await allow().click();
   await until('the chat that waited all along writes its file', () => existsSync(notes));
}

// Each tab lies at the desk of its project, and the layout from before is kept. VI: Mỗi tab nằm ở bàn của dự án nó, và bố cục trước đó được giữ lại.
async function onDesksOfProjects(stage) {
   const [layout, before] = await pane.evaluate(() => [localStorage.getItem('flowie.developer'), localStorage.getItem('flowie.developer.before-projects')]);
   assert.ok(before, `${stage}: a copy of the old layout is kept`);
   const { tiles } = JSON.parse(layout);
   for (const [desk, { root }] of Object.entries(tiles)) {
      assert.ok(PROJECTS[desk], `${stage}: ${desk.replace(folder, '')} is the desk of a project`);
      for (const [, id] of JSON.stringify(root).matchAll(/"(t\d)"/g)) assert.ok(PROJECTS[desk].includes(id), `${stage}: ${id} is at the desk of its project`);
   }
   assert.ok(tiles[MAIN], `${stage}: the project has its desk`);
}

// A daemon from before DTD-2402 cannot move a chat to another branch; the menu says so before anything is pressed. A later one can, and
// nothing holds the move back. The menu came with DTD-2402, so a version without it has nothing to check. The source files tell, not the
// page: a menu that is gone by mistake then fails.
// VI: Daemon từ trước DTD-2402 không chuyển được chat sang nhánh khác; menu nói rõ điều đó trước khi bấm gì. Daemon sau đó thì chuyển được, và
// VI: không có gì cản. Menu này có từ DTD-2402, nên bản chưa có thì không có gì để kiểm. Căn cứ vào file nguồn chứ không vào trang: menu lỡ bị
// VI: mất thì bài thử sẽ hỏng.
async function branchMenuSaysWhy() {
   if (!existsSync(join(APP, 'src', 'ai-ui', 'ChatMove.tsx'))) return console.log('SKIPPED: why a chat cannot change branch beside the old daemon. This version has no branch menu yet (DTD-2402).');
   await show('t4');
   await tile('t4').locator('[data-branch-tag]').click();
   const menu = pane.locator('[data-branch-menu]');
   const move = menu.getByRole('button', { name: 'Move', exact: true });
   let why = 'the chat can move';
   if (existsSync(join(OLD, 'src', 'ai-ui', 'ChatMove.tsx'))) {
      // Time for the answer that would hold it back. VI: Đủ thời gian cho câu trả lời có thể cản việc chuyển.
      await pane.waitForTimeout(3000);
      assert.equal(await menu.getByRole('status').count(), 0, 'nothing holds the move back');
      assert.ok(await move.isEnabled(), 'the chat can be moved');
   } else {
      why = await menu.getByRole('status').innerText();
      assert.match(why, /agents or terminals of the previous version still run/);
      assert.ok(await move.isDisabled(), 'nothing can be moved from the menu');
   }
   await pane.keyboard.press('Escape');
   await menu.waitFor({ state: 'detached' });
   console.log(`ok: the branch menu: ${why}`);
}

async function peopleStaySignedIn() {
   if (!existsSync(join(OLD, 'src', 'people.ts')) || existsSync(join(OLD, 'src', 'people-sign-in.ts'))) return console.log(`SKIPPED: ${APPS.old.version} does not show the chat page of the web.`);
   const fake = await fakePeople();
   after(() => fake.close());
   fake.say('group', 'chi', 'Ready when you are');
   // As the web does: its front page leads to the workspace, and its chat page renews the session by itself. VI: Như web: trang đầu dẫn tới workspace, và trang chat tự làm mới phiên.
   fake.site.web = (path, answer, signedIn) =>
      signedIn
         ? answer.setHeader('content-type', 'text/html').end(`<!doctype html><title>Flowie</title><script>${path === '/' ? 'history.replaceState(0, "", "/flowie/w1/inbox")' : 'void fetch("/flowie/api/v1/auth/refresh", { method: "POST" })'}</script>`)
         : answer.writeHead(307, { location: '/flowie/auth/login' }).end();
   const partition = 'persist:flowie-people';
   const refreshed = () => fake.asked.filter((line) => line === 'POST /api/v1/auth/refresh').length;
   const inChat = () => pane.locator('[data-people="open"]').waitFor({ state: 'attached' });

   await open('old');
   await pane.getByRole('button', { name: 'Chat', exact: true }).click();
   await pane.getByLabel('Server', { exact: true }).fill(fake.url);
   await pane.getByRole('button', { name: 'Sign in', exact: true }).click();
   const inPage = (code) => app.evaluate(({ webContents, session }, [name, code]) => webContents.getAllWebContents().find((one) => one.session === session.fromPartition(name))?.executeJavaScript(code, true), [partition, code]);
   await until('the sign-in page', () => inPage('!!document.querySelector("#microsoft")').catch(() => false));
   await inPage('document.querySelector("#microsoft").click()');
   await inChat();
   assert.ok(fake.asked.includes('GET /w1/chat'), 'the old version shows the page of the web');
   await until('the page renewed the session', refreshed);
   assert.deepEqual(await app.evaluate(keptByPages, { partition, url: `${fake.url}/w1/chat`, write: true }), ['localStorage', 'indexedDB', 'caches']);
   await quit();

   // The short cookie has run out by then, so the new app needs the one that works once. VI: Tới lúc đó cookie ngắn hạn đã hết, nên app mới cần tới cookie chỉ dùng được một lần.
   fake.expire();
   fake.asked.length = 0;
   await open('new');
   await until('a socket of its own', () => fake.sockets.size === 1);
   await pane.locator('[data-desk-list]').getByRole('button', { name: /^Chat(,|$)/ }).last().click();
   await inChat();
   await pane.locator('[data-conversation="group"]').getByText('Ready when you are').waitFor();
   assert.equal(refreshed(), 1);
   assert.deepEqual(fake.asked.filter((line) => /auth\/login|\/chat$/.test(line) && !line.includes('/api/')), [], 'no sign-in and no page of the web');
   fake.site.web = undefined;
   assert.deepEqual(await app.evaluate(keptByPages, { partition, url: `${fake.url}/w1/chat` }), [], 'the page left nothing');
   console.log('ok: still signed in, and nothing of the page is left');
   await quit();
}

async function queueGoesOn() {
   const FINISH = PART === 'finish';
   const runs = () => call('flow.runs');
   const titles = (list) => list.map(({ task }) => task.title);
   const live = (list) => list.filter(({ endedAt }) => !endedAt);

   await writeFile(hold, 'held');
   await open('old');
   const [, short] = await call('flow.list', 'en', MAIN);
   let flow = short;
   // One step and no approval, so that a task ends without the person. VI: Một bước và không có bước duyệt, để task kết thúc mà không cần người dùng.
   if (FINISH) flow = { ...flow, name: 'One step', steps: flow.steps.filter(({ kind }) => kind === 'code').slice(0, 1), links: [] };
   // Since 0.60.0 two tasks of a project run at once unless the person chose otherwise; one is what keeps the order plain to see here.
   // VI: Từ 0.60.0 mỗi dự án chạy hai task cùng lúc, trừ khi người dùng chọn khác; ở đây chọn một để nhìn rõ thứ tự.
   if (BY_PROJECT) await call('flow.most', MAIN, 1);
   const began = [];
   for (const [desk, title] of [[MAIN, 'a1'], [FIX, 'b1'], [FIX, 'b2'], [MAIN, 'a2'], [FIX, 'b3'], [MAIN, 'a3']]) {
      const { run } = await call('flow.give', desk, { flow, task: { title }, agent: 'claude', permissionMode: 'acceptEdits' });
      if (run) began.push(title);
   }
   assert.deepEqual(began, BY_PROJECT ? ['a1'] : ['a1', 'b1'], 'one task of each old desk runs, the others wait');
   const WAITING = [...(BY_PROJECT ? ['b1'] : []), 'b2', 'a2', 'b3', 'a3'];
   const daemon = await daemonInfo(profile);

   // The update while tasks run: the new app beside the daemon of the old one, which takes one more task.
   // VI: Cập nhật khi task đang chạy: app mới chạy cùng daemon của app cũ, và daemon đó nhận thêm một task.
   await quit();
   await open('new');
   await show('t4');
   // Beside a daemon of 0.60.0 or later the menu leads to the project's PM instead of this form. VI: Cạnh daemon từ 0.60.0 trở đi, menu dẫn tới PM của dự án chứ không mở biểu mẫu này.
   if ((await call('pm.rooms').catch(() => [])).length) await call('flow.give', MAIN, { flow: short, task: { title: 'n1' }, agent: 'claude', permissionMode: 'acceptEdits' });
   else {
      await use.openMenu(pane, 'Give a task to a flow');
      await pane.keyboard.press('Enter');
      const dialog = pane.locator('[data-give-task]');
      await dialog.waitFor();
      await painted(pane);
      await dialog.getByLabel('Task').fill('n1');
      await dialog.getByRole('radio', { name: /^Short/ }).click();
      await dialog.locator('button[type=submit]').click();
      await dialog.waitFor({ state: 'detached' });
   }
   const queued = async () => titles((await call('flow.rooms')).flatMap(({ queue }) => queue));
   await until('the task given in the new app', async () => [...titles(await runs()), ...(await queued())].includes('n1'));
   assert.equal((await daemonInfo(profile)).pid, daemon.pid, 'the daemon with the tasks goes on');
   const before = await runs();
   console.log(`ok: beside the old daemon. Runs: ${titles(before)}. Waiting: ${await queued()}`);

   // On Windows the system's own key is written seconds after the first start, and without it nothing sealed can be read again. A person's
   // computer has had it since the first day. VI: Trên Windows khoá của hệ thống được ghi vài giây sau lần mở đầu, thiếu nó thì không đọc lại
   // VI: được gì đã niêm. Máy của người dùng đã có khoá này từ ngày đầu.
   if (process.platform === 'win32') await until('the system key is on the disk', async () => /os_crypt/.test(await readFile(join(profile, 'daemon', 'Local State'), 'utf8').catch(() => '')), 60_000);
   // As when the computer goes off. The app first, as it starts another daemon. VI: Như khi máy tắt. App trước, vì nó sẽ mở daemon khác.
   stopApp(running);
   stopDaemon(profile);
   await until('everything of the app ended', () => {
      const { daemons, children } = electronNaming(basename(folder));
      return !daemons.length && !children.length;
   }, 30_000, 500);
   const saved = await readFile(join(profile, 'flow-rooms.json'), 'utf8');
   await open('new');
   const [room, ...others] = await until('the queues are one', async () => {
      const rooms = await call('flow.rooms');
      return rooms.length === 1 && rooms;
   });
   assert.equal((await daemonInfo(profile)).version, APPS.new.version);
   assert.equal(others.length, 0);
   assert.equal(room.desk, MAIN);
   assert.deepEqual(titles(room.queue).filter((title) => title !== 'n1'), WAITING, 'in the order they were given');
   // Time for one to begin by mistake. VI: Đủ thời gian để một task lỡ tự bắt đầu.
   await pane.waitForTimeout(5000);
   assert.deepEqual((await runs()).map(({ id }) => id).toSorted(), before.map(({ id }) => id).toSorted(), 'nothing began by itself');
   if (!BY_PROJECT) assert.equal(await readFile(join(profile, 'flow-rooms.json.before-projects'), 'utf8'), saved, 'the copy of the old queues is the same');
   console.log(`ok: after the restart. Waiting: ${titles(room.queue)}`);

   // The restart cut these off in a step; the person stops them, and lets the queue go on whenever it is held.
   // VI: Lần khởi động lại đã cắt ngang các task này giữa một bước; người dùng dừng chúng, và cho hàng chờ đi tiếp mỗi khi nó bị giữ.
   await rm(hold);
   for (const { id } of live(before)) await call('flow.stop', id);
   let pressed = 0;
   await until('the queue is empty and nothing runs', async () => {
      const [now] = await call('flow.rooms');
      const atWork = live(await runs());
      if (now?.held) {
         pressed += 1;
         await call('flow.next', MAIN);
      } else if (atWork.length) {
         // n1 has steps that ask the person, so it is stopped in `finish` too. VI: n1 có bước hỏi người dùng, nên trong `finish` nó cũng bị dừng.
         for (const { id, task } of atWork) if (!FINISH || task.title === 'n1') await call('flow.stop', id);
      } else return !now?.queue.length;
   }, 180_000, 500);

   const all = await runs();
   const known = new Set(before.map(({ id }) => id));
   const later = all.filter(({ id }) => !known.has(id)).toSorted((one, other) => one.startedAt - other.startedAt);
   assert.deepEqual(titles(later).filter((title) => title !== 'n1'), WAITING, 'they began in the order they were given');
   assert.deepEqual(titles(all).toSorted(), ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'n1'], 'each ran once');
   for (const [index, { startedAt, task }] of later.entries()) if (index) assert.ok(startedAt >= later[index - 1].endedAt, `${task.title} began after the one before it ended`);
   if (FINISH) {
      for (const title of WAITING) {
         const place = title[0] === 'a' ? MAIN : FIX;
         const one = later.find(({ task }) => task.title === title);
         assert.deepEqual([one.state, one.worktreeId], ['done', place], title);
      }
      assert.ok(pressed <= 1, `the queue was held ${pressed} times, and only the two stopped tasks may hold it`);
   }
   console.log(`ok: began after the upgrade: ${titles(later)}. The person let the queue go on ${pressed} time(s).`);
}

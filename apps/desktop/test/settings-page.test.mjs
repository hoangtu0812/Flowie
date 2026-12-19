// Settings as two columns, after Orca's: the left column holds Back to app, the search and the sections in groups,
// with shortcuts to Mobile and Automations; the right one the breadcrumb, the close button and the section. The
// worktree sidebar steps aside meanwhile. Run as on a CI machine: no agent CLI installed, and narrow windows.
// VI: Settings hai cột, theo Orca: cột trái có Back to app, ô tìm và các mục theo nhóm, cùng lối tắt tới Mobile và
// VI: Automations; cột phải có breadcrumb, nút đóng và nội dung mục. Sidebar worktree tạm ẩn trong lúc đó. Chạy như trên
// VI: máy CI: không cài agent CLI nào, và cửa sổ hẹp.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
let FLOWIE, profile, home, app, pane, running;

// The sizes of a CI machine's window and of a narrow one. VI: Kích thước cửa sổ trên máy CI và cửa sổ hẹp.
const SIZES = [
   [944, 648],
   [760, 600],
];
const settings = () => pane.locator('[data-settings]');
const section = (id) => settings().locator(`[data-settings-section="${id}"]`);
const crumb = () => settings().locator('[data-breadcrumb]');
// By place, not by name: the name follows the app's language. VI: Theo vị trí, không theo tên: tên đổi theo ngôn ngữ app.
const search = () => settings().locator('nav[aria-label="Settings"] input');
const sidebar = () => pane.locator('aside:visible');
const openSettings = async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await settings().waitFor();
};
const resize = (width, height) =>
   app.evaluate(({ BaseWindow }, [width, height]) => BaseWindow.getAllWindows()[0].setSize(width, height), [width, height]);
// Nothing of the page sticks out of the window: no sideways scroll, and both columns inside it.
// VI: Không phần nào của trang lòi ra ngoài cửa sổ: không cuộn ngang, và cả hai cột nằm trong cửa sổ.
const fits = () =>
   pane.evaluate(() => {
      const box = document.querySelector('[data-settings]').getBoundingClientRect();
      const page = document.querySelector('[data-settings-page]').getBoundingClientRect();
      return document.documentElement.scrollWidth <= innerWidth && box.right <= innerWidth && page.width > 300;
   });

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   // No agent CLI is found, as on the CI machines. On Windows that takes an empty home and a bare PATH. On macOS the
   // home stays: the login Keychain lives there, and without it the daemon cannot read its key and never starts; the
   // app reads PATH from the login shell there anyway, and the CI machines have no agent CLI. The profile lives in
   // `home`, which goes after the tests.
   // VI: Không tìm thấy agent CLI nào, như trên máy CI. Trên Windows cần home trống và PATH tối giản. Trên macOS giữ nguyên
   // VI: home: Keychain đăng nhập nằm ở đó, thiếu nó daemon không đọc được khoá và không bao giờ khởi động; ở đó app vẫn đọc
   // VI: PATH từ shell đăng nhập, và máy CI không có agent CLI. Profile nằm trong `home`, bị xoá sau các test.
   home = await mkdtemp(join(tmpdir(), 'flowie-settings-'));
   profile = join(home, 'profile');
   const bare =
      process.platform === 'win32'
         ? { PATH: `${process.env.SystemRoot}\\System32`, HOME: home, USERPROFILE: home, LOCALAPPDATA: home }
         : {};
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         ...bare,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: '',
         FLOWIE_CODEX_PATH: '',
         FLOWIE_AGY_PATH: '',
      },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await resize(944, 648);
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   await until('the pane', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   await pane.locator('footer').waitFor();
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
});

// A test that fails inside Settings must not leave it open for the next one. VI: Test hỏng trong Settings không được để nó mở cho test sau.
afterEach(async () => {
   if (await settings().count()) await settings().getByRole('button', { name: 'Close' }).click();
});

after(async () => {
   stopDaemon(profile);
   // On Windows a killed Electron leaves its helpers holding the folder; the tree goes too.
   // VI: Trên Windows, Electron bị kill để lại tiến trình phụ giữ thư mục; dừng cả cây tiến trình.
   if (process.platform === 'win32' && running?.pid && running.exitCode === null) {
      try {
         execFileSync('taskkill', ['/PID', String(running.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {}
   }
   running?.kill('SIGKILL');
   server.closeAllConnections();
   server.close();
   await new Promise((resolve) => setTimeout(resolve, 500));
   await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('Settings opens on General beside a column of sections, and the worktree sidebar steps aside', async () => {
   assert.equal(await sidebar().count(), 1);
   await openSettings();
   assert.equal(await sidebar().count(), 0);
   assert.match((await crumb().innerText()).replace(/\s+/g, ' '), /^Settings General$/);
   await settings().getByRole('heading', { name: 'General', exact: true }).waitFor();
   const updates = settings().locator('[data-updates]');
   await updates.getByText(/^Flowie v\d+\.\d+\.\d+$/).waitFor();
   assert.equal(await updates.getByRole('button', { name: 'Check' }).isDisabled(), true);
   const nav = await settings().locator('[data-settings-section]').allInnerTexts();
   assert.deepEqual(nav, ['General', 'Agents', 'Orchestration', 'Appearance', 'Notifications', 'Usage']);
   for (const group of ['Agents', 'App']) await settings().locator('nav').getByText(group, { exact: true }).first().waitFor();
   assert.equal(await fits(), true);
});

test('each section opens from the column, with its breadcrumb, and keeps what it did before', async () => {
   await openSettings();
   for (const [id, title] of [
      ['agents', 'Agents'],
      ['orchestration', 'Orchestration'],
      ['appearance', 'Appearance'],
      ['notifications', 'Notifications'],
      ['usage', 'Usage'],
      ['general', 'General'],
   ]) {
      await section(id).click();
      await settings().locator(`[data-settings-page="${id}"]`).waitFor();
      assert.match((await crumb().innerText()).replace(/\s+/g, ' '), new RegExp(`^Settings ${title}$`));
      assert.equal(await section(id).getAttribute('aria-current'), 'page');
   }
   // No agent CLI here: every agent is listed as not installed, with how to install it. Elsewhere than Windows the
   // app reads PATH from the login shell, which this test does not control, so only the rows are checked there.
   // VI: Ở đây không có agent CLI: mọi agent được liệt kê là chưa cài, kèm cách cài. Ngoài Windows, app đọc PATH từ shell
   // VI: đăng nhập, thứ test này không kiểm soát, nên ở đó chỉ kiểm tra các dòng có mặt.
   await section('agents').click();
   for (const id of ['claude', 'codex', 'antigravity']) {
      const row = settings().locator(`[data-agent="${id}"]`);
      await row.waitFor();
      if (process.platform === 'win32') await row.getByText('Not installed').waitFor();
   }
   await section('appearance').click();
   await settings().getByText('nord', { exact: true }).waitFor({ timeout: 30_000 });
   await section('notifications').click();
   await settings().getByRole('switch', { name: 'An agent finished' }).waitFor();
});

test('search finds sections by title, description or setting, in Vietnamese or English, without accents', async () => {
   await openSettings();
   const listed = () => settings().locator('[data-settings-section]').allInnerTexts();
   for (const [query, expected] of [
      ['quiet hours', ['Notifications']],
      ['giờ yên lặng', ['Notifications']],
      ['giao dien', ['Appearance']],
      ['worker', ['Orchestration']],
      ['cập nhật', ['General']],
      ['MCP', ['Agents']],
   ]) {
      await search().fill(query);
      assert.deepEqual(await listed(), expected, query);
   }
   await search().fill('nothing like this');
   assert.deepEqual(await listed(), []);
   await settings().getByText('No settings match.').waitFor();

   // Picking a result opens it and clears the search; Enter opens the first one.
   // VI: Chọn một kết quả thì mở mục đó và xoá ô tìm; Enter mở kết quả đầu.
   await search().fill('quiet');
   await section('notifications').click();
   await settings().locator('[data-settings-page="notifications"]').waitFor();
   assert.equal(await search().inputValue(), '');
   assert.equal((await listed()).length, 6);
   await search().fill('theme');
   await search().press('Enter');
   await settings().locator('[data-settings-page="appearance"]').waitFor();
   assert.match((await crumb().innerText()).replace(/\s+/g, ' '), /^Settings Appearance$/);
});

test('Back to app and the close button go back to the workspace; Mobile and Automations open their pages', async () => {
   await openSettings();
   await settings().getByRole('button', { name: 'Back to app' }).click();
   await settings().waitFor({ state: 'detached' });
   assert.equal(await sidebar().count(), 1);
   await openSettings();
   await settings().getByRole('button', { name: 'Close' }).click();
   await settings().waitFor({ state: 'detached' });
   assert.equal(await sidebar().count(), 1);

   await openSettings();
   await settings().getByRole('button', { name: 'Mobile', exact: true }).click();
   await settings().waitFor({ state: 'detached' });
   await pane.locator('[data-title-bar]').getByText('Mobile', { exact: true }).waitFor();
   await openSettings();
   await settings().getByRole('button', { name: 'Automations', exact: true }).click();
   await settings().waitFor({ state: 'detached' });
   await pane.locator('[data-title-bar]').getByText('Automations', { exact: true }).waitFor();
});

const railAndToggle = async () => {
   // Activity and Workspaces on the rail. VI: Activity và Workspaces trên thanh dọc.
   await openSettings();
   await pane.locator('[data-rail]').getByRole('button', { name: 'Activity' }).click();
   await settings().waitFor({ state: 'detached' });
   await pane.locator('[data-activity]').waitFor();
   await openSettings();
   await pane.locator('[data-rail]').getByRole('button', { name: 'Workspaces' }).click();
   await settings().waitFor({ state: 'detached' });
   await pane.getByRole('button', { name: 'Search bots' }).waitFor();

   // Ctrl+B and the title bar's toggle show the sidebar from Settings instead of hiding it out of sight.
   // VI: Ctrl+B và nút trên thanh tiêu đề hiện sidebar từ Settings thay vì ẩn nó mà không thấy.
   for (const toggle of [
      () => pane.keyboard.press('Control+b'),
      () => pane.getByRole('button', { name: 'Toggle sidebar (Ctrl+B)' }).click(),
   ]) {
      await openSettings();
      await toggle();
      await settings().waitFor({ state: 'detached' });
      assert.equal(await sidebar().count(), 1);
   }

   // A bot search typed in the sidebar is still there after Settings, and closing gives the focus back to the gear.
   // VI: Ô tìm bot đã gõ trong sidebar vẫn còn sau Settings, và đóng Settings trả focus về nút bánh răng.
   await pane.getByRole('button', { name: 'Search bots' }).click();
   await pane.getByRole('textbox', { name: 'Search bots' }).fill('nunu');
   await openSettings();
   await settings().getByRole('button', { name: 'Close' }).click();
   assert.equal(await pane.getByRole('textbox', { name: 'Search bots' }).inputValue(), 'nunu');
   assert.equal(await pane.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Settings menu');
   await pane.getByRole('textbox', { name: 'Search bots' }).press('Escape');
};
for (const [width, height] of SIZES) {
   test(`the rail and the sidebar toggle leave Settings for what they show; the sidebar keeps what was typed in it (${width}×${height})`, async () => {
      await resize(width, height);
      await railAndToggle();
   });
}

const labelsFind = async () => {
   const plain = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
   // The labels a person reads on the section shown: names, headings and the names of switches, lists and fields.
   // Theme names and the version are data, not labels. VI: Các nhãn người dùng đọc trong mục đang hiện: tên, tiêu đề và
   // VI: tên của công tắc, danh sách, ô nhập. Tên theme và số phiên bản là dữ liệu, không phải nhãn.
   const labels = () =>
      pane.evaluate(() => {
         const page = document.querySelector('[data-settings-page]');
         const named = [...page.querySelectorAll('[role="switch"][aria-label], select[aria-label], input[aria-label]')];
         const shown = [...page.querySelectorAll('b, h2')].filter((one) => !one.closest('[data-theme-row], [data-updates]'));
         return [...new Set([...shown.map((one) => one.innerText.trim()), ...named.map((one) => one.getAttribute('aria-label'))])].filter(Boolean);
      });
   const language = (lang) =>
      app.evaluate(({ webContents }, lang) => {
         const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
         view.send('app:theme', { scheme: 'dark', lang });
      }, lang);
   try {
      for (const lang of ['en', 'vi']) {
         await language(lang);
         await openSettings();
         for (const id of ['general', 'agents', 'orchestration', 'appearance', 'notifications', 'usage']) {
            await section(id).click();
            await settings().locator(`[data-settings-page="${id}"]`).waitFor();
            if (id === 'appearance') await settings().locator('[data-theme-default]').waitFor();
            const found = await labels();
            assert.ok(found.length, `${lang} ${id} shows labels`);
            for (const label of found) {
               for (const query of new Set([label, plain(label)])) {
                  await search().fill(query);
                  assert.ok(await section(id).count(), `${lang}: "${query}" finds ${id}`);
               }
            }
            await search().fill('');
         }
         await settings().getByRole('button', { name: lang === 'en' ? 'Close' : 'Đóng' }).click();
      }
   } finally {
      await language('en');
   }
   // The labels the review tried by name. VI: Các nhãn bản review đã thử theo tên.
   await openSettings();
   for (const [query, id] of [
      ['Lượt bị lỗi', 'notifications'],
      ['A turn failed', 'notifications'],
      ['Tự đóng worker đã xong', 'orchestration'],
      ['Let agents coordinate workers', 'orchestration'],
      ['Show usage in the status bar', 'usage'],
      ['luot bi loi', 'notifications'],
   ]) {
      await search().fill(query);
      assert.ok(await section(id).count(), `"${query}" finds ${id}`);
   }
};
for (const [width, height] of SIZES) {
   test(`every label a section shows finds that section, in English and in Vietnamese, with or without accents (${width}×${height})`, async () => {
      await resize(width, height);
      await labelsFind();
   });
}

test('in a 760×600 window both columns stay on screen and every section can be reached', async () => {
   await resize(760, 600);
   await until('the pane narrows', () => pane.evaluate(() => innerWidth <= 760));
   await openSettings();
   assert.equal(await fits(), true);
   for (const id of ['general', 'agents', 'orchestration', 'appearance', 'notifications', 'usage']) {
      await section(id).click();
      await settings().locator(`[data-settings-page="${id}"]`).waitFor();
      assert.equal(await fits(), true, id);
   }
   assert.equal(await settings().getByRole('button', { name: 'Close' }).isVisible(), true);
   await resize(944, 648);
});

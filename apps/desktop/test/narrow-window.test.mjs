// A narrow AI Workspace window (DTD-1970), as over Remote Desktop from a phone: the middle keeps the whole width, and
// the sidebar and the right sidebar open over it, one at a time.
// VI: Cửa sổ AI Workspace hẹp (DTD-1970), như khi mở qua Remote Desktop từ điện thoại: vùng giữa giữ trọn bề rộng, còn
// VI: sidebar và sidebar phải mở nổi trên nó, mỗi lúc một cái.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { flowieServer } from './flowie-server.mjs';
import { endApp } from './stop-daemon.mjs';
import { callDaemon, goToDesk, openRight, painted, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const SHOTS = process.env.FLOWIE_NARROW_SHOTS;
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
let home, profile, app, pane, running;

// Set again until it holds: macOS gives a window its earlier size back when it is shown just after the call.
// VI: Đặt lại tới khi giữ được: macOS trả cửa sổ về cỡ cũ nếu cửa sổ hiện ra ngay sau lời gọi.
const size = (width) =>
   until(`about ${width} px`, async () => {
      if (await pane.evaluate((width) => Math.abs(innerWidth - width) < 40, width)) return true;
      await app.evaluate(({ BaseWindow }, width) => BaseWindow.getAllWindows()[0].setSize(width, 800), width);
   });
const middle = () => pane.locator('main').evaluate((node) => node.getBoundingClientRect().width);
const drawer = () => pane.locator('[data-drawer]');
const right = () => pane.locator('[data-right-sidebar]');
const shot = async (name) => SHOTS && pane.screenshot({ path: join(SHOTS, `${name}.png`) });

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-narrow-')));
   profile = join(home, 'profile');
   const repo = join(home, 'acme-web');
   for (const dir of [profile, repo]) await mkdir(dir, { recursive: true });
   git(repo, 'init', '-q', '-b', 'main');
   git(repo, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'first');
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({ schemaVersion: 1, repos: [{ id: 'acme', path: repo.replaceAll('\\', '/'), displayName: 'acme-web', badgeColor: '#3b82f6', addedAt: 1, kind: 'git' }] })
   );
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: { ...process.env, FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`, FLOWIE_DESKTOP_LANG: 'en', FLOWIE_BOTS_DIR: join(home, 'bots'), FLOWIE_CLAUDE_PATH: join(APP, 'test', 'fixtures', 'fake-claude.mjs'), FAKE_CLAUDE_LOG: join(home, 'fake.log') },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await size(560);
   await app.evaluate(({ webContents }) => {
      webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:theme', { scheme: 'light', lang: 'en' });
   });
});

after(() => endApp({ profile, running, server, folder: home }));

test('a narrow window keeps the middle whole and closes the list once a worktree is picked', async () => {
   // The window hears keys once it has drawn its bar. VI: Cửa sổ nghe phím khi đã vẽ thanh trên.
   await pane.locator('[data-title-bar]').waitFor();
   await painted(pane);
   await pane.keyboard.press('Control+b');
   await drawer().getByText('acme-web', { exact: true }).last().waitFor();
   assert.ok((await middle()) > 480, `the middle is ${await middle()} px`);
   await shot('sidebar');
   await goToDesk(pane, 'acme-web');
   await until('the drawer closed', async () => (await drawer().count()) === 0);
});

test('the right column floats, and opening one side closes the other', async () => {
   await pane.keyboard.press('Control+l');
   await right().waitFor();
   assert.equal(await right().getAttribute('data-right-sidebar'), 'floating');
   assert.ok((await middle()) > 480);
   await shot('right');
   await pane.keyboard.press('Control+b');
   await drawer().waitFor();
   await until('one at a time', async () => (await right().count()) === 0);
   // A press beside the drawer closes it. VI: Bấm ra ngoài ngăn kéo thì nó đóng.
   await pane.mouse.click(500, 400);
   await until('the drawer closed', async () => (await drawer().count()) === 0);
});

test('in a wide window again, the list stands beside the middle', async () => {
   await size(1280);
   if (!(await pane.locator('[data-desk-list]').count())) await pane.keyboard.press('Control+b');
   // The layout follows a moment after the size. VI: Bố cục đổi theo ngay sau khi kích thước đổi.
   await until('the list beside the middle', async () => (await pane.locator('main').evaluate((node) => node.getBoundingClientRect().left)) > 260);
   assert.equal(await drawer().count(), 0);
});

// On a page over the desks no tab is chosen, and the name of the open desk was cut to two letters (DTD-2276).
// VI: Ở trang phủ lên các bàn thì không tab nào được chọn, và tên của bàn đang mở từng bị cắt còn hai chữ (DTD-2276).
test('beside the pinned list at 760 px, the open desk can be read on a page too', async () => {
   await goToDesk(pane, 'acme-web');
   await pane.locator('[data-desk-list]').getByRole('button', { name: 'Automations' }).click();
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(760, 800));
   await until('760 px, the list still beside the page', async () => (await pane.evaluate(() => innerWidth)) === 760 && (await pane.locator('main').evaluate((node) => node.getBoundingClientRect().left)) > 260);
   await until('the tab of the open desk, whole', () =>
      pane.locator('[data-worktree-tab]').evaluate((tab) => {
         const [strip, box] = [tab.parentElement.getBoundingClientRect(), tab.getBoundingClientRect()];
         return box.left >= strip.left - 1 && box.right <= strip.right + 1;
      })
   );
   await shot('page');
   await size(1280);
});

test('a window with no room for the pinned right column closes it, so it covers the tiles only once asked for', async () => {
   await goToDesk(pane, 'acme-web');
   await openRight(pane);
   await until('beside the middle', async () => (await right().getAttribute('data-right-sidebar')) === 'inline');
   await size(944);
   await until('closed', async () => (await right().count()) === 0);
   await pane.keyboard.press('Control+l');
   await until('over the middle', async () => (await right().getAttribute('data-right-sidebar')) === 'floating');
   await pane.keyboard.press('Control+l');
   await size(1280);
   await until('beside the middle again', async () => (await right().count()) === 1 && (await right().getAttribute('data-right-sidebar')) === 'inline');
});

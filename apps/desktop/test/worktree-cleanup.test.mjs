// "Clean up merged worktrees" in the app (DTD-1792): the sidebar marks only merged worktrees with nothing to
// lose, the project menu opens a confirmation that lists them, and confirming deletes exactly those.
// FLOWIE_SHOTS=<folder> saves screenshots of the sidebar and the confirmation there.
// VI: "Dọn các worktree đã merge" trong app (DTD-1792): sidebar chỉ đánh dấu worktree đã merge không có gì để mất, menu
// VI: dự án mở hộp xác nhận liệt kê chúng, và xác nhận thì xoá đúng những worktree đó. FLOWIE_SHOTS=<thư mục> lưu ảnh
// VI: sidebar và hộp xác nhận vào đó.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { openBranches, projectMenu, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
const shots = process.env.FLOWIE_SHOTS;
let home, profile, running;

after(() => endApp({ profile, running, server, folder: home }));

test('the sidebar marks merged worktrees and "Clean up merged worktrees" deletes only what it listed', async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-cleanup-')));
   const origin = join(home, 'origin.git');
   const seed = join(home, 'seed');
   const repository = join(home, 'acme-web');
   git(home, 'init', '-q', '--bare', '-b', 'main', origin);
   git(home, 'init', '-q', '-b', 'main', seed);
   git(seed, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'first');
   git(seed, 'push', '-q', origin, 'main');
   git(home, 'clone', '-q', origin, repository);
   git(repository, 'config', 'user.name', 'T');
   git(repository, 'config', 'user.email', 't@e.com');
   const workspaces = join(home, 'workspaces');
   const meta = {};
   for (const name of ['dtd-1790-done', 'dtd-1791-done', 'dtd-1792-wip']) {
      const folder = join(workspaces, name);
      git(repository, 'worktree', 'add', '-q', '-b', name, folder, 'origin/main');
      git(folder, 'commit', '-q', '--allow-empty', '-m', name);
      if (name.endsWith('-done')) git(repository, 'merge', '-q', '--no-ff', '-m', `Merge ${name}`, name);
      // The mark Flowie writes into git's record when it makes a worktree. VI: Dấu Flowie ghi vào bản ghi của git khi tạo worktree.
      const flowieMark = `mark-${name}`;
      await writeFile(join(git(folder, 'rev-parse', '--absolute-git-dir'), 'flowie-mark'), flowieMark);
      meta[`acme::${folder.replaceAll('\\', '/')}`] = { flowieCreatedAt: 1, createdAt: 1, flowieMark };
   }
   git(repository, 'push', '-q', 'origin', 'main');
   const pulls = join(home, 'gh.json');
   await writeFile(
      pulls,
      JSON.stringify({
         created: [{ number: 468, head: 'dtd-1790-done', title: 'test(DTD-1790): guard and session tests', state: 'MERGED' }],
      })
   );
   profile = join(home, 'profile');
   await mkdir(profile);
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({
         schemaVersion: 1,
         repos: [{ id: 'acme', path: repository.replaceAll('\\', '/'), displayName: 'acme-web', badgeColor: '#3b82f6', addedAt: 1, kind: 'git' }],
         worktreeMeta: meta,
         settings: { workspaceDir: workspaces },
      })
   );

   const app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`,
         // One merged pull request on GitHub, for the mark's "Reviews" popover. VI: Một pull request đã merge trên GitHub, cho popover "Reviews".
         FLOWIE_GIT_HOSTING: 'github',
         FLOWIE_GH_PATH: join(APP, 'test', 'fixtures', 'fake-gh.mjs'),
         FAKE_GH_STATE: pulls,
      },
   });
   running = app.process();
   await until('the pane', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   const pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });

   const card = (name) => pane.locator('[data-branch-row]').filter({ hasText: name });
   await openBranches(pane, 'acme-web');
   await card('dtd-1790-done').locator('[data-card-merged]').waitFor();
   await card('dtd-1791-done').locator('[data-card-merged]').waitFor();
   assert.equal(await card('dtd-1792-wip').locator('[data-card-merged]').count(), 0);
   assert.equal(await card('main').locator('[data-card-merged]').count(), 0);
   if (shots) await pane.locator('aside').first().screenshot({ path: join(shots, 'dtd-1792-sidebar-after.png') });

   // The mark opens "Reviews": the merged pull request with its link, or a note when there is none.
   // VI: Dấu mở "Reviews": pull request đã merge kèm link, hoặc ghi chú khi không có.
   await card('dtd-1790-done').locator('[data-card-merged]').click();
   const merged = pane.locator('[data-merged-pr="468"]');
   await merged.waitFor();
   assert.match(await merged.textContent(), /test\(DTD-1790\): guard and session tests.*PR #468 · acme\/web/);
   if (shots) await pane.screenshot({ path: join(shots, 'dtd-1792-reviews-popover.png') });
   await pane.getByRole('button', { name: 'Pull request actions' }).click();
   await pane.getByRole('button', { name: 'Copy link' }).waitFor();
   if (shots) await pane.screenshot({ path: join(shots, 'dtd-1792-reviews-menu.png') });
   await pane.keyboard.press('Escape');
   await pane.keyboard.press('Escape');
   await card('dtd-1791-done').locator('[data-card-merged]').click();
   await until('the first dialog gone', async () => (await pane.locator('.leaving').count()) === 0);
   await pane.getByText('no pull request was found').waitFor();
   await pane.keyboard.press('Escape');
   await pane.keyboard.press('Escape');
   await pane.locator('[data-branches-of]').waitFor({ state: 'detached' });

   await projectMenu(pane, 'acme-web');
   await pane.getByRole('button', { name: /^Tidy merged branches/ }).click();
   const list = pane.locator('[data-clean-list] li:not([data-kept])');
   await until('the listed worktrees', async () => (await list.count()) === 2);
   assert.deepEqual((await list.allTextContents()).sort(), ['dtd-1790-doneMerged in #468 · 0 chats', 'dtd-1791-done0 chats']);
   // What stays is listed too, with the reason. VI: Nhánh được giữ cũng có trong danh sách, kèm lý do.
   const kept = pane.locator('[data-clean-list] [data-kept]');
   assert.deepEqual(await kept.allTextContents(), ['dtd-1792-wipKept: not seen as merged']);
   if (shots) await pane.screenshot({ path: join(shots, 'dtd-1792-confirm.png') });

   // A slow fetch holds the first check, so Cancel comes before git: nothing goes. VI: Fetch chậm giữ lần kiểm tra đầu, nên Huỷ đến trước git: không gì bị xoá.
   git(repository, 'config', 'remote.origin.uploadpack', 'sleep 3; git-upload-pack');
   await pane.getByRole('button', { name: 'Delete 2 branches' }).click();
   await pane.locator('[data-clean-step]').getByText('Checking 1/2…').waitFor();
   if (shots) await pane.screenshot({ path: join(shots, 'dtd-1801-progress.png') });
   await pane.getByRole('button', { name: 'Cancel', exact: true }).click();
   await pane.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 });
   git(repository, 'config', '--unset', 'remote.origin.uploadpack');
   await writeFile(join(workspaces, 'dtd-1792-wip', 'note.txt'), 'not committed\n');
   assert.ok(existsSync(join(workspaces, 'dtd-1790-done')) && existsSync(join(workspaces, 'dtd-1791-done')));

   await projectMenu(pane, 'acme-web');
   await pane.getByRole('button', { name: /^Tidy merged branches/ }).click();
   await until('both are still listed', async () => (await list.count()) === 2);
   await until('why the third stays', async () => (await kept.textContent()) === 'dtd-1792-wipKept: 1 file not committed');
   await pane.evaluate(() => {
      window.cleanSteps = new Set();
      new MutationObserver(() => {
         const step = document.querySelector('[data-clean-step]')?.textContent;
         if (step) window.cleanSteps.add(step);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
   });
   await pane.getByRole('button', { name: 'Delete 2 branches' }).click();
   // Each worktree is checked twice in full and scanned for holders before git removes it, which takes
   // longer on a loaded machine. VI: Mỗi worktree được kiểm tra đầy đủ hai lần và quét thứ đang giữ trước khi git xoá,
   // VI: việc này lâu hơn trên máy đang tải.
   await until('the merged worktrees gone', () => !existsSync(join(workspaces, 'dtd-1790-done')) && !existsSync(join(workspaces, 'dtd-1791-done')), 120_000);
   await pane.locator('[data-clean-list]').waitFor({ state: 'detached' });
   await openBranches(pane, 'acme-web');
   await until('they left the list', async () => (await card('-done').count()) === 0);
   assert.deepEqual(await pane.evaluate(() => [...window.cleanSteps]), ['Checking 1/2…', 'Deleting 1/2…', 'Checking 2/2…', 'Deleting 2/2…']);
   assert.equal(existsSync(join(workspaces, 'dtd-1790-done')), false);
   assert.equal(existsSync(join(workspaces, 'dtd-1791-done')), false);
   assert.ok(existsSync(join(workspaces, 'dtd-1792-wip')));
   await card('dtd-1792-wip').waitFor();
   assert.match(git(origin, 'branch', '--list'), /main/);
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
});

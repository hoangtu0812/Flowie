// Opens the real app on a small git repository, for the tests of its tabs and panels. `make(repository, git)` fills the
// repository; `tabs` are the tabs open at the start, the first one in front.
// VI: Mở app thật trên một repository git nhỏ, cho test của tab và panel. `make(repository, git)` tạo nội dung repository;
// VI: `tabs` là các tab mở sẵn, tab đầu ở phía trước.
// `seed(profile, worktreeId)` writes more of the profile first. VI: `seed(profile, worktreeId)` ghi thêm vào profile trước khi mở.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { freePort } from './free-port.mjs';
import { endApp } from './stop-daemon.mjs';
import { until } from './wait.mjs';

export const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);

// Goes to Developer mode or to Workspace, by the shortcut both have. VI: Sang Developer mode hoặc Workspace, bằng phím tắt có ở cả hai.
export async function setMode(pane, name) {
   const developer = name === 'Developer';
   if ((await pane.locator('[data-dev-bar]').count()) === Number(developer)) return;
   await pane.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Shift+D`);
   await pane.locator('[data-dev-bar]').waitFor({ state: developer ? 'attached' : 'detached' });
}

export async function openWorkspaceApp({ make, tabs = [], env = {}, settings = {}, seed }) {
   const folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-tools-')));
   const repository = join(folder, 'checkout');
   const profile = join(folder, 'profile');
   await Promise.all([repository, profile].map((dir) => mkdir(dir, { recursive: true })));
   const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-C', repository, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
   git('init', '-q', '-b', 'main');
   for (const [name, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', name, value);
   await make(repository, git);
   const path = repository.replaceAll('\\', '/');
   const worktreeId = `repo::${path}`;
   const opened = tabs.map((tab, index) => ({ id: `tab-${index}`, groupId: 'group', worktreeId, customLabel: null, createdAt: 1, label: tab.path?.split('/').pop() ?? 'Tab', ...tab }));
   await writeFile(join(profile, 'ai-workspace.json'), JSON.stringify({
      schemaVersion: 1,
      repos: [{ id: 'repo', path, displayName: 'Checkout', badgeColor: '#3b82f6', addedAt: 1, kind: 'git' }],
      settings: { workspaceDir: folder, ...settings },
      session: {
         activeWorktreeId: worktreeId,
         tabsByWorktree: { [worktreeId]: opened },
         groupsByWorktree: { [worktreeId]: [{ id: 'group', worktreeId, activeTabId: opened[0]?.id ?? null, tabOrder: opened.map(({ id }) => id) }] },
         layoutByWorktree: { [worktreeId]: { type: 'leaf', id: 'group' } },
         activeGroupIdByWorktree: { [worktreeId]: 'group' },
      },
   }));
   await seed?.(profile, worktreeId);
   const server = createServer((_request, answer) => answer.setHeader('content-type', 'text/html').end('<title>Dev server</title><h1>Hello from the dev server</h1>'));
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   const port = server.address().port;
   const launch = async () => _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_LANG: 'en',
         FLOWIE_DESKTOP_URL: `http://127.0.0.1:${port}/flowie`,
         FLOWIE_BOTS_DIR: join(folder, 'bots'),
         FLOWIE_THEMES_DIR: join(folder, 'themes'),
         FLOWIE_MOBILE_PORT: String(await freePort()),
         FLOWIE_GIT_HOSTING: 'none',
         ...env,
      },
   });
   const found = async (app) => {
      await until('the workspace opens', () => app.windows().some((window) => window.url().endsWith('ai.html')));
      const pane = app.windows().find((window) => window.url().endsWith('ai.html'));
      await pane.locator('[data-title-bar]').waitFor();
      return pane;
   };
   const app = await launch();
   const pane = await found(app);
   const theme = (scheme) =>
      work.app.evaluate(({ webContents }, scheme) => {
         webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:theme', { scheme, lang: 'en' });
      }, scheme);
   const shots = process.env.FLOWIE_SHOTS;
   const work = {
      app, pane, repository, profile, folder, worktreeId, port, git, theme,
      tab: (name) => work.pane.locator('[data-tab-kind]', { hasText: name }),
      shot: async (name) => shots && (await work.pane.screenshot({ path: join(shots, `${name}.png`) })),
      // Quits and opens the app again; the daemon keeps its sessions. VI: Thoát rồi mở lại app; daemon giữ các phiên.
      reopen: async (between) => {
         // The first button: quit, keep them running. VI: Nút đầu: thoát, phiên vẫn chạy.
         await work.app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 0));
         // The app ends itself after 15 s at most; one still there is said, not waited for until the whole run is cut.
         // VI: App tự kết thúc sau tối đa 15 giây; còn đó thì báo ra, không chờ tới khi cả lượt chạy bị cắt.
         const ended = new Promise((done, fail) => {
            const late = setTimeout(() => fail(new Error('the app did not quit within 30 s')), 30_000);
            work.app.process().once('exit', () => (clearTimeout(late), done()));
         });
         await work.app.evaluate(({ app }) => void setTimeout(() => app.quit()));
         await ended;
         await between?.();
         work.app = await launch();
         work.pane = await found(work.app);
      },
      end: () => endApp({ profile, running: work.app.process(), server, folder }),
   };
   await theme('light');
   await until('the pane in English', () => pane.evaluate(() => document.documentElement.lang === 'en'));
   return work;
}

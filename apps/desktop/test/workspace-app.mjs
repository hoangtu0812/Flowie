// Opens the real app on a small git repository, for the tests of its tabs and panels. `make(repository, git)` fills the
// repository; `tabs` are the tabs open at the start, the first one in front.
// VI: Mở app thật trên một repository git nhỏ, cho test của tab và panel. `make(repository, git)` tạo nội dung repository;
// VI: `tabs` là các tab mở sẵn, tab đầu ở phía trước.
// `upgraded`: the test itself answers the note shown after the upgrade. `seed(profile, worktreeId)` writes more of the profile first. `projects` are the names of more projects, each a repository beside the first
// with a desk of its own, whose id `deskOf` gives.
// VI: `upgraded`: bài test tự trả lời thông tin hiện sau khi nâng cấp. `seed(profile, worktreeId)` ghi thêm vào profile trước khi mở. `projects` là tên các dự án khác, mỗi cái là một repository nằm cạnh cái đầu và
// VI: có bàn riêng, mã bàn lấy từ `deskOf`.
// `teamRoom`: the window is told that no project has a PM, as by a daemon without one, so a project's Team tile is the room of its team, the one the shared desk has. Jobs still run in the real daemon.
// VI: `teamRoom`: cửa sổ được báo là không dự án nào có PM, như với daemon chưa có PM, nên ô Đội của dự án là phòng của đội, giống phòng ở Bàn chung. Các việc vẫn chạy trong daemon thật.
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { freePort } from './free-port.mjs';
import { endApp, letGo } from './stop-daemon.mjs';
import { tabRows, until } from './wait.mjs';

export const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);

// The environment in which Claude Code is found, and is the stand-in; an agent gets a card only when `claude --version` answers.
// VI: Môi trường mà ở đó tìm thấy Claude Code, và đó là bản giả; agent chỉ có thẻ khi `claude --version` trả lời.
export async function claudeOnPath(folder) {
   const fake = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
   if (process.platform === 'win32') await writeFile(join(folder, 'claude.cmd'), `@node "${fake}" %*\r\n`);
   else {
      await writeFile(join(folder, 'claude'), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
      await chmod(join(folder, 'claude'), 0o755);
   }
   return { FLOWIE_CLAUDE_PATH: fake, PATH: `${folder}${delimiter}${process.env.PATH}` };
}

// What a process that does not end waits for, where the system can tell. VI: Tiến trình không chịu kết thúc đang chờ gì, ở nơi hệ thống cho biết.
function stuckAt(pid) {
   if (process.platform !== 'darwin') return '';
   try {
      return `\n${execFileSync('/usr/bin/sample', [String(pid), '1', '-mayDie'], { encoding: 'utf8', timeout: 20_000 }).split('\n').slice(0, 120).join('\n')}`;
   } catch (error) {
      return ` (sample: ${error.message})`;
   }
}

export const deskOf = (worktreeId, name) => worktreeId.replace(/^repo(::.*)checkout$/, `${name}$1${name}`);

export async function openWorkspaceApp({ make, tabs = [], env = {}, args = [], settings = {}, projects = [], upgraded = false, teamRoom = false, seed }) {
   const folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-tools-')));
   const repository = join(folder, 'checkout');
   const profile = join(folder, 'profile');
   await Promise.all([repository, profile].map((dir) => mkdir(dir, { recursive: true })));
   const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-C', repository, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
   git('init', '-q', '-b', 'main');
   for (const [name, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', name, value);
   await make(repository, git);
   for (const name of projects) {
      const other = join(folder, name);
      execFileSync('git', ['init', '-q', '-b', 'main', other]);
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-C', other, 'commit', '-q', '--allow-empty', '-m', `${name} begins`]);
   }
   const path = repository.replaceAll('\\', '/');
   const worktreeId = `repo::${path}`;
   const opened = tabs.map((tab, index) => ({ id: `tab-${index}`, worktreeId, customLabel: null, createdAt: 1, label: tab.path?.split('/').pop() ?? 'Tab', ...tab }));
   await writeFile(join(profile, 'ai-workspace.json'), JSON.stringify({
      schemaVersion: 1,
      repos: [{ id: 'repo', path, name: 'Checkout' }, ...projects.map((name) => ({ id: name, path: join(folder, name).replaceAll('\\', '/'), name }))].map(({ name, ...one }) => ({ ...one, displayName: name, badgeColor: '#3b82f6', addedAt: 1, kind: 'git' })),
      // The shell's own prompt says the folder in words a test can wait for; with `prompt: undefined` it is as for a new person.
      // VI: Dấu nhắc của chính shell ghi thư mục bằng chữ mà test chờ được; với `prompt: undefined` thì như người mới dùng.
      settings: { workspaceDir: folder, prompt: 'mine', ...settings },
      session: {
         activeWorktreeId: worktreeId,
         tabsByWorktree: { [worktreeId]: opened },
         activeTabByWorktree: { [worktreeId]: opened[0]?.id ?? null },
      },
   }));
   await seed?.(profile, worktreeId);
   const server = createServer((_request, answer) => answer.setHeader('content-type', 'text/html').end('<title>Dev server</title><h1>Hello from the dev server</h1>'));
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   const port = server.address().port;
   const launch = async () => _electron.launch({
      args: [APP, `--user-data-dir=${profile}`, ...args],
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
   // Kept from the start: an app that is gone cannot be asked for its process, and the clean-up still needs it.
   // VI: Giữ từ lúc mở: app đã mất thì không hỏi được tiến trình của nó nữa, mà việc dọn dẹp vẫn cần.
   let running;
   const found = async (app) => {
      running = app.process();
      await until('the workspace opens', () => app.windows().some((window) => window.url().endsWith('ai.html')));
      const pane = app.windows().find((window) => window.url().endsWith('ai.html'));
      await pane.locator('[data-title-bar], [data-dock]').waitFor();
      if (teamRoom) await app.evaluate(({ webContents }) => {
         const page = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
         const own = page.ipc._invokeHandlers.get('daemon:call');
         page.ipc._invokeHandlers.set('daemon:call', (event, method, ...rest) => (method === 'pm.rooms' ? { value: [] } : own(event, method, ...rest)));
         page.send('flow:changed');
      });
      // Tabs seeded in several worktrees are an old layout to the app, and its note about them would lie over what a test presses.
      // VI: Tab được dựng sẵn ở nhiều worktree là bố cục cũ đối với app, và thông tin về việc đó sẽ che thứ mà bài test bấm.
      const told = pane.locator('[data-upgraded]');
      if (!upgraded) await pane.addLocatorHandler(told, () => told.getByRole('button', { name: 'Got it' }).click(), { noWaitAfter: true });
      return pane;
   };
   const app = await launch();
   const pane = await found(app);
   const theme = (scheme, lang = 'en') =>
      work.app.evaluate(({ webContents }, theme) => {
         webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:theme', theme);
      }, { scheme, lang });
   const shots = process.env.FLOWIE_SHOTS;
   const work = {
      app, pane, repository, profile, folder, worktreeId, port, git, theme,
      tab: (name) => tabRows(work.pane, undefined, name),
      shot: async (name) => shots && (await work.pane.screenshot({ path: join(shots, `${name}.png`) })),
      // Quits and opens the app again; the daemon keeps its sessions. VI: Thoát rồi mở lại app; daemon giữ các phiên.
      reopen: async (between) => {
         // The first button: quit, keep them running. VI: Nút đầu: thoát, phiên vẫn chạy.
         await work.app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 0));
         // The app ends itself after 15 s at most; one still there is said, not waited for until the whole run is cut.
         // VI: App tự kết thúc sau tối đa 15 giây; còn đó thì báo ra, không chờ tới khi cả lượt chạy bị cắt.
         const ended = new Promise((done, fail) => {
            const late = setTimeout(() => fail(new Error(`the app did not quit within 30 s${stuckAt(work.app.process().pid)}`)), 30_000);
            work.app.process().once('exit', () => (clearTimeout(late), done()));
         });
         await work.app.evaluate(({ app }) => void setTimeout(() => app.quit()));
         const old = work.app.process();
         await ended;
         letGo(old);
         await between?.();
         work.app = await launch();
         work.pane = await found(work.app);
      },
      end: () => endApp({ profile, running, server, folder }),
   };
   await theme('light');
   await until('the pane in English', () => pane.evaluate(() => document.documentElement.lang === 'en'));
   return work;
}

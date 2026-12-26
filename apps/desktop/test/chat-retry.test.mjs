// A chat whose session daemon did not start in time says so and opens on Try again, with the message it was made for
// (DTD-1974). The daemon is stopped and cannot start until the chat has said so.
// VI: Chat mà daemon phiên không khởi động kịp thì báo lỗi và mở được khi bấm Try again, kèm tin nhắn ban đầu của nó
// VI: (DTD-1974). Daemon bị dừng và không khởi động được cho tới khi chat đã báo lỗi.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { flowieServer } from './flowie-server.mjs';
import { endApp, stopDaemon } from './stop-daemon.mjs';
import { daemonInfo, newWorktree, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
let home, profile, app, pane, running;

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-retry-')));
   profile = join(home, 'profile');
   const repo = join(home, 'acme-web');
   const bin = join(home, 'bin');
   for (const dir of [profile, repo, bin, join(home, 'workspaces')]) await mkdir(dir, { recursive: true });
   git(repo, 'init', '-q', '-b', 'main');
   git(repo, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'first');
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({
         schemaVersion: 1,
         repos: [{ id: 'acme', path: repo.replaceAll('\\', '/'), displayName: 'acme-web', badgeColor: '#3b82f6', addedAt: 1, kind: 'git' }],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
   // `claude --version` finds the stand-in, so the test needs no agent on the computer.
   // VI: `claude --version` gặp bản giả, nên test không cần máy có sẵn agent.
   await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
   await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
   await chmod(join(bin, 'claude'), 0o755);
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DAEMON_START_MS: '500',
         FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`,
         FLOWIE_DESKTOP_LANG: 'en',
         FLOWIE_BOTS_DIR: join(home, 'bots'),
         FLOWIE_CLAUDE_PATH: FAKE,
         PATH: `${bin}${delimiter}${process.env.PATH}`,
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
});

after(() => endApp({ profile, running, server, folder: home }));

test('a chat that could not open says so, and Try again opens it with its first message', async () => {
   const chat = pane.locator('[data-chat]').first();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Checks');
   await daemonInfo(profile);
   // From here a new daemon ends as soon as it starts. VI: Từ đây daemon mới kết thúc ngay khi vừa khởi động.
   await app.evaluate(() => {
      const children = process.mainModule.require('node:child_process');
      const { spawn } = children;
      globalThis.allowDaemon = () => void (children.spawn = spawn);
      children.spawn = (file, args, options) =>
         args.some((arg) => arg.startsWith('--flowie-daemon='))
            ? spawn(file, ['-e', ''], { ...options, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
            : spawn(file, args, options);
   });
   stopDaemon(profile);
   await pane.keyboard.press('Control+Enter');
   // Or "stopped", when the chat was asked for just before it ended. VI: Hoặc "stopped", khi chat được yêu cầu ngay trước khi nó kết thúc.
   await chat.getByText(/The session daemon (?:did not start|stopped)\./).waitFor();
   await app.evaluate(() => globalThis.allowDaemon());
   await until('the chat', async () => {
      const again = chat.getByRole('button', { name: 'Try again' });
      if (await again.count()) await again.click();
      return (await chat.getByText(/Echo: Checks/).count()) === 1;
   });
   assert.equal(await chat.getByText(/The session daemon (?:did not start|stopped)\./).count(), 0);
});

// What an agent is doing, live, as Orca shows it (DTD-1697): commands fold into "Running 3 commands"
// with the one running now and "· 1 failed", the worktree card says what runs and for how long, and a
// finished turn reads "Ran 3 commands" with each command's time.
// VI: Agent đang làm gì, trực tiếp, như Orca hiện (DTD-1697): các lệnh gộp thành "Running 3 commands" kèm lệnh đang chạy và
// VI: "· 1 failed", thẻ worktree cho biết đang chạy gì và bao lâu, và lượt đã xong ghi "Ran 3 commands" kèm thời gian từng lệnh.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { stopDaemon } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: FAKE,
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   const page = await app.firstWindow();
   await page.waitForFunction(() => document.title === 'Flowie');
   await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('workspace').click());
   await until('the pane', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   await pane.waitForLoadState('domcontentloaded');
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
}

async function quit() {
   // "Stop all and quit": these tests want every session to end with the app.
   // VI: "Dừng hết và thoát": các test này muốn mọi phiên kết thúc cùng app.
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

const chat = () => pane.locator('[data-chat]').first();
const input = () => pane.locator('[data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-doing-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   if (process.platform === 'win32') {
      await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
   } else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   const origin = join(home, 'origin');
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   git(
      origin,
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@e.com',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'first'
   );
   const repository = join(home, 'acme-web');
   git(home, 'clone', '-q', origin, repository);
   git(repository, 'config', 'user.name', 'Tu Pham');
   profile = join(home, 'profile');
   await mkdir(profile);
   // The workspaces folder exists, as one chosen in Settings would. VI: Thư mục workspaces có sẵn, như thư mục chọn trong Settings.
   await mkdir(join(home, 'workspaces'), { recursive: true });
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({
         schemaVersion: 1,
         repos: [
            {
               id: 'acme',
               path: repository.replaceAll('\\', '/'),
               displayName: 'acme-web',
               badgeColor: '#3b82f6',
               addedAt: 1,
               kind: 'git',
            },
         ],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');
});

after(async () => {
   stopDaemon(profile);
   // On Windows a killed Electron leaves its agents running and holding the folder; the tree goes too.
   // VI: Trên Windows, Electron bị kill để lại agent đang chạy giữ thư mục; dừng cả cây tiến trình.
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


test('a turn shows its commands as they run, and the card says what runs and for how long', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Checks');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await chat().getByText(/Echo: Checks/).waitFor();
   // Under the box: this computer and the worktree's folder. VI: Dưới ô nhập: máy này và thư mục của worktree.
   await pane.locator('[data-composer-where]').first().getByRole('button', { name: 'Checks' }).waitFor();
   await send('run the checks');
   const steps = chat().locator('[data-steps]').last();
   await steps.getByText('Running 3 commands').waitFor();
   await steps.getByText('· 1 failed').waitFor();
   await steps.getByText('npm run build').waitFor();
   await chat().locator('[data-working-for]').waitFor();
   const row = pane.locator('[data-agent-row]').first();
   await row.locator('[data-agent-doing]').getByText(/Running npm run build/).waitFor();
   assert.match(await row.locator('[data-agent-time]').innerText(), /^\d+s$/);
   await chat().getByText('Checks done.').waitFor();
   // A finished turn folds its work under "Worked for", as in Orca. VI: Lượt đã xong gấp phần việc vào "Worked for", như Orca.
   await chat().getByRole('button', { name: /^Worked for/ }).last().click();
   const done = chat().locator('[data-steps]').last();
   await done.getByText('Ran 3 commands').waitFor();
   assert.equal(await done.getByText('· 1 failed').count(), 1);
   await done.getByText('Ran 3 commands').click();
   assert.equal(await done.locator('[data-took]').count(), 3);
   assert.match(await done.locator('[data-took]').last().innerText(), /^[3-6]s$/);
   await chat().locator('[data-turn-actions]').last().waitFor();
   await row.locator('[data-agent-doing]').waitFor({ state: 'detached' });
   // A turn whose whole answer is [quiet] shows no such text and no Copy under it; an answer that only
   // contains the word shows in full. VI: Lượt có cả câu trả lời là [quiet] không hiện chữ đó và không có Copy; câu trả
   // VI: lời chỉ chứa chữ đó vẫn hiện đủ.
   const actions = await chat().locator('[data-turn-actions]').count();
   await send('say nothing');
   await send('explain the marker');
   await chat().getByText('The [quiet] marker keeps a bot silent.').waitFor();
   await chat().locator('[data-turn-actions]').nth(actions).waitFor();
   assert.equal(await chat().getByText('[quiet]', { exact: true }).count(), 0);
   assert.equal(await chat().locator('[data-turn-actions]').count(), actions + 1);
   await quit();
});

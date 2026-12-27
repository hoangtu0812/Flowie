// A terminal comes back to the Claude Code session it ran when Flowie closed, in the real app (DTD-2134): one the person started
// by typing `claude`, and one whose agent was not up yet when Flowie closed again.
// VI: Terminal quay lại đúng phiên Claude Code nó đang chạy khi Flowie đóng, trong app thật (DTD-2134): phiên người dùng tự mở bằng
// VI: cách gõ `claude`, và phiên mà agent chưa kịp chạy lên thì Flowie đã đóng tiếp.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { daemonInfo, scrollUntil, until } from './wait.mjs';

const WINDOWS = process.platform === 'win32';
let work, pane, bin, session;
const terminal = () => pane.locator('[data-tile][data-tab-kind="terminal"]:visible');
const screen = async () => (await terminal().locator('.xterm-rows').innerText()).replaceAll('\n', '');
const type = async (line) => {
   await terminal().locator('.xterm-screen').click();
   await pane.keyboard.type(line);
   await pane.keyboard.press('Enter');
};
const kept = async () => {
   const folder = join(work.profile, 'terminal-history');
   return Promise.all((await readdir(folder)).filter((name) => name.endsWith('.json')).map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))));
};
// Flowie and its daemon end, as on a restart of the computer or into an update. VI: Flowie và daemon của nó kết thúc, như khi khởi động lại máy hay lên bản mới.
const restart = async () => {
   const { pid } = await daemonInfo(work.profile);
   await work.reopen(async () => {
      process.kill(pid, 'SIGKILL');
      await until('the daemon gone', () => {
         try {
            return !process.kill(pid, 0);
         } catch {
            return true;
         }
      });
   });
   pane = work.pane;
   await terminal().waitFor();
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-resume-'));
   await mkdir(join(bin, 'home'));
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'terminal', label: 'Terminal' }],
      env: { ...(await claudeOnPath(bin)), FLOWIE_HISTORY_HOME: join(bin, 'home') },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('a `claude` typed by hand is kept with its terminal', async () => {
   await until('the shell', async () => /checkout/.test(await screen()));
   await type('claude');
   await until('the session', async () => (session = /by hand ([0-9a-f-]{36})/.exec(await screen())?.[1]));
   await until('the session kept', async () => (await kept()).some((one) => one.sessionId === session && one.agent === 'claude'), 60_000);
});

test('Flowie closed again before the agent is up still knows the session', async () => {
   // It starts and never gets as far as its hooks. It ends by itself: on Windows it outlives a daemon that was killed.
   // VI: Nó mở lên mà không bao giờ tới được các hook. Nó tự kết thúc: trên Windows nó sống lâu hơn daemon bị tắt đột ngột.
   const file = join(bin, WINDOWS ? 'claude.cmd' : 'claude');
   const real = await readFile(file, 'utf8');
   const slow = 'node -e "setTimeout(() => {}, 10000)"';
   await writeFile(file, WINDOWS ? `@${slow}\r\n` : `#!/bin/sh\nexec ${slow}\n`);
   await restart();
   await until('the terminal that came back, kept', async () => {
      const all = await kept();
      return all.length === 1 && /resuming the Claude Code session/.test(all[0].replay);
   });
   assert.equal((await kept())[0].sessionId, session);
   await writeFile(file, real);
   await restart();
   await scrollUntil('the resumed session', pane, new RegExp(`resumed session ${session}`), 100);
});

// Agent session history, after Orca's (DTD-1695): Claude Code and Codex sessions kept on this computer
// show by worktree, project or all, with a search; a session resumes in a new chat or in a terminal of its
// worktree, or is handed off to another agent; and the chat's corner holds Hand off to agent, Continue in
// terminal, and the text size and width.
// VI: Lịch sử phiên agent, theo Orca (DTD-1695): phiên Claude Code và Codex trên máy hiện theo worktree, project hay tất
// VI: cả, kèm ô tìm; một phiên resume trong chat mới hay trong terminal của worktree, hoặc được trao cho agent khác; và
// VI: góc của chat có Hand off to agent, Continue in terminal, cùng cỡ chữ và độ rộng.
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
import { createRequire } from 'node:module';
import { connect as pipeConnect } from 'node:net';
import { stopDaemon } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { appKeyOf } from './app-key.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = createServer((_request, response) => {
   response.setHeader('Content-Type', 'text/html; charset=utf-8');
   response.end('<title>Flowie</title><p>Flowie</p>');
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

async function until(what, read) {
   for (let turn = 0; turn < 200; turn += 1) {
      if (await read()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   throw new Error(`not seen: ${what}`);
}

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: FAKE,
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
         FLOWIE_MOBILE_PORT: String(PORT),
         FLOWIE_BOTS_DIR: join(home, 'bots'),
         FLOWIE_HISTORY_HOME: join(home, 'history-home'),
         FLOWIE_BOT_TICK_MS: '1000',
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
   // On a screen under 1280px the right sidebar starts folded; these tests use it, so it is opened.
   // VI: Trên màn hình hẹp hơn 1280px, sidebar phải gập sẵn; các test này dùng nó nên mở ra.
   await pane.locator('aside').first().waitFor();
   if (await pane.evaluate(() => screen.availWidth < 1280)) await pane.keyboard.press('Control+l');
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
   PORT = await freePort();
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-history-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   // Both stand-ins go on PATH, so a computer without the real Codex still finds one.
   // VI: Cả hai bản giả nằm trên PATH, để máy không có Codex thật vẫn tìm thấy.
   for (const [name, fake] of [
      ['claude', FAKE],
      ['codex', join(APP, 'test', 'fixtures', 'fake-codex.mjs')],
   ]) {
      if (process.platform === 'win32') {
         await writeFile(join(bin, `${name}.cmd`), `@node "${fake}" %*\r\n`);
      } else {
         await writeFile(join(bin, name), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
         await chmod(join(bin, name), 0o755);
      }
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

// Calls the daemon as the app does, to turn mobile on and make pairing codes.
// VI: Gọi daemon như app, để bật mobile và tạo mã ghép đôi.
async function daemonCall(method, ...args) {
   const { pipe } = JSON.parse(await readFile(join(profile, 'daemon.json'), 'utf8'));
   const token = await appKeyOf(app);
   return new Promise((resolve, reject) => {
      const socket = pipeConnect(pipe);
      let rest = '';
      socket.setEncoding('utf8');
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token, role: 'app' })}\n`));
      socket.on('data', (chunk) => {
         rest += chunk;
         for (let end; (end = rest.indexOf('\n')) >= 0; ) {
            const message = JSON.parse(rest.slice(0, end));
            rest = rest.slice(end + 1);
            if (message.type === 'welcome') socket.write(`${JSON.stringify({ type: 'call', id: 1, method, args })}\n`);
            else if (message.type === 'result') (socket.destroy(), resolve(message.value));
            else if (message.type === 'error') (socket.destroy(), reject(new Error(message.error.message)));
         }
      });
   });
}


const botHome = () => join(home, 'bots', 'nunu');
const homeColumn = () => pane.locator('[data-bot-home]');


const CLAUDE_ID = '11111111-2222-4333-8444-555555555555';
const CODEX_ID = '019b0000-1111-7222-8333-444455556666';
const line = (value) => `${JSON.stringify(value)}\n`;
const panel = () => pane.locator('[data-session-history]');

// A Claude Code session in the worktree and a Codex session elsewhere, as their own files keep them.
// VI: Một phiên Claude Code trong worktree và một phiên Codex ở nơi khác, đúng như file của chúng lưu.
async function writeSessions() {
   const claude = join(home, 'history-home', '.claude', 'projects', 'acme-history');
   await mkdir(claude, { recursive: true });
   const base = { cwd: folder, gitBranch: 'History', sessionId: CLAUDE_ID, isSidechain: false };
   await writeFile(
      join(claude, `${CLAUDE_ID}.jsonl`),
      line({ ...base, type: 'user', timestamp: '2026-12-15T08:00:00Z', message: { role: 'user', content: 'Fix the VAT rounding in checkout' } }) +
         line({ ...base, type: 'api-request-blob', blob: 'x'.repeat(5000) }) +
         line({ ...base, type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Rounded VAT once, at the end.' }] } }) +
         line({ ...base, type: 'user', isMeta: true, message: { content: 'meta' } }) +
         line({ ...base, type: 'user', message: { content: 'Add a test for it' } }) +
         line({ ...base, type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Added checkout VAT test.' }] } })
   );
   await mkdir(join(claude, CLAUDE_ID, 'subagents'), { recursive: true });
   await writeFile(join(claude, CLAUDE_ID, 'subagents', 'agent-1.jsonl'), '');
   const codex = join(home, 'history-home', '.codex', 'sessions', '2026', '12', '10');
   await mkdir(codex, { recursive: true });
   const at = '2026-12-10T09:00:00Z';
   await writeFile(
      join(codex, `rollout-2026-12-10T09-00-00-${CODEX_ID}.jsonl`),
      line({ timestamp: at, type: 'session_meta', payload: { id: CODEX_ID, cwd: join(home, 'elsewhere'), timestamp: at } }) +
         line({ timestamp: at, type: 'turn_context', payload: { model: 'gpt-6-astra' } }) +
         line({ timestamp: at, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>x</environment_context>' }] } }) +
         line({ timestamp: at, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Summarize the billing module' }] } }) +
         line({ timestamp: at, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Billing computes invoices nightly.' }] } })
   );
}

test('the Agents panel lists sessions by worktree, project or all, and finds them by what was said', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await pane.keyboard.press('Control+n');
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] input').first().fill('History');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   folder = join(home, 'workspaces', 'acme-web', 'History');
   await writeSessions();
   await pane.getByRole('button', { name: 'Agents', exact: true }).click();
   const claude = panel().locator(`[data-history-session="${CLAUDE_ID}"]`);
   await claude.getByText('Fix the VAT rounding in checkout').waitFor();
   assert.match(await claude.innerText(), /4 msgs[\s\S]*1 subagents[\s\S]*claude-opus-5-5/);
   assert.equal(await panel().locator(`[data-history-session="${CODEX_ID}"]`).count(), 0);
   await panel().getByRole('button', { name: 'All', exact: true }).click();
   await panel().locator(`[data-history-session="${CODEX_ID}"]`).getByText('Summarize the billing module').waitFor();
   await panel().getByPlaceholder('Search sessions').fill('billing');
   await until('only Codex', async () => (await panel().locator('[data-history-session]').count()) === 1);
   await panel().getByPlaceholder('Search sessions').fill('');
});

test('a session opens to its first prompt and latest turns, and resumes in a new chat', async () => {
   await panel().getByRole('button', { name: 'Workspace', exact: true }).click();
   await panel().getByText('Fix the VAT rounding in checkout').click();
   const detail = panel().locator('[data-history-detail]');
   await detail.getByText('Added checkout VAT test.').waitFor();
   await detail.getByText('Rounded VAT once, at the end.').waitFor();
   await detail.getByRole('button', { name: 'Resume in New Chat' }).click();
   const chat = pane.locator('[data-chat]:visible').first();
   await chat.getByText('Resumed from the session history.').waitFor();
   await chat.getByText('Fix the VAT rounding in checkout').first().waitFor();
   const input = pane.locator('[data-chat-input]:visible').first();
   await input.fill('carry on');
   await input.press('Enter');
   await chat.getByText(new RegExp(`Echo: carry on .*resumed ${CLAUDE_ID}`)).waitFor();
});

test('the chat corner changes text size and width, and offers Hand off and Continue in terminal', async () => {
   const chat = pane.locator('[data-chat]:visible').first();
   const toolbar = chat.locator('[data-chat-toolbar]');
   await toolbar.getByRole('button', { name: 'Continue in terminal' }).waitFor();
   await toolbar.getByRole('button', { name: 'Chat display' }).click();
   await pane.getByRole('button', { name: /Increase font size/ }).click();
   await pane.locator('[data-chat-size]').getByText('15 px').waitFor();
   await pane.getByRole('button', { name: 'Wide', exact: true }).click();
   assert.equal(await chat.evaluate((element) => element.style.getPropertyValue('--chat-width')), '960px');
   await pane.keyboard.press('Escape');
   await pane.keyboard.press('Control+0');
   await toolbar.getByRole('button', { name: 'Chat display' }).click();
   await pane.locator('[data-chat-size]').getByText('14 px').waitFor();
   await pane.keyboard.press('Escape');
   await toolbar.getByRole('button', { name: 'Hand off to agent' }).click();
   await pane.getByRole('button', { name: 'Codex', exact: true }).waitFor();
   await pane.keyboard.press('Escape');
});

test('a session resumes in a terminal of its worktree, and another agent’s session can be handed off', async () => {
   // The session is still open from before. VI: Phiên vẫn đang mở từ trước.
   await panel().locator('[data-history-detail]').getByRole('button', { name: 'Resume in Worktree' }).click();
   const terminal = pane.locator('.xterm:visible').first();
   // A narrow terminal wraps the line, so its rows are read joined. VI: Terminal hẹp ngắt dòng, nên các hàng được nối lại khi đọc.
   await until('the resumed terminal', async () =>
      new RegExp(`resumed session ${CLAUDE_ID}`).test((await terminal.innerText().catch(() => '')).replace(/\n/g, ''))
   );
   // The Codex session is outside Flowie's worktrees: it goes to Claude Code here, with what was said.
   // VI: Phiên Codex nằm ngoài các worktree của Flowie: nó được trao cho Claude Code ở đây, mang theo những gì đã nói.
   await panel().getByRole('button', { name: 'All', exact: true }).click();
   await panel().locator(`[data-history-session="${CODEX_ID}"] > button`).click();
   await panel().locator('[data-history-detail]').getByRole('button', { name: 'Hand off to agent' }).click();
   await pane.getByRole('button', { name: 'Claude Code', exact: true }).click();
   const chat = pane.locator('[data-chat]:visible').first();
   await chat.getByText('Handed off from Codex.').waitFor();
   await chat.getByText('Billing computes invoices nightly.').first().waitFor();
   await quit();
});

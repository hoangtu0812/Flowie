// Orchestration end to end: a Claude chat asked to orchestrate runs the real `flowie` CLI
// to start two workers (Claude and Codex) in child worktrees; each worker gets its task, reports
// done with `flowie worker done`, and the coordinator is woken with each update. The parent shows
// "2 children", a request id run twice starts one worker, settled workers close by themselves, the
// CLI lists worktrees, and deleting the parent can take its children along.
// VI: Điều phối từ đầu tới cuối: chat Claude được bảo điều phối chạy CLI `flowie` thật để mở hai
// VI: worker (Claude và Codex) trong worktree con; mỗi worker nhận task, báo xong bằng `flowie worker done`, và
// VI: agent điều phối được đánh thức với từng cập nhật. Worktree cha hiện "2 children", một request id chạy hai
// VI: lần chỉ mở một worker, worker xong tự đóng, CLI liệt kê worktree, và xoá worktree cha có thể xoá kèm con.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { deskLine, goToDesk, newWorktree, pressTile, showTab, tabRows, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE_CODEX = join(APP, 'test', 'fixtures', 'fake-codex.mjs');
const FAKE_CLAUDE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

// The environment without any FLOWIE_* of a Flowie chat these tests may run in, so the app under test is
// the only Flowie its agents and CLI talk to. VI: Môi trường bỏ mọi FLOWIE_* của chat Flowie mà test có thể đang chạy
// VI: trong đó, để app đang được test là Flowie duy nhất mà agent và CLI của nó nói chuyện.
const outside = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => key === 'FLOWIE_WINDOW_SIZE' || !key.startsWith('FLOWIE_')));

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...outside(),
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_DESKTOP_LANG: 'en',
         FLOWIE_CODEX_PATH: FAKE_CODEX,
         FLOWIE_CLAUDE_PATH: FAKE_CLAUDE,
         FAKE_CODEX_LOG: join(home, 'codex.log'),
         FAKE_CLAUDE_LOG: join(home, 'claude.log'),
         // Long enough to look at what a worker left before its tab closes, on a slow machine too. VI: Đủ lâu để xem những gì worker để lại trước khi tab của nó đóng, kể cả trên máy chậm.
         FLOWIE_WORKER_CLOSE_MS: '20000',
         FLOWIE_WORKER_WAKE_MS: '1500',
         // Agent detection and the forked terminal find the stand-ins first.
         // VI: Việc dò agent và terminal fork gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await pane.waitForLoadState('domcontentloaded');
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
}

// "Quit, keep them running". VI: "Thoát, phiên vẫn chạy".
async function quitKeeping() {
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 0));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

async function quit() {
   // "Stop all and quit": these tests want every session to end with the app.
   // VI: "Dừng hết và thoát": các test này muốn mọi phiên kết thúc cùng app.
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

const chat = () => pane.locator('[data-chat]:visible').first();
const input = () => pane.locator('[data-chat]:visible [data-chat-input]').first();
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

async function createWorktree(name, agent) {
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption(agent);
   await pane.locator('[role=dialog] input').first().fill(name);
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-orch-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   for (const [name, fake] of [
      ['codex', FAKE_CODEX],
      ['claude', FAKE_CLAUDE],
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

after(() => endApp({ profile, running, server, folder: home }));

const coordinator = () => pane.locator('[data-chat]:visible').first();
// Read while the daemon may be writing it; a half-written read counts as nothing yet.
// VI: Đọc trong lúc daemon có thể đang ghi; đọc phải bản ghi dở thì coi như chưa có gì.
const saved = async () => {
   try {
      return JSON.parse(await readFile(join(profile, 'orchestration.json'), 'utf8'));
   } catch {
      return { workers: [], mail: [] };
   }
};
const cli = (...args) => cliWith({}, ...args);
const cliWith = (extra, ...args) =>
   execFileSync('node', [join(APP, 'dist', 'cli.js'), ...args], {
      encoding: 'utf8',
      env: { ...outside(), FLOWIE_HOME: profile, ...extra },
   });

test('a Claude coordinator starts a Claude and a Codex worker through the flowie CLI', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await createWorktree('Lead the work', 'claude');
   await pane.getByText('Lead the work', { exact: true }).first().waitFor();
   await send('please orchestrate this');
   await coordinator().getByText('Started 2 workers.').waitFor();
   await until(
      'two started cards',
      async () => (await coordinator().locator('[data-orchestration=started]').count()) === 2
   );
   await coordinator().locator('[data-orchestration=started]', { hasText: 'api-part' }).waitFor();
   await coordinator().locator('[data-orchestration=started]', { hasText: 'sql-part' }).waitFor();
   // Each worker card says how that worker is doing, live. VI: Mỗi thẻ worker cho biết worker đó đang làm tới đâu, trực tiếp.
   await until('worker states', async () => (await coordinator().locator('[data-worker-now]').count()) === 2);
   // The same request id again started nothing. VI: Cùng request id gửi lại không mở thêm gì.
   const { workers } = await saved();
   assert.deepEqual(workers.map(({ name, agent }) => [name, agent]).sort(), [
      ['api-part', 'claude'],
      ['sql-part', 'codex'],
   ]);
   // Each has one line, under the chat that started it. VI: Mỗi worker có một dòng, dưới chat đã mở nó.
   for (const name of ['api-part', 'sql-part']) await tabRows(pane, 'agent-session', name).waitFor();
});

test('each worker reports done and wakes the coordinator with its update', async () => {
   await until(
      'two updates',
      async () => (await coordinator().locator('[data-orchestration=update]').count()) === 2
   );
   await coordinator().getByText('API part done on its branch.').first().waitFor();
   await coordinator().getByText('SQL part done.').first().waitFor();
   const { workers, mail } = await saved();
   assert.ok(workers.every(({ status }) => status === 'settled' || status === 'ended'));
   assert.equal(mail.filter(({ type }) => type === 'done').length, 2);
   // Activity leaves the workers' results to the coordinator, though the app keeps them for the worktree cards.
   // VI: Activity để agent điều phối báo kết quả của worker, dù app vẫn giữ chúng cho thẻ worktree.
   let said = '';
   const kept = await until('the results of all three', async () => {
      const results = await pane.evaluate(() => JSON.parse(localStorage.getItem('flowie.ai.inbox') ?? '[]'));
      const from = new Set(results.map(({ worktreeId }) => worktreeId));
      // Says which one is missing. VI: Nói rõ thiếu kết quả nào.
      if (from.size !== 3) said = [...from].join();
      return from.size === 3 && results;
   }).catch((cause) => Promise.reject(new Error(`${cause.message}: only ${said}`)));
   const own = kept.filter(({ worktreeId }) => worktreeId.endsWith('Lead-the-work'));
   assert.equal(own.length, 1);
   await pane.getByRole('button', { name: /^Activity/ }).first().click();
   await until('only the coordinator listed', async () => (await pane.locator('[data-activity] [data-unread]').count()) === 1);
   assert.doesNotMatch(await pane.locator('[data-activity]').innerText(), /api-part|sql-part/);
});

test('a worker chat shows its task from the coordinator, and settled workers close by themselves', async () => {
   await showTab(pane, 'agent-session', 'api-part');
   await pane
      .locator('[data-chat]:visible [data-orchestration=task]', { hasText: 'Build the API part' })
      .waitFor();
   await until('workers closed', async () =>
      (await saved()).workers.every(({ status }) => status === 'ended')
   );
   await until(
      'worker tabs closed',
      async () => (await tabRows(pane, 'agent-session', /api-part|sql-part/).count()) === 0
   );
   // The chat that gave the work stayed beside it, on the desk in sight (DTD-2195). VI: Chat đã giao việc vẫn ở cạnh nó, trên bàn đang xem (DTD-2195).
   // The picture of a tile that still fades out has an empty `data-chat` (Panes.tsx) and is no chat. VI: Hình của ô còn đang mờ đi có `data-chat` rỗng (Panes.tsx) và không phải là chat.
   assert.equal(await pane.locator('[data-chat]:not([data-chat=""]):visible').count(), 1);
   await goToDesk(pane, 'Lead');
});

test('the flowie CLI lists the worktrees with their parent and prints the guide', async () => {
   const list = JSON.parse(cli('worktree', 'list', '--json'));
   const lead = list.find(({ name }) => name === 'Lead-the-work');
   assert.ok(lead);
   assert.deepEqual(
      list
         .filter(({ parentWorktreeId }) => parentWorktreeId === lead.id)
         .map(({ name }) => name)
         .sort(),
      ['api-part', 'sql-part']
   );
   assert.match(cli('skills', 'get', 'orchestration'), /# Flowie orchestration/);
   assert.throws(() => cli('worker', 'done', '--summary', 'x'), /cannot tell which chat or terminal/);
});

// The coordinator's tab in front, showing `words`. A worker sharing its worktree may bring its own tab up
// whenever its chat opens, so the coordinator's tab is picked again until the words show.
// VI: Tab của coordinator ở phía trước, hiện `words`. Worker dùng chung worktree có thể đưa tab của nó lên bất cứ lúc
// VI: nào chat của nó mở, nên tab của coordinator được chọn lại tới khi các chữ đó hiện ra.
async function showLead(words) {
   await until(`the coordinator showing ${words}`, async () => {
      await showTab(pane, 'agent-session', 'Lead the work');
      return coordinator().getByText(words).first().isVisible();
   });
}

test('a worker waiting for approval opens from "1 worker running", and worker stop ends it', async () => {
   await goToDesk(pane, 'Lead');
   await send('start a held worker');
   // Its tab comes up in this worktree once its chat opens, which can be after the coordinator says it started.
   // VI: Tab của nó hiện trong worktree này khi chat của nó mở, có thể sau lúc coordinator báo đã khởi động.
   await tabRows(pane, 'agent-session', 'held-part').waitFor();
   await showLead('Held held-part started.');
   const running = coordinator().locator('[data-running-workers]');
   await running.getByRole('button', { name: '1 worker running' }).click();
   await running.getByRole('button', { name: /held-part/ }).click();
   // The worker's chat is on screen with the request it waits on. VI: Chat của worker hiện lên cùng yêu cầu nó đang chờ.
   await pane.locator('[data-chat]:visible [data-approval]').waitFor();
   const held = () => saved().then(({ workers }) => workers.find(({ name }) => name === 'held-part'));
   // Only its coordinator stops it: not the plain CLI, nor one that only claims the coordinator's chat id.
   // VI: Chỉ coordinator mới dừng được: không phải CLI thường, cũng không phải nơi chỉ tự khai chat id của coordinator.
   const notYours = /cannot tell which chat or terminal/;
   assert.throws(() => cli('worker', 'stop', 'held-part'), notYours);
   const { id, coordinator: lead } = await held();
   assert.throws(() => cli('worker', 'stop', id), notYours);
   assert.throws(() => cliWith({ FLOWIE_CHAT_ID: lead.slice(5), FLOWIE_CALLER_TOKEN: 'guess' }, 'worker', 'stop', id), notYours);
   assert.equal((await held()).status, 'running');
   // The worker's chat is still on screen; the coordinator's tab is picked to ask for the stop.
   // VI: Chat của worker vẫn trên màn hình; chọn tab của coordinator để yêu cầu dừng.
   await showLead('Held held-part started.');
   await send('stop the worker held-part');
   await coordinator().getByText(/Stop held-part: .*"status":"ended"/).waitFor();
   await until('held worker ended', async () => (await held()).status === 'ended');
   await pane.locator('[data-approval]').waitFor({ state: 'detached' });
   await pane.locator('[data-running-workers]').waitFor({ state: 'detached' });
});

test('a Codex worker that may edit files still waits for the person, who sees it under Needs you', async () => {
   await coordinator().getByRole('button', { name: /Ask for approval/ }).click();
   await pane.getByRole('button', { name: /Accept edits/ }).last().click();
   await send('start a held worker named codex-part with codex');
   await showLead('Held codex-part started.');
   // The list holds still under the pointer. VI: Danh sách đứng yên khi con trỏ ở trên.
   await coordinator().hover();
   const needs = pane.locator('[data-needs]', { hasText: 'codex-part' });
   await needs.waitFor();
   const { worktreeId } = (await saved()).workers.find(({ name }) => name === 'codex-part');
   const notes = join(worktreeId.slice(worktreeId.indexOf('::') + 2), 'notes.md');
   assert.equal(existsSync(notes), false);
   await needs.click();
   await pane.locator('[data-chat]:visible [data-approval]').getByRole('button', { name: 'Deny', exact: true }).click();
   await pane.locator('[data-chat]:visible').getByText('Not edited.').waitFor();
   assert.equal(existsSync(notes), false);
   await showLead('Held codex-part started.');
   await send('stop the worker codex-part');
   await until('the Codex worker ended', async () => (await saved()).workers.find(({ name }) => name === 'codex-part').status === 'ended');
   await coordinator().getByRole('button', { name: 'Accept edits' }).click();
   await pane.getByRole('button', { name: /Ask for approval/ }).last().click();
   await coordinator().getByRole('button', { name: /Ask for approval/ }).waitFor();
});

test("a worker's request nobody answers reaches the coordinator, which approves it only once the person allows that", async () => {
   await send('start a held worker named asked-part');
   await showLead('Held asked-part started.');
   // The worker's tab may come to the front late, over the coordinator's. VI: Tab của worker có thể lên trước muộn, che tab coordinator.
   await showLead(/permission to use Write/);
   await showLead(/Approve: .*Only the person can approve this/);
   const asked = () => saved().then(({ workers }) => workers.find(({ name }) => name === 'asked-part'));
   // The words above may be those of the worker of the test before. VI: Các câu trên có thể là của worker ở test trước.
   await until('still open', async () => (await asked())?.asked?.length === 1);
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="orchestration"]').click();
   const allow = pane.getByRole('switch', { name: /Let the coordinator answer/ });
   await allow.click();
   // The daemon reads it from the file. VI: Daemon đọc nó từ file.
   await until('the setting', async () =>
      readFile(join(profile, 'ai-workspace.json'), 'utf8').then((text) => JSON.parse(text).settings.orchestration?.coordinatorApproves, () => false)
   );
   await pane.getByRole('button', { name: 'Back to app' }).click();
   await showLead('Held asked-part started.');
   await send('approve the last request');
   await showLead(/Approve: .*"answer":"approved"/);
   const { worktreeId } = await asked();
   await until('the approved write', async () => existsSync(join(worktreeId.slice(worktreeId.indexOf('::') + 2), 'held.md')));
   assert.deepEqual((await asked()).asked, []);
   await send('stop the worker asked-part');
   await until('asked worker ended', async () => (await asked()).status === 'ended');
   await rm(join(worktreeId.slice(worktreeId.indexOf('::') + 2), 'held.md'));
});

test('Settings › Orchestration checks the real skill, and a How to use it card opens a chat with a request to edit, not sent', async () => {
   await pane.getByRole('button', { name: 'Settings menu' }).click();
   await pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await pane.locator('[data-settings-section="orchestration"]').click();
   const page = pane.locator('[data-settings-page="orchestration"]');
   await page.locator('[data-skill="ready"]').waitFor();
   await page.locator('[data-coverage="claude"]').getByText('Ready').waitFor();
   await page.getByRole('button', { name: 'Check again' }).click();
   await page.locator('[data-skill="ready"]').waitFor();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'settings-orchestration.png') });
   assert.equal(await page.locator('[data-how-to]').count(), 5);
   const chats = await pane.locator('[data-chat]').count();
   await page.getByRole('button', { name: /Run a phased workflow/ }).click();
   await page.waitFor({ state: 'detached' });
   await until('the new chat', async () => (await pane.locator('[data-chat]').count()) === chats + 1);
   const front = pane.locator('[data-tile][data-front]:visible');
   const box = front.locator('[data-chat-input]');
   assert.match(await box.inputValue(), /^Do \[the goal\] in phases.*flowie skills get orchestration/s);
   assert.equal(await front.locator('[data-working-for], [data-turn-head]').count(), 0);
   await pressTile(front, 'Close tile');
   await until('the chat closed', async () => (await pane.locator('[data-chat]').count()) === chats);
   // The coordinator's chat is in front again. VI: Chat của agent điều phối lại hiện ra.
   await input().waitFor();
});

test('removing the worktree of a worker waiting for approval ends it, and no row stays waiting', async () => {
   await send('start a held worker in a child');
   await showLead('Held held-child started.');
   const running = coordinator().locator('[data-running-workers]');
   await running.getByRole('button', { name: '1 worker running' }).waitFor();
   const held = () => saved().then(({ workers }) => workers.find(({ name }) => name === 'held-child'));
   // Someone else cannot remove it: nothing is stopped and the worker stays open.
   // VI: Người khác không xoá được: không gì bị dừng và worker vẫn mở.
   const { worktreeId } = await held();
   assert.throws(() => cli('worktree', 'rm', worktreeId), /cannot tell which chat or terminal/);
   assert.ok(existsSync(worktreeId.slice(worktreeId.indexOf('::') + 2)));
   assert.equal((await held()).status, 'running');
   await running.getByRole('button', { name: '1 worker running' }).waitFor();
   await send('remove the worktree of held-child');
   await until('held child destroyed', async () => (await held()).status === 'destroyed');
   await running.waitFor({ state: 'detached' });
});

test('a coordinator on Full access starts a Full access worker, which ends even when its worktree cannot be removed', async () => {
   await pane.getByRole('button', { name: /Ask for approval/ }).first().click();
   await pane.getByRole('button', { name: /Full access/ }).click();
   await send('start a held worker in a child named full-child');
   await showLead('Held full-child started.');
   const full = () => saved().then(({ workers }) => workers.find(({ name }) => name === 'full-child'));
   const { chatId, worktreeId } = await full();
   const folderOf = worktreeId.slice(worktreeId.indexOf('::') + 2);
   // Full access writes without asking. VI: Full access ghi file mà không hỏi.
   await until('the file written without asking', async () => existsSync(join(folderOf, 'held.md')));
   // The journal is written a moment after each change. VI: Journal được ghi một lúc sau mỗi thay đổi.
   const mode = () =>
      readFile(join(profile, 'ai-chats', `${chatId}.json`), 'utf8').then((text) => JSON.parse(text).permissionMode, () => undefined);
   await until('the worker journal', async () => (await mode()) !== undefined);
   assert.equal(await mode(), 'bypassPermissions');
   // Less access for the coordinator is less for its worker, whose agent is told in the middle of its work; more is not passed on.
   // VI: Hạ quyền coordinator thì hạ cả worker, và agent của nó được báo ngay giữa lúc làm; nâng quyền thì không truyền xuống.
   const told = async () => (await readFile(join(home, 'claude.log'), 'utf8')).split('"mode":"default"').length;
   const before = await told();
   await coordinator().getByRole('button', { name: 'Full access' }).click();
   await pane.getByRole('button', { name: /Ask for approval/ }).last().click();
   await until('the worker lowered', async () => (await mode()) === 'default');
   assert.equal(await told(), before + 2);
   await coordinator().getByRole('button', { name: /Ask for approval/ }).click();
   await pane.getByRole('button', { name: /Full access/ }).last().click();
   await coordinator().getByRole('button', { name: 'Full access' }).waitFor();
   assert.equal(await mode(), 'default');
   // git keeps a worktree with an untracked file, yet the worker in it has ended.
   // VI: git giữ lại worktree có file chưa track, nhưng worker trong đó đã kết thúc.
   await send('remove the worktree of full-child');
   await coordinator().getByText(/Removed full-child: .*untracked/).waitFor();
   await until('full worker ended', async () => (await full()).status === 'ended');
   assert.ok(existsSync(folderOf));
   await rm(join(folderOf, 'held.md'));
   await send('remove the worktree of full-child');
   await until('full worker destroyed', async () => (await full()).status === 'destroyed');
});

test('a worker whose tests run in the background is woken when they end; one that stops without done is reported', async () => {
   await send('start a background worker bg-wake');
   await showLead('Background bg-wake started.');
   // Its turn ended with tests running: no report, then Flowie wakes it when they end and it says done.
   // VI: Lượt của nó kết thúc khi test đang chạy: không báo, rồi Flowie đánh thức nó khi test xong và nó báo xong.
   await showLead('Background tests passed.');
   const woken = (await saved()).mail.filter(({ fromName }) => fromName === 'bg-wake');
   assert.deepEqual(woken.map(({ type }) => type), ['done']);
   // This one goes on by itself when its tests end, then stops without `worker done`: it is not woken, and its
   // coordinator hears it stopped, with its last words.
   // VI: Worker này tự làm tiếp khi test xong, rồi dừng mà không `worker done`: không bị đánh thức, và coordinator được
   // VI: báo nó đã dừng, kèm lời cuối.
   await send('start a background worker bg-resume');
   await showLead('Background bg-resume started.');
   await showLead('Resumed by myself.');
   const { mail } = await saved();
   const resumed = mail.filter(({ fromName }) => fromName === 'bg-resume');
   assert.deepEqual(resumed.map(({ type }) => type), ['turn_ended']);
   assert.match(resumed[0].text, /without `flowie worker done`[\s\S]*Resumed by myself\./);
   assert.doesNotMatch(resumed[0].text, /Tests run in the background/);
   const log = await readFile(join(home, 'claude.log'), 'utf8');
   assert.match(log, /woken tests of bg-wake/);
   assert.doesNotMatch(log, /woken tests of bg-resume/);
});

test('the coordinator hears when the provider exits while a worker is waiting for background tests', async () => {
   await send('start a background worker bg-exit');
   await showLead('Background bg-exit started.');
   await showLead("The worker's turn failed");
   const mail = (await saved()).mail.filter(({ fromName }) => fromName === 'bg-exit');
   assert.deepEqual(mail.map(({ type }) => type), ['failed']);
   assert.doesNotMatch(await readFile(join(home, 'claude.log'), 'utf8'), /woken tests of bg-exit/);
});

test('a worker waiting on background tests is still woken after the app closes', async () => {
   await send('start a background worker bg-late');
   await showLead('Background bg-late started.');
   const late = async () => (await saved()).workers.find(({ name }) => name === 'bg-late');
   const turns = async () => {
      try {
         const journal = JSON.parse(await readFile(join(profile, 'ai-chats', `${(await late()).chatId}.json`), 'utf8'));
         return journal.records.filter(({ kind }) => kind === 'turn').length;
      } catch {
         return 0;
      }
   };
   // Its turn has ended with its tests still running when the app closes. Nothing else runs, so without the
   // pending work the daemon would leave after its few seconds of waiting, taking the tests along.
   // VI: Lượt của nó đã kết thúc với test vẫn chạy khi app đóng. Không còn gì khác chạy, nên nếu không tính việc đang
   // VI: chờ, daemon sẽ thoát sau vài giây chờ và mang theo cả test.
   await until('the turn ended', async () => (await turns()) >= 1);
   // The worker's tab may have come to the front since. VI: Tab của worker có thể đã lên trước từ lúc đó.
   await showLead('Background bg-late started.');
   // The coordinator's card says what it runs with, and that it is still at work. VI: Thẻ của coordinator cho biết nó chạy bằng gì, và nó vẫn đang làm.
   const card = coordinator().locator('[data-orchestration=started]', { hasText: 'bg-late' });
   assert.equal(await card.locator('[data-worker-model]').innerText(), 'Sonnet 5.5 · low · chosen');
   await card.locator('[data-worker-now=working]', { hasText: 'In background: tests of bg-late' }).waitFor();
   const started = (await readFile(join(home, 'claude.log'), 'utf8')).split('\n').filter((line) => line.startsWith('argv '));
   assert.ok(started.some((line) => /"--model[=",]+sonnet"/.test(line) && /"--effort[=",]+low"/.test(line)), 'Claude Code was started with both');
   assert.deepEqual([started.some((line) => line.includes('--strict-mcp-config') && line.includes('sonnet')), started.some((line) => !line.includes('--strict-mcp-config'))], [true, true], 'only --no-mcp workers leave the MCP servers out');
   await quitKeeping();
   await until(
      'done while the app is closed',
      async () => (await saved()).mail.some(({ fromName, type }) => fromName === 'bg-late' && type === 'done'),
      40_000
   );
   assert.match(await readFile(join(home, 'claude.log'), 'utf8'), /woken tests of bg-late/);
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
});

test('deleting the parent offers to delete its children too', async () => {
   const lead = deskLine(pane, 'Lead');
   await lead.hover();
   await lead.getByRole('button', { name: 'Worktree actions' }).click();
   await pane.getByRole('button', { name: 'Delete worktree…' }).click();
   await pane.getByRole('button', { name: 'Delete this and 2 child worktree(s)' }).click();
   await until(
      'all three gone',
      async () =>
         !existsSync(join(home, 'workspaces', 'acme-web', 'Lead-the-work')) &&
         !existsSync(join(home, 'workspaces', 'acme-web', 'api-part')) &&
         !existsSync(join(home, 'workspaces', 'acme-web', 'sql-part')),
      // Each folder is first searched for programs that use it, which is slow on a busy machine. VI: Mỗi thư mục được dò xem có chương trình nào đang dùng trước, việc này chậm khi máy bận.
      120_000
   );
   await quit();
});

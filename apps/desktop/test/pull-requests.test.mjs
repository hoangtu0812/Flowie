// Pull requests end to end with stand-ins for Claude Code and the GitHub CLI: Generate writes the commit
// message from the diff, Push & Create PR pushes the branch and opens its pull request into the base,
// the Checks panel lists the checks with their states, and the worktree card shows the pull request.
// VI: Pull request từ đầu tới cuối với bản giả của Claude Code và GitHub CLI: Generate viết commit message từ diff,
// VI: Push & Create PR đẩy nhánh và mở pull request vào nhánh gốc, panel Checks liệt kê các check cùng trạng thái,
// VI: và thẻ worktree hiện pull request.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { createRequire } from 'node:module';
import { endApp } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { callDaemon, newWorktree, openBranches, openRight, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = flowieServer();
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
         FLOWIE_CODEX_PATH: join(APP, 'test', 'fixtures', 'fake-codex.mjs'),
         FAKE_CODEX_LOG: join(home, 'codex.log'),
         FLOWIE_GH_PATH: join(APP, 'test', 'fixtures', 'fake-gh.mjs'),
         FLOWIE_GIT_HOSTING: 'github',
         FAKE_GH_STATE: join(home, 'gh.json'),
         FAKE_GH_CHECKS: JSON.stringify([
            { name: 'build', conclusion: 'SUCCESS', status: 'COMPLETED', detailsUrl: 'https://ci.example/build' },
            { name: 'test', conclusion: 'FAILURE', status: 'COMPLETED', detailsUrl: 'https://github.com/acme/web/actions/runs/42/job/99' },
            { name: 'lint', status: 'IN_PROGRESS' },
         ]),
         FLOWIE_MOBILE_PORT: String(PORT),
         FLOWIE_BOTS_DIR: join(home, 'bots'),
         FLOWIE_AUTOMATION_TICK_MS: '1000',
         FLOWIE_NOTIFY_LOG: join(home, 'notices.log'),
         FLOWIE_NOTIFY_GATHER_MS: '300',
         FLOWIE_NOTIFY_FOCUS: 'test',
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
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
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-pr-')));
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
   git(repository, 'config', 'user.email', 't@e.com');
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
         // An agent that cannot write a commit message, so Claude Code does. VI: Một agent không viết được lời commit, nên Claude Code viết.
         settings: { workspaceDir: join(home, 'workspaces'), defaultAgent: 'opencode' },
      })
   );
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');
});

after(() => endApp({ profile, running, server, folder: home }));

// Calls the daemon as the app does, to turn mobile on and make pairing codes.
// VI: Gọi daemon như app, để bật mobile và tạo mã ghép đôi.
const daemonCall = (method, ...args) => callDaemon(profile, app, method, ...args);




const scm = () => pane;
const commitBox = () => pane.getByPlaceholder(/Ctrl\+Enter/);

test('Generate writes the commit message from the diff, and the commit lands', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Promo VAT');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await openRight(pane);
   const folder = join(home, 'workspaces', 'acme-web', 'Promo-VAT');
   await writeFile(join(folder, 'promo.ts'), 'export const vatFirst = true;\n');
   await pane.getByText('promo.ts', { exact: true }).first().waitFor();
   await scm().getByText(/^Generate uses Claude Code: .* OpenCode only writes/).waitFor();
   await scm().getByRole('button', { name: /^Generate/ }).click();
   await until('the message', async () => /Apply VAT before EU promo discounts/.test(await commitBox().inputValue()));
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /oneshot \["-p".*"--tools","","--strict-mcp-config".*\] diff \d+ true/);
   await pane.getByRole('button', { name: /^Commit/ }).first().click();
   await pane.getByText('Apply VAT before EU promo discounts', { exact: true }).first().waitFor();
});

test('Push & Create PR pushes the branch and opens its pull request into the base', async () => {
   await scm().getByRole('button', { name: 'Push & Create PR' }).click();
   const dialog = pane.getByRole('dialog');
   await dialog.waitFor();
   assert.equal(await dialog.getByLabel('Title').inputValue(), 'Apply VAT before EU promo discounts');
   await dialog.getByLabel('Draft').check();
   await dialog.getByRole('button', { name: /Push & (create PR|tạo PR)/ }).click();
   await dialog.waitFor({ state: 'detached' });
   const { created } = JSON.parse(await readFile(join(home, 'gh.json'), 'utf8'));
   assert.equal(created.length, 1);
   assert.equal(created[0].title, 'Apply VAT before EU promo discounts');
   assert.equal(created[0].base, 'main');
   assert.equal(created[0].draft, true);
   assert.match(created[0].body, /- Apply VAT before EU promo discounts/);
   // The branch reached origin. VI: Nhánh đã lên origin.
   assert.match(execFileSync('git', ['-C', join(home, 'origin'), 'branch'], { encoding: 'utf8' }), new RegExp(created[0].head.replace(/[/]/g, '.')));
   await scm().locator('[data-pull-request="7"]').waitFor();
});

test('the Checks panel lists each check and the card shows the pull request', async () => {
   await pane.getByRole('button', { name: 'Checks', exact: true }).click();
   const checks = pane.locator('[data-checks]');
   for (const name of ['build', 'test', 'lint']) await checks.locator(`[data-check="${name}"]`).waitFor();
   assert.match(await checks.locator('[data-check="build"]').innerText(), /success/);
   assert.match(await checks.locator('[data-check="test"]').innerText(), /failure/);
   assert.match(await checks.locator('[data-check="lint"]').innerText(), /pending/);
   await openBranches(pane, 'acme-web');
   await pane.locator('[data-card-pr="7"]').waitFor();
   await pane.keyboard.press('Escape');
   await pane.locator('[data-branches-of]').waitFor({ state: 'detached' });
});

test('the panel lists the workflow runs; a run opens to its jobs, a job to its steps, and a step to its log', async () => {
   const file = join(home, 'gh.json');
   const run = (databaseId, workflowName, status, conclusion) => ({ databaseId, number: databaseId, workflowName, headBranch: 'main', status, conclusion, createdAt: new Date().toISOString(), url: `https://github.com/acme/web/actions/runs/${databaseId}` });
   const job = (databaseId, name) => ({ databaseId, name, status: 'completed', conclusion: 'success', steps: [{ number: 1, name: `Run ${name}`, status: 'completed', conclusion: 'success' }] });
   await writeFile(file, JSON.stringify({
      ...JSON.parse(await readFile(file, 'utf8')),
      workflows: [{ id: 5, name: 'ci' }, { id: 6, name: 'release' }],
      runs: [run(1, 'ci', 'completed', 'success'), run(3, 'release', 'in_progress', '')],
      jobs: { 1: [job(11, 'lint'), job(12, 'unit')] },
      logs: { 12: 'unit\tRun unit\t2026-12-25T01:00:00.1234567Z 42 tests passed\n' },
   }));
   const checks = pane.locator('[data-checks]');
   await checks.getByRole('button', { name: 'Refresh' }).click();
   const runs = checks.locator('[data-pipelines] [data-run]');
   await until('both runs, the running one first', async () => (await runs.evaluateAll((all) => all.map((one) => one.dataset.run))).join() === '3,1');
   assert.match(await runs.first().innerText(), /release\s+main\s+running/);
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'actions.png') });
   await runs.last().click();
   const view = checks.locator('[data-pipeline-run="1"]');
   await until('its jobs only', async () => (await view.locator('[data-step]').count()) === 2);
   await view.getByRole('button', { name: 'unit', exact: true }).click();
   await view.getByRole('button', { name: 'Run unit' }).click();
   await view.getByText('42 tests passed').waitFor();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'actions-log.png') });
   await view.getByRole('button', { name: 'Back to the runs' }).click();
});

test('a workflow run is drawn as a graph: what runs moves, what waits stands still, and a job leads to its row', async () => {
   const file = join(home, 'gh.json');
   const state = JSON.parse(await readFile(file, 'utf8'));
   const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
   const done = (databaseId, name, conclusion = 'success') => ({ databaseId, name, status: 'completed', conclusion, startedAt: ago(100), completedAt: ago(60), steps: [{ number: 1, name: `Run ${name}`, status: 'completed', conclusion }] });
   const now = { databaseId: 33, name: 'test (macos, 1)', status: 'in_progress', conclusion: '', startedAt: ago(75), steps: [{ number: 1, name: 'Tests', status: 'in_progress', conclusion: '', startedAt: ago(70) }] };
   await writeFile(file, JSON.stringify({
      ...state,
      file: 'jobs:\n  checked: {}\n  test:\n    needs: checked\n    strategy: {}\n  installer:\n    needs: checked\n  publish:\n    needs: [checked, test, installer]\n',
      jobs: { ...state.jobs, 3: [done(31, 'checked'), done(32, 'test (windows, 1)'), now, { databaseId: 34, name: 'installer', status: 'queued', conclusion: '', steps: [] }] },
   }));
   const checks = pane.locator('[data-checks]');
   await checks.locator('[data-run="3"]').click();
   const graph = checks.locator('[data-workflow-graph]');
   await graph.waitFor();
   const states = () => graph.locator('[data-job]').evaluateAll((all) => all.map((one) => `${one.dataset.job} ${one.dataset.state}`));
   assert.deepEqual(await states(), ['checked success', 'test pending', 'installer waiting', 'publish waiting']);
   assert.match(await graph.locator('[data-job="test"]').innerText(), /test\s+1\/2/);
   assert.deepEqual(await graph.locator('[data-edge]').evaluateAll((all) => all.map((one) => one.dataset.edge)), ['checked test', 'checked installer', 'test publish', 'installer publish']);
   const moves = (selector) => graph.locator(selector).first().evaluate((one) => getComputedStyle(one).animationName);
   assert.match(await moves('[data-job="test"] .light > i'), /^(spin|orbit)$/);
   assert.deepEqual([await graph.locator('[data-job="installer"] .light').count(), await moves('[data-edge="checked test"]'), await moves('[data-edge="test publish"]')], [0, 'graph-flow', 'none']);
   assert.match(await checks.locator('[data-step-id="33"]').innerText(), /1m \d+s/);
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'actions-graph.png') });
   await graph.locator('[data-job="checked"]').click();
   await checks.getByText('Run checked').waitFor();
   assert.equal(await checks.locator('[data-step-id="31"] button').evaluate((one) => one === document.activeElement), true);
   // It ends while one looks. VI: Nó chạy xong ngay lúc đang xem.
   await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), jobs: { 3: [done(31, 'checked'), done(32, 'test (windows, 1)'), done(33, 'test (macos, 1)'), done(34, 'installer'), done(35, 'publish')] } }));
   await until('every job passed', async () => (await states()).every((one) => one.endsWith('success')), 15_000);
   await checks.getByRole('button', { name: 'Back to the runs' }).click();
});

test('a failed check and the ticked comments go to the message box, and nothing is sent by itself', async () => {
   const state = JSON.parse(await readFile(join(home, 'gh.json'), 'utf8'));
   const said = (login, body) => ({ author: { login }, body });
   Object.assign(state, {
      log: 'test\tRun\t2026-12-24T01:02:03.1234567Z expected 0 rows, received 12\n',
      annotations: [{ path: 'src/promo.test.ts', start_line: 31, annotation_level: 'failure', message: 'expected 0 rows' }],
      threads: {
         data: {
            repository: {
               pullRequest: {
                  reviewThreads: {
                     nodes: [
                        { id: 'T1', isResolved: false, path: 'src/promo.ts', line: 42, comments: { nodes: [said('lan', 'Use the time zone.')] } },
                        { id: 'T2', isResolved: false, path: 'src/promo.ts', line: 50, comments: { nodes: [said('minh', 'Leave this one.')] } },
                     ],
                  },
                  reviews: { nodes: [] },
                  comments: { nodes: [] },
               },
            },
         },
      },
   });
   await writeFile(join(home, 'gh.json'), JSON.stringify(state));
   const checks = pane.locator('[data-checks]');
   await checks.getByRole('button', { name: 'Refresh' }).click();
   const notes = checks.locator('[data-review-notes]');
   await notes.getByText('Use the time zone.').waitFor();
   await notes.locator('label', { hasText: 'minh' }).getByRole('checkbox').uncheck();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'checks.png') });
   assert.equal(await checks.locator('[data-check="build"]').getByRole('button', { name: 'Fix' }).count(), 0);
   await checks.locator('[data-check="test"]').getByRole('button', { name: 'Fix' }).click();
   await until('the check in the box', async () => /Fix the failing check “test” of PR 7\.\n\n- `src\/promo\.test\.ts:31` expected 0 rows\n/.test(await input().inputValue()));
   await chat().locator('[data-attachment="test.log"]').waitFor();
   await notes.getByRole('button', { name: 'Give the agent 1 comment' }).click();
   await until('the comment in the box', async () => /- `src\/promo\.ts:42` lan: Use the time zone\.$/.test(await input().inputValue()));
   assert.doesNotMatch(await input().inputValue(), /Leave this one/);
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'checks-box.png') });
   assert.doesNotMatch(await readFile(join(home, 'fake.log'), 'utf8'), /failing check/);
   await quit();
});

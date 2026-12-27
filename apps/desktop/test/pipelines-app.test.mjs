// A project on Azure DevOps (DTD-2073, DTD-2074): every pipeline and its runs in the Checks tile, also when the
// branch has no pull request, the steps of a run with their logs, and a Git graph whose lanes and labels stay readable in a narrow tile.
// VI: Dự án trên Azure DevOps (DTD-2073, DTD-2074): mọi pipeline và lượt chạy trong ô Checks, kể cả khi nhánh
// VI: không có pull request, các bước của một lượt kèm log, và sơ đồ Git có làn và nhãn vẫn dễ đọc trong ô hẹp.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

let work, pane, folder;
const PROJECT = '8ce5b9e9-0945-4831-a8f7-1aa1dca10f4f';
const at = `project=${PROJECT} buildId=2`;
const part = (id, parentId, type, name, order, more) => ({ id, parentId, type, name, order, state: 'completed', result: 'succeeded', ...more });
const took = (seconds) => ({ startTime: '2026-12-25T01:00:00Z', finishTime: new Date(Date.parse('2026-12-25T01:00:00Z') + seconds * 1000).toISOString() });
const run = (id, name, branch, more) => ({
   id, buildNumber: `20261225.${id}`, definition: { id: name.length, name }, project: { id: PROJECT }, sourceBranch: branch, status: 'completed', result: 'succeeded',
   queueTime: new Date(Date.now() - id * 3_600_000).toISOString(), url: `https://dev.azure.com/bsr/${PROJECT}/_apis/build/Builds/${id}`, ...more,
});
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const scheme of ['light', 'dark']) {
      await work.theme(scheme);
      await pane.waitForTimeout(500);
      await work.shot(`${name}-${scheme}`);
   }
   await work.theme('light');
};

before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-az-app-'));
   writeFileSync(join(folder, 'az.json'), JSON.stringify({
      created: [],
      runs: [
         run(1, 'WEB - TEST SERVER', 'refs/heads/main', { status: 'inProgress', result: null }),
         run(2, 'WEB - PULL REQUEST', 'refs/pull/300/merge', { result: 'failed' }),
         run(3, 'WEB - TEST SERVER', 'refs/heads/develop'),
         ...Array.from({ length: 30 }, (_one, index) => run(index + 10, 'WEB - TEST SERVER', 'refs/heads/develop')),
      ],
      pipelines: ['WEB - PULL REQUEST', 'WEB - TEST SERVER', 'WEB - PRODUCTION SERVER'].map((name) => ({ id: name.length, name })),
      rest: {
         [`timeline ${at}`]: {
            records: [
               part('s1', null, 'Stage', 'Kiểm thử', 1, { refName: 'CI', result: 'failed', ...took(305) }),
               part('p1', 's1', 'Phase', 'Kiểm thử backend và frontend', 1, { result: 'failed' }),
               part('j1', 'p1', 'Job', 'Kiểm thử backend và frontend', 1, { result: 'failed', ...took(300) }),
               part('t1', 'j1', 'Task', 'Checkout web@develop', 1, { log: { id: 4 }, ...took(6) }),
               part('t2', 'j1', 'Task', 'Kiểm tra lint và test', 2, { result: 'failed', log: { id: 5 }, ...took(270) }),
               part('t3', 'j1', 'Task', 'Tải kết quả test', 3, { result: 'skipped' }),
               part('s2', null, 'Stage', 'Build và push ACR', 2, { refName: 'Build_ACR', result: 'skipped' }),
               part('p2', 's2', 'Phase', 'Build image', 1, { result: 'skipped' }),
            ],
         },
         [`logs ${at} logId=1`]: { value: ['stages:', '- stage: CI', '  displayName: Kiểm thử', '- stage: Build_ACR', '  displayName: Build và push ACR', '  dependsOn:', '  - CI'] },
         [`logs ${at} logId=4`]: { value: ['2026-12-25T01:00:00.1234567Z ##[section]Starting: Checkout', '2026-12-25T01:00:06.1234567Z HEAD is now at 991363b'] },
         [`logs ${at} logId=5`]: {
            value: [...Array.from({ length: 300 }, (_one, index) => `2026-12-25T01:01:00.1234567Z test ${index} passed`), '2026-12-25T01:04:00.1234567Z ##[error]orders.spec.ts: expected 200, got 500', '2026-12-25T01:04:01.1234567Z ##[section]Finishing: test'],
         },
      },
   }));
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'git', label: 'Git' }, { contentType: 'checks', label: 'Checks' }],
      env: { FLOWIE_AZ_PATH: join(APP, 'test', 'fixtures', 'fake-az.mjs'), FLOWIE_GIT_HOSTING: 'azure', FAKE_AZ_STATE: join(folder, 'az.json') },
      make: (repository, git) => {
         const commit = (message) => git('commit', '-q', '--allow-empty', '-m', message);
         // Far down, twelve branches side by side. VI: Ở xa phía dưới, mười hai nhánh nằm cạnh nhau.
         commit('first version');
         for (let index = 0; index < 12; index++) {
            git('checkout', '-q', '-b', `old-${index}`, 'main');
            commit(`old work ${index}`);
         }
         git('checkout', '-q', 'main');
         for (let index = 0; index < 12; index++) git('merge', '-q', '--no-ff', '-m', `merge old work ${index}`, `old-${index}`), git('branch', '-q', '-D', `old-${index}`);
         for (let index = 0; index < 60; index++) commit(`fix(work): step ${index} of the plan`);
         git('checkout', '-q', '-b', 'fix/DTD-2035-transfer');
         commit('fix(work): DTD-2035 transfer the order');
         git('checkout', '-q', 'main');
         git('merge', '-q', '--no-ff', '-m', 'Merged PR 636: fix(work): transfer the order', 'fix/DTD-2035-transfer');
         git('clone', '-q', '--bare', repository, join(repository, '..', 'web'));
         git('remote', 'add', 'origin', join(repository, '..', 'web').replaceAll('\\', '/'));
         git('fetch', '-q');
         git('branch', '-q', '-u', 'origin/main', 'main');
      },
   });
   ({ pane } = work);
});
after(async () => {
   await work?.end();
   if (folder) await rm(folder, { recursive: true, force: true });
});

test('a branch without a pull request still shows every pipeline and their runs, one by one and older ones too', async () => {
   const section = pane.locator('[data-pipelines]');
   const runs = section.locator('[data-run]');
   await until('the runs', async () => (await runs.count()) === 25);
   const texts = await runs.allInnerTexts();
   assert.match(texts[0], /WEB - TEST SERVER\s+main\s+running/);
   assert.match(texts[1], /WEB - PULL REQUEST\s+PR 300/);
   assert.deepEqual(await section.getByRole('group').getByRole('button').allInnerTexts(), ['All', 'WEB - PRODUCTION SERVER', 'WEB - PULL REQUEST', 'WEB - TEST SERVER']);
   await shot('pipelines');
   await section.getByRole('button', { name: 'Load more' }).click();
   await until('the older runs', async () => (await runs.count()) === 33);
   await section.getByRole('group').getByRole('button', { name: 'WEB - PRODUCTION SERVER' }).click();
   await section.getByText('No runs yet.').waitFor();
   await section.getByRole('group').getByRole('button', { name: 'WEB - PULL REQUEST' }).click();
   await until('its one run', async () => (await runs.count()) === 1);
});

test('a failed run opens at the log of its failed step, and any step’s log opens with one press', async () => {
   await pane.locator('[data-pipelines] [data-run="2"]').click();
   const view = pane.locator('[data-pipeline-run]');
   const log = view.locator('[data-pipeline-log]');
   const error = log.locator('[data-error]');
   await error.waitFor();
   assert.equal(await error.innerText(), 'orders.spec.ts: expected 200, got 500');
   const [box, line] = [await log.boundingBox(), await error.boundingBox()];
   assert.ok(line.y >= box.y && line.y < box.y + box.height, 'the error is in sight');
   assert.equal(await view.locator('[data-step]').count(), 7);
   assert.equal(await view.getByRole('button', { name: /Build image/ }).isDisabled(), true);
   const graph = view.locator('[data-workflow-graph]');
   await graph.waitFor();
   assert.deepEqual(await graph.locator('[data-job]').evaluateAll((all) => all.map((one) => `${one.innerText.split('\n')[0]} ${one.dataset.state}`)), ['Kiểm thử failure', 'Build và push ACR skipped']);
   assert.deepEqual(await graph.locator('[data-edge]').evaluateAll((all) => all.map((one) => one.dataset.edge)), ['CI Build_ACR']);
   await shot('pipeline-log');
   await graph.locator('[data-job="CI"]').click();
   assert.equal(await view.locator('[data-step-id="j1"] button').first().evaluate((one) => one === document.activeElement), true);
   await view.getByRole('button', { name: /Checkout web@develop/ }).click();
   await log.getByText('HEAD is now at 991363b').waitFor();
   assert.equal(await log.count(), 1);
   await view.getByRole('button', { name: 'Back to the runs' }).click();
   await until('the runs of the chosen pipeline', async () => (await pane.locator('[data-pipelines] [data-run]').count()) === 1);
});

test('the lanes take the room the rows in view need, and a branch with its remote is one label', async () => {
   const git = pane.locator('[data-git]');
   const width = () => git.locator('[data-commit] > svg').first().evaluate((one) => one.width.baseVal.value);
   await git.locator('[data-ref="branch"]', { hasText: 'fix/DTD-2035-transfer' }).locator('[data-on-remote]').waitFor();
   assert.equal(await git.locator('[data-ref="head"] [data-on-remote]').count(), 1);
   await until('two lanes at the top', async () => (await width()) < 100);
   await shot('git-graph');
   const list = git.getByRole('listbox');
   await list.evaluate((one) => one.scrollTo(0, one.scrollHeight));
   await until('twelve lanes at the bottom', async () => (await width()) > 150);
   await list.evaluate((one) => one.scrollTo(0, 0));
   await until('narrow again', async () => (await width()) < 100);
});

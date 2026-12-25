// A project on Azure DevOps in Developer mode (DTD-2073): the repository's pipeline runs in the Checks tile, also when the branch
// has no pull request, and a Git graph whose lanes and labels stay readable in a narrow tile.
// VI: Dự án trên Azure DevOps ở Developer mode (DTD-2073): các lượt chạy pipeline của repository trong ô Checks, kể cả khi nhánh
// VI: không có pull request, và sơ đồ Git có làn và nhãn vẫn dễ đọc trong ô hẹp.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

let work, pane, folder;
const run = (id, name, branch, more) => ({
   id, buildNumber: `20261225.${id}`, definition: { name }, repository: { name: 'web' }, sourceBranch: branch, status: 'completed', result: 'succeeded',
   queueTime: new Date(Date.now() - id * 3_600_000).toISOString(), url: `https://dev.azure.com/bsr/p1/_apis/build/Builds/${id}`, ...more,
});
const mode = (name) => pane.locator('[data-mode]').getByRole('button', { name, exact: true }).click();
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
      ],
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

test('a branch without a pull request still shows the pipeline runs of the repository', async () => {
   await mode('Developer');
   const runs = pane.locator('[data-pipelines] button');
   await until('the runs', async () => (await runs.count()) === 3);
   const texts = await runs.allInnerTexts();
   assert.match(texts[0], /WEB - TEST SERVER\s+main\s+running/);
   assert.match(texts[1], /WEB - PULL REQUEST\s+PR 300/);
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

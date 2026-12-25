// Pull requests on Azure DevOps without the app, with a stand-in for `az`: the branch is pushed, the pull
// request opens into the base with a title that holds shell characters untouched, and its policies come
// back as checks.
// VI: Pull request trên Azure DevOps không cần app, với bản giả của `az`: nhánh được đẩy lên, pull request mở vào
// VI: nhánh gốc với tiêu đề chứa ký tự shell được giữ nguyên, và các policy trở thành checks.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const require = createRequire(import.meta.url);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let home;

after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));

test('Azure DevOps: push, create the pull request without a shell, and read its policies as checks', async () => {
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-az-')));
   const origin = join(home, 'origin.git');
   git(home, 'init', '-q', '--bare', '-b', 'main', origin);
   const work = join(home, 'work');
   git(home, 'clone', '-q', origin, work);
   git(work, 'config', 'user.name', 'T');
   git(work, 'config', 'user.email', 't@e.com');
   git(work, 'commit', '-q', '--allow-empty', '-m', 'first');
   git(work, 'push', '-q', 'origin', 'main');
   git(work, 'checkout', '-q', '-b', 'fix/vat');
   await writeFile(join(work, 'vat.ts'), 'export {};\n');
   git(work, 'add', '.');
   git(work, 'commit', '-q', '-m', 'Fix VAT');
   process.env.FLOWIE_GIT_HOSTING = 'azure';
   process.env.FLOWIE_AZ_PATH = join(APP, 'test', 'fixtures', 'fake-az.mjs');
   process.env.FAKE_AZ_STATE = join(home, 'az.json');
   const { createPullRequest, pullRequestOf } = require('../dist/ai/hosting.js');
   assert.deepEqual(await pullRequestOf(work, 'fix/vat'), { hosting: 'azure' });
   const title = 'Fix VAT & "promo" | $(whoami) %PATH%';
   const view = await createPullRequest(work, { title, body: '- Fix VAT', base: 'origin/main', draft: true });
   const { created } = JSON.parse(await readFile(join(home, 'az.json'), 'utf8'));
   assert.deepEqual(created[0], { source: 'fix/vat', target: 'main', title, description: '- Fix VAT', draft: true });
   assert.match(git(origin, 'branch'), /fix\/vat/);
   assert.equal(view.pr.number, 42);
   assert.equal(view.pr.state, 'draft');
   assert.equal(view.pr.url, 'https://dev.azure.com/bsr/web/_git/web/pullrequest/42');
   assert.deepEqual(view.pr.checks, [
      { name: 'Build', state: 'success', rerun: undefined, url: 'https://dev.azure.com/bsr/web/_build/results?buildId=9' },
      { name: 'Minimum reviewers', state: 'pending', rerun: undefined, url: undefined },
   ]);
});

test('Azure Pipelines: the runs of this repository only, whichever branch they are for', async () => {
   const work = join(home, 'work');
   const run = (id, repository, more) => ({
      id, buildNumber: `20261225.${id}`, definition: { name: 'CI' }, repository: { name: repository }, sourceBranch: 'refs/heads/feat/a', status: 'completed', result: 'succeeded',
      queueTime: '2026-12-25T01:00:00.204856+00:00', url: `https://dev.azure.com/bsr/p1/_apis/build/Builds/${id}`, ...more,
   });
   const runs = [
      run(1, 'My Web', { status: 'inProgress', result: null }),
      run(2, 'other'),
      run(3, 'My Web', { sourceBranch: 'refs/pull/300/merge', result: 'partiallySucceeded' }),
      run(4, 'My Web', { result: 'canceled' }),
      run(5, 'My Web'),
   ];
   await writeFile(process.env.FAKE_AZ_STATE, JSON.stringify({ created: [], runs }));
   const { pipelineRuns } = require('../dist/ai/hosting.js');
   git(work, 'remote', 'set-url', 'origin', 'https://me@dev.azure.com/bsr/web/_git/My%20Web');
   const found = await pipelineRuns(work);
   assert.deepEqual(found.map(({ id, state, branch, pr }) => [id, state, branch, pr]), [
      [1, 'pending', 'feat/a', undefined],
      [3, 'failure', 'refs/pull/300/merge', '300'],
      [4, 'skipped', 'feat/a', undefined],
      [5, 'success', 'feat/a', undefined],
   ]);
   assert.equal(found[0].url, 'https://dev.azure.com/bsr/p1/_build/results?buildId=1');
});

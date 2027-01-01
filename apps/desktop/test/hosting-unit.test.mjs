// Pull requests on Azure DevOps without the app, with a stand-in for `az`: the branch is pushed, the pull
// request opens into the base with a title that holds shell characters untouched, and its policies come
// back as checks.
// VI: Pull request trên Azure DevOps không cần app, với bản giả của `az`: nhánh được đẩy lên, pull request mở vào
// VI: nhánh gốc với tiêu đề chứa ký tự shell được giữ nguyên, và các policy trở thành checks.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const require = createRequire(import.meta.url);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let home;

after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));

test('git that cannot answer is not a project without a service', async () => {
   const { hostingKnown, hostingOf } = require('../dist/ai/hosting.js');
   const forced = process.env.FLOWIE_GIT_HOSTING;
   delete process.env.FLOWIE_GIT_HOSTING;
   const place = await realpath(await mkdtemp(join(tmpdir(), 'flowie-hosting-')));
   try {
      assert.deepEqual([await hostingKnown(join(place, 'gone')), await hostingOf(join(place, 'gone'))], [undefined, 'none']);
      git(place, 'init', '-q');
      assert.equal(await hostingKnown(place), 'none');
      git(place, 'remote', 'add', 'origin', 'https://github.com/acme/web.git');
      assert.equal(await hostingKnown(place), 'github');
      git(place, 'remote', 'set-url', 'origin', 'https://git.example.com/acme/web.git');
      assert.equal(await hostingKnown(place), 'none');
   } finally {
      if (forced !== undefined) process.env.FLOWIE_GIT_HOSTING = forced;
      await rm(place, { recursive: true, force: true, maxRetries: 5 });
   }
});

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

const PROJECT = '8ce5b9e9-0945-4831-a8f7-1aa1dca10f4f';

test('Azure Pipelines: every pipeline and its runs, whichever branch they are for', async () => {
   const work = join(home, 'work');
   const run = (id, pipeline, more) => ({
      id, buildNumber: `20261225.${id}`, definition: { id: pipeline, name: `P${pipeline}` }, project: { id: PROJECT }, sourceBranch: 'refs/heads/feat/a', status: 'completed', result: 'succeeded',
      queueTime: '2026-12-25T01:00:00.204856+00:00', url: `https://dev.azure.com/bsr/${PROJECT}/_apis/build/Builds/${id}`, ...more,
   });
   const runs = [run(1, 6, { status: 'inProgress', result: null }), run(3, 7, { sourceBranch: 'refs/pull/300/merge', result: 'partiallySucceeded' }), run(4, 6, { result: 'canceled' }), run(5, 7)];
   await writeFile(process.env.FAKE_AZ_STATE, JSON.stringify({ created: [], runs, pipelines: [{ id: 7, name: 'P7' }, { id: 6, name: 'P6' }, { id: 9, name: 'Never ran' }] }));
   const { pipelinesOf } = require('../dist/ai/hosting.js');
   const found = await pipelinesOf(work, 4);
   assert.deepEqual(found.all.map(({ name }) => name), ['Never ran', 'P6', 'P7']);
   assert.deepEqual(found.runs.map(({ id, state, branch, pr }) => [id, state, branch, pr]), [
      [1, 'pending', 'feat/a', undefined],
      [3, 'failure', 'refs/pull/300/merge', '300'],
      [4, 'skipped', 'feat/a', undefined],
      [5, 'success', 'feat/a', undefined],
   ]);
   assert.equal(found.runs[0].url, `https://dev.azure.com/bsr/${PROJECT}/_build/results?buildId=1`);
   assert.equal(found.more, true);
   assert.deepEqual((await pipelinesOf(work, 4, 7)).runs.map(({ id }) => id), [3, 5]);
});

test('Azure Pipelines: a run’s steps in order, without what has no name of its own, and a step’s log', async () => {
   const work = join(home, 'work');
   const one = (id, parentId, type, name, order, more) => ({ id, parentId, type, name, order, state: 'completed', result: 'succeeded', ...more });
   const records = [
      one('t2', 'j1', 'Task', 'Kiểm thử', 2, { result: 'failed', log: { id: 5 }, startTime: '2026-12-25T01:00:00Z', finishTime: '2026-12-25T01:00:42Z' }),
      one('t1', 'j1', 'Task', 'Checkout', 1, { log: { id: 4 } }),
      one('j1', 'p1', 'Job', 'Build', 1, { result: 'failed' }),
      one('p1', 's1', 'Phase', 'Build', 1, { result: 'failed', log: { id: 3 } }),
      one('c1', 's1', 'Checkpoint', 'Checkpoint', null),
      one('s2', null, 'Stage', 'Deploy', 2, { result: 'skipped' }),
      one('p2', 's2', 'Phase', 'Deploy DEV', 1, { result: 'skipped' }),
      one('s1', null, 'Stage', '__default', 1, { result: 'failed' }),
   ];
   const at = `project=${PROJECT} buildId=3`;
   await writeFile(process.env.FAKE_AZ_STATE, JSON.stringify({ created: [], rest: { [`timeline ${at}`]: { records }, [`logs ${at} logId=5`]: { value: ['2026-12-25T01:00:00.1234567Z \u001b[31mđỏ\u001b[0m', '2026-12-25T01:00:01.1234567Z ##[error]hỏng'] } } }));
   const { pipelineLog, pipelineSteps } = require('../dist/ai/hosting.js');
   assert.deepEqual((await pipelineSteps(work, PROJECT, 3)).map(({ name, kind, depth, state, tookMs, log }) => [name, kind, depth, state, tookMs, log]), [
      ['Build', 'job', 0, 'failure', undefined, undefined],
      ['Checkout', 'step', 1, 'success', undefined, 4],
      ['Kiểm thử', 'step', 1, 'failure', 42_000, 5],
      ['Deploy', 'stage', 0, 'skipped', undefined, undefined],
      ['Deploy DEV', 'job', 1, 'skipped', undefined, undefined],
   ]);
   assert.deepEqual(await pipelineLog(work, PROJECT, 3, 5, 'Kiểm thử'), { lines: ['đỏ', '##[error]hỏng'], cut: false });
   await assert.rejects(pipelineSteps(work, 'x --output y', 3), /Not a pipeline run/);

   // The same for a phone (DTD-2306), which gets only the end of a long log. VI: Tương tự cho điện thoại (DTD-2306), nơi chỉ nhận phần cuối của log dài.
   const { phoneRunLog, phoneRuns, phoneRunSteps } = require('../dist/mobile/phone.js');
   assert.deepEqual((await phoneRunSteps(work, PROJECT, '3')).map(({ name }) => name), ['Build', 'Checkout', 'Kiểm thử', 'Deploy', 'Deploy DEV']);
   await writeFile(process.env.FAKE_AZ_STATE, JSON.stringify({ created: [], rest: { [`logs ${at} logId=5`]: { value: ['first', ...Array.from({ length: 2000 }, () => 'x'.repeat(3000))] } } }));
   const { lines, cut } = await phoneRunLog(work, PROJECT, 3, 5, 'Kiểm thử');
   assert.deepEqual([lines.length, lines[0].length, cut], [2000, 1001, true]);
   const without = process.env.FLOWIE_AZ_PATH;
   process.env.FLOWIE_AZ_PATH = join(home, 'no-such-az');
   const asked = await phoneRuns(work);
   process.env.FLOWIE_AZ_PATH = without;
   assert.deepEqual([asked.hosting, asked.runs, asked.more, typeof asked.problem.vi, typeof asked.problem.en], ['azure', [], false, 'string', 'string']);
});

test('GitHub Actions: what runs now comes first, a job holds its steps, and a step has its part of the job’s log', async () => {
   process.env.FLOWIE_GIT_HOSTING = 'github';
   process.env.FLOWIE_GH_PATH = join(APP, 'test', 'fixtures', 'fake-gh.mjs');
   process.env.FAKE_GH_STATE = join(home, 'gh.json');
   const work = join(home, 'work');
   const run = (databaseId, workflowName, status, conclusion) => ({ databaseId, number: databaseId + 100, workflowName, headBranch: 'main', status, conclusion, createdAt: '2026-12-25T01:00:00Z', startedAt: '2026-12-25T01:00:10Z', updatedAt: '2026-12-25T01:01:10Z', url: `https://github.com/acme/web/actions/runs/${databaseId}` });
   const times = { startedAt: '2026-12-25T01:00:00Z', completedAt: '2026-12-25T01:00:42Z' };
   await writeFile(process.env.FAKE_GH_STATE, JSON.stringify({
      created: [],
      workflows: [{ id: 6, name: 'release' }, { id: 5, name: 'ci' }],
      runs: [run(1, 'ci', 'completed', 'success'), run(2, 'ci', 'completed', 'cancelled'), run(3, 'release', 'in_progress', ''), run(4, 'ci', 'completed', 'failure')],
      jobs: {
         4: [
            { databaseId: 41, name: 'test', status: 'completed', conclusion: 'failure', ...times, steps: [{ number: 1, name: 'Set up job', status: 'completed', conclusion: 'success' }, { number: 2, name: 'Run tests', status: 'completed', conclusion: 'failure', ...times }, { number: 3, name: 'Upload', status: 'completed', conclusion: 'skipped' }] },
            { databaseId: 42, name: 'build', status: 'in_progress', conclusion: '', startedAt: times.startedAt, completedAt: '0001-01-01T00:00:00Z', steps: [{ number: 1, name: 'Set up job', status: 'completed', conclusion: 'success' }] },
         ],
      },
      logs: { 41: 'test\tSet up job\t\ufeff2026-12-25T01:00:00.1234567Z ready\ntest\tRun tests\t2026-12-25T01:00:01.1234567Z ##[error]expected 1\n', 43: 'test\tUNKNOWN STEP\t2026-12-25T01:00:00.1234567Z all of it\n' },
      jobLogs: { 44: '2026-12-25T01:00:00.1234567Z ended before its run\n' },
   }));
   const { pipelineLog, pipelinePlan, pipelinesOf, pipelineSteps } = require('../dist/ai/hosting.js');
   const found = await pipelinesOf(work, 25);
   assert.deepEqual(found.all.map(({ name }) => name), ['ci', 'release']);
   assert.deepEqual(found.runs.map(({ id, state, number }) => [id, state, number]), [[3, 'pending', '#103'], [1, 'success', '#101'], [2, 'skipped', '#102'], [4, 'failure', '#104']]);
   assert.deepEqual(found.runs.map(({ tookMs }) => tookMs), [undefined, 60_000, 60_000, 60_000]);
   assert.deepEqual((await pipelinesOf(work, 25, 6)).runs.map(({ id }) => id), [3]);
   assert.deepEqual((await pipelineSteps(work, '', 4)).map(({ name, kind, state, tookMs, log }) => [name, kind, state, tookMs, log]), [
      ['test', 'job', 'failure', 42_000, undefined],
      ['Set up job', 'step', 'success', undefined, 41],
      ['Run tests', 'step', 'failure', 42_000, 41],
      ['Upload', 'step', 'skipped', undefined, undefined],
      ['build', 'job', 'pending', undefined, undefined],
      ['Set up job', 'step', 'success', undefined, undefined],
   ]);
   assert.equal((await pipelineSteps(work, '', 4)).find(({ name }) => name === 'build').since, Date.parse(times.startedAt));
   // The run has no file in this repository, then it has one. VI: Lượt chạy không có file trong repository này, rồi có.
   assert.deepEqual(await pipelinePlan(work, '', 4), []);
   await writeFile(process.env.FAKE_GH_STATE, JSON.stringify({ ...JSON.parse(await readFile(process.env.FAKE_GH_STATE, 'utf8')), file: 'jobs:\n  test:\n    name: Unit ${{ matrix.os }}\n  build:\n    needs: test\n  ship:\n    needs: [test, build, gone]\n' }));
   assert.deepEqual(await pipelinePlan(work, '', 4), [{ kind: 'job', key: 'test', name: 'Unit ${{ matrix.os }}', needs: [] }, { kind: 'job', key: 'build', name: 'build', needs: ['test'] }, { kind: 'job', key: 'ship', name: 'ship', needs: ['test', 'build'] }]);
   assert.deepEqual((await pipelineLog(work, '', 4, 41, 'Run tests')).lines, ['##[error]expected 1']);
   assert.deepEqual((await pipelineLog(work, '', 4, 43, 'Run tests')).lines, ['all of it']);
   assert.deepEqual((await pipelineLog(work, '', 4, 44, 'Run tests')).lines, ['ended before its run']);
});

test('the pull requests of a list: whole title, author and checks, from the project that gh named', async () => {
   process.env.FLOWIE_GIT_HOSTING = 'github';
   process.env.FLOWIE_GH_PATH = join(APP, 'test', 'fixtures', 'fake-gh.mjs');
   process.env.FAKE_GH_STATE = join(home, 'gh-rows.json');
   const { pullRowsOf } = require('../dist/ai/hosting.js');
   const row = (number, author, state, ...nodes) => ({ number, title: `title ${number}`, state, author, commits: { nodes: [{ commit: { statusCheckRollup: nodes.length ? { contexts: { nodes } } : null } }] } });
   const [good, bad, runs] = [{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { status: 'COMPLETED', conclusion: 'FAILURE' }, { status: 'IN_PROGRESS', conclusion: null }];
   await writeFile(process.env.FAKE_GH_STATE, JSON.stringify({ rows: { data: { repository: { p7: row(7, { login: 'mai', name: 'Mai Tran' }, 'OPEN', good, bad, runs, { state: 'SUCCESS' }), p6: row(6, { login: 'bot' }, 'MERGED'), p5: row(5, null, 'CLOSED', good) } } } }));
   assert.deepEqual(await pullRowsOf(join(home, 'work'), 'acme/web', [7, 6, 5]), [
      { number: 7, title: 'title 7', author: 'Mai Tran', state: 'open', failed: 1, running: 1, passed: 2 },
      { number: 6, title: 'title 6', author: 'bot', state: 'merged', failed: 0, running: 0, passed: 0 },
      { number: 5, title: 'title 5', author: 'ghost', state: 'closed', failed: 0, running: 0, passed: 1 },
   ]);
   const asked = (await readFile(`${process.env.FAKE_GH_STATE}.asked`, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
   assert.deepEqual(asked[0].slice(2, 6), ['-f', 'owner=acme', '-f', 'name=web']);
   assert.match(asked[0].at(-1), /p7:pullRequest\(number:7\)/);
   // Nothing is asked about words that are not a project and numbers. VI: Chữ không phải dự án và số thì không hỏi gì.
   assert.deepEqual([await pullRowsOf(home, 'acme/web/x', [7]), await pullRowsOf(home, 'acme/web', ['7) { id }', 0])], [[], []]);
   assert.equal((await readFile(`${process.env.FAKE_GH_STATE}.asked`, 'utf8')).trim().split('\n').length, 1);
});

test('an Azure pipeline: a stage waits for the one before it unless it says otherwise, and one stage gives its jobs', () => {
   const { stagesOf } = require('../dist/ai/workflow-plan.js');
   const said = (file) => stagesOf(file).map(({ kind, key, name, needs }) => [kind, key, name, needs.join()].join(' | '));
   assert.deepEqual(said('stages:\n- stage: CI\n  displayName: Kiểm thử\n- stage: Build\n- stage: Scan\n  dependsOn: []\n- stage: Deploy\n  dependsOn:\n  - Build\n  - Scan\n'), ['stage | CI | Kiểm thử | ', 'stage | Build | Build | CI', 'stage | Scan | Scan | ', 'stage | Deploy | Deploy | Build,Scan']);
   assert.deepEqual(said('stages:\n- stage: __default\n  jobs:\n  - job: A\n  - deployment: B\n    dependsOn: A\n'), ['job | A | A | ', 'job | B | B | A']);
   assert.deepEqual(said('jobs:\n- job: A\n- job: B\n'), ['job | A | A | ', 'job | B | B | ']);
   assert.deepEqual(said('steps:\n- script: echo\n'), []);
   assert.deepEqual(said('Preparing the build'), []);
});

test('a phone merges only what it showed, once every check passed, on GitHub and on Azure DevOps', async () => {
   const work = join(home, 'work');
   const { phoneMerge, phonePull } = require('../dist/mobile/phone.js');
   const [head, newer] = ['a'.repeat(40), 'b'.repeat(40)];
   const created = [{ number: 7, head: 'fix/vat', source: 'fix/vat', base: 'main', title: 'Fix VAT', draft: false }];
   const merge = (branch = 'fix/vat', at = head, how = 'squash') => phoneMerge(work, branch, at, how);

   process.env.FLOWIE_GIT_HOSTING = 'github';
   process.env.FLOWIE_GH_PATH = join(APP, 'test', 'fixtures', 'fake-gh.mjs');
   process.env.FAKE_GH_STATE = join(home, 'gh-merge.json');
   const github = (more) => writeFile(process.env.FAKE_GH_STATE, JSON.stringify({ created, ...more }));
   const run = 'https://github.com/a/b/actions/runs/42/job/9';
   await github({
      checks: [{ name: 'build', conclusion: 'SUCCESS' }, { name: 'test', conclusion: 'FAILURE', detailsUrl: run }, { name: 'lint', status: 'IN_PROGRESS' }],
      reviews: [{ author: { login: 'lan' }, state: 'APPROVED' }, { author: { login: 'huy' }, state: 'CHANGES_REQUESTED' }, { author: null, state: 'COMMENTED' }],
      reviewRequests: [{ login: 'mai' }, { name: 'Core team', slug: 'core' }],
   });
   const { branch, pr } = await phonePull(work);
   assert.deepEqual([branch, pr.number, pr.base, pr.head], ['fix/vat', 7, 'main', head]);
   assert.deepEqual(pr.checks.map(({ name, state, again }) => [name, state, again]), [['build', 'success', false], ['test', 'failure', true], ['lint', 'pending', false]]);
   assert.deepEqual(pr.reviews.map(({ who, state }) => `${who} ${state}`), ['lan approved', 'huy changes', 'mai waiting', 'Core team waiting']);
   await assert.rejects(merge(), /“test” fails/);
   await github({ checks: [{ name: 'build', conclusion: 'SUCCESS' }, { name: 'lint', status: 'IN_PROGRESS' }] });
   await assert.rejects(merge(), /“lint” has not finished/);
   await github({ checks: [{ name: 'build', conclusion: 'SUCCESS' }, { name: 'docs', conclusion: 'SKIPPED' }] });
   await assert.rejects(merge('fix/vat', newer), /new commit/);
   await assert.rejects(merge('fix/vat', ''), /new commit/);
   await assert.rejects(merge('main'), /branch just changed/);
   await assert.rejects(merge('fix/vat', head, 'squash --admin'), /Not a way/);
   assert.equal(JSON.parse(await readFile(process.env.FAKE_GH_STATE, 'utf8')).merged, undefined, 'nothing was merged');
   assert.equal((await merge()).pr.state, 'merged');
   assert.deepEqual(JSON.parse(await readFile(process.env.FAKE_GH_STATE, 'utf8')).merged, ['pr', 'merge', '7', '--squash', '--match-head-commit', head]);

   process.env.FLOWIE_GIT_HOSTING = 'azure';
   const policy = (name, status) => ({ status, evaluationId: name, configuration: { type: { displayName: name } } });
   const more = { targetRefName: 'refs/heads/main', lastMergeSourceCommit: { commitId: head }, reviewers: [{ displayName: 'Lan', vote: 5 }, { displayName: 'Huy', vote: -10 }, { displayName: 'Mai', vote: 0 }] };
   const azure = (policies, extra) => writeFile(process.env.FAKE_AZ_STATE, JSON.stringify({ created, policies, more: { ...more, ...extra } }));
   await azure([policy('Build', 'rejected')]);
   assert.deepEqual((await phonePull(work)).pr.reviews.map(({ who, state }) => `${who} ${state}`), ['Lan approved', 'Huy changes', 'Mai waiting']);
   await assert.rejects(merge(), /“Build” fails/);
   await azure([policy('Build', 'approved'), policy('Minimum reviewers', 'running')]);
   await assert.rejects(merge(), /“Minimum reviewers” has not finished/);
   await azure([policy('Build', 'approved')], { mergeStatus: 'conflicts' });
   await assert.rejects(merge(), /conflicts/);
   await azure([policy('Build', 'approved')]);
   await assert.rejects(merge('fix/vat', newer), /new commit/);
   assert.equal((await merge()).pr.state, 'merged');
});

test('whether the main branch is closed to a direct push: yes, no, or not known, and never no when it could not be read', async () => {
   const guard = require('../dist/ai/hosting.js').protectionOf;
   const protectionOf = async (...at) => (await guard(...at)).locked;
   const work = join(home, 'work');
   process.env.FLOWIE_GIT_HOSTING = 'github';
   process.env.FLOWIE_GH_PATH = join(APP, 'test', 'fixtures', 'fake-gh.mjs');
   process.env.FAKE_GH_STATE = join(home, 'gh-locked.json');
   const github = async (rules, old, branch = 'main') => {
      const at = `branches/${encodeURIComponent(branch)}`;
      await writeFile(process.env.FAKE_GH_STATE, JSON.stringify({ created: [], protection: { [`repos/{owner}/{repo}/rules/${at}`]: rules, [`repos/{owner}/{repo}/${at}`]: old } }));
      return protectionOf(work, branch);
   };
   assert.equal(await github([{ type: 'pull_request' }], { protected: false }), 'yes');
   assert.equal(await github([{ type: 'deletion' }], { protected: false }, 'release/next'), 'no');
   assert.equal(await github([], { protected: true }), 'yes');
   assert.equal(await github([], {}), 'unknown');
   assert.equal(await github({ message: 'Not Found' }, { protected: false }), 'unknown');

   process.env.FLOWIE_GIT_HOSTING = 'azure';
   const origin = git(work, 'remote', 'get-url', 'origin');
   git(work, 'remote', 'set-url', 'origin', 'https://dev.azure.com/acme/web/_git/web%20shop');
   const azure = async (...policies) => {
      await writeFile(process.env.FAKE_AZ_STATE, JSON.stringify({ created: [], guards: { 'id of web shop main': policies } }));
      return protectionOf(work, 'main');
   };
   assert.equal(await azure({ isEnabled: true, isBlocking: true }), 'yes');
   assert.equal(await azure({ isEnabled: true, isBlocking: false }, { isEnabled: false, isBlocking: true }), 'no');
   await writeFile(process.env.FAKE_AZ_STATE, '{}');
   assert.equal(await protectionOf(work, 'main'), 'unknown');

   // What the person has to do first is told, and only that: a service that is away or refuses is no matter of this computer.
   // VI: Nói điều người dùng phải làm trước, và chỉ điều đó: dịch vụ không tới được hay từ chối thì không phải chuyện của máy này.
   const unready = async (answer) => {
      await writeFile(process.env[process.env.FLOWIE_GIT_HOSTING === 'github' ? 'FAKE_GH_STATE' : 'FAKE_AZ_STATE'], JSON.stringify(answer));
      const { locked, unready } = await guard(work, 'main');
      assert.equal(locked, 'unknown');
      return unready?.en;
   };
   assert.match(await unready({ refuses: "Please run 'az login' to setup account." }), /az\) is not signed in\. Run `az login`/);
   assert.match(await unready({ refuses: "The command requires the extension azure-devops. Unable to prompt for extension install confirmation as no tty available.\nRun 'az extension add --name azure-devops' to install it." }), /lacks its Azure DevOps extension/);
   assert.equal(await unready({ refuses: 'TF401019: The Git repository does not exist or you do not have permissions.' }), undefined);
   process.env.FLOWIE_GIT_HOSTING = 'github';
   assert.match(await unready({ signedOut: true }), /gh\) is not signed in\. Run `gh auth login`/);
   assert.equal(await unready({ created: [] }), undefined);
   // The person's own PATH is asked of their shell, except on Windows, so it is that answer which is empty here.
   // VI: PATH của người dùng được hỏi từ shell của họ, trừ trên Windows, nên ở đây chính câu trả lời đó là rỗng.
   const agents = require('../dist/ai/agents.js');
   const [gh, path] = [process.env.FLOWIE_GH_PATH, agents.pathOfPerson];
   process.env.FLOWIE_GH_PATH = '';
   agents.pathOfPerson = async () => '';
   try {
      assert.match((await guard(work, 'main')).unready?.en ?? '', /gh\) is not installed\. Install it/);
   } finally {
      process.env.FLOWIE_GH_PATH = gh;
      agents.pathOfPerson = path;
   }

   git(work, 'remote', 'set-url', 'origin', origin);
   process.env.FLOWIE_GIT_HOSTING = 'none';
   assert.equal(await protectionOf(work, 'main'), 'unknown');
});

test('a GitHub that cannot be read fails the merge, and two calls at once leave its state whole', async () => {
   const { landBranch } = require('../dist/ai/hosting.js');
   const fake = join(APP, 'test', 'fixtures', 'fake-gh.mjs');
   const file = join(home, 'gh-broken.json');
   Object.assign(process.env, { FLOWIE_GIT_HOSTING: 'github', FLOWIE_GH_PATH: fake, FAKE_GH_STATE: file });
   await writeFile(file, '{"created":[],"real":true}]}');
   await assert.rejects(landBranch(join(home, 'work'), { branch: 'kv-7', commit: 'a'.repeat(40), into: 'main', title: 'x', body: '', since: Date.now() }), /state cannot be read or written/);
   assert.equal(await readFile(file, 'utf8'), '{"created":[],"real":true}]}');
   await writeFile(file, JSON.stringify({ created: [], real: true }));
   await Promise.all(['a', 'b'.repeat(4000), 'c'].map((name) => promisify(execFile)(process.execPath, [fake, 'api', name])));
   assert.equal(await readFile(file, 'utf8'), JSON.stringify({ created: [], real: true }), 'a question writes nothing into it');
});

test('a job’s merge: that very commit is pushed and never into the main branch, its checks are waited for, and once is enough', async () => {
   const work = join(home, 'land');
   const origin = join(home, 'land.git');
   git(home, 'init', '-q', '--bare', '-b', 'main', origin);
   git(home, 'clone', '-q', origin, work);
   for (const [name, value] of [['user.name', 'T'], ['user.email', 't@e.com'], ['push.default', 'upstream']]) git(work, 'config', name, value);
   git(work, 'commit', '-q', '--allow-empty', '-m', 'first');
   git(work, 'push', '-q', 'origin', 'HEAD:main');
   git(work, 'fetch', '-q');
   // It follows the main branch, as a worktree may: a plain push would go there. VI: Nhánh theo dõi nhánh chính, như worktree có thể có: push thường sẽ vào thẳng đó.
   git(work, 'checkout', '-q', '-b', 'kv-7', '--track', 'origin/main');
   git(work, 'commit', '-q', '--allow-empty', '-m', 'the job');
   const commit = git(work, 'rev-parse', 'HEAD');
   git(work, 'commit', '-q', '--allow-empty', '-m', 'later, not asked about');
   const first = git(origin, 'rev-parse', 'main');
   const { landBranch } = require('../dist/ai/hosting.js');
   const since = Date.now();
   const land = (now = since, more) => landBranch(work, { branch: 'kv-7', commit, into: 'main', title: 'KV-7: x', body: 'why', since, ...more }, now);
   const check = (more) => ({ name: 'Build', conclusion: 'SUCCESS', ...more });

   process.env.FLOWIE_GIT_HOSTING = 'github';
   process.env.FLOWIE_GH_PATH = join(APP, 'test', 'fixtures', 'fake-gh.mjs');
   process.env.FAKE_GH_STATE = join(home, 'gh-land.json');
   const read = async () => JSON.parse(await readFile(process.env.FAKE_GH_STATE, 'utf8'));
   const github = async (more) => writeFile(process.env.FAKE_GH_STATE, JSON.stringify({ ...(await read()), ...more }));
   await writeFile(process.env.FAKE_GH_STATE, JSON.stringify({ created: [], real: true, checks: [] }));
   assert.match((await land()).why.en, /waits for its checks to appear/);
   assert.deepEqual([git(origin, 'rev-parse', 'kv-7'), git(origin, 'rev-parse', 'main')], [commit, first]);
   assert.deepEqual((await read()).created.map(({ head, base, title, draft }) => [head, base, title, draft]), [['kv-7', 'main', 'KV-7: x', false]]);
   await github({ checks: [check({ conclusion: undefined, status: 'IN_PROGRESS' })] });
   assert.match((await land(since + 90_000)).why.en, /waits for “Build”/);
   await github({ checks: [check({ conclusion: 'FAILURE' })] });
   await assert.rejects(land(), (cause) => /“Build” of pull request #7 fails/.test(cause.en));
   assert.equal((await read()).merged, undefined);
   const { created } = await read();
   await github({ checks: [check()], created: [{ ...created[0], mergeable: 'CONFLICTING' }] });
   assert.equal((await land()).state, 'conflict');
   // A service that wants an approval first: nothing is merged, and pressing again opens no second pull request.
   // VI: Dịch vụ đòi có người duyệt trước: không gì được gộp, và bấm lại không mở pull request thứ hai.
   await github({ created, refuses: 'At least 1 approving review is required.' });
   for (let press = 0; press < 2; press += 1) await assert.rejects(land(), /At least 1 approving review is required/);
   assert.deepEqual([(await read()).created.length, (await read()).merged], [1, undefined]);
   // It takes the order and keeps the pull request open: said so, and never ordered a second time. VI: Nó nhận lệnh mà vẫn để pull request mở: nói rõ điều đó, và không bao giờ ra lệnh lần hai.
   await github({ refuses: undefined, holds: true });
   const held = await land();
   assert.deepEqual([held.state, held.asked, held.pull.number], ['wait', true, 7]);
   assert.match(held.why.en, /Waits for GitHub to merge pull request #7/);
   assert.equal((await land(since, { asked: true })).asked, true);
   assert.equal((await read()).orders, 1);
   await github({ created: [{ ...created[0], state: 'CLOSED' }] });
   await assert.rejects(land(since, { asked: true }), /#7 was closed without being merged/);
   assert.equal((await read()).created.length, 1);
   await github({ created: [{ ...created[0], state: 'MERGED' }] });
   assert.equal((await land(since, { asked: true })).state, 'merged');
   await github({ created, holds: undefined });
   assert.equal((await land()).state, 'merged');
   assert.deepEqual((await read()).merged, ['pr', 'merge', '7', '--squash', '--match-head-commit', commit]);
   await github({ merged: undefined });
   assert.deepEqual(await land(), { state: 'merged', pull: { number: 7, url: 'https://github.com/acme/web/pull/7' } });
   assert.equal((await read()).merged, undefined, 'one that is in is not merged again');
   assert.equal((await read()).created.length, 1);

   // The service merged it and its answer was lost: it is in, and nobody is asked to merge it again (DTD-2453). VI: Dịch vụ đã gộp mà câu trả lời bị mất: nó đã vào, và không ai bị hỏi gộp lại (DTD-2453).
   await github({ created, lost: 'connection reset by peer' });
   assert.equal((await land()).state, 'merged');
   await github({ lost: undefined });
   // After the order a look that fails is only done again; before it the person is told. VI: Sau khi ra lệnh, lần xem bị lỗi chỉ được xem lại; trước đó thì báo cho người dùng.
   const whole = await readFile(process.env.FAKE_GH_STATE, 'utf8');
   await writeFile(process.env.FAKE_GH_STATE, '{');
   const unread = await land(since, { asked: true });
   assert.deepEqual([unread.state, unread.asked], ['wait', true]);
   assert.match(unread.why.en, /could not be read yet/);
   await assert.rejects(land(), /cannot be read or written/);
   await writeFile(process.env.FAKE_GH_STATE, whole);
   assert.equal((await land(since, { asked: true })).state, 'merged');

   // Without any check, after the time they take to appear. VI: Không có check nào, sau khoảng thời gian chúng cần để xuất hiện.
   await github({ checks: [], created });
   assert.equal((await land(since + 61_000)).state, 'merged');
   // Another branch than the one on the card. VI: Nhánh đích khác với nhánh trên thẻ.
   await github({ created: [{ ...created[0], base: 'release' }] });
   await assert.rejects(land(), (cause) => /goes into release, not into main/.test(cause.en));

   process.env.FLOWIE_GIT_HOSTING = 'azure';
   const policies = (status) => [{ status, evaluationId: 'b', configuration: { type: { displayName: 'Build' } } }];
   const azure = (more) => writeFile(process.env.FAKE_AZ_STATE, JSON.stringify({ created: [], more: { targetRefName: 'refs/heads/main', lastMergeSourceCommit: { commitId: commit } }, ...more }));
   await azure({ policies: policies('running') });
   assert.match((await land()).why.en, /waits for “Build”/);
   const made = JSON.parse(await readFile(process.env.FAKE_AZ_STATE, 'utf8')).created;
   assert.deepEqual(made.map(({ source, target, draft }) => [source, target, draft]), [['kv-7', 'main', false]]);
   await azure({ policies: policies('approved'), created: made });
   assert.equal((await land()).state, 'merged');
});

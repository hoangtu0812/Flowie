// What a failed check and the reviewers say, read through stand-ins for `gh` and `az`: the log without its prefixes and
// only its end, the places it names, and the comments nobody has resolved.
// VI: Check lỗi và người review nói gì, đọc qua bản giả của `gh` và `az`: log bỏ phần đầu dòng và chỉ lấy phần cuối, các chỗ
// VI: nó nêu, và những nhận xét chưa ai đánh dấu đã xử lý.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const { checkFailure, pullEvents, reviewNotes } = createRequire(import.meta.url)('../dist/ai/hosting.js');
let home;

before(async () => {
   home = await mkdtemp(join(tmpdir(), 'flowie-notes-'));
   Object.assign(process.env, {
      FLOWIE_GH_PATH: join(FIXTURES, 'fake-gh.mjs'),
      FAKE_GH_STATE: join(home, 'gh.json'),
      FLOWIE_AZ_PATH: join(FIXTURES, 'fake-az.mjs'),
      FAKE_AZ_STATE: join(home, 'az.json'),
   });
});
after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));

test('GitHub: the failed step’s log and places, and the open threads', async () => {
   process.env.FLOWIE_GIT_HOSTING = 'github';
   process.env.FAKE_GH_CHECKS = JSON.stringify([
      { name: 'test-web', conclusion: 'FAILURE', detailsUrl: 'https://github.com/acme/web/actions/runs/42/job/99' },
      { name: 'outside', conclusion: 'FAILURE', detailsUrl: 'https://ci.example.com/1' },
      { name: 'lint', conclusion: 'SUCCESS' },
   ]);
   const line = (text) => `test-web\tRun tests\t2026-12-24T01:02:03.1234567Z ${text}\n`;
   const said = (login, body) => ({ author: login && { login }, body });
   await writeFile(
      process.env.FAKE_GH_STATE,
      JSON.stringify({
         created: [{ number: 7, head: 'fix', base: 'main', title: 'Fix', draft: false }],
         log: Array.from({ length: 300 }, (_, at) => line(`row ${at}`)).join('') + line('\u001b[31mexpected 0\u001b[0m, received 12') + line('##[error]Process completed with exit code 1.') + line('Cleaning up orphan processes'),
         annotations: [
            { path: 'src/a.ts', start_line: 31, annotation_level: 'failure', message: 'expected 0' },
            { path: '.github', start_line: 1, annotation_level: 'failure', message: 'Process completed with exit code 1.' },
            { path: 'src/b.ts', start_line: 2, annotation_level: 'warning', message: 'unused' },
         ],
         threads: {
            data: {
               repository: {
                  pullRequest: {
                     reviewThreads: {
                        nodes: [
                           { id: 'T1', isResolved: false, path: 'src/a.ts', line: 42, comments: { nodes: [said('lan', 'Use the time zone.'), said('minh', 'Agreed.')] } },
                           { id: 'T2', isResolved: true, path: 'src/a.ts', line: 1, comments: { nodes: [said('lan', 'Done')] } },
                           { id: 'T3', isResolved: false, path: 'src/b.ts', line: null, originalLine: 5, comments: { nodes: [said(null, 'Old line')] } },
                        ],
                     },
                     reviews: { nodes: [{ id: 'R1', ...said('lan', '') }, { id: 'R2', ...said('lan', 'Add a test.') }] },
                     comments: { nodes: [{ id: 'C1', isMinimized: true, ...said('bot', 'spam') }] },
                  },
               },
            },
         },
      })
   );
   const failure = await checkFailure(home, 'fix', 'test-web');
   assert.deepEqual(failure.places, [{ path: 'src/a.ts', line: 31, text: 'expected 0' }]);
   const lines = failure.log.split('\n');
   assert.equal(lines.length, 200);
   assert.equal(lines[0], 'row 102');
   assert.deepEqual(lines.slice(-2), ['expected 0, received 12', '##[error]Process completed with exit code 1.']);
   assert.deepEqual(await checkFailure(home, 'fix', 'outside'), { places: [], log: '' });
   await assert.rejects(checkFailure(home, 'fix', 'lint'), /no longer fails/);

   assert.deepEqual(await reviewNotes(home, 'fix'), [
      { id: 'T1', who: 'lan', text: 'lan: Use the time zone.\nminh: Agreed.', path: 'src/a.ts', line: 42 },
      { id: 'T3', who: 'ghost', text: 'Old line', path: 'src/b.ts', line: 5 },
      { id: 'R2', who: 'lan', text: 'Add a test.' },
   ]);
   const asked = (await readFile(`${process.env.FAKE_GH_STATE}.asked`, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
   assert.ok(asked.some((args) => args[1] === 'repos/{owner}/{repo}/check-runs/99/annotations'));
});

test('Azure DevOps: the failed task’s errors and log, and the active threads', async () => {
   process.env.FLOWIE_GIT_HOSTING = 'azure';
   await writeFile(
      process.env.FAKE_AZ_STATE,
      JSON.stringify({
         created: [{ source: 'fix', target: 'main', title: 'Fix', draft: false }],
         policies: [{ status: 'rejected', evaluationId: 'e1', configuration: { type: { displayName: 'Build' } }, context: { buildId: 5 } }],
         rest: {
            'timeline project=project-1 buildId=5': {
               records: [
                  { type: 'Job', result: 'failed', log: { id: 1 } },
                  { type: 'Task', result: 'succeeded', log: { id: 2 } },
                  { type: 'Task', result: 'failed', log: { id: 3 }, issues: [{ type: 'error', message: 'CS1002', data: { sourcepath: 'A.cs', linenumber: '9' } }, { type: 'error', message: 'exit code 1' }] },
               ],
            },
            'logs project=project-1 buildId=5 logId=3': { value: ['2026-12-24T01:02:03.1234567Z A.cs(9): error CS1002'] },
            'pullRequestThreads project=project-1 repositoryId=repo-1 pullRequestId=42': {
               value: [
                  { id: 1, status: 'active', threadContext: { filePath: '/src/A.cs', rightFileStart: { line: 9 } }, comments: [{ author: { displayName: 'Lan' }, content: 'Rename this', commentType: 'text' }] },
                  { id: 2, status: 'fixed', comments: [{ author: { displayName: 'Lan' }, content: 'Old', commentType: 'text' }] },
                  { id: 3, comments: [{ author: { displayName: 'Lan' }, content: 'Lan voted 10', commentType: 'system' }] },
               ],
            },
         },
      })
   );
   assert.deepEqual(await checkFailure(home, 'fix', 'Build'), {
      places: [{ path: 'A.cs', line: 9, text: 'CS1002' }],
      log: 'A.cs(9): error CS1002',
   });
   assert.deepEqual(await reviewNotes(home, 'fix'), [{ id: '1', who: 'Lan', text: 'Rename this', path: 'src/A.cs', line: 9 }]);
});

test('an answer that is no JSON is told in the person’s words, not the parser’s', async () => {
   process.env.FLOWIE_GIT_HOSTING = 'github';
   await writeFile(process.env.FAKE_GH_STATE, JSON.stringify({ created: [{ number: 7, head: 'fix', base: 'main', title: 'Fix', draft: false }] }));
   // With no threads made up, the stand-in answers `undefined`. VI: Không có dữ liệu nhận xét thì bản giả trả lời `undefined`.
   await assert.rejects(reviewNotes(home, 'fix'), ({ vi, en }) => /không đọc được/.test(vi) && /cannot read/.test(en) && !/token|JSON/.test(vi + en));
});

test('what happened on the open pull requests, for an automation that waits for it (DTD-2044)', async () => {
   process.env.FLOWIE_GIT_HOSTING = 'github';
   const open = { title: 'Fix', url: 'https://github.com/acme/web/pull/7', author: { login: 'lan' }, headRefName: 'fix', headRefOid: 'abc' };
   const by = (id, login, body) => ({ id, author: { login }, body });
   const none = { nodes: [] };
   await writeFile(
      process.env.FAKE_GH_STATE,
      JSON.stringify({
         open: [
            { ...open, number: 7, statusCheckRollup: [{ name: 'test', conclusion: 'FAILURE' }, { name: 'build', conclusion: 'SUCCESS' }] },
            { ...open, number: 8, statusCheckRollup: [{ context: 'ci', state: 'PENDING' }] },
         ],
         threads: {
            data: {
               viewer: { login: 'me' },
               repository: {
                  pullRequests: {
                     nodes: [
                        {
                           ...open, number: 7, author: { login: 'me' },
                           comments: { nodes: [by('C1', 'lan', 'Please rebase'), by('C2', 'me', 'Done')] },
                           reviews: { nodes: [by('R1', 'lan', '')] },
                           reviewThreads: { nodes: [{ path: 'src/a.ts', line: 4, comments: { nodes: [by('T1', 'minh', 'Rename')] } }] },
                        },
                        { ...open, number: 8, comments: { nodes: [by('C3', 'minh', 'Not mine')] }, reviews: none, reviewThreads: none },
                     ],
                  },
               },
            },
         },
      })
   );
   assert.deepEqual((await pullEvents(home, 'pr')).map(({ key }) => key), ['7', '8']);
   const failed = await pullEvents(home, 'check');
   assert.deepEqual(failed.map(({ key, facts }) => [key, facts.failedChecks, facts.branch]), [['7@abc', ['test'], 'fix']]);
   assert.deepEqual(JSON.parse(JSON.stringify(await pullEvents(home, 'comment'))).map(({ key, facts }) => [key, facts.comments]), [
      ['C1', [{ who: 'lan', text: 'Please rebase' }]],
      ['T1', [{ who: 'minh', text: 'Rename', path: 'src/a.ts', line: 4 }]],
   ]);

   process.env.FLOWIE_GIT_HOSTING = 'azure';
   await writeFile(
      process.env.FAKE_AZ_STATE,
      JSON.stringify({
         active: [{ pullRequestId: 42, title: 'Fix', sourceRefName: 'refs/heads/fix', createdBy: { id: 'me' }, lastMergeSourceCommit: { commitId: 'def' } }],
         policies: [{ status: 'rejected', configuration: { type: { displayName: 'Build' } } }],
         rest: {
            'pullRequestThreads project=project-1 repositoryId=repo-1 pullRequestId=42': {
               value: [{ id: 1, comments: [{ id: 1, author: { id: 'lan', displayName: 'Lan' }, content: 'Why?' }, { id: 2, author: { id: 'me' }, content: 'Because' }, { id: 3, author: { id: 'x' }, content: 'voted', commentType: 'system' }] }],
            },
         },
      })
   );
   assert.deepEqual((await pullEvents(home, 'pr')).map(({ key, facts }) => [key, facts.branch]), [['42', 'fix']]);
   assert.deepEqual((await pullEvents(home, 'check')).map(({ key, facts }) => [key, facts.failedChecks]), [['42@def', ['Build']]]);
   assert.deepEqual(JSON.parse(JSON.stringify(await pullEvents(home, 'comment'))).map(({ key, facts }) => [key, facts.comments]), [['42/1/1', [{ who: 'Lan', text: 'Why?' }]]]);
});

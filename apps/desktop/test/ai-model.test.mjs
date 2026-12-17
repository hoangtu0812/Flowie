import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
   sanitizeWorktreeName,
   sanitizeBranchName,
   suggestName,
   branchFor,
} = require('../dist/ai/naming.js');
const { githubOwner, parseWorktrees } = require('../dist/ai/git.js');
const { Store } = require('../dist/ai/store.js');
const { programInShim } = require('../dist/ai/agent-path.js');
const { carryOver, HANDOFF_START, HANDOFF_END } = require('../dist/ai/handoff.js');
const { diffCounts } = require('../dist/ai/diff.js');
const { splitFound } = require('../dist/ai/workspaces.js');

test('worktree names keep Vietnamese letters and lose what git or Windows refuse', () => {
   assert.equal(sanitizeWorktreeName('Sửa lỗi đăng nhập'), 'Sửa-lỗi-đăng-nhập');
   assert.equal(sanitizeWorktreeName('../a//b..c.lock'), 'a-b.c-lock');
   assert.equal(sanitizeWorktreeName('con'), 'con-');
   assert.equal(sanitizeWorktreeName('---'), '');
   assert.equal(sanitizeBranchName('feature/ new thing /x..y'), 'feature/new-thing/x.y');
});

test('suggested names are never ones used before, and branches carry the prefix', () => {
   const used = ['orca', 'Octopus'];
   for (let turn = 0; turn < 50; turn += 1) {
      assert.ok(!['orca', 'octopus'].includes(suggestName(used)));
   }
   assert.equal(branchFor('salmon', 'Tu Pham'), 'tu-pham/salmon');
   assert.equal(branchFor('salmon', ''), 'salmon');
});

test('git worktree list is read with the first entry as the main worktree', () => {
   const listed = parseWorktrees(
      [
         'worktree C:/src/app',
         'HEAD 1111',
         'branch refs/heads/main',
         '',
         'worktree C:/w/app/salmon',
         'HEAD 2222',
         'branch refs/heads/tu/salmon',
         'locked',
         '',
         'worktree C:/w/app/old',
         'HEAD 3333',
         'detached',
         'prunable gitdir file points to non-existent location',
      ].join('\n')
   );
   assert.deepEqual(
      listed.map(({ path, branch, isMainWorktree, locked, prunable }) => [
         path,
         branch,
         isMainWorktree,
         locked,
         prunable,
      ]),
      [
         ['C:/src/app', 'main', true, false, false],
         ['C:/w/app/salmon', 'tu/salmon', false, true, false],
         ['C:/w/app/old', '', false, false, true],
      ]
   );
});

test('the saved state is written whole and a damaged file starts empty', async () => {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-store-'));
   try {
      const file = join(folder, 'ai-workspace.json');
      await writeFile(file, '{ damaged');
      const store = new Store(file);
      assert.deepEqual(store.get().repos, []);
      assert.equal(store.get().settings.branchPrefix, 'git-username');
      store.update((state) => state.repos.push({ id: 'r' }));
      store.flush();
      assert.equal(JSON.parse(await readFile(file, 'utf8')).repos[0].id, 'r');
   } finally {
      await rm(folder, { recursive: true, force: true });
   }
});

test('the claude.cmd shim npm installs on Windows names the program to run', () => {
   const shim = [
      '@ECHO off',
      'SETLOCAL',
      'CALL :find_dp0',
      '"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*',
   ].join('\r\n');
   assert.equal(
      programInShim('C:/npm', shim).replaceAll('\\', '/'),
      'C:/npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe'
   );
   assert.equal(programInShim('C:/npm', '@echo off'), undefined);
});

test('the context carried to a new agent keeps the key messages within Orca budgets', () => {
   const records = [
      { kind: 'user', id: 'u1', text: 'first request', at: 1 },
      ...Array.from({ length: 40 }, (_, index) => [
         { kind: 'user', id: `m${index}`, text: `middle ${index} ${'x'.repeat(2000)}`, at: 2 },
         { kind: 'text', id: `t${index}`, text: `reply ${index}` },
      ]).flat(),
      {
         kind: 'tool',
         id: 'k',
         name: 'Bash',
         input: { command: 'y'.repeat(5000) },
         result: 'z'.repeat(9000),
      },
      { kind: 'user', id: 'u2', text: 'latest request', at: 3 },
      { kind: 'text', id: 't2', text: 'latest answer' },
   ];
   const text = carryOver(records, 'go on');
   assert.ok(text.startsWith(HANDOFF_START));
   assert.ok(text.endsWith(`${HANDOFF_END}\n\ngo on`));
   for (const kept of [
      '[user] first request',
      '[user] latest request',
      '[assistant] latest answer',
   ]) {
      assert.ok(text.includes(kept), kept);
   }
   assert.ok(text.includes('omitted'));
   assert.ok(text.length < 37_000 + 1000);
   // Kept in the order it happened. VI: Giữ đúng thứ tự đã diễn ra.
   assert.ok(text.indexOf('first request') < text.indexOf('latest request'));
});

test('a unified diff counts its added and removed lines', () => {
   assert.deepEqual(diffCounts('--- a/x\n+++ b/x\n@@ -1 +1,2 @@\n-old\n+new\n+more\n'), {
      added: 2,
      removed: 1,
   });
});

test('an agent plan reads as people say it', () => {
   const { planName } = require('../dist/ai/agents.js');
   assert.equal(planName('Claude', 'max'), 'Claude Max');
   assert.equal(planName('ChatGPT', 'team'), 'ChatGPT Team');
   assert.equal(planName('Claude', undefined), undefined);
});

test('usage replies become windows named by their length', () => {
   const { claudeWindows, codexWindows, resetTime } = require('../dist/ai/usage.js');
   assert.deepEqual(
      claudeWindows({
         five_hour: { utilization: 12, resets_at: '2030-01-01T00:00:00Z' },
         seven_day: { utilization: 74 },
         limits: [
            { kind: 'weekly_scoped', percent: 3, scope: { model: { display_name: 'Fable' } } },
         ],
      }).map(({ label, usedPercent }) => [label, usedPercent]),
      [
         ['5 hours', 12],
         ['Weekly', 74],
         ['Weekly · Fable', 3],
      ]
   );
   assert.deepEqual(
      codexWindows({
         primary: { usedPercent: 1, windowDurationMins: 300, resetsAt: 1 },
         secondary: { usedPercent: 2, windowDurationMins: 10080, resetsAt: null },
      }).map(({ key, label }) => [key, label]),
      [
         ['session', '5 hours'],
         ['weekly', 'Weekly'],
      ]
   );
   const { antigravityWindows } = require('../dist/ai/usage.js');
   assert.deepEqual(
      antigravityWindows({
         groups: [
            {
               name: 'Gemini Models',
               buckets: [
                  { window: 'weekly', remaining_fraction: 0.25, reset_time: '2030-01-01T00:00:00Z' },
                  { window: '5h', remaining_fraction: 1 },
               ],
            },
            { name: 'Claude and GPT models', buckets: [{ window: 'weekly', remaining_fraction: 0.06 }, { window: '5h' }] },
         ],
      }).map(({ key, label, usedPercent, resetsAt }) => [key, label, Math.round(usedPercent), resetsAt]),
      [
         ['session', '5 hours · Gemini Models', 0, undefined],
         ['weekly', 'Weekly · Gemini Models', 75, Date.UTC(2030, 0, 1)],
         ['weekly:claude and gpt models', 'Weekly · Claude and GPT models', 94, undefined],
      ]
   );
   assert.deepEqual(antigravityWindows({}), []);
   assert.equal(resetTime(1797429651), 1797429651000);
   assert.equal(resetTime('2030-01-01T00:00:00Z'), Date.UTC(2030, 0, 1));
});

test('flowie CLI words become the command the daemon runs', () => {
   const { parse, commandOf } = require('../dist/cli.js');
   const run = (...argv) => {
      const { words, options } = parse(argv);
      return commandOf(words, options);
   };
   assert.deepEqual(
      run(
         'worker',
         'start',
         '--agent',
         'codex',
         '--task=Do it',
         '--keep-open',
         '--request-id',
         'r1'
      ),
      {
         command: 'worker.start',
         options: { agent: 'codex', task: 'Do it', keepOpen: true, requestId: 'r1' },
      }
   );
   assert.deepEqual(run('send', '--to', 'coordinator', '--type', 'question', 'Which', 'table?'), {
      command: 'send',
      options: { to: 'coordinator', type: 'question', text: 'Which table?' },
   });
   assert.deepEqual(run('worktree', 'create', '--name', 'x', '--no-parent').options.parent, 'none');
   assert.deepEqual(run('skills', 'get', 'orchestration'), {
      command: 'skills.get',
      options: { name: 'orchestration' },
   });
   assert.equal(run('nonsense'), undefined);
});

test('the main checkout and worktrees the app made are shown; others are discovered unless kept hidden', () => {
   const one = (path, extra = {}) => ({
      id: path,
      repoId: 'r',
      path,
      head: '',
      branch: '',
      name: path,
      isMainWorktree: false,
      ...extra,
   });
   const listed = splitFound(
      [
         one('/repo', { isMainWorktree: true }),
         one('/flowie/made', { flowieCreatedAt: 1 }),
         one('/tmp/scratchpad/wt-1'),
         one('/tmp/scratchpad/wt-2'),
      ],
      ['/TMP/scratchpad/wt-2']
   );
   assert.deepEqual(
      listed.map(({ path, discovered }) => [path, !!discovered]),
      [
         ['/repo', false],
         ['/flowie/made', false],
         ['/tmp/scratchpad/wt-1', true],
      ]
   );
});

test('the GitHub owner comes from https and ssh remotes, and from nowhere else', () => {
   for (const [url, owner] of [
      ['https://github.com/hoangtu0812/Flowie.git', 'hoangtu0812'],
      ['https://me:token@github.com/bsr/flowie', 'bsr'],
      ['git@github.com:bsr/flowie.git', 'bsr'],
      ['ssh://git@github.com/bsr/my.app.git', 'bsr'],
      ['https://dev.azure.com/bsr/x/_git/y', undefined],
      ['https://github.com.evil.example/bsr/flowie.git', undefined],
      ['https://github.com/../x', undefined],
      ['', undefined],
   ]) {
      assert.equal(githubOwner(url), owner, url);
   }
});

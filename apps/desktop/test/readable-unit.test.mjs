// What a command printed, read into a short list or left alone, without the app (DTD-2112). The outputs are as the real programs print them.
// VI: Phần một lệnh in ra, đọc thành danh sách ngắn hoặc để yên, không cần app (DTD-2112). Các kết quả đúng như chương trình thật in ra.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const folder = await mkdtemp(join(tmpdir(), 'flowie-readable-'));
after(() => rm(folder, { recursive: true, force: true }));
await build({ entryPoints: ['src/ai/readable.ts'], bundle: true, format: 'esm', outfile: join(folder, 'out.mjs'), logLevel: 'silent' });
const { coverOf, kindOf, layoutOf, readResult } = await import(pathToFileURL(join(folder, 'out.mjs')).href);
const sums = ({ sums }) => sums.map(([words]) => words.en).join(' | ');
const rows = ({ rows }) => rows.map(({ mark, text, side, under }) => [mark, text, side?.en, under].filter(Boolean).join(' | '));

test('a command is known by its program, however it is started, and joined commands are left alone', () => {
   const kinds = {
      status: ['git status', 'git -C ../web status', 'git.exe status'],
      log: ['git log -5', 'git --no-pager log'],
      types: ['tsc', 'npx tsc --noEmit', 'pnpm typecheck', 'npm run type-check', 'pnpm exec tsc -p .', 'node_modules/.bin/tsc'],
      lint: ['eslint .', 'npm run lint', 'pnpm --filter @acme/web lint --max-warnings 0', 'yarn eslint src'],
      tests: ['npm test', 'npm t', 'pnpm test:unit', 'node --test test/a.test.mjs', 'CI=1 npx vitest run', 'python -m pytest -q', 'pytest', 'bun run test', 'npm test 2>&1'],
   };
   for (const [kind, all] of Object.entries(kinds)) for (const command of all) assert.equal(kindOf(command), kind, command);
   for (const command of ['git', 'git diff', 'git status | cat', 'git status; git log', 'cd web && npm test', 'tsc > out.txt', 'npm run build', 'npm install', 'node app.mjs', 'echo tsc', 'ls', '', `git log ${'x'.repeat(300)}`]) assert.equal(kindOf(command), undefined, command);
});

test('git status: the branch, and each file with what happened to it', () => {
   const said = readResult('git status', `On branch main
Your branch is ahead of 'origin/main' by 2 commits.
  (use "git push" to publish your local commits)

Changes to be committed:
  (use "git restore --staged <file>..." to unstage)
        modified:   src/cart.ts
        renamed:    a b.ts -> c.ts

Changes not staged for commit:
  (use "git add/rm <file>..." to update what will be committed)
        deleted:    src/old.ts

Untracked files:
  (use "git add <file>..." to include in what will be committed)
        test/<img src=x>.ts

no changes added to commit (use "git add" and/or "git commit -a")`);
   assert.equal(sums(said), 'main ↑2 | 2 staged | 1 changed | 1 new');
   assert.deepEqual(rows(said), ['M | src/cart.ts | staged', 'R | a b.ts -> c.ts | staged', 'D | src/old.ts', '? | test/<img src=x>.ts']);
   assert.equal(sums(readResult('git status', "On branch main\nYour branch is up to date with 'origin/main'.\n\nnothing to commit, working tree clean")), 'main | clean');
   assert.equal(sums(readResult('git status', "On branch a\nYour branch and 'origin/a' have diverged,\nand have 1 and 3 different commits each, respectively.\n  (use \"git pull\")\n\nYou have unmerged paths.\n  (fix conflicts)\n\nUnmerged paths:\n  (use \"git add\")\n        both modified:   a.ts\n\nno changes added to commit")), 'a ↑1 ↓3 | 1 in conflict');
   assert.equal(readResult('git status', 'On branch main\ninteractive rebase in progress; onto 1234567\n'), undefined);
   assert.equal(readResult('git status', 'fatal: not a git repository (or any of the parent directories): .git'), undefined);
   assert.equal(readResult('git status -s', ' M src/cart.ts'), undefined);
});

const commit = (letter, refs = '') => `commit ${letter.repeat(40)}${refs}\nAuthor: Ann Lee <ann@example.com>\nDate:   Fri Dec 26 01:11:00 2026 +0700\n\n    Subject ${letter}\n    \n    More words.\n`;
test('git log: one row for a commit, and patches or a page seen twice stay as printed', () => {
   const said = readResult('git log', `${commit('a', ' (HEAD -> main, tag: v1)')}\n${commit('b')}`);
   assert.equal(sums(said), '2 commits');
   assert.deepEqual(rows(said), ['Subject a | aaaaaaa · Ann Lee · HEAD -> main, tag: v1', 'Subject b | bbbbbbb · Ann Lee']);
   assert.equal(said.rows[0].at, Date.parse('2026-12-26T01:11:00+07:00'));
   assert.equal(JSON.stringify(said).includes('ann@'), false);
   // Left from the pager in the middle of a commit. VI: Thoát pager khi đang ở giữa một commit.
   assert.deepEqual(rows(readResult('git log', `${commit('a')}\ncommit ${'c'.repeat(40)}`)).at(-1), '… | ccccccc');
   assert.equal(readResult('git log -p', `${commit('a')}\ndiff --git a/x b/x\n+++ b/x`), undefined);
   assert.equal(readResult('git log', `${commit('a')}\n${commit('a')}`), undefined);
   assert.equal(readResult('git log --oneline', 'aaaaaaa Subject'), undefined);
});

test('tsc: each error with its place, in both of its styles', () => {
   const pretty = readResult('npx tsc', `src/cart.ts:3:10 - error TS2322: Type 'string' is not assignable to type 'number'.

3    const sum: number = 'none';
           ~~~

src/cart.ts:7:6 - error TS2345: Argument of type '{ a: number; }' is not assignable.
  Property 'b' is missing in type '{ a: number; }'.

7 take({ a: 1 });
       ~~~~~~~~

  src/cart.ts:6:31
    6 const take = (x: { a: number; b: string }) => x;
                                    ~
    'b' is declared here.


Found 2 errors in the same file, starting at: src/cart.ts:3`);
   assert.equal(sums(pretty), '2 errors | in 1 file');
   assert.deepEqual(rows(pretty), ["Type 'string' is not assignable to type 'number'. | src/cart.ts:3:10 · TS2322", "Argument of type '{ a: number; }' is not assignable. | src/cart.ts:7:6 · TS2345"]);
   const plain = readResult('pnpm typecheck', "> acme@1.0.0 typecheck\n> tsc --noEmit\n\nsrc/a.ts(3,10): error TS2322: Wrong.\nsrc/b.ts(4,1): error TS1: Worse.\n ELIFECYCLE  Command failed with exit code 2.");
   assert.equal(sums(plain), '2 errors | in 2 files');
   assert.equal(rows(plain)[0], 'Wrong. | src/a.ts:3:10 · TS2322');
   assert.equal(readResult('tsc', 'src/a.ts(3,10): error TS2322: Wrong.\nsomething else'), undefined);
   assert.equal(readResult('tsc', 'src/a.ts(3,10): error TS2322: Wrong.\nFound 2 errors.'), undefined);
   assert.equal(readResult('pnpm typecheck', '> acme@1.0.0 typecheck\n> tsc --noEmit\n'), undefined);
});

test('eslint: each problem with its place and rule', () => {
   const said = readResult('npm run lint', `
> web@1.0.0 lint
> eslint .


C:\\work\\web\\cart.tsx
  3:26  error    React Hook "useState" is called conditionally        react-hooks/rules-of-hooks
  4:8   warning  'x' is assigned a value but never used               no-unused-vars

/work/web/b.ts
  1:1  error  Parsing error: Unexpected token

✖ 3 problems (2 errors, 1 warning)
  1 error and 0 warnings potentially fixable with the \`--fix\` option.
`);
   assert.equal(sums(said), '2 errors | 1 warning');
   assert.deepEqual(rows(said), ['✕ | React Hook "useState" is called conditionally | cart.tsx:3:26 · react-hooks/rules-of-hooks', "! | 'x' is assigned a value but never used | cart.tsx:4:8 · no-unused-vars", '✕ | Parsing error: Unexpected token | b.ts:1:1']);
   assert.equal(readResult('eslint .', '/work/a.ts\n  1:1  error  Bad  rule\n\n✖ 2 problems (2 errors, 0 warnings)'), undefined);
   assert.equal(readResult('eslint .', 'Oops! Something went wrong! :('), undefined);
});

const NODE = `a line of its own
✔ adds (1.1522ms)
✖ throws (0.1939ms)
ℹ tests 3
ℹ suites 1
ℹ pass 1
ℹ fail 1
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 2219.9807

✖ failing tests:

test at a.test.mjs:5:1
✖ throws (0.1939ms)
  Error: no such cart
      at TestContext.<anonymous> (file:///a.test.mjs:5:30)`;
test('tests: the report at the end of each runner, and what came before it is not touched', () => {
   const node = readResult('node --test', NODE);
   assert.equal(node.from, 3);
   assert.equal(sums(node), '1 failed | 1 passed | 1 skipped | 2.2s');
   assert.deepEqual(rows(node), ['✕ | throws | Error: no such cart']);
   const vitest = readResult('npx vitest run', ` RUN  v5.1.2 C:/work

stdout | cart.test.js > throws
own line

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  cart.test.js > total > rounds half a cent up
AssertionError: expected 10 to be 10.01 // Object.is equality

- Expected
⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed | 1 passed (2)
      Tests  1 failed | 2 passed | 1 skipped (4)
   Start at  01:18:35
   Duration  244ms (transform 32%, import 29%)`);
   assert.equal(vitest.from, 5);
   assert.equal(sums(vitest), '1 failed | 2 passed | 1 skipped | 244ms');
   assert.deepEqual(rows(vitest), ['✕ | cart.test.js > total > rounds half a cent up | AssertionError: expected 10 to be 10.01 // Object.is equality']);
   const jest = readResult('npx jest', `FAIL ./cart.test.js
  ● Console

    console.log
      own line

  ● total › rounds half a cent up

    expect(received).toBe(expected) // Object.is equality

Test Suites: 1 failed, 1 passed, 2 total
Tests:       1 failed, 1 skipped, 2 passed, 4 total
Snapshots:   0 total
Time:        1.218 s, estimated 2 s
Ran all test suites.`);
   assert.equal(jest.from, 6);
   assert.equal(sums(jest), '1 failed | 2 passed | 1 skipped | 1.218s');
   assert.deepEqual(rows(jest), ['✕ | total › rounds half a cent up | expect(received).toBe(expected) // Object.is equality']);
   const pytest = readResult('pytest', `.F                                                    [100%]
================================== FAILURES ===================================
_________________________________ test_round __________________________________

E   assert 10 == 10.01

test_a.py:3: AssertionError
=========================== short test summary info ===========================
FAILED test_a.py::test_round - assert 10 == 10.01
=================== 1 failed, 2 passed, 1 skipped in 0.50s ====================`);
   assert.equal(pytest.from, 1);
   assert.equal(sums(pytest), '1 failed | 2 passed | 1 skipped | 0.50s');
   assert.deepEqual(rows(pytest), ['✕ | test_a.py::test_round | assert 10 == 10.01']);
   assert.deepEqual(pytest.rows[0].details, ['E   assert 10 == 10.01', 'test_a.py:3: AssertionError']);
   assert.equal(sums(readResult('pytest -q', '..  [100%]\n2 passed in 0.31s')), '2 passed | 0.31s');
});

// A run whose list names no failure must never read as "passed" when the command failed. VI: Lần chạy mà danh sách không nêu test hỏng thì không bao giờ được đọc thành "đạt" khi lệnh đã hỏng.
const PASSED = NODE.slice(0, NODE.indexOf('\n\n✖ failing')).replace('fail 1', 'fail 0');
const VITEST = ` Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  01:18:35
   Duration  244ms (transform 32%)`;
test('a command that failed for another reason than a test keeps its text', () => {
   assert.equal(sums(readResult('node --test', PASSED, 0)), '1 passed | 1 skipped | 2.2s');
   assert.equal(readResult('node --test', PASSED, 1), undefined, 'a coverage threshold');
   assert.equal(readResult('npm test', `${PASSED}\n${VITEST}`), undefined, 'two runners');
   assert.equal(readResult('npm test', `${PASSED}\n\n RUN  v5.1.2 C:/work\n\nError: no config`, 1), undefined, 'the second runner did not start');
   assert.equal(sums(readResult('vitest run', VITEST, 0)), '2 passed | 244ms');
   assert.equal(readResult('vitest run', VITEST, 1), undefined, 'an unhandled error');
   assert.equal(readResult('vitest run', `⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯\n\n FAIL  a.test.js > x\nError: no\n⎯⎯⎯⎯[1/1]⎯\n\n⎯⎯⎯⎯ Unhandled Errors ⎯⎯⎯⎯\nError: later\n\n${VITEST.replace('2 passed (2)', '1 failed (1)')}`, 1), undefined, 'an error outside the tests');
   assert.equal(readResult('vitest run', `${VITEST}\n\n % Coverage report from v8\n----------|---------|`), undefined);
   assert.equal(readResult('jest', 'Test Suites: 1 passed, 1 total\nTests:       2 passed, 2 total\nSnapshots:   0 total\nTime:        1.2 s\nRan all test suites.', 1), undefined);
   assert.equal(readResult('pytest', '2 passed in 0.31s\nFAIL Required test coverage of 80% not reached.', 0), undefined);
   assert.equal(readResult('eslint . --max-warnings 0', "/w/a.ts\n  1:1  warning  Bad  rule\n\n✖ 1 problem (0 errors, 1 warning)\n\nESLint found too many warnings (maximum: 0).", 1), undefined);
   assert.equal(readResult('git status', 'On branch main\nnothing to commit, working tree clean', 1), undefined);
});

test('two failing tests of one name in different files are two rows, each with its own reason', () => {
   const node = readResult('node --test', `${NODE.replace('fail 1', 'fail 2')}\n\ntest at b.test.mjs:9:1\n✖ throws (0.2ms)\n  Error: no such page`, 1);
   assert.deepEqual(rows(node), ['✕ | throws | a.test.mjs:5 | Error: no such cart', '✕ | throws | b.test.mjs:9 | Error: no such page']);
   const block = (file, reason) => `FAIL ./${file}\n  ● total\n\n    ${reason}\n`;
   const jest = readResult('jest', `${block('a.test.js', 'one')}\n${block('b.test.js', 'two')}\nSummary of all failing tests\n${block('a.test.js', 'one')}\nTest Suites: 2 failed, 2 total\nTests:       2 failed, 2 total\nTime:        1.2 s`, 1);
   assert.deepEqual(rows(jest), ['✕ | total | a.test.js | one', '✕ | total | b.test.js | two']);
   const head = (words) => `=========== ${words} ===========`;
   const pytest = readResult('pytest', `${head('FAILURES')}\n_____ test_x _____\n>   assert 1 == 2\nE   assert 1 == 2\n_____ test_x _____\nE   assert 3 == 4\n${head('warnings summary')}\nold.py:1: DeprecationWarning\n${head('short test summary info')}\nFAILED a.py::test_x - assert 1 == 2\nFAILED b.py::test_x - assert 3 == 4\n${head('2 failed, 1 warning in 0.50s')}`, 1);
   assert.equal(sums(pytest), '2 failed | 0 passed | 1 warning | 0.50s');
   assert.deepEqual(pytest.rows.map(({ text, details }) => [text, ...details]), [['a.py::test_x', '>   assert 1 == 2', 'E   assert 1 == 2'], ['b.py::test_x', 'E   assert 3 == 4']]);
   assert.equal(readResult('pytest', `${head('FAILURES')}\n_____ test_x _____\nE   no\n_____ coverage: platform win32 _____\nName  Stmts\n${head('short test summary info')}\nFAILED a.py::test_x - no\n${head('1 failed in 0.50s')}`, 1), undefined);
});

test('git status: names outside ASCII are spelled out, and "-uno" does not say clean', () => {
   assert.deepEqual(rows(readResult('git status', 'On branch main\nUntracked files:\n\t"t\\341\\273\\207p \\"m\\\\i\\".txt"')), ['? | tệp "m\\i".txt']);
   assert.equal(sums(readResult('git status -uno', 'On branch main\nnothing to commit (use -u to show untracked files)')), 'main | new files not looked for');
   assert.equal(sums(readResult('git status -uno', 'On branch main\nChanges to be committed:\n\tnew file:   a\n\nUntracked files not listed (use -u option to show untracked files)')), 'main | 1 staged | new files not looked for');
});

test('a list takes the room its text had: details while they fit, then one line for each, then the text itself', () => {
   const said = readResult('git log', `${commit('a')}\n${commit('b')}`);
   assert.deepEqual(layoutOf(said, 12), { two: true, details: 1, height: 7 });
   assert.deepEqual(layoutOf(said, 6), { two: true, details: 0, height: 5 });
   assert.deepEqual(layoutOf(said, 4), { two: false, details: 0, height: 3 });
   assert.equal(layoutOf(said, 2), undefined);
   // All of a text a little longer, and only the end of one much longer. VI: Phủ hết chữ gốc dài hơn một chút, và chỉ phủ phần cuối khi nó dài hơn nhiều.
   assert.equal(coverOf({ height: 7 }, 12), 12);
   assert.equal(coverOf({ height: 7 }, 40), 9);
   const node = readResult('node --test', NODE.replace('no such cart', 'no such cart\n  \n  10 !== 11\n  '));
   assert.deepEqual(node.rows[0].details, ['10 !== 11', '    at TestContext.<anonymous> (file:///a.test.mjs:5:30)']);
   const tsc = readResult('tsc', "a.ts:3:10 - error TS1: Wrong.\n\n3    const sum = 'none';\n           ~~~\n\n\nFound 1 error in a.ts:3\n");
   assert.deepEqual(tsc.rows[0].details, ["3    const sum = 'none';", '           ~~~']);
});

test('tests: no report, two reports, or a failure that is not named leave the text alone', () => {
   assert.equal(readResult('npm test', 'Error: no test specified'), undefined);
   assert.equal(readResult('npm test', `${NODE}\n${NODE}`), undefined);
   assert.equal(readResult('npm test', 'ℹ tests 2\nℹ pass 1\nℹ fail 1'), undefined);
});

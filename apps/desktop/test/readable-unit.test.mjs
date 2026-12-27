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
const { heightOf, kindOf, readResult } = await import(pathToFileURL(join(folder, 'out.mjs')).href);
const sums = ({ sums }) => sums.map(([words]) => words.en).join(' | ');
const at = (place) => place && [place.file, place.line, place.column].filter(Boolean).join(':');
const rows = ({ rows }) => rows.map(({ mark, hash, who, dir = '', text, side, place, end, box }) => [mark, hash, who, dir + text, side?.en, at(place), end?.en, box?.expected && `${box.expected} not ${box.received}`, ...(box?.lines ?? []), at(box?.place)].filter(Boolean).join(' | '));

test('a command is known by its program, however it is started, and joined commands are left alone', () => {
   const kinds = {
      status: ['git status', 'git -C ../web status', 'git.exe status'],
      log: ['git log -5', 'git --no-pager log'],
      types: ['tsc', 'npx tsc --noEmit', 'pnpm typecheck', 'npm run type-check', 'pnpm exec tsc -p .', 'node_modules/.bin/tsc'],
      lint: ['eslint .', 'npm run lint', 'pnpm --filter @acme/web lint --max-warnings 0', 'yarn eslint src'],
      tests: ['npm test', 'npm t', 'pnpm test:unit', 'node --test test/a.test.mjs', 'CI=1 npx vitest run', 'python -m pytest -q', 'pytest', 'bun run test', 'npm test 2>&1'],
   };
   for (const [kind, all] of Object.entries(kinds)) for (const command of all) assert.equal(kindOf(command), kind, command);
   for (const command of ['git', 'git push', 'git status | cat', 'git status; git log', 'cd web && npm test', 'tsc > out.txt', 'npm run build', 'node app.mjs', 'echo tsc', '', `git log ${'x'.repeat(300)}`]) assert.equal(kindOf(command), undefined, command);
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
   assert.equal(sums(said), '3 changed, 1 new | 2 commits to push');
   assert.deepEqual(rows(said), ['M | src/cart.ts | staged', 'R | a b.ts -> c.ts | staged', 'D | src/old.ts', 'U | test/<img src=x>.ts']);
   assert.equal(sums(readResult('git status', "On branch main\nYour branch is up to date with 'origin/main'.\n\nnothing to commit, working tree clean")), 'No changes');
   assert.equal(sums(readResult('git status', "On branch a\nYour branch and 'origin/a' have diverged,\nand have 1 and 3 different commits each, respectively.\n  (use \"git pull\")\n\nYou have unmerged paths.\n  (fix conflicts)\n\nUnmerged paths:\n  (use \"git add\")\n        both modified:   a.ts\n\nno changes added to commit")), '1 in conflict | 1 commit to push | 3 commits to pull');
   assert.equal(readResult('git status', 'On branch main\ninteractive rebase in progress; onto 1234567\n'), undefined);
   assert.equal(readResult('git status', 'fatal: not a git repository (or any of the parent directories): .git'), undefined);
   assert.equal(readResult('git status -s', ' M src/cart.ts'), undefined);
});

const commit = (letter, refs = '') => `commit ${letter.repeat(40)}${refs}\nAuthor: Ann Lee <ann@example.com>\nDate:   Fri Dec 26 01:11:00 2026 +0700\n\n    Subject ${letter}\n    \n    More words.\n`;
test('git log: one row for a commit, and patches or a page seen twice stay as printed', () => {
   const said = readResult('git log', `${commit('a', ' (HEAD -> main, tag: v1)')}\n${commit('b')}`);
   assert.equal(sums(said), '2 commits');
   assert.deepEqual(rows(said), ['aaaaaaa | Ann Lee | Subject a | HEAD -> main, tag: v1', 'bbbbbbb | Ann Lee | Subject b']);
   assert.equal(said.rows[0].at, Date.parse('2026-12-26T01:11:00+07:00'));
   assert.equal(JSON.stringify(said).includes('ann@'), false);
   // Left from the pager in the middle of a commit. VI: Thoát pager khi đang ở giữa một commit.
   assert.deepEqual(rows(readResult('git log', `${commit('a')}\ncommit ${'c'.repeat(40)}`)).at(-1), 'ccccccc | …');
   assert.equal(readResult('git log -p', `${commit('a')}\ndiff --git a/x b/x\n+++ b/x`), undefined);
   assert.equal(readResult('git log', `${commit('a')}\n${commit('a')}`), undefined);
   assert.deepEqual(rows(readResult('git log --oneline', 'aaaaaaa (HEAD -> main) Subject\nbbbbbbb (fix) of the cart')), ['aaaaaaa | Subject | HEAD -> main', 'bbbbbbb | of the cart | fix']);
   assert.equal(readResult('git log --oneline --stat', 'aaaaaaa Subject\n cart.ts | 2 +-'), undefined);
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
   assert.deepEqual(rows(pretty), ["✕ | Type 'string' is not assignable to type 'number'. | TS2322 | src/cart.ts:3:10 | 3    const sum: number = 'none'; |            ~~~", "✕ | Argument of type '{ a: number; }' is not assignable. | TS2345 | src/cart.ts:7:6 |   Property 'b' is missing in type '{ a: number; }'. | 7 take({ a: 1 }); |        ~~~~~~~~ |   src/cart.ts:6:31 |     6 const take = (x: { a: number; b: string }) => x; |                                     ~"]);
   const plain = readResult('pnpm typecheck', "> acme@1.0.0 typecheck\n> tsc --noEmit\n\nsrc/a.ts(3,10): error TS2322: Wrong.\nsrc/b.ts(4,1): error TS1: Worse.\n ELIFECYCLE  Command failed with exit code 2.");
   assert.equal(sums(plain), '2 errors | in 2 files');
   assert.equal(rows(plain)[0], '✕ | Wrong. | TS2322 | src/a.ts:3:10');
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
   assert.deepEqual(rows(said), ['✕ | React Hook "useState" is called conditionally | react-hooks/rules-of-hooks | C:\\work\\web\\cart.tsx:3:26', "! | 'x' is assigned a value but never used | no-unused-vars | C:\\work\\web\\cart.tsx:4:8", '✕ | Parsing error: Unexpected token | /work/web/b.ts:1:1']);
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
test('tests: the report at the end of each runner with the lines of its progress, and what something else printed before is not touched', () => {
   const node = readResult('node --test', NODE);
   assert.equal(node.from, 1);
   assert.deepEqual(node.meter, [1, 1]);
   assert.equal(sums(node), '1 failed, 1 passed | 1 skipped | 2.2 s');
   assert.deepEqual(rows(node), ['✕ | a.test.mjs | › throws | 1 ms | Error: no such cart | /a.test.mjs:5:30', '✓ | adds | 1 ms']);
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
   assert.equal(sums(vitest), '1 failed, 2 passed | 1 skipped | 244 ms');
   assert.deepEqual(rows(vitest), ['✕ | cart.test.js | › total > rounds half a cent up | 10.01 not 10']);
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
   assert.equal(sums(jest), '1 failed, 2 passed | 1 skipped | 1.218 s');
   assert.deepEqual(rows(jest), ['✕ | cart.test.js | › total › rounds half a cent up | expect(received).toBe(expected) // Object.is equality']);
   const pytest = readResult('pytest', `.F                                                    [100%]
================================== FAILURES ===================================
_________________________________ test_round __________________________________

E   assert 10 == 10.01

test_a.py:3: AssertionError
=========================== short test summary info ===========================
FAILED test_a.py::test_round - assert 10 == 10.01
=================== 1 failed, 2 passed, 1 skipped in 0.50s ====================`);
   assert.equal(pytest.from, 0);
   assert.equal(sums(pytest), '1 failed, 2 passed | 1 skipped | 0.50 s');
   assert.deepEqual(rows(pytest), ['✕ | test_a.py | › test_round | 10.01 not 10 | test_a.py:3']);
   assert.equal(sums(readResult('pytest -q', '..  [100%]\n2 passed in 0.31s')), '2 passed | 0.31 s');
});

// A run whose list names no failure must never read as "passed" when the command failed. VI: Lần chạy mà danh sách không nêu test hỏng thì không bao giờ được đọc thành "đạt" khi lệnh đã hỏng.
const PASSED = NODE.slice(0, NODE.indexOf('\n\n✖ failing')).replace('fail 1', 'fail 0');
const VITEST = ` Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  01:18:35
   Duration  244ms (transform 32%)`;
test('a command that failed for another reason than a test keeps its text', () => {
   assert.equal(sums(readResult('node --test', PASSED, 0)), '1 passed | 1 skipped | 2.2 s');
   assert.equal(readResult('node --test', PASSED, 1), undefined, 'a coverage threshold');
   assert.equal(readResult('npm test', `${PASSED}\n${VITEST}`), undefined, 'two runners');
   assert.equal(readResult('npm test', `${PASSED}\n\n RUN  v5.1.2 C:/work\n\nError: no config`, 1), undefined, 'the second runner did not start');
   assert.equal(sums(readResult('vitest run', VITEST, 0)), '2 passed | 244 ms');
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
   assert.deepEqual(rows(node), ['✕ | a.test.mjs | › throws | 1 ms | Error: no such cart | /a.test.mjs:5:30', '✕ | b.test.mjs | › throws | 1 ms | Error: no such page', '✓ | adds | 1 ms']);
   const block = (file, reason) => `FAIL ./${file}\n  ● total\n\n    ${reason}\n`;
   const jest = readResult('jest', `${block('a.test.js', 'one')}\n${block('b.test.js', 'two')}\nSummary of all failing tests\n${block('a.test.js', 'one')}\nTest Suites: 2 failed, 2 total\nTests:       2 failed, 2 total\nTime:        1.2 s`, 1);
   assert.deepEqual(rows(jest), ['✕ | a.test.js | › total | one', '✕ | b.test.js | › total | two']);
   const head = (words) => `=========== ${words} ===========`;
   const pytest = readResult('pytest', `${head('FAILURES')}\n_____ test_x _____\n>   assert 1 == 2\nE   assert 1 == 2\n_____ test_x _____\nE   assert 3 == 4\n${head('warnings summary')}\nold.py:1: DeprecationWarning\n${head('short test summary info')}\nFAILED a.py::test_x - assert 1 == 2\nFAILED b.py::test_x - assert 3 == 4\n${head('2 failed, 1 warning in 0.50s')}`, 1);
   assert.equal(sums(pytest), '2 failed | 1 warning | 0.50 s');
   assert.deepEqual(rows(pytest), ['✕ | a.py | › test_x | 2 not 1', '✕ | b.py | › test_x | 4 not 3']);
   assert.equal(readResult('pytest', `${head('FAILURES')}\n_____ test_x _____\nE   no\n_____ coverage: platform win32 _____\nName  Stmts\n${head('short test summary info')}\nFAILED a.py::test_x - no\n${head('1 failed in 0.50s')}`, 1), undefined);
});

test('git status: names outside ASCII are spelled out, and "-uno" does not say clean', () => {
   assert.deepEqual(rows(readResult('git status', 'On branch main\nUntracked files:\n\t"t\\341\\273\\207p \\"m\\\\i\\".txt"')), ['U | tệp "m\\i".txt']);
   assert.equal(sums(readResult('git status -uno', 'On branch main\nnothing to commit (use -u to show untracked files)')), 'main | new files not looked for');
   assert.equal(sums(readResult('git status -uno', 'On branch main\nChanges to be committed:\n\tnew file:   a\n\nUntracked files not listed (use -u option to show untracked files)')), '1 changed | new files not looked for');
});

test('a table is as high as the approved mockup draws it: 26 for the head, 27 for a row, and columns of 150 at least', () => {
   const status = readResult('git status', 'On branch main\nChanges not staged for commit:\n\tmodified:   a.ts\n\tmodified:   b.ts');
   assert.equal(heightOf(status, 900), 26 + 2 * 27);
   // The meter, two rows, and a box with the reason and the place. VI: Thanh tỉ lệ, hai hàng, và khung có lý do và vị trí.
   assert.equal(heightOf(readResult('node --test', NODE), 900), 26 + 17 + 2 * 27 + 23 + 2 * 19);
   const grid = { ...status, grid: true, rows: Array.from({ length: 7 }, () => ({ text: 'a' })) };
   assert.equal(heightOf(grid, 23 + 3 * 150 + 2 * 14), 26 + 3 * 27);
   assert.equal(heightOf(grid, 23 + 3 * 150 + 2 * 14 - 1), 26 + 4 * 27);
   assert.equal(heightOf({ ...status, rows: Array.from({ length: 140 }, () => ({ text: 'a' })) }, 900), 26 + 101 * 27);
});

test('tests: a runner tells what passed by file, and the values that a failure compared', () => {
   const vitest = readResult('pnpm test', `> web@2.14.0 test
> vitest run

 RUN  v4.0.1 C:/work

 ✓ src/dia-chi.spec.ts (21 tests) 6ms
 ❯ phi.spec.ts (1 test | 1 failed) 20ms
   × one fee per address 18ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  phi.spec.ts > one fee per address
AssertionError: expected 64000 to be 58000 // Object.is equality

- Expected
+ Received

- 58000
+ 64000

 ❯ phi.spec.ts:24:18
     22|
     24|   expect(fee).toBe(58000);
       |               ^

⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed | 1 passed (2)
      Tests  1 failed | 21 passed (22)
   Start at  01:18:35
   Duration  6.80s (transform 32%)`, 1);
   assert.equal(vitest.from, 0);
   assert.deepEqual(rows(vitest), ['✕ | phi.spec.ts | › one fee per address | 18 ms | 58000 not 64000 | phi.spec.ts:24:18', '✓ | src/dia-chi.spec.ts | 21 tests']);
   const jest = readResult('npx jest', `PASS src/a.test.js (5.2 s)
FAIL src/b.test.js
  ● total

    expect(received).toBe(expected) // Object.is equality

    Expected: 58000
    Received: 64000

      3 |   expect(total()).toBe(58000);
        |                   ^

      at Object.toBe (src/b.test.js:3:19)

Test Suites: 1 failed, 1 passed, 2 total
Tests:       1 failed, 4 passed, 5 total
Snapshots:   0 total
Time:        1.218 s
Ran all test suites.`, 1);
   assert.deepEqual(rows(jest), ['✕ | b.test.js | › total | 58000 not 64000 | src/b.test.js:3:19', '✓ | src/a.test.js | 5.2 s']);
});

test('tests: no report, two reports, or a failure that is not named leave the text alone', () => {
   assert.equal(readResult('npm test', 'Error: no test specified'), undefined);
   assert.equal(readResult('npm test', `${NODE}\n${NODE}`), undefined);
   assert.equal(readResult('npm test', 'ℹ tests 2\nℹ pass 1\nℹ fail 1'), undefined);
});

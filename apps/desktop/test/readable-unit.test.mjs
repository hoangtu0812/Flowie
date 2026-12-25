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

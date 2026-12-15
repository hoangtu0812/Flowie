import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import changesModule from '../dist/changes.js';

const {
   changes,
   commit,
   createPullRequest,
   fileDiff,
   findPullRequest,
   listFiles,
   placeOf,
   push,
   readFile,
   readPullRequest,
   summary,
} = changesModule;
const TOOL = fileURLToPath(new URL('../ci/agent/tool.cjs', import.meta.url));
const windows = process.platform === 'win32';
let home, bin, colleague, work;

const git = (folder, ...args) =>
   execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: 'pipe' }).trim();
const write = (name, text) => writeFile(join(work, name), text);
const save = (message) => (git(work, 'add', '-A'), git(work, 'commit', '-q', '-m', message));
const state = (all = false) => changes(work, 'main', all);
const named = async (all) => (await state(all)).files.map(({ name }) => name).sort();
const diff = (name, status = 'M', all = false) => fileDiff(work, 'main', all, { name, status });
const remote = (url) => git(work, 'remote', 'set-url', 'origin', url);
const answer = (answers) => writeFile(join(bin, 'answers.json'), JSON.stringify(answers));
const calls = () =>
   readFileSync(join(bin, 'calls'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

before(async () => {
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie changes ')));
   bin = join(home, 'bin');
   await mkdir(bin);
   const tool = join(bin, 'tool.cjs');
   await copyFile(TOOL, tool);
   const node = `"${process.execPath}" "${tool}"`;
   if (windows) {
      await copyFile(process.execPath, join(bin, 'gh.exe'));
      await writeFile(join(bin, 'az.cmd'), `@set NODE_OPTIONS=\r\n@${node} az %*\r\n`);
      process.env.NODE_OPTIONS = `--require "${tool.replaceAll('\\', '/')}"`;
      process.env.PATH = `${bin};${process.env.PATH}`;
   } else {
      for (const name of ['gh', 'az']) {
         await writeFile(join(bin, name), `#!/bin/sh\nexec ${node} ${name} "$@"\n`, {
            mode: 0o755,
         });
      }
      for (const name of ['.zprofile', '.bash_profile']) {
         await writeFile(join(home, name), `export PATH="${bin}:$PATH"\n`);
      }
      await writeFile(join(home, '.zshrc'), '');
   }
   Object.assign(process.env, { HOME: home, USERPROFILE: home });
   await writeFile(
      join(home, '.gitconfig'),
      '[user]\nname = Test\nemail = test@localhost\n[core]\nautocrlf = false\n'
   );
});

after(() => rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

// A fresh workspace every time: its own branch, one commit ahead of main.
// VI: Mỗi lần một workspace mới: nhánh riêng, đi trước main một commit.
let count = 0;
beforeEach(async () => {
   await rm(join(bin, 'calls'), { force: true });
   const folder = join(home, `${++count}`);
   await mkdir(folder);
   git(folder, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
   colleague = join(folder, 'colleague');
   work = join(folder, 'việc của tôi');
   git(folder, 'clone', '-q', 'origin.git', colleague);
   for (const name of ['kept.txt', 'gone.txt'])
      await writeFile(join(colleague, name), 'one\ntwo\n');
   git(colleague, 'add', '-A');
   git(colleague, 'commit', '-q', '-m', 'first');
   git(colleague, 'push', '-q', 'origin', 'HEAD:main');
   git(folder, 'clone', '-q', 'origin.git', work);
   git(work, 'remote', 'set-url', '--push', 'origin', join(folder, 'origin.git'));
   git(work, 'checkout', '-q', '-b', 'feature/dtd-12');
   await write('done.txt', 'x');
   save('DTD-12 first step');
});

test('changed files are found whatever they are called', async () => {
   const names = ['báo cáo tháng 12.txt', '[a].txt', '-rf.txt', 'a b  c.txt', 'đồ án/sơ đồ.txt'];
   if (!windows) names.push('*.txt', 'two\nlines\t"x".txt', ':(top)x.txt');
   await mkdir(join(work, 'đồ án'));
   for (const name of names) await write(name, 'new\n');
   await write('picture.bin', Buffer.from([0, 1, 2, 0]));
   await write('kept.txt', 'one\nthree\nfour\n');
   await rm(join(work, 'gone.txt'));
   await write('.gitignore', 'secret\n');
   await write('secret', 'x');

   const { files, branch, base, unpushed, isPublished } = await state();
   assert.deepEqual(
      files.filter(({ status }) => status !== '?'),
      [
         { name: 'gone.txt', status: 'D', added: 0, removed: 2 },
         { name: 'kept.txt', status: 'M', added: 2, removed: 1 },
      ]
   );
   assert.deepEqual(
      await named(),
      [...names, 'picture.bin', 'kept.txt', 'gone.txt', '.gitignore'].sort()
   );
   assert.deepEqual([branch, base, unpushed, isPublished], ['feature/dtd-12', 'main', 1, false]);
   for (const name of names)
      assert.deepEqual((await diff(name, '?')).lines, ['@@ -0,0 +1 @@', '+new']);
   assert.deepEqual(await diff('picture.bin', '?'), { lines: [], cut: false, binary: true });

   // All of them can be committed, and then compared with the base.
   // VI: Commit được tất cả, rồi so với nhánh gốc.
   await commit(work, files, 'Tên có dấu');
   assert.deepEqual(await named(), []);
   assert.deepEqual(await named(true), [...files.map(({ name }) => name), 'done.txt'].sort());
   assert.equal((await diff('picture.bin', 'A', true)).binary, true);
   for (const name of names) assert.equal((await diff(name, 'A', true)).lines[1], '+new');
   const { commits } = await state();
   assert.deepEqual(
      commits.map(({ subject }) => subject),
      ['Tên có dấu', 'DTD-12 first step']
   );
   assert.equal(commits[0].hash, git(work, 'rev-parse', '--short', 'HEAD'));
});

test('what others did on the base is not shown as a change of this workspace', async () => {
   await writeFile(join(colleague, 'theirs.txt'), 'x');
   git(colleague, 'add', '-A');
   git(colleague, 'commit', '-q', '-m', 'theirs');
   git(colleague, 'push', '-q', 'origin', 'HEAD:main', 'HEAD:release');
   git(work, 'fetch', '-q');
   assert.deepEqual(await named(true), ['done.txt']);
   git(work, 'config', 'branch.feature/dtd-12.flowieBase', 'release');
   assert.equal((await state()).base, 'release');
   git(work, 'config', 'branch.feature/dtd-12.flowieBase', 'missing');
   await assert.rejects(state(true), /origin\/missing is not on this computer/);
   assert.deepEqual((await state()).files, []);
});

test('the size of the work is counted from the base', async () => {
   await write('kept.txt', 'one\nthree\nfour\n');
   await write('new.txt', 'x');
   assert.deepEqual(await summary(work, 'main'), { added: 3, removed: 1, untracked: 1 });
});

test('files are listed and read, but only those inside the workspace', async () => {
   await write('.gitignore', 'secret\n');
   await write('secret', 'x');
   await write('báo cáo.txt', 'một\nhai\n');
   await write('picture.bin', Buffer.from([0, 1, 2, 0]));
   await write('empty.txt', '');
   const files = await listFiles(work);
   assert.ok(files.includes('báo cáo.txt') && files.includes('kept.txt'));
   assert.ok(!files.includes('secret'));
   const read = (name) => readFile(work, 'main', name);
   assert.deepEqual((await read('báo cáo.txt')).lines.slice(0, 2), ['một', 'hai']);
   assert.equal((await read('picture.bin')).binary, true);
   assert.ok(!(await read('empty.txt')).binary);
   await writeFile(join(work, '..', 'outside.txt'), 'x');
   await assert.rejects(read('../outside.txt'));
   await assert.rejects(read(join(work, '..', 'outside.txt')));
   if (windows) return;
   await symlink(join(work, '..', 'outside.txt'), join(work, 'way out.txt'));
   await assert.rejects(read('way out.txt'));
});

test('a diff stays small, and shows lines that look like something else', async () => {
   await write('kept.txt', '<img src=x onerror=alert(1)>\n-- a/x\n');
   assert.deepEqual((await diff('kept.txt')).lines, [
      '@@ -1,2 +1,2 @@',
      '-one',
      '-two',
      '+<img src=x onerror=alert(1)>',
      '+-- a/x',
   ]);
   await write('long.txt', 'x\n'.repeat(6000));
   await write('wide.txt', 'x'.repeat(5000));
   await write('huge.txt', 'đường ống\n'.repeat(500_000));
   for (const name of ['long.txt', 'wide.txt', 'huge.txt']) {
      const { lines, cut } = await diff(name, '?');
      assert.equal(cut, true, name);
      assert.ok(lines.length > 1 && lines.length <= 5000, name);
      assert.ok(
         lines.every((line) => line.length <= 1000),
         name
      );
   }
});

test('only the chosen files are committed, even when an agent staged others', async () => {
   await write('kept.txt', 'mine');
   await write('staged.txt', 'agent');
   git(work, 'add', 'staged.txt');
   await write('new.txt', 'x');
   await write('other.txt', 'x');
   await rm(join(work, 'gone.txt'));
   const { files } = await state();
   const choose = (...names) => files.filter(({ name }) => names.includes(name));
   await commit(work, choose('kept.txt', 'gone.txt', 'new.txt'), '-m "x" $(touch pwned)\n\nthân');
   assert.deepEqual(git(work, 'show', '--format=%B', '--name-status', 'HEAD').split('\n'), [
      '-m "x" $(touch pwned)',
      '',
      'thân',
      '',
      '',
      'D\tgone.txt',
      'M\tkept.txt',
      'A\tnew.txt',
   ]);
   assert.deepEqual(await named(), ['other.txt', 'staged.txt']);
   assert.equal(git(work, 'diff', '--cached', '--name-only'), 'staged.txt');
   await assert.rejects(commit(work, [], 'x'), /No file is chosen/);

   const hook = join(work, '.git', 'hooks', 'pre-commit');
   await mkdir(join(work, '.git', 'hooks'), { recursive: true });
   await writeFile(hook, '#!/bin/sh\necho "lint: sai ở dòng 3" >&2\nexit 1\n', { mode: 0o755 });
   await assert.rejects(commit(work, choose('staged.txt'), 'x'), /^Error: lint: sai ở dòng 3$/);
   assert.deepEqual(await named(), ['other.txt', 'staged.txt']);
});

test('pushing never replaces what is on the server', async () => {
   await push(work);
   assert.equal((await state()).unpushed, 0);
   assert.equal((await state()).isPublished, true);
   git(colleague, 'fetch', '-q');
   git(colleague, 'checkout', '-q', 'feature/dtd-12');
   git(colleague, 'commit', '-q', '--allow-empty', '-m', 'theirs');
   git(colleague, 'push', '-q');
   git(work, 'commit', '-q', '--allow-empty', '-m', 'mine');
   await assert.rejects(push(work), /rejected/);
   const there = git(colleague, 'ls-remote', 'origin', 'refs/heads/feature/dtd-12').split('\t')[0];
   assert.equal(there, git(colleague, 'rev-parse', 'HEAD'));
   assert.equal((await state()).unpushed, 1);
   git(work, 'checkout', '-q', '--detach');
   await assert.rejects(push(work), /not on a branch/);
});

const HARD = '-DTD-12: "đường ống" & calc.exe | %PATH% $(touch pwned) `touch pwned` ^ @x';

test('a pull request on GitHub is pushed, then opened with gh', async () => {
   remote('git@github.com:bsr/flowie.git');
   const url = 'https://github.com/bsr/flowie/pull/7';
   await answer({ list: { stdout: '[]' }, create: { stdout: `Creating…\n${url}\n` } });
   assert.equal(await findPullRequest(work), undefined);
   const request = { title: HARD, body: `- một\n\n${HARD}`, base: 'main' };
   assert.equal(await createPullRequest(work, request), url);
   const { name, args, input } = calls()[1];
   const which = ['--repo', 'bsr/flowie', '--head', 'feature/dtd-12', '--base', 'main'];
   assert.equal(name, 'gh');
   assert.deepEqual(args, ['pr', 'create', ...which, `--title=${HARD}`, '--body-file', '-']);
   assert.equal(input, request.body);
   assert.equal((await state()).isPublished, true);

   await answer({ list: { stdout: JSON.stringify([{ url }]) } });
   assert.equal(await findPullRequest(work), url);
   const run = (name, conclusion, status = 'COMPLETED') => ({
      __typename: 'CheckRun',
      name,
      status,
      conclusion,
      detailsUrl: `https://github.com/${name}`,
   });
   const rollup = [
      run('build', 'SUCCESS'),
      run('lint', 'FAILURE'),
      run('e2e', '', 'IN_PROGRESS'),
      run('docs', 'SKIPPED'),
      {
         __typename: 'StatusContext',
         context: 'sonar',
         state: 'PENDING',
         targetUrl: 'javascript:x',
      },
   ];
   const pull = { url, title: 'Lọc', state: 'OPEN', isDraft: false, statusCheckRollup: rollup };
   await answer({ list: { stdout: JSON.stringify([pull]) } });
   const { checks, ...rest } = await readPullRequest(work);
   assert.deepEqual(rest, { url, title: 'Lọc', state: 'OPEN' });
   assert.deepEqual(
      checks.map(({ name, result }) => [name, result]),
      [
         ['build', 'passed'],
         ['lint', 'failed'],
         ['e2e', 'running'],
         ['docs', 'skipped'],
         ['sonar', 'running'],
      ]
   );
   await answer({ list: { stderr: 'To get started, please run: gh auth login\n', code: 4 } });
   await assert.rejects(
      findPullRequest(work),
      /^Error: To get started, please run: gh auth login$/
   );
});

test('a pull request on Azure DevOps is opened with az, its words kept off the command line', async () => {
   remote('https://someone@dev.azure.com/bsr/S%E1%BB%91%20h%C3%B3a/_git/My%20App');
   const url = 'https://dev.azure.com/bsr/S%E1%BB%91%20h%C3%B3a/_git/My%20App/pullrequest/42';
   await answer({ list: { stdout: '\n' }, create: { stdout: '42\n' } });
   assert.equal(await findPullRequest(work), undefined);
   const request = { title: HARD, body: `- một\n\n${HARD}`, base: 'main' };
   assert.equal(await createPullRequest(work, request), url);
   const { args, texts } = calls()[1];
   assert.deepEqual(texts, [HARD, request.body]);
   assert.ok(!args.join(' ').includes('calc'));
   const value = (option) => args[args.indexOf(option) + 1];
   assert.deepEqual(
      ['--organization', '--project', '--repository', '--source-branch', '--target-branch'].map(
         value
      ),
      ['https://dev.azure.com/bsr', 'Số hóa', 'My App', 'feature/dtd-12', 'main']
   );
   await answer({
      list: { stdout: '42\n' },
      create: { stderr: 'ERROR: TF401179: đã có\n', code: 1 },
   });
   assert.equal(await findPullRequest(work), url);
   await assert.rejects(createPullRequest(work, request), /^Error: ERROR: TF401179: đã có$/);

   // Names that would mean something to the shell never get there.
   // VI: Tên có nghĩa riêng với shell thì không bao giờ tới được đó.
   const before = calls().length;
   await assert.rejects(createPullRequest(work, { ...request, base: 'x"&calc' }), /branch name/);
   git(work, 'checkout', '-q', '-b', 'a&b');
   await assert.rejects(findPullRequest(work), /branch name/);
   assert.equal(calls().length, before);
   assert.equal(existsSync(join(work, 'pwned')), false);
});

test('only GitHub and Azure DevOps addresses are taken', () => {
   const azure = { organization: 'bsr', project: 'Số', repository: 'App' };
   for (const [url, place] of [
      ['https://github.com/bsr/flowie.git', { github: 'bsr/flowie' }],
      ['https://me:pw@github.com/bsr/flowie', { github: 'bsr/flowie' }],
      ['ssh://git@github.com/bsr/flowie.git', { github: 'bsr/flowie' }],
      ['https://me@dev.azure.com/bsr/S%E1%BB%91/_git/App', azure],
      ['https://bsr.visualstudio.com/DefaultCollection/S%E1%BB%91/_git/App', azure],
      ['https://bsr.visualstudio.com/App/_git/App', { ...azure, project: 'App' }],
      ['https://dev.azure.com/bsr/_git/App', { ...azure, project: 'App' }],
      ['git@ssh.dev.azure.com:v3/bsr/S%E1%BB%91/App', azure],
      ['https://github.com.evil.test/bsr/flowie', undefined],
      ['https://gitlab.com/bsr/flowie', undefined],
      ['https://dev.azure.com/bsr/a%22%26calc/_git/App', undefined],
      ['https://dev.azure.com/bsr/%24(x)/_git/App', undefined],
      ['/home/me/repository', undefined],
   ]) {
      assert.deepEqual(placeOf(url), place, url);
   }
});

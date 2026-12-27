// The readers of src/ai/readable-more.ts, each on what the program really prints on a terminal (DTD-2153).
// VI: Các hàm đọc của src/ai/readable-more.ts, mỗi hàm chạy trên đúng chữ mà chương trình in ra terminal (DTD-2153).
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const folder = mkdtempSync(join(tmpdir(), 'flowie-readable-more-'));
after(() => rmSync(folder, { recursive: true, force: true }));
await build({ stdin: { contents: "export * from './readable'; export * from './readable-more';", resolveDir: fileURLToPath(new URL('../src/ai', import.meta.url)) }, outfile: join(folder, 'readable.mjs'), bundle: true, format: 'esm', platform: 'neutral', logLevel: 'error' });
const { completed, entryOf, kindOf, pullOf, readResult } = await import(pathToFileURL(join(folder, 'readable.mjs')).href);

const read = (command, output, code = 0) => readResult(command, output.replace(/^\n/, ''), code);
const sums = (result, lang = 'en') => result.sums.map(([words]) => words[lang]);
// A row in one line, as a person reads it from left to right. VI: Một hàng ghi thành một dòng, theo thứ tự đọc từ trái sang.
const rowsOf = (result) => result.rows.map((row) => [row.tone, row.mark, row.hash, (row.dir ?? '') + row.text, row.side?.en, row.plus !== undefined ? `+${row.plus} -${row.minus}` : undefined, row.end?.en, row.endTone].filter(Boolean).join(' | '));

test('each command has its kind, and its near relatives have none', () => {
   const kinds = { 'docker ps': 'docker', 'docker ps -a': 'docker', 'gh pr list --limit 3': 'pulls', 'gh run list': 'runs', ls: 'files', 'ls -la src': 'files', dir: 'files', 'git branch -vv': 'branch', 'git diff --stat HEAD~2': 'diff', 'npm install': 'install', 'npm ci': 'install', 'pnpm install': 'install', 'pnpm add zod': 'install' };
   for (const [command, kind] of Object.entries(kinds)) assert.equal(kindOf(command), kind, command);
   for (const command of ['docker images', 'gh pr view 3', 'gh run watch', 'ls | wc -l', 'git diff > a.patch', 'npm uninstall x']) assert.equal(kindOf(command), undefined, command);
});

const DOCKER = `
CONTAINER ID   IMAGE                COMMAND                  CREATED        STATUS                          PORTS                                         NAMES
1f0c2c8a7f11   postgres:16-alpine   "docker-entrypoint.s…"   2 hours ago    Up 2 hours (healthy)            0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp   flowie-db
9ab34cde0012   redis:7              "docker-entrypoint.s…"   2 hours ago    Up 2 hours                      6379/tcp                                      flowie-redis
7cc1d2e3f4a5   flowie-api           "uvicorn app.main:ap…"   3 hours ago    Restarting (1) 12 seconds ago                                                 flowie-api`;
test('docker ps: how each container stands, its image, and its port or the words of its error', () => {
   const found = read('docker ps', DOCKER);
   assert.deepEqual([sums(found), sums(found, 'vi'), found.tone], [['3 containers', '1 with an error'], ['3 container', '1 lỗi'], 'good']);
   assert.deepEqual(rowsOf(found), ['good | ● | flowie-db | postgres:16-alpine | :5432', 'good | ● | flowie-redis | redis:7 | running', 'bad | ● | flowie-api | flowie-api | error, restarting | bad']);
});
test('docker ps: nothing running, stopped ones, a daemon that is not there, and a status it does not know', () => {
   const head = DOCKER.split('\n')[1];
   assert.deepEqual(sums(read('docker ps', head)), ['No containers running']);
   assert.deepEqual(sums(read('docker ps -a', head)), ['No containers']);
   const at = (status) => read('docker ps -a', `${head}\n${'7cc1d2e3f4a5   flowie-api           "uvicorn"'.padEnd(head.indexOf('STATUS'))}${status.padEnd(head.indexOf('NAMES') - head.indexOf('STATUS'))}api`);
   assert.deepEqual(rowsOf(at('Exited (0) 3 days ago')), ['dim | ● | api | flowie-api | not running | dim']);
   assert.deepEqual(rowsOf(at('Exited (137) 3 days ago')), ['bad | ● | api | flowie-api | error, code 137 | bad']);
   assert.deepEqual(rowsOf(at('Up 3 days (unhealthy)')), ['bad | ● | api | flowie-api | unhealthy | bad']);
   assert.equal(at('Sleeping'), undefined);
   assert.equal(read('docker ps', 'failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct', 1), undefined);
   assert.equal(read('docker ps -q', '1f0c2c8a7f11'), undefined);
   assert.equal(read('docker ps --format json', '{"ID":"1f0c2c8a7f11"}'), undefined);
});

const PULLS = `

Showing 3 of 23 open pull requests in someone/project

ID    TITLE                                             BRANCH                            CREATED AT
#662  fix(desktop): a question is on disk before th...  claude/dtd-2182-question-on-disk  about 1 minute ago
#660  Flowie Desktop 0.47.0: the approved mockup (D...  claude/desktop-0.47.0             about 24 minutes ago
#659  feat(desktop): three layouts: loose tiles, jo...  claude/dtd-2158-layouts           about 36 minutes ago`;
test('gh pr list: the number, the title, and the key to ask for its author and checks by', () => {
   const found = read('gh pr list --limit 3', PULLS);
   assert.deepEqual([sums(found), sums(found, 'vi')], [['3 open pull requests', 'of 23'], ['3 pull request đang mở', 'trên tổng 23']]);
   assert.deepEqual(rowsOf(found)[0], '#662 | fix(desktop): a question is on disk before th... | about 1 minute ago');
   assert.deepEqual(found.rows.map(({ key }) => key), ['someone/project#662', 'someone/project#660', 'someone/project#659']);
   assert.deepEqual(sums(read('gh pr list -s all', PULLS.replace('23 open pull requests in someone/project', '662 pull requests in someone/project that match your search'))), ['3 pull requests', 'of 662']);
   assert.deepEqual(sums(read('gh pr list', 'no open pull requests in someone/project')), ['No pull requests']);
   // One row short of what it says it shows. VI: Thiếu một hàng so với con số nó ghi.
   assert.equal(read('gh pr list', PULLS.split('\n').slice(0, -1).join('\n')), undefined);
   assert.equal(read('gh pr list --json number', '[{"number":662}]'), undefined);
});

test('gh run list: every state in colour and words, with how long it took', () => {
   const found = read('gh run list', `
Working...
STATUS  TITLE                            WORKFLOW                BRANCH                  EVENT              ID           ELAPSED  AGE
*       desktop-installers               desktop-installers      claude/dtd-2182-que...  workflow_dispatch  52124357425  1m25s    about 1 minute ago
X       Flowie Desktop 0.47.0: the a...  mobile-manifest         claude/desktop-0.47.0   pull_request       52124319484  23s      about 1 minute ago
✓       Flowie Desktop 0.47.0: the a...  Verify MCP and appl...  claude/desktop-0.47.0   pull_request       52121581504  14m25s   about 24 minutes ago`);
   assert.deepEqual(sums(found), ['3 runs', '1 failed', '1 running']);
   assert.deepEqual(rowsOf(found), [
      'warn | ● | desktop-installers | desktop-installers · claude/dtd-2182-que... | running · 1m25s | warn',
      'bad | ✕ | Flowie Desktop 0.47.0: the a... | mobile-manifest · claude/desktop-0.47.0 | failed · 23s | bad',
      'good | ✓ | Flowie Desktop 0.47.0: the a... | Verify MCP and appl... · claude/desktop-0.47.0 | passed · 14m25s | good',
   ]);
   assert.deepEqual(sums(read('gh run list', 'no runs found')), ['No runs']);
   assert.equal(read('gh run list', 'completed\tsuccess\ttitle\tworkflow\tmain\tpush\t1\t2m\t2026-12-27T10:00:00Z'), undefined);
});

test('git branch: the one we are on, those open elsewhere, and how far each is from its upstream', () => {
   const plain = read('git branch', '  claude/dtd-2126-guards\n+ claude/dtd-2127-web-dates\n* main');
   assert.deepEqual([sums(plain), sums(plain, 'vi')], [['3 branches', 'on main'], ['3 nhánh', 'đang ở main']]);
   assert.deepEqual(rowsOf(plain), ['dim | claude/dtd-2126-guards', 'dim | + | claude/dtd-2127-web-dates | open in another worktree', 'good | ● | main | you are here']);
   assert.deepEqual(rowsOf(read('git branch -vv', `
  claude/connect    b418a730 [origin/claude/connect: ahead 2, behind 8] docs(changelog): number (DTD-2132)
+ claude/polish     8bc0eadc (C:/fldesk) [origin/claude/polish] fix(desktop): readable (DTD-2125)
  old               5cdc4703 [origin/old: gone] fix: last
* tasks             5cdc4703 fix(desktop): after Stop the queue waits`)), [
      'dim | b418a73 | claude/connect | docs(changelog): number (DTD-2132) | ↑2 ↓8',
      'dim | + | 8bc0ead | claude/polish | open in another worktree',
      'dim | 5cdc470 | old | fix: last | upstream gone | warn',
      'good | ● | 5cdc470 | tasks | you are here',
   ]);
   assert.deepEqual(rowsOf(read('git branch -v', '  a 5cdc4703 [behind 3] fix: x\n  b 5cdc4703 [WIP] y')), ['dim | 5cdc470 | a | fix: x | ↓3', 'dim | 5cdc470 | b | [WIP] y']);
   assert.deepEqual(rowsOf(read('git branch -r', '  origin/HEAD -> origin/main\n  origin/main')), ['dim | origin/HEAD | → origin/main', 'dim | origin/main']);
   assert.deepEqual(rowsOf(read('git branch', '* (HEAD detached at 32c2027e)\n  main')), ['good | ● | (HEAD detached at 32c2027e) | you are here', 'dim | main']);
   assert.equal(read('git branch -d old', 'Deleted branch old (was 5cdc4703).'), undefined);
   assert.equal(read('git branch', ''), undefined);
});

const DIFF = `
diff --git a/CHANGELOG.md b/CHANGELOG.md
index 5c2bca69..773c5f6b 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -69,4 +69,5 @@ pull request and commit references, which are for us.

 ### Fixed

+- Flowie Desktop: a question is on disk.
 - Flowie Desktop: line endings.
diff --git a/src/old name.ts b/src/old name.ts
deleted file mode 100644
index 54bbd2ab..00000000
--- a/src/old name.ts
+++ /dev/null
@@ -1,2 +0,0 @@
--- a comment in SQL
-second
\\ No newline at end of file
diff --git a/src/a.ts b/src/b.ts
similarity index 90%
rename from src/a.ts
rename to src/b.ts
index 1111111..2222222 100644
--- a/src/a.ts
+++ b/src/b.ts
@@ -1 +1 @@
-one
+two
diff --git a/icon.png b/icon.png
new file mode 100644
index 0000000..2222222
Binary files /dev/null and b/icon.png differ`;
test('git diff: one row per file with what was added and removed', () => {
   const found = read('git diff', DIFF);
   assert.deepEqual([sums(found), sums(found, 'vi'), found.tone], [['4 files changed', '+2 −3'], ['4 file đổi', '+2 −3'], 'warn']);
   assert.deepEqual(rowsOf(found), ['warn | M | CHANGELOG.md | +1 -0', 'bad | D | src/old name.ts | +0 -2', 'warn | R | src/b.ts | +1 -1', 'good | A | icon.png | binary']);
});
test('git diff: a patch with a line missing or cut short keeps its text', () => {
   assert.equal(read('git diff', DIFF.replace('-second\n', '')), undefined);
   assert.equal(read('git diff', DIFF.split('\n').slice(0, 9).join('\n')), undefined);
   assert.equal(read('git diff', DIFF.split('\n').slice(4).join('\n')), undefined);
   assert.equal(read('git diff', ''), undefined);
   assert.equal(read('git diff --word-diff', DIFF.replace('+- Flowie', '{+- Flowie')), undefined);
});
test('git diff --stat, --numstat, --name-status and --name-only', () => {
   const stat = read('git diff --stat HEAD~60', `
 apps/desktop/icons/tray.png        |  Bin 1062 -> 859 bytes
 apps/desktop/src/ai-ui/App.tsx     |  476 ++---
 apps/desktop/src/ai-ui/Corner.tsx  |  129 ++
 apps/desktop/src/ai-ui/BotTile.tsx |   51 -
 apps/desktop/src/ai-ui/a.ts        |    4 +-+-`.replace('+-+-', '++--') + '\n 5 files changed, 300 insertions(+), 400 deletions(-)');
   assert.deepEqual(rowsOf(stat), [
      'apps/desktop/icons/tray.png | binary', 'apps/desktop/src/ai-ui/App.tsx | 476 lines', 'apps/desktop/src/ai-ui/Corner.tsx | +129 -0',
      'apps/desktop/src/ai-ui/BotTile.tsx | +0 -51', 'apps/desktop/src/ai-ui/a.ts | +2 -2',
   ]);
   assert.deepEqual(sums(stat), ['5 files changed', '+300 −400']);
   assert.equal(read('git diff --stat', ' a.ts | 2 ++\n 2 files changed, 2 insertions(+)'), undefined);
   assert.deepEqual(rowsOf(read('git diff --numstat', '2       0       CHANGELOG.md\n-       -       a.png')), ['CHANGELOG.md | +2 -0', 'a.png | binary']);
   assert.deepEqual(rowsOf(read('git diff --name-status', 'M       CHANGELOG.md\nD       src/a.ts')), ['warn | M | CHANGELOG.md', 'bad | D | src/a.ts']);
   assert.deepEqual(rowsOf(read('git diff --name-only', 'src/a.ts\nb.md')), ['src/a.ts', 'b.md']);
});

test('npm install: how many packages, what is no longer supported, and what is not safe', () => {
   const found = read('npm install', `
npm warn deprecated uuid@3.4.0: uuid@10 and below is no longer supported.

added 49 packages, and audited 50 packages in 12s

3 packages are looking for funding
  run \`npm fund\` for details

5 vulnerabilities (3 moderate, 2 critical)

Some issues need review, and may require choosing
a different dependency.

Run \`npm audit\` for details.`);
   assert.deepEqual([sums(found), sums(found, 'vi'), found.tone], [['49 packages added', '12s'], ['Thêm 49 gói', '12s'], 'warn']);
   assert.deepEqual(rowsOf(found), ['warn | ! | uuid@3.4.0 | uuid@10 and below is no longer supported.', 'bad | ! | 5 vulnerabilities | 3 moderate, 2 critical']);
   const none = read('npm i', '\nup to date, audited 50 packages in 9s\n\nfound 0 vulnerabilities');
   assert.deepEqual([sums(none), none.rows, none.tone], [['Up to date', '9s'], [], 'good']);
   assert.deepEqual(sums(read('npm i', 'added 1 package, removed 2 packages, and audited 50 packages in 9s\nfound 0 vulnerabilities')), ['1 package added', '2 removed', '9s']);
   assert.equal(read('npm install', 'npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree', 1), undefined);
   assert.equal(read('npm install', '> app@1.0.0 postinstall\n> node setup.js\n\nready\nadded 1 package in 1s'), undefined);
});
test('pnpm install: the packages of the project itself', () => {
   const found = read('pnpm install', `
 WARN\u2009 deprecated request@2.88.2: request has been deprecated, see https://github.com/request/request/issues/3142
 WARN  2 deprecated subdependencies found: har-validator@5.1.5, uuid@3.4.0
Packages: +49
+++++++++++++++++++++++++++++++++++++++++++++++++
Progress: resolved 49, reused 14, downloaded 35, added 49, done

dependencies:
+ is-odd 3.0.1
+ request 2.88.2 deprecated

Done in 4.5s using pnpm v9.15.9`);
   assert.deepEqual([sums(found), found.tone], [['49 packages added', '4.5s'], 'warn']);
   assert.deepEqual(rowsOf(found), [
      'good | + | is-odd | 3.0.1', 'good | + | request | 2.88.2 | no longer supported | warn',
      'warn | ! | request@2.88.2 | request has been deprecated, see https://github.com/request/request/issues/3142', 'warn | ! | har-validator@5.1.5 | no longer supported', 'warn | ! | uuid@3.4.0 | no longer supported',
   ]);
   assert.deepEqual(sums(read('pnpm i', 'Lockfile is up to date, resolution step is skipped\nAlready up to date\nDone in 3s using pnpm v9.15.9')), ['Up to date', '3s']);
   assert.equal(read('pnpm i', 'Packages: +49\nProgress: resolved 49, reused 14, downloaded 3, added 2'), undefined);
});

test('ls: names in columns, folders told apart only where ls says so', () => {
   const plain = read('ls', "AGENTS.md     docs            'my file.txt'\napps          ruff.toml");
   assert.deepEqual([sums(plain), plain.grid], [['5 items'], true]);
   assert.deepEqual(plain.rows.map(({ text, icon }) => [text, icon]), [['AGENTS.md', undefined], ['docs', undefined], ['my file.txt', undefined], ['apps', undefined], ['ruff.toml', undefined]]);
   const marked = read('ls -F', 'AGENTS.md  docs/  run.sh*\napps/');
   assert.deepEqual([sums(marked), sums(marked, 'vi')], [['2 folders, 2 files'], ['2 thư mục, 2 file']]);
   assert.deepEqual(marked.rows.map(({ text, icon }) => [text, icon]), [['docs', 'folder'], ['apps', 'folder'], ['AGENTS.md', 'file'], ['run.sh', 'file']]);
   assert.deepEqual(read('ls -1', 'a b.txt\nc').rows.map(({ text }) => text), ['a b.txt', 'c']);
   assert.equal(read('ls apps docs', 'apps:\nweb\n\ndocs:\nplan.md'), undefined);
   assert.equal(read('ls nothing', "ls: cannot access 'nothing': No such file or directory", 2), undefined);
   assert.equal(read('ls', ''), undefined);
});
test('ls -l keeps sizes and dates, one to a row', () => {
   const found = read('ls -la', `
total 1453
drwxr-xr-x 1 Some One 197121      0 Dec 27 21:40 .
drwxr-xr-x 1 Some One 197121      0 Dec 27 21:30 ..
-rw-r--r-- 1 Some One 197121   8155 Dec 27 21:30 my notes.md
drwxr-xr-x 1 Some One 197121      0 Dec 27 21:30 apps
lrwxrwxrwx 1 Some One 197121     11 Dec  7  2025 now -> releases/42`);
   assert.deepEqual([sums(found), found.grid], [['3 items'], undefined]);
   assert.deepEqual(rowsOf(found), ['dim | my notes.md | Dec 27 21:30 | 8155', 'apps | Dec 27 21:30', 'now | → releases/42']);
});
test('dir of PowerShell and of cmd.exe', () => {
   const shell = read('dir', `


    Directory: C:\\work


Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
d-----        27/12/2026     21:30                my apps
-a----        12/27/2026   9:30 PM           8155 AGENTS.md`);
   assert.deepEqual([sums(shell), shell.grid], [['1 folder, 1 file'], true]);
   assert.deepEqual(shell.rows.map(({ text, icon }) => [text, icon]), [['my apps', 'folder'], ['AGENTS.md', 'file']]);
   const cmd = ` Volume in drive C has no label.
 Volume Serial Number is 124B-7DBB

 Directory of C:\\work

27/12/2026  21:40    <DIR>          .
27/12/2026  21:30             6,783 .env.example
27/12/2026  21:30    <DIR>          my apps
               1 File(s)          6,783 bytes
               2 Dir(s)  821,494,693,888 bytes free`;
   assert.deepEqual(read('dir', cmd).rows.map(({ text, icon }) => [text, icon]), [['my apps', 'folder'], ['.env.example', 'file']]);
   assert.equal(read('dir', cmd.replace('1 File(s)', '2 File(s)')), undefined);
   assert.deepEqual(read('dir /b', 'my apps\na.txt').rows.map(({ text }) => text), ['my apps', 'a.txt']);
});

test('what is found out later goes into the same rows', () => {
   const pulls = read('gh pr list --limit 3', PULLS);
   const pull = { title: 'fix(desktop): a question is on disk before the chat says it waits', author: 'Mai Tran', state: 'open', failed: 0, running: 0, passed: 0 };
   const full = completed(pulls, { 'someone/project#662': pullOf({ ...pull, failed: 1, running: 2, passed: 9 }), 'someone/project#660': pullOf(pull) });
   assert.deepEqual([full.rows.length, full.rows[0].who, full.rows[0].text, full.rows[2]], [3, 'Mai Tran', pull.title, pulls.rows[2]]);
   const said = (more) => { const { end, endTone } = pullOf({ ...pull, ...more }); return [end?.vi, end?.en, endTone]; };
   assert.deepEqual([{ failed: 2 }, { running: 1, passed: 3 }, { passed: 3 }, { state: 'merged', failed: 1 }, { state: 'closed' }, {}].map(said), [
      ['2 check lỗi', '2 failed', 'bad'], ['đang chạy', 'running', 'warn'], ['đạt', 'passed', 'good'], ['đã merge', 'merged', 'info'], ['đã đóng', 'closed', 'dim'], [undefined, undefined, undefined],
   ]);
   const plain = read('ls apps/', 'README.md  desktop  web');
   assert.deepEqual(plain.rows.map(({ key }) => key), ['apps/README.md', 'apps/desktop', 'apps/web']);
   const listed = completed(plain, { 'apps/README.md': entryOf(false), 'apps/desktop': entryOf(true), 'apps/web': entryOf(true) });
   assert.deepEqual([sums(listed, 'vi'), listed.rows.map(({ text, icon }) => [text, icon])], [['2 thư mục, 1 file'], [['desktop', 'folder'], ['web', 'folder'], ['README.md', 'file']]]);
   assert.deepEqual(sums(completed(plain, { 'apps/web': entryOf(true) })), ['3 items'], 'one that is not known leaves the count as it was');
   assert.deepEqual([read('ls *.md', 'a.md  b.md').rows[0].key, read('ls -a', 'a.md  b.md').rows[0].key], ['a.md', 'a.md']);
   assert.equal(completed(plain), plain);
});

// The code the PM reads (DTD-2444), against real Git folders and without the app: always the newest of the main branch, and the folder the
// person works in stays as it is, whatever state it is in. When the remote cannot be reached, it says so and how old its copy is.
// VI: Code mà PM đọc (DTD-2444), với thư mục Git thật và không cần app: luôn là bản mới nhất của nhánh chính, và thư mục người dùng đang làm
// VI: giữ nguyên, dù đang ở trạng thái nào. Khi không tới được remote thì nói rõ, kèm tuổi của bản đang có.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let PmSources, fetchBase;
let count = 0;
before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-pm-source-')));
   const electron = join(folder, 'electron.cjs');
   writeFileSync(electron, "exports.app = { getVersion: () => '0.0.0-test' };");
   const file = join(folder, 'pm-source.mjs');
   await build({ entryPoints: ['src/ai/pm-source.ts'], bundle: true, format: 'esm', platform: 'node', alias: { electron }, outfile: file, logLevel: 'silent', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
   ({ PmSources } = await import(pathToFileURL(file).href));
   const own = join(folder, 'git.mjs');
   await build({ entryPoints: ['src/ai/git.ts'], bundle: true, format: 'esm', platform: 'node', alias: { electron }, outfile: own, logLevel: 'silent', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
   ({ fetchBase } = await import(pathToFileURL(own).href));
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const read = (source, name = 'a.txt') => readFileSync(join(source.folder, name), 'utf8').replaceAll('\r\n', '\n');

// A project whose origin another person pushes to. VI: Một dự án có origin mà người khác đẩy lên.
function project({ remote = true } = {}) {
   const main = join(folder, `p${(count += 1)}`);
   mkdirSync(main);
   git(main, 'init', '-q', '-b', 'main');
   writeFileSync(join(main, 'a.txt'), 'one\n');
   git(main, 'add', '-A');
   git(main, 'commit', '-q', '-m', 'one');
   const all = { main, origin: `${main}.git`, repo: { id: main, path: main }, root: `${main}-copies` };
   if (remote) {
      git(folder, 'clone', '-q', '--bare', main, all.origin);
      git(main, 'remote', 'add', 'origin', all.origin);
      git(main, 'fetch', '-q', 'origin');
      git(main, 'remote', 'set-head', 'origin', 'main');
      const other = `${main}-other`;
      git(folder, 'clone', '-q', all.origin, other);
      all.push = (words) => {
         writeFileSync(join(other, 'a.txt'), words);
         git(other, 'commit', '-q', '-am', words.trim());
         git(other, 'push', '-q', 'origin', 'main');
         return git(other, 'rev-parse', 'HEAD');
      };
   }
   return all;
}

test('the PM reads the newest main while the person’s folder, branch, index and files stay as they are', async () => {
   const { main, repo, root, push } = project();
   // Hooks of the project, which must not run. VI: Hook của dự án, không được chạy.
   const ran = join(folder, 'hook-ran');
   for (const name of ['post-checkout', 'reference-transaction']) {
      writeFileSync(join(main, '.git', 'hooks', name), `#!/bin/sh\necho x >> '${ran.replaceAll('\\', '/')}'\n`);
      chmodSync(join(main, '.git', 'hooks', name), 0o755);
   }
   git(main, 'config', 'core.hooksPath', join(main, '.git', 'none'));
   git(main, 'checkout', '-q', '-b', 'old-cart');
   git(main, 'config', '--unset', 'core.hooksPath');
   writeFileSync(join(main, 'a.txt'), 'staged\n');
   git(main, 'add', 'a.txt');
   writeFileSync(join(main, 'a.txt'), 'unfinished\n');
   writeFileSync(join(main, 'new.txt'), 'mine\n');
   // What the person fetched to merge next. VI: Thứ người dùng vừa lấy về để gộp tiếp.
   writeFileSync(join(main, '.git', 'FETCH_HEAD'), `${git(main, 'rev-parse', 'HEAD')}\t\tbranch 'theirs' of elsewhere\n`);
   const state = () => [readFileSync(join(main, '.git', 'FETCH_HEAD'), 'utf8'), git(main, 'symbolic-ref', 'HEAD'), git(main, 'rev-parse', 'HEAD', 'main', 'old-cart'), git(main, '--no-optional-locks', 'status', '--porcelain'), readFileSync(join(main, '.git', 'index')).toString('hex'), readFileSync(join(main, 'a.txt'), 'utf8'), git(main, 'worktree', 'list'), git(main, 'for-each-ref', 'refs/heads', 'refs/tags', 'refs/stash')];
   const was = state();
   const newest = push('two\n');

   const sources = new PmSources(root);
   const source = await sources.of(repo);
   assert.deepEqual([source.branch, source.commit, source.why, read(source), existsSync(join(source.folder, 'new.txt'))], ['main', newest, undefined, 'two\n', false]);
   assert.ok(Date.now() - source.at < 30_000);
   assert.deepEqual(state(), was);

   // Asked again at once it is the same copy; asked by the person it fetches. What was written into the copy is gone.
   // VI: Hỏi lại ngay thì vẫn bản đó; người dùng yêu cầu thì lấy về. Gì đã ghi vào bản này thì mất.
   const later = push('three\n');
   assert.equal(await fetchBase(main, 'origin/main'), true);
   assert.equal(git(main, 'rev-parse', 'origin/main'), later);
   writeFileSync(join(source.folder, 'junk.txt'), 'x');
   writeFileSync(join(source.folder, 'a.txt'), 'x');
   assert.equal((await sources.of(repo)).commit, newest);
   const again = await sources.of(repo, true);
   assert.deepEqual([again.folder, again.commit, read(again), existsSync(join(again.folder, 'junk.txt'))], [source.folder, later, 'three\n', false]);
   assert.deepEqual(state(), was);
   assert.equal(existsSync(join(source.folder, '.git', 'hooks', 'post-checkout')), false);
   assert.equal(git(source.folder, 'rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD');
});

test('a project without a remote is read at its own main branch', async () => {
   const { main, repo, root } = project({ remote: false });
   writeFileSync(join(main, 'a.txt'), 'unfinished\n');
   const source = await new PmSources(root).of(repo);
   assert.deepEqual([source.branch, source.commit, source.at, source.why, read(source)], ['main', git(main, 'rev-parse', 'main'), undefined, 'local', 'one\n']);
});

test('no network: the PM keeps the newest copy there is, and says when it was fetched', async () => {
   const { origin, repo, root, push } = project();
   const newest = push('two\n');
   const first = await new PmSources(root).of(repo);
   renameSync(origin, `${origin}-gone`);
   // After Flowie was closed too. VI: Cả sau khi Flowie đóng rồi mở.
   const source = await new PmSources(root).of(repo);
   assert.deepEqual([source.why, source.commit, source.at, read(source)], ['offline', newest, first.at, 'two\n']);
   renameSync(`${origin}-gone`, origin);
   assert.equal((await new PmSources(root).of(repo)).why, undefined);
});

test('a remote that asks for a sign-in is not waited for, and nothing asks the person', async () => {
   const { main, repo, root } = project();
   const asked = [];
   const server = createServer((request, answer) => (asked.push(request.url), answer.writeHead(401, { 'WWW-Authenticate': 'Basic realm="x"' }).end()));
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   try {
      git(main, 'config', 'credential.helper', '');
      git(main, 'remote', 'set-url', 'origin', `http://127.0.0.1:${server.address().port}/shop.git`);
      const source = await new PmSources(root).of(repo);
      assert.deepEqual([source.why, source.at, read(source)], ['signin', undefined, 'one\n']);
      assert.ok(asked.length);
   } finally {
      server.close();
      server.closeAllConnections();
   }
});

test('a server that does not let this account read is not called unreachable', async () => {
   const { main, repo, root } = project();
   const server = createServer((_, answer) => answer.writeHead(403).end());
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   try {
      git(main, 'remote', 'set-url', 'origin', `http://127.0.0.1:${server.address().port}/shop.git`);
      const source = await new PmSources(root).of(repo);
      assert.deepEqual([source.why, read(source)], ['denied', 'one\n']);
   } finally {
      server.close();
      server.closeAllConnections();
   }
});

test('what came after the PM stopped waiting is read at the next turn, and a turn that begins meanwhile waits for the files', async () => {
   const { main, origin, repo, root, push } = project();
   const newest = push('two\n');
   git(origin, 'update-server-info');
   let open;
   const opened = new Promise((done) => (open = done));
   const server = createServer(async (request, answer) => {
      await opened;
      const file = join(origin, new URL(request.url, 'http://x').pathname.replace('/shop.git/', ''));
      return existsSync(file) ? answer.writeHead(200).end(readFileSync(file)) : answer.writeHead(404).end();
   });
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   try {
      git(main, 'remote', 'set-url', 'origin', `http://127.0.0.1:${server.address().port}/shop.git`);
      const sources = new PmSources(root, 2000);
      assert.deepEqual((({ why, commit }) => [why, commit === newest])(await sources.of(repo)), ['offline', false]);
      open();
      for (const end = Date.now() + 10_000; git(main, 'rev-parse', 'origin/main') !== newest && Date.now() < end; ) await new Promise((done) => setTimeout(done, 50));
      // Git may take a moment to end after the newest code is there. VI: Mã mới đã về rồi git vẫn có thể cần một lát để kết thúc.
      let next = await sources.of(repo);
      for (const end = Date.now() + 10_000; next.why && Date.now() < end; next = await sources.of(repo)) await new Promise((done) => setTimeout(done, 50));
      assert.deepEqual([next.why, next.commit, read(next)], [undefined, newest, 'two\n']);

      // The person asked for it again, and a turn asks while that is under way. VI: Người dùng vừa yêu cầu lấy lại, và một lượt hỏi đúng lúc đó.
      const last = push('three\n');
      git(origin, 'update-server-info');
      const [asked, turn] = await Promise.all([sources.of(repo, true), sources.of(repo)]);
      assert.deepEqual([asked.commit, turn.commit], [last, last]);
   } finally {
      server.close();
      server.closeAllConnections();
   }
});

test('a fetch that was in time is not taken for a late one: what was just read is kept', async () => {
   const { repo, root } = project();
   const sources = new PmSources(root, 5000);
   assert.equal((await sources.of(repo)).why, undefined);
   await new Promise((done) => setTimeout(done, 5200));
   const again = await sources.of(repo, true);
   await new Promise((done) => setTimeout(done, 20));
   assert.equal(await sources.of(repo), again, 'not fetched once more');
});

// The git of this test is a script, which Windows does not start by the name alone. VI: Git của bài này là một script, Windows không mở được chỉ bằng tên.
test('a git before 2.29, which cannot leave FETCH_HEAD alone, still brings the newest code', { skip: process.platform === 'win32' }, async () => {
   const { repo, root, push } = project();
   const newest = push('two\n');
   const old = join(folder, 'old-git');
   mkdirSync(old);
   const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
   writeFileSync(join(old, 'git'), `#!/bin/sh\nfor one; do [ "$one" = --no-write-fetch-head ] && { echo "error: unknown option \\\`no-write-fetch-head'" >&2; exit 129; }; done\nexec '${real}' "$@"\n`);
   chmodSync(join(old, 'git'), 0o755);
   const path = process.env.PATH;
   process.env.PATH = `${old}:${path}`;
   try {
      const source = await new PmSources(root).of(repo);
      assert.deepEqual([source.why, source.commit], [undefined, newest]);
   } finally {
      process.env.PATH = path;
   }
});

test('a slow remote holds the PM only so long, and the next turn has what came', async () => {
   const { main, repo, root } = project();
   let slow = [];
   const server = createServer((_, answer) => slow.push(answer));
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   try {
      git(main, 'config', 'credential.helper', '');
      git(main, 'remote', 'set-url', 'origin', `http://127.0.0.1:${server.address().port}/shop.git`);
      const sources = new PmSources(root, 200);
      assert.equal(sources.copyOf(repo), undefined);
      const source = await sources.of(repo);
      assert.deepEqual([source.why, read(source)], ['offline', 'one\n']);
      // After a new start the folder is known at once. VI: Sau một lần mở mới thì biết ngay thư mục.
      assert.equal(new PmSources(root).copyOf(repo), source.folder);
      for (const answer of slow) answer.writeHead(404).end();
      slow = { push: (answer) => answer.writeHead(404).end() };
      for (const end = Date.now() + 10_000; (await sources.of(repo, true)).why !== 'failed' && Date.now() < end; );
      assert.equal((await sources.of(repo)).why, 'failed');
   } finally {
      server.close();
      server.closeAllConnections();
   }
});

test('two projects have a copy each; a damaged one is made again; only those that left Flowie are deleted', async () => {
   const [one, two] = [project(), project()];
   const root = one.root;
   const sources = new PmSources(root);
   const [first, second] = await Promise.all([sources.of(one.repo), sources.of(two.repo)]);
   assert.notEqual(first.folder, second.folder);
   two.push('two\n');
   assert.deepEqual([read(await sources.of(two.repo, true)), read(await sources.of(one.repo, true))], ['two\n', 'one\n']);

   // The copies may lie inside another repository, which must not be taken for a damaged one. VI: Các bản có thể nằm trong một repository khác, không được nhầm nó với bản bị hỏng.
   git(root, 'init', '-q');
   writeFileSync(join(root, 'theirs.txt'), 'theirs');
   rmSync(join(first.folder, '.git', 'HEAD'));
   writeFileSync(join(second.folder, '.git', 'index.lock'), '');
   assert.deepEqual([read(await sources.of(one.repo, true)), read(await sources.of(two.repo, true))], ['one\n', 'two\n']);

   assert.equal(readFileSync(join(root, 'theirs.txt'), 'utf8'), 'theirs');
   assert.throws(() => git(root, 'rev-parse', 'HEAD'));

   mkdirSync(join(root, 'not-ours'));
   await sources.prune([two.repo.id]);
   assert.deepEqual(readdirSync(root).sort(), [second.folder.split(/[\\/]/).at(-1), 'not-ours', '.git', 'theirs.txt'].sort());
   assert.equal(readFileSync(join(one.main, 'a.txt'), 'utf8'), 'one\n');
   assert.equal(read(await sources.of(one.repo)), 'one\n', 'a project that comes back gets a new one');
});

test('what cannot be copied leaves the PM in the project’s folder, and says so', async () => {
   const { main, repo, root, push } = project();
   writeFileSync(root, 'a file in the way');
   // The branch is known all the same: the plan names it, and whether it is locked. VI: Vẫn biết nhánh: kế hoạch nêu nó, và nó có bị khoá không.
   assert.deepEqual(await new PmSources(root).of(repo), { folder: main, branch: 'main', why: 'folder' });
   assert.equal((await new PmSources(root).of({ ...repo, worktreeBaseRef: 'origin/gone' })).branch, 'gone');
   // How far that folder is behind, as far as this computer knows. VI: Thư mục đó tụt lại bao xa, theo những gì máy này đang biết.
   push('two\n');
   push('three\n');
   git(main, 'fetch', '-q', 'origin');
   assert.deepEqual(await new PmSources(root).of(repo), { folder: main, branch: 'main', why: 'folder', behind: 2 });
   const bare = join(folder, 'no-git');
   mkdirSync(bare);
   assert.deepEqual(await new PmSources(root).of({ id: bare, path: bare }), { folder: bare, branch: '', why: 'folder' });
});

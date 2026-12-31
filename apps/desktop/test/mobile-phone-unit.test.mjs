// What a paired phone may do beyond the app's own methods (src/mobile/phone.ts), without the app: files stay
// inside their root even through a link, and automations are made or switched without their prompt leaving the computer or other fields changing.
// VI: Những gì điện thoại đã ghép đôi được làm ngoài các method của app (src/mobile/phone.ts), không cần app: file nằm
// VI: trong thư mục gốc kể cả qua liên kết, và automation được tạo hay bật tắt
// VI: mà prompt không rời máy và không trường nào khác bị đổi.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const { taskSessions, phoneBranches, phoneChanges, phoneNewWorktree, phonePlaces, phoneSync, phoneWriteCommit, phoneCommit, phoneCommitDetails, phoneCommitDiff, phoneCommits, phoneDiff, phoneStage, phoneFiles, phoneFolder, phoneRead, phoneSearch, phoneCode, phoneOpenTab, phoneCloseTab, phoneRenameTab, phoneCreateAutomation, phoneSetAutomation, phoneAutomations, phoneAutomation, phoneChangeAutomation } = require('../dist/mobile/phone.js');
const { audited, logged } = require('../dist/mobile/server.js');
const { Automations } = require('../dist/ai/automations.js');

const scratch = mkdtempSync(join(tmpdir(), 'flowie-phone-unit-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

test('a phone reads only inside its root: no .., no absolute path, no link out of it', async () => {
   const root = join(scratch, 'home');
   const away = join(scratch, 'away');
   mkdirSync(join(root, 'notes'), { recursive: true });
   mkdirSync(away);
   writeFileSync(join(root, 'notes', 'a.md'), 'inside');
   writeFileSync(join(away, 'secret.txt'), 'secret');
   // A junction needs no rights on Windows; elsewhere a directory symlink. VI: Junction không cần quyền trên Windows; nơi khác là symlink thư mục.
   symlinkSync(away, join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
   assert.equal(await phoneRead(root, 'notes/a.md'), 'inside');
   await assert.rejects(phoneRead(root, '../away/secret.txt'), /outside the worktree/);
   await assert.rejects(phoneRead(root, join(away, 'secret.txt')), /outside the worktree/);
   await assert.rejects(phoneRead(root, 'link/secret.txt'), /outside the worktree/);
   // Outside git the walk lists the root's own files and does not follow the link.
   // VI: Ngoài git, lượt duyệt liệt kê file của chính thư mục gốc và không theo liên kết.
   assert.deepEqual(await phoneFiles(root, ''), ['notes/a.md']);
   assert.deepEqual(await phoneFiles(root, 'NOTES'), ['notes/a.md']);
   writeFileSync(join(root, 'notes', 'Hướng dẫn.md'), 'x');
   for (const words of ['huong dan', 'Hướng DẪN']) assert.deepEqual(await phoneFiles(root, words), ['notes/Hướng dẫn.md']);
});

test('a search in the files never returns a line of a secret, ignored or linked file', async () => {
   const root = join(scratch, 'search');
   const away = join(scratch, 'search-away');
   for (const folder of [join(root, '.git-not'), join(root, 'src'), join(root, 'config'), join(root, 'built'), away]) mkdirSync(folder, { recursive: true });
   const put = (name, text = 'token = needle\n') => writeFileSync(join(root, name), text);
   for (const name of ['src/a.ts', '.env', 'prod.env', '.env.bak', '.npmrc', 'config/server.pem', 'config/secrets.yaml', 'config/id_rsa', '.git-not/x', 'built/out.js']) put(name);
   put('.gitignore', 'built/\n');
   put('new.md', 'a new needle\n');
   writeFileSync(join(away, 'b.ts'), 'needle\n');
   symlinkSync(away, join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
   const paths = async (query) => (await phoneSearch(root, query)).lines.map(({ path }) => path).sort();
   // Outside Git first, where names with a dot stay out as in the list of files. VI: Ngoài Git trước, nơi tên có dấu chấm ở đầu bị bỏ như trong danh sách file.
   assert.deepEqual(await paths('needle'), ['new.md', 'src/a.ts']);
   const run = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' });
   run('init', '-q');
   // Tracked too, a secret file stays out. VI: Dù đã được theo dõi, file bí mật vẫn bị bỏ ra.
   run('add', '-f', 'src/a.ts', '.env', 'config');
   assert.deepEqual(await paths('NEEDLE'), ['.git-not/x', 'new.md', 'src/a.ts']);
   assert.deepEqual((await phoneSearch(root, 'new needle')).lines, [{ path: 'new.md', line: 1, text: 'a new needle' }]);
   assert.deepEqual(await phoneSearch(root, '  '), { lines: [], more: undefined });
   // The limit counts what may be shown. VI: Giới hạn chỉ đếm những gì được hiện.
   put('.env', 'plenty\n'.repeat(500));
   put('src/many.txt', 'plenty\n'.repeat(101));
   const { lines, more } = await phoneSearch(root, 'plenty');
   assert.deepEqual([lines.length, more, new Set(lines.map(({ path }) => path))], [100, true, new Set(['src/many.txt'])]);
});

test('text that takes long to colour goes plain, and nothing else waits for it', async () => {
   // Many plain words in C++ take the colouring minutes. VI: Nhiều từ thường trong C++ khiến việc tô màu mất nhiều phút.
   const words = 'a '.repeat(140_000);
   let longest = 0;
   let last = performance.now();
   const beat = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 10);
   const from = performance.now();
   const got = await phoneCode('words.cpp', words, false, 700);
   const took = performance.now() - from;
   clearInterval(beat);
   assert.deepEqual(got, { text: words, colours: undefined });
   assert.ok(took >= 690 && took < 5000, `${took} ms`);
   assert.ok(longest < 400, `the daemon stood still for ${longest} ms`);
});

test('the colours of a file and a diff fall on the lines the phone draws', async () => {
   // A run of [length, colour] back as the words it paints. VI: Đổi các đoạn [độ dài, màu] về lại những chữ được tô.
   const painted = (text, runs) => {
      const words = [];
      for (let at = 0, from = 0; at < runs.length; at += 2) {
         if (runs[at + 1]) words.push([text.slice(from, from + runs[at]), runs[at + 1]]);
         from += runs[at];
      }
      return words;
   };
   const file = "const a = 'x'; // why\r\nplain\n/* one\ntwo */\n";
   const { text, colours } = await phoneCode('src/a.ts', file, false);
   assert.equal(text, file);
   const rows = file.split('\n');
   assert.equal(colours.length, rows.length);
   assert.deepEqual(painted(rows[0], colours[0]).slice(0, 2), [['const', 1], ["'x'", 2]]);
   assert.deepEqual([painted(rows[1], colours[1]), painted(rows[2], colours[2]), painted(rows[3], colours[3])], [[], [['/* one', 6]], [['two */', 6]]]);
   assert.deepEqual(await phoneCode('a.unknown', 'const a', false), { text: 'const a', colours: undefined });

   const diff = ['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -1,2 +1,2 @@', ' let b;', '-return 1;', '+return 2;', '\\ No newline at end of file', ''].join('\n');
   const { diffLines } = await import('../../mobile/src/diff.ts');
   const seen = diffLines(diff);
   const inked = (await phoneCode('a.ts', diff, true)).colours;
   assert.equal(inked.length, seen.length);
   assert.deepEqual(seen.map((line, at) => painted(line.text, inked[at])), [[], [['let', 1]], [['return', 1], ['1', 3]], [['return', 1], ['2', 3]]]);
   // Every colour of the interface's stylesheet reaches the phone. VI: Mọi màu trong stylesheet của giao diện đều tới được điện thoại.
   const { inkOf } = require('../dist/ai-ui/code-colours.js');
   const css = readFileSync(new URL('../src/ai-ui/styles.css', import.meta.url), 'utf8');
   const inks = ['keyword', 'string', 'value', 'name', 'type', 'comment'];
   let seenRules = 0;
   for (const [, selectors, ink] of css.matchAll(/((?:\.hljs-[^{}]+))\{\s*color: var\(--code-(\w+)\)/g)) {
      for (const selector of selectors.split(',')) {
         assert.equal(inkOf(selector.trim().split(/\s+/).map((one) => one.slice(1))), inks.indexOf(ink) + 1, selector);
         seenRules++;
      }
   }
   assert.ok(seenRules > 20);
});

test('files that usually hold secrets are neither listed nor read, and their examples are', async () => {
   const root = join(scratch, 'secrets');
   mkdirSync(join(root, 'config'), { recursive: true });
   for (const name of ['config/server.pem', 'config/id_ed25519', 'README.md', 'example.env.md']) writeFileSync(join(root, name), 'x');
   // Hidden files are skipped by the walk, so these are checked by name. VI: Lượt duyệt bỏ file ẩn, nên các file này được kiểm theo tên.
   for (const name of ['.env', '.env.local', '.env.example', '.npmrc']) writeFileSync(join(root, name), 'x');
   assert.deepEqual((await phoneFiles(root, '')).sort(), ['README.md', 'example.env.md']);
   for (const name of ['.env', '.env.local', '.npmrc', 'config/server.pem', 'config/id_ed25519', 'config\\server.pem']) {
      await assert.rejects(phoneRead(root, name), /may hold secrets/, name);
   }
   assert.equal(await phoneRead(root, '.env.example'), 'x');
   assert.equal(await phoneRead(root, 'README.md'), 'x');
});

test('keys, certificates, credentials and everything inside .git are refused, and source code with such a name is not', async () => {
   const root = join(scratch, 'more-secrets');
   mkdirSync(join(root, '.git'), { recursive: true });
   mkdirSync(join(root, '.ssh'));
   mkdirSync(join(root, 'credentials'));
   const kept = ['.git/config', '.ssh/config', 'site.crt', 'server.ppk', 'credentials.json', 'secrets.yaml', 'credentials/credentials', '.git-credentials', '.pgpass', 'service-account-prod.json'];
   for (const name of kept) writeFileSync(join(root, name), 'x');
   for (const name of ['credentials.ts', 'secret-santa.md', '.gitignore', 'credentials/form.ts']) writeFileSync(join(root, name), 'x');
   for (const name of [...kept, '.GIT/config', 'credentials/../.git/config']) await assert.rejects(phoneRead(root, name), /may hold secrets/, name);
   for (const name of ['credentials.ts', 'secret-santa.md', '.gitignore', 'credentials/form.ts']) assert.equal(await phoneRead(root, name), 'x', name);
   for (const name of ['.git', '.ssh']) await assert.rejects(phoneFolder(root, name), /may hold secrets/, name);
});

test('env files, Terraform, login files and backups of secrets are neither listed, searched nor read', async () => {
   const root = join(scratch, 'secret-names');
   const folders = ['.docker', '.kube', '.aws', '.ssh.bak'];
   for (const name of [...folders, 'infra', '.codex/old', 'config', 'src', 'locales/en/pages', 'app/i18n']) mkdirSync(join(root, name), { recursive: true });
   const hidden = [
      'prod.env', 'env.production', 'env.local', '.envrc', '.env-prod', '.env_old', '.pypirc', '.htpasswd', '.vault-token', 'auth.json', 'kubeconfig',
      'infra/prod.tfvars', 'infra/prod.auto.tfvars.json', 'infra/terraform.tfstate', 'infra/terraform.tfstate.backup', 'infra/terraform.tfstate.1700000000.backup',
      'secrets.prod.yaml', 'db-secret.yaml', 'gcp-credentials.json',
      'server.key.old', 'credentials.json.bak', '.npmrc.bak', '.env~', '.env.swp', 'site.pem.1', 'secrets.yaml.orig',
      '.docker/config.json', '.kube/config', '.aws/credentials', '.aws/config', '.ssh.bak/config',
      '.codex/auth.json', '.codex/old/auth.json', 'auth.json.bak', 'config/credentials.json', 'src/secrets.yaml', '.env.dist.local', 'locales/en/server.key', 'locales/en/.env', 'locales/credentials',
   ];
   const shown = ['environment.ts', 'env.ts', 'env.d.ts', 'example.env', '.env.example', '.env-template', 'credentials.example.json', 'secrets.md', 'auth.ts', 'main.tf', 'notes.old', 'monkey.md', 'docker/config.json', 'v1.2/a.md',
      '.env.dist', '.env.defaults', 'src/auth.json', 'locales/en/auth.json', 'locales/en/credentials.json', 'locales/en/pages/secrets.yaml', 'app/i18n/en.credentials.json'];
   for (const name of ['docker', 'v1.2']) mkdirSync(join(root, name));
   for (const name of [...hidden, ...shown]) writeFileSync(join(root, name), 'x');
   // In git, so that names which start with a dot are looked at too. VI: Trong git, để cả các tên bắt đầu bằng dấu chấm cũng được xét.
   execFileSync('git', ['init', '--quiet'], { cwd: root });
   const listed = async (folder) =>
      (await Promise.all((await phoneFolder(root, folder)).entries.map(({ name, folder: isFolder }) => (isFolder ? listed(`${folder}${name}/`) : `${folder}${name}`)))).flat();
   assert.deepEqual((await listed('')).sort(), [...shown].sort());
   assert.deepEqual((await phoneFiles(root, '')).sort(), [...shown].sort());
   for (const name of hidden) await assert.rejects(phoneRead(root, name), /may hold secrets/, name);
   for (const name of shown) assert.equal(await phoneRead(root, name), 'x', name);
   for (const name of folders) await assert.rejects(phoneFolder(root, name), /may hold secrets/, name);
});

test('a path that is absolute, or that Windows reads as another file, is refused', async () => {
   const root = join(scratch, 'names');
   mkdirSync(join(root, 'src'), { recursive: true });
   for (const name of ['.env', 'server.pem', 'src/a.ts']) writeFileSync(join(root, name), 'x');
   assert.equal(await phoneRead(root, './src/a.ts'), 'x');
   for (const name of [join(root, 'src', 'a.ts'), 'src/a.ts\0.md', '../names/src/a.ts/../../../away', '/etc/hosts']) {
      await assert.rejects(phoneRead(root, name), /outside the worktree/, name);
      await assert.rejects(phoneFolder(root, name), /outside the worktree/, name);
   }
   for (const name of ['src', 'src/none.ts']) await assert.rejects(phoneRead(root, name), /no such file/, name);
   await assert.rejects(phoneFolder(root, 'src/a.ts'), /no such folder/);
   await assert.rejects(phoneFolder(root, 'none'), /no such folder/);
   if (process.platform !== 'win32') return;
   const odd = ['C:src', 'C:src/a.ts', `\\\\?\\${join(root, '.env')}`, `\\\\.\\${join(root, '.env')}`, '.env::$DATA', 'server.pem::$DATA', 'src/a.ts:hidden', '.env.', '.env ', 'server.pem. .', 'src./a.ts', '\\\\localhost\\c$\\x'];
   for (const name of odd) await assert.rejects(phoneRead(root, name), /outside the worktree/, name);
   for (const name of ['CON', 'NUL', 'src/COM1']) await assert.rejects(phoneRead(root, name), /no such file/, name);
});

test("a folder of the phone's tree has its folders first, and no link, ignored file or secret", async () => {
   const root = join(scratch, 'tree');
   const away = join(scratch, 'tree-away');
   for (const name of ['src/api', 'docs', 'node_modules/x', '.github']) mkdirSync(join(root, name), { recursive: true });
   mkdirSync(away);
   writeFileSync(join(away, 'other.md'), 'away');
   for (const name of ['a10.md', 'a2.md', '.env', '.env.example', 'server.pem', 'local.log', 'src/api/report.ts', 'node_modules/x/i.js']) writeFileSync(join(root, name), 'x');
   writeFileSync(join(root, '.gitignore'), 'node_modules/\n*.log\n');
   symlinkSync(away, join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
   symlinkSync(join(root, 'src'), join(root, 'again'), process.platform === 'win32' ? 'junction' : 'dir');
   const names = async (folder) => (await phoneFolder(root, folder)).entries.map(({ name, folder: isFolder }) => name + (isFolder ? '/' : ''));
   // Outside git nothing is ignored, and names that start with a dot stay out. VI: Ngoài git thì không có gì bị ignore, và tên bắt đầu bằng dấu chấm không hiện.
   assert.deepEqual(await names(''), ['docs/', 'node_modules/', 'src/', 'a2.md', 'a10.md', 'local.log']);
   execFileSync('git', ['init', '--quiet'], { cwd: root });
   assert.deepEqual(await names(''), ['.github/', 'docs/', 'src/', '.env.example', '.gitignore', 'a2.md', 'a10.md']);
   assert.deepEqual(await names('src/api'), ['report.ts']);
   assert.deepEqual(await names('docs'), []);
   await assert.rejects(phoneFolder(root, 'link'), /outside the worktree/);
   // A link that stays inside has another name for the same files, so it is not a folder of the tree. VI: Liên kết nằm bên trong chỉ là tên khác của cùng các file, nên không phải thư mục của cây.
   await assert.rejects(phoneFolder(root, 'again'), /no such folder/);
   await assert.rejects(phoneFolder(root, '..'), /outside the worktree/);
});

test('a folder with too much in it is cut, and says so', async () => {
   const root = join(scratch, 'many');
   mkdirSync(root);
   for (let at = 0; at < 1003; at++) writeFileSync(join(root, `f${at}.txt`), '');
   const { entries, more } = await phoneFolder(root, '');
   assert.deepEqual([entries.length, more], [1000, true]);
});

test('a binary file and one that is too large say so', async () => {
   const root = join(scratch, 'kinds');
   mkdirSync(root);
   writeFileSync(join(root, 'photo.png'), Buffer.from([137, 80, 0, 1]));
   writeFileSync(join(root, 'big.txt'), 'x'.repeat(1_000_001));
   await assert.rejects(phoneRead(root, 'photo.png'), /binary file/);
   await assert.rejects(phoneRead(root, 'big.txt'), /too large/);
});

test('a Git worktree lists regular files in its root and excludes linked directories', async () => {
   const root = join(scratch, 'repo');
   const outside = join(scratch, 'outside');
   mkdirSync(join(root, 'tracked'), { recursive: true });
   mkdirSync(join(root, 'src'));
   mkdirSync(join(root, 'ignored'));
   mkdirSync(outside);
   writeFileSync(join(root, '.gitignore'), 'ignored/\n');
   writeFileSync(join(root, 'readme.txt'), 'tracked');
   writeFileSync(join(root, 'tracked', 'document.txt'), 'tracked');
   writeFileSync(join(root, 'src', 'draft.txt'), 'untracked');
   writeFileSync(join(root, 'ignored', 'local.txt'), 'ignored');
   writeFileSync(join(outside, 'outside.txt'), 'outside');
   writeFileSync(join(outside, 'document.txt'), 'outside');
   execFileSync('git', ['init', '--quiet'], { cwd: root });
   execFileSync('git', ['add', '--', 'readme.txt', 'tracked/document.txt'], { cwd: root });
   rmSync(join(root, 'tracked', 'document.txt'));
   rmdirSync(join(root, 'tracked'));
   const directoryLink = process.platform === 'win32' ? 'junction' : 'dir';
   symlinkSync(outside, join(root, 'tracked'), directoryLink);
   symlinkSync(outside, join(root, 'linked'), directoryLink);

   assert.deepEqual((await phoneFiles(root, '')).sort(), ['.gitignore', 'readme.txt', 'src/draft.txt']);
   assert.deepEqual(await phoneFiles(root, 'outside'), []);
   assert.deepEqual(await phoneFiles(root, 'document'), []);
   assert.deepEqual(await phoneFiles(root, 'local'), []);
   assert.deepEqual(await phoneFiles(root, 'DRAFT'), ['src/draft.txt']);
});

test('nothing opens or closes from a phone while Flowie is not open on the computer', async () => {
   const calls = [];
   const host = {
      attached: () => false,
      folder: () => '/tmp',
      startTerminal: async () => calls.push('terminal'),
      startChat: () => calls.push('chat'),
      agents: async () => [{ id: 'claude', name: 'Claude Code' }],
      tell: () => calls.push('tell'),
   };
   await assert.rejects(phoneOpenTab(host, 'desk', 'terminal'), /Flowie/);
   assert.throws(() => phoneCloseTab(host, [{ id: 't1', kind: 'terminal' }], 't1'), /Flowie/);
   assert.throws(() => phoneRenameTab(host, [{ id: 't1', kind: 'terminal' }], 't1', 'Server'), /Flowie/);
   assert.deepEqual(calls, []);
});

test('a phone names an open tab only, in at most 80 letters, and the log keeps the name out', () => {
   const told = [];
   const host = { attached: () => true, tell: (...values) => told.push(values) };
   const name = (to, id = 't1') => phoneRenameTab(host, [{ id: 't1', kind: 'chat' }], id, to);
   name('  Fee\n rules ');
   name('x'.repeat(100));
   name('  ');
   assert.deepEqual(told, ['Fee rules', 'x'.repeat(80), ''].map((name) => ['ai:tab:rename', { tabId: 't1', name }]));
   assert.throws(() => name('Server', 'gone'), /This tab is gone/);
   assert.throws(() => name({ toString: 'Server' }), /not a name/);
   assert.equal(told.length, 3);
   assert.deepEqual(logged('mobile.renameTab', ['desk', 't1', 'SECRET']), ['desk', 't1', '6 chars']);
});

test('automations from the phone keep their prompt on the computer and change only what the form allows', async () => {
   const host = { emit: () => {}, repos: () => [{ id: 'r', displayName: 'web', path: '/src/web' }], runsWith: async (_, agent, session) => (session?.agent === agent ? { model: session.model, effort: session.effort } : {}) };
   const automations = new Automations(join(mkdtempSync(join(scratch, 'automations-')), 'automations.json'), host);
   const made = await phoneCreateAutomation(automations, { name: 'Morning', prompt: 'SECRET-PROMPT', every: 'daily', time: '08:00', permission: 'bypassPermissions', cron: '* * * * *', project: 'web', agent: 'codex' });
   assert.deepEqual(Object.keys(made), ['id']);
   const [automation] = automations.list();
   assert.deepEqual([automation.permissionMode, automation.agent, automation.project], ['default', 'codex', '/src/web']);
   assert.equal(automation.schedule.kind, 'daily');
   await assert.rejects(phoneCreateAutomation(automations, { name: 'x', prompt: 'y', every: 'cron' }), /schedule is not valid/);
   const switched = await phoneSetAutomation(automations, made.id, false);
   assert.equal(switched.enabled, false);
   assert.ok(!JSON.stringify(switched).includes('SECRET-PROMPT'));
   await assert.rejects(phoneSetAutomation(automations, made.id, 'false'), /true or false/);
   await assert.rejects(phoneSetAutomation(automations, made.id, { prompt: 'other' }), /true or false/);
   assert.equal(automations.list()[0].prompt, 'SECRET-PROMPT');
   // The form of one reads it whole and changes only what it sends, never the permissions.
   // VI: Form của một automation đọc trọn nó và chỉ đổi những gì gửi đi, không bao giờ đổi quyền.
   assert.deepEqual(phoneAutomation(automations, made.id), { prompt: 'SECRET-PROMPT', problem: undefined, every: 'daily', time: '08:00' });
   await phoneChangeAutomation(automations, made.id, { prompt: 'Other', permission: 'bypassPermissions', cron: '* * * * *', enabled: true, folder: '/etc' });
   const { prompt, permissionMode, schedule, enabled, project, folder } = automations.list()[0];
   assert.deepEqual([prompt, permissionMode, schedule, enabled, project, folder], ['Other', 'default', { kind: 'daily', time: '08:00' }, false, '/src/web', undefined]);
   await phoneChangeAutomation(automations, made.id, { every: 'hourly', project: 'home' });
   assert.deepEqual([automations.list()[0].schedule, automations.list()[0].project], [{ kind: 'hourly', minute: 0 }, undefined]);
   await assert.rejects(phoneChangeAutomation(automations, made.id, { every: 'cron' }), /schedule is not valid/);
   assert.throws(() => phoneAutomation(automations, 'gone'), /no such automation/);
   // A schedule the form does not have is only told in words. VI: Lịch mà form không có thì chỉ được nói bằng lời.
   const weekly = { list: () => [{ id: 'w', prompt: 'p', schedule: { kind: 'weekly', time: '09:00', day: 1 }, runs: [{ id: 'r', at: 5, trigger: 'manual', status: 'failed', error: 'No folder', chatId: 'c', worktreeId: 'w' }] }] };
   const told2 = phoneAutomation(weekly, 'w');
   assert.deepEqual([told2.every, told2.run.error, told2.run.chatId], [undefined, 'No folder', 'c']);
   // The phone hears how the newest run went, not what it said. VI: Điện thoại biết lần chạy mới nhất ra sao, không biết nó đã nói gì.
   const run = (at, status) => ({ id: `r${at}`, at, trigger: 'scheduled', status, error: 'SECRET-ERROR' });
   const [told] = phoneAutomations([{ ...automations.list()[0], runs: [run(2, 'failed'), run(1, 'finished')] }]);
   assert.deepEqual([told.lastRun, /SECRET/.test(JSON.stringify(told))], [{ at: 2, status: 'failed' }, false]);
   assert.ok(!('lastRun' in phoneAutomations(automations.list())[0]));
   // The audit log keeps a prompt's length, not its words. VI: Nhật ký audit giữ độ dài của prompt, không giữ nội dung.
   assert.deepEqual(audited([{ answer: 'x'.repeat(4000) }, { skip: true }]), [{ answer: '4000 chars' }, { skip: true }]);
   assert.deepEqual(logged('mobile.changeAutomation', ['a1', { name: 'Morning', prompt: 'SECRET-PROMPT' }]), ['a1', { name: '7 chars', prompt: '13 chars' }]);
   // Answers to an agent's questions may be secret. VI: Câu trả lời cho câu hỏi của agent có thể là bí mật.
   assert.deepEqual(audited({ decision: 'allow', answers: { 'Which token?': 'SECRET' } }), { decision: 'allow', answers: '1 answers' });
   assert.deepEqual(logged('mobile.createAutomation', ['', { name: 'Morning', prompt: 'SECRET-PROMPT', every: 'daily' }]), ['', { name: '7 chars', prompt: '13 chars', every: 'daily' }]);
   // Nothing a person types on the phone is in it; an id or a path is. VI: Không có gì người dùng gõ trên điện thoại nằm trong đó; id hay đường dẫn thì có.
   for (const [method, ...args] of [
      ['pty.write', 'id', 'TYPED'],
      ['chat.message', 'id', 'TYPED', ['ref']],
      ['chat.answer', 'id', 'one', { decision: 'deny', message: 'TYPED' }],
      ['mobile.sessions', 'TYPED'],
      ['mobile.files', 'id', 'TYPED'],
      ['mobile.commit', 'id', 'TYPED', 'tree'],
      ['mobile.buildFlow', 'id', 'place', { agent: 'claude', words: 'TYPED', talk: ['TYPED'], flow: { name: 'TYPED', steps: [{ what: 'TYPED' }] } }],
   ]) {
      const line = JSON.stringify(logged(method, args));
      assert.ok(!line.includes('TYPED') && line.includes('5 chars') && (method === 'mobile.sessions' || line.includes('"id"')), line);
   }
   // Of the flows a phone saves, only how many. VI: Quy trình điện thoại lưu thì chỉ ghi số lượng.
   assert.deepEqual(logged('mobile.saveFlows', ['r::a', [{ name: 'TYPED', use: 'TYPED', steps: [{ what: 'TYPED' }] }, {}], 3]), ['r::a', '2 flows', 3]);
});

test('a phone stages and commits only what it was shown', async () => {
   const root = join(scratch, 'changes');
   const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString().trim();
   mkdirSync(join(root, 'app'), { recursive: true });
   git('init', '-q', '-b', 'main');
   git('config', 'user.name', 'T');
   git('config', 'user.email', 't@e.com');
   writeFileSync(join(root, 'app', '[id].tsx'), 'one\n');
   writeFileSync(join(root, 'app', 'i.tsx'), 'one\n');
   git('add', '.');
   git('commit', '-qm', 'first');
   writeFileSync(join(root, 'app', '[id].tsx'), 'two\n');
   writeFileSync(join(root, 'app', 'i.tsx'), 'two\n');
   writeFileSync(join(root, '.env'), 'KEY=1\n');

   const first = await phoneChanges(root);
   assert.equal(first.branch, 'main');
   assert.deepEqual(first.unstaged.map(({ path }) => path).sort(), ['app/[id].tsx', 'app/i.tsx']);
   assert.match(await phoneDiff(root, 'app/i.tsx', false), /-one\n\+two/);
   await assert.rejects(phoneDiff(root, '.env', false), /may hold secrets/);
   await assert.rejects(phoneDiff(root, '../away/secret.txt', false), /outside the worktree/);

   // Neither a folder, a secret nor a pattern goes in. VI: Thư mục, file bí mật hay mẫu tên đều không được đưa vào.
   assert.deepEqual((await phoneStage(root, ['.', '.env', 'app', 'app/*'], true)).staged, []);
   const seen = await phoneStage(root, ['app/[id].tsx'], true);
   assert.deepEqual(seen.staged.map(({ path }) => path), ['app/[id].tsx']);

   await phoneStage(root, ['app/i.tsx'], true);
   await assert.rejects(phoneCommit(root, 'Two', seen.tree), /just changed/);
   const back = await phoneStage(root, ['app/i.tsx'], false);
   assert.equal(back.tree, seen.tree);
   git('add', '-f', '.env');
   const hidden = await phoneChanges(root);
   assert.equal(hidden.hidden, 1);
   assert.ok(!JSON.stringify(hidden).includes('.env'));
   await assert.rejects(phoneCommit(root, 'Two', hidden.tree), /may hold secrets/);
   git('rm', '-q', '--cached', '.env');
   await assert.rejects(phoneCommit(root, ' ', back.tree), /Write a commit message/);
   const after = await phoneCommit(root, 'Two', back.tree);
   assert.deepEqual([after.staged, after.unstaged.map(({ path }) => path)], [[], ['app/i.tsx']]);
   assert.equal(git('show', '--format=%s', '--name-only', 'HEAD'), 'Two\n\napp/[id].tsx');
   await assert.rejects(phoneCommit(root, 'Three', after.tree), /Nothing is staged/);
});

test('a phone reads the commits of the open branch, without the files that may hold secrets', async () => {
   const root = join(scratch, 'commits');
   const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString().trim();
   mkdirSync(join(root, 'conf'), { recursive: true });
   git('init', '-q', '-b', 'main');
   git('config', 'user.name', 'T');
   git('config', 'user.email', 't@e.com');
   assert.deepEqual(await phoneCommits(root, 50), { commits: [], more: false });
   writeFileSync(join(root, 'conf', '.env'), 'KEY=hidden-one\nA=1\nB=2\nC=3\n');
   writeFileSync(join(root, 'conf', 'a.txt'), 'one\n');
   git('add', '-f', '.');
   git('commit', '-qm', 'first\n\nThe body.');
   git('branch', 'other');
   git('mv', 'conf/.env', 'conf/plain.txt');
   git('commit', '-qm', 'second');
   git('switch', '-q', 'other');
   git('commit', '-q', '--allow-empty', '-m', 'elsewhere');
   git('switch', '-q', 'main');

   const { commits, more } = await phoneCommits(root, 1);
   assert.deepEqual([commits.map(({ subject, refs }) => [subject, refs]), more], [[['second', ['main']]], true]);
   const all = (await phoneCommits(root, 50)).commits;
   assert.deepEqual(all.map(({ subject }) => subject), ['second', 'first']);

   const first = await phoneCommitDetails(root, all[1].hash);
   assert.deepEqual([first.message, first.files, first.hidden], ['first\n\nThe body.', [{ path: 'conf/a.txt', status: 'A', added: 1, removed: 0 }], 1]);
   assert.ok(!JSON.stringify(first).includes('t@e.com'));
   assert.match(await phoneCommitDiff(root, all[1].hash, 'conf/a.txt'), /\+one/);
   // Neither the secret, its folder, its new name nor an option in place of a hash. VI: Không phải file bí mật, thư mục của nó, tên mới của nó, hay một tuỳ chọn thay cho mã commit.
   for (const path of ['conf/.env', 'conf', '.', '']) await assert.rejects(phoneCommitDiff(root, all[1].hash, path), /no such file/);
   assert.equal((await phoneCommitDetails(root, all[0].hash)).hidden, 1);
   await assert.rejects(phoneCommitDiff(root, all[0].hash, 'conf/plain.txt'), /no such file/);
   await assert.rejects(phoneCommitDetails(root, '--output=x'), /Not a commit/);
});

test('a phone pushes and pulls the branch it saw, and a push that is refused says why and loses nothing', async () => {
   const [hub, root, other] = ['hub.git', 'sync', 'other'].map((name) => join(scratch, name));
   const run = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
   const git = (...args) => run(root, ...args);
   const make = (cwd, words) => run(cwd, '-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', words);
   run(scratch, 'init', '-q', '--bare', '-b', 'main', hub);
   run(scratch, 'init', '-q', '-b', 'main', root);
   make(root, 'one');
   let now = await phoneChanges(root);
   assert.deepEqual([now.ahead, now.behind, now.upstream], [1, 0, false], 'never pushed');
   const push = () => phoneSync(root, 'push', now.branch, now.head);
   await assert.rejects(push(), /no remote named origin/);
   git('remote', 'add', 'origin', hub);
   await assert.rejects(phoneSync(root, 'push', 'main', 'HEAD'), /just changed/);
   await assert.rejects(phoneSync(root, 'push', '--force', now.head), /just changed/);
   now = await push();
   assert.deepEqual([now.ahead, now.behind, now.upstream], [0, 0, true]);
   assert.equal(run(hub, 'rev-parse', 'main'), now.head);

   run(scratch, 'clone', '-q', hub, other);
   make(other, 'theirs');
   run(other, 'push', '-q');
   now = await phoneSync(root, 'pull', now.branch, now.head);
   assert.equal(git('log', '-1', '--format=%s'), 'theirs');
   // Both sides moved on. VI: Cả hai phía đều đã đi tiếp.
   make(other, 'theirs again');
   run(other, 'push', '-q');
   make(root, 'mine');
   now = await phoneChanges(root);
   await assert.rejects(push(), /Pull first/);
   await assert.rejects(phoneSync(root, 'pull', now.branch, now.head), /cannot be fast-forwarded/);
   git('remote', 'set-url', 'origin', 'http://someone:hunter2@127.0.0.1:1/x.git');
   await assert.rejects(push(), (cause) => /cannot reach the remote/.test(cause.en) && !cause.en.includes('hunter2'));
   assert.equal(git('log', '-1', '--format=%s'), 'mine', 'the commit is still here');
   git('switch', '-q', '--detach');
   await assert.rejects(phoneSync(root, 'push', '', now.head), /not on a branch/);
});

test('a commit message is written only from what the phone shows as staged', async () => {
   const root = join(scratch, 'write');
   const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString().trim();
   mkdirSync(root);
   git('init', '-q');
   writeFileSync(join(root, '.env'), 'KEY=1\n');
   await assert.rejects(phoneWriteCommit(root, 'claude'), /Nothing is staged/);
   git('add', '-f', '.env');
   await assert.rejects(phoneWriteCommit(root, 'claude'), /may hold secrets/);
});

test('a phone makes a worktree only with a real branch name, from a branch it was offered, with an agent the computer has', async () => {
   const root = join(scratch, 'trees');
   execFileSync('git', ['init', '-q', '-b', 'main', root]);
   execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@e.com', 'commit', '-q', '--allow-empty', '-m', 'one'], { cwd: root });
   assert.deepEqual(await phoneBranches(root, 'origin/main'), { names: ['origin/main', 'main'] });
   const asked = [];
   const host = {
      attached: () => true,
      folder: () => undefined,
      agents: async () => [{ id: 'claude', name: 'Claude Code' }],
      startChat: (...args) => asked.push(args),
      startTerminal: async () => 'pty',
      tell: () => {},
      bases: () => phoneBranches(root, 'main'),
      create: async (request) => (asked.push(request), { id: 'r::/new', path: '/new', branch: request.branch }),
   };
   const ask = (more) => phoneNewWorktree(host, { branch: 'fix/price', base: 'main', kind: 'claude', ...more });
   for (const branch of ['-f', '--orphan', 'fix/-x', '@{-1}', 'a..b', 'a b', 'x.lock', '', ' ', undefined, 'x'.repeat(201)]) await assert.rejects(ask({ branch }), /Not a valid branch name/, String(branch));
   for (const base of ['--detach', 'HEAD', 'main~1', undefined]) await assert.rejects(ask({ base }), /no such branch/, String(base));
   await assert.rejects(ask({ kind: 'nobody' }), /not available/);
   await assert.rejects(phoneNewWorktree({ ...host, attached: () => false }, { branch: 'a', base: 'main', kind: 'claude' }));
   assert.deepEqual(asked, [], 'nothing was made for any of them');
   const made = await ask();
   assert.deepEqual([made.worktreeId, made.branch, typeof made.chatId], ['r::/new', 'fix/price', 'string']);
   assert.deepEqual([asked[0], asked[1].slice(0, 2)], [{ name: 'price', branch: 'fix/price', base: 'main' }, ['r::/new', '/new']]);
   assert.equal((await ask({ kind: 'terminal' })).ptyId, 'pty');
});

test('a branch for a new chat or for a chat that moves is made by the computer, and is ready before anything goes there', async () => {
   const steps = [];
   const host = {
      attached: () => true,
      folder: () => undefined,
      agents: async () => [{ id: 'claude', name: 'Claude Code' }],
      startChat: () => steps.push('chat'),
      startTerminal: async () => 'pty',
      tell: () => {},
      head: async () => 'abc123',
      branch: async () => 'main',
      bases: async () => ({ names: ['main', 'me/lost'] }),
      create: async (request) => (steps.push(request), { id: 'r::/new', path: '/new', branch: request.branch ?? 'me/price', setup: 'running' }),
      ready: async ({ setup }) => (await new Promise((resolve) => setTimeout(resolve, 5)), void steps.push('ready ' + setup)),
      message: async (_chat, text) => void steps.push(text),
   };
   const took = () => steps.splice(0);
   const own = await phoneNewWorktree(host, { name: ' Fix the price ', kind: 'claude', message: 'Do it' });
   assert.deepEqual([own.worktreeId, own.branch, typeof own.chatId, own.unsent], ['r::/new', 'me/price', 'string', undefined]);
   assert.deepEqual(took(), [{ name: 'fix-the-price', fresh: true }, 'ready running', 'chat', 'Do it']);
   // The newest of the usual branch was out of reach: said, and the chat goes on. VI: Không lấy được bản mới nhất của nhánh thường dùng: báo lại, và chat vẫn tiếp tục.
   const old = await phoneNewWorktree({ ...host, create: async (request) => ({ ...(await host.create(request)), behind: 'main' }) }, { name: 'x', kind: 'claude' });
   assert.equal(old.behind, 'main');
   took();
   // The chat is there by then, so its message comes back and is not lost. VI: Lúc đó chat đã có, nên tin được trả lại, không bị mất.
   const unsent = await phoneNewWorktree({ ...host, message: () => Promise.reject(Object.assign(new Error('No.'), { vi: 'Không.' })) }, { name: 'x', kind: 'claude', message: 'Do it' });
   assert.deepEqual(unsent.unsent, { en: 'No.', vi: 'Không.' });
   took();
   assert.deepEqual(await phoneNewWorktree(host, { branch: 'kv-1', here: true }), { worktreeId: 'r::/new', branch: 'kv-1', made: { branch: 'kv-1', at: 'abc123', from: 'main' } });
   assert.deepEqual(took(), [{ name: 'kv-1', branch: 'kv-1', start: 'abc123' }, 'ready running'], 'nothing opens there');
   assert.deepEqual(await phoneNewWorktree(host, { branch: 'me/lost', again: true }), { worktreeId: 'r::/new', branch: 'me/lost' });
   assert.deepEqual(took(), [{ name: 'lost', branch: 'me/lost', again: true }, 'ready running'], 'a branch there is gets its folder again');
   await assert.rejects(phoneNewWorktree(host, { branch: 'me/other', again: true }), /is gone/);
   for (const asked of [{ name: 'x', kind: 'nobody' }, { name: 'x', kind: 'terminal' }, { name: ' ', kind: 'claude' }, { branch: '-f', here: true }]) await assert.rejects(phoneNewWorktree(host, asked), undefined, JSON.stringify(asked));
   assert.deepEqual(took(), []);
});

test('a chat may go to its own branch, the project folder and the branches with work left', () => {
   const listed = [{ id: 'r::/r', name: 'r', branch: 'main', main: true }, { id: 'r::/a', name: 'a', branch: 'a' }, { id: 'r::/done', name: 'done', branch: 'done' }, { id: 'r::/now', name: 'now', branch: 'now' }, { id: 'r::/pr', name: 'pr', branch: 'pr' }, { id: 'r::/cli', name: 'cli', branch: 'cli', discovered: true }, { id: 'q::/q', name: 'q', main: true }];
   const places = phonePlaces(listed, [{ id: 'r::/done' }, { id: 'r::/now' }, { id: 'r::/r' }], { now: 'r::/now', repos: [{ id: 'r', displayName: 'Shop' }], pr: (id) => (id === 'r::/pr' ? 'merged' : 'open') });
   assert.deepEqual(places, [{ id: 'r::/r', repo: 'Shop', branch: 'main', main: true }, { id: 'r::/a', repo: 'Shop', branch: 'a' }, { id: 'r::/now', repo: 'Shop', branch: 'now' }, { id: 'q::/q', repo: '', branch: 'q', main: true }]);
});

test('a task goes with the session at work on it, else with the one that had it last', () => {
   const found = taskSessions([
      { chatId: 'old', tasks: [{ id: 'A-1', state: 'done', at: 5 }, { id: 'A-2', state: 'done', at: 9 }] },
      { ptyId: 'shell', tasks: [{ id: 'A-1', state: 'working', at: 1 }] },
      { chatId: 'new', tasks: [{ id: 'A-1', state: 'asks', at: 8 }, { id: 'A-2', state: 'failed', at: 10 }] },
   ]);
   assert.deepEqual([...found].map(([id, { chatId, ptyId, state }]) => [id, chatId ?? ptyId, state]), [['A-1', 'shell', 'working'], ['A-2', 'new', 'failed']]);
});

// Nothing of a command line but the name of a script reaches a phone (DTD-2306). VI: Từ dòng lệnh, chỉ tên file mã tới được điện thoại (DTD-2306).
test('a program is told by its script, and never by another word of its command line', () => {
   const { scriptOf } = require('../dist/mobile/phone.js');
   const script = (name, detail) => scriptOf(name, detail);
   assert.equal(script('node', 'node_modules/vite/bin/vite.js --port 5173'), 'vite');
   assert.equal(script('node', '"C:\\Users\\Hoang Tu\\app\\server.mjs" --token sk-123'), 'server');
   assert.equal(script('node', '--inspect --title x dist/main.js'), 'main');
   assert.equal(script('node', 'server'), 'server');
   assert.equal(script('bun', 'run dev'), 'run');
   assert.equal(script('python3.12', '-m uvicorn app:api --reload'), 'uvicorn');
   assert.equal(script('python', 'manage.py runserver'), 'manage');
   for (const [name, detail] of [
      ['node', '-e "fetch(1, sk-123)" sk-123'],
      ['node', '--eval sk-123'],
      ['python', '-c print(1) sk-123'],
      ['node', 'C:\\Users\\Hoang Tu\\app'],
      ['node', '/Users/me/My Things/tool'],
      ['pwsh', '-Command deploy.ps1 sk-123'],
      ['curl', '-H token:sk-123 https://example.com/a.js'],
      ['node', ''],
   ]) assert.equal(script(name, detail), undefined, `${name} ${detail}`);
});

test('a phone gets each program with its session, how long it has run, and no command line', () => {
   const { phoneProcesses } = require('../dist/mobile/phone.js');
   const now = Date.parse('2026-12-24T10:15:04Z');
   const row = (pid, ppid, name, more) => ({ pid, ppid, name, detail: '', command: `C:\\secret\\${name} --key sk-123`, startedAt: 'Thu Dec 24 09:15:04 2026', cpu: 1.26, memory: 100, own: false, ...more });
   const pty = { ptyId: 'p', worktreeId: 'w', agent: undefined };
   const chat = { chatId: 'c', worktreeId: 'w', agent: 'claude' };
   const sent = phoneProcesses({ totalMemory: 9, rows: [
      row(1, 0, 'flowie-daemon', { own: true }),
      row(2, 1, 'pwsh', pty), row(3, 2, 'node', { ...pty, detail: 'vite.js --key sk-123' }),
      row(4, 1, 'node', chat), row(5, 4, 'claude', chat), row(6, 5, 'esbuild', chat),
      row(7, 1, 'zsh', { ...pty, agent: 'codex' }), row(8, 7, 'codex', { ...pty, agent: 'codex', startedAt: '134112633040000000' }),
   ] }, false, now);
   assert.doesNotMatch(JSON.stringify(sent), /sk-123|secret/);
   assert.deepEqual([sent.mayStop, sent.totalMemory, sent.rows[0]], [false, 9, { pid: 1, startedAt: 'Thu Dec 24 09:15:04 2026', name: 'flowie-daemon', cpu: 1.3, memory: 100, forMs: 3_600_000, own: true }]);
   assert.deepEqual(sent.rows.slice(1).map(({ pid, in: parent, what, file }) => [pid, parent, what, file]), [
      [2, undefined, 'shell', undefined], [3, 2, undefined, 'vite'], [4, undefined, 'agent', undefined], [5, 4, 'agent', undefined], [6, 5, undefined, undefined], [7, undefined, 'shell', undefined], [8, 7, 'agent', undefined],
   ]);
   // Windows counts from 1601. VI: Windows đếm từ năm 1601.
   assert.equal(now - sent.rows[7].forMs, 134112633040000000 / 10_000 - 11_644_473_600_000);
});

test('the runs of a worktree stand beside those of the repositories in its project and in the same Flowie project', () => {
   const { reposBeside } = require('../dist/mobile/phone.js');
   const repo = (id, projectId, more) => ({ id, path: `/${id}`, kind: 'git', ...(projectId && { flowie: { address: 'https://flowie.example', projectId } }), ...more });
   const repos = [repo('api', 'shop'), repo('web', 'shop'), repo('docs'), repo('other', 'bank'), repo('notes', 'shop', { kind: 'folder' }), repo('far', 'shop', { flowie: { address: 'https://else.example', projectId: 'shop' } }), repo('loose'), repo('guide', undefined, { project: 'web' })];
   const beside = (id) => reposBeside(repos, id).map((one) => one.id);
   assert.deepEqual([beside('web'), beside('guide'), beside('docs'), beside('gone')], [['web', 'guide', 'api'], ['guide', 'web'], ['docs'], []]);
});

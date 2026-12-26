// What a paired phone may do beyond the app's own methods (src/mobile/phone.ts), without the app: files stay
// inside their root even through a link, a bot's new chat runs with the bot's agent, and automations are made
// or switched without their prompt leaving the computer or other fields changing.
// VI: Những gì điện thoại đã ghép đôi được làm ngoài các method của app (src/mobile/phone.ts), không cần app: file nằm
// VI: trong thư mục gốc kể cả qua liên kết, chat mới của bot chạy bằng agent của bot, và automation được tạo hay bật tắt
// VI: mà prompt không rời máy và không trường nào khác bị đổi.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const { homeFiles, phoneChanges, phoneCommit, phoneCommitDetails, phoneCommitDiff, phoneCommits, phoneDiff, phoneStage, phoneFiles, phoneFolder, phoneRead, viewedBotHome, phoneNewChat, phoneOpenTab, phoneCloseTab, phoneAutomations, phoneCreateAutomation, phoneSetAutomation } = require('../dist/mobile/phone.js');
const { audited, logged } = require('../dist/mobile/server.js');
const { Bots } = require('../dist/ai/bots.js');
const { Automations, startOfBot } = require('../dist/ai/automations.js');
const { mobileBots } = require('../dist/mobile/bot-summary.js');

const scratch = mkdtempSync(join(tmpdir(), 'flowie-phone-unit-'));
// Bots save 200 ms after a change; the folder goes once they have. VI: Bot lưu sau thay đổi 200 ms; thư mục bị xoá sau khi đã lưu.
after(async () => {
   await new Promise((done) => setTimeout(done, 400));
   rmSync(scratch, { recursive: true, force: true });
});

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

test("a bot's Files tab lists its home without secrets and reads nothing outside it", async () => {
   const home = join(scratch, 'bot-home');
   const away = join(scratch, 'bot-away');
   mkdirSync(join(home, 'memory'), { recursive: true });
   mkdirSync(away);
   writeFileSync(join(home, 'SOUL.md'), 'soul');
   writeFileSync(join(home, 'memory', 'a.md'), 'note');
   writeFileSync(join(home, 'deploy.pem'), 'key');
   writeFileSync(join(away, 'other.md'), 'away');
   symlinkSync(away, join(home, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
   // Outside git the list skips links and dot folders; a key file is dropped by name.
   // VI: Ngoài git danh sách bỏ liên kết và thư mục chấm; file khoá bị bỏ theo tên.
   assert.deepEqual((await homeFiles(home)).sort(), ['SOUL.md', 'memory/a.md']);
   assert.equal(await phoneRead(home, 'memory/a.md'), 'note');
   await assert.rejects(phoneRead(home, '../bot-away/other.md'), /outside the worktree/);
   await assert.rejects(phoneRead(home, join(away, 'other.md')), /outside the worktree/);
   await assert.rejects(phoneRead(home, 'link/other.md'), /outside the worktree/);
   await assert.rejects(phoneRead(home, 'deploy.pem'), /may hold secrets/);
});

test("a page showing bot A can neither list nor read bot B's home, whatever folder it names", () => {
   const list = [
      { id: 'a', folder: 'alice', home: join(scratch, 'alice') },
      { id: 'b', folder: 'bob', home: join(scratch, 'bob') },
   ];
   assert.equal(viewedBotHome(list, ['a'], 'bot::alice'), join(scratch, 'alice'));
   assert.throws(() => viewedBotHome(list, ['a'], 'bot::bob'), /bot you have open/);
   assert.equal(viewedBotHome(list, ['a', 'b'], 'bot::bob'), join(scratch, 'bob'));
   // No bot shown, or a bot that is gone, reads nothing. VI: Không hiện bot nào, hoặc bot đã bị gỡ, thì không đọc gì.
   assert.throws(() => viewedBotHome(list, [], 'bot::alice'), /bot you have open/);
   assert.throws(() => viewedBotHome(list, ['gone'], 'bot::alice'), /bot you have open/);
   // The folder is only compared: a path in its place matches no bot. VI: Thư mục chỉ để so: đường dẫn thay vào không khớp bot nào.
   assert.throws(() => viewedBotHome(list, ['a'], `bot::${join(scratch, 'bob')}`), /bot you have open/);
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

// A bots.json with one Codex bot, and a host that records what the bots ask of it.
// VI: bots.json có một bot Codex, và host ghi lại những gì bot yêu cầu.
function codexBots() {
   const folder = mkdtempSync(join(scratch, 'bots-'));
   const bot = {
      id: 'b1', name: 'Nunu', folder: 'nunu', agent: 'codex', model: 'gpt-x', effort: 'high', homeChatId: 'home',
      chats: [{ chatId: 'home', title: 'Home', kind: 'home', createdAt: 1 }, ...[2, 3, 4].map((n) => ({ chatId: `c${n}`, title: `Chat ${n}`, kind: 'chat', createdAt: n }))],
      createdAt: 1, homeTurns: 0, itemsStaleDays: 7,
      look: { on: false, every: 'mornings', weekdaysOnly: false, focus: '', failures: 0 },
      tidy: { on: false, at: '03:00', failures: 0 },
   };
   writeFileSync(join(folder, 'bots.json'), JSON.stringify({ bots: [bot] }));
   const calls = [];
   const host = {
      openChat: (chatId, worktreeId, agent) => calls.push(['open', chatId, worktreeId, agent]),
      configure: async (chatId, change) => calls.push(['configure', chatId, change]),
      emit: () => {},
      stateOf: () => undefined,
      transcript: () => ({ text: '', last: 0 }),
   };
   return { bots: new Bots(join(folder, 'bots.json'), host, join(folder, 'homes')), calls };
}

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
   assert.deepEqual(calls, []);
});

test("a bot's chat started from the phone runs with the bot's agent, model and effort, and stays listed", async () => {
   const { bots, calls } = codexBots();
   const { chatId } = await phoneNewChat(bots, 'b1');
   assert.deepEqual(calls, [
      ['open', chatId, 'bot::nunu', 'codex'],
      ['configure', chatId, { model: 'gpt-x', effort: 'high' }],
   ]);
   // A fifth chat (after Home and three others) is still in the phone's list. VI: Chat thứ năm (sau Home và ba chat khác) vẫn có trong danh sách của điện thoại.
   const [summary] = mobileBots(bots.list(), []);
   assert.ok(summary.sessions.some((one) => one.chatId === chatId));
});

test('automations from the phone keep their prompt on the computer and change only what the form allows', async () => {
   const host = { emit: () => {}, repos: () => [{ id: 'r', displayName: 'web', path: '/src/web' }], runsWith: async (_, agent, session) => (session?.agent === agent ? { model: session.model, effort: session.effort } : {}) };
   const automations = new Automations(join(mkdtempSync(join(scratch, 'automations-')), 'automations.json'), host);
   // Phone app 0.16.0 names a bot, whose agent and folder it then has. VI: App điện thoại 0.16.0 nêu một bot, và automation nhận agent cùng thư mục của bot.
   const nunu = startOfBot(codexBots().bots.kept()[0]);
   const made = await phoneCreateAutomation(automations, nunu, { name: 'Morning', prompt: 'SECRET-PROMPT', every: 'daily', time: '08:00', permission: 'bypassPermissions', cron: '* * * * *' });
   assert.deepEqual(Object.keys(made), ['id']);
   const [automation] = automations.list();
   assert.deepEqual([automation.permissionMode, automation.botId, automation.agent, automation.model, automation.folder], ['default', 'b1', 'codex', 'gpt-x', nunu.folder]);
   assert.equal(automation.schedule.kind, 'daily');
   // A newer one names no bot. VI: Bản mới hơn không nêu bot nào.
   const { id } = await phoneCreateAutomation(automations, undefined, { name: 'Alone', prompt: 'p', every: 'weekdays', time: '08:00', project: 'web', agent: 'codex' });
   const alone = automations.list().find((one) => one.id === id);
   assert.deepEqual([alone.project, alone.agent, alone.botId, alone.permissionMode], ['/src/web', 'codex', undefined, 'default']);
   await assert.rejects(phoneCreateAutomation(automations, nunu, { name: 'x', prompt: 'y', every: 'cron' }), /schedule is not valid/);
   const switched = await phoneSetAutomation(automations, made.id, false);
   assert.equal(switched.enabled, false);
   assert.ok(!JSON.stringify(switched).includes('SECRET-PROMPT'));
   await assert.rejects(phoneSetAutomation(automations, made.id, 'false'), /true or false/);
   await assert.rejects(phoneSetAutomation(automations, made.id, { prompt: 'other' }), /true or false/);
   assert.equal(automations.list()[0].prompt, 'SECRET-PROMPT');
   // The phone hears how the newest run went, not what it said. VI: Điện thoại biết lần chạy mới nhất ra sao, không biết nó đã nói gì.
   const run = (at, status) => ({ id: `r${at}`, at, trigger: 'scheduled', status, error: 'SECRET-ERROR' });
   const [told] = phoneAutomations([{ ...automations.list()[0], runs: [run(2, 'failed'), run(1, 'finished')] }]);
   assert.deepEqual([told.lastRun, /SECRET/.test(JSON.stringify(told))], [{ at: 2, status: 'failed' }, false]);
   assert.ok(!('lastRun' in phoneAutomations(automations.list())[0]));
   // The audit log keeps a prompt's length, not its words. VI: Nhật ký audit giữ độ dài của prompt, không giữ nội dung.
   assert.deepEqual(audited([{ answer: 'x'.repeat(4000) }, { skip: true }]), [{ answer: '4000 chars' }, { skip: true }]);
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
      ['rooms.post', 'id', 'talk', 'TYPED'],
      ['bots.answer', 'id', 1, 'TYPED', 0, 2],
      ['bots.answerQuestions', 'id', 1, [{ answer: 'TYPED' }], 2],
   ]) {
      const line = JSON.stringify(logged(method, args));
      assert.ok(!line.includes('TYPED') && line.includes('5 chars') && (method === 'mobile.sessions' || line.includes('"id"')), line);
   }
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

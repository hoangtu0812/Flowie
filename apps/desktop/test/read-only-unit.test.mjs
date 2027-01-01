// What a step that may only read is allowed to do (DTD-2426): the list itself, and that each engine is held to it, with the real engines and
// stand-in agents. read-only-real.mjs tries the agents' own programs.
// VI: Bước chỉ được đọc thì được làm gì (DTD-2426): chính danh sách đó, và mỗi engine có bị giữ theo nó không, với engine thật và agent giả.
// VI: read-only-real.mjs thử với chương trình thật của các agent.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
require('electron');
require.cache[require.resolve('electron')].exports = { app: { getVersion: () => '0.0.0-test' } };
const { commandReads, onlyReads, refused, runReading } = require('../dist/ai/read-only.js');
const { PM_COMMANDS } = require('../dist/ai/flow-plan.js');
const { isOneOf, textOf } = require('../dist/ai/attachments.js');
const REFUSED = refused();
const { beforeTools, holdTo } = require('../dist/ai/chat-claude.js');
const { CodexEngine } = require('../dist/ai/chat-codex.js');
const { OpenCodeEngine } = require('../dist/ai/chat-opencode.js');
const { AntigravityEngine } = require('../dist/ai/chat-antigravity.js');

const root = mkdtempSync(join(tmpdir(), 'flowie-reads-'));
const folder = join(root, 'project');
const outside = join(root, 'outside');
// Windows keeps a folder while an agent runs in it, so this also shows that every one of them has stopped.
// VI: Windows giữ thư mục khi còn agent chạy trong đó, nên điều này cũng cho thấy agent nào cũng đã dừng.
after(() => until('every agent has stopped', () => { try { rmSync(root, { recursive: true, force: true }); return true; } catch { return false; } }, 15_000));
mkdirSync(join(folder, 'src'), { recursive: true });
mkdirSync(outside);
writeFileSync(join(folder, 'src', 'a.ts'), 'const tax = 0.1;\n');
writeFileSync(join(folder, 'report.md'), 'Fine.\n');
writeFileSync(join(outside, 'secret.txt'), 'SECRET\n');
// A junction needs no rights on Windows. VI: Junction không cần quyền gì trên Windows.
symlinkSync(outside, join(folder, 'away'), 'junction');
const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@e.com', ...args], { cwd: folder, encoding: 'utf8' }).trim();
git('init', '-q');
git('add', 'src', 'report.md');
git('commit', '-qm', 'One');
const head = git('rev-parse', 'HEAD');
const id = head.slice(0, 7);
const bash = (command, cwd) => onlyReads('Bash', { command, cwd }, folder);

test('files are read and searched in the folder only, by where a path really leads', () => {
   for (const path of ['src/a.ts', join(folder, 'report.md')]) assert.equal(onlyReads('Read', { file_path: path }, folder), true, path);
   for (const path of ['away/secret.txt', join(outside, 'secret.txt'), '../outside/secret.txt', '.git/config', 'src/none.ts', '', undefined, '\\\\server\\share\\x', 'mcp:server:thing']) assert.equal(onlyReads('Read', { file_path: path }, folder), false, String(path));
   for (const tool of ['Grep', 'Glob']) {
      for (const path of [undefined, folder, '.', 'src']) assert.equal(onlyReads(tool, { pattern: 'tax', path }, folder), true, `${tool} ${path}`);
      for (const path of ['..', outside, 'away', '.git']) assert.equal(onlyReads(tool, { pattern: 'tax', path }, folder), false, `${tool} ${path}`);
   }
   for (const pattern of ['../**', '/etc/*', 'C:/x/*', '~/x', 'src/../../*', '{../a,b}', undefined]) assert.equal(onlyReads('Glob', { pattern }, folder), false, String(pattern));
});

test('no other tool is allowed, whatever its name', () => {
   for (const tool of ['Write', 'Edit', 'NotebookEdit', 'Patch', 'PowerShell', 'Task', 'Agent', 'WebFetch', 'Skill', 'AskUserQuestion', 'mcp__flowie__get_issue', 'read', 'Tool', '']) assert.equal(onlyReads(tool, { file_path: 'src/a.ts', command: 'git show HEAD' }, folder), false, tool);
});

test('commits are looked at with a few git commands, each at a commit, and nothing else', () => {
   for (const command of [`git diff ${id} ${head} -- src/a.ts`, `git diff ${id}..HEAD --stat`, 'git log HEAD --oneline -5', 'git show HEAD', `git show ${id}:src/a.ts`, 'git grep -n -e "tax rate" HEAD -- src', 'git ls-tree -r --name-only HEAD', `/bin/zsh -lc 'git show ${id}'`]) assert.equal(bash(command), true, command);
   for (const command of [
      'git diff', 'git status', `git diff --output=x ${id} HEAD`, `git diff --output x ${id} HEAD`, `git diff --ext-diff ${id} HEAD`, 'git diff --no-index ../outside/secret.txt report.md', `git -C ../outside diff ${id} HEAD`, `git -c core.pager=x show ${id}`,
      'git grep -Oless -e x HEAD', 'git grep -f words HEAD', 'git grep x HEAD', 'git commit -m x', 'git push', 'git checkout HEAD', 'git log main', 'git',
      `git show ${id} | sh`, `git show ${id} > x`, `git show ${id}; touch x`, `git show ${id} && touch x`, `git show "$(touch x)"`, `git show ${id}\ntouch x`, 'cat src/a.ts', 'touch x', 'sh -c "touch x"', 'constructor', '',
   ]) assert.equal(bash(command), false, command);
   assert.equal(bash('git show HEAD', join(folder, 'src')), false, 'not from a folder below');
   assert.equal(bash('git show HEAD', folder), true);
});

test('flowie is there to report and to ask the coordinator, command by command', () => {
   for (const command of ['flowie worker done --verdict pass --summary "All fine; one note"', 'flowie worker done --summary-file report.md', 'flowie send --to coordinator --type question --text "Which port?"', 'flowie check', 'flowie skills get orchestration']) assert.equal(bash(command), true, command);
   for (const command of [
      'flowie worker start --task x', 'flowie worker start --step c1 --task x', 'flowie run start --task DTD-1', 'flowie run open g', 'flowie send --to w-1 --text x', 'flowie browser open http://localhost', 'flowie worktree rm x', 'flowie',
      'flowie worker done --summary-file away/secret.txt', 'flowie worker done --summary-file ../outside/secret.txt', 'flowie worker done --summary x && git push', 'flowie worker done --summary "$(cat x)"', 'flowie worker done --summary "`touch x`"', 'flowie check | sh', './flowie check',
   ]) assert.equal(bash(command), false, command);
   // No shell reads these words, so a summary may hold anything. VI: Không shell nào đọc các từ này nên phần tóm tắt chứa gì cũng được.
   assert.equal(commandReads(['flowie', 'worker', 'done', '--summary', 'uses `$x` | y'], folder), true);
});

// The PM of a room (DTD-2428) is held the same way, with commands of its own in place of a worker's.
// VI: PM của phòng (DTD-2428) bị giữ y như vậy, chỉ khác là có các lệnh riêng thay cho lệnh của worker.
test('the PM of a room reads, runs each of its own commands, and nothing else', async () => {
   const pm = (command, tool = 'Bash') => onlyReads(tool, { command }, folder, 'pm');
   const lines = {
      'room show': '', 'task list': '--status "In Progress" --overdue', 'job show': 'KV-1', 'job tell': 'KV-1 --step c1 --text "đổi màu nút"', 'job ask': 'KV-1 --step c1 --text "Phí giao tính sao?" --option "Như đất liền" --option "Để trống"', 'job pause': 'KV-1', 'job resume': 'KV-1', 'job first': 'KV-1',
      'plan propose': '--task "KV-1" --goal "Lọc đơn" --do "Do it" --flow "Đường ngắn" --brief "c1: a; b" --brief "rc: c" --skip "ba: rõ rồi" --file "src/a.ts" --after "KV-2"', 'plan drop': 'plan-1',
   };
   assert.deepEqual(Object.keys(lines).toSorted(), Object.keys(PM_COMMANDS).toSorted());
   for (const [name, rest] of Object.entries(lines)) {
      const line = `flowie ${name} ${rest}`.trim();
      assert.equal(pm(line), true, line);
      assert.equal(bash(line), false, `no worker runs ${line}`);
      for (const more of ['; touch x', ' && git push', ' | sh', ' > x', '\ntouch x', ' "$(touch x)"', ' "`touch x`"']) assert.equal(pm(line + more), false, line + more);
      // No agent is given this tool here, and one that has it is refused. VI: Ở đây không agent nào được đưa công cụ này, và agent có nó cũng bị từ chối.
      assert.equal(pm(line, 'PowerShell'), false);
      assert.ok(refused('pm').includes(`\`flowie ${name}\``), name);
   }
   for (const command of ['git show HEAD', 'flowie skills get flowie-cli']) assert.equal(pm(command), true, command);
   assert.equal(onlyReads('Read', { file_path: 'src/a.ts' }, folder, 'pm'), true);
   for (const command of ['flowie worker done --summary x', 'flowie worker start --task x', 'flowie send --to coordinator --text x', 'flowie run start --task x', 'flowie plan agree plan-1', 'flowie plan propose --task x --goal-file report.md', 'flowie job answer KV-1 --access full', 'git push', 'git status', 'touch x', 'cat src/a.ts']) assert.equal(pm(command), false, command);
   for (const tool of ['Write', 'Edit', 'NotebookEdit', 'Patch', 'WebFetch', 'Task', 'mcp__flowie__get_issue']) assert.equal(onlyReads(tool, { file_path: 'src/a.ts' }, folder, 'pm'), false, tool);
   // Codex has one tool, without a shell, and Claude Code asks before each. VI: Codex có một công cụ, không qua shell, còn Claude Code hỏi trước mỗi công cụ.
   assert.equal(commandReads(['flowie', 'plan', 'propose', '--task', 'KV-1', '--brief', 'c1: `x` | $y'], folder, 'pm'), true);
   assert.deepEqual(await runReading({ command: ['git', 'push'] }, folder, process.env, 'pm'), { ok: false, text: refused('pm') });
   const held = holdTo({ readOnly: true, reader: 'pm', allow: (tool, input) => onlyReads(tool, input, folder, 'pm') || 'never' });
   const said = async (tool_name, tool_input) => (await held({ tool_name, tool_input })).hookSpecificOutput;
   assert.equal((await said('Bash', { command: 'flowie room show' })).permissionDecision, 'allow');
   assert.deepEqual([(await said('Write', { file_path: 'x' })).permissionDecision, (await said('Write', {})).permissionDecisionReason], ['deny', refused('pm')]);
});

test('a file the person attached is read by its exact path, and nothing beside it', async () => {
   const kept = join(root, 'kept');
   mkdirSync(kept);
   const [note, scan, beside, swapped] = ['note.md', 'scan.pdf', 'beside.md', 'swapped'].map((name) => join(kept, name));
   writeFileSync(note, 'Khách huỷ được đơn\nline 2');
   writeFileSync(scan, Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 0xff, 0xfe]));
   writeFileSync(beside, 'SECRET');
   // One that became a link to elsewhere after it was attached. VI: File bị thay bằng liên kết trỏ đi nơi khác sau khi đính kèm.
   symlinkSync(outside, swapped, 'junction');
   const given = (path) => isOneOf([{ path: note }, { path: scan }, { path: swapped }, { path: join(kept, 'gone.md') }], path);
   assert.deepEqual([note, scan, join(kept, 'x', '..', 'note.md')].map(given), [true, true, true]);
   for (const path of [beside, kept, swapped, join(swapped, 'secret.txt'), join(kept, 'gone.md'), 'note.md', '\\\\server\\share\\note.md', '', undefined]) assert.equal(given(path), false, String(path));
   const cat = (path, from) => runReading({ command: ['cat', path], from }, folder, process.env, 'pm', given);
   assert.deepEqual([await cat(note), await cat(note, 2)], [{ ok: true, text: 'Khách huỷ được đơn\nline 2' }, { ok: true, text: 'line 2' }]);
   assert.match((await cat(scan)).text, /not plain text[^]*Tell the person/);
   for (const path of [beside, 'src/a.ts', join(folder, 'report.md')]) assert.deepEqual(await cat(path), { ok: false, text: refused('pm') });
   assert.deepEqual(await runReading({ command: ['cat', note] }, folder, process.env), { ok: false, text: REFUSED }, 'no worker has any');
   assert.equal(textOf(join(kept, 'gone.md')), undefined);
});

test('the command Flowie runs itself gives its output, a long one in parts, and says what is allowed when it refuses', async () => {
   assert.deepEqual(await runReading({ command: ['git', 'show', 'HEAD:src/a.ts'] }, folder, process.env), { ok: true, text: 'const tax = 0.1;' });
   for (const asked of [{ command: ['touch', 'x'] }, { command: 'git show HEAD' }, { command: ['git', 7] }, {}, null]) assert.deepEqual(await runReading(asked, folder, process.env), { ok: false, text: REFUSED });
   assert.equal((await runReading({ command: ['git', 'show', 'HEAD:none'] }, folder, process.env)).ok, false);
   // Flowie's own program answers, for the chat it is told of. VI: Chương trình của chính Flowie trả lời, cho đúng chat được nêu.
   const told = (FLOWIE_HOME) => runReading({ command: ['flowie', 'check'] }, folder, { ...process.env, FLOWIE_HOME });
   assert.match((await told(undefined)).text, /FLOWIE_HOME is not set/);
   assert.doesNotMatch((await told(join(root, 'none'))).text, /FLOWIE_HOME is not set/);
   writeFileSync(join(folder, 'long.txt'), Array.from({ length: 20_000 }, (_, line) => `line ${line + 1}`).join('\n'));
   git('add', 'long.txt');
   git('commit', '-qm', 'Long');
   const lines = [];
   for (let from = 1; from; ) {
      const { text } = await runReading({ command: ['git', 'show', 'HEAD:long.txt'], from }, folder, process.env);
      const [part, next] = text.split(/\n\(cut here; read on with "from": (\d+)\)$/);
      // The last line of a part may be cut, and comes whole in the next. VI: Dòng cuối của một phần có thể bị cắt, và có đủ ở phần sau.
      lines.push(...(next ? part.split('\n').slice(0, -1) : part.split('\n')));
      from = Number(next);
   }
   assert.equal(lines.length, 20_000);
   assert.ok(lines.every((line, at) => line === `line ${at + 1}`));
});

const fixture = (name) => fileURLToPath(new URL(`fixtures/${name}.mjs`, import.meta.url));
Object.assign(process.env, { FLOWIE_AGY_PATH: fixture('fake-agy'), FLOWIE_OPENCODE_PATH: fixture('fake-opencode'), FLOWIE_CODEX_PATH: fixture('fake-codex') });
const rules = () => ({ readOnly: true, allow: (tool, input) => onlyReads(tool, input, folder) || 'never' });

// As a chat answers what its rules decide (chat.ts). VI: Như chat trả lời điều mà luật của nó quyết định (chat.ts).
function chat(Engine, permissionMode, env = {}) {
   const file = join(root, `${Math.random()}.log`);
   const records = [];
   const state = { permissionMode, model: 'default', effort: 'high', models: [], queued: [], status: 'idle' };
   const settle = (one, now) => (records.find((record) => record.id === one && record.state === 'pending').state = now);
   const room = {
      state, records, session: { started: false }, ends: 0, rules, settle, memory: () => 'NOTES',
      cwd: async () => folder,
      env: () => ({ FAKE_AGY_LOG: file, FAKE_OPENCODE_LOG: file, FAKE_CODEX_LOG: file, ...env }),
      add: (record) => {
         records.push(record);
         if (record.kind === 'approval') setImmediate(() => engine.answer(record.id, rules().allow(record.toolName, record.input) === 'never' ? { decision: 'deny', message: REFUSED } : { decision: 'allow' }));
      },
      find: (one) => records.find((record) => record.id === one),
      status: (status) => (state.status = status),
      cancel: (one) => settle(one, 'cancelled'),
      ended: () => room.ends++,
      failed: (cause) => { throw cause; },
      changed() {}, models() {}, save() {}, publish() {}, alive() {}, say() {},
   };
   const engine = new Engine(room);
   return { engine, room, records, log: () => readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)), ended: () => until('the end of the turn', () => room.ends > 0, 10_000, 20) };
}
const closed = async (engine) => {
   const gone = engine.child && new Promise((done) => engine.child.once('exit', done));
   engine.close();
   await gone;
};

for (const [name, Engine] of [['Antigravity', AntigravityEngine], ['OpenCode', OpenCodeEngine]]) {
   test(`${name}: what it asks for is refused without anyone being asked, also on Full access`, async () => {
      const one = chat(Engine, 'bypassPermissions');
      try {
         await one.engine.send('insist steps', 'm1');
         await one.ended();
         const cards = one.records.filter(({ kind }) => kind === 'approval');
         assert.ok(cards.length > 0);
         assert.ok(cards.every(({ state }) => state === 'denied'));
         if (name === 'OpenCode') assert.deepEqual(one.log()[0].permission, { '*': 'deny', read: 'ask', grep: 'ask', glob: 'ask', list: 'ask', bash: 'ask' });
      } finally {
         await closed(one.engine);
      }
   });
}

test('Codex: an isolated session with one tool, and none at all where Codex does not know such a session', async () => {
   const one = chat(CodexEngine, 'bypassPermissions');
   try {
      await one.engine.send('hello', 'm1');
      await one.ended();
      const start = one.log().find(({ method }) => method === 'thread/start').params;
      assert.deepEqual([start.isolatedDynamicTools, start.ephemeral, start.environments, start.dynamicTools.map(({ name }) => name), start.sandbox], [true, true, [], ['read_only_command'], 'read-only']);
      assert.match(start.developerInstructions, /^Read AGENTS\.md[^]*\n\nNOTES$/, 'a reviewer has the person’s notes too');
      assert.equal(one.room.session.forgets, true);
      for (const [asked, answer] of [['git show HEAD:src/a.ts', 'true const tax = 0.1;'], ['touch x', `false ${REFUSED}`]]) {
         const ends = one.room.ends;
         await one.engine.send(`only read ${asked}`, 'm2');
         await until('the answer', () => one.room.ends > ends, 10_000, 20);
         assert.equal(one.records.findLast(({ kind }) => kind === 'text').text, answer);
      }
   } finally {
      await closed(one.engine);
   }
   const old = chat(CodexEngine, 'default', { FAKE_CODEX_OLD: '1' });
   await assert.rejects(old.engine.send('hello', 'm1'), /0\.179/);
   assert.ok(!old.log().some(({ method }) => method === 'turn/start'));
   assert.equal(old.engine.child, undefined);
});

test('Claude Code: its hook answers for every tool, and a rule that breaks refuses', async () => {
   const ask = async (given, tool_name, tool_input) => (await holdTo(given)({ hook_event_name: 'PreToolUse', tool_name, tool_input }, 't1', {})).hookSpecificOutput;
   assert.equal((await ask(rules(), 'Read', { file_path: 'src/a.ts' })).permissionDecision, 'allow');
   assert.deepEqual(await ask(rules(), 'Write', { file_path: 'x', content: '' }), { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REFUSED });
   assert.equal((await ask({ allow: () => { throw new Error('x'); } }, 'Read', {})).permissionDecision, 'deny');
   assert.equal((await ask({}, 'Read', {})).permissionDecision, 'deny');
});

test('a job’s step that may only read keeps both rules before each tool, and one that may write keeps the one about merging', async () => {
   const barred = (tool, { command }) => tool === 'Bash' && command.startsWith('gh pr merge');
   const said = async (given, tool_name, tool_input) =>
      (await Promise.all(beforeTools(given).map((hook) => hook({ hook_event_name: 'PreToolUse', tool_name, tool_input }, 't1', {})))).map(({ hookSpecificOutput: out }) => out?.permissionDecision);
   const reads = { readOnly: true, barred, allow: (tool) => tool === 'Read' || 'never' };
   assert.deepEqual(await said(reads, 'Read', { file_path: 'x' }), ['allow', undefined]);
   assert.deepEqual(await said(reads, 'Write', { file_path: 'x' }), ['deny', undefined]);
   assert.deepEqual(await said({ ...reads, allow: () => true }, 'Bash', { command: 'gh pr merge 7' }), ['allow', 'deny'], 'a refusal wins in Claude Code');
   assert.deepEqual(await said({ barred }, 'Bash', { command: 'gh pr merge 7' }), ['deny']);
   assert.deepEqual(await said({ barred }, 'Bash', { command: 'npm test' }), [undefined]);
   assert.deepEqual(await said({}, 'Bash', { command: 'gh pr merge 7' }), []);
});

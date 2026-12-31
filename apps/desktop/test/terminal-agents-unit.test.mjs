// The daemon's reading of terminal agents without the app: OSC 7501 and titles, also when a chunk cuts a
// sequence in two; hooks outranking the screen; Codex's notify; the hooks put into typed commands; the
// fields a hook sends; and a Claude Code transcript read for "Continue in chat".
// VI: Cách daemon đọc agent trong terminal, không cần app: OSC 7501 và tiêu đề, kể cả khi một khúc output cắt đôi
// VI: chuỗi; hook được ưu tiên hơn màn hình; notify của Codex; hook chèn vào lệnh được gõ; các trường hook gửi; và
// VI: transcript Claude Code được đọc cho "Continue in chat".
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { asksPerson, TerminalAgents, oscsIn, withHooks, resumeCommand } = require('../dist/ai/terminal-agents.js');
const { cleanTitle } = require('../dist/ai/types.js');
const { hookFields } = require('../dist/cli.js');
const { claudeTranscript } = require('../dist/ai/adopt.js');

const watch = () => {
   const seen = [];
   const replies = [];
   const agents = new TerminalAgents(
      (status) => seen.push(status),
      (ptyId, text) => replies.push([ptyId, text])
   );
   return { agents, seen, replies, last: () => seen.at(-1) };
};
const osc = (body) => `\x1b]7501;${body}\x07`;

test('a title is what the agent does, never the path of the shell Windows started', () => {
   const shell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
   for (const path of [shell, `Administrator: ${shell}`, `Quản trị viên: ${shell}`]) assert.equal(cleanTitle(path), '', path);
   assert.equal(cleanTitle('✳ Fix the VAT'), 'Fix the VAT');
   assert.equal(cleanTitle('Fix C:\\app\\tool.exe: it crashes'), 'Fix C:\\app\\tool.exe: it crashes');
});

test('an OSC sequence cut between two chunks is still read', () => {
   const { found, rest } = oscsIn('text \x1b]7501;state=work');
   assert.deepEqual(found, []);
   assert.equal(rest, '\x1b]7501;state=work');
   assert.deepEqual(oscsIn(`${rest}ing:id=a\x1b\\ more`).found, [{ code: 7501, body: 'state=working:id=a' }]);
   assert.equal(oscsIn('end\x1b').rest, '\x1b');

   const { agents, last } = watch();
   agents.track('p1', 'acme::/w', 'tab1:main', 'codex');
   agents.output('p1', 'x\x1b]7501;state=bloc');
   agents.output('p1', `ked:id=1:msg=${Buffer.from('approve Write: notes.md').toString('base64')}\x07`);
   assert.equal(last().state, 'blocked');
   assert.equal(last().detail, 'approve Write: notes.md');
   assert.equal(last().tabId, 'tab1');
   assert.equal(last().ptyId, 'p1');
});

test('the program’s question is answered, and its title says working or done without OSC', () => {
   const { agents, replies, last } = watch();
   agents.track('p1', 'w', 'tab:main', 'antigravity');
   agents.output('p1', osc('?'));
   assert.equal(replies[0][0], 'p1');
   assert.match(replies[0][1], /^\x1b\]7501;\?:states=blocked,working/);
   agents.output('p1', '\x1b]0;⠋ Building the API\x07');
   assert.equal(last().state, 'working');
   assert.equal(last().title, 'Building the API');
   agents.output('p1', '\x1b]2;✳ Building the API\x07');
   assert.equal(last().state, 'done');
   const before = last().stateStartedAt;
   agents.output('p1', 'plain text without escapes');
   assert.equal(last().stateStartedAt, before);
});

test('Claude Code’s hooks outrank what the screen says, and carry the session', () => {
   const { agents, last } = watch();
   agents.track('p1', 'w', 'tab:main', 'claude');
   agents.output('p1', '\x1b]0;⠋ thinking\x07');
   assert.equal(last().state, 'working');
   const session = '0b5e0f4e-3c2a-4b8e-9b55-1d2f3a4b5c6d';
   assert.equal(agents.hook('p1', 'claude', { hook_event_name: 'SessionStart', session_id: session, transcript_path: 'C:/t.jsonl' }), true);
   assert.equal(last().state, 'idle');
   assert.equal(last().sessionId, session);
   agents.output('p1', '\x1b]0;⠋ still spinning\x07');
   assert.equal(last().state, 'idle');
   agents.hook('p1', 'claude', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' } });
   assert.equal(last().state, 'working');
   assert.equal(last().detail, 'Bash: npm test');
   agents.hook('p1', 'claude', { hook_event_name: 'Notification', notification_type: 'idle_prompt', message: 'Claude is waiting for your input' });
   assert.equal(last().state, 'working');
   agents.hook('p1', 'claude', { hook_event_name: 'PermissionRequest', tool_name: 'Edit', tool_input: { file_path: 'a.ts' } });
   assert.equal(last().state, 'blocked');
   assert.equal(last().detail, 'Edit: a.ts?');
   agents.hook('p1', 'claude', { hook_event_name: 'Stop' });
   assert.equal(last().state, 'done');
   assert.deepEqual(agents.sessionOf('p1'), { agent: 'claude', sessionId: session, transcript: 'C:/t.jsonl' });
   // An unknown terminal, or a session id that could break a command, is not taken.
   // VI: Terminal lạ, hay id phiên có thể phá lệnh, đều không được nhận.
   assert.equal(agents.hook('nope', 'claude', { hook_event_name: 'Stop' }), false);
   agents.hook('p1', 'claude', { hook_event_name: 'Stop', session_id: 'x; rm -rf /' });
   assert.equal(agents.sessionOf('p1').sessionId, session);
});

// Mail may be typed only to an agent known to be at rest with nothing in its message box (DTD-2123): never into a shell, an agent
// that ended, a request, or words half typed.
// VI: Thư chỉ được gõ cho agent chắc chắn đang nghỉ và ô nhắn trống (DTD-2123): không bao giờ vào shell, vào agent đã kết thúc, vào
// VI: một yêu cầu đang chờ, hay vào sau chữ gõ dở.
test('a terminal hears typed words only through an agent at rest with nothing half typed', () => {
   const { agents, last } = watch();
   const mark = (body) => agents.output('p1', `\x1b]133;${body}\x07`);
   const hook = (hook_event_name, more) => agents.hook('p1', 'claude', { hook_event_name, ...more });
   const type = (...keys) => keys.forEach((one) => agents.typed('p1', one));
   const hears = () => agents.hears('p1');
   agents.track('p1', 'w', 'tab:main', 'claude');
   assert.equal(hears(), 'none', 'a shell');
   mark('A');
   assert.equal(hears(), 'none', 'a shell at its prompt');
   mark('C;cmdline=npm test');
   assert.equal(hears(), 'none', 'a command that is no agent');
   mark('D;0');
   mark('A');
   type('c', 'l', '\r');
   mark('C;cmdline=claude');
   agents.output('p1', '\x1b]0;✳ Claude\x07');
   assert.equal(hears(), 'none', 'an agent whose hooks are not heard may be asking something');
   hook('SessionStart');
   assert.equal(hears(), 'yes');
   // Focus, the mouse and answers to the program's questions are no keys. VI: Focus, chuột và lời đáp cho chương trình không phải phím.
   type('\x1b[I', '\x1b[O', '\x1b[<0;12;5M', '\x1b[?62;4c', '\x1b[12;40R', '\x1b]11;rgb:0000/0000/0000\x1b\\');
   assert.equal(hears(), 'yes');
   type('h', 'i');
   assert.equal(hears(), 'typing');
   type('\r');
   assert.equal(hears(), 'typing', 'sent, and not taken yet');
   hook('UserPromptSubmit', { prompt: 'hi' });
   assert.equal(hears(), 'later');
   hook('PermissionRequest', { tool_name: 'Edit', tool_input: { file_path: 'a.ts' } });
   type('1');
   assert.equal(hears(), 'later', 'an answer to its request is no message');
   hook('PostToolUse', { tool_name: 'Edit' });
   type('n', 'e');
   assert.equal(hears(), 'typing', 'half typed during a turn');
   hook('Stop');
   assert.equal(hears(), 'typing', 'and still there when the turn ends');
   // A paste with a line break in it, and a new line made with Alt+Enter, send nothing. VI: Dán chữ có xuống dòng, và xuống dòng bằng Alt+Enter, không gửi gì.
   type('\x1b[200~a\rb\x1b[201~', '\x1b\r');
   hook('UserPromptSubmit', { prompt: 'x' });
   hook('Stop');
   assert.equal(hears(), 'typing');
   type('\r');
   hook('UserPromptSubmit', { prompt: 'new' });
   hook('Stop');
   assert.equal(hears(), 'yes');
   // It ended by itself, then one that was stopped. VI: Nó tự kết thúc, rồi tới một agent bị dừng.
   hook('SessionEnd');
   assert.equal(hears(), 'none');
   mark('C;cmdline=claude');
   hook('UserPromptSubmit', { prompt: 'again' });
   assert.equal(hears(), 'later');
   mark('A');
   assert.equal(hears(), 'none');
   assert.equal(last().state, 'idle');
});

test('Codex’s notify ends the turn and gives the thread id', () => {
   const { agents, last } = watch();
   agents.track('p1', 'w', 'tab:main', 'codex');
   agents.output('p1', osc('state=working:id=t'));
   agents.hook('p1', 'codex', { type: 'agent-turn-complete', 'thread-id': 'th_0123456789' });
   assert.equal(last().state, 'done');
   assert.equal(last().sessionId, 'th_0123456789');
});

// A `claude` the person typed has no hooks (DTD-2134): its session is looked for, follows it while it runs, and ends with it.
// VI: `claude` do người dùng tự gõ không có hook (DTD-2134): phiên của nó được tìm, đi theo nó khi đang chạy, và hết khi nó kết thúc.
test('a Claude Code typed by hand gives its session while it runs', async (t) => {
   const home = await mkdtemp(join(tmpdir(), 'flowie-running-'));
   process.env.FLOWIE_HISTORY_HOME = home;
   t.after(async () => {
      delete process.env.FLOWIE_HISTORY_HOME;
      await rm(home, { recursive: true, force: true });
   });
   await mkdir(join(home, '.claude', 'sessions'), { recursive: true });
   const record = (sessionId) => writeFile(join(home, '.claude', 'sessions', '4242.json'), JSON.stringify({ pid: 4242, sessionId, startedAt: 1, kind: 'interactive' }));
   t.mock.timers.enable({ apis: ['setTimeout'] });
   const asked = [];
   const known = [];
   let there;
   const agents = new TerminalAgents(() => {}, () => {}, async (ptyId) => (asked.push(ptyId), there), (ptyId) => known.push(ptyId));
   const pass = async (ms) => {
      t.mock.timers.tick(ms);
      await new Promise((done) => setImmediate(done));
   };
   const runs = (id, line) => agents.output(id, `\x1b]133;C;cmdline_url=${encodeURIComponent(line)}\x07`);
   for (const id of ['p1', 'p2', 'p3']) agents.track(id, 'w', `${id}:main`);
   runs('p1', 'claude --model opus');
   runs('p2', 'npm run claude');
   runs('p3', "& 'C:\\Program Files\\claude.exe'");
   agents.hook('p3', 'claude', { hook_event_name: 'SessionStart', session_id: 'hooked-session' });
   await pass(3_000);
   // Only the one no hook spoke for, and again when it was slow to start. VI: Chỉ terminal không có hook nào lên tiếng, và hỏi lại khi nó mở chậm.
   assert.deepEqual([asked, known], [['p1'], []]);
   assert.equal(agents.sessionOf('p1').sessionId, undefined);
   there = { pid: 4242, sessionId: 'first-session', startedAt: 1 };
   await pass(7_000);
   assert.deepEqual([asked, known], [['p1', 'p1'], ['p1']]);
   assert.deepEqual(agents.sessionOf('p1'), { agent: 'claude', sessionId: 'first-session', transcript: undefined });
   // After /clear it runs another one, and what could break a command is not taken. VI: Sau /clear nó chạy phiên khác, và thứ có thể phá lệnh thì không nhận.
   await record('second-session');
   assert.equal(agents.sessionOf('p1').sessionId, 'second-session');
   await record('x; rm -rf /');
   assert.equal(agents.sessionOf('p1').sessionId, undefined);
   await record('second-session');
   agents.output('p1', '\x1b]133;D;0\x07\x1b]133;A\x07');
   assert.equal(agents.sessionOf('p1').sessionId, undefined);
   assert.equal(agents.sessionOf('p3').sessionId, 'hooked-session');
   // One that came back knows its session before any hook. VI: Terminal quay lại biết phiên của nó trước mọi hook.
   agents.track('p4', 'w', 'p4:main', 'claude', 'kept-session');
   assert.equal(agents.sessionOf('p4').sessionId, 'kept-session');
});

// Claude Code runs no hook when the person stops its turn or refuses its request (DTD-2212): its own record of the session tells.
// VI: Claude Code không chạy hook nào khi người dùng dừng lượt hay từ chối yêu cầu của nó (DTD-2212): chính bản ghi phiên của nó cho biết.
test('a turn the person stopped comes to rest, a quiet one goes on', async (t) => {
   const home = await mkdtemp(join(tmpdir(), 'flowie-stopped-'));
   process.env.FLOWIE_HISTORY_HOME = home;
   t.after(async () => {
      delete process.env.FLOWIE_HISTORY_HOME;
      await rm(home, { recursive: true, force: true });
   });
   await mkdir(join(home, '.claude', 'sessions'), { recursive: true });
   const record = (status, pid = 4242, startedAt = 2) => writeFile(join(home, '.claude', 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: 'the-session', startedAt, kind: 'interactive', status }));
   // Left behind by a process that crashed before the session was resumed. VI: Do một tiến trình bị sập để lại trước khi phiên được nối lại.
   await record('idle', 17, 1);
   t.mock.timers.enable({ apis: ['setTimeout'] });
   const pass = async (ms) => {
      t.mock.timers.tick(ms);
      await new Promise((done) => setImmediate(done));
   };
   const { agents, last } = watch();
   agents.track('p1', 'w', 'tab:main', 'claude');
   agents.output('p1', '\x1b]133;C;cmdline=claude\x07');
   const hook = (hook_event_name, more) => agents.hook('p1', 'claude', { hook_event_name, session_id: 'the-session', ...more });
   const works = () => hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'sleep 99' } });
   // Idle in the record, but no key was pressed: nobody stopped it. VI: Bản ghi nói đang nghỉ, nhưng không có phím nào: không ai dừng nó.
   await record('idle');
   works();
   agents.typed('p1', 'next, ');
   await pass(1_000);
   await pass(4_000);
   assert.equal(last().state, 'working');
   // Esc that only closed a menu: it goes on, however quiet. VI: Esc chỉ đóng một menu: nó vẫn chạy, dù im lặng tới đâu.
   await record('busy');
   agents.typed('p1', '\x1b');
   await pass(1_000);
   await pass(4_000);
   assert.equal(last().state, 'working');
   for (const key of ['\x1b', '\x03']) {
      works();
      agents.typed('p1', key);
      await record('idle');
      await pass(1_000);
      assert.deepEqual([last().state, last().detail], ['idle', undefined]);
   }
   // A hook that was on its way as the turn stopped. VI: Một hook đang trên đường tới lúc lượt dừng.
   works();
   assert.equal(last().state, 'working');
   await pass(4_000);
   assert.equal(last().state, 'idle');
   // Its request: moving through the answers leaves it waiting, refusing ends the turn. VI: Yêu cầu của nó: di chuyển giữa các câu trả lời thì vẫn chờ, từ chối thì kết thúc lượt.
   hook('PermissionRequest', { tool_name: 'Edit', tool_input: { file_path: 'a.ts' } });
   await record('waiting');
   agents.typed('p1', '\x1b[B');
   await pass(1_000);
   await pass(4_000);
   assert.equal(last().state, 'blocked');
   await record('idle');
   agents.typed('p1', '\r');
   await pass(1_000);
   assert.equal(last().state, 'idle');
});

test('an agent whose terminal ended is at rest, and its session is still known', () => {
   for (const works of [
      (agents) => agents.hook('p1', 'claude', { hook_event_name: 'UserPromptSubmit', prompt: 'go', session_id: 'the-session' }),
      (agents) => agents.output('p1', osc('state=working:id=t')),
      (agents) => agents.output('p1', '\x1b]0;⠋ Building\x07'),
   ]) {
      const { agents, last } = watch();
      agents.track('p1', 'w', 'tab:main', 'claude', 'the-session');
      works(agents);
      assert.equal(last().state, 'working');
      agents.ended('p1');
      assert.equal(last().state, 'idle');
      assert.deepEqual(agents.list().map(({ state }) => state), ['idle']);
      assert.equal(agents.sessionOf('p1').sessionId, 'the-session');
      assert.equal(agents.hears('p1'), 'none');
   }
});

test('typed commands get Flowie’s hooks; a session resumes only with a safe id', () => {
   const files = { claudeSettings: 'C:\\Users\\A B\\hooks\\claude-settings.json', notify: ['node', 'C:/Users/A B/cli.js', 'hook', 'codex'] };
   assert.equal(withHooks('claude', files), 'claude --settings "C:/Users/A B/hooks/claude-settings.json"');
   assert.equal(
      withHooks('claude --resume abc123 --fork-session', files),
      'claude --settings "C:/Users/A B/hooks/claude-settings.json" --resume abc123 --fork-session'
   );
   assert.equal(withHooks('codex fork th_1', files), `codex -c "notify=['node','C:/Users/A B/cli.js','hook','codex']" fork th_1`);
   assert.equal(withHooks('agy --conversation 1', files), 'agy --conversation 1');
   assert.equal(withHooks('claudette', files), 'claudette');
   assert.equal(resumeCommand('claude', 'abc-123-def'), 'claude --resume abc-123-def');
   assert.equal(resumeCommand('codex', 'th_0123456789'), 'codex resume th_0123456789');
   assert.equal(resumeCommand('claude', 'a; whoami'), undefined);
   assert.equal(resumeCommand('antigravity', 'abc-123-def'), undefined);
});

// The lines Flowie types, run by each shell this computer has, with a stand-in `codex` that prints what it was given.
// VI: Các dòng Flowie gõ, do từng shell có trên máy chạy, với một `codex` giả in ra những gì nó nhận.
test('Codex opened by Flowie is told to ask the person, in every shell', async (t) => {
   assert.equal(asksPerson('codex'), 'codex -c approvals_reviewer=user');
   for (const other of ['claude --resume a', 'codexer', 'codex-next run', 'echo codex']) assert.equal(asksPerson(other), other);

   const folder = await mkdtemp(join(tmpdir(), 'flowie codex '));
   t.after(() => rm(folder, { recursive: true, force: true }));
   const said = join(folder, 'said.cjs');
   await writeFile(said, 'console.log("GOT" + JSON.stringify(process.argv.slice(2)));');
   await writeFile(join(folder, 'codex.cmd'), `@"${process.execPath}" "${said}" %*\r\n`);
   await writeFile(join(folder, 'codex'), `#!/bin/sh\nexec "${process.execPath.replaceAll('\\', '/')}" "${said.replaceAll('\\', '/')}" "$@"\n`);
   await chmod(join(folder, 'codex'), 0o755);
   const PATH = [folder, process.env.PATH].join(delimiter);
   const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH')), PATH };

   const files = { claudeSettings: 'x', notify: ['node', 'C:/Users/A B/cli.js', 'hook', 'codex'] };
   const notify = `notify=['node','C:/Users/A B/cli.js','hook','codex']`;
   const id = '01a2cbaf-6eb2-7bb0-9bc2-f0f7aa61ee84';
   const lines = [['codex', []], [resumeCommand('codex', id), ['resume', id]], [`codex fork ${id}`, ['fork', id]]];
   const shells = process.platform === 'win32' ? [['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command']], ['cmd.exe', ['/d', '/s', '/c']]] : [['bash', ['-c']], ['zsh', ['-fc']]];
   let ran = 0;
   for (const [shell, args] of shells) {
      for (const [line, rest] of lines) {
         for (const hooks of [true, false]) {
            const typed = hooks ? withHooks(asksPerson(line), files) : asksPerson(line);
            // cmd takes its line as it is typed. VI: cmd nhận dòng lệnh đúng như được gõ.
            const run = spawnSync(shell, [...args, shell === 'cmd.exe' ? `"${typed}"` : typed], { env, encoding: 'utf8', windowsVerbatimArguments: shell === 'cmd.exe' });
            // Only zsh may be missing, on Linux. VI: Chỉ zsh có thể không có, trên Linux.
            if (run.error?.code === 'ENOENT' && shell === 'zsh') continue;
            const got = JSON.parse(/GOT(.*)/.exec(run.stdout)?.[1] ?? 'null');
            assert.deepEqual(got, [...(hooks ? ['-c', notify] : []), '-c', 'approvals_reviewer=user', ...rest], `${shell}: ${typed}\n${run.stderr}`);
            ran += 1;
         }
      }
   }
   assert.ok(ran >= 6);
});

test('a hook sends only short fields, and a transcript gives the conversation', async () => {
   const fields = hookFields({
      hook_event_name: 'PreToolUse',
      session_id: 's-123456',
      tool_name: 'Write',
      tool_input: { file_path: 'a.md', content: 'x'.repeat(100_000) },
      extra: 'dropped',
   });
   assert.equal(fields.tool_input.file_path, 'a.md');
   assert.equal('content' in fields.tool_input, false);
   assert.equal('extra' in fields, false);
   assert.ok(JSON.stringify(fields).length < 2000);

   const folder = await mkdtemp(join(tmpdir(), 'flowie-transcript-'));
   const file = join(folder, 's.jsonl');
   const line = (value) => `${JSON.stringify(value)}\n`;
   await writeFile(
      file,
      line({ type: 'user', message: { content: 'fix the VAT' } }) +
         line({ type: 'user', isMeta: true, message: { content: 'meta' } }) +
         line({ type: 'user', message: { content: '<command-name>/clear</command-name>' } }) +
         line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } }) +
         line({ type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } }) +
         line({ type: 'assistant', message: { content: [{ type: 'text', text: 'Fixed it.' }] } }) +
         'not json\n'
   );
   const records = claudeTranscript(file);
   assert.deepEqual(
      records.map(({ kind, text }) => [kind, text]),
      [
         ['user', 'fix the VAT'],
         ['text', 'Fixed it.'],
      ]
   );
   assert.deepEqual(claudeTranscript(join(folder, 'missing.jsonl')), []);
   assert.deepEqual(claudeTranscript(join(folder, 'not-a-transcript.txt')), []);
   await rm(folder, { recursive: true, force: true });
});

test('a task counts once its words are sent, stays through later messages, and ends with the conversation', () => {
   const { agents, last } = watch();
   const link = 'Do task DTD-5: https://flowie.example/team/issue/DTD-5';
   agents.track('p1', 'w', 'tab:main', 'claude');
   agents.output('p1', '\x1b]133;C\x07');
   const hook = (hook_event_name, more) => agents.hook('p1', 'claude', { hook_event_name, ...more });
   hook('SessionStart', { source: 'startup' });
   agents.typed('p1', `\x1b[200~${link}\x1b[201~`);
   agents.typed('p1', '\r');
   assert.equal(last().task, null);
   hook('UserPromptSubmit', { prompt: link });
   assert.deepEqual([last().task, last().state], ['DTD-5', 'working']);
   hook('Stop');
   hook('UserPromptSubmit', { prompt: 'keep it in UTF-8' });
   assert.equal(last().task, 'DTD-5');
   hook('UserPromptSubmit', { prompt: 'now DTD-6' });
   assert.equal(last().task, 'DTD-6');
   agents.dropTask('p1');
   assert.equal(last().task, null);
   hook('UserPromptSubmit', { prompt: 'dtd-7 please' });
   assert.equal(last().task, 'DTD-7');
   hook('SessionStart', { source: 'clear' });
   assert.equal(last().task, null);
});

test('a claude the person starts after Flowie’s own has ended is read by its title, with its task', () => {
   const { agents, last } = watch();
   agents.track('p1', 'w', 'tab:main', 'claude');
   agents.output('p1', '\x1b]133;C\x07');
   agents.hook('p1', 'claude', { hook_event_name: 'SessionStart', source: 'startup' });
   agents.hook('p1', 'claude', { hook_event_name: 'SessionEnd' });
   agents.output('p1', '\x1b]133;D\x07\x1b]133;C\x07');
   agents.typed('p1', 'Do task DTD-5');
   agents.typed('p1', '\r');
   agents.output('p1', '\x1b]0;⠂ Fix it\x07');
   assert.deepEqual([last().task, last().state], ['DTD-5', 'working']);
   agents.output('p1', '\x1b]0;✳ Fix it\x07');
   assert.deepEqual([last().task, last().state], ['DTD-5', 'done']);
});

test('without hooks a pasted task counts at Enter, but never at the shell’s own prompt', () => {
   const { agents, last } = watch();
   agents.track('p1', 'w', 'tab:main', 'codex');
   agents.output('p1', '\x1b]133;C\x07');
   agents.typed('p1', '\x1b[200~Do task DTD-5: https://flowie.example/team/issue/DTD-5\x1b[201~');
   assert.equal(last().task, undefined);
   agents.typed('p1', '\r');
   assert.deepEqual([last().task, last().state], ['DTD-5', 'working']);
   agents.hook('p1', 'codex', { type: 'agent-turn-complete', 'thread-id': 'thread-1' });
   assert.deepEqual([last().task, last().state], ['DTD-5', 'done']);
   agents.typed('p1', 'Do task DTD-6\r');
   assert.deepEqual([last().task, last().state], ['DTD-6', 'working']);
   agents.typed('p1', '\x1b');
   assert.equal(last().state, 'idle');
   agents.typed('p1', 'Do task DTD-6\r');
   // It ended mid-turn. VI: Nó kết thúc giữa lượt.
   agents.output('p1', '\x1b]133;D\x07');
   assert.equal(last().state, 'idle');
   agents.typed('p1', 'git switch claude/dtd-9-other\r');
   assert.equal(last().task, 'DTD-6');
});

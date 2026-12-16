// The daemon's reading of terminal agents without the app: OSC 7501 and titles, also when a chunk cuts a
// sequence in two; hooks outranking the screen; Codex's notify; the hooks put into typed commands; the
// fields a hook sends; and a Claude Code transcript read for "Continue in chat".
// VI: Cách daemon đọc agent trong terminal, không cần app: OSC 7501 và tiêu đề, kể cả khi một khúc output cắt đôi
// VI: chuỗi; hook được ưu tiên hơn màn hình; notify của Codex; hook chèn vào lệnh được gõ; các trường hook gửi; và
// VI: transcript Claude Code được đọc cho "Continue in chat".
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { TerminalAgents, oscsIn, withHooks, resumeCommand } = require('../dist/ai/terminal-agents.js');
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

test('Codex’s notify ends the turn and gives the thread id', () => {
   const { agents, last } = watch();
   agents.track('p1', 'w', 'tab:main', 'codex');
   agents.output('p1', osc('state=working:id=t'));
   agents.hook('p1', 'codex', { type: 'agent-turn-complete', 'thread-id': 'th_0123456789' });
   assert.equal(last().state, 'done');
   assert.equal(last().sessionId, 'th_0123456789');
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

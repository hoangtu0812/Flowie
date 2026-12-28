// A stand-in for `agy` in tests. `agy acp` speaks the Agent Client Protocol (JSON-RPC 2.0, one
// message per line) as agy 1.5 does: sessions with model, thinking-level and mode config options,
// prompts streamed as session/update, and permission requests. What a prompt does depends on its
// words: "run" asks to run a command, "edit" asks to write notes.md, "slow" streams until cancelled;
// "steps" asks for one command after another, and "choose" asks the person to pick one of two; anything else is
// echoed with the session's settings. Like agy, it asks for nothing with --dangerously-skip-permissions, except
// for a prompt with "insist". `agy --conversation <id>` prints the id.
// VI: Bản giả của `agy` cho test. `agy acp` nói Agent Client Protocol (JSON-RPC 2.0, mỗi dòng một tin) như
// VI: agy 1.5: phiên có config option model, mức suy nghĩ và mode, prompt gửi dần qua session/update, và yêu
// VI: cầu xin quyền. Prompt làm gì tuỳ chữ: "run" xin chạy lệnh, "edit" xin ghi notes.md, "slow" gửi chữ tới
// VI: khi bị huỷ, "steps" xin chạy hết lệnh này tới lệnh khác, "choose" nhờ người dùng chọn một trong hai; còn lại
// VI: được lặp lại kèm thiết lập của phiên. Như agy, có --dangerously-skip-permissions thì nó không hỏi gì, trừ
// VI: prompt có chữ "insist". `agy --conversation <id>` in id.
import { randomUUID } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const log = (entry) => {
   if (process.env.FAKE_AGY_LOG)
      appendFileSync(process.env.FAKE_AGY_LOG, `${JSON.stringify(entry)}\n`);
};
if (args[0] === '--conversation') {
   // A marker that the command typed into the terminal ran, whatever the screen shows. VI: Dấu hiệu lệnh gõ vào terminal đã chạy, dù màn hình hiện gì.
   if (process.env.FAKE_AGY_LOG) appendFileSync(`${process.env.FAKE_AGY_LOG}.terminal`, `${Date.now()}\n`);
   console.log(`continued ${args[1]}`);
   process.exit(0);
}
if (args.join(' ') === 'mcp list') {
   console.log('No MCP servers configured.');
   process.exit(0);
}
if (args.join(' ') === 'usage --json') {
   // agy 1.5.31's quota reply: Gemini 21% of 5 hours (resets in 2h 48m) and 59% of the week (4d 6h) used.
   // VI: Phản hồi hạn mức của agy 1.5.31: Gemini đã dùng 21% của 5 giờ (làm mới sau 2h 48m) và 59% của tuần (4d 6h).
   const at = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
   const group = (name, id, fiveHours, week) => ({
      name,
      buckets: [
         { id: `${id}-weekly`, name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: week, reset_time: at(6120.4) },
         { id: `${id}-5h`, name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: fiveHours, reset_time: at(168.4) },
      ],
   });
   console.log(
      JSON.stringify({
         status: 'SUCCESS',
         command: {
            name: 'usage',
            data: { groups: [group('Gemini Models', 'gemini', 0.79, 0.41), group('Claude and GPT models', '3p', 1, 0.06)] },
         },
      })
   );
   process.exit(0);
}
if (args[0] !== 'acp') {
   console.log('1.5.31-fake');
   process.exit(0);
}
log({ argv: args });
const full = args.includes('--dangerously-skip-permissions');
const write = (message) =>
   process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sessions = new Map();
const answers = new Map();
let nextRequest = 1;

function configOptions(session) {
   const select = (id, name, values) => ({
      id,
      name,
      category: id,
      type: 'select',
      currentValue: session[id],
      options: values.map(([value, label]) => ({ value, name: label })),
   });
   return [
      select('model', 'Model', [
         ['agy-fast', 'Agy Fast'],
         ['agy-pro', 'Agy Pro'],
      ]),
      select('thought_level', 'Thinking Level', [
         ['low', 'Low'],
         ['medium', 'Medium'],
         ['high', 'High'],
      ]),
      select('mode', 'Mode', [
         ['default', 'Default'],
         ['accept-edits', 'Accept edits'],
         ['auto', 'Auto'],
         ['plan', 'Plan'],
      ]),
   ];
}

function ask(method, params) {
   const id = nextRequest++;
   write({ id, method, params });
   return new Promise((resolve) => answers.set(id, resolve));
}

async function prompt(session, params) {
   const text = params.prompt.map((part) => part.text ?? '').join('\n');
   const last = text.split('\n\n').at(-1);
   const update = (body) =>
      write({ method: 'session/update', params: { sessionId: session.id, update: body } });
   const say = async (words, delay = 0) => {
      for (const word of words.split(' ')) {
         if (session.cancelled) return;
         update({
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: `${word} ` },
         });
         if (delay) await sleep(delay);
      }
   };
   const done = () => ({ stopReason: session.cancelled ? 'cancelled' : 'end_turn' });

   if (/\b(steps|choose)\b/.test(last)) {
      const pick = last.includes('choose');
      for (let step = 1; step <= 3 && !session.cancelled; step++) {
         const toolCall = { toolCallId: `call-${step}`, title: pick ? 'Which colour?' : `Run step ${step}`, kind: pick ? 'other' : 'execute' };
         update({ sessionUpdate: 'tool_call', status: 'pending', rawInput: { CommandLine: `step ${step}` }, ...toolCall });
         const outcome = full && !last.includes('insist') ? 'not asked' : (await ask('session/request_permission', {
            sessionId: session.id,
            toolCall,
            options: pick
               ? [{ optionId: 'red', name: 'Red', kind: 'allow_once' }, { optionId: 'blue', name: 'Blue', kind: 'allow_once' }, { optionId: 'skip', name: 'Skip', kind: 'reject_once' }]
               : [{ optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' }, { optionId: 'allow-once', name: 'Allow', kind: 'allow_once' }, { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }],
         })).outcome;
         log({ step, outcome });
         update({ sessionUpdate: 'tool_call_update', toolCallId: toolCall.toolCallId, status: 'completed' });
         if (pick) break;
         await sleep(100);
      }
      return done();
   }

   if (/\brun\b/.test(last)) {
      update({
         sessionUpdate: 'tool_call',
         toolCallId: 'call-run',
         title: 'Run npm test',
         kind: 'execute',
         status: 'pending',
         rawInput: { CommandLine: 'npm test', Cwd: session.cwd },
      });
      const { outcome } = await ask('session/request_permission', {
         sessionId: session.id,
         toolCall: { toolCallId: 'call-run', title: 'Run npm test' },
         options: [
            { optionId: 'allow-once', name: 'Allow', kind: 'allow_once' },
            { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
            { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
         ],
      });
      log({ approval: 'command', outcome });
      if (outcome.outcome === 'selected' && outcome.optionId.startsWith('allow')) {
         update({
            sessionUpdate: 'tool_call_update',
            toolCallId: 'call-run',
            status: 'completed',
            content: [{ type: 'content', content: { type: 'text', text: '1 passing' } }],
         });
         await say('Tests passed.');
      } else {
         update({ sessionUpdate: 'tool_call_update', toolCallId: 'call-run', status: 'failed' });
         await say('Not run.');
      }
      return done();
   }

   if (/\bedit\b/.test(last)) {
      const diff = {
         type: 'diff',
         path: join(session.cwd, 'notes.md'),
         oldText: null,
         newText: 'notes from agy\n',
      };
      update({
         sessionUpdate: 'tool_call',
         toolCallId: 'call-edit',
         title: 'Write notes.md',
         kind: 'edit',
         status: 'pending',
         content: [diff],
      });
      const { outcome } = await ask('session/request_permission', {
         sessionId: session.id,
         toolCall: {
            toolCallId: 'call-edit',
            title: 'Write notes.md',
            kind: 'edit',
            content: [diff],
         },
         options: [
            { optionId: 'allow-once', name: 'Allow', kind: 'allow_once' },
            { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
            { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
         ],
      });
      log({ approval: 'file', outcome });
      if (outcome.outcome === 'selected' && outcome.optionId.startsWith('allow')) {
         writeFileSync(join(session.cwd, 'notes.md'), 'notes from agy\n');
         update({
            sessionUpdate: 'tool_call_update',
            toolCallId: 'call-edit',
            status: 'completed',
         });
         await say('Edited.');
      } else {
         update({ sessionUpdate: 'tool_call_update', toolCallId: 'call-edit', status: 'failed' });
         await say('Not edited.');
      }
      return done();
   }

   if (/\bslow\b/.test(last)) {
      await say(Array.from({ length: 60 }, (_, index) => `word${index}`).join(' '), 150);
      return done();
   }

   update({
      sessionUpdate: 'agent_thought_chunk',
      content: { type: 'text', text: 'Thinking it over.' },
   });
   update({
      sessionUpdate: 'plan',
      entries: [{ content: 'Answer the request', priority: 'high', status: 'completed' }],
   });
   const carried = text.includes('[Conversation context carried over') ? ' | carried' : '';
   const knew = text.includes('Echo: hello codex') ? ' | knew codex' : '';
   await say(
      `Echo: ${last} | model ${session.model} | effort ${session.thought_level} | mode ${session.mode} | full ${full ? 'yes' : 'no'} | ${session.resumed ? 'resumed' : 'new'} ${session.id}${carried}${knew}`
   );
   return done();
}

createInterface({ input: process.stdin }).on('line', (line) => {
   if (!line.trim()) return;
   const message = JSON.parse(line);
   log(message);
   if (message.id !== undefined && !message.method) {
      answers.get(message.id)?.(message.result ?? {});
      answers.delete(message.id);
      return;
   }
   const { id, method, params = {} } = message;
   const reply = (result) => write({ id, result });
   switch (method) {
      case 'initialize':
         return reply({
            protocolVersion: 1,
            agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {}, load: {} } },
            agentInfo: { name: 'Fake Antigravity', version: '1.5.31' },
            authMethods: [],
         });
      case 'session/new':
      case 'session/resume': {
         const session = {
            id: method === 'session/new' ? randomUUID() : params.sessionId,
            cwd: params.cwd,
            resumed: method === 'session/resume',
            model: 'agy-fast',
            thought_level: 'high',
            mode: 'default',
         };
         sessions.set(session.id, session);
         // FAKE_AGY_NEW_DELAY (ms) makes a new session answer late, as a slow agy does.
         // VI: FAKE_AGY_NEW_DELAY (ms) làm phiên mới trả lời trễ, như một agy chậm.
         const delay = method === 'session/new' ? Number(process.env.FAKE_AGY_NEW_DELAY ?? 0) : 0;
         setTimeout(() => reply({ sessionId: session.id, configOptions: configOptions(session) }), delay);
         return;
      }
      case 'session/set_config_option': {
         const session = sessions.get(params.sessionId);
         session[params.configId] = params.value;
         return reply({ configOptions: configOptions(session) });
      }
      case 'session/prompt': {
         const session = sessions.get(params.sessionId);
         session.cancelled = false;
         void prompt(session, params).then(reply);
         return;
      }
      case 'session/cancel': {
         const session = sessions.get(params.sessionId);
         if (session) session.cancelled = true;
         return;
      }
      default:
         if (id !== undefined)
            write({ id, error: { code: -32601, message: `unknown method ${method}` } });
   }
});

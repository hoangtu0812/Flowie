// A stand-in for `opencode` in tests. `opencode acp` speaks the Agent Client Protocol (JSON-RPC 2.0, one message
// per line) as OpenCode 1.19 does: `ses_…` sessions with model, effort and mode (build, plan) config options,
// prompts streamed as session/update, and permission requests with the options once, always and reject. Like
// OpenCode it asks only when OPENCODE_CONFIG_CONTENT says "ask", and after an allowed edit it asks the client to
// write the file (fs/write_text_file), writing it itself when refused. What a prompt does depends on its words:
// "run" runs a command, "edit" writes notes.md, "slow" streams until cancelled; anything else is echoed with the
// session's settings. `opencode models` lists models; `opencode --session <id>` prints the id.
// With `--forgetful` it stands for an agent that cannot open an earlier session again.
// VI: Bản giả của `opencode` cho test. `opencode acp` nói Agent Client Protocol (JSON-RPC 2.0, mỗi dòng một tin) như
// VI: OpenCode 1.19: phiên `ses_…` có config option model, effort và mode (build, plan), prompt gửi dần qua
// VI: session/update, và yêu cầu xin quyền với các lựa chọn once, always, reject. Như OpenCode, nó chỉ hỏi khi
// VI: OPENCODE_CONFIG_CONTENT ghi "ask", và sau khi được phép sửa thì nhờ client ghi file (fs/write_text_file), bị từ
// VI: chối thì tự ghi. Prompt làm gì tuỳ chữ: "run" chạy lệnh, "edit" ghi notes.md, "slow" gửi chữ tới khi bị huỷ;
// VI: Có `--forgetful` thì nó đóng vai agent không mở lại được phiên cũ.
// VI: còn lại được lặp lại kèm thiết lập của phiên. `opencode models` liệt kê model; `opencode --session <id>` in id.
import { randomBytes } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const log = (entry) => {
   if (process.env.FAKE_OPENCODE_LOG)
      appendFileSync(process.env.FAKE_OPENCODE_LOG, `${JSON.stringify(entry)}\n`);
};
if (args[0] === '--session') {
   console.log(`continued ${args[1]}`);
   process.exit(0);
}
if (args[0] === 'models') {
   console.log('oc/fast\noc/pro');
   process.exit(0);
}
if (args.join(' ') === 'mcp list') {
   console.log('No MCP servers configured');
   process.exit(0);
}
if (args[0] !== 'acp') {
   console.log('1.19.6');
   process.exit(0);
}
const forgetful = args.includes('--forgetful');
const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}');
const permission = config.agent?.[config.default_agent]?.permission ?? config.permission ?? {};
log({ argv: args, permission });
const write = (message) =>
   process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sessions = new Map();
const answers = new Map();
let nextRequest = 0;

function configOptions(session) {
   const select = (id, category, values) => ({
      id,
      name: id,
      category,
      type: 'select',
      currentValue: session[id],
      options: values.map(([value, label]) => ({ value, name: label })),
   });
   return [
      select('model', 'model', [
         ['oc/fast', 'OC/Fast'],
         ['oc/pro', 'OC/Pro'],
      ]),
      select('effort', 'thought_level', [
         ['low', 'low'],
         ['high', 'high'],
      ]),
      select('mode', 'mode', [
         ['build', 'build'],
         ['plan', 'plan'],
         ...Object.keys(config.agent ?? {}).map((name) => [name, name]),
      ]),
   ];
}

function ask(method, params) {
   const id = nextRequest++;
   write({ id, method, params });
   return new Promise((resolve) => answers.set(id, resolve));
}

const OPTIONS = [
   { optionId: 'once', kind: 'allow_once', name: 'Allow once' },
   { optionId: 'always', kind: 'allow_always', name: 'Always allow' },
   { optionId: 'reject', kind: 'reject_once', name: 'Reject' },
];

// Asks when the rule says so, as OpenCode does; otherwise allowed. VI: Hỏi khi luật bảo vậy, như OpenCode; không thì được phép.
async function allowed(session, kind, toolCall) {
   if (permission[kind] !== 'ask') return true;
   const { outcome } = await ask('session/request_permission', {
      sessionId: session.id,
      toolCall,
      options: OPTIONS,
   });
   log({ approval: kind, outcome });
   return outcome.outcome === 'selected' && outcome.optionId !== 'reject';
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
            messageId: 'msg',
            content: { type: 'text', text: `${word} ` },
         });
         if (delay) await sleep(delay);
      }
   };
   const done = () => ({ stopReason: session.cancelled ? 'cancelled' : 'end_turn', usage: { inputTokens: 200, cachedReadTokens: 800, outputTokens: 100, totalTokens: 1100 } });

   // One command after another; "insist" asks for each whatever the rules say, as OpenCode does for a folder outside the project.
   // VI: Hết lệnh này tới lệnh khác; "insist" thì lệnh nào cũng hỏi bất kể luật, như OpenCode làm với thư mục ngoài dự án.
   if (/\bsteps\b/.test(last)) {
      const kind = last.includes('insist') ? 'external_directory' : 'bash';
      if (kind !== 'bash') permission[kind] = 'ask';
      for (let step = 1; step <= 3 && !session.cancelled; step++) {
         log({ step, ran: await allowed(session, kind, { toolCallId: `call-${step}`, title: `Run step ${step}`, kind: 'execute', rawInput: { command: `step ${step}` } }) });
         await sleep(100);
      }
      return done();
   }

   if (/\brun\b/.test(last)) {
      update({
         sessionUpdate: 'tool_call',
         toolCallId: 'call-run',
         title: 'bash',
         kind: 'execute',
         status: 'pending',
         rawInput: {},
      });
      update({
         sessionUpdate: 'tool_call_update',
         toolCallId: 'call-run',
         status: 'in_progress',
         kind: 'execute',
         title: 'npm test',
         rawInput: { command: 'npm test', cwd: session.cwd },
      });
      const ok = await allowed(session, 'bash', {
         toolCallId: 'call-run',
         title: 'npm test',
         kind: 'execute',
         rawInput: { command: 'npm test' },
      });
      if (ok) {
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
      const path = join(session.cwd, 'notes.md');
      const diff = { type: 'diff', path, oldText: '', newText: 'notes from opencode\n' };
      update({
         sessionUpdate: 'tool_call',
         toolCallId: 'call-edit',
         title: 'write',
         kind: 'edit',
         status: 'pending',
         rawInput: {},
      });
      update({
         sessionUpdate: 'tool_call_update',
         toolCallId: 'call-edit',
         status: 'in_progress',
         kind: 'edit',
         title: 'write',
         rawInput: { filePath: path, content: 'notes from opencode\n' },
      });
      const ok =
         session.mode !== 'plan' &&
         (await allowed(session, 'edit', {
            toolCallId: 'call-edit',
            title: path,
            kind: 'edit',
            rawInput: { filepath: path },
            content: [diff],
         }));
      if (ok) {
         const reply = await ask('fs/write_text_file', {
            sessionId: session.id,
            path,
            content: 'notes from opencode\n',
         });
         log({ writeFile: reply });
         writeFileSync(path, 'notes from opencode\n');
         update({
            sessionUpdate: 'tool_call_update',
            toolCallId: 'call-edit',
            status: 'completed',
            title: 'notes.md',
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
      messageId: 'think',
      content: { type: 'text', text: 'Thinking it over.' },
   });
   const carried = text.includes('[Conversation context carried over') ? ' | carried' : '';
   await say(
      `Echo: ${last} | model ${session.model} | effort ${session.effort} | mode ${session.mode} | edit ${permission.edit ?? 'allow'} | bash ${permission.bash ?? 'allow'} | ${session.resumed ? 'resumed' : 'new'} ${session.id}${carried}`
   );
   return done();
}

createInterface({ input: process.stdin }).on('line', (line) => {
   if (!line.trim()) return;
   const message = JSON.parse(line);
   log(message);
   if (message.id !== undefined && !message.method) {
      answers.get(message.id)?.(message.result ?? { error: message.error });
      answers.delete(message.id);
      return;
   }
   const { id, method, params = {} } = message;
   const reply = (result) => write({ id, result });
   switch (method) {
      case 'initialize':
         return reply({
            protocolVersion: 1,
            agentCapabilities: {
               loadSession: !forgetful,
               promptCapabilities: { embeddedContext: true, image: true },
               sessionCapabilities: forgetful ? {} : { close: {}, fork: {}, list: {}, resume: {} },
            },
            authMethods: [{ id: 'opencode-login', name: 'Login with opencode' }],
            agentInfo: { name: 'OpenCode', version: '1.19.6' },
         });
      case 'session/new':
      case 'session/resume': {
         const session = {
            id:
               method === 'session/new'
                  ? `ses_${randomBytes(8).toString('hex')}`
                  : params.sessionId,
            cwd: params.cwd,
            resumed: method === 'session/resume',
            model: 'oc/fast',
            effort: 'low',
            mode: 'build',
         };
         sessions.set(session.id, session);
         return reply({ sessionId: session.id, configOptions: configOptions(session) });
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

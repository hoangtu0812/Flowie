// A stand-in for `codex` in tests. `codex app-server` speaks the app-server's JSON-RPC, one message
// per line: it opens threads, streams each turn's items and asks before running a command or changing
// a file. What a turn does depends on the request: "run" asks to run a command, "edit" asks to write
// notes.md, "plan" writes a plan in plan mode, "slow" streams for a while and can be interrupted;
// anything else is echoed with the settings the turn ran with. `codex fork <id>` prints the id.
// VI: Bản giả của `codex` cho test. `codex app-server` nói JSON-RPC của app-server, mỗi dòng một tin: mở
// VI: thread, gửi dần các item của từng lượt và hỏi trước khi chạy lệnh hay sửa file. Lượt làm gì tuỳ yêu
// VI: cầu: "run" xin chạy lệnh, "edit" xin ghi notes.md, "plan" viết kế hoạch trong chế độ Plan, "slow" gửi
// VI: chữ một lúc và có thể bị dừng; còn lại được lặp lại kèm thiết lập của lượt. `codex fork <id>` in id.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

// `-c key=value` overrides come before the subcommand, as Flowie's notify does in a terminal.
// VI: Ghi đè `-c key=value` đứng trước lệnh con, như notify Flowie chèn khi chạy trong terminal.
const given = process.argv.slice(2);
const overrides = [];
while (given[0] === '-c') overrides.push(given.splice(0, 2)[1]);
const [command, ...rest] = given;
if (command === 'fork') {
   // A marker that the command typed into the terminal ran, whatever the screen shows. VI: Dấu hiệu lệnh gõ vào terminal đã chạy, dù màn hình hiện gì.
   if (process.env.FAKE_CODEX_LOG) appendFileSync(`${process.env.FAKE_CODEX_LOG}.terminal`, `${Date.now()}\n`);
   console.log(`forked ${rest[0]}${overrides.some((one) => one.startsWith('notify=')) ? ' with notify' : ''}${overrides.includes('approvals_reviewer=user') ? ', asks you' : ''}`);
   process.exit(0);
}
// The account and MCP checks the Settings page runs. VI: Các lệnh kiểm tra tài khoản và MCP mà trang Settings chạy.
if (command === 'login' && rest[0] === 'status') {
   console.log('Logged in using ChatGPT');
   process.exit(0);
}
if (command === 'mcp' && rest.join(' ') === 'get flowie') {
   console.log('flowie\n  enabled: true');
   process.exit(0);
}
if (command !== 'app-server') {
   console.log('codex-cli 0.0.0-fake');
   process.exit(0);
}

const log = (entry) => {
   if (process.env.FAKE_CODEX_LOG)
      appendFileSync(process.env.FAKE_CODEX_LOG, `${JSON.stringify(entry)}\n`);
};
const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MODELS = [
   { id: 'gpt-fake', model: 'gpt-fake', displayName: 'GPT Fake', isDefault: true },
   { id: 'gpt-mini', model: 'gpt-mini', displayName: 'GPT Mini', isDefault: false },
].map((model) => ({
   ...model,
   description: '',
   hidden: false,
   supportedReasoningEfforts: ['low', 'medium', 'high'].map((reasoningEffort) => ({
      reasoningEffort,
      description: '',
   })),
   defaultReasoningEffort: 'medium',
}));

const threads = new Map();
const answers = new Map();
let nextRequest = 1;
let cwd = process.cwd();

// A request to Flowie, answered later through its id. VI: Yêu cầu gửi Flowie, được trả lời sau qua id.
function ask(method, params) {
   const id = `srv-${nextRequest++}`;
   write({ id, method, params });
   return new Promise((resolve) => answers.set(id, resolve));
}

async function turn(thread, turnId, params) {
   // As Codex 0.180: where nobody says who answers, a turn that may write in its folder approves its own requests, and says so to no one.
   // VI: Như Codex 0.180: khi không ai nói người trả lời là ai, lượt được ghi trong thư mục của nó tự duyệt yêu cầu của mình, và không báo cho ai.
   thread.reviewer = params.approvalsReviewer ?? thread.reviewer;
   const alone = thread.reviewer !== 'user' && params.approvalPolicy === 'on-request' && params.sandboxPolicy?.type === 'workspaceWrite';
   const leave = (method, asked) => (alone ? { decision: 'accept' } : ask(method, asked));
   const text = params.input.map((part) => part.text ?? '').join('\n');
   const last = text.split('\n\n').at(-1);
   const base = { threadId: thread.id, turnId };
   const emit = (method, extra) => write({ method, params: { ...base, ...extra } });
   const say = async (words, delay = 0) => {
      const id = randomUUID();
      emit('item/started', {
         item: { type: 'agentMessage', id, text: '' },
         startedAtMs: Date.now(),
      });
      for (const word of words.split(' ')) {
         if (thread.interrupted) break;
         emit('item/agentMessage/delta', { itemId: id, delta: `${word} ` });
         if (delay) await sleep(delay);
      }
      emit('item/completed', {
         item: { type: 'agentMessage', id, text: thread.interrupted ? '' : words },
         completedAtMs: Date.now(),
      });
   };
   // The count grows with each of the turn's two requests, and is the whole thread's. VI: Bộ đếm tăng theo hai lần gọi của lượt, và là của cả thread.
   const count = (times) => ({ inputTokens: 1000 * times, cachedInputTokens: 800 * times, cacheWriteInputTokens: 0, outputTokens: 100 * times, reasoningOutputTokens: 0, totalTokens: 1100 * times });
   const end = (status = thread.interrupted ? 'interrupted' : 'completed') => {
      for (let request = 0; request < 2; request += 1) {
         thread.requests = (thread.requests ?? 7) + 1;
         write({ method: 'thread/tokenUsage/updated', params: { threadId: thread.id, turnId, tokenUsage: { total: count(thread.requests), last: count(1), modelContextWindow: null } } });
      }
      write({
         method: 'turn/completed',
         params: {
            threadId: thread.id,
            turn: { id: turnId, status, error: null, durationMs: 1200, items: [] },
         },
      });
   };

   emit('turn/started', { turn: { id: turnId, status: 'inProgress', items: [] } });
   const model = params.model ?? params.collaborationMode?.settings?.model ?? 'gpt-fake';
   const collab = params.collaborationMode?.mode ?? 'none';

   // A step of a job that works until its turn is stopped, and is done in the next one (DTD-2430). VI: Bước của một việc làm tới khi lượt bị dừng, và xong ở lượt kế (DTD-2430).
   if (/Work until you are stopped/.test(text)) {
      if (!/so your turn was stopped/.test(text)) {
         while (!thread.interrupted) await sleep(50);
         return end();
      }
      execFileSync('node', [process.env.FLOWIE_CLI, 'worker', 'done', '--summary', 'Went on with less.'], { encoding: 'utf8', env: process.env });
      await say('Done.');
      return end();
   }

   // A dispatched worker reports done with the real `flowie` CLI. VI: Worker được giao việc báo xong bằng CLI `flowie` thật.
   if (/You are a dispatched worker/.test(text) && !/hold for approval/.test(text)) {
      // It works for a moment, as a real one does: the window lists the worktrees before it opens the worker's tab. VI: Nó làm việc một lúc như worker thật: cửa sổ đọc danh sách worktree rồi mới mở tab của worker.
      if (/Do the SQL part/.test(text)) await sleep(1500);
      const out = execFileSync(
         'node',
         [process.env.FLOWIE_CLI, 'worker', 'done', '--summary', 'SQL part done.'],
         {
            encoding: 'utf8',
            env: process.env,
         }
      );
      await say(`Worker finished. ${out.trim()}`);
      return end();
   }

   // Calls the one tool of a session that may only read, and says what came back. VI: Gọi công cụ duy nhất của phiên chỉ được đọc, và nói lại kết quả.
   const read = /^only read (.+)$/.exec(last);
   if (read) {
      const { contentItems, success } = await ask('item/tool/call', { ...base, callId: 'read-1', namespace: null, tool: 'read_only_command', arguments: { command: read[1].split(' ') } });
      await say(`${success} ${contentItems[0].text}`);
      return end();
   }

   if (/\brun\b/.test(last)) {
      const item = {
         type: 'commandExecution',
         id: 'cmd-1',
         command: 'npm test',
         cwd,
         status: 'inProgress',
         aggregatedOutput: null,
         exitCode: null,
      };
      emit('item/started', { item, startedAtMs: Date.now() });
      const { decision } = await leave('item/commandExecution/requestApproval', {
         ...base,
         itemId: 'cmd-1',
         command: 'npm test',
         cwd,
         reason: 'Runs the test suite',
      });
      log({ approval: 'command', decision });
      if (decision === 'accept' || decision === 'acceptForSession') {
         emit('item/commandExecution/outputDelta', { itemId: 'cmd-1', delta: '1 passing\n' });
         emit('item/completed', {
            item: { ...item, status: 'completed', aggregatedOutput: '1 passing\n', exitCode: 0 },
         });
         await say('Tests passed.');
      } else {
         emit('item/completed', { item: { ...item, status: 'declined' } });
         if (decision === 'cancel') return end('interrupted');
         await say('Not run.');
      }
      return end();
   }

   // A worker told to `hold for approval` asks to write, too. VI: Worker được giao `hold for approval` cũng xin ghi file.
   if (/\bedit\b/.test(last) || /hold for approval/.test(text)) {
      const changes = [
         { path: join(cwd, 'notes.md'), kind: { type: 'add' }, diff: '+notes from codex\n' },
      ];
      const item = { type: 'fileChange', id: 'patch-1', changes, status: 'inProgress' };
      emit('item/started', { item, startedAtMs: Date.now() });
      const { decision } = await leave('item/fileChange/requestApproval', {
         ...base,
         itemId: 'patch-1',
      });
      log({ approval: 'file', decision });
      if (decision === 'accept' || decision === 'acceptForSession') {
         writeFileSync(join(cwd, 'notes.md'), 'notes from codex\n');
         emit('item/completed', { item: { ...item, status: 'completed' } });
         await say('Edited.');
      } else {
         emit('item/completed', { item: { ...item, status: 'declined' } });
         await say('Not edited.');
      }
      return end();
   }

   // Questions for the person (DTD-1762): one with options, one without and one secret, the shape Codex sends.
   // VI: Câu hỏi cho người dùng (DTD-1762): một câu có lựa chọn, một câu không có và một câu bí mật, đúng dạng Codex gửi.
   if (/\bask\b/.test(last)) {
      const question = (id, text, options, isSecret = false) => ({ id, header: id, question: text, isOther: true, isSecret, options });
      const { answers } = await ask('item/tool/requestUserInput', {
         ...base,
         itemId: 'ask-1',
         questions: [
            question('db', 'Which database?', [
               { label: 'Postgres', description: 'Default' },
               { label: 'SQLite', description: 'Small' },
            ]),
            question('when', 'When should it ship?', null),
            question('token', 'Which token?', null, true),
         ],
      });
      log({ userInput: answers });
      await say(`Got ${Object.keys(answers).length} answers.`);
      return end();
   }

   if (/\bplan\b/.test(last) && collab === 'plan') {
      emit('turn/plan/updated', {
         explanation: null,
         plan: [
            { step: 'Read the code', status: 'completed' },
            { step: 'Fix the bug', status: 'pending' },
         ],
      });
      const plan = '1. Read the code\n2. Fix the bug';
      emit('item/started', { item: { type: 'plan', id: 'plan-1', text: '' } });
      emit('item/plan/delta', { itemId: 'plan-1', delta: plan });
      emit('item/completed', { item: { type: 'plan', id: 'plan-1', text: plan } });
      return end();
   }

   if (/\bslow\b/.test(last)) {
      const words = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ');
      await say(words, 150);
      if (!thread.interrupted) for (const joined of thread.joined.splice(0)) await say(`Joined: ${joined}`);
      return end();
   }

   const carried = text.includes('[Conversation context carried over') ? ' | carried' : '';
   const knew = text.includes('Echo: hello claude') ? ' | knew claude' : '';
   await say(
      `Echo: ${last} | model ${model} | mode ${params.approvalPolicy}/${params.sandboxPolicy?.type} | collab ${collab} | effort ${params.effort ?? 'none'} | ${thread.resumed ? 'resumed' : 'new'} ${thread.id}${carried}${knew}`
   );
   return end();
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
         return reply({ userAgent: 'fake-codex/0.0.0', platformFamily: process.platform });
      case 'initialized':
         return;
      case 'model/list':
         return reply({ data: MODELS, nextCursor: null });
      // The person's config.toml, and a project's own on top of it, which only its threads run.
      // VI: config.toml của người dùng, và của riêng dự án đè lên, thứ chỉ thread của dự án đó chạy.
      case 'config/read':
         return reply({ config: { model: process.env.FAKE_CODEX_MODEL ?? null }, origins: {} });
      case 'account/rateLimits/read': {
         // 21% of the 5 hours, resetting in 2h 48m; 59% of the week, resetting in 4d 6h.
         // VI: 21% của 5 giờ, làm mới sau 2h 48m; 59% của tuần, làm mới sau 4d 6h.
         const now = Date.now() / 1000;
         const rateLimits = {
            limitId: 'codex',
            primary: {
               usedPercent: 21,
               windowDurationMins: 300,
               resetsAt: Math.round(now + 168.4 * 60),
            },
            secondary: {
               usedPercent: 59,
               windowDurationMins: 10080,
               resetsAt: Math.round(now + 6120.4 * 60),
            },
            planType: 'pro',
         };
         return reply({ rateLimits, rateLimitsByLimitId: { codex: rateLimits } });
      }
      case 'thread/start':
      case 'thread/resume': {
         cwd = params.cwd ?? cwd;
         const thread = {
            id: method === 'thread/resume' ? params.threadId : randomUUID(),
            reviewer: params.approvalsReviewer,
            resumed: method === 'thread/resume',
         };
         threads.set(thread.id, thread);
         // As Codex from 0.179: it says that the session is isolated. An older one says nothing. VI: Như Codex từ 0.179: nó nói phiên có cô lập. Bản cũ hơn không nói gì.
         return reply({ ...(params.isolatedDynamicTools && !process.env.FAKE_CODEX_OLD && { isolatedDynamicTools: true }), thread: { id: thread.id }, model: params.model ?? process.env.FAKE_CODEX_PROJECT_MODEL ?? process.env.FAKE_CODEX_MODEL ?? 'gpt-fake', cwd });
      }
      case 'turn/start': {
         const thread = threads.get(params.threadId);
         if (!thread) return write({ id, error: { code: -32600, message: 'no such thread' } });
         thread.interrupted = false;
         // What the turn was given, images by path. VI: Những gì lượt nhận được, ảnh theo đường dẫn.
         log({ input: (params.input ?? []).map((item) => (item.type === 'localImage' ? { type: item.type, path: item.path } : { type: item.type })) });
         const turnId = randomUUID();
         reply({ turn: { id: turnId, status: 'inProgress', items: [] } });
         thread.turnId = turnId;
         thread.joined = [];
         void turn(thread, turnId, params).finally(() => (thread.turnId = undefined));
         return;
      }
      // A message for the turn that runs, refused for any other. VI: Tin cho lượt đang chạy, từ chối nếu là lượt khác.
      case 'turn/steer': {
         const thread = threads.get(params.threadId);
         if (!thread?.turnId || thread.turnId !== params.expectedTurnId) return write({ id, error: { code: -32600, message: 'no active turn to steer' } });
         thread.joined.push(params.input.map((part) => part.text ?? '').join('\n'));
         return reply({ turnId: thread.turnId });
      }
      case 'turn/interrupt': {
         const thread = threads.get(params.threadId);
         if (thread) thread.interrupted = true;
         return reply({});
      }
      default:
         return write({ id, error: { code: -32601, message: `unknown method ${method}` } });
   }
});

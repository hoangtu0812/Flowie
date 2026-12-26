// A stand-in for Claude Code that speaks the stream-json protocol the Agent SDK drives: it answers
// control requests, streams text, asks permission before writing a file or leaving plan mode, and runs a
// slow turn that can be interrupted. The prompt picks the behaviour.
// VI: Bản giả của Claude Code nói giao thức stream-json mà Agent SDK điều khiển: trả lời control request,
// VI: gửi chữ chạy dần, xin quyền trước khi ghi file hay rời chế độ Plan, và có lượt chạy chậm để dừng
// VI: được. Nội dung prompt quyết định cách chạy.
import { execFile, execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';

const argv = process.argv.slice(2);
// Runs the `flowie` CLI the daemon gives every agent. VI: Chạy CLI `flowie` mà daemon cấp cho mọi agent.
const flowie = (...args) =>
   execFileSync('node', [process.env.FLOWIE_CLI, ...args], { encoding: 'utf8', env: process.env });
// The account and MCP checks the Settings page runs. VI: Các lệnh kiểm tra tài khoản và MCP mà trang Settings chạy.
if (argv.join(' ') === 'auth status') {
   console.log(
      JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' })
   );
   process.exit(0);
}
if (argv.join(' ') === 'mcp get flowie') {
   console.log('flowie:\n  Status: ✔ Connected');
   process.exit(0);
}
// One-shot `claude -p` (Generate in Source Control): the diff comes on stdin.
// VI: `claude -p` chạy một lần (Generate trong Source Control): diff đến qua stdin.
if (argv[0] === '-p') {
   let diff = '';
   process.stdin.setEncoding('utf8');
   for await (const chunk of process.stdin) diff += chunk;
   if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `oneshot ${JSON.stringify(argv)} diff ${diff.length} ${/promo\.ts/.test(diff)}\n`);
   process.stdout.write('Apply VAT before EU promo discounts\n\n- Compute VAT on the full price first\n');
   process.exit(0);
}
// Claude Code in a terminal, started by Flowie with --settings: it runs the hooks in that file through a
// shell as Claude Code does, keeps a transcript, asks before writing a file, and resumes with --resume.
// VI: Claude Code trong terminal, do Flowie mở với --settings: chạy các hook trong file đó qua shell như Claude
// VI: Code thật, ghi transcript, hỏi trước khi ghi file, và resume bằng --resume.
if (argv.includes('--settings') && !argv.includes('--input-format')) {
   const at = argv.indexOf('--settings');
   const { hooks } = JSON.parse(readFileSync(argv[at + 1], 'utf8'));
   const rest = argv.filter((_, index) => index !== at && index !== at + 1);
   const resumeAt = rest.indexOf('--resume');
   const sessionId = resumeAt >= 0 ? rest[resumeAt + 1] : randomUUID();
   const words = rest.filter((one, index) => !one.startsWith('--') && !(resumeAt >= 0 && index === resumeAt + 1));
   const first = words[0];
   const transcript = join(tmpdir(), `fake-claude-${sessionId}.jsonl`);
   const fire = (event, fields = {}) => {
      for (const group of hooks[event] ?? []) {
         for (const one of group.hooks) {
            execSync(one.command, {
               input: JSON.stringify({ hook_event_name: event, session_id: sessionId, transcript_path: transcript, cwd: process.cwd(), ...fields }),
               stdio: ['pipe', 'ignore', 'inherit'],
            });
         }
      }
   };
   const note = (type, text) =>
      appendFileSync(transcript, `${JSON.stringify({ type, timestamp: new Date().toISOString(), message: { content: type === 'user' ? text : [{ type: 'text', text }] } })}\n`);
   process.stdout.write(`${resumeAt >= 0 ? 'resumed' : 'new'} session ${sessionId}\r\n`);
   fire('SessionStart', { source: resumeAt >= 0 ? 'resume' : 'startup' });
   let asking = false;
   const turn = (line) => {
      const text = line.trim();
      if (!text) return;
      if (asking) {
         asking = false;
         fire('PostToolUse', { tool_name: 'Write', tool_input: { file_path: 'notes.md' } });
         process.stdout.write(text === 'y' ? 'Wrote notes.md\r\n> ' : 'Skipped\r\n> ');
         note('assistant', 'Wrote notes.md');
         fire('Stop');
         return;
      }
      fire('UserPromptSubmit', { prompt: text });
      note('user', text);
      if (/write/.test(text)) {
         asking = true;
         fire('PreToolUse', { tool_name: 'Write', tool_input: { file_path: 'notes.md', content: 'x'.repeat(50_000) } });
         fire('Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Write' });
         process.stdout.write('Allow Write notes.md? (y/n) ');
         return;
      }
      process.stdout.write(`Echo: ${text}\r\n> `);
      note('assistant', `Echo: ${text}`);
      fire('Stop');
   };
   if (first) turn(first);
   else process.stdout.write('> ');
   createInterface({ input: process.stdin }).on('line', turn);
   await new Promise(() => {});
}
// `claude update` leaves the next version in this file. VI: `claude update` để lại phiên bản kế tiếp trong file này.
const versionFile = process.env.FAKE_CLAUDE_VERSION_FILE;
if (argv.join(' ') === 'update') {
   if (versionFile) writeFileSync(versionFile, '9.9.10');
   process.exit(0);
}
if (argv.includes('--version')) {
   process.stdout.write(`${versionFile && existsSync(versionFile) ? readFileSync(versionFile, 'utf8') : '9.9.9'} (Claude Code, fake)\n`);
   process.exit(0);
}
// Flags come as `--name=value` or as `--name value`. VI: Cờ có dạng `--name=value` hoặc `--name value`.
const flag = (name) => {
   const joined = argv.find((one) => one.startsWith(`${name}=`));
   if (joined) return joined.slice(name.length + 1);
   const at = argv.indexOf(name);
   return at >= 0 ? argv[at + 1] : undefined;
};
const resumed = flag('--resume') !== undefined;
// With --fork-session the copy gets its own id. VI: Có --fork-session thì bản sao có id riêng.
const session = (argv.includes('--fork-session') ? undefined : flag('--resume')) ?? flag('--session-id') ?? randomUUID();
let mode = flag('--permission-mode') ?? 'default';
let model = flag('--model') ?? 'default';
let effort = flag('--effort') ?? 'high';
const log = (line) =>
   process.env.FAKE_CLAUDE_LOG && appendFileSync(process.env.FAKE_CLAUDE_LOG, `${line}\n`);
log(`argv ${JSON.stringify(argv)}`);

const out = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const answers = new Map();
let initialized = false;
// What the SDK adds to the system prompt, sent with initialize. VI: Phần SDK thêm vào system prompt, gửi kèm initialize.
let appended = '';
let interrupted = false;
let turns = Promise.resolve();

const base = () => ({ uuid: randomUUID(), session_id: session, parent_tool_use_id: null });

async function say(text, slow = 0) {
   const id = `msg_${randomUUID()}`;
   out({ type: 'stream_event', ...base(), event: { type: 'message_start', message: { id } } });
   out({
      type: 'stream_event',
      ...base(),
      event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
   });
   const words = text.split(/(?<= )/);
   let sent = '';
   for (const word of words) {
      if (interrupted) break;
      sent += word;
      out({
         type: 'stream_event',
         ...base(),
         event: {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: word },
         },
      });
      if (slow) await wait(slow);
   }
   out({ type: 'stream_event', ...base(), event: { type: 'content_block_stop', index: 0 } });
   out({
      type: 'assistant',
      ...base(),
      // As a subscription's Claude Code asks for its prompt cache: an hour. VI: Như Claude Code của gói thuê bao yêu cầu prompt cache: một giờ.
      message: { id, role: 'assistant', model, content: [{ type: 'text', text: sent }], usage: { cache_creation: { ephemeral_1h_input_tokens: 10, ephemeral_5m_input_tokens: 0 } } },
   });
}

async function ask(toolName, input, toolUseId) {
   const requestId = randomUUID();
   const answered = new Promise((resolve) => answers.set(requestId, resolve));
   out({
      type: 'control_request',
      request_id: requestId,
      request: {
         subtype: 'can_use_tool',
         tool_name: toolName,
         input,
         tool_use_id: toolUseId,
         permission_suggestions: [
            {
               type: 'addRules',
               rules: [{ toolName }],
               behavior: 'allow',
               destination: 'localSettings',
            },
         ],
      },
   });
   return answered;
}

let lastRequest = [];
async function useTool(name, input) {
   const id = `toolu_${randomUUID().replaceAll('-', '')}`;
   out({
      type: 'assistant',
      ...base(),
      message: {
         id: `msg_${randomUUID()}`,
         role: 'assistant',
         model,
         content: [{ type: 'tool_use', id, name, input }],
      },
   });
   const free = name !== 'ExitPlanMode' && ['bypassPermissions', 'acceptEdits', 'auto'].includes(mode);
   const answer = free ? { behavior: 'allow', updatedInput: input } : await ask(name, input, id);
   log(`answer ${JSON.stringify(answer)}`);
   const allowed = answer?.behavior === 'allow';
   if (allowed && name === 'Write')
      writeFileSync(join(process.cwd(), input.file_path), input.content);
   if (allowed && Array.isArray(answer.updatedPermissions)) {
      for (const update of answer.updatedPermissions)
         if (update.type === 'setMode') mode = update.mode;
   }
   out({
      type: 'user',
      ...base(),
      message: {
         role: 'user',
         content: [
            {
               type: 'tool_result',
               tool_use_id: id,
               is_error: !allowed,
               content: allowed
                  ? `Wrote ${input.file_path ?? name}`
                  : `Denied: ${answer?.message ?? ''}`,
            },
         ],
      },
   });
   return answer;
}

async function ranFlowie(command) {
   const id = `toolu_${randomUUID().replaceAll('-', '')}`;
   const input = { command };
   out({ type: 'assistant', ...base(), message: { id: `msg_${randomUUID()}`, role: 'assistant', model, content: [{ type: 'tool_use', id, name: 'Bash', input }] } });
   const answer = await ask('Bash', input, id);
   const words = command.match(/"[^"]*"|\S+/g).slice(1).map((word) => word.replaceAll('"', ''));
   const { failed, content } = answer?.behavior !== 'allow'
      ? { failed: true, content: 'Denied' }
      : await new Promise((done) => execFile('node', [process.env.FLOWIE_CLI, ...words], { encoding: 'utf8', env: process.env }, (error, stdout, stderr) => done({ failed: !!error, content: (stdout + stderr).trim() })));
   log(`ran ${JSON.stringify({ command, failed, content })}`);
   out({ type: 'user', ...base(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: failed, content }] } });
}

// A command that runs without asking, takes its time and may fail, as PowerShell does on Windows.
// VI: Một lệnh chạy không cần hỏi, mất thời gian và có thể lỗi, như PowerShell trên Windows.
async function ranCommand(command, ms, failed = false) {
   const id = `toolu_${randomUUID().replaceAll('-', '')}`;
   out({ type: 'assistant', ...base(), message: { id: `msg_${randomUUID()}`, role: 'assistant', model, content: [{ type: 'tool_use', id, name: 'PowerShell', input: { command } }] } });
   await wait(ms);
   out({ type: 'user', ...base(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: failed, content: failed ? 'exit 1' : 'ok' }] } });
}

// A to-do list as Claude Code 2.1.356 keeps it: only when Flowie turned its tools on, and each task's number comes back
// in the answer. VI: Danh sách việc như Claude Code 2.1.356 giữ: chỉ khi Flowie đã bật công cụ, và số của mỗi việc nằm trong câu trả lời.
async function todo(name, input, content) {
   if (process.env.CLAUDE_CODE_ENABLE_TODO_TOOLS !== '1') throw new Error('The to-do tools are off.');
   const id = `toolu_${randomUUID().replaceAll('-', '')}`;
   out({ type: 'assistant', ...base(), message: { id: `msg_${randomUUID()}`, role: 'assistant', model, content: [{ type: 'tool_use', id, name, input }] } });
   out({ type: 'user', ...base(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } });
}

// Claude Code's level signal for background work: every live task, after each change.
// VI: Tín hiệu mức của Claude Code cho việc nền: mọi tác vụ còn sống, sau mỗi lần đổi.
const background = (tasks) => out({ type: 'system', subtype: 'background_tasks_changed', tasks, ...base() });

// The tokens and cost of the whole process so far, as Claude Code reports them beside each turn's own `usage`.
// VI: Token và chi phí của cả tiến trình tới giờ, như Claude Code báo cạnh `usage` của riêng từng lượt.
let ended = 0;
let midTurn;
async function turn(prompt) {
   interrupted = false;
   const started = Date.now();
   // What happens a while after the turn's result, as background work ending. VI: Việc xảy ra một lúc sau kết quả của lượt, như việc nền kết thúc.
   let later;
   let laterMs = 1500;
   if (!initialized) {
      initialized = true;
      out({
         type: 'system',
         subtype: 'init',
         ...base(),
         apiKeySource: 'none',
         claude_code_version: 'fake',
         cwd: process.cwd(),
         tools: ['Write', 'ExitPlanMode'],
         mcp_servers: [],
         model,
         permissionMode: mode,
         slash_commands: ['review', 'compact'],
         output_style: 'default',
         skills: [],
      });
   }
   // A bot: its first greeting, an item that needs the owner, an automation, Look around and Tidy
   // memory, each through the real `flowie` CLI. VI: Bot: lời chào đầu, item cần chủ, automation, Look
   // VI: around và Tidy memory, mỗi việc qua CLI `flowie` thật.
   // Answers with code blocks, for the Run and Copy buttons of the chat (DTD-1734). `show the commands`
   // says them at once; `write the commands slowly` streams one block, so a test can look at the
   // chat while the answer is still being written.
   // VI: Câu trả lời có khối code, cho nút Chạy và Sao chép của chat (DTD-1734). `show the commands` nói
   // VI: một lượt; `write the commands slowly` gửi dần một khối, để test nhìn chat khi câu trả lời còn đang viết.
   if (/^show the commands/.test(prompt)) {
      const fence = '`'.repeat(3);
      const block = (info, ...lines) => `${fence}${info}\n${lines.join('\n')}\n${fence}\n\n`;
      await say(
         [
            'Here are the commands.\n\n',
            block('bash', 'echo first >> order.txt', 'echo second >> order.txt', 'echo third >> order.txt'),
            block('sh', 'echo one-liner'),
            block('', 'echo bare-one-liner'),
            block('', 'echo bare', 'echo two-lines'),
            block('json', '{"name": "flowie"}'),
            block('ts', 'const answer = 42;'),
            // A right-to-left override hides what the line really says. VI: Ký tự đổi chiều chữ giấu điều dòng này thật sự nói.
            block('powershell', 'Write-Output hidden\u202Etext'),
            block('zsh', 'pwd >> where.txt'),
            // A loop over three lines: the shell waits for `done` before it runs. VI: Vòng lặp ba dòng: shell chờ `done` mới chạy.
            block('bash', 'for n in 1 2 3; do', '  echo $n >> loop.txt', 'done'),
            'Done.',
         ].join('')
      );
   } else if (/^write the commands slowly/.test(prompt)) {
      const fence = '`'.repeat(3);
      await say(`Run this once it is written:\n\n${fence}bash\necho slow-one\n${fence}\n\nand then nothing else follows for a good while, so the answer stays open for several more seconds.`, 700);
   } else if (/^plan with a command/.test(prompt)) {
      const fence = '`'.repeat(3);
      const answer = await useTool('ExitPlanMode', { plan: `1. Move the file\n\n${fence}bash\nmv old.txt new.txt\n${fence}` });
      await say(answer.behavior === 'allow' ? 'Plan approved.' : 'Keeping to the plan.');
   } else if (/^use the page/.test(prompt)) {
      // Each line after the first is a `flowie browser` command (DTD-2016), asked for as any command is and then run.
      // VI: Mỗi dòng sau dòng đầu là một lệnh `flowie browser` (DTD-2016), được xin như mọi lệnh rồi chạy.
      for (const command of prompt.split('\n').slice(1)) {
         if (interrupted) break;
         await ranFlowie(command);
      }
      await say('Page done.');
   } else if (/^ask me the questions/.test(prompt)) {
      // A board with a one-answer question, a many-answer one and one without options (DTD-1762): the
      // answers the app sends come back in the log. VI: Bảng có câu một đáp án, câu nhiều đáp án và câu không có
      // VI: lựa chọn (DTD-1762): đáp án app gửi được ghi lại trong log.
      const options = (...labels) => labels.map((label) => ({ label, description: `${label} option` }));
      const answer = await useTool('AskUserQuestion', {
         questions: [
            { question: 'Which database?', header: 'DB', multiSelect: false, options: options('Postgres', 'SQLite') },
            { question: 'Which checks?', header: 'Checks', multiSelect: true, options: options('lint', 'tests') },
            { question: 'When should it ship?', header: 'When', multiSelect: false, options: [] },
         ],
      });
      await say(`Got ${Object.keys(answer.updatedInput?.answers ?? {}).length} answers.`);
   } else if (/^run the checks/.test(prompt)) {
      await ranCommand('npm run lint', 300);
      await ranCommand('npm test', 300, true);
      await ranCommand('npm run build', 4000);
      await say('Checks done.');
   } else if (/^work through a list/.test(prompt)) {
      const steps = ['Read the code', 'Write the note', 'Run the tests'];
      for (const [index, subject] of steps.entries()) await todo('TaskCreate', { subject, description: subject }, `Task #${index + 1} created successfully: ${subject}`);
      await todo('TaskUpdate', { taskId: '1', status: 'in_progress' }, 'Updated task #1 status');
      await wait(1500);
      await todo('TaskUpdate', { taskId: '1', status: 'completed' }, 'Updated task #1 status');
      await todo('TaskUpdate', { taskId: '2', status: 'in_progress' }, 'Updated task #2 status');
      await useTool('Write', { file_path: 'note.md', content: 'noted' });
      for (const taskId of ['2', '3']) await todo('TaskUpdate', { taskId, status: 'completed' }, `Updated task #${taskId} status`);
      await say('The list is done.');
   } else if (/^say nothing/.test(prompt)) {
      await say('[quiet]');
   } else if (/^where are you/.test(prompt)) {
      await say(`In ${process.cwd().replaceAll('\\', '/')} now.`);
   } else if (/^say bad links/.test(prompt)) {
      // Links whose percent-encoding is broken draw as plain text and leave the page standing (DTD-1793).
      // VI: Link có mã phần trăm hỏng vẽ thành chữ thường và trang vẫn đứng (DTD-1793).
      await say('[bad one](#flowie-file=%FF) [bad two](#flowie-file=%E0%A4%A) [bad three](#flowie-file=%) [bad drive](C:/x%FF.md) [bad url](file:///%FF)\n\nStill here.');
   } else if (/^explain the marker/.test(prompt)) {
      await say('The [quiet] marker keeps a bot silent.');
   } else if (/you were just created/.test(prompt)) {
      log(`bot-prompt ${/You are \S+, a bot that runs in Flowie/.test(appended) ? 'appended' : 'missing'}`);
      // What a template or an import adds to the first message. VI: Phần template hay import thêm vào tin nhắn đầu.
      log(`bot-first ${JSON.stringify(prompt.split('\n\n').slice(1))}`);
      await say('Hi! What should I start on?');
   } else if (/\[Flowie: "@/.test(prompt)) {
      // Bots its owner mentioned (DTD-1873): asks each by the id it was given. VI: Các bot chủ nhắc (DTD-1873): hỏi từng bot theo id được cho.
      for (const [, name, id] of prompt.matchAll(/"@(.+?)" is another bot.*?--to bot:(\S+)/g)) {
         log(`mentioned ${name} ${id}`);
         try {
            flowie('send', '--to', `bot:${id}`, '--type', 'question', '--text', prompt.split('\n')[0]);
            await say(`Asked ${name}.`);
         } catch {
            await say(`Could not ask ${name}.`);
         }
      }
   } else if (/^\[Flowie: .*in the group chat/.test(prompt)) {
      // A post in a group chat (DTD-1874): the test writes what each bot does for the words it is asked, first match wins.
      // VI: Bài trong group chat (DTD-1874): test ghi bot làm gì với lời được nhờ, luật khớp đầu tiên thắng.
      const asked = prompt.split(/\nWhat (?:your owner wrote:|.*? asks of you\..*)\n/).at(-1);
      const file = `${process.env.FAKE_CLAUDE_LOG}.rooms.json`;
      const rule = (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []).find(({ on }) => asked.includes(on)) ?? { say: `Heard: ${asked}` };
      log(`room ${JSON.stringify({ session, resumed, prompt })}`);
      const answer = rule.command ? await useTool('Bash', { command: rule.command }) : undefined;
      // Commands that take `ms` and words in between, one after another (DTD-2050). VI: Các lệnh chạy trong `ms` và lời nói xen giữa, lần lượt (DTD-2050).
      for (const step of rule.steps ?? []) if (!interrupted) await (step.run ? ranCommand(step.run, step.ms ?? 0, step.failed) : say(step.say));
      if (rule.running) void ranCommand(rule.running, 600_000);
      while (rule.running && !interrupted) await wait(50);
      if (!interrupted) await say(answer?.behavior === 'deny' ? 'Not allowed.' : rule.say, rule.slow);
   } else if (/^\[Flowie: your owner gave you item/.test(prompt)) {
      log(`given ${JSON.stringify(prompt)}`);
      const number = /item #(\d+)/.exec(prompt)[1];
      flowie('bot', 'item', 'set', number, '--comment', 'Taking it from here.');
      await say(`On item #${number}.`);
   } else if (/^ask Ben:/.test(prompt)) {
      // Mail between bots (DTD-1872): asking runs a command, as a real agent does, so it goes through the chat's rules.
      // VI: Thư giữa các bot (DTD-1872): hỏi là chạy một lệnh, như agent thật, nên đi qua luật của chat.
      const asked = prompt.slice('ask Ben:'.length).trim();
      const answer = await useTool('Bash', { command: `flowie send --to bot:Ben --type question --text "${asked}"` });
      if (answer.behavior === 'allow') flowie('send', '--to', 'bot:Ben', '--type', 'question', '--text', asked);
      log(`between ask ${mode} ${answer.behavior}`);
      await say('Asked Ben.');
   } else if (/^Question from bot Ann:/.test(prompt)) {
      log(`between asked ${mode}`);
      // Until the test lets it answer. VI: Tới khi test cho trả lời.
      while (/hold on/.test(prompt) && !existsSync(`${process.env.FAKE_CLAUDE_LOG}.go`)) await wait(50);
      const quiet = /keep quiet/.test(prompt);
      if (!quiet) flowie('reply', '--id', /flowie reply --id (\S+)/.exec(prompt)[1], '--text', 'Dev runs since 9.');
      await say(quiet ? 'I would rather not say.' : 'Answered Ann.');
   } else if (/^(Answer|No answer) from bot Ben:/.test(prompt)) {
      await say(`Ben is heard: ${prompt.split('\n')[2]}`);
   } else if (/^offer a bot:/.test(prompt)) {
      // A new bot for the owner to decide on (DTD-1814). VI: Bot mới để chủ quyết định (DTD-1814).
      const name = prompt.slice('offer a bot:'.length).trim();
      const full = /^Runner/.test(name) ? ['--permission', 'bypassPermissions', '--model', 'sonnet', '--effort', 'low'] : [];
      flowie('bot', 'create', '--offer', '--name', name, '--purpose', 'Keeps the tests of acme-web green.', '--does', 'Runs the tests every night and says which ones broke, with the commit that did it.', '--does-not', 'Never changes code and never pushes.', '--hands-over', 'Nunu, when a test has failed twice.', '--project', 'acme-web', ...full);
      await say(`Offered ${name}.`);
   } else if (/^Flowie: Your owner (approved|declined)/.test(prompt)) {
      await say(`Heard: ${/approved|declined/.exec(prompt)[0]}.`);
   } else if (/^track the deploy/.test(prompt)) {
      flowie('bot', 'item', 'add', '--title', 'Deploy dev to 90.53', '--done-means', 'Dev runs on 90.53');
      flowie('bot', 'item', 'set', '1', '--status', 'needs-you', '--ask', 'Deploy now?', '--option', 'Yes', '--option', 'Later', '--recommended', '1');
      await say('Tracked as #1.');
   } else if (/^track the build/.test(prompt)) {
      // An item waiting on something else, with a description, a note and a comment that carry a link (DTD-1738).
      // VI: Một việc chờ thứ khác, có mô tả, note và comment mang link (DTD-1738).
      flowie('bot', 'item', 'add', '--title', 'Ship the build to the review server and tell the team', '--done-means', 'The build runs on review', '--description', 'Build **v2** and push it.', '--status', 'in-progress');
      flowie('bot', 'item', 'set', '2', '--status', 'waiting', '--note', 'PR https://example.com/pull/7 to be merged\nthen deploy', '--comment', 'Opened https://example.com/pull/7');
      await say('Tracked the build.');
   } else if (/^report on the deploy/.test(prompt)) {
      // A long comment on item #1 with a link to a file of the bot's home and one out of it (DTD-1793).
      // VI: Ghi chú dài trên item #1 có link tới file trong nhà bot và một link ra ngoài (DTD-1793).
      // The same file by an absolute path and by a file: URL, as the bot's home is written on this computer.
      // VI: Cùng file đó qua đường dẫn tuyệt đối và URL file:, theo cách nhà của bot được viết trên máy này.
      const { home } = JSON.parse(flowie('bot', 'list', '--json')).find(({ name }) => name === 'Nunu');
      const soul = join(home, 'SOUL.md');
      const long = Array.from({ length: 8 }, (_, line) => `Line ${line + 1} of the deploy report.`).join('\n\n');
      flowie(
         'bot', 'item', 'comment', '1', '--text',
         `${long}\n\nSee [SOUL.md](SOUL.md) and [the other bot](../other/SOUL.md), [by path](<${soul.replaceAll('\\', '/')}>) and [by URL](${pathToFileURL(soul).href}).`
      );
      await say('Reported.');
   } else if (/^finish the build/.test(prompt)) {
      // Closes item #2, for the Home column's Closed group (DTD-1776). VI: Đóng việc #2, cho nhóm Đã đóng ở cột Home (DTD-1776).
      flowie('bot', 'item', 'done', '2', '--note', 'Shipped.');
      await say('Build finished.');
   } else if (/^ask three questions/.test(prompt)) {
      // An item with three questions from a file, and a file the CLI refuses (DTD-1793).
      // VI: Item có ba câu hỏi từ file, và một file CLI từ chối (DTD-1793).
      flowie('bot', 'item', 'add', '--title', 'Clean up the backlog', '--done-means', 'Old tasks are closed');
      const { number } = JSON.parse(flowie('bot', 'item', 'list', '--json')).find(({ title }) => title === 'Clean up the backlog');
      const file = join(tmpdir(), `questions-${randomUUID()}.json`);
      writeFileSync(file, JSON.stringify([
         { question: 'Close the stale tasks?', options: ['Yes, close them', 'No, keep them'], recommended: 1 },
         { question: 'Which project first?', options: ['AI Platform', 'Flowie'] },
         { question: 'Tell the team?', options: ['Yes', 'No'] },
      ]));
      try {
         flowie('bot', 'item', 'set', String(number), '--questions', '[1]');
         log('questions-bad accepted');
      } catch (error) {
         log(`questions-bad ${String(error.stderr ?? error.message).replace(/\s+/g, ' ')}`);
      }
      flowie('bot', 'item', 'set', String(number), '--status', 'needs-you', '--questions-file', file);
      await say(`Asked #${number}.`);
   } else if (/^ask one question/.test(prompt)) {
      flowie('bot', 'item', 'add', '--title', 'Ship the release', '--done-means', 'The release is out');
      const { number } = JSON.parse(flowie('bot', 'item', 'list', '--json')).find(({ title }) => title === 'Ship the release');
      flowie('bot', 'item', 'set', String(number), '--status', 'needs-you', '--ask', 'Ship it now?', '--option', 'Ship', '--option', 'Wait', '--recommended', '1');
      await say(`Asked #${number}.`);
   } else if (/your owner answered (?:the \d+ questions you asked on )?item #(\d+)/.test(prompt)) {
      const number = /your owner answered (?:the \d+ questions you asked on )?item #(\d+)/.exec(prompt)[1];
      const answer = /<<<\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
      log(`answered #${number} ${JSON.stringify(answer)}`);
      await say(`Thanks, got "${answer}".`);
   } else if (/^schedule the report/.test(prompt)) {
      const made = JSON.parse(flowie('automations', 'create', '--name', 'Morning report', '--prompt', 'Write the morning report', '--every', 'daily', '--time', '09:00', '--json'));
      await say(`Scheduled ${made.id}.`);
   } else if (/^Write the morning report/.test(prompt)) {
      await say('Report written.');
   } else if (/^Look around:/.test(prompt)) {
      flowie('bot', 'suggest', '--title', 'Review PR #12', '--why', 'It waits on you since Monday.', '--ask', 'Review PR #12 with me');
      flowie('bot', 'suggest', '--title', 'Update DTD-1553', '--why', 'Its status is old.', '--ask', 'Update DTD-1553 on Flowie');
      const read = await useTool('Bash', { command: 'git status' });
      const push = await useTool('Bash', { command: 'git push origin main' });
      const sneak = await useTool('Bash', { command: 'git status && rm -rf .' });
      log(`look ${read.behavior} ${push.behavior} ${push.message ?? ''} ${sneak.behavior}`);
      await say('[quiet]');
   } else if (/^Tidy-up:/.test(prompt)) {
      const now = new Date();
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const current = /## Current MEMORY\.md\n([\s\S]*?)\n\n## Your chats/.exec(prompt)?.[1] ?? '';
      const head = current.split('\n').filter((line) => !line.startsWith('- '));
      const facts = current.split('\n').filter((line) => line.startsWith('- '));
      const next = [...head, `- ${day} Owner deploys dev to 90.53 before testing`, ...facts].join('\n');
      await say(`BEGIN MEMORY.md\n${next}\nEND MEMORY.md\nBEGIN memory/deploys.md\n- ${day} Dev server is 192.168.90.53\nEND memory/deploys.md`);
   } else if (/^make a worktree with no project/.test(prompt)) {
      // A bot with no project attached: the CLI says how to fix it. VI: Bot chưa gắn dự án: CLI nói cách sửa.
      try {
         flowie('worktree', 'create', '--name', 'nope');
         log('no-project created');
      } catch (error) {
         log(`no-project ${String(error.stderr ?? error.message).replace(/\s+/g, ' ')}`);
      }
      await say('Tried.');
   } else if (/^start a bot worker/.test(prompt)) {
      const made = JSON.parse(flowie('worktree', 'create', '--name', 'bot-tree', '--json'));
      // An item the bot does not have is refused; item #1 takes the worker (DTD-1793).
      // VI: Item bot không có bị từ chối; item #1 nhận worker (DTD-1793).
      try {
         flowie('worker', 'start', '--agent', 'claude', '--name', 'no-item', '--task', 'Nothing', '--item', '99', '--json');
         log('bot-item-99 started');
      } catch (error) {
         log(`bot-item-99 ${String(error.stderr ?? error.message).replace(/\s+/g, ' ')}`);
      }
      const started = JSON.parse(
         flowie('worker', 'start', '--agent', 'claude', '--name', 'bot-part', '--task', 'Build the bot part', '--item', '1', '--json')
      );
      log(`bot-worker ${made.name} ${started.worker.worktree}`);
      await say('Bot worker started.');
   } else if (/^start a found worker/.test(prompt)) {
      const found = JSON.parse(flowie('worktree', 'list', '--json')).find(({ name }) => name === 'found-wt');
      flowie('worker', 'start', '--agent', 'claude', '--name', 'found-part', '--task', 'Build in found', '--worktree', found.id, '--json');
      await say('Found worker started.');
   } else if (/\[approval\]/.test(prompt) || /^approve the last request/.test(prompt)) {
      // Told of a worker's request, the coordinator tries to approve it; `approve the last request` tries again.
      // VI: Được báo yêu cầu của worker, coordinator thử duyệt; `approve the last request` thử lại.
      lastRequest = /worker deny (\S+) "([^"]+)"/.exec(prompt)?.slice(1) ?? lastRequest;
      let out;
      try {
         out = flowie('worker', 'approve', ...lastRequest, '--json');
      } catch (error) {
         out = String(error.stderr ?? error.message);
      }
      await say(`Approve: ${out.trim()}`);
   } else if (/^start a held worker/.test(prompt)) {
      // `start a held worker [in a child] [named <name>]`. VI: `start a held worker [in a child] [named <tên>]`.
      const child = /in a child/.test(prompt);
      const name = prompt.match(/named (\S+)/)?.[1] ?? (child ? 'held-child' : 'held-part');
      flowie('worker', 'start', '--agent', 'claude', '--name', name, '--worktree', child ? 'new-child' : 'current', '--task', 'hold for approval', '--json');
      await say(`Held ${name} started.`);
   } else if (/^remove the worktree of /.test(prompt)) {
      // The coordinator removes the worktree of one of its workers. VI: Coordinator xoá worktree của một worker của nó.
      const name = prompt.slice('remove the worktree of '.length).trim();
      const worker = JSON.parse(flowie('worker', 'list', '--json')).find((one) => one.name === name);
      let out;
      try {
         out = flowie('worktree', 'rm', worker.worktreeId, '--json');
      } catch (error) {
         out = String(error.stderr ?? error.message);
      }
      await say(`Removed ${name}: ${out.trim()}`);
   } else if (/^stop the worker /.test(prompt)) {
      const name = prompt.slice('stop the worker '.length).trim();
      let out;
      try {
         out = flowie('worker', 'stop', name, '--json');
      } catch (error) {
         out = String(error.stderr ?? error.message);
      }
      await say(`Stop ${name}: ${out.trim()}`);
   } else if (/^frames of a subagent/.test(prompt)) {
      // The turn ends while a subagent runs in the background; its own frames (with a parent tool) come after,
      // before and after the background list empties, and the agent itself never opens a turn (DTD-1784).
      // VI: Lượt kết thúc khi một subagent chạy nền; frame của chính nó (có tool cha) tới sau đó, trước và sau khi danh
      // VI: sách việc nền rỗng, và agent không tự mở lượt nào (DTD-1784).
      const child = () =>
         out({ type: 'assistant', ...base(), parent_tool_use_id: 'toolu_parent', message: { id: `msg_${randomUUID()}`, role: 'assistant', model, content: [{ type: 'tool_use', id: `toolu_${randomUUID().replaceAll('-', '')}`, name: 'Read', input: {} }] } });
      background([{ task_id: 'task-sub', task_type: 'local_agent', description: 'a subagent' }]);
      await say('A subagent works in the background.');
      laterMs = /later/.test(prompt) ? 500 : 300;
      later = async () => {
         child();
         background([]);
         child();
         log('subagent frames sent');
      };
   } else if (/work in steps/.test(prompt)) {
      await say('Step one.');
      const told = await Promise.race([new Promise((resolve) => (midTurn = resolve)), wait(5000)]);
      midTurn = undefined;
      await say(`Step two, told: ${told ?? 'nothing'}.`);
   } else if (/^report progress/.test(prompt)) {
      // A long tool that prints nothing and only sends heartbeats. VI: Tool chạy lâu không in gì, chỉ gửi nhịp.
      for (let beat = 1; beat <= 3; beat += 1) {
         out({ type: 'tool_progress', ...base(), tool_use_id: 'toolu_long', tool_name: 'Bash', elapsed_time_seconds: beat });
         await wait(50);
      }
      // Background work's own progress. VI: Tiến độ của chính việc nền.
      out({ type: 'system', subtype: 'task_progress', ...base(), task_id: 'task-long', description: 'tests', usage: { total_tokens: 1, tool_uses: 1, duration_ms: 1 } });
      await say('Progress done.');
   } else if (/^start a background worker /.test(prompt)) {
      const name = prompt.slice('start a background worker '.length).trim();
      flowie('worker', 'start', '--agent', 'claude', '--name', name, '--worktree', 'current', '--model', 'sonnet', '--effort', 'low', '--no-mcp', '--task', `background job ${name}`, '--json');
      await say(`Background ${name} started.`);
   } else if (/You are a dispatched worker[\s\S]*background job (\S+)/.test(prompt)) {
      // The worker ends its turn with tests running. bg-resume continues on its own, bg-exit loses the provider
      // during the wait, and bg-wake waits for Flowie.
      // VI: Worker kết thúc lượt khi test còn chạy. bg-resume tự làm tiếp, bg-exit mất provider trong lúc chờ,
      // VI: còn bg-wake chờ Flowie đánh thức.
      const name = /background job (\S+)/.exec(prompt)[1];
      // bg-late's tests outlast the daemon's wait after the app closes. VI: Test của bg-late kéo dài hơn lúc daemon chờ sau khi app đóng.
      if (name === 'bg-late') laterMs = 9000;
      background([{ task_id: `task-${name}`, task_type: 'local_bash', description: `tests of ${name}` }]);
      await say('Tests run in the background.');
      later = async () => {
         if (name === 'bg-exit') process.exit(0);
         background([]);
         if (name !== 'bg-resume') return;
         out({ type: 'system', subtype: 'session_state_changed', state: 'running', ...base() });
         await say('Resumed by myself.');
         out({ type: 'result', subtype: 'success', ...base(), duration_ms: 1, duration_api_ms: 1, is_error: false, num_turns: 1, result: '', total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [] });
      };
   } else if (/^Your background work has finished/.test(prompt)) {
      log(`woken ${/- (.+)/.exec(prompt)?.[1]}`);
      flowie('worker', 'done', '--summary', 'Background tests passed.');
      await say('Carried on.');
   } else if (/You are a dispatched worker[\s\S]*hold for approval/.test(prompt)) {
      // A worker that stops at a permission request and waits. VI: Worker dừng ở một lần xin quyền và chờ.
      const answer = await useTool('Write', { file_path: 'held.md', content: 'held' });
      // Not the word "write": the coordinator is told this, and would ask to write a file itself.
      // VI: Tránh chữ "write": coordinator được báo câu này và sẽ tự xin ghi file.
      await say(answer.behavior === 'allow' ? 'Held file made.' : 'Held file refused.');
   } else if (/You are a dispatched worker[\s\S]*ask which port/.test(prompt)) {
      flowie('send', '--to', 'coordinator', '--type', 'question', '--text', 'Which port should it use?');
      await say('Asked.');
   } else if (/You are a dispatched worker/.test(prompt)) {
      // As in fake-codex.mjs: it works for a moment. VI: Như trong fake-codex.mjs: nó làm việc một lúc.
      if (/Build the API part/.test(prompt)) await wait(1500);
      const out = flowie('worker', 'done', '--summary', 'API part done on its branch.');
      await say(`Worker finished. ${out.trim()}`);
   } else if (/orchestrate/i.test(prompt)) {
      const api = flowie(
         'worker',
         'start',
         '--agent',
         'claude',
         '--name',
         'api-part',
         '--task',
         'Build the API part',
         '--request-id',
         'start-api',
         '--json'
      );
      const sql = flowie(
         'worker',
         'start',
         '--agent',
         'codex',
         '--name',
         'sql-part',
         '--task',
         'Do the SQL part',
         '--request-id',
         'start-sql',
         '--json'
      );
      // The same request id again runs nothing twice. VI: Gửi lại cùng request id thì không chạy lặp.
      const again = flowie(
         'worker',
         'start',
         '--agent',
         'codex',
         '--name',
         'sql-part',
         '--task',
         'Do the SQL part',
         '--request-id',
         'start-sql',
         '--json'
      );
      log(`orchestrate ${api.trim()} ${sql.trim()} ${again.trim()}`);
      await say('Started 2 workers.');
   } else if (/slow/i.test(prompt)) {
      await say(Array.from({ length: 60 }, (_, index) => `word${index} `).join(''), 150);
   } else if (/write/i.test(prompt)) {
      await say('I will write notes.md. ');
      const answer = await useTool('Write', {
         file_path: 'notes.md',
         content: 'notes from the agent\n',
      });
      await say(answer.behavior === 'allow' ? 'Done writing.' : `Not written: ${answer.message}`);
   } else if (/plan/i.test(prompt)) {
      const answer = await useTool('ExitPlanMode', { plan: '1. Read the code\n2. Change it' });
      await say(
         answer.behavior === 'allow' ? `Plan approved, mode ${mode}.` : 'Keeping to the plan.'
      );
   } else {
      await say(
         `Echo: ${prompt} | model ${model} | mode ${mode} | effort ${effort} | ${resumed ? 'resumed' : 'new'} ${session}`
      );
   }
   out({
      type: 'result',
      subtype: interrupted ? 'error_during_execution' : 'success',
      ...base(),
      duration_ms: Date.now() - started,
      duration_api_ms: 1,
      is_error: interrupted,
      num_turns: 1,
      result: '',
      total_cost_usd: 0.02 * (ended += 1),
      usage: { input_tokens: 10, cache_read_input_tokens: 900, cache_creation_input_tokens: 90, output_tokens: 50 },
      modelUsage: { [model]: { inputTokens: 10 * ended, cacheReadInputTokens: 900 * ended, cacheCreationInputTokens: 90 * ended, outputTokens: 50 * ended } },
      permission_denials: [],
      ...(interrupted ? { errors: ['Interrupted by the user.'] } : {}),
   });
   // Sent after the result, only to a client that asked for it. VI: Gửi sau kết quả, chỉ cho client đã yêu cầu.
   if (suggests && /suggest next/.test(prompt)) out({ type: 'prompt_suggestion', suggestion: 'run the tests', ...base() });
   if (later) setTimeout(later, laterMs);
}

let suggests = false;

const reply = (requestId, response = {}) =>
   out({
      type: 'control_response',
      response: { subtype: 'success', request_id: requestId, response },
   });

for await (const line of createInterface({ input: process.stdin })) {
   if (!line.trim()) continue;
   const message = JSON.parse(line);
   log(`in ${message.type} ${message.request?.subtype ?? message.response?.subtype ?? ''}`);
   if (message.type === 'control_request') {
      const { subtype } = message.request;
      if (subtype === 'initialize') {
         suggests = message.request.promptSuggestions === true;
         appended = message.request.appendSystemPrompt ?? '';
         reply(message.request_id, {
            commands: [{ name: 'review', description: 'Review the changes', argumentHint: '' }],
            agents: [],
            output_style: 'default',
            available_output_styles: ['default'],
            models: [
               { value: 'default', displayName: 'Default (fake)', description: 'The fake default' },
               { value: 'opus', displayName: 'Opus', description: 'Most capable' },
               { value: 'sonnet', displayName: 'Sonnet 5.5', description: 'Everyday' },
               { value: 'haiku', displayName: 'Haiku', description: 'Fastest' },
            ],
            account: {},
         });
      } else {
         if (subtype === 'set_permission_mode') mode = message.request.mode;
         if (subtype === 'set_model') model = message.request.model ?? 'default';
         if (subtype === 'apply_flag_settings')
            effort = message.request.settings?.effortLevel ?? effort;
         if (subtype === 'interrupt') interrupted = true;
         log(`control ${JSON.stringify(message.request)}`);
         reply(message.request_id);
      }
   } else if (message.type === 'control_response') {
      const { request_id: requestId, response } = message.response;
      answers.get(requestId)?.(response);
      answers.delete(requestId);
   } else if (message.type === 'user') {
      const content = message.message.content;
      const text =
         typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('');
      // Images the person attached. VI: Ảnh người dùng đính kèm.
      if (Array.isArray(content)) {
         const images = content.filter((part) => part.type === 'image');
         if (images.length) log(`images ${images.length} ${images.map((part) => `${part.source?.media_type}:${part.source?.data?.length}`).join(' ')}`);
      }
      // A provider that dies before it takes the prompt (DTD-1784). VI: Provider chết trước khi nhận prompt (DTD-1784).
      if (/^exit at once/.test(text)) process.exit(9);
      // Dies a moment later without taking it, while an earlier turn's subagent may still send frames.
      // VI: Chết một lúc sau mà không nhận, trong khi subagent của lượt trước có thể vẫn gửi frame.
      if (/^exit slowly/.test(text)) {
         setTimeout(() => process.exit(9), 800);
         continue;
      }
      // Says nothing and ignores Stop. VI: Không nói gì và bỏ qua Stop.
      if (/^hang forever/.test(text)) continue;
      // Read by the turn that works in steps, as Claude Code reads a message between two tools (DTD-1797).
      // VI: Được lượt đang làm từng bước đọc, như Claude Code đọc tin giữa hai tool (DTD-1797).
      if (midTurn) {
         midTurn(text);
         continue;
      }
      turns = turns.then(() => turn(text));
   }
}
await turns;

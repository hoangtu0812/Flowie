// A stand-in for Claude Code that speaks the stream-json protocol the Agent SDK drives: it answers
// control requests, streams text, asks permission before writing a file or leaving plan mode, and runs a
// slow turn that can be interrupted. The prompt picks the behaviour.
// VI: Bản giả của Claude Code nói giao thức stream-json mà Agent SDK điều khiển: trả lời control request,
// VI: gửi chữ chạy dần, xin quyền trước khi ghi file hay rời chế độ Plan, và có lượt chạy chậm để dừng
// VI: được. Nội dung prompt quyết định cách chạy.
import { execFile, execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
   // Asked to build a flow: what the test wrote for it, once that is there. VI: Được nhờ dựng quy trình: trả lời điều test đã viết sẵn, khi nó có mặt.
   if (/^You design a flow for Flowie/.test(diff)) {
      const file = process.env.FAKE_FLOW_ANSWER;
      writeFileSync(`${file}.asked`, JSON.stringify({ argv, cwd: process.cwd(), diff }));
      while (!existsSync(file)) await new Promise((resolve) => setTimeout(resolve, 50));
      process.stdout.write(readFileSync(file, 'utf8'));
      process.exit(0);
   }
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
            const said = execSync(one.command, {
               input: JSON.stringify({ hook_event_name: event, session_id: sessionId, transcript_path: transcript, cwd: process.cwd(), ...fields }),
               stdio: ['pipe', 'pipe', 'inherit'],
               encoding: 'utf8',
            });
            // What a hook prints as a session starts is part of the conversation. VI: Những gì hook in ra lúc phiên bắt đầu là một phần của cuộc trò chuyện.
            if (event === 'SessionStart' && process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `started ${JSON.stringify({ sessionId, said: said.trim(), argv })}\n`);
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
      if (/slow/.test(text)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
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
// Typed by the person in a terminal, with no hooks: it only keeps the record Claude Code keeps of a running session.
// VI: Do người dùng tự gõ trong terminal, không có hook: chỉ giữ bản ghi mà Claude Code giữ cho phiên đang chạy.
if (!argv.length && process.stdin.isTTY && process.env.FLOWIE_HISTORY_HOME) {
   const records = join(process.env.FLOWIE_HISTORY_HOME, '.claude', 'sessions');
   const sessionId = randomUUID();
   mkdirSync(records, { recursive: true });
   writeFileSync(join(records, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId, cwd: process.cwd(), startedAt: Date.now(), kind: 'interactive' }));
   process.stdout.write(`by hand ${sessionId}\r\n`);
   process.stdin.resume();
   await new Promise(() => {});
}
// `claude update` leaves the next version in this file. VI: `claude update` để lại phiên bản kế tiếp trong file này.
const versionFile = process.env.FAKE_CLAUDE_VERSION_FILE;
if (argv.join(' ') === 'update') {
   if (versionFile) writeFileSync(versionFile, '9.9.10');
   process.exit(0);
}
if (argv.includes('--version')) {
   // One mark for each time it was asked. VI: Một dấu cho mỗi lần bị hỏi.
   if (process.env.FAKE_CLAUDE_ASKED) appendFileSync(process.env.FAKE_CLAUDE_ASKED, '.');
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
log(`cwd ${process.cwd().replaceAll('\\', '/')}`);

const out = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const answers = new Map();
let initialized = false;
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
   const { failed, content, ...ended } = answer?.behavior !== 'allow'
      ? { failed: true, content: 'Denied' }
      : await new Promise((done) => execFile('node', [process.env.FLOWIE_CLI, ...words], { encoding: 'utf8', env: process.env }, (error, stdout, stderr) => done({ failed: !!error, content: (stdout + stderr).trim(), ...(error && { code: error.code, signal: error.signal, stderr }) })));
   // How it ended goes to the log only: a command that died without a word is told by its exit code. VI: Lệnh kết thúc ra sao chỉ ghi vào log: lệnh chết mà không in gì thì nhận ra bằng mã thoát.
   log(`ran ${JSON.stringify({ command, failed, content, ...ended })}`);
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

// One step with its result as Claude Code sends it: `about` is what it tells the app beside the words for the model, such as
// the hunks of an edit. `asks` waits for the person first. VI: Một bước cùng kết quả như Claude Code gửi: `about` là phần nó báo cho
// VI: app bên cạnh chữ dành cho model, như các hunk của lần sửa. `asks` thì chờ người dùng trước.
// While FAKE_CLAUDE_HOLD is a file that holds the tool's name, the step goes on: a test looks at it as long as it needs.
// VI: Khi file FAKE_CLAUDE_HOLD ghi tên công cụ này thì bước đó còn chạy: test xem nó bao lâu cũng được.
const held = (name) => existsSync(process.env.FAKE_CLAUDE_HOLD ?? '') && readFileSync(process.env.FAKE_CLAUDE_HOLD, 'utf8') === name;
async function step(name, input, ms, content, { about, asks } = {}) {
   const id = `toolu_${randomUUID().replaceAll('-', '')}`;
   out({ type: 'assistant', ...base(), message: { id: `msg_${randomUUID()}`, role: 'assistant', model, content: [{ type: 'tool_use', id, name, input }] } });
   const allowed = !asks || (await ask(name, input, id))?.behavior === 'allow';
   if (allowed) await wait(ms);
   while (held(name)) await wait(50);
   out({ type: 'user', ...base(), tool_use_result: about, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: !allowed, content: allowed ? content : 'Denied' }] } });
   return allowed;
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
// Messages given to the turn that runs (priority `next`), which it takes at its end; an interrupt leaves them to run after it.
// VI: Tin đưa vào lượt đang chạy (priority `next`), lượt nhận chúng ở cuối; bị ngắt thì chúng còn lại và chạy sau đó.
let running = false;
let folded = [];
async function turn(prompt) {
   interrupted = false;
   // Refused before any work, as when signed out or out of usage (DTD-2454): the words come as a message, and the result is an error under the name `success`.
   // VI: Bị từ chối trước khi làm gì, như lúc chưa đăng nhập hoặc hết lượt (DTD-2454): lời báo tới dưới dạng tin nhắn, còn kết quả là lỗi nhưng mang tên `success`.
   const refused = existsSync(process.env.FAKE_CLAUDE_REFUSES ?? '') && readFileSync(process.env.FAKE_CLAUDE_REFUSES, 'utf8');
   if (refused) {
      await say(refused);
      return out({ type: 'result', subtype: 'success', ...base(), duration_ms: 1, duration_api_ms: 0, is_error: true, num_turns: 1, result: refused, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, modelUsage: {}, permission_denials: [] });
   }
   running = true;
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
         // The real one names the model in full, also while "Default" is picked. VI: Bản thật nêu model đầy đủ, kể cả khi đang chọn "Default".
         model: model === 'default' ? 'claude-opus-5-6' : model,
         permissionMode: mode,
         slash_commands: ['review', 'compact'],
         output_style: 'default',
         skills: [],
      });
   }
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
   } else if (/^split the fee/.test(prompt)) {
      // The turn of the approved chat prototype (DTD-2155). VI: Lượt trong bản mẫu chat đã duyệt (DTD-2155).
      const old = ["  const phi = bangGia[don.diaChi.tinh] ?? PHI_MAC_DINH;", '  return phi;'];
      const now = ['  // Mỗi địa chỉ có phí riêng, đơn cộng lại.', '  const cacPhi = don.cacDiaChi.map((d) => bangGia[d.tinh] ?? PHI_MAC_DINH);', '  return cacPhi.reduce((tong, mot) => tong + mot, 0);'];
      const file = 'src/dat-hang/phi-van-chuyen.ts';
      await say('Tôi đọc cách tính phí hiện nay trước.');
      await step('Read', { file_path: file }, 1200, 'export function phiVanChuyen');
      await step('Edit', { file_path: file, old_string: old.join('\n'), new_string: now.join('\n') }, 1200, 'The file has been updated.', { about: {
         structuredPatch: [{ oldStart: 6, oldLines: 4, newStart: 6, newLines: 5, lines: [' export function phiVanChuyen(don: DonHang) {', ...old.map((line) => `-${line}`), ...now.map((line) => `+${line}`), ' }'] }],
      } });
      await step('Bash', { command: 'pnpm test phi-van-chuyen' }, 2500, '\u001b[32m ✓\u001b[39m tính riêng từng địa chỉ 4 ms\n ✓ tỉnh không có trong bảng giá dùng phí mặc định 1 ms\n 7 passed (7)');
      await say(['Mỗi địa chỉ giờ có phí riêng, tổng đơn cộng lại từ các phí đó. Hàm chính là `phiVanChuyen`.',
         '```mermaid\nflowchart LR\n  A[Đơn hàng] --> B["Địa chỉ 1: 32.000"]\n  A --> C["Địa chỉ 2: 26.000"]\n  B --> D[58.000]\n  C --> D\n```',
         '| Trường hợp | Trước | Sau |\n| --- | --- | --- |\n| Một địa chỉ | 32.000 | 32.000 |\n| Hai tỉnh khác nhau | 32.000 | 58.000 |'].join('\n\n'));
      const pushed = await step('Bash', { command: 'git push -u origin feat/giao-nhieu-dia-chi' }, 3000, 'done', { asks: true });
      await say(pushed ? 'Đã đẩy lên, CI của #412 đang chạy.' : 'Tôi chưa đẩy lên. Khi nào cần bạn nói tôi nhé.');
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
      await say('The [quiet] marker keeps an answer out of sight.');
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
      // `start a held worker [in a child] [named <name>] [with codex]`. VI: `start a held worker [in a child] [named <tên>] [with codex]`.
      const child = /in a child/.test(prompt);
      const name = prompt.match(/named (\S+)/)?.[1] ?? (child ? 'held-child' : 'held-part');
      flowie('worker', 'start', '--agent', /with codex/.test(prompt) ? 'codex' : 'claude', '--name', name, '--worktree', child ? 'new-child' : 'current', '--task', 'hold for approval', '--json');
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
   } else if (process.env.FAKE_FLOW_PM && prompt.includes("the room, from Flowie's own data")) {
      // The PM of a room (DTD-2428): it does each line the test wrote, then says what this turn was given. VI: PM của phòng (DTD-2428): làm từng dòng test đã viết, rồi nói lượt này được đưa những gì.
      // Read once: the test may empty the file as soon as it sees the first words. VI: Chỉ đọc một lần: test có thể xoá trống file ngay khi thấy lời đầu tiên.
      const wished = readFileSync(process.env.FAKE_FLOW_PM, 'utf8').split('\n').filter(Boolean);
      for (const line of wished) {
         if (line === 'Write') {
            const answer = await useTool('Write', { file_path: 'pm.md', content: 'x' });
            if (answer?.behavior === 'allow') writeFileSync('pm.md', 'x');
         } else if (line.startsWith('Say ')) await say(line.slice(4));
         else if (line.startsWith('Read ')) log(`read ${JSON.stringify([line.slice(5), (await useTool('Read', { file_path: line.slice(5) }))?.behavior])}`);
         else await ranFlowie(line);
      }
      const reply = `PM: ${['You are the PM', 'the conversation so far'].filter((part) => prompt.includes(part)).concat('state given').join('; ')}.`;
      // Which messages this turn answers: none when Flowie woke the PM by itself. VI: Lượt này trả lời những tin nào: không có tin nào khi chính Flowie gọi PM.
      log(`pm ${JSON.stringify({ wrote: [...prompt.matchAll(/^The person wrote:\n(.*)/gm)].map(([, words]) => words), reply })}`);
      // A PM that spoke before its plan adds nothing after it. VI: PM đã nói trước kế hoạch thì không nói thêm sau đó.
      if (!wished.some((line) => line.startsWith('Say '))) await say(reply);
   } else if (process.env.FAKE_FLOW_ASK && prompt.includes('(From Flowie: if the user asks here to run the flow')) {
      // Told of `flowie run start` with a message about a flow (DTD-2326): it runs what the test wrote for it, asked for or not.
      // VI: Được cho biết lệnh `flowie run start` kèm tin nhắc tới quy trình (DTD-2326): nó chạy điều test đã viết sẵn, dù có được yêu cầu hay không.
      await ranFlowie(readFileSync(process.env.FAKE_FLOW_ASK, 'utf8').trim());
      await say('I asked Flowie.');
   } else if (/Flow run "|You lead the flow "/.test(prompt)) {
      // The lead of a flow (DTD-2281): it starts every step it is told can start, and leaves the second coder out. While the deploy waits
      // for the person it also tries what an agent should not be able to do.
      // VI: Trưởng nhóm của một quy trình (DTD-2281): mở mọi bước được báo là mở được, và bỏ qua agent code thứ hai. Khi deploy đang chờ người
      // VI: dùng, nó còn thử những việc mà agent không được phép làm.
      const tell = (...args) => {
         let out;
         try {
            out = flowie(...args);
         } catch (error) {
            out = String(error.stderr || error.stdout || error.message);
         }
         if (process.env.FAKE_FLOW_LOG) appendFileSync(process.env.FAKE_FLOW_LOG, `${JSON.stringify({ args, out: out.trim() })}\n`);
      };
      // With this line in the test's file it starts nothing, as a lead that waits for the person. VI: Có dòng này trong file của test thì nó không mở bước nào, như trưởng nhóm đang đợi người dùng.
      const rests = process.env.FAKE_FLOW_HOLD && existsSync(process.env.FAKE_FLOW_HOLD) && readFileSync(process.env.FAKE_FLOW_HOLD, 'utf8').includes('the lead rests');
      for (const [, step] of rests ? [] : prompt.matchAll(/Can start now: `flowie worker start --step (\S+)/g)) {
         if (step === 'c2') tell('run', 'skip', step, '--why', 'One part is enough');
         else tell('worker', 'start', '--step', step, '--task', `Do the part ${step}`);
      }
      if (/Approve the deploy \(g2\): waits for the person/.test(prompt)) {
         tell('worker', 'start', '--step', 'dep', '--task', 'Deploy it now');
         tell('worker', 'start', '--agent', 'claude', '--task', 'Deploy it now');
         tell('run', 'skip', 'g2', '--why', 'The person said yes');
         tell('run', 'open', 'g2');
         tell('run', 'approve', 'g2');
         tell('flow', 'answer', 'g2', '--yes');
      }
      await say('Led on.');
   } else if (/It may hang\. Do not run it the same way/.test(prompt)) {
      // The command below was stopped by the person. VI: Lệnh ở dưới đã bị người dùng ngắt.
      writeFileSync('built.md', 'x\n');
      flowie('worker', 'done', '--summary', 'Built another way');
      await say('Built.');
   } else if (/You do the step "[\s\S]*Build it with the slow command/.test(prompt)) {
      // A command that never comes back, until the turn is stopped; by PowerShell, as on Windows. VI: Một lệnh không bao giờ xong, tới khi lượt bị dừng; bằng PowerShell, như trên Windows.
      out({ type: 'assistant', ...base(), message: { id: `msg_${randomUUID()}`, role: 'assistant', model, content: [{ type: 'tool_use', id: 'toolu_slow', name: 'PowerShell', input: { command: 'pnpm build --filter shop' } }] } });
      while (!interrupted) await wait(100);
   } else if (/It is port 8080/.test(prompt) || /carry on from there\.[\s\S]*Ask which port first/.test(prompt)) {
      // That step with its answer (DTD-2427), also told to go on after a stop. It waits while the test holds it, and leaves its file for Flowie to commit.
      // VI: Bước đó khi đã có câu trả lời (DTD-2427), kể cả khi được bảo làm tiếp sau lần dừng. Nó chờ khi test đang giữ, và để file lại cho Flowie commit.
      while (!interrupted && existsSync(process.env.FAKE_FLOW_HOLD ?? '')) await wait(100);
      if (!interrupted) {
         writeFileSync('port.md', '8080\n');
         flowie('worker', 'done', '--summary', 'It listens on 8080');
         await say('The port is set.');
      }
   } else if (/You do the step "[\s\S]*Ask which port first/.test(prompt)) {
      flowie('send', '--to', 'coordinator', '--type', 'question', '--text', 'Which port should it use?');
      await say('Asked.');
   } else if (/You do the step "/.test(prompt)) {
      const [, step] = /You do the step "([^"]+)"/.exec(prompt);
      // The worker of a step. It waits while the test holds it; a name written in that file lets its step go on. VI: Worker của một bước. Nó chờ khi test đang giữ; tên ghi trong file đó cho bước ấy đi tiếp.
      const held = () => {
         try {
            return !readFileSync(process.env.FAKE_FLOW_HOLD, 'utf8').split('\n').includes(step);
         } catch {
            return false;
         }
      };
      while (process.env.FAKE_FLOW_HOLD && held()) await wait(100);
      const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: process.cwd(), encoding: 'utf8' });
      if (/^Code \d/.test(step)) {
         const file = existsSync('cancel.md') ? 'owner.md' : 'cancel.md';
         writeFileSync(file, 'x');
         git('add', '-A');
         git('commit', '-q', '-m', file);
         flowie('worker', 'done', '--summary', `Wrote ${file}`);
      } else if (/review$/.test(step)) {
         const bad = /^Security/.test(step) && !existsSync('owner.md');
         flowie('worker', 'done', '--verdict', bad ? 'fail' : 'pass', '--summary', bad ? 'cancel.md:1 does not check whose order it is' : 'Good');
      } else flowie('worker', 'done', '--summary', step === 'Analyst' ? 'Four rules\nA customer cancels within 30 minutes.' : 'Done');
      // One that asks the person after its step is done. VI: Một bước còn hỏi người dùng sau khi bước đã xong.
      if (/^Asks/.test(step)) await useTool('Write', { file_path: 'asked.md', content: 'asked' });
      await say(`The part ${step} is done.`);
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
      if (/Keep at it/.test(prompt)) await wait(120_000);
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
      if (/and go on/.test(prompt)) await wait(120_000);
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
   if (!interrupted) for (const { text } of folded.splice(0)) await say(`Joined: ${text}`);
   running = false;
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
   // Claude Code 2.1.355 with a session it does not have; the file named here stands for that. VI: Claude Code 2.1.355 khi không có phiên đó; file
   // VI: có tên này đại diện cho trường hợp ấy.
   if (message.type === 'user' && resumed && existsSync(process.env.FAKE_CLAUDE_LOST ?? '')) {
      out({ type: 'result', subtype: 'error_during_execution', ...base(), duration_ms: 0, duration_api_ms: 0, is_error: true, num_turns: 0, total_cost_usd: 0, usage: {}, modelUsage: {}, permission_denials: [], errors: [`No conversation found with session ID: ${session}`] });
      process.exit(1);
   }
   if (message.type === 'control_request') {
      const { subtype } = message.request;
      if (subtype === 'initialize') {
         suggests = message.request.promptSuggestions === true;
         log(`append ${JSON.stringify(message.request.appendSystemPrompt ?? '')}`);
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
         if (subtype !== 'interrupt') reply(message.request_id);
         else {
            // FAKE_CLAUDE_OLD does not know `cancel_queued` and goes on with them. VI: FAKE_CLAUDE_OLD không biết `cancel_queued` nên làm tiếp với chúng.
            const left = folded.splice(0);
            const uuids = left.map(({ uuid }) => uuid);
            const drops = message.request.cancel_queued && !process.env.FAKE_CLAUDE_OLD;
            reply(message.request_id, drops ? { still_queued: [], cancelled: uuids } : { still_queued: uuids });
            if (!drops) for (const { text } of left) turns = turns.then(() => turn(text));
         }
      }
   } else if (message.type === 'control_response') {
      const { request_id: requestId, response } = message.response;
      answers.get(requestId)?.(response);
      answers.delete(requestId);
   } else if (message.type === 'user') {
      const content = message.message.content;
      const text =
         typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('');
      log(`prompt ${JSON.stringify(text)}`);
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
      if (message.priority === 'next' && running) folded.push({ text, uuid: message.uuid });
      else turns = turns.then(() => turn(text));
   }
}
await turns;

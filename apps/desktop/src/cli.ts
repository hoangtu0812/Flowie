// The `flowie` command agents run. It runs with
// plain Node from the shim the daemon writes, finds the daemon through daemon.json and its token,
// says it is the CLI, and asks the daemon to run one command for the chat or terminal it runs in
// (FLOWIE_CHAT_ID / FLOWIE_PTY_ID, FLOWIE_WORKTREE_ID). It sits outside the installed archive, so a file
// of the app that it imports must be listed in `asarUnpack` (electron-builder.yml).
// VI: Lệnh `flowie` mà agent chạy. Nó chạy bằng Node thường từ shim daemon ghi ra, tìm daemon
// VI: qua daemon.json và token, xưng là CLI, rồi nhờ daemon chạy một lệnh thay cho chat hay terminal nó đang
// VI: chạy trong đó (FLOWIE_CHAT_ID / FLOWIE_PTY_ID, FLOWIE_WORKTREE_ID). Nó nằm ngoài gói nén của bản cài, nên file nào
// VI: của app mà nó nạp phải có trong `asarUnpack` (electron-builder.yml).
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { placeName, type Automation } from './ai/schedule';

// Also part of the guide `flowie skills get flowie-cli`. VI: Cũng là một phần của hướng dẫn `flowie skills get flowie-cli`.
export const USAGE = `flowie — Flowie orchestration

  flowie worker start --task "<task>" [--agent <claude|codex|antigravity|opencode>] [--worktree new-child|current|<id>] [--name <name>] [--model <id>] [--effort low|medium|high|xhigh|max] [--permission default|acceptEdits|auto|bypassPermissions|plan] [--after <worker-id|name>]... [--join] [--no-mcp] [--keep-open] [--request-id <id>]
  flowie worker done --summary "<what you did>" [--verdict pass|fail]
  flowie worker stop <worker-id|name>
  flowie worker approve <worker-id|name> <request-id> [--answer "<answer>"...] | deny <worker-id|name> <request-id> [--reason "<why>"]
  flowie worker list [--all]
  flowie run start --task "<DTD-123 or what is to be done>" [--flow "<name>"]   (when the user asks in this chat to run the project's flow for a task)
  flowie run show | skip <step> --why "<reason>" | done <step> --summary "<what you decided>" | open <gate>   (from a chat that leads a flow; its steps start with: flowie worker start --step <step> --task "<brief>")
  flowie room show   (from the PM of a project's room)
  flowie task list [--status "<one status>"] [--overdue]   (from the PM of a project's room: the open tasks of its Flowie project)
  flowie plan propose --task "<id or words>" --goal "<what the person gets>" --do "<one thing that will be done>"... --brief "<step>: <what it does>"... | drop <plan>   (from the PM of a project's room, which Flowie tells how)
  flowie send --to <worker-id|coordinator> [--type question|status|handoff] "<message>"
  flowie check [--wait]
  flowie inbox
  flowie worktree list | show [<id>] | rm <id> | prune --merged [--dry-run]
  flowie worktree create --name <name> [--parent current|<id>] [--no-parent] [--agent <agent> --prompt "<brief>"]
  flowie repo list
  flowie account list
  flowie browser open <url> | read | click <n> | type <n> "<text>" | shot   (from a worktree's chat, pages on localhost only)
  flowie skills list | get <orchestration|theme|flowie-cli|browser>
  flowie pair devices | revoke <device-id>

Automations:
  flowie automations create --name "<name>" --prompt "<what to do>" (--every hourly|daily|weekdays|weekly [--time HH:MM] [--day 0-6] | --cron "<m h dom mon dow>" | --once --at <ISO time> | --on pr|check|comment --project <project>) [--project <name|path>|home] [--agent <agent>] [--model <id>] [--effort <level>] [--permission <mode>]
  flowie automations list | show <id> | edit <id> [...] | remove <id> | run <id> | runs <id>

AI Workspace theme (see: flowie skills get theme):
  flowie theme list | show [<id>] | set <id> --file <theme.json> [--apply] | apply <id> | reset | remove <id>

Add --json for machine-readable output. Text with quotes, % or ! goes safest from a file:
--<option>-file <path>, for example --text-file note.txt or --task-file task.md.`;

// "--name x" and "--name=x" become options; other words are positional. VI: "--name x" và "--name=x" thành tuỳ chọn.
export function parse(argv: string[]) {
   const words: string[] = [];
   const options: Record<string, string | boolean | string[]> = {};
   // A flag given twice, such as --answer, keeps every value. VI: Cờ đưa hai lần, như --answer, giữ mọi giá trị.
   const put = (key: string, value: string | boolean) => {
      const before = options[key];
      options[key] =
         before === undefined || typeof value === 'boolean' || typeof before === 'boolean'
            ? value
            : [...(Array.isArray(before) ? before : [before]), value];
   };
   const flags = new Set(['keep-open', 'no-parent', 'wait', 'json', 'all', 'help', 'once', 'apply', 'merged', 'dry-run', 'join', 'no-mcp', 'overdue']);
   for (let at = 0; at < argv.length; at += 1) {
      const word = argv[at];
      if (!word.startsWith('--')) {
         words.push(word);
         continue;
      }
      const [key, inline] = word.slice(2).split(/=(.*)/s);
      // A flag spelled `--flag=true|false` is that boolean; any other value stays a string, which the daemon
      // refuses for a flag, so `--dry-run=yes` never runs as if no preview had been asked.
      // VI: Cờ viết `--cờ=true|false` là giá trị boolean đó; giá trị khác vẫn là chuỗi, thứ daemon từ chối cho một cờ,
      // VI: để `--dry-run=yes` không bao giờ chạy như thể không xin xem trước.
      if (inline !== undefined && flags.has(key) && /^(true|false)$/i.test(inline)) put(key, /^true$/i.test(inline));
      else if (inline !== undefined) put(key, inline);
      else if (flags.has(key)) put(key, true);
      else put(key, argv[(at += 1)] ?? '');
   }
   return { words, options };
}

// The command and options the daemon understands. VI: Lệnh và tuỳ chọn daemon hiểu.
export function commandOf(words: string[], options: Record<string, string | boolean | string[]>) {
   const [first, second, ...rest] = words;
   const camel = (key: string) =>
      key.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
   const given = Object.fromEntries(
      Object.entries(options)
         .filter(([key]) => key !== 'json')
         .map(([key, value]) => [camel(key), value])
   );
   if (first === 'worker' && second) {
      return { command: `worker.${second}`, options: { ...given, ...(rest[0] ? { id: rest[0] } : {}), ...(rest[1] ? { request: rest[1] } : {}) } };
   }
   if (first === 'worktree' && second) {
      return {
         command: `worktree.${second}`,
         options: {
            ...given,
            ...(rest[0] ? { id: rest[0] } : {}),
            ...(options['no-parent'] ? { parent: 'none' } : {}),
         },
      };
   }
   if ((first === 'room' || first === 'task' || first === 'plan' || first === 'job') && second) return { command: `${first}.${second}`, options: { ...given, ...(rest[0] ? { id: rest[0] } : {}) } };
   if (first === 'run' && second) return { command: `run.${second}`, options: { ...given, ...(rest[0] ? { id: rest[0] } : {}) } };
   if (first === 'pair' && (second === 'devices' || second === 'revoke')) {
      return { command: `pair.${second}`, options: { ...given, ...(rest[0] ? { id: rest[0] } : {}) } };
   }
   if (first === 'automations' && second) {
      return {
         command: `automations.${second === 'show' ? 'runs' : second}`,
         options: { ...given, ...(rest[0] ? { id: rest[0] } : {}) },
      };
   }
   if ((first === 'account' || first === 'repo' || first === 'skills') && second === 'list') return { command: `${first}.list`, options: given };
   if (first === 'theme' && second) {
      return { command: `${first}.${second}`, options: { ...given, ...(rest[0] ? { id: rest[0] } : {}) } };
   }
   if (first === 'browser' && second) {
      return { command: `browser.${second}`, options: { ...given, ...(rest[0] ? { id: rest[0] } : {}), ...(rest[1] === undefined ? {} : { text: rest[1] }) } };
   }
   if (first === 'skills' && second === 'get')
      return { command: 'skills.get', options: { name: rest[0] } };
   if (first === 'send')
      return {
         command: first,
         options: { ...given, text: [second, ...rest].filter(Boolean).join(' ') || given.text },
      };
   if (first === 'check' || first === 'inbox') return { command: first, options: given };
   return undefined;
}

// What the CLI prints comes from files, agents and other chats, so control characters other than a newline or a tab
// are shown as `\u001b` and the like instead of reaching the terminal, where they would run as escape sequences
// (colours, cursor moves, a changed window title). In JSON output this is the same escape JSON itself uses.
// VI: Những gì CLI in ra đến từ file, agent và chat khác, nên ký tự điều khiển ngoài xuống dòng và tab được hiện thành
// VI: `\u001b` và tương tự thay vì tới terminal, nơi chúng chạy như chuỗi escape (màu, di chuyển con trỏ, đổi tiêu đề cửa
// VI: sổ). Trong đầu ra JSON, đây cũng chính là cách JSON tự escape.
export const clean = (text: string) =>
   text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

// One agent of `flowie account list` in a few lines; --json has every effort of every model.
// VI: Một agent của `flowie account list` trong vài dòng; --json có đủ effort của từng model.
function accountLines(one: Record<string, unknown>) {
   if (!one.installed) return `${one.name}: not installed`;
   const used = (one.usage as { window: string; usedPercent: number; resetsAt?: string }[]).map(
      ({ window, usedPercent, resetsAt }) => `${window} ${usedPercent}% used${resetsAt ? `, resets ${resetsAt}` : ''}`
   );
   const signedIn = one.signedIn === false ? 'not signed in' : one.signedIn ? 'signed in' : 'sign-in unknown';
   return [
      `${one.name} (${one.agent}): ${signedIn}${one.plan ? `, ${one.plan}` : ''}`,
      `   usage: ${used.join('; ') || 'unknown'}${one.usageProblem ? ` (${one.usageProblem})` : ''}`,
      ...(one.tiers ? [`   tiers: ${Object.entries(one.tiers).map(([tier, id]) => `${tier}=${id}`).join(' ')}`] : []),
      `   models: ${(one.models as { id: string }[]).map(({ id }) => id).join(', ') || 'unknown'}`,
   ].join('\n');
}

// Agents read these lists again and again, and every word stays in their context: a worker's whole brief, a long
// report or old mail is cut here, and --json still has all of it.
// VI: Agent đọc các danh sách này nhiều lần, và mọi chữ nằm lại trong ngữ cảnh của nó: đề bài dài của worker, báo cáo dài
// VI: hay thư cũ được cắt ở đây, còn --json vẫn có đủ.
const short = (text: unknown, most: number) => {
   const line = String(text ?? '').replace(/\s+/g, ' ').trim();
   return line.length > most ? `${line.slice(0, most)}… (--json has it all)` : line;
};

type Listed = Record<string, unknown>;
const SOURCES: Record<string, string> = { chosen: 'chosen', session: 'from the session', tier: 'same tier', default: 'default' };
// " opus from the session, effort high chosen"; a worker from before sources were kept has none.
// VI: " opus from the session, effort high chosen"; worker từ trước khi giữ nguồn thì không có nguồn.
function runsWords({ model, effort, from }: Listed) {
   const { model: ofModel, effort: ofEffort } = (from ?? {}) as Record<string, string | undefined>;
   const source = (one?: string) => (one ? ` ${SOURCES[one] ?? one}` : '');
   return `${model ? ` ${model}${source(ofModel)}` : ''}${effort ? `, effort ${effort}${source(ofEffort)}` : ''}`;
}
function workerLines(one: Listed, all: Listed[]) {
   // Only those not done yet, as the app shows it. VI: Chỉ những worker chưa xong, như app hiện.
   const after = one.status === 'running' ? ((one.after as string[] | undefined) ?? []) : [];
   const waits = all.filter(({ id, summary, again }) => after.includes(String(id)) && (summary === undefined || again)).map(({ name }) => name);
   const state = waits.length ? `waits for ${waits.join(', ')}` : one.again ? `${one.status}, on more work` : one.summary === undefined ? one.status : 'done';
   return [
      `${one.id} ${one.name} (${one.agent}${runsWords(one)}): ${state}`,
      `   worktree: ${one.worktreeId}`,
      `   task: ${short(one.task, 120)}`,
      ...(one.summary === undefined ? [] : [`   report: ${short(one.summary, 300)}`]),
   ].join('\n');
}

// One automation without its past runs, which `flowie automations runs <id>` prints. VI: Một automation, không kèm các lần đã chạy; `flowie automations runs <id>` in chúng.
function automationLines(one: Listed) {
   const next = !one.enabled ? 'off' : one.nextRunAt ? `next ${new Date(Number(one.nextRunAt)).toISOString()}` : (one.schedule as { kind?: string })?.kind === 'event' ? ((one.problem as { en: string } | undefined)?.en ?? 'asked every 5 minutes') : 'no next run';
   const last = (one.runs as { at: number; status: string; error?: string }[] | undefined)?.[0];
   return [
      `${one.id} ${one.name} (${one.agent}, in ${placeName(one as Pick<Automation, 'folder' | 'project'>) || 'the home folder'}): ${(one.describe as { en: string }).en}; ${next}${last ? `; last ${last.status} ${new Date(last.at).toISOString()}${last.error ? `, ${short(last.error, 120)}` : ''}` : ''}`,
      `   prompt: ${short(one.prompt, 120)}`,
   ].join('\n');
}

// How many old entries a list still prints: letters already read, workers no longer running. Unread mail and running
// workers always are.
// VI: Một danh sách còn in bao nhiêu mục cũ: thư đã đọc, worker không còn chạy. Thư chưa đọc và worker đang chạy thì luôn in.
const MOST_OLD = 10;
// The entries without the oldest of the old ones, and how many those were. VI: Các mục, bỏ những mục cũ nhất trong số mục cũ, và số mục đã bỏ.
function recent(all: Listed[], old: (one: Listed) => boolean) {
   const passed = all.filter(old);
   const hidden = new Set(passed.slice(0, Math.max(0, passed.length - MOST_OLD)));
   return { shown: all.filter((one) => !hidden.has(one)), hidden: hidden.size };
}

export function show(command: string, value: unknown): string {
   if (command.startsWith('browser.')) return (value as { text: string }).text;
   if (typeof value === 'string') return value;
   if (command === 'skills.get') return String((value as { guide: string }).guide);
   if (Array.isArray(value)) {
      if (!value.length) return command === 'check' ? 'No new mail.' : 'Nothing.';
      if (command === 'skills.list') return value.map(({ name, description }) => `${name} — ${description}`).join('\n');
      if (command === 'repo.list') {
         return value
            .map((one: Record<string, unknown>) =>
               `${one.name} — ${one.path}\n   ${one.problem ?? `main branch: ${one.mainBranch ?? 'none'}; worktrees: ${one.worktrees}`}; ${(one.instructions as string[]).join(', ') || 'no CLAUDE.md or AGENTS.md'}`
            )
            .join('\n');
      }
      if (command === 'worker.list') {
         const { shown, hidden } = recent(value, ({ status }) => status !== 'running');
         return `${hidden ? `${hidden} older workers, no longer running: --json has them.\n` : ''}${shown.map((one) => workerLines(one, value)).join('\n')}`;
      }
      if (command === 'automations.list') return value.map(automationLines).join('\n');
      if (command === 'worktree.list') {
         const names = new Map(value.map(({ id, name }) => [id, name]));
         return value
            .map((one: Listed) => {
               // The id holds the path. VI: Id đã chứa đường dẫn.
               const parent = one.parentWorktreeId ? `, under ${names.get(one.parentWorktreeId) ?? one.parentWorktreeId}` : '';
               return `${one.name} (${one.branch ?? 'no branch'}${parent})\n   ${one.id}${String(one.id).endsWith(String(one.path)) ? '' : `\n   ${one.path}`}`;
            })
            .join('\n');
      }
      if (command === 'inbox') {
         const { shown, hidden } = recent(value, ({ read }) => read === true);
         if (hidden) return `${hidden} older messages, already read: --json has them.\n\n${show('check', shown)}`;
      }
      if (command === 'account.list') return value.map(accountLines).join('\n\n');
      // One line per theme, `*` marking the one in use. VI: Mỗi theme một dòng, `*` đánh dấu theme đang dùng.
      if (command === 'theme.list') {
         return value
            .map((item: Record<string, unknown>) =>
               `${item.active ? '*' : ' '} ${item.id} — ${item.label} (${item.base}, ${item.source})${Array.isArray(item.problems) ? `\n   cannot be used: ${item.problems.join(' ')}` : ''}`
            )
            .join('\n');
      }
      return value
         .map((item: Record<string, unknown>) =>
            'text' in item
               ? `[${item.type}] from ${item.fromName} (${item.from}):\n${item.text}`
               : JSON.stringify(item)
         )
         .join('\n\n');
   }
   return JSON.stringify(value, null, 2);
}

// The few fields of a hook's payload the daemon reads, cut short: a tool's input can hold a whole file.
// VI: Vài trường trong payload của hook mà daemon đọc, cắt ngắn: input của tool có thể chứa cả một file.
export function hookFields(payload: Record<string, unknown>) {
   const cut = (value: unknown) => (typeof value === 'string' ? value.slice(0, 400) : undefined);
   const input = (payload.tool_input ?? {}) as Record<string, unknown>;
   return {
      hook_event_name: cut(payload.hook_event_name),
      session_id: cut(payload.session_id),
      transcript_path: cut(payload.transcript_path),
      tool_name: cut(payload.tool_name),
      tool_input: {
         command: cut(input.command),
         file_path: cut(input.file_path),
         path: cut(input.path),
         pattern: cut(input.pattern),
         url: cut(input.url),
         description: cut(input.description),
      },
      prompt: cut(payload.prompt),
      source: cut(payload.source),
      message: cut(payload.message),
      notification_type: cut(payload.notification_type),
      error: cut(payload.error),
      type: cut(payload.type),
      'thread-id': cut(payload['thread-id']),
   };
}

// `flowie hook <agent> [<json>]`, run by an agent's hooks: Claude Code gives the payload on stdin, Codex's
// notify as the last argument. It tells the daemon, and prints only what the daemon gives for the agent: the
// person's notes when Claude Code starts a session (ai/terminal-notes.ts). It always ends with 0 within a few
// seconds, so a missing or busy daemon never slows or blocks the agent.
// VI: `flowie hook <agent> [<json>]`, do hook của agent chạy: Claude Code đưa payload qua stdin, notify của Codex
// VI: đưa ở tham số cuối. Lệnh báo cho daemon, và chỉ in những gì daemon đưa cho agent: sổ nhớ của người dùng
// VI: khi Claude Code bắt đầu một phiên (ai/terminal-notes.ts). Lệnh luôn thoát 0 trong vài giây, nên daemon vắng hay
// VI: bận không bao giờ làm chậm hay chặn agent.
async function hook(agent: string, given?: string) {
   const done = () => process.exit(0);
   setTimeout(done, 3000).unref();
   const askedAt = Date.now();
   process.stdout.on('error', done);
   const home = process.env.FLOWIE_HOME;
   const ptyId = process.env.FLOWIE_PTY_ID;
   if (!home || !ptyId) return done();
   let text = given ?? '';
   if (given === undefined) {
      process.stdin.setEncoding('utf8');
      for await (const chunk of process.stdin) {
         text += chunk;
         if (text.length > 4 * 1024 * 1024) break;
      }
   }
   let payload: Record<string, unknown>;
   try {
      payload = hookFields(JSON.parse(text) as Record<string, unknown>);
      const { pipe, token } = JSON.parse(readFileSync(join(home, 'daemon.json'), 'utf8')) as { pipe: string; token: string };
      const socket = connect(pipe);
      socket.setEncoding('utf8');
      socket.on('error', done);
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token, role: 'cli' })}\n`));
      let rest = '';
      socket.on('data', (chunk: string) => {
         // The answer may come in pieces, and is used only when it is whole. VI: Câu trả lời có thể tới thành nhiều mảnh, và chỉ được dùng khi đã đủ.
         const lines = (rest + chunk).split('\n');
         rest = lines.pop()!;
         const line = lines.find((one) => /"(welcome|result|error)"/.test(one));
         if (!line) return;
         if (line.includes('"welcome"')) {
            const call = { type: 'call', id: 1, method: 'orch.run', args: ['hook', { agent, payload, askedAt }, { ptyId, token: process.env.FLOWIE_CALLER_TOKEN }] };
            socket.write(`${JSON.stringify(call)}\n`);
         } else {
            socket.end();
            const { value } = JSON.parse(line) as { value?: unknown };
            if (typeof value === 'string') process.stdout.write(value, done);
            else done();
         }
      });
   } catch {
      done();
   }
}

// `--<name>-file <path>` gives an option's text from a UTF-8 file, so quotes, `%` and `!` reach Flowie
// untouched even through cmd.exe (flowie.cmd). A bare `--file <path>` gives the command's whole input as
// `content`, such as a theme's JSON: the CLI reads it because the daemon runs in another folder.
// VI: `--<tên>-file <đường dẫn>` lấy chữ của tuỳ chọn từ file UTF-8, nên dấu nháy, `%` và `!` tới Flowie nguyên vẹn
// VI: kể cả khi qua cmd.exe (flowie.cmd). `--file <đường dẫn>` đứng riêng đưa toàn bộ đầu vào của lệnh thành
// VI: `content`, như JSON của theme: CLI tự đọc vì daemon chạy ở thư mục khác.
// The `--file` of a plan names a file the job will change, which may not be there yet, so it is never read.
// VI: `--file` của một kế hoạch nêu file mà việc sẽ sửa, có thể chưa tồn tại, nên không bao giờ được đọc.
export function withFiles(options: Record<string, string | boolean | string[]>, [group]: string[] = []) {
   const given = { ...options };
   for (const [key, value] of Object.entries(options)) {
      if ((key === 'file' ? group === 'plan' : !key.endsWith('-file')) || typeof value !== 'string') continue;
      delete given[key];
      given[key === 'file' ? 'content' : key.slice(0, -5)] = readFileSync(value, 'utf8').replace(/\r?\n$/, '');
   }
   return given;
}

export async function run(argv: string[]) {
   if (argv[0] === 'hook') return hook(argv[1] ?? '', argv[2]);
   const parsed = parse(argv);
   const words = parsed.words;
   let options: Record<string, string | boolean | string[]>;
   try {
      options = withFiles(parsed.options, words);
   } catch (cause) {
      console.error(clean(`flowie: cannot read ${(cause as Error).message}`));
      process.exit(2);
   }
   const wanted = commandOf(words, options);
   if (!wanted || options.help) {
      console.log(USAGE);
      process.exit(wanted ? 0 : 2);
   }
   const home = process.env.FLOWIE_HOME;
   if (!home) {
      console.error('flowie: run this inside a Flowie terminal or chat (FLOWIE_HOME is not set).');
      process.exit(2);
   }
   const { pipe, token } = JSON.parse(readFileSync(join(home, 'daemon.json'), 'utf8')) as {
      pipe: string;
      token: string;
   };
   const caller = {
      chatId: process.env.FLOWIE_CHAT_ID || undefined,
      ptyId: process.env.FLOWIE_PTY_ID || undefined,
      worktreeId: process.env.FLOWIE_WORKTREE_ID || undefined,
      // Where the command runs; used only to leave that worktree alone (`worktree prune`).
      // VI: Nơi lệnh chạy; chỉ dùng để chừa worktree đó ra (`worktree prune`).
      cwd: process.cwd(),
      // Proves the chat or terminal above is really this one (daemon.ts `verified`).
      // VI: Chứng minh chat hay terminal ở trên đúng là nơi này (`verified` trong daemon.ts).
      token: process.env.FLOWIE_CALLER_TOKEN || undefined,
   };
   const socket = connect(pipe);
   socket.setEncoding('utf8');
   let rest = '';
   const send = (message: object) => socket.write(`${JSON.stringify(message)}\n`);
   socket.on('connect', () => send({ type: 'hello', token, role: 'cli' }));
   socket.on('error', (error) => {
      console.error(clean(`flowie: cannot reach Flowie (${error.message}).`));
      process.exit(1);
   });
   socket.on('data', (chunk: string) => {
      rest += chunk;
      let end: number;
      while ((end = rest.indexOf('\n')) >= 0) {
         const message = JSON.parse(rest.slice(0, end)) as Record<string, unknown>;
         rest = rest.slice(end + 1);
         if (message.type === 'welcome') {
            send({
               type: 'call',
               id: 1,
               method: 'orch.run',
               args: [wanted.command, wanted.options, caller],
            });
         } else if (message.id === 2) {
            process.exit(0);
         } else if (message.type === 'result') {
            const printed = clean(options.json ? JSON.stringify(message.value) : show(wanted.command, message.value));
            const mails = wanted.command === 'check' && Array.isArray(message.value) ? (message.value as { id: string }[]) : [];
            // Mail counts as read once it is printed, so mail this command never got to print comes again.
            // VI: Thư chỉ tính là đã đọc khi đã in ra, để thư mà lệnh này chưa kịp in sẽ tới lại.
            process.stdout.write(`${printed}\n`, () => {
               if (!mails.length) process.exit(0);
               setTimeout(() => process.exit(0), 2000);
               send({ type: 'call', id: 2, method: 'orch.run', args: ['check.ack', { ids: mails.map(({ id }) => id).join(',') }, caller] });
            });
         } else if (message.type === 'error') {
            const error = message.error as { en?: string; message?: string };
            console.error(clean(`flowie: ${error.en ?? error.message}`));
            socket.end();
            process.exit(1);
         }
      }
   });
}

// The guides import this file, also bundled as an ES module, which has no `module`. VI: Các hướng dẫn nạp file này, cả khi đóng gói thành ES module, nơi không có `module`.
if (typeof module !== 'undefined' && require.main === module) void run(process.argv.slice(2));

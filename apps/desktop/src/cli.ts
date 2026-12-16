// The `flowie` command agents run, after Orca's CLI (src/cli/specs/orchestration*.ts). It runs with
// plain Node from the shim the daemon writes, finds the daemon through daemon.json and its token,
// says it is the CLI, and asks the daemon to run one command for the chat or terminal it runs in
// (FLOWIE_CHAT_ID / FLOWIE_PTY_ID, FLOWIE_WORKTREE_ID). It imports nothing from the app, so it can
// sit outside the installed archive.
// VI: Lệnh `flowie` mà agent chạy, theo CLI của Orca. Nó chạy bằng Node thường từ shim daemon ghi ra, tìm daemon
// VI: qua daemon.json và token, xưng là CLI, rồi nhờ daemon chạy một lệnh thay cho chat hay terminal nó đang
// VI: chạy trong đó (FLOWIE_CHAT_ID / FLOWIE_PTY_ID, FLOWIE_WORKTREE_ID). Nó không nạp gì từ app, nên nằm được
// VI: ngoài gói nén của bản cài.
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';

const USAGE = `flowie — Flowie orchestration

  flowie worker start --agent <claude|codex|antigravity> --task "<task>" [--worktree new-child|current|<id>] [--name <name>] [--keep-open] [--request-id <id>]
  flowie worker done --summary "<what you did>"
  flowie worker list [--all]
  flowie send --to <worker-id|coordinator> [--type question|status|handoff] "<message>"
  flowie check [--wait]
  flowie inbox
  flowie worktree list | show [<id>] | rm <id>
  flowie worktree create --name <name> [--parent current|<id>] [--no-parent] [--agent <agent> --prompt "<brief>"]
  flowie skills get orchestration
  flowie pair devices | revoke <device-id>

Bots (inside a bot's chat):
  flowie bot item add --title "<title>" --done-means "<when done>" [--description "<details>"] [--status planned|in-progress]
  flowie bot item set <n> [--status planned|in-progress|waiting|needs-you] [--comment "<text>"] [--note "<what wakes you>"] [--ask "<question?>" --option "<label>"... --recommended <n>]
  flowie bot item comment <n> --text "<text>" | done <n> [--note "<result>"] | cancel <n> --reason "<why>"
  flowie bot item list [--all] | show <n>
  flowie bot suggest --title "<title>" --why "<why>" --ask "<message>" [--link <url>]   (Look around only)
  flowie bot memory forget --fact "<its words>"
  flowie bot list | chats [--all] | new-chat
  flowie automations create --name "<name>" --prompt "<what to do>" (--every hourly|daily|weekdays|weekly [--time HH:MM] [--day 0-6] | --cron "<m h dom mon dow>" | --once --at <ISO time>) [--runs-in new|home]
  flowie automations list | show <id> | edit <id> [...] | remove <id> | run <id> | runs <id>

Add --json for machine-readable output.`;

// "--name x" and "--name=x" become options; other words are positional. VI: "--name x" và "--name=x" thành tuỳ chọn.
export function parse(argv: string[]) {
   const words: string[] = [];
   const options: Record<string, string | boolean | string[]> = {};
   // A flag given twice, such as --option, keeps every value. VI: Cờ đưa hai lần, như --option, giữ mọi giá trị.
   const put = (key: string, value: string | boolean) => {
      const before = options[key];
      options[key] =
         before === undefined || typeof value === 'boolean' || typeof before === 'boolean'
            ? value
            : [...(Array.isArray(before) ? before : [before]), value];
   };
   const flags = new Set(['keep-open', 'no-parent', 'wait', 'json', 'all', 'help', 'once']);
   for (let at = 0; at < argv.length; at += 1) {
      const word = argv[at];
      if (!word.startsWith('--')) {
         words.push(word);
         continue;
      }
      const [key, inline] = word.slice(2).split(/=(.*)/s);
      if (inline !== undefined) put(key, inline);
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
   if (first === 'worker' && second) return { command: `worker.${second}`, options: given };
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
   if (first === 'pair' && (second === 'devices' || second === 'revoke')) {
      return { command: `pair.${second}`, options: { ...given, ...(rest[0] ? { id: rest[0] } : {}) } };
   }
   // `flowie bot item <verb> [<n>]`, `flowie bot memory forget`, `flowie bot <verb>`.
   // VI: `flowie bot item <động từ> [<n>]`, `flowie bot memory forget`, `flowie bot <động từ>`.
   if (first === 'bot' && second === 'item' && rest[0]) {
      return { command: `bot.item.${rest[0]}`, options: { ...given, ...(rest[1] ? { id: rest[1] } : {}) } };
   }
   if (first === 'bot' && second === 'memory' && rest[0] === 'forget') {
      return { command: 'bot.memory.forget', options: given };
   }
   if (first === 'bot' && second) return { command: `bot.${second}`, options: given };
   if (first === 'automations' && second) {
      return {
         command: `automations.${second === 'show' ? 'runs' : second}`,
         options: { ...given, ...(rest[0] ? { id: rest[0] } : {}) },
      };
   }
   if (first === 'skills' && second === 'get')
      return { command: 'skills.get', options: { name: rest[0] } };
   if (first === 'send')
      return {
         command: 'send',
         options: { ...given, text: [second, ...rest].filter(Boolean).join(' ') },
      };
   if (first === 'check' || first === 'inbox') return { command: first, options: given };
   return undefined;
}

function show(command: string, value: unknown) {
   if (command === 'skills.get') return String((value as { guide: string }).guide);
   if (Array.isArray(value)) {
      if (!value.length) return command === 'check' ? 'No new mail.' : 'Nothing.';
      return value
         .map((item: Record<string, unknown>) =>
            'number' in item && 'status' in item
               ? `#${item.number} [${item.status}${item.stale ? ', stale' : ''}] ${item.title}${item.ask ? `\n   asks: ${item.ask}` : ''}`
               : 'text' in item
               ? `[${item.type}] from ${item.fromName} (${item.from}):\n${item.text}`
               : JSON.stringify(item)
         )
         .join('\n\n');
   }
   return JSON.stringify(value, null, 2);
}

async function main() {
   const { words, options } = parse(process.argv.slice(2));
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
   };
   const socket = connect(pipe);
   socket.setEncoding('utf8');
   let rest = '';
   const send = (message: object) => socket.write(`${JSON.stringify(message)}\n`);
   socket.on('connect', () => send({ type: 'hello', token, role: 'cli' }));
   socket.on('error', (error) => {
      console.error(`flowie: cannot reach Flowie (${error.message}).`);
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
         } else if (message.type === 'result') {
            console.log(
               options.json ? JSON.stringify(message.value) : show(wanted.command, message.value)
            );
            socket.end();
            process.exit(0);
         } else if (message.type === 'error') {
            const error = message.error as { en?: string; message?: string };
            console.error(`flowie: ${error.en ?? error.message}`);
            socket.end();
            process.exit(1);
         }
      }
   });
}

if (require.main === module) void main();

// What a step of a flow that may only read is allowed to do, decided by the app and not by what the agent was told (DTD-2426). It is a list
// of what is allowed, and anything else is refused without asking anyone: read and search files in the step's folder, look at the project's
// commits, and the few `flowie` commands a worker reports with. Each engine asks here before a tool runs (chat-claude.ts, chat-codex.ts), and
// so does every request for permission (daemon.ts).
// VI: Bước chỉ được đọc trong một quy trình thì được làm gì, do app quyết chứ không dựa vào lời dặn agent (DTD-2426). Đây là danh sách những gì
// VI: được phép, mọi thứ khác bị từ chối mà không hỏi ai: đọc và tìm file trong thư mục của bước, xem các commit của dự án, và vài lệnh
// VI: `flowie` mà worker dùng để báo cáo. Mỗi engine hỏi ở đây trước khi một công cụ chạy (chat-claude.ts, chat-codex.ts), và mọi yêu cầu xin
// VI: quyền cũng vậy (daemon.ts).
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { parse } from '../cli';
import { textOf } from './attachments';
import { inFolder } from './chat-acp';
import { PM_COMMANDS } from './flow-plan';
import { flowieMay, plainWords } from './flowie-command';
import { git } from './git';
import { cliRuntime } from './node-path';
import type { AgentId } from './types';

// The agents whose own program was seen to be held by these rules, tried with settings that allow everything. A step that may only read runs
// without the person's word first only with one of these. OpenCode and Antigravity are refused the same things, which is not shown for every version of theirs.
// VI: Các agent mà chương trình thật đã được thử là bị giữ bởi các luật này, kể cả với cài đặt cho phép tất cả. Chỉ với những agent này thì bước
// VI: chỉ đọc mới được chạy mà không cần người dùng đồng ý trước. OpenCode và Antigravity bị từ chối cùng những thứ đó, nhưng chưa chứng minh được cho mọi phiên bản của chúng.
export const HELD_TO_READING: readonly AgentId[] = ['claude', 'codex'];

// Who reads, by the `flowie` commands they have (flowie-command.ts): the words here are what the agent is told of them.
// VI: Ai đang đọc, xét theo các lệnh `flowie` họ có (flowie-command.ts): lời ở đây là điều agent được cho biết về chúng.
const COMMANDS = {
   worker: '`flowie worker done`, `flowie send --to coordinator`, `flowie check` and `flowie skills get`',
   pm: `${Object.keys(PM_COMMANDS).map((name) => `\`flowie ${name}\``).join(', ')} and \`flowie skills get\``,
};
export type Reader = keyof typeof COMMANDS;

export const refused = (reader: Reader = 'worker') => [
   'You may only read here, and Flowie refuses everything else.',
   `Allowed: reading and searching files of this folder${reader === 'pm' ? ', and reading a file the person attached, by its exact path' : ''}; \`git diff\`, \`git log\`, \`git show\`, \`git grep -e <text>\` and \`git ls-tree -r --name-only\`, each at a commit, such as \`git diff <commit> <commit> -- <path>\` or \`git show <commit>:<path>\`;`,
   `${COMMANDS[reader]}.`,
   'One plain command at a time: no pipes, no redirection and no variables. Inside quotes, leave out backticks, `$` and a backslash before a quote.',
].join(' ');

// A path the agent names, by where it really leads. What lies outside by its letters alone is refused before the disk is touched, as a
// `\\server\share` would reach out to that server. VI: Đường dẫn agent nêu, xét theo nơi nó thật sự dẫn tới. Đường dẫn nằm ngoài ngay từ cách
// VI: viết thì bị từ chối trước khi chạm tới đĩa, vì `\\server\share` sẽ gọi ra máy chủ đó.
function within(folder: string, named: unknown) {
   if (typeof named !== 'string' || !named) return false;
   const file = resolve(folder, named);
   const from = relative(folder, file);
   return !isAbsolute(from) && !/^\.\.([\\/]|$)/.test(from) && existsSync(file) && inFolder(folder, file);
}
const isRoot = (folder: string, named: unknown) => typeof named === 'string' && relative(folder, resolve(folder, named)) === '';

// Commits are named by their id or from HEAD. With one of those first, git never takes its words for two files outside the repository to
// compare. The flags are listed, for others write a file (`--output`) or run a program (`-O`, `--ext-diff`).
// VI: Commit được nêu bằng id hoặc tính từ HEAD. Có một commit đứng trước thì git không bao giờ hiểu các từ của lệnh là hai file ngoài repository cần
// VI: so sánh. Cờ phải có trong danh sách, vì cờ khác có thể ghi file (`--output`) hay chạy chương trình (`-O`, `--ext-diff`).
const COMMIT = '(?:HEAD|[0-9a-f]{7,40})(?:[~^]\\d{0,3})*';
const COMMITS = new RegExp(`^${COMMIT}(?:\\.{2,3}${COMMIT})?$`);
const FILE_AT = new RegExp(`^${COMMIT}:[^:]*$`);
const FLAG = /^(--stat|--numstat|--name-only|--name-status|--oneline|--no-color|--reverse|-U\d{1,4}|-n\d{1,4}|-\d{1,4})$/;
const FLAGS: Record<string, RegExp> = { diff: FLAG, log: FLAG, show: FLAG, grep: /^-[nilwFE]+$/, 'ls-tree': /^(-r|--name-only)$/ };

function gitReads([command = '', ...rest]: string[]) {
   const flags = Object.hasOwn(FLAGS, command) && FLAGS[command];
   if (!flags) return false;
   const end = rest.indexOf('--');
   let commits = 0;
   for (let at = 0; at < (end < 0 ? rest.length : end); at += 1) {
      const word = rest[at]!;
      if (command === 'grep' && word === '-e') at += 1;
      else if (COMMITS.test(word) || (command === 'show' && FILE_AT.test(word))) commits += 1;
      else if (!flags.test(word)) return false;
   }
   return commits > 0;
}

// Whether one command, as the words a shell would hand to the program, only reads. VI: Một lệnh, dưới dạng các từ mà shell trao cho chương trình, có chỉ đọc không.
export function commandReads([program, ...args]: string[], folder: string, reader: Reader = 'worker') {
   if (program === 'git') return gitReads(args);
   if (program !== 'flowie') return false;
   const asked = parse(args);
   // A file it sends on must be one it could read. VI: File nó gửi đi phải là file nó đọc được.
   return flowieMay(asked, reader) && Object.entries(asked.options).every(([key, value]) => !key.endsWith('-file') || within(folder, value));
}

export function onlyReads(toolName: string, input: Record<string, unknown>, folder: string, reader?: Reader) {
   switch (toolName) {
      case 'Read':
         return within(folder, input.file_path);
      case 'Glob':
         if (typeof input.pattern !== 'string' || /^([\\/~]|[A-Za-z]:)|(^|[\\/{,])\.\.([\\/},]|$)/.test(input.pattern)) return false;
      // falls through
      case 'Grep':
         return !input.path || isRoot(folder, input.path) || within(folder, input.path);
      case 'Bash': {
         // Only from the folder itself: one below may be a bare repository someone committed, with settings that run programs.
         // VI: Chỉ từ chính thư mục đó: một thư mục con có thể là bare repository ai đó đã commit, với cài đặt chạy chương trình.
         const words = !input.cwd || isRoot(folder, input.cwd) ? plainWords(String(input.command ?? '')) : undefined;
         return !!words && commandReads(words, folder, reader);
      }
      default:
         return false;
   }
}

// The one tool of an agent that has no other (chat-codex.ts): Flowie runs the command itself, with no shell between.
// VI: Công cụ duy nhất của agent không có công cụ nào khác (chat-codex.ts): Flowie tự chạy lệnh, không qua shell.
export const READ_TOOL = 'read_only_command';
export const readTool = (reader?: Reader) => ({
   type: 'function',
   name: READ_TOOL,
   description: `Runs one command in the project folder and returns what it prints. ${refused(reader)}${reader === 'pm' ? ' Read an attached file with ["cat","<its exact path>"]; only plain text can be read so.' : ''}`,
   inputSchema: {
      type: 'object',
      properties: {
         command: { type: 'array', items: { type: 'string' }, description: 'The program and its arguments, one word each, such as ["git","show","HEAD:README.md"]. No shell reads them, so nothing needs quoting.' },
         from: { type: 'integer', description: 'The first line of the output to return, from 1. Use it to read on when an answer was cut.' },
      },
      required: ['command'],
      additionalProperties: false,
   },
});
const MOST_OUTPUT = 60_000;
function part(out: string, from: unknown) {
   const text = out.split('\n').slice(Math.max(0, (Number(from) || 1) - 1)).join('\n');
   if (text.length <= MOST_OUTPUT) return text || '(no output)';
   const shown = text.slice(0, MOST_OUTPUT).split('\n').length;
   return `${text.slice(0, MOST_OUTPUT)}\n(cut here; read on with "from": ${Math.max(1, Number(from) || 1) + shown - 1})`;
}

// `given`: whether a path is a file the person attached. VI: `given`: đường dẫn có phải file người dùng đã đính kèm không.
export async function runReading(asked: unknown, folder: string, env: Record<string, string | undefined>, reader?: Reader, given?: (path: unknown) => boolean): Promise<{ ok: boolean; text: string }> {
   const { command, from } = (asked ?? {}) as { command?: unknown; from?: unknown };
   if (Array.isArray(command) && command.length === 2 && command[0] === 'cat' && given?.(command[1])) {
      const text = textOf(command[1]);
      return text === undefined ? { ok: false, text: 'This file is not plain text, so it cannot be read here. Tell the person so, and that they can paste its text or let Claude be the PM.' } : { ok: true, text: part(text, from) };
   }
   if (!Array.isArray(command) || !command.every((word): word is string => typeof word === 'string') || !commandReads(command, folder, reader)) return { ok: false, text: refused(reader) };
   try {
      const out = command[0] === 'git' ? await git(folder, ...command.slice(1)) : await runFlowie(command.slice(1), folder, env);
      return { ok: true, text: part(out, from) };
   } catch (cause) {
      return { ok: false, text: (cause as Error).message.slice(0, 4000) };
   }
}

function runFlowie(args: string[], cwd: string, env: Record<string, string | undefined>) {
   const [program = '', ...first] = cliRuntime().runtime;
   return new Promise<string>((done, failed) => {
      execFile(program, [...first, ...args], { cwd, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) =>
         error ? failed(new Error(`${stderr}${stdout}`.trim() || error.message)) : done(stdout)
      );
   });
}

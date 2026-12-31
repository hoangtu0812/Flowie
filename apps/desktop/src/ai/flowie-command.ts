// Reads one shell command an agent wants to run, for the rules that let some of Flowie's own through without asking (daemon.ts).
// VI: Đọc một lệnh shell mà agent muốn chạy, cho các luật cho một số lệnh của chính Flowie đi qua mà không hỏi (daemon.ts).
import { parse } from '../cli';
import { PM_COMMANDS } from './flow-plan';

// Whether a shell would run or read more than the one command it seems to be: chaining, redirection, `(…)`, and a
// substitution, which works inside double quotes too. A quote behind a backslash, a “curly” quote on Windows (PowerShell
// takes it for a plain one) and a quote left open are refused, as the shell would see other words than this does.
// `strict` also refuses variables. VI: Shell có chạy hay đọc nhiều hơn đúng một lệnh trông thấy không: lệnh nối, chuyển
// VI: hướng, `(…)`, và thay thế lệnh, thứ chạy cả trong dấu nháy kép. Dấu nháy sau gạch ngược, dấu nháy “cong” trên Windows
// VI: (PowerShell coi như nháy thường) và dấu nháy chưa đóng bị từ chối, vì shell sẽ hiểu các từ khác với ở đây. `strict` từ
// VI: chối cả biến.
function runsMore(command: string, strict = false) {
   if (process.platform === 'win32' && /[\u2018-\u201e]/.test(command)) return true;
   let quote = '';
   for (let at = 0; at < command.length; at += 1) {
      const char = command[at];
      const next = command[at + 1] ?? '';
      if (quote === "'") {
         if (char === quote) quote = '';
         continue;
      }
      if (char === '`' || (char === '\\' && /["'\\\n]/.test(next)) || (char === '$' && (strict || /[({[]/.test(next)))) return true;
      if (quote) {
         if (char === quote) quote = '';
      } else if (char === '"' || char === "'") quote = char;
      else if (/[;&|<>()\r\n]/.test(char)) return true;
   }
   return !!quote;
}

// The command inside `/bin/zsh -lc '…'`, as Codex shows the commands it wants to run. VI: Lệnh nằm trong `/bin/zsh -lc '…'`, cách Codex hiện lệnh nó muốn chạy.
export function unwrapped(command: string) {
   const [shell, flag, inner, ...more] = runsMore(command) ? [] : wordsOf(command);
   return inner && !more.length && /(^|\/)(zsh|bash|sh)$/.test(shell) && /^-l?c$/.test(flag) ? inner : command;
}

// Flowie's own guides, which any agent may read without asking: the text ships with the app, and a worker told to read one
// would otherwise stop there until somebody came. It takes one plain command and nothing else the shell would run or expand.
// VI: Hướng dẫn của chính Flowie, agent nào cũng đọc được mà không cần hỏi: chữ đi kèm app, và nếu không thì worker được dặn đọc
// VI: sẽ dừng ở đó tới khi có người vào. Chỉ nhận đúng một lệnh thường, không có gì khác để shell chạy hay khai triển.
export function readsGuide(toolName: string, input: Record<string, unknown>) {
   const asked = flowieOnly(toolName, input);
   return !!asked && guideOnly(asked);
}
type Asked = ReturnType<typeof parse>;
function guideOnly({ words, options }: Asked) {
   if (words[0] !== 'skills' || Object.keys(options).some((key) => key !== 'json')) return false;
   return (words[1] === 'get' && words.length === 3) || (words[1] === 'list' && words.length === 2);
}

// What `flowie` is asked when the command is that one program and nothing more. VI: `flowie` được nhờ gì, khi lệnh chỉ gồm đúng chương trình đó.
function flowieOnly(toolName: string, input: Record<string, unknown>) {
   const [program, ...args] = (toolName === 'Bash' && plainWords(String(input.command ?? ''))) || [];
   return program === 'flowie' ? parse(args) : undefined;
}

// The words of a command that is one plain program and nothing the shell would run or expand; undefined for any other.
// VI: Các từ của một lệnh chỉ gồm một chương trình thường, không có gì để shell chạy hay khai triển; lệnh khác thì undefined.
export function plainWords(given: string) {
   const command = unwrapped(given.trim());
   return runsMore(command, true) || !/^[\p{L}\p{N} :.,@/+=_-]*$/u.test(command.replace(/"[^"]*"|'[^']*'/g, '')) ? undefined : wordsOf(command);
}

// The few commands a run of a flow goes on by, which the person allowed by starting it (DTD-2281): the lead starts its steps and says
// where it stands, a step's worker reports. Flowie itself decides what each may do (flow-runs.ts). A file is taken only from the folder
// the agent works in, so nothing it could not read is passed on.
// VI: Vài lệnh mà một lần chạy quy trình cần để đi tiếp, người dùng đã cho phép khi bắt đầu nó (DTD-2281): trưởng nhóm mở các bước và
// VI: xem đang ở đâu, worker của một bước báo cáo. Flowie tự quyết mỗi lệnh được làm gì (flow-runs.ts). File chỉ được lấy trong thư
// VI: mục agent đang làm, để không thứ gì nó không đọc được lại được chuyển đi.
// The PM of a room has the commands of PM_COMMANDS with the options written there, and none that takes a file (flow-pm.ts). VI: PM của phòng có các lệnh trong PM_COMMANDS với đúng tuỳ chọn ghi ở đó, và không lệnh nào nhận file (flow-pm.ts).
// Any other chat may ask to start one, as Flowie then looks at what the person wrote (flow-ask.ts). VI: Chat khác thì được xin bắt đầu, vì khi đó Flowie xem người dùng đã viết gì (flow-ask.ts).
type Role = 'lead' | 'worker' | 'chat' | 'pm';
export function runsFlow(toolName: string, input: Record<string, unknown>, role: Role) {
   const asked = flowieOnly(toolName, input);
   return !!asked && goesOn(asked, role);
}
// Either of the two, for words no shell has read. VI: Một trong hai loại trên, cho các từ chưa qua shell nào.
export const flowieMay = (asked: Asked, role: Role) => guideOnly(asked) || goesOn(asked, role);
function goesOn({ words, options }: Asked, role: Role) {
   const command = words.slice(0, words[0] === 'send' ? 1 : 2).join(' ');
   const taken: Record<string, string[]> =
      role === 'lead'
         ? { 'run show': [], 'run skip': ['why'], 'run done': ['summary'], 'run open': [], 'worker start': ['step', 'task', 'task-file', 'name', 'worktree', 'request-id'], 'worker list': [], send: ['to', 'type', 'text', 'text-file'], check: [] }
         : role === 'pm'
           ? Object.fromEntries(Object.entries(PM_COMMANDS).map(([name, usage]) => [name, [...usage.matchAll(/--([a-z-]+)/g)].map(([, key]) => key!)]))
         : role === 'chat'
           ? { 'run start': ['task', 'flow'] }
           : { 'worker done': ['summary', 'summary-file', 'verdict'], send: ['to', 'type', 'text', 'text-file'], check: [] };
   if (!Object.hasOwn(taken, command) || (command === 'worker start' && !options.step) || (role === 'worker' && command === 'send' && options.to !== 'coordinator')) return false;
   return Object.entries(options).every(([key, value]) => key === 'json' || (taken[command]!.includes(key) && (!key.endsWith('-file') || (typeof value === 'string' && !/^([\\/~]|[A-Za-z]:)|(^|[\\/])\.\.([\\/]|$)/.test(value)))));
}

// What a bot is told then. VI: Lời bot nhận được khi đó.
export const NO_MERGE = 'Only the person merges a job, with the Merge button in Flowie. Do not merge and do not push to the main branch: commit in your worktree, finish your step, and Flowie does the rest.';
// A command of a job's bot that would merge, or push into the main branch, which only the person's button does (DTD-2430). It is one more
// layer and no fence: a script, a variable or `eval` gets past it, so the branch has to be protected on GitHub or Azure DevOps.
// VI: Lệnh của bot trong một việc mà sẽ gộp, hoặc đẩy vào nhánh chính, điều chỉ nút bấm của người dùng được làm (DTD-2430). Đây là một lớp
// VI: thêm chứ không phải hàng rào: script, biến hay `eval` lách được, nên nhánh cần được khoá trên GitHub hoặc Azure DevOps.
// A plain `git push` is let through: the worktrees Flowie makes follow no branch (`--no-track` in git.ts), so it cannot lead to the main one
// unless the bot has set that itself.
// VI: `git push` trơn được cho qua: worktree do Flowie tạo không theo nhánh nào (`--no-track` trong git.ts), nên nó không thể dẫn vào nhánh
// VI: chính trừ khi bot tự đặt như vậy.
export function mergesItself(toolName: string, input: Record<string, unknown>, main?: string): boolean {
   if (toolName !== 'Bash' && toolName !== 'PowerShell') return false;
   // A line broken with `\` or a backtick is one line. VI: Dòng ngắt bằng `\` hay dấu huyền vẫn là một dòng.
   const whole = String(input.command ?? '').trim().replace(/[\\`]\r?\n/g, ' ');
   // What a shell is given to run, as in `bash -lc '…'` or `powershell -Command "…"`. VI: Thứ được đưa cho một shell chạy, như `bash -lc '…'` hay `powershell -Command "…"`.
   const inner = /(?:^|[\s\\/])(?:bash|zsh|sh|pwsh|powershell|cmd)(?:\.exe)?["']?\s[^"']*?(?:-l?c|-command|\/c)\s+(["'])([\s\S]*)\1/i.exec(whole)?.[2];
   if (inner && mergesItself(toolName, { command: inner }, main)) return true;
   // Quoted text with a space is a message, not a word of the command, unless it is the path of the program. VI: Đoạn trong nháy có dấu cách là lời nhắn, không phải từ của lệnh, trừ khi đó là đường dẫn của chương trình.
   const command = whole.replace(/"[^"]*\s[^"]*"|'[^']*\s[^']*'/g, (said) => /[\\/](gh|az|git)(?:\.\w+)?.$/i.exec(said)?.[1] ?? '_');
   return command.split(/[;&|\r\n()]+/).some((part) => {
      const words = wordsOf(part);
      const at = words.findIndex((word) => /^(.*[\\/])?(gh|az|git)(\.exe|\.cmd)?$/i.test(word));
      if (at < 0) return false;
      const [program, args] = [/(gh|az|git)(\.\w+)?$/i.exec(words[at]!)![1]!.toLowerCase(), words.slice(at + 1)];
      const has = (...all: string[]) => all.every((word) => args.includes(word));
      if (program === 'gh') return has('pr', 'merge') || (args[0] === 'api' && args.some((word) => /\/(merge|merges)$|mergePullRequest|enablePullRequestAutoMerge/.test(word)));
      if (program === 'az') return has('repos', 'pr') && (args.some((word) => /^completed$|^--status=completed$/i.test(word)) || args.some((word, index) => /^--auto-complete(=true)?$/i.test(word) && !/^false$/i.test(args[index + 1] ?? '')));
      const push = args.indexOf('push');
      if (push < 0) return false;
      const rest = args.slice(push + 1);
      return rest.some((word) => ['--all', '--mirror', '--branches'].includes(word)) || rest.some((word) => !word.startsWith('-') && [main, 'main', 'master'].includes(word.replace(/^\+/, '').split(':').at(-1)!.replace(/^refs\/heads\//, '')));
   });
}

// The command's words with their quotes taken off. VI: Các từ của lệnh, đã bỏ dấu nháy.
function wordsOf(command: string) {
   const words: string[] = [];
   let word = '';
   let quote = '';
   let started = false;
   for (const char of command) {
      if (quote) {
         if (char === quote) quote = '';
         else word += char;
      } else if (char === '"' || char === "'") {
         quote = char;
         started = true;
      } else if (/\s/.test(char)) {
         if (started || word) words.push(word);
         word = '';
         started = false;
      } else word += char;
   }
   if (started || word) words.push(word);
   return words;
}

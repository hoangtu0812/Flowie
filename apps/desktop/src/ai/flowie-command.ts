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

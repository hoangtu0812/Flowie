// What a command printed, read into a short list: git status, git log, a type check, a lint or a test run. A line it does not know
// means no list at all, so nothing is ever left out unsaid; before a test run's report the lines stay as printed. The text is not trusted:
// it only becomes words to draw. No Node or DOM here: the tests load it too.
// VI: Đọc phần một lệnh in ra thành danh sách ngắn: git status, git log, kiểm tra kiểu, lint hoặc lệnh test. Có dòng không hiểu thì không
// VI: tạo danh sách, nên không bao giờ lặng lẽ bỏ sót; phần in trước báo cáo của lệnh test vẫn giữ nguyên. Chữ này không đáng tin: nó chỉ
// VI: thành chữ để vẽ. Không có Node hay DOM: test cũng nạp file này.
export const KINDS = ['status', 'log', 'types', 'lint', 'tests'] as const;
export type Kind = (typeof KINDS)[number];
type Tone = 'good' | 'bad' | 'warn' | 'dim';
type Words = { vi: string; en: string };
// `under` is a second line, or goes to the right where there is no room for one; `details` are lines of the text itself, shown while there is room.
// VI: `under` là dòng thứ hai, hoặc nằm bên phải khi không đủ chỗ; `details` là các dòng của chính chữ gốc, hiện khi còn chỗ.
export type Row = { mark?: string; tone?: Tone; text: string; side?: Words; under?: string; at?: number; details?: string[] };
// `from` is the first line of the output that the list stands for. VI: `from` là dòng đầu tiên của kết quả mà danh sách thay cho.
export type Readable = { kind: Kind; from: number; sums: [Words, Tone?][]; rows: Row[] };

// The rows of a text that the list covers: all of them, or only the last ones where it would leave a hole of more than a few. The text
// before it stays as printed then, and the list stands at the end, right above the next prompt, as a summary does.
// VI: Các hàng của chữ gốc mà danh sách phủ lên: tất cả, hoặc chỉ những hàng cuối khi phủ hết sẽ để lại khoảng trống lớn. Khi đó chữ phía
// VI: trước giữ nguyên, và danh sách đứng ở cuối, ngay trên dấu nhắc kế tiếp, như một phần tóm tắt.
const HOLE = 6;
export const coverOf = ({ height }: Layout, room: number) => (room - Math.ceil(height * 1.15) > HOLE ? Math.ceil(height * 1.15) : room);
// How the list fits in the rows its text had: with as many details as there is room for, with two lines for a row, with one, or not at all, as
// then the text is the shorter one. VI: Danh sách nằm vừa số hàng của chữ gốc thế nào: kèm số dòng chi tiết còn chỗ cho phép, mỗi mục hai
// VI: hàng, một hàng, hoặc không vừa, vì khi đó chữ gốc ngắn hơn.
export const MOST = 100;
const MOST_DETAILS = 12;
export type Layout = { two: boolean; details: number; height: number };
export function layoutOf({ rows }: Readable, room: number): Layout | undefined {
   if (room < 3) return undefined;
   const shown = rows.slice(0, MOST);
   const height = (two: boolean, details: number) => shown.reduce((all, row) => all + 1 + (two && row.under ? 1 : 0) + Math.min(details, row.details?.length ?? 0), 1 + Number(rows.length > MOST));
   for (let details = Math.min(MOST_DETAILS, Math.max(0, ...shown.map((row) => row.details?.length ?? 0))); details >= 0; details--) {
      if (height(true, details) <= room) return { two: true, details, height: height(true, details) };
   }
   return height(false, 0) <= room ? { two: false, details: 0, height: height(false, 0) } : undefined;
}

const same = (text: string): Words => ({ vi: text, en: text });
const errors = (count: number): Words => ({ vi: `${count} lỗi`, en: `${count} ${count === 1 ? 'error' : 'errors'}` });

const MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const RUNNERS = new Set(['npx', 'pnpx', 'bunx', 'uvx', 'time', 'sudo']);
const PROGRAMS: Record<string, Kind> = { tsc: 'types', 'vue-tsc': 'types', eslint: 'lint', vitest: 'tests', jest: 'tests', pytest: 'tests' };
const VALUED = new Set(['-F', '--filter', '-C', '--dir', '--prefix', '--workspace', '--cwd', '-c']);

// The kind of result a command prints. Joined commands and those that write to a file have none, as what is on the screen is not one
// program's alone; neither has one that the shell reported cut at 300 letters.
// VI: Loại kết quả một lệnh in ra. Lệnh nối và lệnh ghi ra file thì không có, vì chữ trên màn hình không của riêng một chương trình; lệnh bị
// VI: shell báo cắt ở 300 ký tự cũng vậy.
export function kindOf(command: string): Kind | undefined {
   const said = command.trim().replace(/\s+2>&1$/, '');
   if (said.length >= 300 || /[|;<>&`]|\$\(/.test(said)) return undefined;
   const words = said.split(/\s+/);
   const flags = () => {
      while (words[0]?.startsWith('-')) if (VALUED.has(words.shift()!)) words.shift();
   };
   while (words.length) {
      const program = words.shift()!.replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|ps1)$/i, '');
      if (/^\w+=/.test(program)) continue;
      if (RUNNERS.has(program)) flags();
      else if (MANAGERS.has(program)) {
         flags();
         const runs = /^run(-script)?$/.test(words[0] ?? '');
         if (runs || /^(exec|dlx|x)$/.test(words[0] ?? '')) words.shift();
         flags();
         const script = words[0] ?? '';
         if (!runs && PROGRAMS[script]) return PROGRAMS[script];
         if (/^t(ests?)?([:._-]|$)|[:._-]tests?$/.test(script)) return 'tests';
         if (/^lint([:._-]|$)/.test(script)) return 'lint';
         if (/^(tsc|types?|type-?check|check[:-]types?)([:._-]|$)/.test(script)) return 'types';
         if (runs) return undefined;
      } else if (/^py(thon)?[\d.]*$/.test(program) && words[0] === '-m') words.shift();
      else if (program === 'git') {
         flags();
         return words[0] === 'status' || words[0] === 'log' ? words[0] : undefined;
      } else return program === 'node' ? (words.includes('--test') ? 'tests' : undefined) : PROGRAMS[program];
   }
}

// What npm, pnpm and yarn say around a script. VI: Những gì npm, pnpm và yarn nói quanh một script.
const AROUND = /^(> |\$ |npm (error|ERR!|warn|notice)|\s*ELIFECYCLE\b|\s*WARN\b|yarn run v|Done in |error Command failed|info Visit )/;

export function readResult(command: string, output: string): Readable | undefined {
   const kind = kindOf(command);
   const lines = output.split('\n');
   const read = kind && { status, log, types, lint, tests }[kind](lines);
   return read && { kind, from: 0, ...read };
}
type Read = Omit<Readable, 'kind' | 'from'> & { from?: number };

const STATES: Record<string, [string, Tone]> = { modified: ['M', 'warn'], 'new file': ['A', 'good'], deleted: ['D', 'bad'], renamed: ['R', 'warn'], copied: ['C', 'good'], typechange: ['T', 'warn'] };
const SECTIONS: Record<string, 'staged' | 'changed' | 'new' | 'unmerged'> = {
   'Changes to be committed:': 'staged', 'Changes not staged for commit:': 'changed', 'Untracked files:': 'new', 'Unmerged paths:': 'unmerged',
};
const COUNTED = {
   staged: { vi: 'đã stage', en: 'staged' },
   changed: { vi: 'đã sửa', en: 'changed' },
   new: { vi: 'file mới', en: 'new' },
   unmerged: { vi: 'xung đột', en: 'in conflict' },
};
function status(lines: string[]): Read | undefined {
   let section: keyof typeof COUNTED | undefined;
   let branch = '';
   const place: string[] = [];
   const rows: Row[] = [];
   const counts = { staged: 0, changed: 0, new: 0, unmerged: 0 };
   for (const line of lines) {
      const file = /^(?:\t| {4,})(.+)$/.exec(line)?.[1];
      if (SECTIONS[line]) section = SECTIONS[line];
      else if (file && section) {
         const [, state = '', path = file] = section === 'new' ? [] : (/^([a-z ]+):\s+(.+)$/.exec(file) ?? []);
         const [mark, tone]: [string, Tone] | [] = section === 'new' ? ['?', 'dim'] : section === 'unmerged' ? ['!', 'bad'] : (STATES[state] ?? []);
         if (!mark) return undefined;
         counts[section]++;
         rows.push({ mark, tone, text: path, ...(section === 'staged' ? { side: COUNTED.staged } : section === 'unmerged' ? { side: same(state) } : {}) });
      } else {
         const on = /^(?:On branch |HEAD detached (?:at|from) )(.+)$/.exec(line)?.[1];
         const [, way, by] = /^Your branch is (ahead of|behind) '.+' by (\d+) commits?/.exec(line) ?? [];
         const both = /^and have (\d+) and (\d+) different commits each/.exec(line);
         if (on) branch = on;
         else if (way) place.push(`${way === 'behind' ? '↓' : '↑'}${by}`);
         else if (both) place.push(`↑${both[1]}`, `↓${both[2]}`);
         else if (!/^$|^ {2}\(|^Your branch (is up to date with|and) |^You have unmerged paths\.$|^No commits yet$|^(nothing|no changes) (added )?to commit|^nothing added to commit/.test(line)) return undefined;
      }
   }
   if (!branch) return undefined;
   const sums = (Object.keys(counts) as (keyof typeof counts)[]).filter((one) => counts[one]).map((one): [Words, Tone?] => [{ vi: `${counts[one]} ${COUNTED[one].vi}`, en: `${counts[one]} ${COUNTED[one].en}` }, one === 'unmerged' ? 'bad' : 'dim']);
   return { sums: [[same([branch, ...place].join(' '))], ...(sums.length ? sums : [[{ vi: 'không có thay đổi', en: 'clean' }, 'good'] as [Words, Tone]])], rows };
}

function log(lines: string[]): Read | undefined {
   const all: { hash: string; refs: string; author: string; date: string; words: string[] }[] = [];
   for (const line of lines) {
      const [, hash, refs = ''] = /^commit ([0-9a-f]{40,64})(?: \((.+)\))?$/.exec(line) ?? [];
      const now = all.at(-1);
      const [, field, value] = /^(Author|Date): +(.*)$/.exec(line) ?? [];
      if (hash) {
         // Read back in the pager, the screen has a page twice. VI: Xem ngược trong pager thì màn hình có một trang hai lần.
         if (all.some((one) => one.hash === hash)) return undefined;
         all.push({ hash, refs, author: '', date: '', words: [] });
      } else if (!now) return undefined;
      else if (field === 'Author') now.author = value!.replace(/ <[^>]*>$/, '');
      else if (field === 'Date') now.date = value!;
      else if (/^ {4}/.test(line)) now.words.push(line.trim());
      else if (line && !/^Merge: /.test(line)) return undefined;
   }
   if (!all.length) return undefined;
   return {
      sums: [[{ vi: `${all.length} commit`, en: `${all.length} ${all.length === 1 ? 'commit' : 'commits'}` }]],
      rows: all.map(({ hash, refs, author, date, words }) => ({ text: words.find(Boolean) ?? '…', details: words.slice(1).filter(Boolean), under: [hash.slice(0, 7), author, refs].filter(Boolean).join(' · '), at: Date.parse(date) || undefined })),
   };
}

function types(lines: string[]): Read | undefined {
   const rows: Row[] = [];
   let found: number | undefined;
   for (const line of lines) {
      const [, file, row, column, code, text] = /^(\S.*?)[:(](\d+)[:,](\d+)(?:\)?:| -) error (TS\d+): (.+)$/.exec(line) ?? [];
      const whole = /^error (TS\d+): (.+)$/.exec(line);
      const count = /^Found (\d+) errors?/.exec(line);
      if (file) rows.push({ text: text!, under: `${file}:${row}:${column} · ${code}`, details: [] });
      else if (whole) rows.push({ text: whole[2]!, under: whole[1] });
      else if (count) found = Number(count[1]);
      else if (!/^(\s*$|\s|\d+(\s|$)|~|\.\.\.|Errors {2}Files)/.test(line) && !AROUND.test(line)) return undefined;
      else if (line.trim() && found === undefined && !AROUND.test(line)) rows.at(-1)?.details?.push(line);
   }
   if (!rows.length || (found !== undefined && found !== rows.length)) return undefined;
   const files = new Set(rows.map(({ under }) => under!.split(':')[0])).size;
   return { sums: [[errors(rows.length), 'bad'], [{ vi: `trong ${files} file`, en: `in ${files} ${files === 1 ? 'file' : 'files'}` }, 'dim']], rows };
}

function lint(lines: string[]): Read | undefined {
   const rows: Row[] = [];
   let file = '';
   let total: number[] | undefined;
   for (const line of lines) {
      const [, place, level, rest] = /^ +(\d+:\d+) +(error|warning) +(.+)$/.exec(line) ?? [];
      const sum = /^✖ (\d+) problems? \((\d+) errors?, (\d+) warnings?\)/.exec(line);
      if (place) {
         const [text, rule = ''] = rest!.split(/ {2,}(?=\S+$)/);
         rows.push({ mark: level === 'error' ? '✕' : '!', tone: level === 'error' ? 'bad' : 'warn', text: text!, side: same([`${file.replace(/^.*[\\/]/, '')}:${place}`, rule].filter(Boolean).join(' · ')) });
      } else if (sum) total = sum.slice(1).map(Number);
      else if (/^(\/|[A-Za-z]:[\\/]).+/.test(line)) file = line;
      else if (line && !/^ +\d+ errors? and \d+ warnings? potentially fixable|^ESLint found too many warnings/.test(line) && !AROUND.test(line)) return undefined;
   }
   if (!total || total[0] !== rows.length) return undefined;
   const [, bad, soft] = total;
   return { sums: [...(bad ? [[errors(bad), 'bad'] as [Words, Tone]] : []), ...(soft ? [[{ vi: `${soft} cảnh báo`, en: `${soft} ${soft === 1 ? 'warning' : 'warnings'}` }, 'warn'] as [Words, Tone]] : [])], rows };
}

// Each runner ends with a report: its counts, and what failed with the reason. `once` is the line of the counts: two of them, from two
// packages, are left as printed.
// VI: Mỗi công cụ test kết thúc bằng một báo cáo: số lượng, và test nào hỏng kèm lý do. `once` là dòng ghi số lượng: có hai dòng, của
// VI: hai package, thì giữ nguyên.
const RUN: { once: RegExp; time: RegExp; start: RegExp; failed: RegExp }[] = [
   { once: /^ℹ tests \d+$/, time: /^ℹ duration_ms ([\d.]+)$/, start: /^ℹ tests /, failed: /^✖ (?!failing tests:)(.+?)(?: \([\d.]+ms\))?$/ },
   { once: /^ +Tests {2}(.+?)(?: \(\d+\))?$/, time: /^ +Duration {2}([\d.]+m?s)/, start: /^⎯+ Failed (Suites|Tests)|^ Test Files {2}/, failed: /^ FAIL {2}(.+)$/ },
   { once: /^Tests: +(.+), \d+ total$/, time: /^Time: +([\d.]+ m?s)/, start: /^ {2}● (?!Console$)|^Test Suites: /, failed: /^ {2}● (?!Console$)(.+)$/ },
   { once: /^(?:=+ )?((?:\d+ [a-z]+(?:, )?)+) in [\d.]+s/, time: / in ([\d.]+s)(?: \(.+\))?(?: =+)?$/, start: /^=+ (FAILURES|ERRORS|short test summary info) =+$|^(?:=+ )?\d+ [a-z, \d]+ in [\d.]+s/, failed: /^(?:FAILED|ERROR) (.+)$/ },
];
// Lines between two failures, and those about the runner and not the test. VI: Các dòng nằm giữa hai test hỏng, và các dòng nói về công cụ test chứ không về test.
const BETWEEN = /^(test at |⎯|_{3,} |={3,} |Test Suites: )/;
const INSIDE = /^\s+at .*(node:|node_modules|<anonymous>\)$)|^\s+(at async |at new )|^\s+(generatedMessage|code|operator|diff|actual|expected): |^\s*\}$/;
function tests(lines: string[]): Read | undefined {
   for (const { once, time, start, failed } of RUN) {
      const sums = lines.filter((line) => once.test(line));
      if (!sums.length) continue;
      if (sums.length > 1) return undefined;
      const from = lines.findIndex((line) => start.test(line));
      const report = lines.slice(from);
      // Node says each count on its own line, the others on one. VI: Node ghi mỗi số lượng một dòng, các công cụ khác ghi chung một dòng.
      const said = once.exec(sums[0]!)![1] ?? report.flatMap((line) => /^ℹ (\w+) (\d+)$/.exec(line)?.slice(1).reverse().join(' ') ?? []).join(' ');
      const number: Record<string, number> = Object.fromEntries([...said.matchAll(/(\d+) ([a-z]+)/g)].map(([, count, word]) => [word, Number(count)]));
      const sum = (...words: string[]) => words.reduce((all, word) => all + (number[word] ?? 0), 0);
      const [bad, good, rest] = [sum('fail', 'failed', 'cancelled', 'error', 'errors'), sum('pass', 'passed'), sum('skipped', 'todo', 'xfailed', 'deselected')];
      const took = report.map((line) => time.exec(line)?.[1]).find(Boolean);
      const rows = new Map<string, Row>();
      report.forEach((line, index) => {
         const name = failed.exec(line)?.[1];
         if (!name) return;
         const [, test = name, why] = /^(\S+::.+?) - (.+)$/.exec(name) ?? [];
         const part = why ? report.slice(report.findIndex((next) => /^_+ (.+?) _+$/.exec(next)?.[1] === test.split('::').slice(1).join('.')) + 1, index) : report.slice(index + 1);
         const end = part.findIndex((next) => failed.test(next) || start.test(next) || BETWEEN.test(next));
         const lines = part.slice(0, end < 0 ? undefined : end).filter((next) => next.trim() && !INSIDE.test(next)).map((next) => next.replace(/ \{$/, ''));
         const edge = Math.min(...lines.map((next) => next.search(/\S/)));
         const said = lines.map((next) => next.slice(edge));
         rows.set(test, { mark: '✕', tone: 'bad', text: test, under: why ?? said[0], details: why ? said : said.slice(1) });
      });
      if (!bad !== !rows.size) return undefined;
      return {
         from,
         sums: [
            ...(bad ? [[{ vi: `${bad} hỏng`, en: `${bad} failed` }, 'bad'] as [Words, Tone]] : []),
            [{ vi: `${good} đạt`, en: `${good} passed` }, 'good'],
            ...(rest ? [[{ vi: `${rest} bỏ qua`, en: `${rest} skipped` }, 'dim'] as [Words, Tone]] : []),
            ...(took ? [[same(/s$/.test(took) ? took.replace(' ', '') : `${(Number(took) / 1000).toFixed(1)}s`), 'dim'] as [Words, Tone]] : []),
         ],
         rows: [...rows.values()],
      };
   }
}

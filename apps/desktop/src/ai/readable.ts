// What a command printed, read into a short list: git status, git log, a type check, a lint or a test run. A line it does not know
// means no list at all, so nothing is ever left out unsaid; before a test run's report the lines stay as printed. The text is not trusted:
// it only becomes words to draw. No Node or DOM here: the tests load it too.
// VI: Đọc phần một lệnh in ra thành danh sách ngắn: git status, git log, kiểm tra kiểu, lint hoặc lệnh test. Có dòng không hiểu thì không
// VI: tạo danh sách, nên không bao giờ lặng lẽ bỏ sót; phần in trước báo cáo của lệnh test vẫn giữ nguyên. Chữ này không đáng tin: nó chỉ
// VI: thành chữ để vẽ. Không có Node hay DOM: test cũng nạp file này.
import { MORE } from './readable-more';

export const KINDS = ['status', 'log', 'diff', 'branch', 'types', 'lint', 'tests', 'pulls', 'runs', 'docker', 'install', 'files'] as const;
export type Kind = (typeof KINDS)[number];
export type Tone = 'good' | 'bad' | 'warn' | 'dim' | 'info';
export type Words = { vi: string; en: string };
export type Place = { file: string; line: number; column?: number };
// One row of a table, from left to right: a mark or an icon, an id, the round letters of its author, a faint folder, the name, faint words after
// it; at the right what was added and removed, words of their own, and when. `box` stands under it, for a test that failed. `key` is what the app
// finds more about the row by (result-extras.ts). VI: Một hàng của bảng, từ trái sang: dấu hoặc biểu tượng, mã, vòng tròn chữ cái của tác giả, thư
// VI: mục mờ, tên, chữ mờ theo sau; bên phải là số dòng thêm và bớt, chữ riêng, và lúc nào. `box` nằm bên dưới, cho test hỏng. `key` là thứ để
// VI: app tìm thêm thông tin cho hàng (result-extras.ts).
export type Row = {
   mark?: string; tone?: Tone; icon?: 'folder' | 'file'; hash?: string; who?: string; dir?: string; text: string; side?: Words;
   plus?: number; minus?: number; end?: Words; endTone?: Tone; place?: Place; at?: number; key?: string;
   box?: { expected?: string; received?: string; lines: string[]; place?: Place };
};
// `from` is the first line of the output that the table stands for; `tone` is the colour of the bar at its left. The first of `sums` is the
// strong one. `grid` puts the rows in columns, `meter` is how many went well and how many did not.
// VI: `from` là dòng đầu tiên của kết quả mà bảng thay cho; `tone` là màu của vạch bên trái. Câu đầu trong `sums` là câu đậm. `grid` xếp các mục
// VI: thành nhiều cột, `meter` là số đạt và số hỏng.
export type Readable = { kind: Kind; from: number; tone: Tone; sums: [Words, Tone?][]; meter?: [number, number]; grid?: true; rows: Row[] };
export type Read = Omit<Readable, 'kind' | 'from'> & { from?: number };
export type Reader = (lines: string[], command: string) => Read | undefined;
export const MOST = 100;
// How high a table is drawn, in pixels, in a screen of this width: Results.tsx draws each part this high, as the approved mockup has it.
// VI: Bảng được vẽ cao bao nhiêu pixel trong màn hình rộng chừng này: Results.tsx vẽ từng phần đúng chiều cao đó, theo bản mẫu đã duyệt.
export const HEAD = 26;
export const ROW = 27;
export const LEFT = 23;
const [CELL, GAP] = [150, 14];
const [METER, BOX, BOX_LINE] = [17, 23, 19];
export const boxLines = ({ expected, lines, place }: NonNullable<Row['box']>) => Number(expected !== undefined) + lines.length + Number(!!place);
export function heightOf({ rows, meter, grid }: Readable, width: number) {
   const shown = rows.slice(0, MOST);
   const lines = grid ? Math.ceil(shown.length / Math.max(1, Math.floor((width - LEFT + GAP) / (CELL + GAP)))) : shown.length;
   const boxes = shown.reduce((all, { box }) => all + (box ? BOX + BOX_LINE * boxLines(box) : 0), 0);
   return HEAD + (meter ? METER : 0) + ROW * (lines + Number(rows.length > MOST)) + boxes;
}

export const same = (text: string): Words => ({ vi: text, en: text });
export const inFolder = (path: string) => {
   const [, dir = '', text = path] = /^(?!.* -> )(.*[\\/])([^\\/]+[\\/]?)$/.exec(path) ?? [];
   return { ...(dir && { dir }), text };
};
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
         if (!runs && /^(i|install|ci|add)$/.test(script)) return 'install';
         if (runs) return undefined;
      } else if (/^py(thon)?[\d.]*$/.test(program) && words[0] === '-m') words.shift();
      else if (program === 'git') {
         flags();
         return (['status', 'log', 'diff', 'branch'] as const).find((one) => one === words[0]);
      } else if (program === 'gh') return words[1] === 'list' ? ({ pr: 'pulls', run: 'runs' } as const)[words[0] as 'pr' | 'run'] : undefined;
      else if (program === 'docker') return words[0] === 'ps' ? 'docker' : undefined;
      else if (/^(ls|ll|dir|gci|get-childitem)$/i.test(program)) return 'files';
      else return program === 'node' ? (words.includes('--test') ? 'tests' : undefined) : PROGRAMS[program];
   }
}

// What npm, pnpm and yarn say around a script. VI: Những gì npm, pnpm và yarn nói quanh một script.
const AROUND = /^(> |\$ |npm (error|ERR!|warn|notice)|\s*ELIFECYCLE\b|\s*WARN\b|yarn run v|Done in |error Command failed|info Visit )/;

// A command that failed while the list names nothing that did, as a coverage threshold not reached, keeps its text: the list would read as success.
// VI: Lệnh hỏng mà danh sách không nêu được thứ gì hỏng, như chưa đạt ngưỡng coverage, thì giữ chữ gốc: nếu không, danh sách trông như thành công.
export function readResult(command: string, output: string, code = 0): Readable | undefined {
   const kind = kindOf(command);
   const lines = output.split('\n');
   const read = kind && ({ status, log, types, lint, tests, ...MORE } as Record<Kind, Reader>)[kind](lines, command);
   if (!read || (code && kind !== 'types' && !read.rows.some(({ tone }) => tone === 'bad'))) return undefined;
   return { kind, from: 0, ...read };
}

const STATES: Record<string, [string, Tone]> = { modified: ['M', 'warn'], 'new file': ['A', 'good'], deleted: ['D', 'bad'], renamed: ['R', 'warn'], copied: ['C', 'good'], typechange: ['T', 'warn'] };
const SECTIONS: Record<string, 'staged' | 'changed' | 'new' | 'unmerged'> = {
   'Changes to be committed:': 'staged', 'Changes not staged for commit:': 'changed', 'Untracked files:': 'new', 'Unmerged paths:': 'unmerged',
};
const STAGED = { vi: 'đã stage', en: 'staged' };
// Git writes a name with letters outside ASCII as "t\341\273\207p": its bytes, in octal. VI: Git ghi tên có chữ ngoài ASCII thành "t\341\273\207p": các byte của nó, theo hệ bát phân.
const ESCAPES: Record<string, string> = { t: '\t', n: '\n' };
export const spelled = (path: string) =>
   path.replace(/"((?:[^"\\]|\\.)*)"/g, (_all, name: string) =>
      new TextDecoder().decode(Uint8Array.from([...name.matchAll(/\\([0-7]{3})|\\(.)|([^\\])/gu)].flatMap(([, octal, escaped, letter]) => (octal ? [parseInt(octal, 8)] : [...new TextEncoder().encode(letter ?? ESCAPES[escaped!] ?? escaped)])))));
const files = (count: number, vi: string, en: string): Words => ({ vi: `${count} file ${vi}`, en: `${count} ${en}` });
function status(lines: string[]): Read | undefined {
   let section: (typeof SECTIONS)[string] | undefined;
   let branch = '';
   // Asked not to look for new files, so it cannot say there are none. VI: Được yêu cầu không tìm file mới, nên không thể nói là không có.
   let partly = false;
   const place: Words[] = [];
   const rows: Row[] = [];
   const found = { changed: new Set<string>(), new: new Set<string>(), unmerged: new Set<string>() };
   const commits = (vi: string, en: string, count: string) => place.push({ vi: `${vi} ${count} commit`, en: `${count} ${count === '1' ? 'commit' : 'commits'} ${en}` });
   for (const line of lines) {
      const file = /^(?:\t| {4,})(.+)$/.exec(line)?.[1];
      if (SECTIONS[line]) section = SECTIONS[line];
      else if (file && section) {
         const [, state = '', path = file] = section === 'new' ? [] : (/^([a-z ]+):\s+(.+)$/.exec(file) ?? []);
         const [mark, tone]: [string, Tone] | [] = section === 'new' ? ['U', 'good'] : section === 'unmerged' ? ['!', 'bad'] : (STATES[state] ?? []);
         if (!mark) return undefined;
         const name = spelled(path);
         found[section === 'staged' ? 'changed' : section].add(name);
         rows.push({ mark, tone, ...inFolder(name), key: `${section === 'staged' ? 'staged' : 'work'} ${name}`, ...(section === 'staged' ? { side: STAGED } : section === 'unmerged' ? { side: same(state) } : {}) });
      } else {
         const on = /^(?:On branch |HEAD detached (?:at|from) )(.+)$/.exec(line)?.[1];
         const [, way, by] = /^Your branch is (ahead of|behind) '.+' by (\d+) commits?/.exec(line) ?? [];
         const both = /^and have (\d+) and (\d+) different commits each/.exec(line);
         if (/\(use (-u|-u option) to show/.test(line) || /^Untracked files not listed/.test(line)) partly = true;
         if (on) branch = on;
         else if (way) way === 'behind' ? commits('chưa pull', 'to pull', by!) : commits('chưa push', 'to push', by!);
         else if (both) commits('chưa push', 'to push', both[1]!), commits('chưa pull', 'to pull', both[2]!);
         else if (!/^$|^ {2}\(|^Your branch (is up to date with|and) |^You have unmerged paths\.$|^No commits yet$|^(nothing|no changes) (added )?to commit|^Untracked files not listed/.test(line)) return undefined;
      }
   }
   if (!branch) return undefined;
   const { changed, new: fresh, unmerged } = found;
   const counts = [changed.size && files(changed.size, 'đổi', 'changed'), fresh.size && files(fresh.size, 'mới', 'new'), unmerged.size && files(unmerged.size, 'xung đột', 'in conflict')].filter((one) => !!one);
   const all = (lang: keyof Words) => counts.map((one) => one[lang]).join(', ');
   return {
      tone: unmerged.size ? 'bad' : counts.length ? 'warn' : 'good',
      sums: [
         counts.length ? [{ vi: all('vi'), en: all('en') }] : partly ? [same(branch)] : [{ vi: 'Không có thay đổi', en: 'No changes' }],
         ...place.map((one): [Words, Tone] => [one, 'dim']),
         ...(partly ? [[{ vi: 'không xem file mới', en: 'new files not looked for' }, 'dim'] as [Words, Tone]] : []),
      ],
      rows,
   };
}

function log(lines: string[]): Read | undefined {
   const all: { hash: string; refs: string; author: string; date: string; words: string }[] = [];
   for (const line of lines) {
      const [, hash, refs = ''] = /^commit ([0-9a-f]{40,64})(?: \((.+)\))?$/.exec(line) ?? [];
      // As `--oneline` has it, where nothing else comes between. VI: Kiểu của `--oneline`, khi không có gì khác xen vào.
      const [, short, its = '', subject] = (all.at(-1)?.author === undefined || all.at(-1)!.hash.length < 40) && !hash ? (/^([0-9a-f]{7,16}) (?:\(((?:HEAD|tag: |[\w./-]+)[^)]*)\) )?(.+)$/.exec(line) ?? []) : [];
      const now = all.at(-1);
      const [, field, value] = /^(Author|Date): +(.*)$/.exec(line) ?? [];
      if (hash || short) {
         // Read back in the pager, the screen has a page twice. VI: Xem ngược trong pager thì màn hình có một trang hai lần.
         if (all.some((one) => one.hash === (hash ?? short))) return undefined;
         all.push({ hash: (hash ?? short)!, refs: hash ? refs : its, author: '', date: '', words: subject ?? '' });
      } else if (!now || now.hash.length < 40) return undefined;
      else if (field === 'Author') now.author = value!.replace(/ <[^>]*>$/, '');
      else if (field === 'Date') now.date = value!;
      else if (/^ {4}/.test(line)) now.words ||= line.trim();
      else if (line && !/^Merge: /.test(line)) return undefined;
   }
   if (!all.length) return undefined;
   return {
      tone: 'info',
      sums: [[{ vi: `${all.length} commit`, en: `${all.length} ${all.length === 1 ? 'commit' : 'commits'}` }]],
      rows: all.map(({ hash, refs, author, date, words }) => ({ hash: hash.slice(0, 7), key: hash, ...(author && { who: author }), text: words || '…', ...(refs && { side: same(refs) }), at: Date.parse(date) || undefined })),
   };
}

// Of what is said about one error. VI: Trong phần nói về một lỗi.
const MOST_LINES = 6;
function types(lines: string[]): Read | undefined {
   const rows: Row[] = [];
   let found: number | undefined;
   for (const line of lines) {
      const [, file, row, column, code, text] = /^(\S.*?)[:(](\d+)[:,](\d+)(?:\)?:| -) error (TS\d+): (.+)$/.exec(line) ?? [];
      const whole = /^error (TS\d+): (.+)$/.exec(line);
      const count = /^Found (\d+) errors?/.exec(line);
      if (file) rows.push({ mark: '✕', tone: 'bad', text: text!, side: same(code!), place: { file, line: Number(row), column: Number(column) }, box: { lines: [] } });
      else if (whole) rows.push({ mark: '✕', tone: 'bad', text: whole[2]!, side: same(whole[1]!) });
      else if (count) found = Number(count[1]);
      else if (!/^(\s*$|\s|\d+(\s|$)|~|\.\.\.|Errors {2}Files)/.test(line) && !AROUND.test(line)) return undefined;
      else if (line.trim() && found === undefined && !AROUND.test(line)) rows.at(-1)?.box?.lines.push(line);
   }
   if (!rows.length || (found !== undefined && found !== rows.length)) return undefined;
   const files = new Set(rows.flatMap(({ place }) => place?.file ?? [])).size;
   for (const row of rows) {
      row.box?.lines.splice(MOST_LINES);
      if (!row.box?.lines.length) delete row.box;
   }
   return { tone: 'bad', sums: [[errors(rows.length)], ...(files ? [[{ vi: `trong ${files} file`, en: `in ${files} ${files === 1 ? 'file' : 'files'}` }, 'dim'] as [Words, Tone]] : [])], rows };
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
         rows.push({ mark: level === 'error' ? '✕' : '!', tone: level === 'error' ? 'bad' : 'warn', text: text!, ...(rule && { side: same(rule) }), place: { file, line: Number(place.split(':')[0]), column: Number(place.split(':')[1]) } });
      } else if (sum) total = sum.slice(1).map(Number);
      else if (/^(\/|[A-Za-z]:[\\/]).+/.test(line)) file = line;
      else if (line && !/^ +\d+ errors? and \d+ warnings? potentially fixable|^ESLint found too many warnings/.test(line) && !AROUND.test(line)) return undefined;
   }
   if (!total || total[0] !== rows.length) return undefined;
   const [, bad, soft] = total;
   return { tone: bad ? 'bad' : 'warn', sums: [...(bad ? [[errors(bad)] as [Words]] : []), ...(soft ? [[{ vi: `${soft} cảnh báo`, en: `${soft} ${soft === 1 ? 'warning' : 'warnings'}` }, ...(bad ? ['dim'] : [])] as [Words, Tone?]] : [])], rows };
}

// Each runner ends with a report: its counts, and what failed with the reason. `once` is the line of the counts: two of them, from two
// packages or two runners, are left as printed. After `start` every line must be one of the report's (`known`), one that belongs to a failure
// (`inside`), or one the package manager adds; any other, as a coverage table or an error outside the tests, leaves the text as printed.
// VI: Mỗi công cụ test kết thúc bằng một báo cáo: số lượng, và test nào hỏng kèm lý do. `once` là dòng ghi số lượng: có hai dòng, của hai
// VI: package hay hai công cụ, thì giữ nguyên. Từ `start` trở đi mọi dòng phải là của báo cáo (`known`), của một test hỏng (`inside`), hoặc do
// VI: trình quản lý package thêm vào; dòng khác, như bảng coverage hay lỗi nằm ngoài test, thì giữ nguyên chữ gốc.
// Right above the report the runner tells how it goes (`ran`): the table stands for those lines too, with what passed (`done`: its name, how
// many tests or how it went, how long) and how long each failure took (`took`). VI: Ngay trên báo cáo, công cụ kể tiến trình chạy (`ran`):
// VI: bảng thay luôn các dòng đó, kèm những gì đã đạt (`done`: tên, số test hoặc diễn biến, thời gian) và thời gian của mỗi test hỏng (`took`).
type Run = { once: RegExp; time: RegExp; start: RegExp; failed: RegExp; known: RegExp; inside: RegExp; file?: RegExp; total?: true; ran: RegExp; done: RegExp; took?: RegExp };
const RUN: Run[] = [
   {
      once: /^ℹ tests \d+$/, time: /^ℹ duration_ms ([\d.]+)$/, start: /^ℹ tests /, failed: /^✖ (?!failing tests:)(.+?)(?: \([\d.]+ms\))?$/,
      known: /^ℹ (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) [\d.]+$|^✖ failing tests:$|^test at /, inside: /^\s/, file: /^test at (.+?)(?::\d+)*$/,
      ran: /^ *[✔✖▶﹣] /, done: /^✔ (.+?)() \(([\d.]+ms)\)$/, took: /^ *✖ (.+?) \(([\d.]+ms)\)$/,
   },
   {
      once: /^ +Tests {2}(.+?)(?: \(\d+\))?$/, time: /^ +Duration {2}([\d.]+m?s)/, start: /^⎯+ Failed (Suites|Tests)|^ Test Files {2}/, failed: /^ FAIL {2}(.+)$/,
      known: /^⎯+ Failed (Suites|Tests) \d+ ⎯+$|^⎯+(\[\d+\/\d+\]⎯+)?$|^ +(Test Files|Tests|Start at|Duration) {2}/, inside: /^/, total: true,
      ran: /^ (RUN {2}| *[✓❯×↓→] )/, done: /^ ✓ (.+?) \((\d+)[^)]*\)(?: +([\d.]+ ?m?s))?$/, took: /^ +× (.+?) +([\d.]+ ?m?s)$/,
   },
   {
      once: /^Tests: +(.+), \d+ total$/, time: /^Time: +([\d.]+ m?s)/, start: /^ {2}● (?!Console$)|^Test Suites: /, failed: /^ {2}● (?!Console$)(.+)$/,
      known: /^(Test Suites|Tests|Snapshots|Time): |^Ran all test suites|^(PASS|FAIL) |^Summary of all failing tests$/, inside: /^ {4}/, file: /^FAIL (\S+)/, total: true,
      ran: /^(PASS|FAIL) | +[✓✕○] /, done: /^PASS (\S+)()(?: \(([\d.]+ m?s)\))?$/, took: /^ +✕ (.+?) \(([\d.]+ m?s)\)$/,
   },
   {
      once: /^(?:=+ )?((?:\d+ [a-z]+(?:, )?)+) in [\d.]+s/, time: / in ([\d.]+s)(?: \(.+\))?(?: =+)?$/, start: /^=+ (FAILURES|ERRORS|short test summary info) =+$|^(?:=+ )?\d+ [a-z, \d]+ in [\d.]+s/, failed: /^(?:FAILED|ERROR) (.+)$/,
      known: /^=+ (FAILURES|ERRORS|warnings summary|short test summary info) =+$|^(?:=+ )?\d+ [a-z, \d]+ in [\d.]+s/, inside: /^(?!-+ coverage: |_+ coverage: |FAIL Required )/, total: true,
      ran: /^=+ test session starts =+$|^(platform|rootdir|configfile|cachedir|plugins|asyncio|collected)\b|^(\S+\.py )?[.FEsxX]+ +\[ *\d+%\]$/, done: /^(\S+\.py) ([.sxX]+) +\[ *\d+%\]$/,
   },
];
// pytest puts the reasons first, each under a title, and names the tests after them. Its warnings are counted, not shown.
// VI: pytest ghi các lý do trước, mỗi cái dưới một tiêu đề, rồi mới nêu tên test. Cảnh báo của nó chỉ được đếm, không hiện ra.
const TITLE = /^_{3,} (?!coverage: )(.+?) _{3,}$/;
const LOOSE = /^=+ (?:FAILURES|ERRORS|warnings summary) =+$/;
const REPEATS = /^(AssertionError( \[ERR_ASSERTION\])?: )?(expected .+ to |Expected values to be )|^expect\(|^E? *(assert |\+ {2}where )/;
// Lines of a failure that say nothing about the test, or stand in the table by themselves. VI: Các dòng của một test hỏng mà không nói gì về test, hoặc đã có chỗ riêng trong bảng.
const INSIDE = /^\S+:\d+: \w+$|^\s*(at |❯ |> *\d* *\|?|\d+ *\||\|)|^\s*(Expected|Received|expected|actual|generatedMessage|code|operator|diff)\b[^:]{0,20}:|^\s*[-+] (Expected|Received)|^\s*[-+] |^\s*\}$|^\s*\S+ !== \S+$|^⎯/;
const PLACE = /(?:^|[(\s])((?:file:\/\/\/)?(?:[A-Za-z]:)?[^\s():"'<>][^():"'<>]*\.\w+):(\d+)(?::(\d+))?(?:\)|:? |$)/;
function placeIn(line: string): Place | undefined {
   const [, file, row, column] = PLACE.exec(line.replace(/^\s*(at .*\(|at (async )?|❯ )/, '')) ?? [];
   if (!file || /node_modules|^node:/.test(line.trim()) || line.includes('(node:')) return undefined;
   const plain = file.replace(/^file:\/\/\/(?=[A-Za-z]:)|^file:\/\//, '');
   return { file: /%[0-9A-F]{2}/i.test(plain) ? decode(plain) : plain, line: Number(row), ...(column && { column: Number(column) }) };
}
const decode = (path: string) => {
   try {
      return decodeURI(path);
   } catch {
      return path;
   }
};
// What was expected and what came, the way each runner says it. VI: Giá trị chờ và giá trị nhận, theo cách ghi của từng công cụ.
function because(body: string[], why?: string): NonNullable<Row['box']> {
   const find = (...ways: RegExp[]) => ways.map((way) => body.map((line) => way.exec(line)?.[1]).find(Boolean)).find(Boolean);
   const signs = body.findIndex((line) => /^\s*- Expected/.test(line));
   const lone = (sign: string) => {
      const said = signs < 0 ? [] : body.slice(signs + 2).filter((line) => line.trimStart().startsWith(`${sign} `));
      return said.length === 1 ? said[0]!.trimStart().slice(2).trim() : undefined;
   };
   const [, got, wanted] = body.map((line) => /^E\s+assert (.+) == (.+)$/.exec(line) ?? /expected (.+?) to (?:be|equal|deeply equal|strictly equal) (.+?)(?: \/\/.*)?$/.exec(line)).find(Boolean) ?? [];
   const expected = lone('-') ?? find(/^\s*Expected(?: [\w ]+)?: +(.+)$/, /^\s*expected: (.+?),?$/) ?? wanted;
   const received = lone('+') ?? find(/^\s*Received(?: [\w ]+)?: +(.+)$/, /^\s*actual: (.+?),?$/) ?? got;
   const both = expected !== undefined && received !== undefined;
   const words = [...(why ? [why] : []), ...body.filter((line) => line.trim() && !INSIDE.test(line)).map((line) => line.replace(/^E {2,}/, '').replace(/ \{$/, '').trim())];
   return { ...(both && { expected, received }), lines: [...new Set(words)].filter((line) => !both || !REPEATS.test(line)).slice(0, MOST_LINES), place: body.map(placeIn).find(Boolean) };
}
const SAID = { good: (count: number): Words => ({ vi: `${count} đạt`, en: `${count} passed` }), bad: (count: number): Words => ({ vi: `${count} test lỗi`, en: `${count} failed` }) };
const time = (took?: string): Words | undefined => (took ? same(took.replace(/^([\d.]+) ?(m?s)$/, (_all, count: string, unit: string) => `${unit === 'ms' ? Math.max(1, Math.round(Number(count))) : count} ${unit}`)) : undefined);
function tests(lines: string[]): Read | undefined {
   const all = RUN.flatMap((run) => lines.filter((line) => run.once.test(line)).map((line) => ({ run, line })));
   if (all.length !== 1) return undefined;
   const [{ run: { once, time: whole, start, failed, known, inside, file, total, ran, done, took }, line: counts }] = all as [(typeof all)[0]];
   const from = lines.findIndex((line) => start.test(line));
   const report = lines.slice(from);
   type Failure = { name: string; place: string; body: string[] };
   const found = new Map<string, Failure>();
   const titles: { title: string; body: string[] }[] = [];
   let place = '';
   // Where the lines that follow belong; undefined is nowhere. VI: Các dòng tiếp theo thuộc về đâu; undefined là không thuộc đâu cả.
   let body: string[] | undefined;
   for (const [index, line] of lines.entries()) {
      place = file?.exec(line)?.[1] ?? place;
      if (index < from) continue;
      const name = failed.exec(line)?.[1];
      const title = TITLE.exec(line)?.[1];
      if (name) found.set(`${place}\n${name}`, { name, place, body: (body = []) });
      else if (title && body) titles.push({ title, body: (body = []) });
      // pytest puts ">" before the line that failed. VI: pytest đặt ">" trước dòng gây lỗi.
      else if (known.test(line) || (AROUND.test(line) && !(body && line.startsWith('>')))) body = LOOSE.test(line) ? [] : undefined;
      else if (!line.trim() || (body && inside.test(line))) body?.push(line);
      else return undefined;
   }
   // Node says each count on its own line, the others on one. VI: Node ghi mỗi số lượng một dòng, các công cụ khác ghi chung một dòng.
   const said = once.exec(counts)![1] ?? report.flatMap((line) => /^ℹ (\w+) (\d+)$/.exec(line)?.slice(1).reverse().join(' ') ?? []).join(' ');
   const number: Record<string, number> = Object.fromEntries([...said.matchAll(/(\d+) ([a-z]+)/g)].map(([, count, word]) => [word, Number(count)]));
   const sum = (...words: string[]) => words.reduce((all, word) => all + (number[word] ?? 0), 0);
   const [bad, good, rest, soft] = [sum('fail', 'failed', 'cancelled', 'error', 'errors'), sum('pass', 'passed'), sum('skipped', 'todo', 'xfailed', 'deselected'), sum('warning', 'warnings')];
   const lasted = report.map((line) => whole.exec(line)?.[1]).find(Boolean);
   if (!bad !== !found.size || (total && found.size < bad)) return undefined;
   // The runner's own lines above the report, up to the first that something else printed. VI: Các dòng của chính công cụ ở trên báo cáo, tới dòng đầu tiên do thứ khác in ra.
   let begin = from;
   while (begin && (!lines[begin - 1]!.trim() || ran.test(lines[begin - 1]!) || AROUND.test(lines[begin - 1]!))) begin--;
   while (begin < from && !lines[begin]!.trim()) begin++;
   const before = lines.slice(begin, from);
   const suites = new Set(before.map((line) => /^ *▶ (.+)$/.exec(line)?.[1]));
   const passed = before.flatMap((line): Row[] => {
      const [, name, count, ms] = done.exec(line) ?? [];
      if (!name || suites.has(name)) return [];
      const many = count && (Number(count) || count.length);
      return [{ mark: '✓', tone: 'good', ...(/\.\w+$/.test(name) ? inFolder(name) : { text: name }), end: many ? { vi: `${many} test`, en: `${many} ${many === 1 ? 'test' : 'tests'}` } : time(ms) }];
   });
   const counted = [...(bad ? [SAID.bad(bad)] : []), ...(good || !bad ? [SAID.good(good)] : [])];
   const times = new Map(before.flatMap((line) => { const [, name, ms] = took?.exec(line) ?? []; return name ? [[name, ms!] as const] : []; }));
   return {
      from: begin,
      tone: bad ? 'bad' : 'good',
      meter: [good, bad],
      sums: [
         [{ vi: counted.map(({ vi }) => vi).join(', '), en: counted.map(({ en }) => en).join(', ') }],
         ...(rest ? [[{ vi: `${rest} bỏ qua`, en: `${rest} skipped` }, 'dim'] as [Words, Tone]] : []),
         ...(soft ? [[{ vi: `${soft} cảnh báo`, en: `${soft} ${soft === 1 ? 'warning' : 'warnings'}` }, 'warn'] as [Words, Tone]] : []),
         ...(lasted ? [[same(/s$/.test(lasted) ? lasted.replace(/ ?(m?s)$/, ' $1') : `${(Number(lasted) / 1000).toFixed(1)} s`), 'dim'] as [Words, Tone]] : []),
      ],
      rows: [
         ...[...found.values()].map(({ name, place, body }): Row => {
            const [, test = name, why] = /^(\S+?(?:::.+?)?) - (.+)$/.exec(total && !file ? name : '') ?? [];
            // Two tests of one name in two files have two titles, in the same order. VI: Hai test cùng tên ở hai file có hai tiêu đề, theo cùng thứ tự.
            const own = test.split('::').slice(1).join('.') || test;
            const at = titles.findIndex(({ title }) => title === own || (title.startsWith('ERROR ') && title.endsWith(` ${own}`)));
            const [, inFile, its] = /^(\S+?\.\w+)(?:::| > )(.+)$/.exec(test) ?? [];
            const path = inFile ?? place;
            const called = its ?? test;
            const box = because(why && at >= 0 ? titles.splice(at, 1)[0]!.body : body, why && at < 0 ? why : undefined);
            const ms = times.get(called) ?? times.get(called.split(/ [>›] /).at(-1)!);
            return { mark: '✕', tone: 'bad', ...(path ? { text: path.replace(/^.*[\\/]/, ''), side: same(`› ${called}`) } : { text: called }), ...(ms && { end: time(ms) }), ...((box.lines.length || box.expected || box.place) && { box }) };
         }),
         ...passed,
      ],
   };
}

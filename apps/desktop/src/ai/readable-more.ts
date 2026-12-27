// Results that are read into a table besides those of readable.ts: git diff and branch, gh, docker, installs and folder listings (DTD-2153).
// Each reader gets the lines as printed and returns undefined for any line it does not know, so the text then stays as it was printed.
// VI: Các kết quả đọc thành bảng ngoài những loại của readable.ts: git diff và branch, gh, docker, cài đặt gói và liệt kê thư mục (DTD-2153).
// VI: Mỗi hàm đọc nhận các dòng như đã in và trả undefined khi gặp dòng không hiểu, khi đó chữ giữ nguyên như lúc in.
import { inFolder, same, spelled, type Kind, type Read, type Readable, type Reader, type Row, type Tone, type Words } from './readable';

type Sums = Read['sums'];
const count = (number: number, vi: string, one: string, many: string): Words => ({ vi: `${number} ${vi}`, en: `${number} ${number === 1 ? one : many}` });
const flagged = (command: string, flag: RegExp) => command.split(/\s+/).some((word) => flag.test(word));
// Kept in the order they came in. VI: Giữ nguyên thứ tự ban đầu.
const dropBlank = (lines: string[]) => lines.filter((line) => line.trim());

// A table whose columns start under their titles, as docker and gh print one. A cell that runs over the start of the next column means that
// the text is not laid out as its titles say. VI: Bảng có các cột bắt đầu ngay dưới tiêu đề, như docker và gh in ra. Ô tràn qua chỗ bắt đầu của cột
// VI: kế tiếp nghĩa là chữ không xếp đúng theo tiêu đề.
function columns(lines: string[], wanted: string[]): Record<string, string>[] | undefined {
   const [head = '', ...rest] = lines;
   const titles = [...head.matchAll(/\S+(?: \S+)*/g)].map((found) => ({ title: found[0], from: found.index }));
   if (!wanted.every((title) => titles.some((one) => one.title === title))) return undefined;
   const rows: Record<string, string>[] = [];
   for (const line of rest) {
      if (titles.some(({ from }) => from > 0 && line.length > from && line[from - 1] !== ' ')) return undefined;
      rows.push(Object.fromEntries(titles.map(({ title, from }, index) => [title, line.slice(from, titles[index + 1]?.from).trim()])));
   }
   return rows;
}

// How a container stands, from the words of docker's STATUS. VI: Container đang ra sao, theo chữ trong cột STATUS của docker.
function standing(status: string): [Tone, Words] | undefined {
   const [, code] = /^Exited \((\d+)\)/.exec(status) ?? [];
   if (/^Up .*\(unhealthy\)/.test(status)) return ['bad', { vi: 'không khoẻ', en: 'unhealthy' }];
   if (/^Up .*\(health: starting\)/.test(status)) return ['warn', { vi: 'đang khởi động', en: 'starting' }];
   if (/^Up .*\(Paused\)/.test(status)) return ['warn', { vi: 'tạm dừng', en: 'paused' }];
   if (/^Up /.test(status)) return ['good', { vi: 'đang chạy', en: 'running' }];
   if (/^Restarting \(/.test(status)) return ['bad', { vi: 'đang chạy lại', en: 'restarting' }];
   if (/^Dead/.test(status)) return ['bad', { vi: 'hỏng hẳn', en: 'dead' }];
   if (code === '0' || /^(Created|Removal In Progress)/.test(status)) return ['dim', { vi: 'không chạy', en: 'not running' }];
   return code ? ['bad', { vi: `mã ${code}`, en: `code ${code}` }] : undefined;
}
function docker(all: string[], command: string): Read | undefined {
   const lines = dropBlank(all);
   const found = columns(lines, ['STATUS', 'NAMES']);
   if (!found) return undefined;
   const rows: Row[] = [];
   for (const { STATUS: status = '', NAMES: name = '', IMAGE: image, PORTS: ports = '' } of found) {
      const [tone, words] = standing(status) ?? [];
      if (!tone || !name) return undefined;
      // Only those that this computer can reach, once for IPv4 and IPv6 together. VI: Chỉ các cổng mà máy này vào được, gộp IPv4 và IPv6 làm một.
      const open = [...new Set([...ports.matchAll(/:(\d+(?:-\d+)?)->/g)].map(([, port]) => `:${port}`))].join(' ');
      const [side, end] = tone === 'bad' ? [words!, { vi: 'lỗi', en: 'error' }] : [image && same(image), tone === 'good' && open ? same(open) : words!];
      rows.push({ mark: '●', tone, text: name, ...(side && { side }), end, ...(tone === 'good' ? {} : { endTone: tone }) });
   }
   const also = flagged(command, /^(-a|--all|-n.*|--last.*|-l|--latest)$/);
   if (!rows.length) return { tone: 'info', sums: [[also ? { vi: 'Không có container nào', en: 'No containers' } : { vi: 'Không có container nào đang chạy', en: 'No containers running' }]], rows };
   const bad = rows.filter(({ tone }) => tone === 'bad').length;
   return { tone: 'good', sums: [[count(rows.length, 'container', 'container', 'containers')], ...(bad ? [[count(bad, 'lỗi', 'with an error', 'with an error'), 'bad'] as [Words, Tone]] : [])], rows };
}

// What gh draws while it waits, if it is still on the screen. VI: Chữ gh vẽ trong lúc chờ, nếu còn trên màn hình.
const ghLines = (lines: string[]) => dropBlank(lines).filter((line) => line.trim() !== 'Working...');

// gh prints neither the author nor the checks: `key` is the project and number to ask for them by. VI: gh không in tác giả và check: `key` là dự án và số để hỏi thêm.
function pulls(all: string[]): Read | undefined {
   const [first = '', ...lines] = ghLines(all);
   if (/^no (open |closed |merged )?pull requests( match your search)? in \S+$/.test(first) && !lines.length) return { tone: 'info', sums: [[{ vi: 'Không có pull request nào', en: 'No pull requests' }]], rows: [] };
   const [, shown, total, open, project] = /^Showing (\d+) of (\d+) (open )?.*pull requests? in (\S+)/.exec(first) ?? [];
   const found = columns(lines, ['ID', 'TITLE']);
   if (!found || found.length !== Number(shown) || !found.every(({ ID: id = '' }) => /^#\d+$/.test(id))) return undefined;
   return {
      tone: 'info',
      sums: [
         [open ? count(found.length, 'pull request đang mở', 'open pull request', 'open pull requests') : count(found.length, 'pull request', 'pull request', 'pull requests')],
         ...(total === shown ? [] : [[{ vi: `trên tổng ${total}`, en: `of ${total}` }, 'dim'] as [Words, Tone]]),
      ],
      rows: found.map(({ ID: id = '', TITLE: title = '', 'CREATED AT': ago }) => ({ hash: id, key: `${project}${id}`, text: title, ...(ago && { end: same(ago) }) })),
   };
}

const RUNS: Record<string, [string, Tone, Words]> = {
   '✓': ['✓', 'good', { vi: 'đạt', en: 'passed' }],
   X: ['✕', 'bad', { vi: 'lỗi', en: 'failed' }],
   '*': ['●', 'warn', { vi: 'đang chạy', en: 'running' }],
   '-': ['–', 'dim', { vi: 'bỏ qua', en: 'skipped' }],
};
function runs(all: string[]): Read | undefined {
   const lines = ghLines(all);
   if (lines.length === 1 && lines[0] === 'no runs found') return { tone: 'info', sums: [[{ vi: 'Chưa có lần chạy nào', en: 'No runs' }]], rows: [] };
   const found = columns(lines, ['STATUS', 'TITLE', 'ID']);
   if (!found?.length) return undefined;
   const rows: Row[] = [];
   for (const { STATUS: status = '', TITLE: title = '', WORKFLOW: workflow, BRANCH: branch, ID: id = '', ELAPSED: took } of found) {
      const [mark, tone, words] = RUNS[status] ?? [];
      if (!mark || !/^\d+$/.test(id)) return undefined;
      const and = took ? ` · ${took}` : '';
      const side = [workflow, branch].filter(Boolean).join(' · ');
      rows.push({ mark, tone, key: id, text: title, ...(side && { side: same(side) }), end: { vi: words!.vi + and, en: words!.en + and }, endTone: tone });
   }
   const of = (tone: Tone) => rows.filter((row) => row.tone === tone).length;
   return {
      tone: 'info',
      sums: [
         [count(rows.length, 'lần chạy', 'run', 'runs')],
         ...(of('bad') ? [[count(of('bad'), 'lỗi', 'failed', 'failed'), 'bad'] as [Words, Tone]] : []),
         ...(of('warn') ? [[count(of('warn'), 'đang chạy', 'running', 'running'), 'warn'] as [Words, Tone]] : []),
      ],
      rows,
   };
}

const HERE = { vi: 'đang ở đây', en: 'you are here' };
const ELSEWHERE = { vi: 'đang mở ở worktree khác', en: 'open in another worktree' };
// With -v the commit follows the name: its hash, with -vv the folder of its worktree and the branch it follows, and its subject.
// VI: Có -v thì sau tên là commit: mã, với -vv thì thêm thư mục worktree và nhánh mà nó theo, rồi lời commit.
function branch(all: string[]): Read | undefined {
   const rows: Row[] = [];
   let now = '';
   for (const line of dropBlank(all)) {
      const [, sign, name, target, hash, rest = ''] = /^([*+ ]) (\((?:HEAD detached|no branch)[^)]*\)|\S+)(?: -> (\S+))?(?: +([0-9a-f]{7,64}) (.*))?$/.exec(line) ?? [];
      // Two lines of the screen run into one when a long subject wraps badly: a branch would be missing.
      // VI: Lời commit dài bị ngắt dòng lỗi thì hai dòng của màn hình dính làm một: sẽ thiếu mất một nhánh.
      if (!name || / {2,}\S/.test(rest)) return undefined;
      const [, away = '', subject = ''] = /^(?:\(.+?\) (?=\[))?(?:\[(?:[^\s\]:]+\/[^\s\]:]+(?:: )?)?((?:(?:ahead|behind) \d+(?:, )?)+|gone)?\] )?(.*)$/.exec(rest) ?? [];
      const apart = [...away.matchAll(/(ahead|behind) (\d+)/g)].map(([, way, by]) => `${way === 'ahead' ? '↑' : '↓'}${by}`).join(' ');
      if (sign === '*') now = name;
      const side = sign === '*' ? HERE : sign === '+' ? ELSEWHERE : target ? same(`→ ${target}`) : subject ? same(subject) : undefined;
      rows.push({
         mark: sign === '*' ? '●' : sign === '+' ? '+' : '', tone: sign === '*' ? 'good' : 'dim', ...(hash && { hash: hash.slice(0, 7) }), ...(name.startsWith('(') ? { text: name } : inFolder(name)),
         ...(side && { side }), ...(away === 'gone' ? { end: { vi: 'nhánh gốc đã xoá', en: 'upstream gone' }, endTone: 'warn' as const } : apart ? { end: same(apart) } : {}), key: name,
      });
   }
   if (!rows.length) return undefined;
   return { tone: 'info', sums: [[count(rows.length, 'nhánh', 'branch', 'branches')], ...(now ? [[{ vi: `đang ở ${now}`, en: `on ${now}` }, 'dim'] as [Words, Tone]] : [])], rows };
}

const CHANGES: Record<string, [string, Tone]> = { M: ['M', 'warn'], A: ['A', 'good'], D: ['D', 'bad'], R: ['R', 'warn'], C: ['C', 'good'], T: ['T', 'warn'], U: ['!', 'bad'] };
type Change = { path: string; state: string; plus?: number; minus?: number; end?: Words };
// The lines of each part are counted against what its @@ line says, so a patch of which a page is missing is never read as whole.
// VI: Số dòng của mỗi phần được đếm theo đúng dòng @@ của nó, nên một bản vá thiếu mất một trang không bao giờ bị đọc như đủ.
function patch(lines: string[]): Change[] | undefined {
   const found: Change[] = [];
   let left = [0, 0];
   for (const line of lines) {
      const now = found.at(-1);
      if (now && (left[0]! > 0 || left[1]! > 0)) {
         // The screen keeps no spaces at the end of a line, so an empty line of the file is just empty. VI: Màn hình không giữ khoảng trắng cuối dòng, nên dòng trống của file chỉ là trống.
         const sign = line[0] ?? ' ';
         if (sign === '\\') continue;
         if (sign !== '+' && sign !== '-' && sign !== ' ') return undefined;
         if (sign !== '+') left[0]!--;
         if (sign !== '-') left[1]!--;
         if (sign === '+') now.plus!++;
         if (sign === '-') now.minus!++;
         if (left[0]! < 0 || left[1]! < 0) return undefined;
         continue;
      }
      const [, old, fresh] = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line) ?? [];
      const [, from, to] = /^diff --git (".+"|\S.*?) (".+"|[^\s"].*)$/.exec(line) ?? [];
      const kind = /^(new file|deleted file) mode /.exec(line)?.[1];
      const [, way, renamed] = /^(rename|copy) to (.+)$/.exec(line) ?? [];
      if (from && to) {
         // Both halves are the same path here, also with spaces in it; a rename says its names in lines of its own.
         // VI: Ở đây hai nửa là cùng một đường dẫn, kể cả khi có khoảng trắng; file đổi tên thì có dòng riêng ghi tên.
         const both = line.slice(11);
         const half = both.slice((both.length + 1) / 2);
         found.push({ path: spelled(half).replace(/^[a-z]\//, ''), state: 'M', plus: 0, minus: 0 });
      } else if (!now) return undefined;
      else if (/^@@ -/.test(line)) left = [Number(old ?? 1), Number(fresh ?? 1)];
      else if (kind) now.state = kind === 'new file' ? 'A' : 'D';
      else if (renamed) Object.assign(now, { state: way === 'copy' ? 'C' : 'R', path: spelled(renamed) });
      else if (/^Binary files .+ differ$/.test(line)) now.end = { vi: 'file nhị phân', en: 'binary' };
      else if (line && !/^(index [0-9a-f]+\.\.|(old|new) mode |(dis)?similarity index |(rename|copy) from |--- |\+\+\+ |\\ No newline)/.test(line)) return undefined;
   }
   return left[0]! > 0 || left[1]! > 0 ? undefined : found;
}
// `--stat` gives one number for both, beside a bar that is only drawn to scale; the two are told apart where the bar shows it.
// VI: `--stat` ghi chung một con số, cạnh một thanh chỉ vẽ theo tỉ lệ; chỉ tách được hai số khi thanh đó cho thấy.
function stat(lines: string[]): Change[] | undefined {
   const found: Change[] = [];
   let total: number | undefined;
   for (const printed of dropBlank(lines)) {
      const line = printed.trimEnd();
      const [, path, number, bar = ''] = /^ (\S.*?) +\| +(\d+|Bin)(?: +(.*))?$/.exec(line) ?? [];
      const sum = /^ (\d+) files? changed(, \d+ insertions?\(\+\))?(, \d+ deletions?\(-\))?$/.exec(line)?.[1];
      if (total !== undefined) return undefined;
      if (sum) total = Number(sum);
      else if (!path) return undefined;
      else if (number === 'Bin') found.push({ path, state: 'M', end: { vi: 'file nhị phân', en: 'binary' } });
      else {
         const all = Number(number);
         if (!/^\+*-*$/.test(bar)) return undefined;
         const drawn = { plus: bar.lastIndexOf('+') + 1, minus: bar.length - bar.lastIndexOf('+') - 1 };
         const told = drawn.plus + drawn.minus === all ? drawn : !drawn.minus ? { plus: all, minus: 0 } : !drawn.plus ? { plus: 0, minus: all } : undefined;
         found.push({ path, state: 'M', ...(told ?? { end: count(all, 'dòng', 'line', 'lines') }) });
      }
   }
   return total === found.length ? found : undefined;
}
function diff(all: string[], command: string): Read | undefined {
   const lines = all.slice(0, all.findLastIndex((line) => line.trim()) + 1);
   const each = (read: (line: string) => Change | undefined) => {
      const found = dropBlank(lines).map(read);
      return found.every((one) => !!one) ? found : undefined;
   };
   const numbers = (line: string): Change | undefined => {
      const [, plus, minus, path] = /^(\d+|-)\s+(\d+|-)\s+(\S.*)$/.exec(line) ?? [];
      return path ? { path: spelled(path), state: 'M', ...(plus === '-' ? { end: { vi: 'file nhị phân', en: 'binary' } } : { plus: Number(plus), minus: Number(minus) }) } : undefined;
   };
   const states = (line: string): Change | undefined => {
      const [, state, path] = /^([MADTU]|[RC]\d+)\s+(\S.*)$/.exec(line) ?? [];
      return path ? { path: spelled(path), state: state![0]! } : undefined;
   };
   const found = flagged(command, /^--name-only$/) ? each((path) => ({ path: spelled(path), state: 'M' }))
      : flagged(command, /^--name-status$/) ? each(states)
      : flagged(command, /^--numstat$/) ? each(numbers)
      : flagged(command, /^--(stat|compact-summary)\b/) ? stat(lines)
      : patch(lines);
   if (!found?.length) return undefined;
   const sum = (of: 'plus' | 'minus') => found.reduce((all, one) => all + (one[of] ?? 0), 0);
   const exact = found.every(({ plus, end }) => plus !== undefined || end?.en === 'binary') && found.some(({ plus }) => plus !== undefined);
   // `--stat` ends with the sums of both. VI: `--stat` kết thúc bằng tổng của cả hai.
   const total = /^ \d+ files? changed/.exec(lines.at(-1)!);
   const [more, less] = [/(\d+) insertion/, /(\d+) deletion/].map((part) => part.exec(lines.at(-1)!)?.[1] ?? '0');
   // Only names are known then, not what happened to them. VI: Khi đó chỉ biết tên, không biết file bị gì.
   const plain = flagged(command, /^--(name-only|numstat|stat|compact-summary)\b/);
   return {
      tone: 'warn',
      sums: [[count(found.length, 'file đổi', 'file changed', 'files changed')], ...(total || exact ? [[same(total ? `+${more} −${less}` : `+${sum('plus')} −${sum('minus')}`), 'dim'] as [Words, Tone]] : [])],
      rows: found.map(({ path, state, plus, minus, end }) => {
         const [mark, tone] = CHANGES[state]!;
         return { ...(plain ? {} : { mark, tone }), ...(/ => |\{/.test(path) ? { text: path } : inFolder(path)), ...(plus !== undefined && !end && { plus, minus }), ...(end && { end }) };
      }),
   };
}

// npm says how many packages, pnpm also which ones of the project's own. Warnings become rows of their own; an install that failed, or one that
// ran a script which printed something, stays as printed. VI: npm chỉ nói có bao nhiêu gói, pnpm nói thêm các gói của chính dự án. Mỗi cảnh báo
// VI: thành một hàng; lần cài bị lỗi, hoặc có script in thêm chữ, thì giữ nguyên chữ gốc.
const DEPRECATED = { vi: 'không còn được hỗ trợ', en: 'no longer supported' };
const QUIET = [
   /^$/, /^(\d+ packages? (is|are) looking for funding|  run `npm fund` for details|found 0 vulnerabilities)$/, /^(To address (all )?issues.*|Some issues need review.*|a different dependency\.|Run `npm audit` for details\.|  npm audit fix( --force)?)$/,
   /^Lockfile is up to date/, /^Scope: /, /^Progress: .*$/, /^Downloading \S+: /, /^[+-]+$/, /^\S+ +\| +([+-]\d+ ?)+[ +-]*$/, /^(dev|optional|peer)?[dD]ependencies:$/, /^Packages are (hard linked|copied|cloned) /, /^ +(Content-addressable store|Virtual store) is at: /, /^Recreating /,
];
function install(lines: string[]): Read | undefined {
   const rows: Row[] = [];
   const sums: Sums = [];
   const warn = (text: string, side?: Words) => rows.push({ mark: '!', tone: 'warn', text, ...(side && { side }) });
   let took = '';
   let own = 0;
   for (const printed of lines) {
      // pnpm puts a thin space after WARN. VI: pnpm đặt một khoảng trắng hẹp sau chữ WARN.
      const line = printed.trimEnd().replace(/\u2009/g, ' ');
      const done = /^(up to date|(?:(?:added|removed|changed) \d+ packages?(?:, )?)+)(?:,? (?:and )?audited \d+ packages?)? in (\S+)$/.exec(line);
      const packages = /^Packages: ((?:[+-]\d+ ?)+)$/.exec(line)?.[1];
      const [, sign, name, version, old] = /^([+-]) (@?[^\s@]\S*) (\S+)( deprecated| \(.+\))?$/.exec(line) ?? [];
      const warning = /^(?:npm warn|npm WARN|.*? ?WARN\b) +(.+)$/.exec(line)?.[1];
      const [, risks, which] = /^(\d+) (?:.+ )?(?:severity )?vulnerabilit(?:y|ies)(?: \((.+)\))?$/.exec(line) ?? [];
      const time = /^Done in (\S+)( using pnpm v\S+)?$/.exec(line)?.[1];
      if (done) {
         const [, what = '', time] = done;
         const said = [...what.matchAll(/(added|removed|changed) (\d+)/g)].map(([, way, by]): Words => ({ vi: `${{ added: 'thêm', removed: 'bỏ', changed: 'đổi' }[way as 'added']} ${by} gói`, en: `${by} ${way}` }));
         sums.push(...(said.length ? said.map((one, index): [Words] => [index ? one : { vi: one.vi[0]!.toUpperCase() + one.vi.slice(1), en: `${one.en.replace(/^(\d+) /, by => `${by}${by === '1 ' ? 'package' : 'packages'} `)}` }]) : [[{ vi: 'Đã đủ, không có gì mới', en: 'Up to date' }] as [Words]]));
         took = time!;
      } else if (packages) {
         const [, more] = /\+(\d+)/.exec(packages) ?? [];
         const [, less] = /-(\d+)/.exec(packages) ?? [];
         if (more) sums.push([count(Number(more), 'gói mới', 'package added', 'packages added')]);
         if (less) sums.push([count(Number(less), 'gói bỏ đi', 'package removed', 'packages removed')]);
      } else if (line === 'Already up to date') sums.push([{ vi: 'Đã đủ, không có gì mới', en: 'Up to date' }]);
      else if (time) took = time;
      else if (sign && name) {
         rows.splice(own++, 0, { mark: sign === '+' ? '+' : '−', tone: sign === '+' ? 'good' : 'bad', text: name, side: same(version!), ...(old === ' deprecated' ? { end: DEPRECATED, endTone: 'warn' as const } : old ? { end: same(old.trim()) } : {}) });
      } else if (risks) {
         const high = /high|critical/.test(line);
         rows.push({ mark: '!', tone: high ? 'bad' : 'warn', text: `${risks} ${Number(risks) === 1 ? 'vulnerability' : 'vulnerabilities'}`, side: same(which ?? 'npm audit') });
      } else if (warning) {
         const [, one, why] = /^deprecated (@?[^@\s]+@[^\s:]+): (.+)$/.exec(warning) ?? [];
         const several = /^\d+ deprecated subdependencies found: (.+)$/.exec(warning)?.[1];
         if (one) warn(one, { vi: `${DEPRECATED.vi} · ${why}`, en: why! });
         else if (several) several.split(', ').forEach((name) => warn(name, DEPRECATED));
         else warn(warning);
      } else if (!QUIET.some((known) => known.test(line))) return undefined;
   }
   // npm ends with its sum, pnpm with the time. VI: npm kết thúc bằng câu tổng, pnpm bằng thời gian.
   if (!took) return undefined;
   if (!sums.length) sums.push([own ? count(own, 'gói của dự án đã đổi', 'package of the project changed', 'packages of the project changed') : { vi: 'Đã cài xong', en: 'Installed' }]);
   return { tone: rows.some(({ mark }) => mark === '!') ? 'warn' : 'good', sums: [...sums, [same(took), 'dim']], rows };
}

type Entry = { name: string; folder?: boolean; size?: string; when?: string; to?: string };
// PowerShell's table; its names start under their title. VI: Bảng của PowerShell; tên bắt đầu ngay dưới tiêu đề của cột.
function ofPowerShell(lines: string[]): Entry[] | undefined {
   const at = lines[1]?.indexOf('Name') ?? -1;
   if (!/^ +Directory: /.test(lines[0] ?? '') || !/^Mode +LastWriteTime +Length Name$/.test(lines[1] ?? '') || !/^-+ +-+ +-+ -+$/.test(lines[2] ?? '')) return undefined;
   const found = lines.slice(3).map((line): Entry | undefined => {
      const [, mode, when, size] = /^([a-z-]{5,6}) +(\d\S* +\d\S*(?: [AP]M)?)(?: +(\d+))? *$/i.exec(line.slice(0, at)) ?? [];
      // A link may lead to either. VI: Liên kết có thể trỏ tới file hoặc thư mục.
      return mode && line[at - 1] === ' ' && line.length > at ? { name: line.slice(at), ...(mode[0] !== 'l' && { folder: mode[0] === 'd' }), size, when: when!.replace(/ +/, ' ') } : undefined;
   });
   return found.every((one) => !!one) ? found : undefined;
}
// `dir` of cmd.exe, checked against the counts it ends with. VI: `dir` của cmd.exe, đối chiếu với các con số ở cuối của nó.
function ofCmd(lines: string[]): Entry[] | undefined {
   const found: Entry[] = [];
   const sums: number[] = [];
   for (const line of lines) {
      const [, when, kind, name] = /^(\d\S+ +\d\d?:\d\d(?: [AP]M)?) +(<[A-Z]+>|[\d.,]+) +(\S.*)$/.exec(line) ?? [];
      const sum = /^ +(\d+) (?:File|Dir)\(s\) /.exec(line)?.[1];
      if (name) found.push({ name, folder: /^<(DIR|JUNCTION|SYMLINKD)>$/.test(kind!), ...(kind![0] !== '<' && { size: kind }), when: when!.replace(/ +/, ' ') });
      else if (sum) sums.push(Number(sum));
      else if (!/^ (Volume in drive|Volume Serial Number|Directory of) /.test(line)) return undefined;
   }
   return sums.length === 2 && sums[0]! + sums[1]! === found.length ? found : undefined;
}
// `ls -l`. The owner may have spaces in it, so the name is what follows the date. VI: `ls -l`. Tên chủ sở hữu có thể có khoảng trắng, nên tên file là phần đứng sau ngày.
function ofLong(lines: string[]): Entry[] | undefined {
   const found = lines.filter((line) => !/^total \S+$/.test(line)).map((line): Entry | undefined => {
      const [, kind, size, when, said] = /^([a-z-])[a-zA-Z-]{9}[.+@]? +\d+ .*? ([\d.,]+[BKMGT]?i?) +((?:[A-Z][a-z]{2} +\d{1,2}|\d{1,2} +[A-Z][a-z]{2}|\d{4}-\d\d-\d\d) +(?:\d\d:\d\d|\d{4})) (.+)$/.exec(line) ?? [];
      const [, name = said, to] = kind === 'l' ? (/^(.+?) -> (.+)$/.exec(said!) ?? []) : [];
      return name ? { name: unquoted(name), ...(kind !== 'l' && { folder: kind === 'd' }), ...(kind === '-' && { size }), when: when!.replace(/ +/g, ' '), to } : undefined;
   });
   return found.every((one) => !!one) ? found : undefined;
}
const unquoted = (name: string) => /^(['"])(.*)\1$/.exec(name)?.[2] ?? name;
// Names alone, in columns or one to a line. ls quotes a name with spaces in it; where it does not, nothing tells one name from two.
// VI: Chỉ có tên, xếp nhiều cột hoặc mỗi dòng một tên. ls đặt tên có khoảng trắng trong dấu nháy; nơi nào không làm vậy thì không phân biệt được
// VI: một tên với hai tên.
function ofNames(lines: string[], alone: boolean, marked: boolean): Entry[] | undefined {
   const names = alone ? lines : lines.flatMap((line) => line.trim().split(/ {2,}(?=(?:[^']*'[^']*')*[^']*$)/));
   if (!alone && names.some((name) => /\s/.test(name) && unquoted(name) === name)) return undefined;
   return names.map((name) => {
      const [, own = name, sign] = (marked && /^(.+)([/*@|=])$/.exec(name)) || [];
      return { name: unquoted(own), ...(marked && sign !== '@' && { folder: sign === '/' }) };
   });
}
function files(all: string[], command: string): Read | undefined {
   // A blank line parts two folders, except round the titles of dir. VI: Dòng trống ngăn hai thư mục, trừ quanh tiêu đề của dir.
   const whole = all.slice(0, all.findLastIndex((line) => line.trim()) + 1);
   const lines = dropBlank(whole);
   const flags = command.split(/\s+/).filter((word) => /^-[a-zA-Z1]+$/.test(word)).join('');
   const long = !!lines[0] && /^(total \S+|[a-z-][rwxsStT-]{9}[.+@]? .*)$/.test(lines[0]);
   const powershell = /^ +Directory: /.test(lines[0] ?? '');
   const cmd = /^ Volume in drive /.test(lines[0] ?? '');
   if (!lines.length || (!powershell && !cmd && whole.length !== lines.length)) return undefined;
   const alone = /1/.test(flags) || flagged(command, /^(\/b|-name)$/i);
   const found = powershell ? ofPowerShell(lines) : cmd ? ofCmd(lines) : long ? ofLong(lines) : ofNames(lines, alone, /[Fp]/.test(flags) && /^\S*ls(\.exe)?\s/.test(command.trim()));
   const entries = found?.filter(({ name }) => name !== '.' && name !== '..');
   if (!entries) return undefined;
   // The folder it was asked for, which its names are in. VI: Thư mục được hỏi, nơi chứa các tên này.
   const asked = command.trim().split(/\s+/).slice(1).filter((word) => !/^[-/]/.test(word) || /^\/.*\//.test(word)).map(unquoted);
   const within = asked.length === 1 && !/[*?[]/.test(asked[0]!) ? `${asked[0]!.replace(/[\\/]+$/, '')}/` : '';
   return {
      tone: 'info',
      // Someone who asks for `ls -l` wants to see sizes and dates. VI: Người gõ `ls -l` muốn thấy dung lượng và ngày.
      ...(long ? {} : { grid: true as const }),
      ...sorted(entries.map(({ name, folder, size, when, to }): Row => ({
         ...(folder !== undefined && entryOf(folder)), text: name, key: within + name,
         ...(to ? { side: same(`→ ${to}`) } : long && when ? { side: same(when) } : {}), ...(long && size && { end: same(size) }),
      }))),
   };
}
export const entryOf = (folder: boolean): Partial<Row> => (folder ? { icon: 'folder' } : { icon: 'file', tone: 'dim' });
// Folders first, and how many of each, once it is known of every one. VI: Thư mục đứng trước, kèm số lượng mỗi loại, khi đã biết rõ từng mục.
function sorted(rows: Row[]): Pick<Read, 'sums' | 'rows'> {
   if (!rows.length) return { sums: [[{ vi: 'Thư mục trống', en: 'Empty folder' }]], rows };
   if (!rows.every(({ icon }) => icon)) return { sums: [[count(rows.length, 'mục', 'item', 'items')]], rows };
   const [folders, rest] = [rows.filter(({ icon }) => icon === 'folder'), rows.filter(({ icon }) => icon === 'file')];
   const said = [folders.length && count(folders.length, 'thư mục', 'folder', 'folders'), rest.length && count(rest.length, 'file', 'file', 'files')].filter((one) => !!one);
   return { sums: [[{ vi: said.map(({ vi }) => vi).join(', '), en: said.map(({ en }) => en).join(', ') }]], rows: [...folders, ...rest] };
}

// A table with what was found out about its rows after the command (ai-ui/result-extras.ts), by their keys. It keeps its number of rows, as
// the place on the screen was counted from it. VI: Bảng kèm những gì biết thêm về các hàng sau khi lệnh xong (ai-ui/result-extras.ts), ghép
// VI: theo `key`. Số hàng giữ nguyên, vì chỗ trên màn hình đã tính theo số đó.
export function completed(read: Readable, extras?: Record<string, Partial<Row>>): Readable {
   if (!extras) return read;
   const rows = read.rows.map((row) => ({ ...row, ...(row.key !== undefined && extras[row.key]) }));
   return { ...read, rows, ...(read.kind === 'files' && sorted(rows)) };
}

// How a pull request stands: that it is over, or else its checks. Nothing for one without checks. VI: Pull request đang ra sao: đã kết thúc, hoặc các check của nó. Không có check thì không ghi gì.
export type PullRow = { number: number; title: string; author: string; state: 'open' | 'merged' | 'closed'; failed: number; running: number; passed: number };
export function pullOf({ title, author, state, failed, running, passed }: PullRow): Partial<Row> {
   const [end, endTone]: [Words, Tone] | [] =
      state === 'merged' ? [{ vi: 'đã merge', en: 'merged' }, 'info']
      : state === 'closed' ? [{ vi: 'đã đóng', en: 'closed' }, 'dim']
      : failed ? [{ vi: `${failed} check lỗi`, en: `${failed} failed` }, 'bad']
      : running ? [{ vi: 'đang chạy', en: 'running' }, 'warn']
      : passed ? [{ vi: 'đạt', en: 'passed' }, 'good'] : [];
   return { text: title, who: author, end, endTone };
}

export const MORE: Record<Exclude<Kind, 'status' | 'log' | 'types' | 'lint' | 'tests'>, Reader> = { diff, branch, pulls, runs, docker, install, files };

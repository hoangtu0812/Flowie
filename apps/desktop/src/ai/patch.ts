// Staging, unstaging and discarding part of a file (DTD-2012). The pane shows a diff and names rows of it; here the same diff
// is read again and, only if it is still the one shown, cut down to those rows and handed to `git apply`, which takes a patch
// whole or not at all. Bytes go through as latin1, one character each, so a file in any encoding keeps them.
// VI: Stage, bỏ stage và huỷ một phần file (DTD-2012). Pane hiện một diff và nêu các dòng của nó; ở đây đọc lại đúng diff đó
// VI: và, chỉ khi nó vẫn là bản đang hiện, cắt còn các dòng ấy rồi đưa cho `git apply`, vốn áp cả bản vá hoặc không gì cả.
// VI: Byte đi qua dạng latin1, mỗi byte một ký tự, nên file ở bảng mã nào cũng giữ nguyên.
import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { git, gitBytes, gitPaths, LOOKING, Problem } from './git';
import { fileMark, inside, markOf, MOST_BYTES, workMark } from './source';
import type { FileDiff, FileLook, LinesAction } from './types';

const PLAIN = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', '-U3'];

async function rawDiff(root: string, file: string, staged: boolean) {
   const full = inside(root, file);
   if (!staged) {
      const tracked = await git(root, '--literal-pathspecs', 'ls-files', '--error-unmatch', '--', file).then(() => true, () => false);
      if (!tracked) {
         if ((await stat(full)).size > MOST_BYTES) throw new Problem('File quá lớn để xem ở đây.', 'This file is too large to show here.');
         return gitBytes(root, ['diff', '--no-index', ...PLAIN, '--', '/dev/null', file], undefined, [0, 1]);
      }
   }
   return gitBytes(root, [...LOOKING, '--literal-pathspecs', 'diff', ...(staged ? ['--cached'] : []), ...PLAIN, '--', file]);
}

const versionOf = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

// The mark must be that of the very text shown, since "Viewed" is kept under it. A file written while it is read gives the new
// text with the mark from before, so it is read again; one that never rests is shown as it is, and the next look puts it right.
// VI: Dấu phải đúng là của chữ đang hiện, vì "Viewed" được giữ theo nó. File được ghi trong lúc đọc sẽ cho chữ mới với dấu cũ, nên đọc
// VI: lại; file bị ghi liên tục thì hiện như đang có, và lần nhìn kế tiếp sửa lại.
export async function openDiff(root: string, file: string, staged: boolean): Promise<FileDiff> {
   inside(root, file);
   let mark = await markOf(root, file, staged);
   for (let left = 2; ; left--) {
      const bytes = await rawDiff(root, file, staged);
      const after = await markOf(root, file, staged);
      if (after === mark || !left) return { text: bytes.toString('utf8'), version: versionOf(bytes), mark };
      mark = after;
   }
}

// Where git keeps the index of each worktree; '' outside git. VI: Git để index của mỗi worktree ở đâu; '' khi ngoài git.
const indexes = new Map<string, string>();

// What the file changed since the index, or nothing when neither changed since `known`: two looks at the disk, so a tab can
// ask every second. No changes for a file git does not follow or cannot compare; the tab then only has no marks.
// VI: File đã đổi gì so với index, hoặc không gì cả khi cả hai chưa đổi từ `known`: chỉ hai lần nhìn đĩa, nên tab hỏi được mỗi giây.
// VI: File mà git không theo dõi hoặc không so được thì không có thay đổi; tab khi đó chỉ là không có dấu.
export async function lookAt(root: string, file: string, known?: string): Promise<FileLook | undefined> {
   inside(root, file);
   if (!indexes.has(root)) {
      indexes.set(root, await gitPaths(root, 'index').then(([index]) => index, () => ''));
   }
   const index = indexes.get(root)!;
   const mark = [await workMark(root, file), index && (await fileMark(index))].join('|');
   if (mark === known) return undefined;
   const bytes = index ? await gitBytes(root, [...LOOKING, '--literal-pathspecs', 'diff', ...PLAIN, '-U0', '--ignore-cr-at-eol', '--', file]).catch(() => undefined) : undefined;
   return { mark, diff: bytes && bytes.length <= MOST_BYTES * 2 ? bytes.toString('utf8') : '' };
}

export async function applyRows(root: string, file: string, action: LinesAction, version: string, rows: number[]) {
   let bytes = await rawDiff(root, file, action === 'unstage');
   if (versionOf(bytes) !== version) {
      throw new Problem('File đã đổi trong lúc bạn xem. Chưa làm gì; hãy chọn lại.', 'The file changed while you were looking. Nothing was done; pick the lines again.');
   }
   const fresh = action === 'stage' && bytes.includes('\n--- /dev/null\n');
   if (fresh) {
      // Known to git first, a new file gets the line endings git would store for it. VI: Cho git biết file mới trước, thì nó có kiểu xuống dòng mà git sẽ lưu.
      await git(root, '--literal-pathspecs', 'add', '-N', '--', file);
      bytes = await rawDiff(root, file, false);
   }
   const patch = patchOf(bytes.toString('latin1'), new Set(rows), action !== 'stage');
   if (!patch) throw new Problem('Phần chọn không có dòng thay đổi nào.', 'There is no changed line in the selection.');
   const how = action === 'stage' ? ['--cached'] : action === 'unstage' ? ['--cached', '-R'] : ['-R'];
   await gitBytes(root, ['apply', '--whitespace=nowarn', ...how, '-'], Buffer.from(patch, 'latin1'));
}

// The diff of one file with only the changed lines in `rows` (places in its list of lines). What is left out stays as it is on
// the side the patch is applied to: the old side, or, for a patch applied in reverse, the new one.
// VI: Diff của một file chỉ còn các dòng thay đổi có trong `rows` (vị trí trong danh sách dòng của nó). Phần bỏ ra giữ nguyên
// VI: như ở phía mà bản vá được áp vào: phía cũ, hoặc phía mới khi áp ngược.
export function patchOf(text: string, rows: Set<number>, reverse: boolean): string | undefined {
   const lines = text.split('\n');
   const first = lines.findIndex((line) => line.startsWith('@@ '));
   if (first < 0) return undefined;
   const out: string[] = [];
   let shift = 0;
   let partial = false;
   for (let at = first; at < lines.length; ) {
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/s.exec(lines[at]);
      if (!hunk) break;
      let oldLeft = Number(hunk[2] ?? 1);
      let nowLeft = Number(hunk[4] ?? 1);
      const base = reverse ? { start: Number(hunk[3]), count: nowLeft } : { start: Number(hunk[1]), count: oldLeft };
      const body: string[] = [];
      const count = { '-': 0, '+': 0 };
      let changes = 0;
      let kept = false;
      const ended = { '-': false, '+': false };
      for (at++; at < lines.length && (oldLeft > 0 || nowLeft > 0 || lines[at].startsWith('\\')); at++) {
         const line = lines[at];
         if (line.startsWith('\\')) {
            if (!kept) continue;
            const sign = body.at(-1)![0];
            if (sign !== '+') ended['-'] = true;
            if (sign !== '-') ended['+'] = true;
            body.push(line);
            continue;
         }
         let sign = line[0] ?? ' ';
         if (sign !== '+') oldLeft--;
         if (sign !== '-') nowLeft--;
         kept = true;
         if (sign === '+' || sign === '-') {
            if (rows.has(at)) changes++;
            else {
               partial = true;
               if (sign === (reverse ? '-' : '+')) {
                  kept = false;
                  continue;
               }
               sign = ' ';
            }
         }
         // A line after one without a line break would be glued to it. VI: Dòng đứng sau một dòng không có xuống dòng sẽ bị dính vào nó.
         if ((sign !== '+' && ended['-']) || (sign !== '-' && ended['+'])) {
            throw new Problem('Dòng cuối của file không có dấu xuống dòng. Hãy chọn cả các dòng cạnh nó.', 'The last line of the file has no line break. Pick the lines next to it too.');
         }
         if (sign !== '+') count['-']++;
         if (sign !== '-') count['+']++;
         body.push(sign + line.slice(1));
      }
      if (!changes) continue;
      const [mine, other] = reverse ? (['+', '-'] as const) : (['-', '+'] as const);
      // A side of no lines names the line before it. VI: Phía không có dòng nào thì nêu dòng đứng trước nó.
      const otherFirst = base.start + (base.count ? 0 : 1) + shift;
      const otherStart = otherFirst - (count[other] ? 0 : 1);
      shift += count[other] - count[mine];
      const old = reverse ? `${otherStart},${count['-']}` : `${base.start},${count['-']}`;
      const now = reverse ? `${base.start},${count['+']}` : `${otherStart},${count['+']}`;
      out.push(`@@ -${old} +${now} @@${hunk[5]}`, ...body);
   }
   if (!out.length) return undefined;
   let header = lines.slice(0, first).filter((line) => !/^(?:index |old mode |new mode )/.test(line));
   // Part of a new file taken back, or part of a deleted one deleted, leaves the file there: an ordinary change.
   // VI: Rút lại một phần file mới, hay xoá một phần file đã xoá, thì file vẫn còn: là một thay đổi bình thường.
   const whole = reverse ? 'new file mode ' : 'deleted file mode ';
   if (partial && header.some((line) => line.startsWith(whole))) {
      const name = header.find((line) => line.startsWith(reverse ? '+++ ' : '--- '))!.slice(4);
      const mirrored = name.replace(/^("?)[ab]\//, reverse ? '$1a/' : '$1b/');
      header = header
         .filter((line) => !line.startsWith(whole))
         .map((line) => (line === '--- /dev/null' ? `--- ${mirrored}` : line === '+++ /dev/null' ? `+++ ${mirrored}` : line));
   }
   return `${[...header, ...out].join('\n')}\n`;
}

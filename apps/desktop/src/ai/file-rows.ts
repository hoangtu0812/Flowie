// The rows of a file tab (DTD-2157): the file's own lines with what git says changed since the index, in the margin. A new
// line much like the one it stands in for is a changed line, with its new words marked; the others are removed and added
// lines, the removed ones shown where they were. Also where a line went when the file changed, and ticking a task.
// VI: Các dòng của tab file (DTD-2157): chính các dòng của file kèm những gì git cho biết đã đổi so với index, ở lề. Dòng mới gần
// VI: giống dòng mà nó thay là dòng sửa, có tô các chữ mới; còn lại là dòng xoá và dòng thêm, dòng xoá hiện ở đúng chỗ cũ. Cả việc
// VI: một dòng đi đâu khi file đổi, và tích một việc.
// This file has no Node or DOM dependency: the interface and the tests both load it.
// VI: File này không phụ thuộc Node hay DOM: cả giao diện lẫn test đều nạp nó.
import { diffLines, type CodeLine } from './quote';
import { alikeness, changedWords, type Range } from './words';

// `changed`: an added line that stands in for an old one. VI: `changed`: dòng thêm đứng thay cho một dòng cũ.
export type FileRow = CodeLine & { changed?: boolean; marks?: Range[] };

const LEAST_ALIKE = 0.6;
// Pairs of one block, and letters times letters of all: past these, comparing would hold the screen.
// VI: Số cặp của một khối, và tích số chữ cái của tất cả: quá mức này thì việc so sẽ làm khựng màn hình.
const MOST_PAIRS = 400;
const MOST_LETTERS = 60_000_000;

const plainOf = (text: string): FileRow[] => text.split('\n').map((line, index) => ({ kind: 'same', text: line, now: index + 1 }));

// The new line each old one became, in order, so that all together they are as alike as can be.
// VI: Mỗi dòng cũ đã thành dòng mới nào, theo thứ tự, sao cho tất cả cộng lại giống nhau nhất có thể.
function pairsOf(old: CodeLine[], now: CodeLine[], alike: (one: string, other: string) => number): [number, number][] {
   if (old.length * now.length > MOST_PAIRS) {
      if (old.length !== now.length) return [];
      return old.flatMap(({ text }, index) => (alike(text, now[index]!.text) >= LEAST_ALIKE ? [[index, index] as [number, number]] : []));
   }
   const best = Array.from({ length: old.length + 1 }, () => new Array<number>(now.length + 1).fill(0));
   const score = old.map(({ text }) => now.map((line) => alike(text, line.text)));
   for (let i = old.length - 1; i >= 0; i--) {
      for (let j = now.length - 1; j >= 0; j--) {
         const pair = score[i]![j]! >= LEAST_ALIKE ? score[i]![j]! + best[i + 1]![j + 1]! : 0;
         best[i]![j] = Math.max(pair, best[i + 1]![j]!, best[i]![j + 1]!);
      }
   }
   const pairs: [number, number][] = [];
   for (let i = 0, j = 0; i < old.length && j < now.length; ) {
      if (score[i]![j]! >= LEAST_ALIKE && best[i]![j] === score[i]![j]! + best[i + 1]![j + 1]!) pairs.push([i++, j++]);
      else if (best[i]![j] === best[i + 1]![j]) i++;
      else j++;
   }
   return pairs;
}

// `diff` is of the index against the file, without lines around the changes. The two are read one after the other, so a diff
// that does not fit the text is of another moment: then nothing is marked until the next reading.
// VI: `diff` là của index so với file, không kèm dòng xung quanh. Hai thứ được đọc lần lượt, nên diff không khớp với chữ là của lúc
// VI: khác: khi đó không đánh dấu gì cho tới lần đọc sau.
export function fileRows(text: string, diff = ''): FileRow[] {
   const plain = plainOf(text);
   if (!diff) return plain;
   const clean = (line: CodeLine): CodeLine => ({ ...line, text: line.text.replace(/\r$/, '').replace(/^\ufeff/, '') });
   let left = MOST_LETTERS;
   const alike = (one: string, other: string) => {
      const cost = one.length * other.length;
      if (cost > left) return 0;
      left -= cost;
      return alikeness(one, other);
   };
   const rows: FileRow[] = [];
   const twins: { row: FileRow; old: CodeLine }[] = [];
   let at = 0;
   const lines = diffLines(diff);
   for (let index = 0; index < lines.length; ) {
      const head = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(lines[index++]!.text);
      if (!head) continue;
      const old: CodeLine[] = [];
      const now: CodeLine[] = [];
      while (lines[index] && lines[index]!.kind !== 'hunk') {
         const line = clean(lines[index++]!);
         if (line.kind === 'del') old.push(line);
         else if (line.kind === 'add') now.push(line);
      }
      // A block with nothing new names the line before it. VI: Khối không có gì mới thì nêu dòng đứng trước nó.
      const start = Number(head[1]) - (head[2] === '0' ? 0 : 1);
      if (start < at || start + now.length > plain.length || now.some((line, turn) => plain[start + turn]!.text !== line.text)) return plain;
      rows.push(...plain.slice(at, start));
      at = start + now.length;
      let [i, j] = [0, 0];
      for (const [gone, come] of pairsOf(old, now, alike)) {
         rows.push(...old.slice(i, gone), ...now.slice(j, come));
         const row: FileRow = { ...now[come]!, changed: true };
         rows.push(row);
         twins.push({ row, old: old[gone]! });
         [i, j] = [gone + 1, come + 1];
      }
      rows.push(...old.slice(i), ...now.slice(j));
   }
   rows.push(...plain.slice(at));
   const marks = changedWords(twins.flatMap(({ row, old }) => [old, row, { kind: 'hunk', text: '' } as CodeLine]));
   twins.forEach(({ row }, index) => (row.marks = marks.get(index * 3 + 1)));
   return rows;
}

// The first line of each place that changed; lines changed next to each other are one place. A place where lines are only
// gone is the line after it.
// VI: Dòng đầu của mỗi chỗ đã đổi; các dòng đổi liền nhau là một chỗ. Chỗ chỉ có dòng mất đi là dòng ngay sau nó.
export function changedPlaces(rows: FileRow[]): number[] {
   const last = rows.reduce((most, { now }) => Math.max(most, now ?? 0), 1);
   return rows.flatMap(({ kind }, index) => {
      if (kind === 'same' || (index && rows[index - 1]!.kind !== 'same')) return [];
      let next = index;
      while (rows[next] && rows[next]!.now === undefined) next++;
      return [rows[next]?.now ?? last];
   });
}

// How a file on disk differs from the text shown until now, as `files:compare` tells it: the lines that are new on disk, and
// where a line of the old text is now.
// VI: File trên đĩa khác chữ đang hiện ra sao, theo lời `files:compare`: các dòng mới trên đĩa, và một dòng của chữ cũ giờ ở đâu.
export function movedBy(diff: string) {
   const lines = diffLines(diff);
   return {
      fresh: lines.flatMap(({ kind, old }) => (kind === 'del' && old !== undefined ? [old] : [])),
      lineOf: (line: number) => {
         let by = 0;
         let run = 0;
         for (const { kind, now } of lines) {
            if (now !== undefined && now >= line) {
               // It was replaced or taken out: the first line that came for it. VI: Nó đã bị thay hoặc bỏ: dòng đầu tiên thế chỗ nó.
               if (kind === 'add' && now === line) by -= run;
               break;
            }
            if (kind === 'del') {
               by += 1;
               run += 1;
            } else if (kind === 'add') by -= 1;
            else run = 0;
         }
         return Math.max(1, line + by);
      },
   };
}

// The text with the task of the list item at `at` ticked or not: one character changes. Undefined when no task is there.
// VI: Chữ với việc của mục danh sách tại `at` được tích hoặc bỏ tích: chỉ một ký tự đổi. Undefined khi ở đó không có việc nào.
export function tickAt(text: string, at: number): string | undefined {
   const found = /^(?:[-*+]|\d{1,9}[.)])\s+\[(?=[ xX]\])/.exec(text.slice(at, at + 100));
   if (!found) return undefined;
   const place = at + found[0].length;
   return `${text.slice(0, place)}${text[place] === ' ' ? 'x' : ' '}${text.slice(place + 1)}`;
}

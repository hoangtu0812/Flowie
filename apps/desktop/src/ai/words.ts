// Which words of a changed line are new or gone (DTD-2155), for the darker mark inside a tinted row. The removed and the
// added lines of one place are compared as one run of words, so a line split in two still shows only what changed.
// Comparing costs the product of both sides, so a run too large for that is compared line by line when both sides have as
// many lines, and otherwise keeps only its tinted rows; so does a line too long to read.
// VI: Chữ nào của dòng thay đổi là mới hoặc đã mất (DTD-2155), cho phần tô đậm hơn trong dòng đã tô. Các dòng bớt và thêm ở cùng
// VI: một chỗ được so như một chuỗi chữ, nên một dòng tách làm hai vẫn chỉ hiện phần đã đổi. Phép so tốn bằng tích hai phía, nên
// VI: chuỗi quá lớn thì so từng dòng khi hai phía có cùng số dòng, còn không thì chỉ giữ màu của cả dòng; dòng quá dài cũng vậy.
import type { CodeLine } from './quote';

export type Range = [from: number, to: number];

const MOST_IN_LINE = 1000;
const MOST_CELLS = 250_000;
// For all of a diff: about 20 ms. VI: Cho cả một diff: khoảng 20 ms.
const MOST_IN_ALL = 4_000_000;
// Less than this in common and the lines are simply others. VI: Giống nhau ít hơn mức này thì đó chỉ là những dòng khác.
const LEAST_ALIKE = 0.3;

const TOKENS = /[\p{L}\p{M}\p{N}_$]+|[^\s\p{L}\p{M}\p{N}_$]/gu;
const WORD = /[\p{L}\p{N}_$]/u;
type Token = { text: string; row: number; from: number; to: number; changed: boolean };

const tokensOf = (lines: CodeLine[], rows: number[]): Token[] =>
   rows.flatMap((row) => {
      const { text } = lines[row]!;
      if (text.length > MOST_IN_LINE) return [];
      return [...text.matchAll(TOKENS)].map(({ 0: one, index }) => ({ text: one, row, from: index, to: index + one.length, changed: true }));
   });

// Clears `changed` on the longest run of words both sides share, in order. VI: Bỏ `changed` ở chuỗi chữ dài nhất mà hai phía cùng có, theo thứ tự.
function compare(old: Token[], now: Token[]) {
   const keep = (a: Token, b: Token) => (a.changed = b.changed = false);
   let start = 0;
   while (start < old.length && start < now.length && old[start]!.text === now[start]!.text) keep(old[start]!, now[start++]!);
   let [end, last] = [old.length, now.length];
   while (end > start && last > start && old[end - 1]!.text === now[last - 1]!.text) keep(old[--end]!, now[--last]!);
   const [height, width] = [end - start, last - start];
   const best = new Uint16Array((height + 1) * (width + 1));
   for (let i = height - 1; i >= 0; i--) {
      for (let j = width - 1; j >= 0; j--) {
         best[i * (width + 1) + j] =
            old[start + i]!.text === now[start + j]!.text
               ? best[(i + 1) * (width + 1) + j + 1]! + 1
               : Math.max(best[(i + 1) * (width + 1) + j]!, best[i * (width + 1) + j + 1]!);
      }
   }
   for (let i = 0, j = 0; i < height && j < width; ) {
      if (old[start + i]!.text === now[start + j]!.text) keep(old[start + i++]!, now[start + j++]!);
      else if (best[(i + 1) * (width + 1) + j]! >= best[i * (width + 1) + j + 1]!) i++;
      else j++;
   }
}

const alike = (old: Token[], now: Token[]) => {
   const words = (all: Token[]) => all.filter(({ text }) => WORD.test(text));
   const least = Math.min(words(old).length, words(now).length);
   return least > 0 && words(old).filter(({ changed }) => !changed).length / least >= LEAST_ALIKE;
};

// How alike two lines are, from 0 to 1: the words they share in order, among all of both.
// VI: Hai dòng giống nhau tới đâu, từ 0 tới 1: các chữ hai bên cùng có theo thứ tự, trên tổng số chữ của cả hai.
export function alikeness(one: string, other: string) {
   const [old, now] = [one, other].map((text) => tokensOf([{ kind: 'same', text }], [0]).filter(({ text }) => WORD.test(text))) as [Token[], Token[]];
   if (!old.length || !now.length || old.length * now.length > MOST_CELLS) return 0;
   compare(old, now);
   return (2 * old.filter(({ changed }) => !changed).length) / (old.length + now.length);
}

// The marks of each row, by its place in the list. VI: Phần tô của từng dòng, theo vị trí trong danh sách.
export function changedWords(lines: CodeLine[]): Map<number, Range[]> {
   const marks = new Map<number, Range[]>();
   let left = MOST_IN_ALL;
   const mark = (removed: number[], added: number[]) => {
      const [old, now] = [tokensOf(lines, removed), tokensOf(lines, added)];
      const cells = old.length * now.length;
      if (!cells || cells > MOST_CELLS || cells > left) return cells > 0;
      left -= cells;
      compare(old, now);
      if (!alike(old, now)) return false;
      for (const side of [old, now]) {
         side.forEach((token, index) => {
            const [before, after] = [side[index - 1], side[index + 1]];
            // A lone sign between two changed words goes with them. VI: Một dấu lẻ giữa hai chữ đã đổi thì đi cùng chúng.
            const joined = !WORD.test(token.text) && before?.row === token.row && after?.row === token.row && before.changed && after.changed;
            if (!token.changed && !joined) return;
            const all = marks.get(token.row) ?? [];
            const open = all.at(-1);
            if (open && !lines[token.row]!.text.slice(open[1], token.from).trim()) open[1] = token.to;
            else all.push([token.from, token.to]);
            marks.set(token.row, all);
         });
      }
      return false;
   };
   for (let at = 0; at < lines.length; ) {
      const removed: number[] = [];
      const added: number[] = [];
      while (lines[at]?.kind === 'del') removed.push(at++);
      while (lines[at]?.kind === 'add') added.push(at++);
      if (!removed.length && !added.length) at++;
      else if (removed.length && added.length && mark(removed, added) && removed.length === added.length) removed.forEach((row, index) => mark([row], [added[index]!]));
   }
   return marks;
}

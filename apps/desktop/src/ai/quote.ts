// Lines picked in a file or diff tab, written for an agent: where they are, then the lines themselves.
// VI: Các dòng được chọn trong tab file hoặc diff, viết cho agent: chúng ở đâu, rồi đến chính các dòng đó.
// This file has no Node or DOM dependency: the interface and the tests both load it.
// VI: File này không phụ thuộc Node hay DOM: cả giao diện lẫn test đều nạp nó.
// `raw` is the line's place in the diff it was read from. VI: `raw` là vị trí của dòng trong diff mà nó được đọc ra.
export type CodeLine = { kind: 'add' | 'del' | 'hunk' | 'meta' | 'same'; text: string; old?: number; now?: number; raw?: number };

// The first and last line numbers: those of the file as it is now, or of the old file when only removed lines are picked.
// VI: Số dòng đầu và cuối: của file hiện tại, hoặc của file cũ khi chỉ chọn các dòng bị xoá.
export function numbersOf(lines: CodeLine[]) {
   const now = lines.flatMap((line) => line.now ?? []);
   const numbers = now.length ? now : lines.flatMap((line) => line.old ?? []);
   return numbers.length ? { first: numbers[0], last: numbers[numbers.length - 1] } : undefined;
}

// The fence is longer than any run of backticks in the code, so the code cannot end it.
// VI: Rào dài hơn mọi chuỗi backtick trong đoạn code, nên đoạn code không thể đóng rào.
export function fenced(code: string, language = '') {
   const fence = '`'.repeat(Math.max(2, ...[...code.matchAll(/`+/g)].map(([run]) => run.length)) + 1);
   return `${fence}${language}\n${code}\n${fence}`;
}

export function quoteOf(path: string, lines: CodeLine[], diff: boolean) {
   const numbers = numbersOf(lines);
   const place = numbers ? `:${numbers.first}${numbers.last === numbers.first ? '' : `-${numbers.last}`}` : '';
   const sign = { add: '+', del: '-', same: ' ', hunk: '', meta: '' };
   const code = lines.map(({ kind, text }) => (diff ? sign[kind] : '') + text.replace(/\r$/, '')).join('\n');
   const language = diff ? 'diff' : (/\.([a-z\d]+)$/i.exec(path)?.[1] ?? '');
   return `\`${path}${place}\`\n${fenced(code, language)}\n`;
}

// The lines of a diff. The counts of each hunk say where it ends, so a changed line that itself looks like a header of the
// diff ("-- a comment") stays a line. VI: Các dòng của một diff. Số đếm của mỗi khối cho biết khối kết thúc ở đâu, nên một
// VI: dòng thay đổi trông giống phần đầu diff ("-- ghi chú") vẫn là một dòng.
export function diffLines(text: string): CodeLine[] {
   const lines: CodeLine[] = [];
   let [old, now, oldLeft, nowLeft] = [0, 0, 0, 0];
   text.split('\n').forEach((line, raw) => {
      if (oldLeft > 0 || nowLeft > 0) {
         if (line.startsWith('\\')) return;
         const sign = line[0];
         if (sign !== '+') oldLeft--;
         if (sign !== '-') nowLeft--;
         if (sign === '+') lines.push({ kind: 'add', text: line.slice(1), now: now++, raw });
         else if (sign === '-') lines.push({ kind: 'del', text: line.slice(1), old: old++, raw });
         else lines.push({ kind: 'same', text: line.slice(1), old: old++, now: now++, raw });
         return;
      }
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hunk) {
         [old, oldLeft, now, nowLeft] = [Number(hunk[1]), Number(hunk[2] ?? 1), Number(hunk[3]), Number(hunk[4] ?? 1)];
         lines.push({ kind: 'hunk', text: line, raw });
      } else if (/^Binary files |^old mode |^new mode |^rename /.test(line)) lines.push({ kind: 'meta', text: line });
   });
   return lines;
}

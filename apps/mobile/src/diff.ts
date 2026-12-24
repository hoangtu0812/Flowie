// The lines of one file's diff, as Desktop reads them (src/ai-ui/CodeView.tsx): the counts of each hunk say where it ends,
// so a changed line that itself looks like a header of the diff stays a line.
// VI: Các dòng trong diff của một file, đọc như Desktop (src/ai-ui/CodeView.tsx): số đếm của mỗi khối cho biết khối kết thúc
// VI: ở đâu, nên một dòng thay đổi trông giống phần đầu diff vẫn là một dòng.
export type DiffLine = { kind: 'add' | 'del' | 'same' | 'hunk' | 'meta'; text: string; at?: number };

export function diffLines(text: string): DiffLine[] {
   const lines: DiffLine[] = [];
   let [old, now, oldLeft, nowLeft] = [0, 0, 0, 0];
   for (const line of text.split('\n')) {
      if (oldLeft > 0 || nowLeft > 0) {
         if (line.startsWith('\\')) continue;
         const sign = line[0];
         if (sign !== '+') oldLeft--;
         if (sign !== '-') nowLeft--;
         if (sign === '+') lines.push({ kind: 'add', text: line.slice(1), at: now++ });
         else if (sign === '-') lines.push({ kind: 'del', text: line.slice(1), at: old++ });
         else {
            lines.push({ kind: 'same', text: line.slice(1), at: now++ });
            old++;
         }
         continue;
      }
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hunk) {
         [old, oldLeft, now, nowLeft] = [Number(hunk[1]), Number(hunk[2] ?? 1), Number(hunk[3]), Number(hunk[4] ?? 1)];
         lines.push({ kind: 'hunk', text: line });
      } else if (/^Binary files |^old mode |^new mode |^rename /.test(line)) lines.push({ kind: 'meta', text: line });
   }
   return lines;
}

// What the agent gets for a note: the place, the line itself and the person's words.
// VI: Những gì agent nhận từ một ghi chú: vị trí, chính dòng đó và lời của người dùng.
export function noteText(path: string, line: DiffLine, note: string) {
   const code = line.text.slice(0, 2000);
   const fence = '`'.repeat(Math.max(3, ...(code.match(/`+/g) ?? []).map(({ length }) => length + 1)));
   return `\`${path}:${line.at}\`${line.kind === 'del' ? ' (the removed line)' : ''}\n${fence}\n${code}\n${fence}\n${note.trim()}`;
}

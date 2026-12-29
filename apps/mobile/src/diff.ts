import { parsed } from './places.ts';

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

// Notes wait until all of them are sent in one message (DTD-2172). A removed and an added line may have the same number, and a line may
// have moved since: a note belongs to its file, its side and its words together.
// VI: Các ghi chú nằm chờ tới khi được gửi chung trong một tin (DTD-2172). Dòng bị xoá và dòng thêm có thể cùng số, và một dòng có thể đã dời
// VI: đi: ghi chú thuộc về file, phía và chữ của dòng cùng lúc.
export type Note = { path: string; del: boolean; at: number; line: string; text: string };
const MOST_OF_LINE = 500;
export const noteOn = (path: string, line: DiffLine, text = ''): Note => ({ path, del: line.kind === 'del', at: line.at ?? 0, line: line.text.slice(0, MOST_OF_LINE), text: text.trim() });
const isSame = (one: Note, other: Note) => one.path === other.path && one.del === other.del && one.at === other.at && one.line === other.line;
export const findNote = (notes: Note[], on: Note) => notes.find((one) => isSame(one, on));
// Written again it takes the place of the first; without words it is gone. VI: Viết lại thì thay chỗ ghi chú cũ; không có chữ thì bỏ đi.
export const putNote = (notes: Note[], note: Note) => {
   if (!note.text) return notes.filter((one) => !isSame(one, note));
   return findNote(notes, note) ? notes.map((one) => (isSame(one, note) ? note : one)) : [...notes, note];
};
// As the draft keeps them. VI: Như bản nháp lưu lại.
export const notesFrom = (text?: string) => parsed<Note[]>(text, true) ?? [];
export const notesText = (notes: Note[]) => notes.map(({ path, del, at, line, text }) => noteText(path, { kind: del ? 'del' : 'same', at, text: line }, text)).join('\n\n');

// Where a lane of the commit graph stands, in dp from the first one. `widest` is the most lanes of any row of the list, the same for all of them,
// so a line goes straight on from row to row. Lanes stand closer when there are many, and those with no room left share the last place, so the text never moves.
// VI: Vị trí một làn của sơ đồ commit, tính bằng dp từ làn đầu. `widest` là số làn nhiều nhất trong các hàng của danh sách, dùng chung cho mọi hàng, nên
// VI: một đường đi thẳng từ hàng này sang hàng khác. Nhiều làn thì đứng sát hơn, và làn hết chỗ thì dồn vào vị trí cuối, nên chữ không bị xô.
export const LANES = 34;
export const laneAt = (lane: number, widest: number) => Math.min(LANES, lane * Math.max(5, Math.min(12, LANES / widest)));

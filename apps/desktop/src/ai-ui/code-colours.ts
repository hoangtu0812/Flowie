// The rows of a file or diff and their colours, without React: the interface draws them (highlight.tsx), and the session daemon sends them
// to a phone (mobile/phone.ts). build-ui.mjs packs it for the daemon, as the installed app carries no colouring library of its own.
// VI: Các dòng của file hoặc diff và màu của chúng, không có React: giao diện vẽ chúng (highlight.tsx), và daemon phiên gửi chúng tới điện
// VI: thoại (mobile/phone.ts). build-ui.mjs đóng gói file này cho daemon, vì app đã cài không mang theo thư viện tô màu riêng.
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import powershell from 'highlight.js/lib/languages/powershell';
// @ts-ignore TS1479: only ESM, which Node and esbuild both load here; the interface's own type check has no such error to expect.
// VI: @ts-ignore TS1479: chỉ có bản ESM, mà cả Node lẫn esbuild đều nạp được ở đây; lượt kiểm kiểu của giao diện không có lỗi này để chờ.
import { common, createLowlight } from 'lowlight';
import type { CodeLine } from '../ai/quote';

export const lowlight = createLowlight({ ...common, dockerfile, powershell });
export type Nodes = ReturnType<typeof lowlight.highlight>['children'];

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

// A row of a file or diff tab, coloured: its pieces in order, each inside the spans of its colours, outermost first.
// VI: Một dòng của tab file hoặc diff đã tô màu: các đoạn theo thứ tự, mỗi đoạn nằm trong các span màu của nó, ngoài cùng trước.
export type Piece = { text: string; colours: string[] };

// A tab holds more than a chat: 300,000 characters take about 0.1 s. VI: Tab chứa nhiều hơn chat: 300.000 ký tự mất khoảng 0,1 giây.
const MOST_IN_TAB = 300_000;

function linesOf(code: string, language: string): Piece[][] {
   const lines: Piece[][] = [[]];
   const walk = (nodes: Nodes, colours: string[]) => {
      for (const node of nodes) {
         if (node.type === 'element') walk(node.children, [...colours, (node.properties.className as string[]).join(' ')]);
         else if (node.type === 'text') {
            node.value.split('\n').forEach((text, index) => {
               if (index) lines.push([]);
               if (text) lines.at(-1)!.push({ text, colours });
            });
         }
      }
   };
   walk(lowlight.highlight(language, code).children, []);
   return lines;
}

// The rows of a tab coloured by the file's name, or undefined when they stay plain. Colours follow a comment or string over
// its lines, so a diff is read twice per hunk: as it was and as it is.
// VI: Các dòng của tab được tô màu theo tên file, hoặc undefined khi để chữ thường. Màu đi theo comment hay chuỗi qua nhiều
// VI: dòng, nên diff được đọc hai lần cho mỗi hunk: bản cũ và bản mới.
export function colouredLines(path: string, lines: CodeLine[]): Piece[][] | undefined {
   const language = path.split(/[\\/.]/).at(-1)!.toLowerCase();
   if (!lowlight.registered(language) || lines.reduce((size, { text }) => size + text.length + 1, 0) > MOST_IN_TAB) return undefined;
   const rows: Piece[][] = lines.map(({ text }) => [{ text, colours: [] }]);
   let from = 0;
   for (let to = 0; to <= lines.length; to++) {
      if (to < lines.length && lines[to]!.kind !== 'hunk') continue;
      for (const kind of ['del', 'add']) {
         const side = lines.slice(from, to).flatMap((line, index) => (line.kind === kind || line.kind === 'same' ? [from + index] : []));
         // A file has no removed lines. VI: File thì không có dòng bị bớt.
         if (!side.length || (kind === 'del' && !side.some((row) => lines[row]!.kind === 'del'))) continue;
         linesOf(side.map((row) => lines[row]!.text).join('\n'), language).forEach((pieces, index) => (rows[side[index]!] = pieces));
      }
      from = to + 1;
   }
   return rows;
}

// The colours for a phone, which has no classes: 1 keyword, 2 string, 3 value, 4 name, 5 type, 6 comment, as styles.css gives them.
// VI: Màu cho điện thoại, nơi không có class: 1 từ khoá, 2 chuỗi, 3 giá trị, 4 tên, 5 kiểu, 6 ghi chú, như styles.css quy định.
const INKS = [
   ['keyword', 'selector-tag', 'doctag', 'template-tag'],
   ['string', 'regexp', 'link', 'code'],
   ['number', 'literal', 'attr', 'attribute', 'variable', 'symbol', 'bullet', 'selector-id', 'selector-class', 'selector-attr'],
   ['title', 'section'],
   ['type', 'built_in'],
   ['comment', 'quote', 'meta'],
];
export const inkOf = (colours: string[]) => {
   for (let at = colours.length - 1; at >= 0; at--) {
      const name = colours[at]!.split(' ')[0]!.slice('hljs-'.length);
      const ink = name === 'name' && at && colours[at - 1]!.startsWith('hljs-tag') ? 1 : INKS.findIndex((names) => names.includes(name)) + 1;
      if (ink) return ink;
   }
   return 0;
};

// Each row as [length, colour, length, colour, …] without its plain end; undefined when the code stays plain. The rows are those the phone
// reads from the same text. VI: Mỗi dòng dạng [độ dài, màu, độ dài, màu, …], bỏ phần cuối không màu; undefined khi code để chữ thường. Các dòng
// VI: chính là những dòng điện thoại đọc ra từ cùng đoạn chữ.
export function inkedRows(path: string, text: string, isDiff: boolean): number[][] | undefined {
   const lines = isDiff ? diffLines(text) : text.split('\n').map((line): CodeLine => ({ kind: 'same', text: line }));
   return colouredLines(path, lines)?.map((pieces) => {
      const runs: number[] = [];
      for (const { text: { length }, colours } of pieces) {
         const ink = inkOf(colours);
         if (runs.length && runs.at(-1) === ink) runs[runs.length - 2]! += length;
         else runs.push(length, ink);
      }
      return runs.at(-1) === 0 ? runs.slice(0, -2) : runs;
   });
}

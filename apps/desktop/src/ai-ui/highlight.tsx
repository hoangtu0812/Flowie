// Colours code by its language, as React elements: the code is never turned into markup. The colours are the `--code-*`
// variables in styles.css.
// VI: Tô màu code theo ngôn ngữ, dạng phần tử React: code không bao giờ được đổi thành markup. Màu là các biến `--code-*`
// VI: trong styles.css.
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import powershell from 'highlight.js/lib/languages/powershell';
import { common, createLowlight } from 'lowlight';
import type { CodeLine } from '../ai/quote';
import type { Range } from '../ai/words';
import { Fragment, type ReactNode } from 'react';

const lowlight = createLowlight({ ...common, dockerfile, powershell });
type Nodes = ReturnType<typeof lowlight.highlight>['children'];

// Longer code stays plain: colouring it would hold the screen. VI: Code dài hơn thì để chữ thường: tô màu nó sẽ làm khựng màn hình.
const MOST_COLOURED = 50_000;

const draw = (nodes: Nodes): ReactNode =>
   nodes.map((node, index) =>
      node.type === 'text' ? (
         node.value
      ) : node.type === 'element' ? (
         <span key={index} className={(node.properties.className as string[]).join(' ')}>
            {draw(node.children)}
         </span>
      ) : null
   );

export function highlighted(code: string, language: string | undefined): ReactNode {
   const name = language?.toLowerCase();
   if (!name || code.length > MOST_COLOURED || !lowlight.registered(name)) return code;
   return draw(lowlight.highlight(name, code).children);
}

// A row of a file or diff tab, coloured: its pieces in order, each inside the spans of its colours, outermost first.
// VI: Một dòng của tab file hoặc diff đã tô màu: các đoạn theo thứ tự, mỗi đoạn nằm trong các span màu của nó, ngoài cùng trước.
// `mark` is on the words that changed. VI: `mark` nằm ở phần chữ đã đổi.
export type Piece = { text: string; colours: string[]; mark?: boolean };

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

// The same pieces, cut where the changed words begin and end. VI: Vẫn các đoạn đó, cắt ở chỗ phần chữ đã đổi bắt đầu và kết thúc.
export function markPieces(pieces: Piece[], ranges: Range[] | undefined): Piece[] {
   if (!ranges?.length) return pieces;
   const cuts = ranges.flat();
   const out: Piece[] = [];
   let from = 0;
   for (const { text, colours } of pieces) {
      const end = from + text.length;
      const stops = [from, ...cuts.filter((cut) => cut > from && cut < end), end];
      for (let index = 1; index < stops.length; index++) {
         const start = stops[index - 1]!;
         out.push({ text: text.slice(start - from, stops[index]! - from), colours, mark: ranges.some(([first, last]) => start >= first && start < last) });
      }
      from = end;
   }
   return out;
}

const drawPiece = ({ text, colours }: Piece, key: number) => (
   <Fragment key={key}>{colours.reduceRight<ReactNode>((inside, colour) => <span className={colour}>{inside}</span>, text)}</Fragment>
);
export function drawPieces(pieces: Piece[]): ReactNode {
   if (!pieces.some(({ mark }) => mark)) return pieces.map(drawPiece);
   // Neighbours share one mark, so its corners are round only at its ends. VI: Các đoạn kề nhau chung một phần tô, nên góc chỉ bo ở hai đầu.
   const runs: Piece[][] = [];
   for (const piece of pieces) {
      if (runs.at(-1)?.[0]!.mark === piece.mark) runs.at(-1)!.push(piece);
      else runs.push([piece]);
   }
   return runs.map((run, index) => (run[0]!.mark ? <mark key={index}>{run.map(drawPiece)}</mark> : <Fragment key={index}>{run.map(drawPiece)}</Fragment>));
}

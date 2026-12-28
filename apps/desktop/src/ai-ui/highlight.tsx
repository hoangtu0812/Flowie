// Colours code by its language, as React elements: the code is never turned into markup. The colours are the `--code-*`
// variables in styles.css.
// VI: Tô màu code theo ngôn ngữ, dạng phần tử React: code không bao giờ được đổi thành markup. Màu là các biến `--code-*`
// VI: trong styles.css.
import type { Range } from '../ai/words';
import { Fragment, memo, type ReactNode } from 'react';
import { lowlight, type Nodes, type Piece } from './code-colours';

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
// The words of one line, drawn again only when they or their colours change. VI: Chữ của một dòng, chỉ vẽ lại khi chữ hoặc màu của nó đổi.
export const CodeText = memo(function CodeText({ text, pieces, marks }: { text: string; pieces?: Piece[]; marks?: Range[] }) {
   return drawPieces(markPieces(pieces ?? [{ text, colours: [] }], marks));
});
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

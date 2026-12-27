// Colours code by its language, as React elements: the code is never turned into markup. The colours are the `--code-*`
// variables in styles.css.
// VI: Tô màu code theo ngôn ngữ, dạng phần tử React: code không bao giờ được đổi thành markup. Màu là các biến `--code-*`
// VI: trong styles.css.
import { Fragment, type ReactNode } from 'react';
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

export const drawPieces = (pieces: Piece[]): ReactNode =>
   pieces.map(({ text, colours }, index) => (
      <Fragment key={index}>{colours.reduceRight<ReactNode>((inside, colour) => <span className={colour}>{inside}</span>, text)}</Fragment>
   ));

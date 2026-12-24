// Colours code by its language, as React elements: the code is never turned into markup. The colours are the `--code-*`
// variables in styles.css.
// VI: Tô màu code theo ngôn ngữ, dạng phần tử React: code không bao giờ được đổi thành markup. Màu là các biến `--code-*`
// VI: trong styles.css.
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import powershell from 'highlight.js/lib/languages/powershell';
import { common, createLowlight } from 'lowlight';
import type { ReactNode } from 'react';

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

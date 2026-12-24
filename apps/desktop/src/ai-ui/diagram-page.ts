// Runs in diagram.html, away from the chat: turns Mermaid source into an SVG that the chat shows as an image.
// VI: Chạy trong diagram.html, tách khỏi chat: đổi mã Mermaid thành SVG để chat hiện dưới dạng ảnh.
import mermaid from 'mermaid';
import type { Diagram } from '../ai/types';

let count = 0;

// Throws when the source is not a valid diagram. Directives inside the source cannot change the settings under `secure`.
// VI: Ném lỗi khi mã không phải sơ đồ hợp lệ. Directive trong mã không đổi được các thiết lập trong `secure`.
async function draw(code: string, dark: boolean): Promise<Diagram> {
   mermaid.initialize({
      startOnLoad: false,
      theme: dark ? 'dark' : 'default',
      securityLevel: 'strict',
      suppressErrorRendering: true,
      fontFamily: "'Segoe UI', system-ui, sans-serif",
      themeCSS: 'foreignObject p { margin: 0; } foreignObject * { box-sizing: border-box; }',
      secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering', 'dompurifyConfig', 'themeCSS'],
   });
   const render = (source: string) => mermaid.render(`diagram-${++count}`, source);
   // Mermaid ends a sequence line at `;`, which agents also write inside labels.
   // VI: Mermaid coi `;` là hết dòng trong sequence, trong khi agent cũng viết nó trong nhãn.
   const { svg } = await render(code).catch((problem) => {
      if (!code.includes(';')) throw problem;
      return render(code.replaceAll(';', '#59;'));
   });
   // Read as HTML and written back as XML: Mermaid's text is not XML when a diagram has a link or a line break, and an image
   // must be.
   // VI: Đọc dạng HTML rồi ghi lại dạng XML: chữ của Mermaid không phải XML khi sơ đồ có link hoặc xuống dòng, mà ảnh thì phải là XML.
   const root = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg')!;
   const [, , width, height] = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
   if (!(width > 0 && height > 0)) throw new Error('The diagram has no size.');
   // An image needs its own size: Mermaid writes a width of 100%. VI: Ảnh cần kích thước riêng: Mermaid ghi width 100%.
   root.setAttribute('width', String(width));
   root.setAttribute('height', String(height));
   root.removeAttribute('style');
   return { svg: new XMLSerializer().serializeToString(root), width, height };
}

Object.assign(window, { draw: (code: string, dark: boolean) => draw(code, dark).catch(() => undefined) });

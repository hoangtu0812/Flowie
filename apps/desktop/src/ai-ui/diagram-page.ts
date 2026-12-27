// Runs in diagram.html, away from the chat: turns Mermaid source into an SVG that the chat shows as an image.
// VI: Chạy trong diagram.html, tách khỏi chat: đổi mã Mermaid thành SVG để chat hiện dưới dạng ảnh.
import mermaid from 'mermaid';
import type { Diagram, DiagramLook } from '../ai/types';

let count = 0;

// Mermaid's own colours made from the theme's. Kinds with many parts (pie, git, timeline) take the state colours, which every
// theme keeps readable on its background, so words on them have the background's colour.
// VI: Màu của Mermaid lấy từ theme. Loại có nhiều phần (pie, git, timeline) dùng các màu trạng thái, vốn theme nào cũng giữ đọc được
// VI: trên nền của nó, nên chữ nằm trên chúng mang màu nền.
function coloursOf({ dark, background, node, border, line, text, hot, added, working, question, removed }: DiagramLook) {
   const parts = [hot, added, working, question, removed, line];
   const many = (name: string, from: number, to: number, colour: (index: number) => string) =>
      Object.fromEntries(Array.from({ length: to - from + 1 }, (_, index) => [`${name}${from + index}`, colour(index)]));
   return {
      darkMode: dark, background, fontSize: '14px',
      primaryColor: node, primaryTextColor: text, primaryBorderColor: border, mainBkg: node, nodeBorder: border, nodeTextColor: text,
      secondaryColor: node, secondaryTextColor: text, secondaryBorderColor: border, tertiaryColor: node, tertiaryTextColor: text, tertiaryBorderColor: border,
      lineColor: line, textColor: text, titleColor: text, edgeLabelBackground: background, clusterBkg: background, clusterBorder: border,
      noteBkgColor: background, noteTextColor: text, noteBorderColor: hot, activationBkgColor: node, activationBorderColor: hot,
      sectionBkgColor: node, altSectionBkgColor: background, gridColor: border, todayLineColor: removed, taskTextOutsideColor: text, taskTextDarkColor: text,
      activeTaskBkgColor: node, activeTaskBorderColor: hot, doneTaskBkgColor: node, doneTaskBorderColor: added, critBkgColor: node, critBorderColor: removed,
      pieSectionTextColor: background, pieTitleTextColor: text, pieLegendTextColor: text, pieStrokeColor: background, pieOuterStrokeColor: border, pieOpacity: '1',
      ...many('pie', 1, 12, (index) => parts[index % parts.length]!), ...many('git', 0, 7, (index) => parts[index % parts.length]!),
      ...many('gitBranchLabel', 0, 7, () => background), ...many('cScale', 0, 11, (index) => parts[index % parts.length]!), ...many('cScaleLabel', 0, 11, () => background),
      commitLabelColor: text, commitLabelBackground: node, tagLabelColor: text, tagLabelBackground: node, tagLabelBorder: border,
      xyChart: { backgroundColor: background, titleColor: text, xAxisLabelColor: text, xAxisTitleColor: text, xAxisLineColor: border, xAxisTickColor: border, yAxisLabelColor: text, yAxisTitleColor: text, yAxisLineColor: border, yAxisTickColor: border, plotColorPalette: parts.join(',') },
   };
}

// More lines than this and moving lights only distract. VI: Nhiều đường hơn mức này thì chấm chạy chỉ gây rối.
const MOST_LIGHTS = 60;

// As in the approved prototype (DTD-2155): the first and last steps wear the accent, and a light runs along every line.
// VI: Đúng bản mẫu đã duyệt (DTD-2155): bước đầu và bước cuối mang màu nhấn, và một chấm sáng chạy dọc mọi đường nối.
function dress(root: SVGSVGElement, { hot, start, still }: DiagramLook) {
   const nodes = [...root.querySelectorAll<SVGGElement>('.nodes > .node, .nodes .root .node')];
   for (const node of new Set([nodes[0], nodes.at(-1)])) {
      const shape = node?.querySelector<SVGElement>('.label-container, rect, polygon, circle, ellipse, path');
      for (const one of shape?.matches('g') ? shape.querySelectorAll<SVGElement>('path, circle, rect') : shape ? [shape] : []) {
         // Colours its author gave stay. VI: Màu tác giả đã đặt thì giữ.
         if (one.style.fill || one.style.stroke) continue;
         one.style.setProperty('stroke', hot);
         one.style.setProperty('fill', start);
      }
   }
   const lines = [...root.querySelectorAll<SVGGeometryElement>('.edgePaths path, line.messageLine0, line.messageLine1')];
   if (still || lines.length > MOST_LIGHTS) return;
   const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
   style.textContent = '@keyframes light { from { stroke-dashoffset: 100 } to { stroke-dashoffset: 0 } }';
   root.append(style);
   for (const line of lines) {
      const light = line.cloneNode() as SVGGeometryElement;
      for (const name of ['id', 'class', 'marker-start', 'marker-end', 'data-points']) light.removeAttribute(name);
      light.setAttribute('pathLength', '100');
      light.setAttribute('data-light', '');
      light.setAttribute('style', `fill: none; stroke: ${hot}; stroke-width: 1.8; stroke-dasharray: 5 95; animation: light 2.4s linear infinite`);
      line.after(light);
   }
}

// Throws when the source is not a valid diagram. Directives inside the source cannot change the settings under `secure`.
// VI: Ném lỗi khi mã không phải sơ đồ hợp lệ. Directive trong mã không đổi được các thiết lập trong `secure`.
async function draw(code: string, look: DiagramLook): Promise<Diagram> {
   mermaid.initialize({
      startOnLoad: false,
      theme: 'base',
      themeVariables: coloursOf(look),
      securityLevel: 'strict',
      suppressErrorRendering: true,
      fontFamily: "'Segoe UI', system-ui, sans-serif",
      themeCSS: 'foreignObject p { margin: 0; } foreignObject * { box-sizing: border-box; } .nodeLabel { font-weight: 500; } .node rect.basic { rx: 8px; ry: 8px; }',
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
   dress(root, look);
   return { svg: new XMLSerializer().serializeToString(root), width, height };
}

Object.assign(window, { draw: (code: string, look: DiagramLook) => draw(code, look).catch(() => undefined) });

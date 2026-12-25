// Run with Node 24+ after installing the desktop workspace and Playwright Chromium.
// Rasterize the same Lucide and Lobe marks as Desktop at 3× for native Image without a runtime SVG library.
// VI: Chạy bằng Node 24+ sau khi cài workspace desktop và Chromium của Playwright.
// Xuất các biểu tượng Lucide và Lobe của Desktop ở 3× cho Image gốc mà không cần thư viện SVG lúc chạy.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const desktop = createRequire(new URL('../../desktop/package.json', import.meta.url));
const { chromium } = desktop('@playwright/test');
const React = desktop('react');
const { renderToStaticMarkup } = desktop('react-dom/server');
const lucide = desktop('lucide-react');
const { AGENT_MARKS } = desktop('./src/ai-ui/agent-marks.ts');
const browser = await chromium.launch({ headless: true, executablePath: process.argv[2] });
try {
   const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
   async function draw(svg, name, size = 72) {
      const path = fileURLToPath(new URL('../src/art/' + name + '.png', import.meta.url));
      await page.setContent('<style>*{margin:0}svg{width:' + size + 'px;height:' + size + 'px}</style>' + svg);
      await page.screenshot({ path, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
   }
   for (const name of [
      'ChevronLeft',
      'ChevronRight',
      'ChevronsRight',
      'ChevronDown',
      'ChevronUp',
      'History',
      'Monitor',
      'Paperclip',
      'Folder',
      'Bell',
      'Bot',
      'Terminal',
      'GitBranch',
      'ArrowUp',
      'Square',
      'X',
      'QrCode',
      'ArrowLeftRight',
      'Camera',
      'Check',
      'FileCheck',
      'Image',
      'ListChecks',
      'Shield',
      'ShieldCheck',
      'ShieldQuestion',
      'ShieldX',
      'Sparkles',
      'Plus',
      'Search',
      'House',
      'Lightbulb',
      'LayoutList',
      'Gauge',
      'Settings',
      'Zap',
      'SquareTerminal',
      'SlidersHorizontal',
      'CalendarClock',
      'RefreshCw',
      'Ellipsis',
      'CircleHelp',
      'GitPullRequest',
      'FolderGit2',
      'Copy',
      'Pencil',
      'TextCursorInput',
      'ArrowDownToLine',
      'Minus',
      'FileDiff',
   ]) {
      await draw(renderToStaticMarkup(React.createElement(lucide[name], { strokeWidth: 1.8 })), name);
   }
   for (const [name, svg] of Object.entries(AGENT_MARKS)) if (name !== 'terminal') await draw(svg, name);
   // Render Desktop's actual component, substituting only its class-name joiner. The phone draws the
   // background, the badge's disc and the dots itself, so they follow the theme and can move.
   // VI: Vẽ đúng component Desktop, chỉ thay hàm nối tên lớp. Điện thoại tự vẽ nền, đĩa của huy hiệu và
   // ba chấm, để chúng theo giao diện và chuyển động được.
   const ts = desktop('typescript');
   const source = readFileSync(new URL('../../desktop/src/ai-ui/mascots.tsx', import.meta.url), 'utf8');
   const code = ts.transpile(source, { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 });
   const components = {};
   new Function('exports', 'require', code)(components, (id) => (id === './ui' ? { cn: (...args) => args.join(' ') } : desktop(id)));
   for (const mood of ['waiting', 'working', 'done', 'failed']) {
      const badge = /<svg[^>]*bm-badge.*?<\/svg>/.exec(renderToStaticMarkup(React.createElement(components.BotPictureView, { mood })))[0];
      const ink = mood === 'working' ? '#3a2c00' : '#fff';
      const style = `<style>.bm-disc{display:none}.bm-glyph-line{stroke:${ink}}.bm-glyph-fill{fill:${ink}}</style>`;
      await draw(style + badge, 'badge-' + mood);
   }
   // A mascot is two images: its shadow, which stays, and the rest (`bm-all`), which moves. Both have 4 units
   // of room around Desktop's 64, so a hop does not show a cut edge. `x` and `y` are the bottom middle of the
   // moving part, the point Desktop turns and stretches it from (transform-box: fill-box; 50% 100%).
   // VI: Mỗi mascot là hai ảnh: bóng thì đứng yên, phần còn lại (`bm-all`) thì chuyển động. Cả hai chừa 4 đơn vị quanh
   // khung 64 của Desktop, để lúc nảy không lộ mép cắt. `x` và `y` là giữa cạnh dưới của phần chuyển động, điểm mà
   // Desktop dùng làm gốc để xoay và co giãn (transform-box: fill-box; 50% 100%).
   const roomy = (index, mood) =>
      renderToStaticMarkup(React.createElement(components.Mascot, { index, mood })).replace('viewBox="0 0 64 64"', 'viewBox="-4 -4 72 72"');
   const rows = [];
   for (const index of components.MASCOT_NAMES.keys()) {
      await draw('<style>.bm-all{display:none}</style>' + roomy(index, 'idle'), 'mascot-' + index + '-ground', 180);
      const fields = [`ground: require('./art/mascot-${index}-ground.png')`];
      for (const mood of ['idle', 'waiting', 'working', 'thinking', 'done', 'failed']) {
         const name = 'mascot-' + index + '-' + mood;
         await draw('<style>svg>:not(defs,.bm-all){display:none}</style>' + roomy(index, mood), name, 180);
         const { x, y } = await page.evaluate(() => {
            const box = document.querySelector('.bm-all').getBBox();
            return { x: +(box.x + box.width / 2).toFixed(2), y: +(box.y + box.height).toFixed(2) };
         });
         fields.push(`${mood}: { image: require('./art/${name}.png'), x: ${x}, y: ${y} }`);
      }
      rows.push('   {\n      ' + fields.join(',\n      ') + ',\n   },');
   }
   writeFileSync(
      new URL('../src/mascots.generated.ts', import.meta.url),
      'export const names = ' + JSON.stringify(components.MASCOT_NAMES) + ';\nexport const mascots = [\n' + rows.join('\n') + '\n];\n'
   );
} finally {
   await browser.close();
}

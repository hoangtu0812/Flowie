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
   const page = await browser.newPage({ viewport: { width: 144, height: 144 } });
   async function draw(svg, name, size = 72) {
      const path = fileURLToPath(new URL('../src/art/' + name + '.png', import.meta.url));
      await page.setContent('<style>*{margin:0}svg{width:' + size + 'px;height:' + size + 'px}</style>' + svg);
      await page.screenshot({ path, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
   }
   for (const name of [
      'ChevronLeft',
      'ChevronRight',
      'ChevronDown',
      'Monitor',
      'Paperclip',
      'Settings2',
      'Folder',
      'Bell',
      'Bot',
      'Terminal',
      'GitBranch',
      'ArrowUp',
      'Square',
      'X',
      'QrCode',
   ]) {
      await draw(renderToStaticMarkup(React.createElement(lucide[name], { strokeWidth: 1.8 })), name);
   }
   for (const [name, svg] of Object.entries(AGENT_MARKS)) if (name !== 'terminal') await draw(svg, name);
   // Render Desktop's actual component, substituting only its class-name joiner. The phone
   // supplies the background and the badge's ring separately for custom photos and theme changes.
   // VI: Vẽ đúng component Desktop, chỉ thay hàm nối tên lớp. Điện thoại tự vẽ nền và viền
   // huy hiệu riêng để hỗ trợ ảnh tùy chỉnh và đổi giao diện.
   const ts = desktop('typescript');
   const source = readFileSync(new URL('../../desktop/src/ai-ui/mascots.tsx', import.meta.url), 'utf8');
   const code = ts.transpile(source, { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 });
   const components = {};
   new Function('exports', 'require', code)(components, (id) => (id === './ui' ? { cn: (...args) => args.join(' ') } : desktop(id)));
   // The badge colours of Desktop's styles.css. VI: Màu huy hiệu trong styles.css của Desktop.
   const discs = { waiting: '#ea580c', working: '#eab308', thinking: '#3b82f6', done: '#10b981', failed: '#e5383b' };
   for (const [mood, disc] of Object.entries(discs)) {
      const badge = /<svg[^>]*bm-badge.*?<\/svg>/.exec(renderToStaticMarkup(React.createElement(components.BotPictureView, { mood })))[0];
      const ink = mood === 'working' ? '#3a2c00' : '#fff';
      const style = `<style>.bm-disc{fill:${disc}}.bm-glyph-line{stroke:${ink}}.bm-glyph-fill,.bm-dot{fill:${ink}}</style>`;
      await draw(style + badge, 'badge-' + mood);
   }
   const rows = [];
   for (const index of components.MASCOT_NAMES.keys()) {
      const fields = [];
      for (const mood of ['idle', 'waiting', 'working', 'thinking', 'done', 'failed']) {
         const name = 'mascot-' + index + '-' + mood;
         await draw(renderToStaticMarkup(React.createElement(components.Mascot, { index, mood })), name, 144);
         fields.push(mood + ": require('./art/" + name + ".png')");
      }
      rows.push('   { ' + fields.join(', ') + ' },');
   }
   writeFileSync(
      new URL('../src/mascots.generated.ts', import.meta.url),
      'export const names = ' + JSON.stringify(components.MASCOT_NAMES) + ';\nexport const mascots = [\n' + rows.join('\n') + '\n];\n'
   );
} finally {
   await browser.close();
}

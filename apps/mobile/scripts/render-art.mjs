// Run with Node 24+ after installing the desktop workspace and Playwright Chromium.
// Rasterize the same Lucide and Lobe marks as Desktop at 3× for native Image without a runtime SVG library.
// VI: Chạy bằng Node 24+ sau khi cài workspace desktop và Chromium của Playwright.
// Xuất các biểu tượng Lucide và Lobe của Desktop ở 3× cho Image gốc mà không cần thư viện SVG lúc chạy.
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
} finally {
   await browser.close();
}

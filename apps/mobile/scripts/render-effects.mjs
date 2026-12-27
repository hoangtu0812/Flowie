// Run with Node 24+ after installing the desktop workspace and Playwright Chromium. Rasterizes the seasonal drawings of
// packages/themes at 3× for native Image, as render-art.mjs does with the icons. The pieces are cut out of the shared components,
// so the phone shows what Desktop shows; the three flakes follow the shapes of its snow canvas.
// VI: Chạy bằng Node 24+ sau khi cài workspace desktop và Chromium của Playwright. Xuất các hình theo mùa của packages/themes ở 3× cho
// VI: Image gốc, như render-art.mjs làm với icon. Các hình được cắt từ chính component dùng chung, nên điện thoại hiện đúng thứ
// VI: Desktop hiện; ba kiểu bông theo hình của canvas tuyết ở đó.
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = createRequire(new URL('../../desktop/package.json', import.meta.url));
const { chromium } = desktop('@playwright/test');
const folder = mkdtempSync(join(tmpdir(), 'flowie-art-'));
const outfile = join(folder, 'drawings.cjs');
// One bundle, so the drawings and their renderer share one React. VI: Một bundle, để các hình và bộ vẽ dùng chung một React.
desktop('esbuild').buildSync({
   stdin: {
      contents: "export * from '@flowie/themes/seasonal'; export * from '@flowie/themes/effects'; export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';",
      resolveDir: fileURLToPath(new URL('../../desktop', import.meta.url)),
   },
   outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', alias: { react: dirname(desktop.resolve('react/package.json')) },
});
const { SeasonalDecorations, SantaHat, LightString, FrostDecoration, createElement, renderToStaticMarkup } = createRequire(import.meta.url)(outfile);
const html = (kind, props) => renderToStaticMarkup(createElement(kind, props));
const points = Array.from({ length: 8 }, (_, i) => [i % 2 ? 5 : i % 4 ? 14 : 22, (i * Math.PI) / 4]).map(([r, a]) => `${24 + r * Math.cos(a)},${24 + r * Math.sin(a)}`).join(' ');
const flake = (inside) => `<svg width="24" height="24" viewBox="0 0 48 48" stroke="#fff" fill="none" stroke-linecap="round" stroke-linejoin="round">${inside}</svg>`;
const all = html(SeasonalDecorations, { active: false, seasonal: { sleigh: { intervalSeconds: 45 }, gifts: 4 } });
const pieces = [
   ['flake6', flake([0, 60, 120, 180, 240, 300].map((turn) => `<path transform="rotate(${turn} 24 24)" stroke-width="3.5" d="M24 24V3M18 7l6 6 6-6"/>`).join('')), 'svg'],
   ['star', flake(`<polygon fill="#fff" points="${points}"/>`), 'svg'],
   ['crystal', flake(`<polygon stroke-width="3" points="${points}"/>`), 'svg'],
   ['hat', html(SantaHat, {}), 'svg'],
   ['lights', `<div style="width:200px;height:30px">${html(LightString, {})}</div>`, 'div'],
   ['sleigh', all, '[data-seasonal-sleigh] svg', '[data-seasonal-sleigh]{opacity:1!important;left:0!important;bottom:0!important}[data-seasonal-top]{z-index:0!important}[data-seasonal-gifts]{display:none!important}'],
   // The whole corner: the drift with the gifts on it. VI: Cả góc: đụn tuyết và các hộp quà trên đó.
   ['gifts', `<div id="corner" style="position:relative;width:148px;height:34px;overflow:hidden">${all}</div>`, '#corner', '[data-seasonal-gifts]{z-index:0!important}[data-seasonal-top]{display:none!important}'],
   ['ledge', html(FrostDecoration, { dark: false, frost: { ledgeTop: 22, ledgeBottom: 0, waviness: 0.65, crystals: 0 } }), '[data-frost-ledge]', '[data-frost-ledge]{display:block;width:380px;height:10px}path{fill:#fff!important}.frost-gradient{display:none}'],
];
const browser = await chromium.launch({ headless: true, executablePath: process.argv[2] });
try {
   const page = await browser.newPage({ viewport: { width: 420, height: 120 }, deviceScaleFactor: 3 });
   for (const [name, markup, part, css = ''] of pieces) {
      await page.setContent(`<style>*{margin:0;padding:0;box-sizing:border-box}svg{display:block}${css}</style><body style="position:relative;height:60px">${markup}`);
      await page.locator(part).first().screenshot({ path: fileURLToPath(new URL(`../src/art/fx-${name}.png`, import.meta.url)), omitBackground: true });
   }
} finally {
   await browser.close();
   rmSync(folder, { recursive: true, force: true });
}

// Builds the AI Workspace interface: Tailwind turns src/ai-ui/styles.css into plain CSS, then esbuild
// bundles the React app, with that CSS inlined as text, into the pane's preload. The pane loads no
// script or stylesheet of its own (its page has a strict CSP), so everything travels in the preload.
// VI: Build giao diện AI Workspace: Tailwind dịch src/ai-ui/styles.css thành CSS thường, rồi esbuild gói
// VI: app React, kèm CSS đó dạng chuỗi, vào preload của pane. Pane không tự nạp script hay stylesheet nào
// VI: (trang có CSP chặt), nên mọi thứ đi cùng preload.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/postcss';
import { build } from 'esbuild';
import postcss from 'postcss';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(app, 'src/ai-ui/styles.css');
const css = join(app, 'dist/ai-ui.css');

await mkdir(join(app, 'dist'), { recursive: true });
const { css: built } = await postcss([tailwind({ base: join(app, 'src/ai-ui') })]).process(
   await readFile(source, 'utf8'),
   { from: source, to: css }
);
await writeFile(css, built);

await build({
   entryPoints: [join(app, 'src/ai-ui/main.tsx')],
   outfile: join(app, 'dist/ai-pane.js'),
   bundle: true,
   // A sandboxed preload has no Node modules, only electron: packages are taken in their browser builds.
   // VI: Preload sandbox không có module Node, chỉ có electron: các gói được lấy bản cho trình duyệt.
   platform: 'browser',
   format: 'cjs',
   external: ['electron'],
   jsx: 'automatic',
   // PANE_ENV is the one way to the environment, since packages must not find a `process`.
   // VI: PANE_ENV là lối duy nhất tới biến môi trường, vì các gói không được thấy `process`.
   define: { 'process.env.NODE_ENV': '"production"', 'process': 'undefined', PANE_ENV: 'process.env' },
   loader: { '.css': 'text', '.woff2': 'binary' },
   alias: { 'ai-ui.css': css },
   minify: true,
   legalComments: 'linked',
   logLevel: 'warning',
});

// The chat's diagrams are drawn in a page of their own, diagram.html.
// VI: Sơ đồ của chat được vẽ trong một trang riêng, diagram.html.
await build({
   entryPoints: [join(app, 'src/ai-ui/diagram-page.ts')],
   outfile: join(app, 'dist/diagram-page.js'),
   bundle: true,
   platform: 'browser',
   minify: true,
   legalComments: 'linked',
   logLevel: 'warning',
});

// Package the shared format at the existing CommonJS path used by Electron and the Desktop tests.
// VI: Đóng gói định dạng dùng chung tại đường dẫn CommonJS hiện có mà Electron và test Desktop dùng.
await build({
   entryPoints: ['@flowie/themes'],
   absWorkingDir: app,
   outfile: join(app, 'dist/ai/theme-format.js'),
   bundle: true,
   platform: 'node',
   format: 'cjs',
});

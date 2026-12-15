import { join } from 'node:path';
import web from '../../web/playwright.config';

const WEB = join(__dirname, '../../web');

// The browser tests of the web app, unchanged, with every page opened inside Flowie Desktop. Its
// tsconfig.json is what swaps their page for the app's.
// VI: Bộ test trình duyệt của web, giữ nguyên, nhưng mọi trang mở bên trong Flowie Desktop. Chính
// VI: tsconfig.json ở đây thay trang của chúng bằng trang của app.
export default {
   ...web,
   testDir: `${WEB}/e2e`,
   // These stand in for the app with a bridge of their own, which the real one does not let them replace.
   // VI: Các test này đóng vai app bằng một bridge riêng, mà bridge thật không cho thay.
   testIgnore: ['**/notification-sync.spec.ts', '**/desktop-workspace.spec.ts'],
   // The accessibility checker opens a blank tab of its own, which Electron has no way to do.
   // VI: Công cụ kiểm tra khả năng truy cập tự mở một tab trống, điều Electron không làm được.
   grepInvert: /no serious accessibility violations/,
   outputDir: `${WEB}/test-results`,
   tsconfig: join(__dirname, 'tsconfig.json'),
   projects: [{ name: 'desktop' }],
   webServer: [web.webServer!].flat().map((server) => ({ ...server, cwd: WEB })),
};

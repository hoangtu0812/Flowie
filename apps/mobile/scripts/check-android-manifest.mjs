// Runs `expo prebuild --platform android --no-install` on a copy of the app in a temp folder (no spaces in
// its path) and checks the main AndroidManifest.xml of the result: <application> must carry
// android:usesCleartextTraffic="true", or a release APK cannot open the ws:// pairing connection.
// Needs the app's dependencies installed (node_modules). Nothing is built and the app folder is not touched.
// VI: Chạy `expo prebuild --platform android --no-install` trên bản sao của app trong thư mục tạm (đường dẫn không
// VI: có dấu cách) rồi kiểm AndroidManifest.xml chính của kết quả: <application> phải có
// VI: android:usesCleartextTraffic="true", nếu không APK release không mở được kết nối ghép đôi ws://.
// VI: Cần đã cài dependency của app (node_modules). Không build gì và không đụng tới thư mục app.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const work = mkdtempSync(join(tmpdir(), 'flowie-manifest-'));
try {
   if (/\s/.test(work)) throw new Error(`The temp folder must have no spaces: ${work}`);
   const copy = join(work, 'app');
   cpSync(app, copy, {
      recursive: true,
      filter: (from) => !/(^|\/)(node_modules|android|ios|dist)$/.test(from),
   });
   symlinkSync(join(app, 'node_modules'), join(copy, 'node_modules'), 'dir');
   execFileSync(
      join(app, 'node_modules', '.bin', 'expo'),
      ['prebuild', '--platform', 'android', '--no-install'],
      { cwd: copy, stdio: 'inherit', env: { ...process.env, CI: '1' } }
   );
   const manifest = readFileSync(join(copy, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
   const application = /<application\b[^>]*>/.exec(manifest)?.[0] ?? '';
   if (!/android:usesCleartextTraffic="true"/.test(application)) {
      throw new Error(`The main AndroidManifest.xml has no android:usesCleartextTraffic="true" on <application>:\n${application}`);
   }
   // expo-screen-capture (the app lock) registers with this permission as it loads: blocked, the app crashes on opening.
   // VI: expo-screen-capture (khoá app) đăng ký bằng quyền này ngay khi nạp: nếu chặn, app sập lúc mở.
   if (/DETECT_SCREEN_CAPTURE"[^>]*tools:node="remove"/.test(manifest)) throw new Error('DETECT_SCREEN_CAPTURE is blocked: the app would crash on opening');
   // Without it Android opens no installer for the update the app downloaded. VI: Thiếu quyền này, Android không mở trình cài đặt cho bản cập nhật app đã tải.
   if (!/<uses-permission android:name="android\.permission\.REQUEST_INSTALL_PACKAGES"\s*\/>/.test(manifest)) throw new Error('The app may not install its own update');
   // The share menu of other apps offers this one, and MainActivity does what the plugin says before the app sees the intent.
   // VI: Menu chia sẻ của app khác có app này, và MainActivity làm đúng việc của plugin trước khi app thấy intent.
   if (!/android\.intent\.action\.SEND"[\s\S]*?android:mimeType="image\/\*"/.test(manifest)) throw new Error('The app does not take shared images');
   const activity = readFileSync(join(copy, 'android', 'app', 'src', 'main', 'java', 'vn', 'com', 'bsr', 'flowie', 'mobile', 'MainActivity.kt'), 'utf8');
   if (!/setIntent\(received\(intent, savedInstanceState != null\)\)\s+super\.onCreate\(null\)/.test(activity) || !activity.includes('super.onNewIntent(given)')) throw new Error('MainActivity does not check the intents it gets');
   console.log('ok: the main AndroidManifest.xml allows cleartext traffic, the app lock can load, images can be shared and updates can be installed');
} finally {
   rmSync(work, { recursive: true, force: true });
}

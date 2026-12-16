// The app's key to the session daemon, as only the app can read it: unsealed with safeStorage inside the
// running app's main process. Tests that call the daemon as the app use it; daemon.json holds only the
// CLI's token.
// VI: Khoá của app với daemon phiên, theo cách chỉ app đọc được: mở niêm bằng safeStorage trong main process của
// VI: app đang chạy. Test gọi daemon với vai trò app dùng nó; daemon.json chỉ chứa token của CLI.
export function appKeyOf(app) {
   return app.evaluate(({ app: electron, safeStorage }) => {
      const { readFileSync } = process.mainModule.require('node:fs');
      const { join } = process.mainModule.require('node:path');
      const raw = readFileSync(join(electron.getPath('userData'), 'daemon-key'));
      const text = raw.toString('utf8');
      return text.startsWith('plain:') ? text.slice(6) : safeStorage.decryptString(raw);
   });
}

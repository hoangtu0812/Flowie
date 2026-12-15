import { app, Notification, shell, type MenuItemConstructorOptions } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';

const EVERY = 4 * 60 * 60 * 1000;

let waiting: { version: string; start: () => void } | undefined;
let notice: Notification;
let restarting = false;

// The person chose to keep a page with unsaved changes, so a later quit is only a quit.
// VI: Người dùng chọn giữ trang còn thay đổi chưa lưu, nên lần thoát sau chỉ là thoát.
export function cancelRestart() {
   restarting = false;
}

export function versionItem(): MenuItemConstructorOptions {
   return waiting
      ? {
           label: `Cập nhật lên ${waiting.version} / Update to ${waiting.version}`,
           click: waiting.start,
        }
      : { label: `Phiên bản / Version ${app.getVersion()}`, enabled: false };
}

function offer(version: string, action: string, start: () => void) {
   // Every later check reports the same version again.
   // VI: Mỗi lần kiểm tra sau đó đều báo lại cùng phiên bản này.
   if (waiting?.version === version) return;
   waiting = { version, start };
   notice = new Notification({ title: `Flowie ${version}`, body: action });
   notice.on('click', start);
   notice.show();
}

export function watchUpdates(flowie: URL) {
   autoUpdater.disableWebInstaller = true;
   // The server sends whole files only.
   // VI: Server chỉ gửi nguyên file.
   autoUpdater.disableDifferentialDownload = true;

   if (process.platform === 'darwin') {
      // shortcut: macOS installs updates only for apps signed with a Developer ID, so the person
      // downloads the new version; remove this branch once Flowie has that certificate.
      // VI: macOS chỉ tự cài bản cập nhật cho app ký bằng Developer ID, nên người dùng tự tải bản mới;
      // VI: bỏ nhánh này khi Flowie có chứng chỉ đó.
      autoUpdater.autoDownload = false;
      autoUpdater.on('update-available', ({ version, files }: UpdateInfo) => {
         const url = `${flowie.href}/api/v1/desktop/${encodeURIComponent(files[0].url)}`;
         offer(
            version,
            'Có bản mới, bấm để tải. / A new version is ready to download.',
            () => void shell.openExternal(url)
         );
      });
   } else {
      autoUpdater.on('update-downloaded', ({ version }) =>
         offer(version, 'Bấm để khởi động lại lên bản mới. / Click to restart and update.', () => {
            restarting = true;
            app.quit();
         })
      );
      // Installing waits until the app has really quit: the installer would kill a page that is still
      // asking about unsaved changes. Quitting without a restart installs too, by itself.
      // VI: Chỉ cài khi app đã thật sự thoát: bộ cài sẽ tắt ngang trang đang hỏi về thay đổi chưa lưu.
      // VI: Thoát mà không khởi động lại thì bản mới cũng tự được cài.
      app.on('quit', () => {
         if (restarting) autoUpdater.quitAndInstall(true, true);
      });
   }

   // A server that cannot be reached is tried again next time.
   // VI: Server không tới được thì lần sau thử lại.
   const check = () =>
      autoUpdater
         .checkForUpdates()
         .then((result) => result?.downloadPromise)
         .catch(() => {});
   void check();
   setInterval(check, EVERY);
}

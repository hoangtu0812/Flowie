import { app, autoUpdater as system, BaseWindow, dialog, Notification } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { autoUpdater } from 'electron-updater';

const EVERY = 4 * 60 * 60 * 1000;
const mac = process.platform === 'darwin';

let waiting: string | undefined;
// How much of the new version is downloaded, 0 to 100, while it downloads.
// VI: Phần trăm bản mới đã tải, từ 0 tới 100, trong lúc đang tải.
let downloading: number | undefined;
let notice: Notification;
let restarting = false;

// The person chose to keep a page with unsaved changes, so a later quit is only a quit.
// VI: Người dùng chọn giữ trang còn thay đổi chưa lưu, nên lần thoát sau chỉ là thoát.
export function cancelRestart() {
   restarting = false;
}

export const isRestarting = () => restarting;

function restart() {
   restarting = true;
   app.quit();
}

export function versionItems(): MenuItemConstructorOptions[] {
   const version = { label: `Phiên bản / Version ${app.getVersion()}`, enabled: false };
   if (waiting) {
      return [version, { label: `Cập nhật lên ${waiting} / Update to ${waiting}`, click: restart }];
   }
   if (downloading !== undefined) {
      return [version, { label: `Đang tải bản mới ${downloading}% / Downloading ${downloading}%`, enabled: false }];
   }
   const label = 'Tìm bản mới / Check for updates';
   return [version, { label, enabled: app.isPackaged, click: () => void checkNow() }];
}

function offer(version: string) {
   // Every later check reports the same version again.
   // VI: Mỗi lần kiểm tra sau đó đều báo lại cùng phiên bản này.
   if (waiting === version) return;
   waiting = version;
   notice = new Notification({
      title: `Flowie ${version}`,
      body: 'Bấm để khởi động lại lên bản mới. / Click to restart and update.',
   });
   notice.on('click', restart);
   notice.show();
}

// The download's share on every Flowie window's taskbar button (the Dock on macOS); -1 removes it.
// VI: Phần đã tải hiện trên nút taskbar của mọi cửa sổ Flowie (Dock trên macOS); -1 thì bỏ đi.
function showProgress(fraction: number) {
   for (const window of BaseWindow.getAllWindows()) window.setProgressBar(fraction);
}

// Asked in a dialog inside the app, because a click on the system notification can reach another program
// that Windows registered under the same app id.
// VI: Hỏi bằng hộp thoại trong app, vì cú bấm vào thông báo hệ thống có thể tới chương trình khác mà Windows
// VI: đăng ký cùng app id.
async function askRestart(version: string) {
   const { response } = await dialog.showMessageBox({
      title: 'Flowie',
      message: `Flowie ${version} đã sẵn sàng. / Flowie ${version} is ready.`,
      detail: 'Khởi động lại để cập nhật? / Restart to update?',
      buttons: ['Khởi động lại / Restart', 'Để sau / Later'],
      defaultId: 0,
      cancelId: 1,
   });
   if (response === 0) restart();
}

// The person asked, so they get an answer whatever it is: the restart for a downloaded version, how far a
// download has come, that there is nothing new, or the error.
// VI: Người dùng đã hỏi nên luôn nhận được câu trả lời: khởi động lại khi bản mới đã tải xong, tải tới đâu, không
// VI: có gì mới, hoặc lỗi.
export async function checkNow() {
   const tell = (message: string, detail?: string) =>
      void dialog.showMessageBox({ message, detail, title: 'Flowie' });
   if (waiting) return askRestart(waiting);
   if (downloading !== undefined) {
      return tell(`Đang tải bản mới: ${downloading}%. / Downloading the new version: ${downloading}%.`);
   }
   try {
      const found = await autoUpdater.checkForUpdates();
      if (!found?.isUpdateAvailable) {
         return tell('Flowie đang ở bản mới nhất. / Flowie is up to date.', app.getVersion());
      }
      const { version } = found.updateInfo;
      tell(
         `Đang tải Flowie ${version}. / Downloading Flowie ${version}.`,
         'Tiến trình hiện trên nút Flowie ở taskbar; tải xong app sẽ hỏi khởi động lại. / ' +
            'Progress shows on the Flowie taskbar button; when it is done the app asks to restart.'
      );
      await found.downloadPromise;
      // macOS offers the version only after its own check, through the notification.
      // VI: macOS chỉ đưa ra bản mới sau lần kiểm tra của chính nó, qua thông báo.
      if (waiting) await askRestart(waiting);
   } catch (error) {
      tell(
         'Chưa cập nhật được. / The update did not work.',
         (error as Error).message.split('\n')[0]
      );
   }
}

export function watchUpdates() {
   autoUpdater.disableWebInstaller = true;
   // Only whole files are published. VI: Chỉ phát hành nguyên file.
   autoUpdater.disableDifferentialDownload = true;

   autoUpdater.on('download-progress', ({ percent }) => {
      downloading = Math.floor(percent);
      showProgress(percent / 100);
   });
   autoUpdater.on('error', () => {
      downloading = undefined;
      showProgress(-1);
   });
   // macOS looks at the new app once more after the download, and may still refuse it.
   // VI: macOS xem lại app mới một lần nữa sau khi tải xong, và vẫn có thể từ chối.
   autoUpdater.on('update-downloaded', ({ version }) => {
      downloading = undefined;
      showProgress(-1);
      if (mac) system.once('update-downloaded', () => offer(version));
      else offer(version);
   });

   // Installing waits until every page has agreed to close: the installer would kill a page that is
   // still asking about unsaved changes. Quitting without a restart installs too, by itself.
   // VI: Chỉ cài khi mọi trang đã đồng ý đóng: bộ cài sẽ tắt ngang trang đang hỏi về thay đổi chưa lưu.
   // VI: Thoát mà không khởi động lại thì bản mới cũng tự được cài.
   if (mac) {
      // Here the system closes the app itself, to open the new one after it.
      // VI: Ở đây hệ thống tự đóng app, để mở bản mới ngay sau đó.
      app.on('will-quit', (event) => {
         if (!restarting) return;
         restarting = false;
         event.preventDefault();
         system.once('error', () => app.quit());
         autoUpdater.quitAndInstall(true, true);
      });
   } else {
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

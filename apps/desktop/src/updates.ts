import { app, autoUpdater as system, BaseWindow, dialog, Notification } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { Running, UpdateNotice, UpdateStatus } from './ai/types';
import { backgroundStep, UPDATE_DEFAULTS, type UpdatePolicy } from './update-policy';
import { whenIdle } from './when-idle';

const EVERY = 4 * 60 * 60 * 1000;
const mac = process.platform === 'darwin';

let waiting: string | undefined;
// The version being downloaded, known from update-available before the first progress event.
// VI: Phiên bản đang tải, biết từ update-available trước sự kiện tiến trình đầu tiên.
let incoming: string | undefined;
// How much of the new version is downloaded, 0 to 100, while it downloads.
// VI: Phần trăm bản mới đã tải, từ 0 tới 100, trong lúc đang tải.
let downloading: number | undefined;
// A version the background check found in Check mode, with its release date: shown with a Download action, not
// downloaded yet. Every background check replaces or clears it, so an offer never outlives the check that made it.
// VI: Bản mà lần kiểm tra nền tìm thấy ở chế độ Check, kèm ngày phát hành: hiện với nút Tải, chưa được tải. Mỗi lần
// VI: kiểm tra nền thay hoặc xoá nó, nên một lời mời không bao giờ sống lâu hơn lần kiểm tra đã tạo ra nó.
let offered: { version: string; releaseDate?: string } | undefined;
// A check is talking to the update server; Download waits for it rather than racing it.
// VI: Đang có một lần kiểm tra hỏi server cập nhật; nút Tải chờ nó xong thay vì chạy song song.
let checking = false;
// The update settings, read for every background check (workspace.ts reads them from ai-workspace.json).
// VI: Cài đặt cập nhật, đọc cho mỗi lần kiểm tra nền (workspace.ts đọc chúng từ ai-workspace.json).
let policyOf: () => UpdatePolicy = () => UPDATE_DEFAULTS;
let notice: Notification;
let restarting = false;
let relaunching = false;
// Set while the restart waits for agents to finish: ends the wait. VI: Có khi việc khởi động lại đang chờ agent xong: dừng việc chờ.
let stopWaiting: (() => void) | undefined;
let waits = 0;
// The person already agreed that open terminals end with this restart. VI: Người dùng đã đồng ý các terminal đang mở kết thúc cùng lần khởi động lại này.
let agreed: 'idle' | 'now' | undefined;

type Say = { vi: string; en: string };

// The app window says these itself when it can (workspace.ts): `tell` answers false when no window is on
// screen, or AI Workspace is still loading, and
// then the system dialog says it.
// VI: Cửa sổ app tự nói các điều này khi được (workspace.ts): `tell` trả false khi không có cửa sổ nào trên màn
// VI: hình, hoặc AI Workspace còn đang tải, khi đó hộp thoại hệ thống hiện thông báo.
let shown = {
   status: (_status: UpdateStatus) => {},
   tell: (_notice: UpdateNotice) => false,
   running: (): Running => ({ agents: 0, terminals: 0 }),
};
export const showUpdatesIn = (window: typeof shown) => void (shown = window);

export const updateStatus = (): UpdateStatus =>
   waiting
      ? { version: waiting, ready: true, ...(stopWaiting && { waits }) }
      : offered && downloading === undefined
        ? { version: offered.version, available: true }
        : { version: incoming, percent: downloading };

const setOffer = (next: typeof offered) => {
   offered = next;
   shown.status(updateStatus());
};

// Asks the update server, one check at a time. VI: Hỏi server cập nhật, mỗi lần một lượt kiểm tra.
async function look() {
   checking = true;
   try {
      return await autoUpdater.checkForUpdates();
   } finally {
      checking = false;
   }
}

// The background check, every 4 hours: nothing when updates are Off; a version newer than the delay allows waits for a
// later check; Check offers it, Install downloads it. Whatever it finds replaces the offer, and finding nothing, or
// only a version that must still wait, takes the offer away. A server that cannot be reached is tried again next time.
// VI: Lần kiểm tra nền, mỗi 4 giờ: không làm gì khi tắt cập nhật; bản mới hơn mức chờ cho phép thì đợi lần kiểm tra sau;
// VI: Check báo có bản mới, Install tải về. Thứ nó tìm thấy thay lời mời cũ, còn không tìm thấy gì hay chỉ thấy bản còn
// VI: phải chờ thì gỡ lời mời. Server không tới được thì lần sau thử lại.
export async function backgroundCheck() {
   const policy = policyOf();
   if (policy.behavior === 'off') return offered && setOffer(undefined);
   if (waiting || downloading !== undefined || checking) return;
   try {
      const found = await look();
      const info = found?.isUpdateAvailable ? found.updateInfo : undefined;
      const step = info ? backgroundStep(policy, info.releaseDate, Date.now()) : 'wait';
      if (!info || step === 'wait') return setOffer(undefined);
      if (step === 'offer') return setOffer({ version: info.version, releaseDate: info.releaseDate });
      setOffer(undefined);
      await autoUpdater.downloadUpdate();
   } catch {
      // Tried again next time. VI: Lần sau thử lại.
   }
}

// Download, as the person asked, of the version Check mode offered. The update server is asked again first, because
// the updater downloads whatever its last check found: only when it still finds the very version on screen, and the
// current settings still allow it (not Off, past the delay), does it download. A newer version replaces the offer for
// the person to see before anything downloads; one that must still wait, or none, takes the offer away.
// VI: Tải, theo yêu cầu người dùng, bản mà chế độ Check đã báo. Server cập nhật được hỏi lại trước, vì bộ cập nhật tải thứ
// VI: mà lần kiểm tra cuối tìm thấy: chỉ khi vẫn thấy đúng bản đang hiện trên màn hình, và cài đặt hiện tại vẫn cho phép
// VI: (không Tắt, đã qua thời gian chờ), mới tải. Bản mới hơn thay lời mời để người dùng thấy trước khi tải gì; bản còn phải
// VI: chờ, hoặc không có bản nào, thì gỡ lời mời.
export async function downloadAvailable() {
   if (!offered || checking || downloading !== undefined || waiting) return;
   const shownVersion = offered.version;
   const policy = policyOf();
   let found: Awaited<ReturnType<typeof look>>;
   try {
      found = await look();
   } catch (error) {
      return failed(error as Error);
   }
   const info = found?.isUpdateAvailable ? found.updateInfo : undefined;
   const allowed = info && policy.behavior !== 'off' && backgroundStep(policy, info.releaseDate, Date.now()) !== 'wait';
   if (!info || !allowed) return setOffer(undefined);
   if (info.version !== shownVersion) return setOffer({ version: info.version, releaseDate: info.releaseDate });
   offered = undefined;
   downloading = 0;
   shown.status(updateStatus());
   autoUpdater.downloadUpdate().catch((error: Error) => {
      downloading = undefined;
      shown.status(updateStatus());
      failed(error);
   });
}

function failed(error: Error) {
   const reason = error.message.split('\n')[0];
   void tell({
      title: { vi: 'Chưa cập nhật được.', en: 'The update did not work.' },
      detail: { vi: reason, en: reason },
   });
}

// The person chose to keep a page with unsaved changes, so a later quit is only a quit.
// VI: Người dùng chọn giữ trang còn thay đổi chưa lưu, nên lần thoát sau chỉ là thoát.
export function cancelRestart() {
   restarting = false;
   relaunching = false;
   agreed = undefined;
}

export const isRestarting = () => restarting;

// Every restart, from the menu, the notification or the app window. With an agent or a terminal running the person first
// chooses: when the agents finish, now, or later (`tell`). It goes through quitting, so a page with unsaved changes is
// asked first and can stop it.
// VI: Mọi lần khởi động lại, từ menu, thông báo hay cửa sổ app. Khi có agent hoặc terminal đang chạy thì người dùng chọn trước:
// VI: khi agent xong, ngay, hay để sau (`tell`). Nó đi qua việc thoát, nên trang còn thay đổi chưa lưu được hỏi trước và có thể
// VI: dừng lại.
export function restart() {
   if (!waiting) return;
   const { agents, terminals } = shown.running();
   if (agents || terminals) void askRestart(waiting);
   else leave('now');
}

// `how`: what the person agreed to stop; `now` is everything, `idle` only what is left once no agent works.
// VI: `how`: người dùng đã đồng ý dừng gì; `now` là tất cả, `idle` chỉ là phần còn lại khi không agent nào làm việc.
function leave(how: 'idle' | 'now') {
   if (!waiting) return;
   keepRunning();
   agreed = how;
   restarting = true;
   app.quit();
}
export const restartNow = () => leave('now');

// The same restart once no agent is in a turn; the agents go on meanwhile, queued messages too.
// VI: Cũng lần khởi động lại đó, khi không còn agent nào trong lượt; trong lúc chờ agent vẫn làm, cả tin
// VI: đang xếp hàng.
export function restartWhenIdle() {
   if (!waiting || stopWaiting) return;
   const count = () => {
      const now = shown.running().agents;
      if (now !== waits) {
         waits = now;
         shown.status(updateStatus());
      }
      return now;
   };
   stopWaiting = whenIdle(
      count,
      () => {
         leave('idle');
      }
   );
   waits = shown.running().agents;
   shown.status(updateStatus());
}

// The person no longer wants the update to wait. VI: Người dùng không muốn bản cập nhật chờ nữa.
export function keepRunning() {
   if (!stopWaiting) return;
   stopWaiting();
   stopWaiting = undefined;
   shown.status(updateStatus());
}

export const isAgreed = () => agreed;

// Restart Flowie from the gear menu: the same quit as any other, so the person is asked about running sessions
// and unsaved changes and Stay keeps the app; only a quit that goes through starts the app again. A downloaded
// version restarts through its installer instead, which would otherwise run while the new copy starts.
// VI: Restart Flowie từ menu bánh răng: cùng lần thoát như mọi lần khác, nên người dùng được hỏi về phiên đang chạy và
// VI: thay đổi chưa lưu, chọn Ở lại thì app vẫn mở; chỉ lần thoát thật sự mới mở lại app. Bản mới đã tải thì khởi
// VI: động lại qua bộ cài của nó, nếu không bộ cài sẽ chạy cùng lúc bản app vừa mở.
export function relaunch() {
   if (waiting) return restart();
   relaunching = true;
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
   shown.status(updateStatus());
   notice = new Notification({
      title: `Flowie ${version}`,
      body: 'Bấm để khởi động lại lên bản mới. / Click to restart and update.',
   });
   notice.on('click', restart);
   notice.show();
}

// The download's share on every Flowie window's taskbar button (the Dock on macOS) and in the app window's
// status bar; -1 removes it.
// VI: Phần đã tải hiện trên nút taskbar của mọi cửa sổ Flowie (Dock trên macOS) và ở thanh trạng thái của cửa sổ
// VI: app; -1 thì bỏ đi.
function showProgress(fraction: number) {
   for (const window of BaseWindow.getAllWindows()) window.setProgressBar(fraction);
   shown.status(updateStatus());
}

// Said in the app window when it is on screen; otherwise in the system dialog, so the tray alone still gets
// an answer. A click on the system notification is not enough: it can reach another program that Windows
// registered under the same app id.
// VI: Nói trong cửa sổ app khi cửa sổ đang hiện; nếu không thì bằng hộp thoại hệ thống, để chỉ còn khay vẫn nhận
// VI: được câu trả lời. Bấm vào thông báo hệ thống là không đủ: cú bấm có thể tới chương trình khác mà Windows đăng
// VI: ký cùng app id.
async function tell(notice: UpdateNotice) {
   if (shown.tell(notice)) return;
   const { agents = 0, terminals = 0 } = notice.running ?? {};
   const both = ({ vi, en }: Say) => (vi === en ? vi : `${vi} / ${en}`);
   const answer = await dialog.showMessageBox({
      title: 'Flowie',
      message: both(notice.title),
      detail: notice.detail && both(notice.detail),
      ...(notice.restart && {
         buttons: [
            ...(agents ? ['Cập nhật khi agent xong / Update when agents finish'] : []),
            agents || terminals ? 'Dừng hết và cập nhật ngay / Stop all and update now' : 'Khởi động lại / Restart',
            'Để sau / Later',
         ],
         defaultId: 0,
         cancelId: agents ? 2 : 1,
      }),
   });
   if (!notice.restart || answer.response === (agents ? 2 : 1)) return;
   if (agents && answer.response === 0) restartWhenIdle();
   else restartNow();
}

function askRestart(version: string) {
   const running = shown.running();
   const { agents, terminals } = running;
   const busy = agents + terminals > 0;
   return tell({
      title: { vi: `Flowie ${version} đã sẵn sàng.`, en: `Flowie ${version} is ready.` },
      detail: busy
         ? {
              vi: `Đang có ${agents} agent làm việc và ${terminals} terminal mở. Sau khi cập nhật, chat và phiên agent mở lại như cũ; chương trình đang chạy trong terminal, như dev server, phải chạy lại.`,
              en: `Agents at work: ${agents}. Open terminals: ${terminals}. After the update your chats and agent sessions come back; programs running in a terminal, such as a dev server, must be started again.`,
           }
         : { vi: 'Khởi động lại để cập nhật?', en: 'Restart to update?' },
      restart: true,
      ...(busy && { running }),
   });
}

// The person asked, so they get an answer whatever it is: the restart for a downloaded version, how far a
// download has come, that there is nothing new, or the error.
// VI: Người dùng đã hỏi nên luôn nhận được câu trả lời: khởi động lại khi bản mới đã tải xong, tải tới đâu, không
// VI: có gì mới, hoặc lỗi.
export async function checkNow() {
   if (waiting) return askRestart(waiting);
   if (downloading !== undefined) {
      return tell({
         title: {
            vi: `Đang tải bản mới: ${downloading}%.`,
            en: `Downloading the new version: ${downloading}%.`,
         },
      });
   }
   try {
      const found = await autoUpdater.checkForUpdates();
      if (!found?.isUpdateAvailable) {
         const version = app.getVersion();
         return tell({
            title: { vi: 'Flowie đang ở bản mới nhất.', en: 'Flowie is up to date.' },
            detail: { vi: version, en: version },
         });
      }
      const { version } = found.updateInfo;
      void tell({
         title: { vi: `Đang tải Flowie ${version}.`, en: `Downloading Flowie ${version}.` },
         detail: {
            vi: 'Tiến trình hiện ở thanh dưới AI Workspace và trên nút Flowie ở taskbar; tải xong app sẽ hỏi khởi động lại.',
            en: 'Progress shows in the AI Workspace status bar and on the Flowie taskbar button; when it is done the app asks to restart.',
         },
      });
      offered = undefined;
      await autoUpdater.downloadUpdate();
      // macOS offers the version only after its own check, through the notification.
      // VI: macOS chỉ đưa ra bản mới sau lần kiểm tra của chính nó, qua thông báo.
      if (waiting) await askRestart(waiting);
   } catch (error) {
      const reason = (error as Error).message.split('\n')[0];
      void tell({
         title: { vi: 'Chưa cập nhật được.', en: 'The update did not work.' },
         detail: { vi: reason, en: reason },
      });
   }
}

export function watchUpdates(policy: () => UpdatePolicy) {
   policyOf = policy;
   // Nothing downloads by itself: the background check and Check for Updates decide (update-policy.ts).
   // VI: Không gì tự tải: lần kiểm tra nền và Check for Updates quyết định (update-policy.ts).
   autoUpdater.autoDownload = false;
   // The relauncher waits for this process to end, so the new copy does not meet the single-instance lock.
   // VI: Tiến trình relaunch chờ tiến trình này kết thúc, nên bản mới không vướng khoá một-phiên-bản.
   app.on('quit', () => {
      if (relaunching) app.relaunch();
   });
   autoUpdater.disableWebInstaller = true;
   // Only whole files are published. VI: Chỉ phát hành nguyên file.
   autoUpdater.disableDifferentialDownload = true;

   autoUpdater.on('update-available', ({ version }) => (incoming = version));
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

   void backgroundCheck();
   setInterval(backgroundCheck, EVERY);
}

import { join } from 'node:path';
import { app, BaseWindow, dialog, Menu, nativeTheme, screen, session, shell, Tray } from 'electron';
import { linkedPage, linkRule, opensOutside } from './addresses';
import { recordCrash } from './crash-log';
import { peopleAtRest } from './people';
import { cancelRestart, checkNow, versionItems, watchUpdates } from './updates';
import { chatWebUrl } from './ai/chat-links';
import { letGoOfPrograms } from './ai/process-tree';
import {
   askUnsaved, attachWorkspace, connectedAddress, endInTime, gitDone, isPane, keepLinkHost, leaveDaemon, linkHosts, lockPane, mayQuit, openPlace, openWorkspace, stopDaemon, stopPreparing, updatePolicy,
} from './workspace';

// The address of the links the app opens in the browser: the Flowie the person connected (Settings › Flowie), else this one,
// which the app never asks anything.
// VI: Địa chỉ của các link app mở trong trình duyệt: Flowie mà người dùng đã kết nối (Settings › Flowie), không thì địa chỉ này,
// VI: nơi app không bao giờ hỏi gì.
const DEFAULT_FLOWIE = (!app.isPackaged && process.env.FLOWIE_DESKTOP_URL) || 'https://poc-dtd.bsr.com.vn/flowie';
const flowie = () => new URL(connectedAddress() ?? DEFAULT_FLOWIE);

// This must match the installer shortcut for Windows to attribute update and AI notifications to Flowie.
// VI: Tên này phải khớp shortcut của bộ cài để Windows gán thông báo cập nhật và AI cho Flowie.
const APP_ID = app.isPackaged ? 'io.flowie.desktop' : 'io.flowie.desktop.dev';
const windows = process.platform === 'win32';
const mac = process.platform === 'darwin';

let mainWindow: BaseWindow | undefined;
let tray: Tray;
let quitting = false;
const browserLinks: string[] = [];

function showMainWindow() {
   if (!mainWindow) return;
   if (mainWindow.isMinimized()) mainWindow.restore();
   mainWindow.show();
   mainWindow.focus();
}

function openOutside(url: string) {
   if (!opensOutside(url)) return;
   if (!app.isReady()) browserLinks.push(url);
   else void shell.openExternal(url).catch(console.error);
}

function openLink(link: string) {
   if (!/^flowie:/i.test(link)) return openOutside(link);
   if (/^flowie:\/\/ai-workspace(?:[/?#]|$)/i.test(link)) {
      const encoded = /^flowie:\/\/ai-workspace\/open\?place=([^&#]+)$/i.exec(link)?.[1];
      if (!encoded || encoded.length > 8192) return;
      try {
         const place = JSON.parse(decodeURIComponent(encoded));
         if (!place || typeof place !== 'object' || Array.isArray(place)) return;
         const { worktreeId, chatId, tabId, activity } = place;
         if ([worktreeId, chatId, tabId].some((id) => id !== undefined && typeof id !== 'string')) return;
         if (activity === true || worktreeId) {
            showMainWindow();
            openPlace({ worktreeId, chatId, tabId, activity: activity === true });
         }
      } catch {
         // Invalid notification links are ignored. VI: Link thông báo sai định dạng được bỏ qua.
      }
      return;
   }
   const url = linkedPage(link, flowie());
   if (url) openOutside(url);
}

function openFromArgs(args: string[]) {
   const link = args.find((argument) => /^flowie:/i.test(argument));
   if (link) openLink(link);
   else showMainWindow();
}

function hideMainWindow(window: BaseWindow) {
   // Hiding in macOS full-screen leaves an empty space, so leave full-screen first.
   // VI: Ẩn cửa sổ toàn màn hình trên macOS để lại màn hình trống, nên phải thoát toàn màn hình trước.
   if (window.isFullScreen()) {
      window.once('leave-full-screen', () => window.hide());
      window.setFullScreen(false);
   } else window.hide();
}

function buildTrayMenu() {
   return Menu.buildFromTemplate([
      { label: 'Mở AI Workspace / Open AI Workspace', click: showMainWindow },
      {
         label: 'Tự khởi động cùng máy / Open at login',
         type: 'checkbox',
         // A source build would register Electron itself. VI: Bản chạy từ mã nguồn sẽ đăng ký chính Electron.
         enabled: app.isPackaged,
         checked: app.getLoginItemSettings().openAtLogin,
         click: ({ checked }) => app.setLoginItemSettings({ openAtLogin: checked }),
      },
      { type: 'separator' },
      ...versionItems(),
      { label: 'Thoát / Quit', click: () => app.quit() },
   ]);
}

function createTray() {
   tray = new Tray(join(__dirname, '../icons', windows ? 'icon.ico' : 'tray.png'));
   tray.setToolTip('Flowie AI Workspace');
   const openMenu = () => tray.popUpContextMenu(buildTrayMenu());
   tray.on('click', windows ? showMainWindow : openMenu);
   tray.on('right-click', openMenu);
}

// A link from the pane (chat, Markdown, terminal, pull request): a flowie:// page, or a plain web address by the
// rule in addresses.ts, asking with the whole address shown. Every Flowie page opens in the system browser, like any site.
// VI: Link từ pane (chat, Markdown, terminal, pull request): trang flowie://, hoặc địa chỉ web thường theo quy tắc ở
// VI: addresses.ts, khi hỏi thì hiện đủ địa chỉ. Mọi trang Flowie mở bằng trình duyệt hệ thống như mọi trang khác.
async function openFromPane(link: string, language: 'en' | 'vi') {
   if (/^flowie:/i.test(link)) return openLink(link);
   const url = chatWebUrl(link);
   const rule = url && linkRule(url, flowie(), linkHosts());
   if (!url || !rule || rule === 'refuse') return;
   if (rule !== 'open') {
      const vi = language === 'vi';
      const options = {
         type: 'question' as const,
         buttons: vi ? ['Hủy', 'Mở liên kết'] : ['Cancel', 'Open link'],
         defaultId: 0,
         cancelId: 0,
         message: rule.keep
            ? vi ? 'Mở liên kết ngoài này?' : 'Open this external link?'
            : vi ? 'Mở liên kết HTTP này?' : 'Open this HTTP link?',
         detail: url.href,
         ...(rule.keep && { checkboxLabel: vi ? `Luôn mở liên kết tới ${url.host}` : `Always open links to ${url.host}` }),
      };
      const { response, checkboxChecked } = mainWindow && !mainWindow.isDestroyed()
         ? await dialog.showMessageBox(mainWindow, options)
         : await dialog.showMessageBox(options);
      if (response !== 1) return;
      if (rule.keep && checkboxChecked) keepLinkHost(url.host);
   }
   openOutside(url.href);
}

// The app holds no Flowie sign-in, so it cannot know the workspace: account, feedback and guide open Flowie's home page
// in the browser, which has its own sign-in.
// VI: App không giữ phiên đăng nhập Flowie nên không biết workspace: tài khoản, góp ý và hướng dẫn mở trang chủ Flowie
// VI: trong trình duyệt, nơi có phiên đăng nhập riêng.
const MENU_PAGES: Record<string, string | undefined> = {
   account: undefined,
   feedback: undefined,
   guide: undefined,
   'whats-new': 'https://github.com/hoangtu0812/Flowie/blob/main/CHANGELOG.md',
   github: 'https://github.com/hoangtu0812/Flowie',
};

function openMenuPage(name: unknown) {
   if (typeof name === 'string' && Object.hasOwn(MENU_PAGES, name)) openOutside(MENU_PAGES[name] ?? flowie().href);
}

// Where macOS puts the window's buttons in the bar on top. VI: Chỗ macOS đặt các nút cửa sổ trong thanh trên.
const BUTTONS = { x: 12, y: 11 };

function openMainWindow() {
   const { width, height } = screen.getPrimaryDisplay().workAreaSize;
   // The tests get one size on every screen: a small one (Remote Desktop from a phone, a CI machine) would give them the
   // narrow layout, and macOS shrinks a window wider than the screen when it shows it.
   // VI: Test có cùng một cỡ trên mọi màn hình: màn hình nhỏ (Remote Desktop từ điện thoại, máy CI) sẽ cho chúng bố cục
   // VI: hẹp, và macOS thu nhỏ cửa sổ rộng hơn màn hình khi hiện nó.
   const testSize = process.env.FLOWIE_WINDOW_SIZE === 'test';
   const window = new BaseWindow({
      name: 'main',
      windowStatePersistence: true,
      enableLargerThanScreen: testSize,
      width: Math.min(1280, width - 80),
      height: Math.min(800, height - 80),
      title: 'Flowie',
      // Shown once AI Workspace has drawn. VI: Chỉ hiện khi AI Workspace đã vẽ.
      show: false,
      ...(windows ? { icon: join(__dirname, '../icons/icon.ico') } : {}),
      titleBarStyle: mac ? 'hiddenInset' : 'hidden',
      ...(mac
         ? { trafficLightPosition: BUTTONS }
         : { titleBarOverlay: { color: '#ededeb', symbolColor: '#1b1c20', height: 36 } }),
   });
   mainWindow = window;
   if (testSize) window.setSize(1280, 800);
   // The pane's text colour once it has drawn: the window buttons are then see-through, so its title bar is their
   // background in every theme. Until then, and after its renderer crashed, they take the system's colours.
   // VI: Màu chữ của pane khi đã vẽ: lúc đó nút cửa sổ trong suốt, nên thanh tiêu đề của pane là nền của chúng ở mọi
   // VI: theme. Trước đó, và sau khi renderer sập, chúng dùng màu của hệ thống.
   let paneText: string | undefined;
   // In the Dock look there is no bar on top: the buttons lie in the bar of the tile in the corner, and are in line with it.
   // VI: Ở kiểu Dock không có thanh trên: các nút nằm trong thanh của ô ở góc, và thẳng hàng với thanh đó.
   let docked = false;
   const paintCaption = () => {
      if (window.isDestroyed()) return;
      if (mac) return window.setWindowButtonPosition(docked ? { x: 20, y: 23 } : BUTTONS);
      window.setTitleBarOverlay({
         height: docked ? 58 : 36,
         ...(paneText
            ? { color: '#00000000', symbolColor: paneText }
            : nativeTheme.shouldUseDarkColors
               ? { color: '#070709', symbolColor: '#ededed' }
               : { color: '#ededeb', symbolColor: '#1b1c20' }),
      });
   };
   paintCaption();
   nativeTheme.on('updated', paintCaption);
   window.once('closed', () => nativeTheme.removeListener('updated', paintCaption));
   attachWorkspace(window, {
      // Only a computed CSS colour is taken from the pane; undefined, after a crash, goes back to the system's.
      // VI: Chỉ nhận từ pane một màu CSS đã tính; undefined, sau khi sập, là quay về màu hệ thống.
      paintCaption: (colour, inTile) => {
         if (colour !== undefined && !(typeof colour === 'string' && /^rgba?\([\d., ]+\)$/.test(colour))) return;
         paneText = colour;
         docked = inTile === true;
         paintCaption();
      },
      openLink: (url, language) => void openFromPane(url, language).catch(console.error),
      openPage: openMenuPage,
      show: showMainWindow,
   });

   window.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      hideMainWindow(window);
   });
   window.on('closed', () => (mainWindow = undefined));
   // A slow start must not leave the app invisible. Only the first showing: later, show() would restore a window the
   // person minimised or hid, and isVisible() does not tell a minimised window apart on Windows.
   // VI: Mở chậm không được làm app vô hình. Chỉ cho lần hiện đầu: về sau show() sẽ mở lại cửa sổ người dùng đã thu
   // VI: nhỏ hay ẩn, và isVisible() không phân biệt được cửa sổ thu nhỏ trên Windows.
   const fallback = setTimeout(() => window.isDestroyed() || window.isVisible() || window.show(), 5000).unref();
   window.once('show', () => clearTimeout(fallback));

   openWorkspace();
}

function buildMenu() {
   return Menu.buildFromTemplate([
      ...(mac ? [{ role: 'appMenu' as const }] : []),
      { role: 'editMenu' },
      {
         label: 'View',
         submenu: [
            { role: 'resetZoom' },
            { role: 'zoomIn' },
            { role: 'zoomOut' },
            { type: 'separator' },
            { role: 'togglefullscreen' },
            ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }]),
         ],
      },
      { role: 'windowMenu' },
      {
         role: 'help',
         submenu: [
            {
               label: 'Tìm bản mới / Check for updates',
               enabled: app.isPackaged,
               click: () => void checkNow(),
            },
            { type: 'separator' },
            { label: 'Thoát / Quit', click: () => app.quit() },
         ],
      },
   ]);
}

// Tiles that change size animate their `clip-path`. Chromium moves such an animation to the compositor, where it can freeze or crash
// the whole window: no JavaScript runs then, and only ending the app helps. Without this feature the page draws the same picture itself.
// After an Electron update, repeat ai-orchestration.test.mjs on Windows without this line to see whether it can go.
// VI: Ô đổi kích thước có hiệu ứng trên `clip-path`. Chromium chuyển hiệu ứng đó sang compositor, ở đó nó có thể làm cả cửa sổ đứng
// VI: hình hoặc sập: lúc ấy không có JavaScript nào chạy và chỉ còn cách tắt app. Không có tính năng này thì trang tự vẽ đúng hình
// VI: đó. Khi nâng Electron, chạy lặp ai-orchestration.test.mjs trên Windows mà không có dòng này để biết đã bỏ được chưa.
app.commandLine.appendSwitch('disable-blink-features', 'CompositeClipPathAnimation');

if (app.requestSingleInstanceLock()) {
   app.setAppUserModelId(APP_ID);
   openFromArgs(process.argv);
   app.on('open-url', (event, link) => {
      event.preventDefault();
      openLink(link);
   });
   app.on('second-instance', (_event, args) => openFromArgs(args));
   let asking = false;
   app.on('before-quit', (event) => {
      if (quitting) return;
      event.preventDefault();
      if (asking || askUnsaved()) return;
      const answer = mayQuit();
      if (answer === 'stay') return cancelRestart();
      asking = true;
      void Promise.resolve().then(async () => {
         if (!(await gitDone())) {
            asking = false;
            return cancelRestart();
         }
         // Before the daemon is asked: one that does not answer is waited for much longer. VI: Đặt trước khi hỏi daemon: daemon không trả lời sẽ bị chờ lâu hơn nhiều.
         setTimeout(() => app.exit(0), 15_000).unref();
         await stopPreparing();
         if (answer === 'stop') await stopDaemon();
         await peopleAtRest();
         quitting = true;
         // What the page kept, such as the layout, is on disk before the process may be ended from outside. VI: Những gì trang đã lưu, như bố cục, nằm trên đĩa trước khi tiến trình có thể bị kết thúc từ bên ngoài.
         session.defaultSession.flushStorageData();
         app.quit();
      });
   });
   app.on('will-quit', leaveDaemon);
   app.on('quit', letGoOfPrograms);
   app.on('quit', endInTime);
   // A page or a helper process that ended by itself; the pane loads again (workspace.ts).
   // VI: Trang hoặc tiến trình phụ tự kết thúc; pane sẽ tải lại (workspace.ts).
   const ended = ({ reason, exitCode, type = 'page' }: { reason: string; exitCode: number; type?: string }) => {
      if (reason !== 'clean-exit' && !quitting) recordCrash(app.getPath('userData'), 'window', app.getVersion(), { gone: `${type} ${reason} ${exitCode}` });
   };
   app.on('render-process-gone', (_event, _contents, details) => ended(details));
   app.on('child-process-gone', (_event, details) => ended(details));
   app.on('web-contents-created', (_event, contents) => {
      if (isPane(contents)) lockPane(contents);
   });
   void app.whenReady().then(() => {
      session.defaultSession.setPermissionCheckHandler(() => false);
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
      Menu.setApplicationMenu(buildMenu());
      createTray();
      openMainWindow();
      watchUpdates(updatePolicy);
      for (const url of browserLinks.splice(0)) openOutside(url);
      app.on('activate', showMainWindow);
   });
} else {
   app.quit();
}

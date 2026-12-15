import { join } from 'node:path';
import {
   app,
   BaseWindow,
   BrowserWindow,
   dialog,
   Menu,
   session,
   shell,
   WebContentsView,
   type WebContents,
} from 'electron';
import { hasFlowieOrigin, isFlowiePage, isSignInPage, opensOutside } from './addresses';

// Installed copies always open the real server: an environment variable on someone's machine must
// not be able to point the app at a look-alike sign-in page.
// VI: Bản đã cài luôn mở server thật: một biến môi trường trên máy người dùng không được phép trỏ
// VI: app tới một trang đăng nhập giả.
const FLOWIE = new URL(
   (!app.isPackaged && process.env.FLOWIE_DESKTOP_URL) || 'https://poc-dtd.bsr.com.vn/flowie'
);
const PERMISSIONS = new Set([
   'notifications',
   'clipboard-read',
   'clipboard-sanitized-write',
   'fullscreen',
]);
const ERR_ABORTED = -3;

const webPreferences = {
   preload: join(__dirname, 'preload.js'),
   additionalArguments: [`--flowie-origin=${FLOWIE.origin}`],
};

let mainWindow: BaseWindow | undefined;

function openOutside(url: string) {
   if (opensOutside(url)) shell.openExternal(url).catch((error) => console.error(error));
}

// A link meant for a new tab that turns into a download or leaves Flowie would otherwise leave an
// empty window behind. The main page is not a BrowserWindow, so it is never closed here.
// VI: Link mở tab mới mà hoá ra là tải file hoặc rời Flowie sẽ để lại một cửa sổ trống. Trang chính
// VI: không phải BrowserWindow nên không bao giờ bị đóng ở đây.
function closeEmptyWindow(contents: WebContents) {
   if (!contents.getURL()) BrowserWindow.fromWebContents(contents)?.close();
}

// Applies to every page the app ever creates, including windows opened by Flowie itself.
// VI: Áp dụng cho mọi trang app tạo ra, kể cả cửa sổ do chính Flowie mở.
function guardPage(contents: WebContents) {
   const keepInside = (event: Electron.Event<{ url: string; isMainFrame: boolean }>) => {
      const { url } = event;
      if (!event.isMainFrame || isFlowiePage(url, FLOWIE) || isSignInPage(url)) return;
      event.preventDefault();
      openOutside(url);
      closeEmptyWindow(contents);
   };
   contents.on('will-navigate', keepInside);
   contents.on('will-redirect', keepInside);

   // Flowie's own pages stay in the app because the system browser may not be signed in.
   // VI: Trang của Flowie ở lại trong app vì trình duyệt hệ thống có thể chưa đăng nhập.
   contents.setWindowOpenHandler(({ url }) => {
      if (isFlowiePage(url, FLOWIE)) {
         return { action: 'allow', overrideBrowserWindowOptions: { webPreferences } };
      }
      openOutside(url);
      return { action: 'deny' };
   });

   // Electron silently keeps the page when it has unsaved changes; browsers ask, so the app asks.
   // VI: Electron âm thầm giữ trang lại khi còn thay đổi chưa lưu; trình duyệt thì hỏi, nên app hỏi.
   contents.on('will-prevent-unload', (event) => {
      const choice = dialog.showMessageBoxSync({
         type: 'warning',
         message: 'Rời trang này? / Leave this page?',
         detail: 'Thay đổi chưa lưu có thể bị mất.\nChanges you made may not be saved.',
         buttons: ['Rời trang / Leave', 'Ở lại / Stay'],
         defaultId: 1,
         cancelId: 1,
      });
      if (choice === 0) event.preventDefault();
   });

   contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === ERR_ABORTED || !/^https?:/.test(url)) return;
      contents
         .loadFile(join(__dirname, '../offline.html'), { query: { url, error: description } })
         .catch((error) => console.error(error));
   });
}

function openMainWindow() {
   const window = new BaseWindow({
      name: 'main',
      windowStatePersistence: true,
      width: 1280,
      height: 800,
      title: 'Flowie',
   });
   const view = new WebContentsView({ webPreferences });
   const contents = view.webContents;
   mainWindow = window;
   window.contentView.addChildView(view);

   const fillWindow = () => {
      const [width, height] = window.getContentSize();
      view.setBounds({ x: 0, y: 0, width, height });
   };
   fillWindow();
   window.on('resize', fillWindow);

   // BaseWindow does not own the page inside it: the page is asked to close first, so it can warn
   // about unsaved changes, and only then does the window go and the app quit.
   // VI: BaseWindow không sở hữu trang bên trong: trang được yêu cầu đóng trước để kịp cảnh báo thay
   // VI: đổi chưa lưu, sau đó cửa sổ mới đóng và app thoát.
   window.on('close', (event) => {
      event.preventDefault();
      contents.close({ waitForBeforeUnload: true });
   });
   contents.on('destroyed', () => {
      window.destroy();
      mainWindow = undefined;
      app.quit();
   });

   // A failed load is shown by the did-fail-load handler.
   // VI: Lỗi tải trang đã được hiển thị ở handler did-fail-load.
   contents.loadURL(FLOWIE.href).catch(() => {});

   // A restored window gets the keyboard, but the page inside it does not until it is asked to.
   // VI: Cửa sổ vừa mở lại nhận bàn phím, nhưng trang bên trong thì chưa cho tới khi được yêu cầu.
   window.on('focus', () => contents.focus());
   contents.focus();
}

function buildMenu() {
   const onPage =
      (act: (contents: WebContents) => void) => (_item: unknown, window?: BaseWindow) => {
         const view = window?.contentView.children[0];
         if (window instanceof BrowserWindow) act(window.webContents);
         else if (view instanceof WebContentsView) act(view.webContents);
      };
   const mac = process.platform === 'darwin';
   return Menu.buildFromTemplate([
      ...(mac ? [{ role: 'appMenu' as const }] : []),
      { role: 'editMenu' },
      {
         label: 'View',
         submenu: [
            {
               label: 'Back',
               accelerator: mac ? 'Cmd+[' : 'Alt+Left',
               click: onPage((contents) => contents.navigationHistory.goBack()),
            },
            {
               label: 'Forward',
               accelerator: mac ? 'Cmd+]' : 'Alt+Right',
               click: onPage((contents) => contents.navigationHistory.goForward()),
            },
            {
               label: 'Reload',
               accelerator: 'CmdOrCtrl+R',
               click: onPage((contents) => contents.reload()),
            },
            { type: 'separator' },
            { role: 'resetZoom' },
            { role: 'zoomIn' },
            { role: 'zoomOut' },
            { type: 'separator' },
            { role: 'togglefullscreen' },
            ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }]),
         ],
      },
      { role: 'windowMenu' },
   ]);
}

if (app.requestSingleInstanceLock()) {
   app.on('second-instance', () => {
      if (!mainWindow) return openMainWindow();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
   });
   app.on('web-contents-created', (_event, contents) => guardPage(contents));
   void app.whenReady().then(() => {
      session.defaultSession.setPermissionCheckHandler(
         (_contents, permission, origin) =>
            PERMISSIONS.has(permission) && hasFlowieOrigin(origin, FLOWIE)
      );
      session.defaultSession.setPermissionRequestHandler(
         (_contents, permission, respond, { requestingUrl }) =>
            respond(PERMISSIONS.has(permission) && hasFlowieOrigin(requestingUrl, FLOWIE))
      );
      session.defaultSession.on('will-download', (_event, _item, contents) =>
         closeEmptyWindow(contents)
      );
      Menu.setApplicationMenu(buildMenu());
      openMainWindow();
   });
} else {
   app.quit();
}

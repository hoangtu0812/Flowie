import { join } from 'node:path';
import {
   app,
   BaseWindow,
   BrowserWindow,
   clipboard,
   dialog,
   ipcMain,
   Menu,
   nativeImage,
   screen,
   session,
   shell,
   Tray,
   webContents,
   WebContentsView,
   type IpcMainEvent,
   type IpcMainInvokeEvent,
   type MenuItemConstructorOptions,
   type WebContents,
} from 'electron';
import {
   hasFlowieOrigin,
   isFlowiePage,
   isSignedOutPage,
   isSignInPage,
   linkedPage,
   opensOutside,
   workspaceSlug,
} from './addresses';
import { openFindBar } from './find';
import { chatWebUrl } from './ai/chat-links';
import { cancelRestart, checkNow, restart, versionItems, watchUpdates } from './updates';
import {
   attachWorkspace,
   isPane,
   lockPane,
   leaveDaemon,
   mayQuit,
   stopDaemon,
   openWorkspace,
   setContent,
   setSignedIn,
   setTheme,
   showFlowie,
   showWorkspace,
   toggleWorkspace,
   readWorkspaces,
   workspaceIsOpen,
   openPlace,
   setPageHearsUpdates,
   updatePolicy,
} from './workspace';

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

// Windows shows notifications only for a name it knows: the installer must give its shortcut the
// same one. Electron registers the running program under this name as the one a notification click starts
// (a Start menu shortcut and a toast activator), so Flowie run from source or by the tests takes another
// name: under the same one, a click on the installed app's "restart and update" notification opened
// Electron from a worktree instead. src/daemon.ts uses the same names.
// VI: Windows chỉ hiện thông báo cho tên mà nó biết: bộ cài phải đặt đúng tên này cho shortcut. Electron đăng ký
// VI: chương trình đang chạy dưới tên này làm chương trình được mở khi bấm thông báo (shortcut Start menu và toast
// VI: activator), nên Flowie chạy từ mã nguồn hay bởi test dùng tên khác: nếu trùng tên, bấm thông báo "khởi động
// VI: lại để cập nhật" của bản cài sẽ mở Electron của một worktree. src/daemon.ts dùng cùng các tên này.
const APP_ID = app.isPackaged ? 'io.flowie.desktop' : 'io.flowie.desktop.dev';

// The windows' own icon on Windows. Without it the taskbar button falls back to the running program's,
// which is Electron's atom for `pnpm dev`.
// VI: Icon riêng của cửa sổ trên Windows. Thiếu nó, nút taskbar dùng icon của chương trình đang chạy, tức hình
// VI: nguyên tử của Electron khi `pnpm dev`.
const windowIcon = process.platform === 'win32' ? { icon: join(__dirname, '../icons/icon.ico') } : {};

const webPreferences = {
   preload: join(__dirname, 'preload.js'),
   additionalArguments: [`--flowie-origin=${FLOWIE.origin}`],
};

let mainWindow: BaseWindow | undefined;
let mainPage: WebContents | undefined;
let firstPage = FLOWIE.href;
let tray: Tray;
let quitting = false;
let unread = { count: 0, badge: '' };

function showMainWindow() {
   if (!mainWindow) return;
   if (mainWindow.isMinimized()) mainWindow.restore();
   mainWindow.show();
   mainWindow.focus();
   // Windows forgets the overlay while the window is out of the taskbar.
   // VI: Windows quên biểu tượng phủ trong lúc cửa sổ không có mặt trên taskbar.
   showUnread();
}

// A link that started the app arrives before there is a window, so it becomes the first page. One
// that is missing or refused only brings the window to the front.
// VI: Link dùng để mở app đến trước khi có cửa sổ, nên nó thành trang đầu tiên. Không có link hoặc
// VI: link bị từ chối thì chỉ đưa cửa sổ lên trước.
function openLink(link = '') {
   // A notification that started the app names a place in AI Workspace. VI: Thông báo mở app nêu một chỗ trong AI Workspace.
   const place = /^flowie:\/\/ai-workspace\/open\?place=([^&#]+)/i.exec(link)?.[1];
   if (place) {
      try {
         const parsed = JSON.parse(decodeURIComponent(place)) as unknown;
         openPlace(parsed);
      } catch {
         // A broken link opens nothing. VI: Link hỏng thì không mở gì.
      }
      return;
   }
   const url = linkedPage(link, FLOWIE);
   if (!mainPage) {
      if (url) firstPage = url;
      return;
   }
   showMainWindow();
   if (!url) return;
   showFlowie();
   mainPage.loadURL(url).catch(() => {});
}

// Windows passes the link as an argument; macOS sends an event.
// VI: Windows truyền link qua tham số; macOS gửi qua sự kiện.
function linkIn(args: string[]) {
   return args.find((argument) => /^flowie:/i.test(argument));
}

function hideMainWindow(window: BaseWindow) {
   // A full-screen window hidden on macOS leaves an empty black space behind.
   // VI: Cửa sổ toàn màn hình bị ẩn trên macOS sẽ để lại một màn hình đen trống.
   if (window.isFullScreen()) {
      window.once('leave-full-screen', () => window.hide());
      window.setFullScreen(false);
   } else window.hide();
}

function showUnread() {
   const { count, badge } = unread;
   const text = count ? `Flowie · ${count} chưa đọc / unread` : 'Flowie';
   tray.setToolTip(text);
   if (process.platform === 'win32') {
      mainWindow?.setOverlayIcon(count ? nativeImage.createFromDataURL(badge) : null, text);
   } else app.setBadgeCount(count);
}

function buildTrayMenu() {
   return Menu.buildFromTemplate([
      { label: 'Mở Flowie / Open Flowie', click: showMainWindow },
      {
         label: 'Tự khởi động cùng máy / Open at login',
         type: 'checkbox',
         // From source this would register Electron itself, not Flowie.
         // VI: Khi chạy từ mã nguồn, việc này sẽ đăng ký chính Electron chứ không phải Flowie.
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
   const windows = process.platform === 'win32';
   tray = new Tray(join(__dirname, '../icons', windows ? 'icon.ico' : 'tray.png'));
   // Built on every opening, because start at login can also be changed in the system's settings.
   // VI: Dựng lại mỗi lần mở, vì tự khởi động còn có thể đổi trong cài đặt của hệ điều hành.
   const openMenu = () => tray.popUpContextMenu(buildTrayMenu());
   tray.on('click', windows ? showMainWindow : openMenu);
   tray.on('right-click', openMenu);
   showUnread();
}

// Only a top-level Flowie page may call the bridge.
// VI: Chỉ trang Flowie ở khung chính mới được gọi bridge.
function isFromFlowie({ sender, senderFrame }: IpcMainEvent | IpcMainInvokeEvent) {
   return senderFrame === sender.mainFrame && isFlowiePage(senderFrame.url, FLOWIE);
}

// The workspaces belong to the main window: a window Flowie opened sees and steers none of them.
// VI: Các workspace thuộc về cửa sổ chính: cửa sổ do Flowie mở không thấy và không điều khiển được.
const isMainFlowie = (event: IpcMainEvent | IpcMainInvokeEvent) =>
   isFromFlowie(event) && !childWindow(event.sender);

function openOutside(url: string) {
   if (opensOutside(url)) shell.openExternal(url).catch((error) => console.error(error));
}

// A link in a terminal goes where the same link in a Flowie page would.
// VI: Link trong terminal mở ở đúng nơi mà cùng link đó trong trang Flowie sẽ mở.
function openFromTerminal(url: string) {
   if (!isFlowiePage(url, FLOWIE)) return openOutside(url);
   // A failed load is shown by the did-fail-load handler.
   // VI: Lỗi tải trang đã được hiển thị ở handler did-fail-load.
   new BrowserWindow({ ...windowIcon, webPreferences }).loadURL(url).catch(() => {});
}

async function openFromPane(link: string, chatLanguage?: 'en' | 'vi') {
   if (!chatLanguage) return openFromTerminal(link);
   const url = chatWebUrl(link);
   if (!url) return;
   if (url.protocol !== 'https:' && url.host !== FLOWIE.host) {
      const vi = chatLanguage === 'vi';
      const options = {
         type: 'question' as const,
         buttons: vi ? ['Hủy', 'Mở liên kết'] : ['Cancel', 'Open link'],
         defaultId: 0,
         cancelId: 0,
         message: vi ? 'Mở liên kết HTTP này?' : 'Open this HTTP link?',
         detail: url.href,
      };
      const { response } = mainWindow && !mainWindow.isDestroyed()
         ? await dialog.showMessageBox(mainWindow, options)
         : await dialog.showMessageBox(options);
      if (response !== 1) return;
   }
   openOutside(url.href);
}

// The gear menu's pages, by name: the pane cannot choose an address. Flowie's open in the main window, in the
// workspace of the page it shows (`?help` and `?create` open the web's Help & feedback dialogs), through the
// same path as a flowie:// link; without a workspace, Flowie's home finds one. GitHub opens in the browser.
// VI: Các trang của menu bánh răng, theo tên: pane không chọn được địa chỉ. Trang Flowie mở trong cửa sổ chính, ở
// VI: workspace của trang đang hiện (`?help` và `?create` mở hộp thoại Trợ giúp & phản hồi của web), qua cùng đường
// VI: với link flowie://; không có workspace thì trang chủ Flowie tự tìm. GitHub mở bằng trình duyệt.
const FLOWIE_PAGES: Record<string, string> = {
   account: 'settings/profile',
   feedback: 'inbox?create=issue',
   guide: 'inbox?help=guide',
   'whats-new': 'inbox?help=updates',
};

function openMenuPage(name: unknown) {
   if (name === 'github') return openOutside('https://github.com/hoangtu0812/Flowie');
   if (typeof name !== 'string' || !Object.hasOwn(FLOWIE_PAGES, name)) return;
   const slug = mainPage && workspaceSlug(mainPage.getURL(), FLOWIE);
   if (slug) return openLink(`flowie://${slug}/${FLOWIE_PAGES[name]}`);
   showMainWindow();
   showFlowie();
   mainPage?.loadURL(FLOWIE.href).catch(() => {});
}

const askLeave = () =>
   dialog.showMessageBoxSync({
      type: 'warning',
      message: 'Rời trang này? / Leave this page?',
      detail: 'Thay đổi chưa lưu có thể bị mất.\nChanges you made may not be saved.',
      buttons: ['Rời trang / Leave', 'Ở lại / Stay'],
      defaultId: 1,
      cancelId: 1,
   }) === 0;

// Whether a page would ask before it is left: its beforeunload handlers are run on a BeforeUnloadEvent that does not
// unload anything. It runs in the frame's current document at once, like the real beforeunload, and does not wait for
// images or other resources still loading. A page that has failed or has no document does not ask.
// VI: Trang có hỏi trước khi bị rời không: chạy các handler beforeunload của nó trên một BeforeUnloadEvent không rời
// VI: trang. Chạy ngay trong tài liệu hiện tại của frame, như beforeunload thật, không chờ ảnh hay tài nguyên còn đang
// VI: tải. Trang đã hỏng hoặc chưa có tài liệu thì không hỏi.
const WOULD_ASK = `(() => {
   const event = document.createEvent('BeforeUnloadEvent');
   event.initEvent('beforeunload', false, true);
   dispatchEvent(event);
   return event.defaultPrevented || !!event.returnValue;
})()`;

// Before a quit closes or stops anything, every open page (the Flowie window and every window it opened) with
// unsaved changes is asked whether to leave it, in front. One Stay calls the whole quit off with every page, window,
// session and the daemon as they were; otherwise the pages are closed without being asked twice.
// VI: Trước khi lần thoát đóng hay dừng bất cứ thứ gì, mọi trang đang mở (cửa sổ Flowie và mọi cửa sổ nó mở) còn
// VI: thay đổi chưa lưu được hỏi có rời không, ở phía trước. Một lần Ở lại huỷ cả lần thoát, mọi trang, cửa sổ, phiên
// VI: và daemon giữ nguyên; nếu không, các trang được đóng mà không bị hỏi lần hai.
async function pagesMayLeave() {
   for (const page of webContents.getAllWebContents()) {
      if (page.isDestroyed() || isPane(page) || !page.getURL()) continue;
      const answer = Promise.resolve()
         .then(() => page.mainFrame.executeJavaScript(WOULD_ASK))
         .then(Boolean, () => false);
      const first = await Promise.race([answer, new Promise<undefined>((resolve) => setTimeout(resolve, 2000))]);
      const asks = first ?? (await answerOrGiveUp(page, answer));
      if (asks === 'stay') return false;
      if (!asks || page.isDestroyed()) continue;
      showPage(page);
      if (!askLeave()) return false;
   }
   return true;
}

function showPage(page: WebContents) {
   const window = childWindow(page);
   if (window) window.show();
   else showMainWindow();
}

// A page whose script has not answered for 2 seconds may be hung, or only busy. The person is told that its unsaved
// work may be lost and chooses Quit anyway or Stay, while the page keeps its chance: if it answers first, the question
// goes away and the page is asked like any other, so a page that is only slow never loses a draft without asking.
// VI: Trang mà script chưa trả lời sau 2 giây có thể đã treo, hoặc chỉ đang bận. Người dùng được báo thay đổi chưa
// VI: lưu trong cửa sổ đó có thể mất và chọn Vẫn thoát hay Ở lại, trong khi trang vẫn còn cơ hội: nếu trang trả lời
// VI: trước, câu hỏi biến mất và trang được hỏi như mọi trang khác, nên trang chỉ chậm không bao giờ mất bản nháp mà
// VI: không được hỏi.
async function answerOrGiveUp(page: WebContents, answer: Promise<boolean>) {
   showPage(page);
   const withdraw = new AbortController();
   const choice = dialog
      .showMessageBox(childWindow(page) ?? mainWindow!, {
         type: 'warning',
         message: 'Một cửa sổ Flowie không phản hồi. / A Flowie window is not responding.',
         detail:
            'Thay đổi chưa lưu trong cửa sổ đó có thể bị mất nếu thoát.\nUnsaved work in that window may be lost if you quit.',
         buttons: ['Vẫn thoát / Quit anyway', 'Ở lại / Stay'],
         defaultId: 1,
         cancelId: 1,
         signal: withdraw.signal,
      })
      .then(({ response }) => (response === 0 ? ('quit' as const) : ('stay' as const)));
   const first = await Promise.race([choice, answer]);
   if (first === 'stay') return 'stay';
   if (first === 'quit') return false;
   withdraw.abort();
   return first;
}

// Every page has agreed, so the quit is carried out without asking or waiting on any page: windows Flowie opened are
// closed at once, and if the app is still running after 15 seconds it exits.
// VI: Mọi trang đã đồng ý, nên lần thoát được làm mà không hỏi hay chờ trang nào: cửa sổ do Flowie mở được đóng ngay,
// VI: và nếu sau 15 giây app vẫn còn chạy thì app tự thoát.
function quitConfirmed() {
   quitting = true;
   for (const window of BrowserWindow.getAllWindows()) if (childWindow(window.webContents)) window.destroy();
   setTimeout(() => app.exit(0), 15_000).unref();
   app.quit();
}

// Electron also finds the main window here, although it is not a BrowserWindow.
// VI: Electron trả về cả cửa sổ chính ở đây, dù nó không phải BrowserWindow.
function childWindow(contents: WebContents) {
   const window = BrowserWindow.fromWebContents(contents);
   return window === mainWindow ? null : window;
}

// A link meant for a new tab that turns into a download or leaves Flowie would otherwise leave an
// empty window behind.
// VI: Link mở tab mới mà hoá ra là tải file hoặc rời Flowie sẽ để lại một cửa sổ trống.
function closeEmptyWindow(contents: WebContents) {
   if (!contents.getURL()) childWindow(contents)?.close();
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

   // Browsers offer these on a right click; Electron offers nothing. A page with a menu of its own
   // keeps it.
   // VI: Trình duyệt có sẵn các mục này khi bấm chuột phải, còn Electron thì không có gì. Chỗ nào trang
   // VI: đã có menu riêng thì vẫn dùng menu đó.
   contents.on('context-menu', (_event, { x, y, ...target }) => {
      const { isEditable, editFlags, linkURL, mediaType, dictionarySuggestions } = target;
      const items: MenuItemConstructorOptions[] = dictionarySuggestions.map((word) => ({
         label: word,
         click: () => contents.replaceMisspelling(word),
      }));
      if (linkURL) {
         const click = () => clipboard.writeText(linkURL);
         items.push({ label: 'Sao chép link / Copy link', click });
      }
      if (mediaType === 'image') {
         const click = () => contents.copyImageAt(x, y);
         items.push({ label: 'Sao chép ảnh / Copy image', click });
      }
      const copy = {
         label: 'Sao chép / Copy',
         enabled: editFlags.canCopy,
         click: () => contents.copy(),
      };
      if (isEditable) {
         items.push(
            { label: 'Cắt / Cut', enabled: editFlags.canCut, click: () => contents.cut() },
            copy,
            { label: 'Dán / Paste', enabled: editFlags.canPaste, click: () => contents.paste() }
         );
      } else if (editFlags.canCopy) items.push(copy);
      if (items.length) Menu.buildFromTemplate(items).popup();
   });

   // Electron silently keeps the page when it has unsaved changes; browsers ask, so the app asks.
   // VI: Electron âm thầm giữ trang lại khi còn thay đổi chưa lưu; trình duyệt thì hỏi, nên app hỏi.
   // A quit has already asked every page (`pagesMayLeave`), so its closing pages are left without asking again.
   // VI: Lần thoát đã hỏi mọi trang (`pagesMayLeave`), nên các trang đóng trong lần thoát đó được rời mà không hỏi lại.
   contents.on('will-prevent-unload', (event) => {
      if (quitting || askLeave()) event.preventDefault();
   });

   contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === ERR_ABORTED || !/^https?:/.test(url)) return;
      contents
         .loadFile(join(__dirname, '../offline.html'), { query: { url, error: description } })
         .catch((error) => console.error(error));
   });
}

function openMainWindow() {
   // On macOS, a window that first covers the whole screen never remembers a size given to it later.
   // VI: Trên macOS, cửa sổ ban đầu phủ kín màn hình thì không nhớ được kích thước chỉnh sau đó.
   const { width, height } = screen.getPrimaryDisplay().workAreaSize;
   const window = new BaseWindow({
      name: 'main',
      windowStatePersistence: true,
      width: Math.min(1280, width - 80),
      height: Math.min(800, height - 80),
      title: 'Flowie',
      ...windowIcon,
      // No system title bar or menu bar, as in Orca: the app draws its own (workspace.ts, the pane), and
      // the system keeps only its window buttons.
      // VI: Không có thanh tiêu đề hay thanh menu của hệ thống, như Orca: app tự vẽ thanh của mình (workspace.ts, pane),
      // VI: hệ thống chỉ giữ các nút cửa sổ.
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
      ...(process.platform === 'darwin'
         ? { trafficLightPosition: { x: 12, y: 11 } }
         : { titleBarOverlay: { color: '#f5f5f5', symbolColor: '#3a3a3a', height: 36 } }),
   });
   const view = new WebContentsView({ webPreferences });
   const contents = view.webContents;
   mainWindow = window;
   mainPage = contents;
   window.contentView.addChildView(view);
   attachWorkspace(window, view, {
      openLink: (url, language) => void openFromPane(url, language).catch(console.error),
      openPage: openMenuPage,
      show: showMainWindow,
   });

   // Closing only hides the window, so notifications keep arriving. To quit, the page is asked to
   // close first, so it can warn about unsaved changes, because BaseWindow does not own it.
   // VI: Đóng chỉ là ẩn cửa sổ, để thông báo vẫn đến. Khi thoát, trang được yêu cầu đóng trước để kịp
   // VI: cảnh báo thay đổi chưa lưu, vì BaseWindow không sở hữu trang.
   // A confirmed quit has asked the page already (`pagesMayLeave`), so it closes without waiting on the page's
   // beforeunload, which a hung page would never finish.
   // VI: Lần thoát đã xác nhận thì đã hỏi trang rồi (`pagesMayLeave`), nên đóng mà không chờ beforeunload của trang,
   // VI: thứ mà trang bị treo không bao giờ chạy xong.
   window.on('close', (event) => {
      event.preventDefault();
      if (quitting) contents.close();
      else hideMainWindow(window);
   });
   contents.on('destroyed', () => {
      window.destroy();
      mainWindow = mainPage = undefined;
      app.quit();
   });

   // A newly loaded page has not said anything yet, and it may not be Flowie.
   // VI: Trang vừa tải chưa gửi gì, và có thể không phải Flowie.
   contents.on('did-navigate', () => {
      unread = { count: 0, badge: '' };
      showUnread();
   });

   // The workspace is for people who are signed in. The retry page says nothing about that, so it
   // changes nothing.
   // VI: Workspace dành cho người đã đăng nhập. Trang thử lại không cho biết điều đó nên không đổi gì.
   const followSignIn = (url: string) => {
      if (!isFlowiePage(url, FLOWIE) && !isSignInPage(url)) return;
      const signedIn = !isSignInPage(url) && !isSignedOutPage(url, FLOWIE);
      setSignedIn(signedIn);
      Menu.getApplicationMenu()!.getMenuItemById('workspace')!.enabled = signedIn;
   };
   contents.on('did-navigate', (_event, url) => followSignIn(url));
   contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) followSignIn(url);
   });

   // A failed load is shown by the did-fail-load handler.
   // VI: Lỗi tải trang đã được hiển thị ở handler did-fail-load.
   contents.loadURL(firstPage).catch(() => {});
   contents.focus();
}

function buildMenu() {
   const onPage =
      (act: (contents: WebContents, window: BaseWindow) => void) =>
      (_item: unknown, window?: BaseWindow) => {
         const view = window?.contentView.children[0];
         if (window instanceof BrowserWindow) act(window.webContents, window);
         // Not on a page nobody sees. VI: Không tác động vào trang đang không hiện.
         else if (window && view instanceof WebContentsView && !workspaceIsOpen()) {
            act(view.webContents, window);
         }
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
            {
               label: 'Find in Page',
               accelerator: 'CmdOrCtrl+F',
               click: onPage((contents, window) => openFindBar(window, contents)),
            },
            {
               label: 'Print…',
               accelerator: 'CmdOrCtrl+P',
               click: onPage((contents) => contents.print()),
            },
            { type: 'separator' },
            { role: 'resetZoom' },
            { role: 'zoomIn' },
            { role: 'zoomOut' },
            { type: 'separator' },
            { role: 'togglefullscreen' },
            {
               id: 'workspace',
               label: 'AI Workspace',
               accelerator: 'CmdOrCtrl+J',
               enabled: false,
               click: () => {
                  showMainWindow();
                  toggleWorkspace();
               },
            },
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
         ],
      },
   ]);
}

if (app.requestSingleInstanceLock()) {
   app.setAppUserModelId(APP_ID);
   openLink(linkIn(process.argv));
   app.on('open-url', (event, link) => {
      event.preventDefault();
      openLink(link);
   });
   // A quit asks first, then does: the sessions question (mayQuit), then every page with unsaved changes
   // (pagesMayLeave). Only when all agree are the sessions stopped, while every page is still alive, and the app
   // quits for real (`quitting`). A quit asked for while those questions are open waits for them.
   // VI: Lần thoát hỏi trước rồi mới làm: câu hỏi về phiên (mayQuit), rồi mọi trang còn thay đổi chưa lưu
   // VI: (pagesMayLeave). Chỉ khi tất cả đồng ý mới dừng phiên, lúc mọi trang vẫn còn sống, và app thoát thật
   // VI: (`quitting`). Lần thoát được yêu cầu trong lúc đang hỏi thì chờ các câu hỏi đó.
   let asking = false;
   app.on('before-quit', (event) => {
      if (quitting) return;
      event.preventDefault();
      if (asking) return;
      const answer = mayQuit();
      if (answer === 'stay') return cancelRestart();
      asking = true;
      void pagesMayLeave().then(async (leave) => {
         if (leave && answer === 'stop') await stopDaemon();
         asking = false;
         if (!leave) return cancelRestart();
         quitConfirmed();
      });
   });
   app.on('will-quit', leaveDaemon);
   ipcMain.on('unread', (event, count: unknown, badge: unknown) => {
      if (!isFromFlowie(event) || childWindow(event.sender)) return;
      if (!Number.isSafeInteger(count) || typeof badge !== 'string') return;
      unread = { count: Math.max(0, count as number), badge };
      showUnread();
   });
   ipcMain.on('theme', (event, theme: unknown) => {
      if (isFromFlowie(event) && !childWindow(event.sender)) setTheme(theme);
   });
   ipcMain.on('open-workspace', (event, task: unknown) => {
      if (!isFromFlowie(event)) return;
      showMainWindow();
      openWorkspace(task);
   });
   // Bridge version 4: the sidebar reads the workspaces and shows one where the page says.
   // VI: Bridge version 4: sidebar đọc danh sách workspace và hiện một workspace ở chỗ trang báo.
   ipcMain.handle('workspaces', (event) => (isMainFlowie(event) ? readWorkspaces() : undefined));
   ipcMain.on('workspace-show', (event, id: unknown) => {
      if (isMainFlowie(event)) showWorkspace(id);
   });
   ipcMain.on('workspace-hide', (event) => {
      if (isMainFlowie(event)) showFlowie();
   });
   ipcMain.on('workspace-bounds', (event, box: unknown) => {
      if (isMainFlowie(event)) setContent(box);
   });
   // Bridge version 5: the page shows update notices itself and can restart into a downloaded version.
   // VI: Bridge version 5: trang tự hiện thông báo cập nhật và có thể khởi động lại lên bản đã tải.
   ipcMain.on('updates-listen', (event, listening: unknown) => {
      if (isMainFlowie(event)) setPageHearsUpdates(listening === true);
   });
   ipcMain.on('update-restart', (event) => {
      if (isMainFlowie(event)) restart();
   });
   ipcMain.on('show', (event) => {
      if (!isFromFlowie(event)) return;
      const child = childWindow(event.sender);
      if (child) return child.show();
      showMainWindow();
      showFlowie();
   });
   app.on('web-contents-created', (_event, contents) =>
      isPane(contents) ? lockPane(contents) : guardPage(contents)
   );
   void app.whenReady().then(() => {
      // Only Flowie pages get these permissions. VI: Chỉ trang Flowie được các quyền này.
      const allowed = (_contents: WebContents | null, permission: string, origin: string) =>
         PERMISSIONS.has(permission) && hasFlowieOrigin(origin, FLOWIE);
      session.defaultSession.setPermissionCheckHandler(allowed);
      session.defaultSession.setPermissionRequestHandler(
         (contents, permission, respond, { requestingUrl }) =>
            respond(allowed(contents, permission, requestingUrl))
      );
      session.defaultSession.on('will-download', (_event, _item, contents) =>
         closeEmptyWindow(contents)
      );
      Menu.setApplicationMenu(buildMenu());
      createTray();
      openMainWindow();
      watchUpdates(updatePolicy);
      app.on('second-instance', (_event, args) => openLink(linkIn(args)));
      app.on('activate', showMainWindow);
   });
} else {
   app.quit();
}

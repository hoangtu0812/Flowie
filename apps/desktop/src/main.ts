import { join } from 'node:path';
import { app, BaseWindow, dialog, Menu, nativeTheme, screen, session, shell, Tray } from 'electron';
import { linkedPage, linkRule, opensOutside } from './addresses';
import { desktopSession, sessionRequest } from './desktop-session';
import { cancelRestart, checkNow, versionItems, watchUpdates } from './updates';
import { chatWebUrl } from './ai/chat-links';
import {
   attachWorkspace, isPane, keepLinkHost, leaveDaemon, linkHosts, lockPane, mayQuit, openPlace, openWorkspace, stopDaemon, updatePolicy, useAccountLocale,
} from './workspace';

// The installed app uses the trusted Flowie server for sign-in, browser links and session checks.
// VI: Bản đã cài dùng máy chủ Flowie tin cậy để đăng nhập, mở link trình duyệt và kiểm tra phiên.
const FLOWIE = new URL(
   (!app.isPackaged && process.env.FLOWIE_DESKTOP_URL) || 'https://poc-dtd.bsr.com.vn/flowie'
);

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
         const { worktreeId, chatId, tabId, botId, activity } = place;
         if ([worktreeId, chatId, tabId, botId].some((id) => id !== undefined && typeof id !== 'string')) return;
         if (activity === true || botId || worktreeId) {
            showMainWindow();
            openPlace({ worktreeId, chatId, tabId, botId, activity: activity === true });
         }
      } catch {
         // Invalid notification links are ignored. VI: Link thông báo sai định dạng được bỏ qua.
      }
      return;
   }
   const url = linkedPage(link, FLOWIE);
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

// A link from the pane (chat, bot, Markdown, terminal, pull request): a flowie:// page, or a plain web address by the
// rule in addresses.ts, asking with the whole address shown. Every Flowie page opens in the system browser, like any site.
// VI: Link từ pane (chat, bot, Markdown, terminal, pull request): trang flowie://, hoặc địa chỉ web thường theo quy tắc ở
// VI: addresses.ts, khi hỏi thì hiện đủ địa chỉ. Mọi trang Flowie mở bằng trình duyệt hệ thống như mọi trang khác.
async function openFromPane(link: string, language: 'en' | 'vi') {
   if (/^flowie:/i.test(link)) return openLink(link);
   const url = chatWebUrl(link);
   const rule = url && linkRule(url, FLOWIE, linkHosts());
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

const FLOWIE_PAGES: Record<string, string> = {
   account: 'settings/profile',
   feedback: 'inbox?create=issue',
   guide: 'inbox?help=guide',
   'whats-new': 'inbox?help=updates',
};

const request = sessionRequest(FLOWIE);

// The account's workspace: the one it prefers, or else its first. VI: Workspace của tài khoản: cái được ưu tiên, nếu không thì cái đầu.
async function accountWorkspace() {
   const [memberships, preferences] = await Promise.all([
      request('/workspaces/me').then((result) => result.ok ? result.json() : undefined).catch(() => undefined),
      request('/users/me/ui-preferences').then((result) => result.ok ? result.json() : undefined).catch(() => undefined),
   ]);
   const workspaces: { workspace?: { id: string; slug: string } }[] =
      Array.isArray(memberships?.data) ? memberships.data : [];
   const preferred = preferences?.data?.values?.defaultWorkspaceId;
   return workspaces.find(({ workspace }) => workspace?.id === preferred)?.workspace ?? workspaces[0]?.workspace;
}

async function openMenuPage(name: unknown) {
   if (name === 'github') return openOutside('https://github.com/hoangtu0812/Flowie');
   if (typeof name !== 'string' || !Object.hasOwn(FLOWIE_PAGES, name)) return;
   // Resolve the workspace from the account, independently of the browser's own session.
   // VI: Xác định workspace từ tài khoản, độc lập với phiên riêng của trình duyệt.
   const workspace = await accountWorkspace();
   const page = workspace && linkedPage(`flowie://${workspace.slug}/${FLOWIE_PAGES[name]}`, FLOWIE);
   openOutside(page || FLOWIE.href);
}

// A task for a chat's brief (DTD-1823): itself, its three latest comments and its documents, read with the
// person's sign-in; anything missing or refused is no task.
// VI: Task cho tóm tắt của chat (DTD-1823): bản thân task, ba comment mới nhất và tài liệu, đọc bằng phiên đăng nhập
// VI: của người dùng; thiếu hay bị từ chối thì coi như không có task.
async function readTask(id: string) {
   if (!/^[A-Z][A-Z0-9]{1,9}-\d{1,6}$/.test(id)) return undefined;
   const workspace = await accountWorkspace();
   if (!workspace) return undefined;
   const json = (path: string) => request(path).then((result) => (result.ok ? result.json() : undefined)).catch(() => undefined);
   const query = `workspaceId=${encodeURIComponent(workspace.id)}`;
   const issue = (await json(`/issues/lookup/${encodeURIComponent(id)}?${query}`))?.data;
   if (!issue?.id) return undefined;
   const issueQuery = `${query}&issueId=${encodeURIComponent(issue.id)}`;
   const [comments, documents] = await Promise.all([
      json(`/comments?${issueQuery}&limit=3`),
      json(`/documents/issue-links?${issueQuery}`),
   ]);
   const text = (value: unknown) => (typeof value === 'string' ? value : '');
   return {
      identifier: text(issue.identifier) || id,
      title: text(issue.title),
      status: text(issue.status?.name) || undefined,
      priority: text(issue.priority) || undefined,
      parent: text(issue.parent?.identifier) || undefined,
      description: text(issue.description) || undefined,
      comments: (Array.isArray(comments?.data) ? comments.data : [])
         .filter((comment: { deletedAt?: unknown; content?: unknown }) => !comment.deletedAt && text(comment.content))
         .reverse()
         .map((comment: { author?: { name?: unknown }; createdAt?: unknown; content?: unknown }) => ({
            author: text(comment.author?.name) || 'someone',
            at: text(comment.createdAt),
            text: text(comment.content),
         })),
      documents: (Array.isArray(documents?.data) ? documents.data : [])
         .map((document: { id?: unknown; title?: unknown }) => ({ id: text(document.id), title: text(document.title) }))
         .filter(({ id, title }: { id: string; title: string }) => id && title),
   };
}

function openMainWindow() {
   const { width, height } = screen.getPrimaryDisplay().workAreaSize;
   const window = new BaseWindow({
      name: 'main',
      windowStatePersistence: true,
      width: Math.min(1280, width - 80),
      height: Math.min(800, height - 80),
      title: 'Flowie',
      // Shown once AI Workspace or the sign-in view has drawn, so the session check shows no empty window.
      // VI: Chỉ hiện khi AI Workspace hoặc view đăng nhập đã vẽ, để lúc kiểm tra phiên không hiện cửa sổ trống.
      show: false,
      ...(windows ? { icon: join(__dirname, '../icons/icon.ico') } : {}),
      titleBarStyle: mac ? 'hiddenInset' : 'hidden',
      ...(mac
         ? { trafficLightPosition: { x: 12, y: 11 } }
         : { titleBarOverlay: { color: '#f5f5f5', symbolColor: '#3a3a3a', height: 36 } }),
   });
   mainWindow = window;
   if (!mac) {
      const matchSystemCaption = () => window.setTitleBarOverlay(nativeTheme.shouldUseDarkColors
         ? { color: '#2a2a2a', symbolColor: '#e5e5e5' }
         : { color: '#f5f5f5', symbolColor: '#3a3a3a' });
      matchSystemCaption();
      nativeTheme.on('updated', matchSystemCaption);
      window.once('closed', () => nativeTheme.removeListener('updated', matchSystemCaption));
   }
   attachWorkspace(window, {
      openLink: (url, language) => void openFromPane(url, language).catch(console.error),
      openPage: (page) => void openMenuPage(page),
      show: showMainWindow,
      readTask,
   });

   window.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      hideMainWindow(window);
   });
   window.on('closed', () => (mainWindow = undefined));
   // A slow server must not leave the app invisible. Only the first showing: later, show() would restore a window the
   // person minimised or hid, and isVisible() does not tell a minimised window apart on Windows.
   // VI: Server chậm không được làm app vô hình. Chỉ cho lần hiện đầu: về sau show() sẽ mở lại cửa sổ người dùng đã thu
   // VI: nhỏ hay ẩn, và isVisible() không phân biệt được cửa sổ thu nhỏ trên Windows.
   const fallback = setTimeout(() => window.isDestroyed() || window.isVisible() || window.show(), 5000).unref();
   window.once('show', () => clearTimeout(fallback));

   void desktopSession(FLOWIE, window, () => {
      openWorkspace();
      void request('/users/me/ui-preferences')
         .then((result) => result.ok ? result.json() : undefined)
         .then((result) => useAccountLocale(result?.data?.values?.locale))
         .catch(() => {});
   }, openLink)();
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
      if (asking) return;
      const answer = mayQuit();
      if (answer === 'stay') return cancelRestart();
      asking = true;
      void Promise.resolve().then(async () => {
         if (answer === 'stop') await stopDaemon();
         quitting = true;
         setTimeout(() => app.exit(0), 15_000).unref();
         app.quit();
      });
   });
   app.on('will-quit', leaveDaemon);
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

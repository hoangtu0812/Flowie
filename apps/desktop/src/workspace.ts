import { join } from 'node:path';
import { session, WebContentsView, type BaseWindow, type WebContents } from 'electron';

const MIN_WIDTH = 320;
const MAX_SHARE = 0.7;

let window: BaseWindow;
let page: WebContentsView;
let pane: WebContentsView | undefined;
let active: WebContentsView;
let wanted = 480;
let theme: unknown;

// The pane keeps its data apart from Flowie's: it has no sign-in, and Flowie cannot read what it saves.
// VI: Dữ liệu của pane tách khỏi dữ liệu của Flowie: pane không có phiên đăng nhập, và Flowie không đọc
// VI: được những gì pane lưu.
const paneSession = () => session.fromPartition('persist:workspace');

export function isPane(contents: WebContents) {
   return contents.session === paneSession();
}

// The pane's preload will reach programs and files on this computer, so no page but ours may ever load
// with it, Flowie's included.
// VI: Preload của pane sẽ chạm tới chương trình và file trên máy, nên không trang nào ngoài trang của app
// VI: được mở cùng nó, kể cả trang Flowie.
export function lockPane(contents: WebContents) {
   contents.on('will-frame-navigate', (event) => event.preventDefault());
   contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Shares the window between the Flowie page and the pane on its right.
// VI: Chia cửa sổ giữa trang Flowie và pane ở bên phải.
export function attachWorkspace(mainWindow: BaseWindow, mainPage: WebContentsView) {
   window = mainWindow;
   page = active = mainPage;
   layOut();
   window.on('resize', layOut);

   // A restored window gets the keyboard, but nothing inside it does until it is asked to.
   // VI: Cửa sổ vừa mở lại nhận bàn phím, nhưng bên trong thì chưa có gì nhận cho tới khi được yêu cầu.
   page.webContents.on('focus', () => (active = page));
   window.on('focus', () => active.webContents.focus());
   page.webContents.once('destroyed', () => pane?.webContents.close());
}

export function toggleWorkspace() {
   pane ??= createPane();
   pane.setVisible(!pane.getVisible());
   layOut();
   active = pane.getVisible() ? pane : page;
   active.webContents.focus();
}

// The only thing Flowie's page can pass to the pane. The pane checks every value before using it.
// VI: Thứ duy nhất trang Flowie chuyển được sang pane. Pane kiểm tra từng giá trị trước khi dùng.
export function setTheme(value: unknown) {
   theme = value;
   pane?.webContents.send('theme', theme);
}

function layOut() {
   const [width, height] = window.getContentSize();
   const side = pane?.getVisible()
      ? Math.round(Math.min(Math.max(wanted, MIN_WIDTH), width * MAX_SHARE))
      : 0;
   page.setBounds({ x: 0, y: 0, width: width - side, height });
   pane?.setBounds({ x: width - side, y: 0, width: side, height });
}

function createPane() {
   const view = new WebContentsView({
      webPreferences: { preload: join(__dirname, 'workspace-pane.js'), session: paneSession() },
   });
   const contents = view.webContents;
   contents.session.setPermissionCheckHandler(() => false);
   contents.session.setPermissionRequestHandler((_contents, _permission, respond) =>
      respond(false)
   );
   contents.on('focus', () => (active = view));

   // Only this pane can send on its own channels; the same names sent by another page end nowhere.
   // VI: Chỉ pane này gửi được trên kênh của nó; trang khác gửi cùng tên kênh thì không tới đâu cả.
   contents.ipc.on('width', (_event, width: number) => {
      if (!Number.isFinite(width)) return;
      wanted = width;
      layOut();
   });
   contents.ipc.on('close', toggleWorkspace);
   contents.on('did-finish-load', () => theme && contents.send('theme', theme));

   view.setVisible(false);
   window.contentView.addChildView(view);
   contents.loadFile(join(__dirname, '../workspace.html')).catch((error) => console.error(error));
   return view;
}

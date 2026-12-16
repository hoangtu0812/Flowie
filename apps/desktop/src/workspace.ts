// AI Workspace in the app window: a view of its own that, like Orca, covers the whole window when open,
// while the Flowie page waits underneath. Its interface (src/ai-ui) talks only to the channels in
// src/ai/ipc.ts; the Flowie page can only open it, read a list of worktrees without folders, and show one.
// VI: AI Workspace trong cửa sổ app: một view riêng, như Orca, phủ cả cửa sổ khi mở, còn trang Flowie chờ ở
// VI: dưới. Giao diện của nó (src/ai-ui) chỉ nói chuyện với các kênh trong src/ai/ipc.ts; trang Flowie chỉ
// VI: mở được nó, đọc danh sách worktree không kèm thư mục, và hiện một worktree.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { app, dialog, session, WebContentsView, type BaseWindow, type WebContents } from 'electron';
import { answerPane } from './ai/ipc';
import { Chats } from './ai/chat';
import { Usage } from './ai/usage';
import { Ptys } from './ai/pty';
import { Store } from './ai/store';
import { Workspaces } from './ai/workspaces';

let window: BaseWindow;
let page: WebContentsView;
let pane: WebContentsView | undefined;
let active: WebContentsView;
let theme: unknown;
let signedIn = false;
let paneOpen = false;
let store: Store | undefined;
let workspaces: Workspaces | undefined;
let ptys: Ptys | undefined;
let chats: Chats | undefined;
let usage: Usage | undefined;
let terminalHasKeys = false;

// The Flowie page names a worktree only by an id made here. VI: Trang Flowie chỉ gọi worktree bằng id tạo ở đây.
const ids = new Map<string, string>();
const worktreeIds = new Map<string, string>();
let shownId: string | undefined;

// The pane keeps its data apart from Flowie's: it has no sign-in, and Flowie cannot read what it saves.
// VI: Dữ liệu của pane tách khỏi Flowie: pane không có phiên đăng nhập, Flowie không đọc được thứ pane lưu.
const paneSession = () => session.fromPartition('persist:workspace');

export const isPane = (contents: WebContents) => contents.session === paneSession();

// The pane's preload reaches programs and files on this computer, so no page but ours may load with it.
// VI: Preload của pane chạm tới chương trình và file trên máy, nên không trang nào khác được mở cùng nó.
export function lockPane(contents: WebContents) {
   contents.on('will-frame-navigate', (event) => event.preventDefault());
   contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

let openLink: (url: string) => void = () => {};

export function attachWorkspace(
   mainWindow: BaseWindow,
   mainPage: WebContentsView,
   actions: { openLink: (url: string) => void }
) {
   ({ openLink } = actions);
   window = mainWindow;
   page = active = mainPage;
   layOut();
   window.on('resize', layOut);
   window.contentView.on('bounds-changed', layOut);
   page.webContents.on('focus', () => (active = page));
   window.on('focus', () => active.webContents.focus());
   page.webContents.once('destroyed', () => pane?.webContents.close());
}

function model() {
   store ??= new Store(join(app.getPath('userData'), 'ai-workspace.json'));
   workspaces ??= new Workspaces(store);
   ptys ??= new Ptys(
      (channel, ...values) => {
         if (pane && !pane.webContents.isDestroyed()) pane.webContents.send(channel, ...values);
      },
      () => void publish()
   );
   const listed = workspaces;
   chats ??= new Chats(
      join(app.getPath('userData'), 'ai-chats'),
      (channel, ...values) => {
         if (pane && !pane.webContents.isDestroyed()) pane.webContents.send(channel, ...values);
      },
      async (worktreeId) => {
         const all = (await listed.list()).flatMap(({ worktrees }) => worktrees);
         const worktree = all.find(({ id }) => id === worktreeId);
         if (!worktree) throw new Error('This worktree is gone.');
         return worktree.path;
      }
   );
   const settings = store;
   usage ??= new Usage(
      (all) => {
         if (pane && !pane.webContents.isDestroyed()) pane.webContents.send('ai:usage', all);
      },
      (agent) => settings.get().settings.usage?.[agent] !== false
   );
   return { store, workspaces, ptys, chats, usage };
}

export const workspaceIsOpen = () => paneOpen;

export function toggleWorkspace() {
   if (signedIn) setOpen(!paneOpen);
}

export function showFlowie() {
   if (paneOpen) setOpen(false);
}

function setOpen(open: boolean) {
   pane ??= createPane();
   if (open && !paneOpen) window.contentView.addChildView(pane);
   paneOpen = open;
   if (!open) shownId = undefined;
   pane.setVisible(open);
   page.setVisible(!open);
   layOut();
   active = open ? pane : page;
   active.webContents.focus();
   void publish();
}

function layOut() {
   const [width, height] = window.getContentSize();
   page.setBounds({ x: 0, y: 0, width, height });
   pane?.setBounds({ x: 0, y: 0, width, height });
}

// From the Flowie page: open AI Workspace, with Create worktree when nothing is named.
// VI: Từ trang Flowie: mở AI Workspace, kèm Tạo worktree khi không nêu gì.
export function openWorkspace(_task?: unknown) {
   if (!signedIn) return;
   if (!paneOpen) setOpen(true);
   pane?.webContents.send('app:create-worktree');
}

export function showWorkspace(id: unknown) {
   const worktreeId = typeof id === 'string' ? worktreeIds.get(id) : undefined;
   if (!signedIn || !worktreeId) return;
   if (!paneOpen) setOpen(true);
   shownId = id as string;
   pane?.webContents.send('app:show-worktree', worktreeId);
   void publish();
}

// The page still reports its content box (bridge version 4); the workspace covers the whole window.
// VI: Trang vẫn báo khung nội dung (bridge version 4); workspace phủ cả cửa sổ.
export function setContent(_value: unknown) {}

// What the Flowie sidebar may see: names, branches and states, never a folder.
// VI: Những gì sidebar Flowie được thấy: tên, nhánh, trạng thái, không bao giờ có thư mục.
export async function workspaceTree() {
   if (!workspaces) return { repositories: [] };
   const listings = await workspaces.list();
   const idOf = (worktreeId: string) => {
      if (!ids.has(worktreeId)) {
         const id = randomUUID();
         ids.set(worktreeId, id);
         worktreeIds.set(id, worktreeId);
      }
      return ids.get(worktreeId)!;
   };
   return {
      shown: paneOpen ? shownId : undefined,
      repositories: listings.map(({ repo, worktrees }) => ({
         name: repo.displayName,
         workspaces: worktrees.map((worktree) => ({
            id: idOf(worktree.id),
            title: worktree.displayName || worktree.name,
            branch: worktree.branch,
            state: ptys?.running(worktree.id).length ? 'open' : '',
            agent: worktree.createdWithAgent,
            folders: 1,
         })),
      })),
   };
}

async function publish() {
   if (!page.webContents.isDestroyed() && workspaces) {
      page.webContents.send('workspaces', await workspaceTree());
   }
}

export function setSignedIn(value: boolean) {
   if (!value) showFlowie();
   signedIn = value;
}

// The Flowie sidebar asks once drawn; the model is read then, without making the pane.
// VI: Sidebar Flowie hỏi ngay khi vẽ; lúc đó đọc mô hình, chưa cần tạo pane.
export function readWorkspaces() {
   if (signedIn) model();
   return workspaceTree();
}

// Quitting stops the terminals for now (the session daemon, DTD-1664, will keep them), so the person
// decides.
// VI: Thoát app hiện vẫn dừng terminal (daemon phiên, DTD-1664, sẽ giữ chúng), nên người dùng quyết định.
export function mayQuit() {
   store?.flush();
   const count = ptys?.running().length ?? 0;
   const talking = chats?.working() ?? 0;
   const quit =
      (!count && !talking) ||
      dialog.showMessageBoxSync({
         type: 'warning',
         message:
            'Thoát và dừng các terminal và agent đang chạy? / Quit and stop the running terminals and agents?',
         detail: `AI Workspace: ${count} terminal, ${talking} chat`,
         buttons: ['Thoát / Quit', 'Ở lại / Stay'],
         defaultId: 1,
         cancelId: 1,
      }) === 0;
   // Chats keep their journal, so the next start resumes each session. VI: Chat giữ journal để lần sau resume.
   if (quit) chats?.closeAll();
   return quit;
}

// Only light or dark and the language are taken from the page. VI: Chỉ lấy sáng/tối và ngôn ngữ từ trang.
export function setTheme(value: unknown) {
   theme = value;
   pane?.webContents.send('app:theme', theme);
}

function createPane() {
   const view = new WebContentsView({
      webPreferences: {
         preload: join(__dirname, 'ai-pane.js'),
         session: paneSession(),
         // Terminals go on, and must be read, while the pane is hidden.
         // VI: Terminal vẫn chạy, và vẫn phải được đọc, khi pane bị ẩn.
         backgroundThrottling: false,
      },
   });
   const contents = view.webContents;
   contents.session.setPermissionCheckHandler(() => false);
   contents.session.setPermissionRequestHandler((_contents, _permission, respond) =>
      respond(false)
   );
   contents.on('focus', () => (active = view));
   answerPane(contents, () => window, { ...model(), close: showFlowie });
   // On Windows the menu would take Ctrl+R, Ctrl+W and others before the terminal gets them; Ctrl+J stays
   // with the app, so the keyboard can always leave.
   // VI: Trên Windows, menu sẽ lấy mất Ctrl+R, Ctrl+W… trước terminal; Ctrl+J vẫn thuộc về app để luôn rời
   // VI: được bằng bàn phím.
   contents.ipc.on('app:terminal-has-keys', (_event, value: boolean) => (terminalHasKeys = value));
   // A link in a terminal goes where the same link in a Flowie page would.
   // VI: Link trong terminal mở đúng nơi mà cùng link đó trong trang Flowie sẽ mở.
   contents.ipc.on('app:open-link', (_event, url: unknown) => {
      if (typeof url === 'string' && /^https?:\/\//.test(url)) openLink(url);
   });
   contents.on('before-input-event', (_event, { control, key }) =>
      contents.setIgnoreMenuShortcuts(
         process.platform === 'win32' && terminalHasKeys && control && key.toLowerCase() !== 'j'
      )
   );
   contents.on('did-finish-load', () => {
      if (theme) contents.send('app:theme', theme);
   });
   contents.on('render-process-gone', (_event, { reason }) => {
      if (reason !== 'clean-exit') contents.reload();
   });
   view.setVisible(false);
   window.contentView.addChildView(view);
   contents.loadFile(join(__dirname, '../ai.html')).catch((error) => console.error(error));
   return view;
}

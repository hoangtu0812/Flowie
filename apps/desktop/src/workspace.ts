import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
   app,
   dialog,
   Notification,
   session,
   shell,
   WebContentsView,
   type BaseWindow,
   type Rectangle,
   type WebContents,
} from 'electron';
import { installedAgents, whatIsMissing, type Agent } from './agents';
import {
   changes,
   commit,
   createPullRequest,
   fileDiff,
   findPullRequest,
   listFiles,
   push,
   readFile,
   readPullRequest,
   summary,
} from './changes';
import { linkDaemon, type Link, type Message } from './daemon-link';
import {
   branches,
   checkBranch,
   createWorkspace,
   git,
   describe,
   findRepository,
   isTask,
   Problem,
   removeWorkspace,
   unsavedWork,
   workspaceRoot,
   type Repository,
} from './git';
import {
   cleanName,
   isAgent,
   makeSession,
   readSessions,
   sessionsOk,
   withSessions,
   writeSessions,
} from './sessions';
import type { readTasks } from './tasks';

const NOTICES: Record<string, string> = {
   blocked: 'đang chờ bạn trả lời / is waiting for you',
   turn: 'đang chờ bạn / is waiting for you',
   done: 'đã làm xong / has finished',
   error: 'đã dừng vì lỗi / stopped with an error',
};

let window: BaseWindow;
let page: WebContentsView;
let pane: WebContentsView | undefined;
let active: WebContentsView;
let theme: unknown;
let signedIn = false;
let task: string | undefined;
let showWindow: () => void;
let openLink: (url: string) => void;
let tasks: ReturnType<typeof readTasks>;
let taskPage: (url: string) => { url: string; code?: string } | undefined;
let showInFlowie: (url: string) => void;
let terminalHasKeys = false;

// The task page shown beside the workspace, where the pane says its column is. The pane learns only the
// task's code and never sees the page.
// VI: Trang task hiện cạnh workspace, ở chỗ pane báo là cột của nó. Pane chỉ biết mã task, không bao giờ
// VI: thấy trang.
let taskView: WebContentsView | undefined;
let taskBounds: Rectangle | undefined;
let taskShown = false;

// The person wants the workspace shown. It sits on the content area the Flowie page reports (CSS
// pixels of the page): unknown while the page has never reported, as an older website never does, and
// then the workspace covers the whole window as it used to; null while something of the page, such as
// a dialog, must stay uncovered.
// VI: Người dùng muốn workspace hiện ra. Nó nằm trên vùng nội dung mà trang Flowie báo (pixel CSS của
// VI: trang): chưa biết khi trang chưa từng báo, như website cũ, và khi đó workspace phủ cả cửa sổ như
// VI: trước; null khi có thứ gì của trang, như hộp thoại, không được bị che.
let paneOpen = false;
let content: Rectangle | null | undefined;

// The last tree the pane drew. The Flowie page sees it without any folder: each workspace is named by
// an id made here, which is the only thing the page can send back.
// VI: Cây mà pane vẽ gần nhất. Trang Flowie thấy cây này mà không có thư mục nào: mỗi workspace mang một
// VI: id tạo ở đây, và đó là thứ duy nhất trang gửi lại được.
let drawnTree: unknown;
const ids = new Map<string, string>();
const paths = new Map<string, string>();
const STATES = new Set(['blocked', 'turn', 'error', 'working', 'done', 'idle', 'open', 'stopped']);

// The terminals the session daemon keeps (daemon.ts), by the id the pane gave each, with the folder they
// run in and what the pane needs to show them again. `attached` are those the pane shows now.
// VI: Các terminal daemon phiên đang giữ (daemon.ts), theo id mà pane đặt cho từng cái, kèm thư mục chúng
// VI: chạy và những gì pane cần để hiện lại. `attached` là những cái pane đang hiện.
type Info = { path: string; key: string; name: string; agent?: Agent };
const terminals = new Map<string, Info & { running: boolean }>();
const attached = new Set<string>();
const removed = new Map<string, () => void>();
let link: Promise<Link | undefined> | undefined;
let notice: Notification | undefined;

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

// The workspace lies on the content area of the Flowie page, beside its sidebar. The one out of sight
// goes on.
// VI: Workspace nằm trên vùng nội dung của trang Flowie, cạnh sidebar của trang. Bên không hiện vẫn
// VI: tiếp tục chạy.
export function attachWorkspace(
   mainWindow: BaseWindow,
   mainPage: WebContentsView,
   actions: {
      showWindow: () => void;
      openLink: (url: string) => void;
      tasks: ReturnType<typeof readTasks>;
      taskPage: typeof taskPage;
      showInFlowie: (url: string) => void;
   }
) {
   ({ showWindow, openLink, tasks, taskPage, showInFlowie } = actions);
   window = mainWindow;
   page = active = mainPage;
   layOut();
   // The content area also shrinks when the menu bar of Windows appears, which resizes nothing.
   // VI: Vùng nội dung cũng co lại khi thanh menu của Windows hiện ra, mà việc đó không đổi kích thước
   // VI: cửa sổ.
   window.on('resize', layOut);
   window.contentView.on('bounds-changed', layOut);

   // A restored window gets the keyboard, but nothing inside it does until it is asked to.
   // VI: Cửa sổ vừa mở lại nhận bàn phím, nhưng bên trong thì chưa có gì nhận cho tới khi được yêu cầu.
   page.webContents.on('focus', () => (active = page));
   window.on('focus', () => active.webContents.focus());
   // A page just loaded has not said where its content is, and may be an older website.
   // VI: Trang vừa tải chưa báo vùng nội dung ở đâu, và có thể là website cũ.
   page.webContents.on('did-navigate', () => {
      content = undefined;
      showViews();
   });
   page.webContents.once('destroyed', () => {
      pane?.webContents.close();
      taskView?.webContents.close();
   });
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
   const opening = open && !paneOpen;
   if (opening) {
      // Again on top: the find bar of the page may have come later, and the task page sits on the pane.
      // VI: Đưa lên trên cùng: ô tìm của trang có thể được tạo sau, và trang task nằm trên pane.
      window.contentView.addChildView(pane);
      if (taskView) window.contentView.addChildView(taskView);
   }
   paneOpen = open;
   showViews();
   active = open ? pane : page;
   active.webContents.focus();
   if (opening) pane.webContents.send('opened');
   publish();
}

// Beside a Flowie sidebar that lists the workspaces, which a page shows by reporting its content area,
// the pane has no navigation of its own: no project tree, no task table. Beside an older website it
// keeps them, since nothing else lists the workspaces there.
// VI: Cạnh sidebar Flowie có liệt kê workspace, tức trang đã báo vùng nội dung, pane không có điều
// VI: hướng riêng: không cây dự án, không bảng task. Cạnh website cũ thì giữ lại, vì ở đó không có gì khác
// VI: liệt kê workspace.
const beside = () => content !== undefined;
function tellBeside() {
   pane?.webContents.send('beside', beside());
}

// What a page asks for is only shown: the pane's form is where a person decides, and the page cannot
// reach it.
// VI: Điều trang web yêu cầu chỉ được hiện ra: người dùng quyết định ở form trong pane, nơi trang web
// VI: không chạm tới được.
//
// Beside the sidebar, the + of AI Workspace and "Open with…" of a task page open the New workspace
// form at once, with the task filled in when there is one.
// VI: Cạnh sidebar, nút + của AI Workspace và "Mở bằng…" của trang task mở ngay form New workspace, điền
// VI: sẵn task nếu có.
export function openWorkspace(wantedTask: unknown) {
   if (!signedIn) return;
   if (!paneOpen) setOpen(true);
   if (isTask(wantedTask)) {
      task = wantedTask;
      pane?.webContents.send('task');
   } else if (beside()) pane?.webContents.send('create');
}

// Opens the system's folder picker for a code folder to add; the page never names a folder.
// VI: Mở hộp chọn thư mục của hệ điều hành để thêm thư mục code; trang không bao giờ chỉ ra thư mục nào.
export async function addFolder() {
   if (!signedIn) return;
   pane ??= createPane();
   try {
      if (await addRepository()) pane.webContents.send('task');
   } catch (cause) {
      const { vi, en } = cause as Problem;
      const words = cause instanceof Problem ? `${vi}\n${en}` : (cause as Error).message;
      await dialog.showMessageBox(window, { type: 'warning', message: words });
   }
}

// The Flowie page names a workspace by the id it was given; any other value does nothing.
// VI: Trang Flowie gọi workspace bằng id nó được cấp; giá trị khác thì không làm gì.
export function showWorkspace(id: unknown) {
   const path = typeof id === 'string' ? paths.get(id) : undefined;
   if (!signedIn || !path) return;
   if (!paneOpen) setOpen(true);
   pane?.webContents.send('show-workspace', path);
   publish();
}

export function setContent(value: unknown) {
   content = value === null ? null : (boundsOf(value) ?? null);
   showViews();
}

// The workspaces as the Flowie page may see them. VI: Các workspace theo cách trang Flowie được thấy.
export function workspaceTree() {
   const tree = drawnTree as { shown?: unknown; repositories?: unknown } | undefined;
   const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 200) : '');
   const list = (value: unknown, most: number): any[] =>
      Array.isArray(value) ? value.slice(0, most) : [];
   const idOf = (path: string) => {
      if (!ids.has(path)) {
         const id = randomUUID();
         ids.set(path, id);
         paths.set(id, path);
      }
      return ids.get(path)!;
   };
   const repositories = list(tree?.repositories, 100).map((repository) => ({
      name: basename(text(repository?.path)),
      workspaces: list(repository?.workspaces, 200)
         .filter((workspace) => typeof workspace?.key === 'string')
         .map((workspace) => ({
            id: idOf(workspace.key),
            task: isTask(workspace.task) ? (workspace.task as string) : undefined,
            title: text(workspace.title) || undefined,
            branch: text(workspace.branch),
            state: STATES.has(workspace.state) ? (workspace.state as string) : '',
            agent: isAgent(workspace.agent) ? (workspace.agent as string) : undefined,
            folders: Number.isSafeInteger(workspace.folders) ? (workspace.folders as number) : 1,
         })),
   }));
   const shown = paneOpen && typeof tree?.shown === 'string' ? ids.get(tree.shown) : undefined;
   return { shown, repositories };
}

// While the app quits, the pane may still report a tree after the Flowie page is gone; Electron then
// gives the view no webContents at all.
// VI: Trong lúc app thoát, pane có thể vẫn báo cây sau khi trang Flowie đã mất; khi đó Electron trả về
// VI: view không còn webContents.
function publish() {
   const contents = page.webContents as WebContents | undefined;
   if (drawnTree !== undefined && contents && !contents.isDestroyed()) {
      contents.send('workspaces', workspaceTree());
   }
}

export function setSignedIn(value: boolean) {
   if (!value) {
      showFlowie();
      closeTaskView();
   }
   signedIn = value;
}

// The sidebar asks as soon as it is drawn, so the pane is made then, hidden, and lists the workspaces
// before anyone opens one. A page that never asks, such as an older website, makes no pane.
// VI: Sidebar hỏi ngay khi được vẽ, nên pane được tạo lúc đó, ở trạng thái ẩn, và liệt kê workspace
// VI: trước khi ai mở. Trang không bao giờ hỏi, như website cũ, thì không tạo pane.
export function readWorkspaces() {
   if (signedIn) pane ??= createPane();
   return workspaceTree();
}

export const isTaskView = (contents: WebContents) => contents === taskView?.webContents;

// Terminals go on in the daemon after the app quits, unless the person stops them. An update must
// stop them: the installer replaces the program the daemon runs.
// VI: Terminal vẫn chạy trong daemon sau khi app thoát, trừ khi người dùng dừng chúng. Cập nhật thì phải
// VI: dừng: bộ cài thay chính chương trình mà daemon đang chạy.
export function mayQuit(updating: boolean): 'quit' | 'stop' | 'stay' {
   const paths = new Set(
      [...terminals.values()].filter(({ running }) => running).map(({ path }) => path)
   );
   if (!paths.size) return 'quit';
   const choices = updating ? (['stop', 'stay'] as const) : (['quit', 'stop', 'stay'] as const);
   const words = {
      quit: 'Thoát, terminal vẫn chạy / Quit, terminals keep running',
      stop: updating
         ? 'Dừng terminal và cập nhật / Stop the terminals and update'
         : 'Dừng terminal và thoát / Stop the terminals and quit',
      stay: 'Ở lại / Stay',
   };
   const response = dialog.showMessageBoxSync({
      type: 'warning',
      message: updating
         ? 'Cập nhật sẽ dừng các terminal. / Updating stops the terminals.'
         : 'Các terminal đang chạy. / Terminals are running.',
      detail: `AI Workspace: ${[...paths].map((path) => basename(path)).join(', ')}`,
      buttons: choices.map((choice) => words[choice]),
      defaultId: 0,
      cancelId: choices.length - 1,
   });
   return choices[response] ?? 'stay';
}

// Stops every terminal and the daemon with them. VI: Dừng mọi terminal và cả daemon.
export async function stopTerminals() {
   const linked = await link;
   if (!linked) return;
   linked.send({ type: 'quit' });
   await Promise.race([linked.closed, new Promise((resolve) => setTimeout(resolve, 5000))]);
}

// The pane checks every value before using it.
// VI: Pane kiểm tra từng giá trị trước khi dùng.
export function setTheme(value: unknown) {
   theme = value;
   pane?.webContents.send('theme', theme);
}

// The Flowie page is always shown, except under a workspace that covers the whole window.
// VI: Trang Flowie luôn hiện, trừ khi bị workspace phủ kín cả cửa sổ.
function showViews() {
   tellBeside();
   pane?.setVisible(paneOpen && content !== null);
   page.setVisible(!(paneOpen && content === undefined));
   layOut();
}

function layOut() {
   const [width, height] = window.getContentSize();
   page.setBounds({ x: 0, y: 0, width, height });
   pane?.setBounds(paneBounds(width, height));
   placeTask();
}

// The page measures in its own pixels, which zooming makes larger; the box stays inside the window.
// VI: Trang đo bằng pixel của nó, và phóng to làm pixel lớn hơn; khung luôn nằm trong cửa sổ.
function paneBounds(width: number, height: number): Rectangle {
   if (!content) return { x: 0, y: 0, width, height };
   const zoom = page.webContents.getZoomFactor();
   const x = Math.min(Math.round(content.x * zoom), width);
   const y = Math.min(Math.round(content.y * zoom), height);
   return {
      x,
      y,
      width: Math.min(Math.round(content.width * zoom), width - x),
      height: Math.min(Math.round(content.height * zoom), height - y),
   };
}

// Without a preload the page has no `flowieDesktop`: it cannot open the workspace inside itself, and
// sends neither the theme nor the unread count, which belong to the main page.
// VI: Không có preload thì trang không có `flowieDesktop`: không mở được workspace bên trong chính nó,
// VI: và không gửi theme hay số chưa đọc, vốn thuộc về trang chính.
function createTaskView() {
   // A task page that went away left its view behind: removing a view while the window is being torn
   // down keeps the app from quitting, so it is removed here instead.
   // VI: Trang task đã mất để lại view của nó: gỡ view trong lúc cửa sổ đang bị huỷ làm app không thoát
   // VI: được, nên view được gỡ ở đây.
   for (const child of window.contentView.children) {
      if (child instanceof WebContentsView && child.webContents.isDestroyed()) {
         window.contentView.removeChildView(child);
      }
   }
   const view = new WebContentsView();
   view.setVisible(false);
   window.contentView.addChildView(view);
   view.webContents.on('focus', () => (active = view));
   // A page that is gone, however it went, is forgotten, so the next task makes a new one. The pane is
   // not told here: the view also goes when the app quits, and a message to a pane that is closing then
   // keeps the app from quitting. Signing out tells the pane itself (closeTaskView).
   // VI: Trang đã mất, dù bằng cách nào, thì bị quên đi, để task sau tạo trang mới. Ở đây không báo cho
   // VI: pane: view cũng mất khi app thoát, và khi đó gửi tin cho pane đang đóng làm app không thoát được.
   // VI: Đăng xuất thì tự báo cho pane (closeTaskView).
   view.webContents.once('destroyed', () => {
      if (taskView !== view) return;
      taskView = undefined;
      hideTask();
   });
   return view;
}

// A link to a task page is opened beside the workspace, and the pane is told which task to name.
// VI: Link tới trang task được mở cạnh workspace, và pane được báo tên task để hiện.
function showTask(contents: WebContents, { url, code }: { url: string; code?: string }) {
   taskView ??= createTaskView();
   if (!taskShown || taskView.webContents.getURL() !== url) {
      // A failed load is shown by the did-fail-load handler of main.ts.
      // VI: Lỗi tải trang đã được hiển thị ở handler did-fail-load của main.ts.
      taskView.webContents.loadURL(url).catch(() => {});
   }
   taskShown = true;
   contents.send('task-panel', code ?? '');
}

// The view is shown only while the workspace is open and the pane has said where the column is; the
// pane says nothing while one of its dialogs is open, so the page never covers it.
// VI: View chỉ hiện khi workspace đang mở và pane đã báo vị trí cột; pane báo trống khi đang mở hộp
// VI: thoại, để trang không bao giờ che hộp thoại.
function placeTask() {
   if (!taskView) return;
   const shown = taskShown && !!taskBounds && !!pane?.getVisible();
   if (shown) {
      // The pane measures in its own pixels, which zooming makes larger, from its own corner.
      // VI: Pane đo bằng pixel của nó, và phóng to làm pixel lớn hơn, tính từ góc của chính pane.
      const zoom = pane!.webContents.getZoomFactor();
      const origin = pane!.getBounds();
      const { x, y, width, height } = taskBounds!;
      taskView.setBounds({
         x: origin.x + Math.round(x * zoom),
         y: origin.y + Math.round(y * zoom),
         width: Math.round(width * zoom),
         height: Math.round(height * zoom),
      });
   }
   taskView.setVisible(shown);
   if (!shown && active === taskView) {
      active = pane ?? page;
      if (window.isFocused()) active.webContents.focus();
   }
}

function hideTask() {
   taskShown = false;
   placeTask();
}

function closeTaskView() {
   hideTask();
   pane?.webContents.send('task-closed');
   taskView?.webContents.close();
}

// Only a box of plain, finite numbers is taken. VI: Chỉ nhận một khung gồm các số hữu hạn.
function boundsOf(value: unknown): Rectangle | undefined {
   const box = value as Record<string, unknown> | null;
   const keys = ['x', 'y', 'width', 'height'] as const;
   if (!box || !keys.every((key) => Number.isFinite(box[key]) && (box[key] as number) >= 0)) return;
   const [x, y, width, height] = keys.map((key) => box[key] as number);
   return { x, y, width, height };
}

function createPane() {
   const view = new WebContentsView({
      webPreferences: {
         preload: join(__dirname, 'workspace-pane.js'),
         session: paneSession(),
         // Terminals go on, and must be read, while the pane is hidden.
         // VI: Terminal vẫn chạy, và vẫn phải được đọc, trong lúc pane bị ẩn.
         backgroundThrottling: false,
      },
   });
   const contents = view.webContents;
   contents.session.setPermissionCheckHandler(() => false);
   contents.session.setPermissionRequestHandler((_contents, _permission, respond) =>
      respond(false)
   );
   contents.on('focus', () => (active = view));

   // Only this pane can send on its own channels; the same names sent by another page end nowhere.
   // VI: Chỉ pane này gửi được trên kênh của nó; trang khác gửi cùng tên kênh thì không tới đâu cả.
   contents.ipc.on('close', showFlowie);
   contents.ipc.on('summary', (_event, value: unknown) => {
      drawnTree = value;
      publish();
   });
   answerPane(contents);
   runTerminals(contents);
   contents.on('did-finish-load', () => {
      if (theme) contents.send('theme', theme);
      tellBeside();
   });

   view.setVisible(false);
   window.contentView.addChildView(view);
   contents.loadFile(join(__dirname, '../workspace.html')).catch((error) => console.error(error));
   return view;
}

const listFile = () => join(app.getPath('userData'), 'repositories.json');

function repositories(): string[] {
   try {
      return JSON.parse(readFileSync(listFile(), 'utf8'));
   } catch {
      return [];
   }
}

const saveRepositories = (paths: string[]) => writeFileSync(listFile(), JSON.stringify(paths));
const sessionFile = () => join(app.getPath('userData'), 'sessions.json');

// The folder must be a git repository with an origin remote (findRepository); true when one was added.
// VI: Thư mục phải là repository git có remote origin (findRepository); trả true khi đã thêm.
// A folder that is not a git repository with an origin can still be added, after asking: sessions then
// run in it as it is, without branches.
// VI: Thư mục không phải repository git có origin vẫn thêm được, sau khi hỏi: phiên sẽ chạy thẳng trong
// VI: đó, không có nhánh.
async function addRepository() {
   const { filePaths } = await dialog.showOpenDialog(window, { properties: ['openDirectory'] });
   if (!filePaths.length) return false;
   let path = filePaths[0];
   try {
      path = await findRepository(path);
   } catch (cause) {
      if (!(cause instanceof Problem) || !sessionsOk([path])) throw cause;
      const { response } = await dialog.showMessageBox(window, {
         type: 'question',
         message: `${cause.vi}\n${cause.en}`,
         detail:
            'Vẫn thêm thư mục này? Phiên sẽ chạy thẳng trong đó, không tạo nhánh riêng.\n' +
            'Add this folder anyway? Sessions will run in it as it is, without a branch of their own.',
         buttons: ['Thêm / Add', 'Huỷ / Cancel'],
         defaultId: 0,
         cancelId: 1,
      });
      if (response !== 0) return false;
   }
   saveRepositories([...new Set([...repositories(), path])]);
   return true;
}

// Every answer is the whole list as it is now, with what went wrong when something did.
// VI: Mỗi câu trả lời là toàn bộ danh sách hiện có, kèm lỗi nếu có.
function answerPane(contents: WebContents) {
   const root = () => workspaceRoot(app.getPath('home'));
   const list = async () => {
      const folder = await root();
      const found = await Promise.all(repositories().map((path) => describe(path, folder)));
      return withSessions(found, readSessions(sessionFile()));
   };
   const attempt = async (act: () => unknown) => {
      try {
         return { value: await act() };
      } catch (cause) {
         const { vi, en } = cause as Problem;
         return {
            error: cause instanceof Problem ? { vi, en } : { detail: (cause as Error).message },
         };
      }
   };
   const answer = (channel: string, act: (value: any) => unknown) =>
      contents.ipc.handle(channel, async (_event, value) => {
         const { error, value: made } = await attempt(() => act(value));
         const asked = task;
         task = undefined;
         return { repositories: await list(), error, task: asked, made };
      });
   // A session may run in a code folder itself, so its folder counts as a workspace too.
   // VI: Phiên có thể chạy ngay trong thư mục code, nên chính thư mục đó cũng được tính là workspace.
   const findWorkspace = async (path: unknown) => {
      for (const repository of await list()) {
         const workspace =
            repository.workspaces.find((entry) => entry.path === path) ??
            (repository.path === path && !repository.missing
               ? { path: repository.path, branch: repository.branch ?? '' }
               : undefined);
         if (workspace) return { repository, workspace };
      }
      throw new Problem('Workspace này không còn nữa.', 'This workspace is gone.');
   };
   const findKnown = async (path: unknown): Promise<Repository> => {
      const repository = (await list()).find((entry) => entry.path === path);
      if (repository) return repository;
      throw new Problem('Repository này không còn trong danh sách.', 'This repository is gone.');
   };

   // These work in one workspace and answer with what was asked for.
   // VI: Các kênh này làm việc trong một workspace và trả về đúng thứ được hỏi.
   const inWorkspace = (
      channel: string,
      act: (path: string, base: string, ...values: any[]) => unknown
   ) =>
      contents.ipc.handle(channel, (_event, path, ...values) =>
         attempt(async () => {
            const { repository, workspace } = await findWorkspace(path);
            return act(workspace.path, repository.base!, ...values);
         })
      );
   inWorkspace('changes', changes);
   inWorkspace('diff', fileDiff);
   inWorkspace('commit', (path, _base, files, message) => commit(path, files, message));
   inWorkspace('push', push);
   inWorkspace('find-pull-request', findPullRequest);
   inWorkspace('create-pull-request', (path, _base, request) => createPullRequest(path, request));
   inWorkspace('pull-request', readPullRequest);
   inWorkspace('summary', summary);
   inWorkspace('files', listFiles);
   inWorkspace('file', readFile);
   inWorkspace('open-terminal', (path, _base, id, size, info) =>
      openTerminal(contents, id, path, size, info)
   );

   const asking = (channel: string, act: (value: any) => unknown) =>
      contents.ipc.handle(channel, (_event, value) => attempt(() => act(value)));
   asking('branches', async (path) => branches((await findKnown(path)).path));
   asking('agents', installedAgents);
   asking('tasks', tasks.list);
   asking('projects', tasks.projects);
   asking('find-tasks', (codes) => tasks.find(codes.filter(isTask).slice(0, 100)));

   answer('load', () => {});
   answer('add-repository', addRepository);
   answer('forget-repository', async (path) => {
      if ((await findKnown(path)).workspaces.length) {
         throw new Problem(
            'Repository này còn workspace. Hãy xoá các workspace trước.',
            'This repository still has workspaces. Remove them first.'
         );
      }
      saveRepositories(repositories().filter((entry) => entry !== path));
   });
   answer('create-workspace', async ({ repository, ...start }) => {
      const { path } = await findKnown(repository);
      return createWorkspace(await root(), path, start);
   });

   // A session runs in the code folders as they are, or, when a branch is asked for, in a new branch
   // folder of each git folder; a folder that is not git is used as it is. Answers with its key.
   // VI: Phiên chạy thẳng trong các thư mục code, hoặc, khi yêu cầu nhánh riêng, trong một thư mục nhánh
   // VI: mới của từng thư mục git; thư mục không phải git thì dùng nguyên. Trả về khoá của phiên.
   answer('create-session', async (wanted) => {
      const asked: unknown[] = Array.isArray(wanted?.folders) ? wanted.folders : [];
      const known = await Promise.all(asked.map((path) => findKnown(path)));
      if (!sessionsOk(known.map(({ path }) => path))) {
         throw new Problem(
            'Chọn từ 1 tới 5 thư mục khác nhau.',
            'Choose 1 to 5 different folders.'
         );
      }
      let folders = known.map(({ path }) => path);
      const task = isTask(wanted.task) ? wanted.task : undefined;
      if (typeof wanted.branch === 'string' && wanted.branch) {
         const name = task ?? cleanName(wanted.branch.split('/').pop()).replace(/[^\w-]+/g, '-');
         folders = [];
         for (const repository of known) {
            if (repository.plain) {
               folders.push(repository.path);
               continue;
            }
            // A branch that already is on origin is opened as it is there, as "Existing branch" did.
            // VI: Nhánh đã có trên origin thì được mở đúng như trên đó, như "Nhánh có sẵn" trước đây.
            await checkBranch(repository.path, wanted.branch);
            const there = await git(
               repository.path,
               'fetch',
               '--quiet',
               'origin',
               `+refs/heads/${wanted.branch}:refs/remotes/origin/${wanted.branch}`
            ).then(
               () => true,
               () => false
            );
            folders.push(
               await createWorkspace(await root(), repository.path, {
                  from: task ? 'task' : there ? 'branch' : 'name',
                  name,
                  base:
                     typeof wanted.base === 'string' && wanted.base
                        ? wanted.base
                        : repository.base!,
                  branch: wanted.branch,
               })
            );
         }
      }
      const session = makeSession({ ...wanted, folders });
      writeSessions(sessionFile(), [...readSessions(sessionFile()), session]);
      return session.id;
   });

   // What removing a branch folder would lose, in the words the person is asked with.
   // VI: Những gì sẽ mất khi xoá một thư mục nhánh, theo lời dùng để hỏi người dùng.
   const loss = async (path: string, branch: string) => {
      const { files, commits } = await unsavedWork(path);
      const words = [
         running(path).length > 0 &&
            'Các terminal đang chạy sẽ bị dừng.\nThe running terminals will be stopped.',
         files && `${files} file chưa commit sẽ mất.\n${files} uncommitted file(s) will be lost.`,
         commits &&
            `${commits} commit chưa push, vẫn giữ trong nhánh ${branch} trên máy này.\n` +
               `${commits} commit(s) not pushed stay in branch ${branch} on this computer.`,
      ].filter(Boolean);
      return { files, words };
   };
   const dropBranchFolder = async (repository: Repository, path: string, files: number) => {
      await Promise.all(running(path).map(stopTerminal));
      await removeWorkspace(repository.path, path, files > 0);
      writeSessions(
         sessionFile(),
         readSessions(sessionFile()).filter(({ folders }) => folders[0] !== path)
      );
   };

   // Removing a session that runs in a code folder only forgets it. One that runs in a branch folder of
   // its own may take that folder with it, after saying what would be lost; the branch always stays.
   // VI: Bỏ một phiên chạy thẳng trong thư mục code chỉ là quên nó. Phiên chạy trong thư mục nhánh riêng có
   // VI: thể xoá luôn thư mục đó, sau khi nói rõ những gì sẽ mất; nhánh thì luôn được giữ lại.
   answer('remove-session', async (key) => {
      const all = readSessions(sessionFile());
      const session = all.find(({ id }) => id === key);
      if (!session) throw new Problem('Phiên này không còn nữa.', 'This session is gone.');
      const [first] = session.folders;
      const found = await findWorkspace(first).catch(() => undefined);
      const own = found && found.workspace.path !== found.repository.path ? found : undefined;
      const { files, words } = own
         ? await loss(first, own.workspace.branch)
         : { files: 0, words: [] };
      const buttons = own
         ? [
              'Bỏ phiên và xoá thư mục nhánh / Remove with its branch folder',
              'Chỉ bỏ phiên / Session only',
              'Huỷ / Cancel',
           ]
         : ['Bỏ / Remove', 'Huỷ / Cancel'];
      const { response } = await dialog.showMessageBox(window, {
         type: files ? 'warning' : 'question',
         message: 'Bỏ phiên này? / Remove this session?',
         detail: [
            first,
            ...words,
            !own && 'Thư mục vẫn giữ nguyên trên máy.\nThe folders stay on this computer.',
         ]
            .filter(Boolean)
            .join('\n\n'),
         buttons,
         defaultId: buttons.length - 1,
         cancelId: buttons.length - 1,
      });
      if (response === buttons.length - 1) return;
      writeSessions(
         sessionFile(),
         all.filter(({ id }) => id !== key)
      );
      if (own && response === 0) await dropBranchFolder(own.repository, first, files);
   });
   answer('open-folder', async (path) => {
      const problem = await shell.openPath((await findWorkspace(path)).workspace.path);
      if (problem) throw new Error(problem);
   });
   answer('remove-workspace', async (path) => {
      const { repository, workspace } = await findWorkspace(path);
      const { files, words } = await loss(workspace.path, workspace.branch);
      const { response } = await dialog.showMessageBox(window, {
         type: files ? 'warning' : 'question',
         message: 'Xoá workspace này? / Remove this workspace?',
         detail: [workspace.path, ...words].join('\n\n'),
         buttons: ['Xoá / Remove', 'Huỷ / Cancel'],
         defaultId: 1,
         cancelId: 1,
      });
      if (response !== 0) return;
      await dropBranchFolder(repository, workspace.path, files);
   });
}

const running = (path: string) =>
   [...terminals]
      .filter(([, terminal]) => terminal.path === path && terminal.running)
      .map(([id]) => id);

type Size = { cols: number; rows: number };

// What the daemon says goes to the pane, for the terminals the pane shows.
// VI: Những gì daemon báo được chuyển cho pane, với các terminal pane đang hiện.
function heard(message: Message) {
   const contents = pane?.webContents;
   const tell = (channel: string, ...values: unknown[]) => {
      if (contents && !contents.isDestroyed()) contents.send(channel, ...values);
   };
   const id = String(message.id);
   if (message.type === 'added') {
      const info = infoOf(message.info);
      if (info) terminals.set(id, { ...info, running: message.running === true });
   } else if (message.type === 'output' && attached.has(id)) tell('output', id, message.data);
   else if (message.type === 'history' && attached.has(id)) {
      if (message.data) tell('output', id, message.data);
      if (!message.running) tell('ended', id);
   } else if (message.type === 'exited') {
      const terminal = terminals.get(id);
      if (terminal) terminal.running = false;
      if (attached.has(id)) tell('ended', id);
   } else if (message.type === 'removed' || message.type === 'refused') {
      if (message.type === 'refused' && attached.has(id)) tell('ended', id);
      terminals.delete(id);
      attached.delete(id);
      removed.get(id)?.();
      removed.delete(id);
   }
}

// The daemon is only started for a terminal; to list the ones kept, an existing daemon is enough.
// A daemon that goes away ends every terminal it kept.
// VI: Daemon chỉ được mở khi cần một terminal; để liệt kê những cái đang giữ thì chỉ cần daemon có sẵn.
// VI: Daemon mất đi thì mọi terminal nó giữ đều kết thúc.
function daemon(start: boolean): Promise<Link | undefined> {
   if (link) {
      return link.then((linked) => {
         if (linked || !start) return linked;
         link = undefined;
         return daemon(true);
      });
   }
   link = linkDaemon(start, heard).then(
      (linked) => {
         if (!linked) return;
         for (const kept of linked.terminals) heard({ type: 'added', ...kept });
         void linked.closed.then(() => {
            link = undefined;
            for (const id of terminals.keys()) heard({ type: 'exited', id });
            for (const id of terminals.keys()) heard({ type: 'removed', id });
         });
         return linked;
      },
      (error) => {
         console.error(error);
         return undefined;
      }
   );
   return link;
}

function infoOf(value: unknown): Info | undefined {
   const info = value as Record<string, unknown> | null;
   if (!info || typeof info.path !== 'string' || typeof info.key !== 'string') return;
   return {
      path: info.path,
      key: info.key.slice(0, 300),
      name: cleanName(info.name) || 'Terminal',
      agent: info.agent === 'claude' || info.agent === 'codex' ? info.agent : undefined,
   };
}

async function openTerminal(
   _contents: WebContents,
   id: string,
   path: string,
   { cols, rows }: Size,
   wanted: unknown
) {
   if (terminals.has(id) || typeof id !== 'string') return;
   const info = infoOf({ ...(wanted as object), path });
   const linked = await daemon(true);
   if (!linked || !info)
      throw new Problem('Không mở được terminal.', 'The terminal could not open.');
   attached.add(id);
   terminals.set(id, { ...info, running: true });
   linked.send({ type: 'open', id, cwd: path, cols, rows, info });
}

async function stopTerminal(id: string) {
   const linked = await link;
   if (!linked || !terminals.has(id)) return;
   const gone = new Promise<void>((resolve) => removed.set(id, resolve));
   linked.send({ type: 'stop', id });
   await gone;
}

function runTerminals(contents: WebContents) {
   const { ipc } = contents;
   const send = (message: Message) => void link?.then((linked) => linked?.send(message));
   ipc.on('input', (_event, id: string, data: unknown) => send({ type: 'input', id, data }));
   ipc.on('size', (_event, id: string, size: Size) => send({ type: 'resize', id, ...size }));
   ipc.on('read', (_event, id: string, count: unknown) => send({ type: 'read', id, count }));
   ipc.on('stop', (_event, id: string) => void stopTerminal(id));
   // The terminals the daemon kept, for the pane to show again after the app or the pane started anew.
   // VI: Các terminal daemon đang giữ, để pane hiện lại sau khi app hoặc pane mở lại.
   ipc.handle('kept-terminals', async () => {
      await daemon(false);
      return [...terminals].map(([id, { key, name, agent, running }]) => ({
         id,
         key,
         name,
         agent,
         running,
      }));
   });
   ipc.on('attach', (_event, id: string) => {
      if (!terminals.has(id) || attached.has(id)) return;
      attached.add(id);
      send({ type: 'attach', id });
   });
   ipc.on('link', (_event, url: string) => {
      const task = typeof url === 'string' ? taskPage(url) : undefined;
      if (task) showTask(contents, task);
      else openLink(url);
   });
   ipc.on('task-bounds', (_event, value: unknown) => {
      taskBounds = boundsOf(value);
      placeTask();
   });
   ipc.on('task-close', hideTask);
   ipc.on('task-out', () => {
      const url = taskView?.webContents.getURL();
      if (url) showInFlowie(url);
   });
   ipc.handle('what-is-missing', (_event, agent: Agent, id: string) => {
      const path = terminals.get(id)?.path;
      return path && whatIsMissing(agent, path);
   });
   ipc.on('status', (_event, id: string, status: string) => {
      const path = terminals.get(id)?.path;
      if (!path || !NOTICES[status] || (window.isFocused() && workspaceIsOpen())) return;
      notice?.close();
      notice = new Notification({ title: basename(path), body: `Agent ${NOTICES[status]}` });
      notice.on('click', () => {
         showWindow();
         if (!paneOpen) setOpen(true);
         contents.send('show-terminal', id);
      });
      notice.show();
   });

   // On Windows the menu would take Ctrl+R, Ctrl+W and others before the program in the terminal gets
   // them. Ctrl+J stays with the app, so the keyboard can always leave the terminal.
   // VI: Trên Windows, menu sẽ lấy mất Ctrl+R, Ctrl+W… trước khi chương trình trong terminal nhận được.
   // VI: Ctrl+J vẫn thuộc về app, để luôn rời được terminal bằng bàn phím.
   ipc.on('terminal-has-keys', (_event, value: boolean) => (terminalHasKeys = value));
   contents.on('before-input-event', (_event, { control, key }) =>
      contents.setIgnoreMenuShortcuts(
         process.platform === 'win32' && terminalHasKeys && control && key.toLowerCase() !== 'j'
      )
   );

   // A pane that starts again has lost its screens; it asks for the terminals again (kept-terminals).
   // VI: Pane tải lại là mất màn hình; nó sẽ hỏi lại các terminal (kept-terminals).
   contents.on('did-finish-load', () => {
      for (const id of attached) send({ type: 'detach', id });
      attached.clear();
   });
   contents.on('render-process-gone', (_event, { reason }) => {
      if (reason !== 'clean-exit') contents.reload();
   });
}

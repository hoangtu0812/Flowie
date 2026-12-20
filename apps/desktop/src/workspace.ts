// AI Workspace in the app window: a view of its own that, like Orca, covers the whole window when open,
// while the Flowie page waits underneath. Its interface (src/ai-ui) talks only to the channels in
// src/ai/ipc.ts; the Flowie page can only open it, read a list of worktrees without folders, and show one.
// VI: AI Workspace trong cửa sổ app: một view riêng, như Orca, phủ cả cửa sổ khi mở, còn trang Flowie chờ ở
// VI: dưới. Giao diện của nó (src/ai-ui) chỉ nói chuyện với các kênh trong src/ai/ipc.ts; trang Flowie chỉ
// VI: mở được nó, đọc danh sách worktree không kèm thư mục, và hiện một worktree.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { app, dialog, Menu, session, WebContentsView, type BaseWindow, type WebContents } from 'electron';
import { answerPane } from './ai/ipc';
import { Usage } from './ai/usage';
import { Store } from './ai/store';
import { boundRepo } from './ai/bot-types';
import { originRepo, Workspaces } from './ai/workspaces';
import { Problem } from './ai/git';
import { botsOf, chatsOf, Daemon, mobileOf, reserveWorktree, terminalsOf } from './daemon-link';
import { liveContents } from './live';
import type { UpdateNotice } from './ai/types';
import { checkNow, downloadAvailable, isRestarting, relaunch, restart, showUpdatesIn, updateStatus } from './updates';
import { UPDATE_DEFAULTS, type UpdatePolicy } from './update-policy';

let window: BaseWindow;
let page: WebContentsView;
let bar: WebContentsView | undefined;
let pane: WebContentsView | undefined;
let active: WebContentsView;
let theme: unknown;
let signedIn = false;
let paneOpen = false;
let store: Store | undefined;
let workspaces: Workspaces | undefined;
let daemon: Daemon | undefined;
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

let openLink: (url: string, chatLanguage?: 'en' | 'vi') => void = () => {};
let openPage: (page: unknown) => void = () => {};
let showWindow: () => void = () => {};
let pendingPlace: unknown;

export function attachWorkspace(
   mainWindow: BaseWindow,
   mainPage: WebContentsView,
   actions: { openLink: (url: string, chatLanguage?: 'en' | 'vi') => void; openPage: (page: unknown) => void; show: () => void }
) {
   ({ openLink, openPage, show: showWindow } = actions);
   window = mainWindow;
   page = active = mainPage;
   bar = createTitleBar();
   layOut();
   window.on('resize', layOut);
   window.contentView.on('bounds-changed', layOut);
   page.webContents.on('focus', () => (active = page));
   window.on('focus', () => liveContents(active)?.focus());
   // The daemon stays quiet while a Flowie window has focus; tests say it themselves (FLOWIE_NOTIFY_FOCUS=test).
   // VI: Daemon im lặng khi cửa sổ Flowie đang được focus; test tự báo điều này (FLOWIE_NOTIFY_FOCUS=test).
   if (process.env.FLOWIE_NOTIFY_FOCUS !== 'test') {
      window.on('focus', () => void daemon?.call('app.focus', true).catch(() => {}));
      window.on('blur', () => void daemon?.call('app.focus', false).catch(() => {}));
   }
   // The pane runs without background throttling, so it never learns by itself that it cannot be seen.
   // VI: Pane chạy không bị giảm tốc khi nền, nên tự nó không biết khi nào không ai thấy nó.
   window.on('minimize', tellShown);
   window.on('restore', tellShown);
   window.on('hide', tellShown);
   window.on('show', tellShown);
   page.webContents.once('destroyed', () => pane?.webContents.close());
   // A new document has not asked for update notices yet. VI: Trang vừa tải chưa xin nhận thông báo cập nhật.
   page.webContents.on('did-navigate', () => (pageHearsUpdates = false));
   showUpdatesIn({
      status: (status) => liveContents(pane)?.send('app:update', status),
      tell: tellInWindow,
   });
}

// Whether the Flowie page shows update notices itself (bridge version 5); an older website does not.
// VI: Trang Flowie có tự hiện thông báo cập nhật không (bridge version 5); website cũ hơn thì không.
let pageHearsUpdates = false;
export const setPageHearsUpdates = (value: boolean) => void (pageHearsUpdates = value);

// Tells the pane whether a person can see it: open, in a window that is shown and not minimised. Theme effects
// (DTD-1795) stop drawing while it cannot.
// VI: Báo pane có ai thấy nó không: đang mở, trong cửa sổ đang hiện và không thu nhỏ. Hiệu ứng theme (DTD-1795) ngừng
// VI: vẽ khi không ai thấy.
function tellShown() {
   liveContents(pane)?.send('app:shown', paneOpen && window.isVisible() && !window.isMinimized());
}

// An update notice goes to what the window shows: AI Workspace, or the Flowie page if it listens. A hidden or
// minimised window, or a pane still loading, leaves it to the system dialog.
// VI: Thông báo cập nhật tới thứ cửa sổ đang hiện: AI Workspace, hoặc trang Flowie nếu trang có nghe. Cửa sổ bị ẩn
// VI: hay thu nhỏ, hoặc pane còn đang tải, thì để hộp thoại hệ thống nói.
function tellInWindow(notice: UpdateNotice) {
   if (window.isDestroyed() || !window.isVisible() || window.isMinimized()) return false;
   const target = paneOpen ? liveContents(pane) : pageHearsUpdates ? liveContents(page) : undefined;
   if (!target || target.isLoading()) return false;
   target.send(paneOpen ? 'app:update-notice' : 'update-notice', notice);
   return true;
}

const settingsStore = () => (store ??= new Store(join(app.getPath('userData'), 'ai-workspace.json')));

// The update settings for the background check (updates.ts), read from ai-workspace.json without starting the rest of
// AI Workspace; a change in Settings applies from the next check.
// VI: Cài đặt cập nhật cho lần kiểm tra nền (updates.ts), đọc từ ai-workspace.json mà không khởi động phần còn lại của AI
// VI: Workspace; thay đổi trong Settings áp dụng từ lần kiểm tra kế tiếp.
export const updatePolicy = (): UpdatePolicy => settingsStore().get().settings.updates ?? UPDATE_DEFAULTS;

function model() {
   store = settingsStore();
   workspaces ??= new Workspaces(store);
   // Terminals and chats run in the session daemon; its events go on to the pane.
   // VI: Terminal và chat chạy trong daemon phiên; sự kiện của nó được chuyển tới pane.
   daemon ??= new Daemon(
      (channel, values, order) => {
         if (channel === 'ai:notify:open') return openPlace(values[0]);
         // A chat's events carry their place, so the pane can lay them over a snapshot that was taken earlier.
         // VI: Sự kiện của chat mang vị trí của nó, để pane đặt chúng lên snapshot được chụp trước đó.
         const ordered = channel === 'ai:chat:record' || channel === 'ai:chat:state' ? [...values, order] : values;
         if (pane && !pane.webContents.isDestroyed()) pane.webContents.send(channel, ...ordered);
      },
      () => void publish(),
      (method, args) => answerDaemon(method, args)
   );
   // The daemon learns at once whether a Flowie window is in front. VI: Daemon biết ngay cửa sổ Flowie có ở phía trước không.
   if (window && process.env.FLOWIE_NOTIFY_FOCUS !== 'test') {
      void daemon.call('app.focus', window.isFocused()).catch(() => {});
   }
   const settings = store;
   usage ??= new Usage(
      (all) => {
         if (pane && !pane.webContents.isDestroyed()) pane.webContents.send('ai:usage', all);
      },
      (agent) => settings.get().settings.usage?.[agent] !== false
   );
   return {
      store,
      workspaces,
      ptys: terminalsOf(daemon),
      chats: chatsOf(daemon),
      mobile: mobileOf(daemon),
      bots: botsOf(daemon),
      usage,
   };
}

// The daemon's questions about worktrees, from the `flowie` CLI: the app owns them, so it makes,
// lists and removes them, and tells the pane to show the change.
// VI: Câu hỏi của daemon về worktree, đến từ CLI `flowie`: app quản lý worktree nên app tạo, liệt kê và xoá,
// VI: rồi báo pane hiện thay đổi.
async function answerDaemon(method: string, args: unknown[]) {
   const listed = workspaces!;
   const all = async () => (await listed.list()).flatMap(({ worktrees }) => worktrees);
   const place = (worktree: Awaited<ReturnType<typeof all>>[number]) => ({
      id: worktree.id,
      name: worktree.displayName || worktree.name,
      path: worktree.path,
      branch: worktree.branch,
      parentWorktreeId: worktree.parentWorktreeId,
   });
   const changed = () => pane?.webContents.send('app:worktrees-changed');
   if (method === 'worktree.list') return (await all()).map(place);
   if (method === 'worktree.merged') return (await listed.merged()).map(place);
   if (method === 'worktree.show') {
      const found = (await all()).find(({ id }) => id === args[0]);
      if (!found) throw new Problem('Không có worktree này.', 'There is no such worktree.');
      return place(found);
   }
   if (method === 'worktree.create') {
      const { from, name, parent, project } = (args[0] ?? {}) as {
         from?: string;
         name?: string;
         parent?: string;
         project?: string;
      };
      const known = await all();
      const repoId = originRepo(known, listed.repos(), { from, parent, project });
      if (!repoId && boundRepo(listed.repos(), project, process.platform === 'win32') === 'ambiguous') {
         throw new Problem(
            `Có nhiều dự án tên "${project}" trong Flowie. Hãy chọn lại đúng dự án ở Settings của bot › Bound project, hoặc truyền --parent <id worktree>.`,
            `More than one project in Flowie is named "${project}". Choose the right one in the bot's Settings › Bound project, or pass --parent <worktree id>.`
         );
      }
      if (!repoId) {
         throw new Problem(
            project
               ? `Không tìm thấy dự án "${project}" của bot trong Flowie. Hãy gắn lại dự án ở trang Bot › Project, hoặc truyền --parent <id worktree>.`
               : 'Không biết tạo worktree trong dự án nào. Hãy truyền --parent <id worktree> (xem `flowie worktree list`), hoặc gắn dự án cho bot ở trang Bot › Project.',
            project
               ? `The bot's project "${project}" is not in Flowie. Attach a project again on the Bot page › Project, or pass --parent <worktree id>.`
               : 'Which project the worktree belongs to is unknown. Pass --parent <worktree id> (see `flowie worktree list`), or attach a project to the bot on the Bot page › Project.'
         );
      }
      // Only a worktree Flowie lists can be a parent; a bot's home is not one.
      // VI: Chỉ worktree Flowie liệt kê mới làm cha được; nhà của bot thì không.
      const parentId = parent && known.some(({ id }) => id === parent) ? parent : undefined;
      const created = await listed.create({
         repoId,
         name: name || undefined,
         parentWorktreeId: parentId,
      });
      changed();
      return place({ ...created, parentWorktreeId: parentId });
   }
   if (method === 'worktree.remove') {
      const id = String(args[0] ?? '');
      const merged = args[2] === true;
      // Only a worktree listed under exactly this id, the one orchestration checked, before anything stops.
      // VI: Chỉ worktree được liệt kê đúng id này, id mà điều phối đã kiểm tra, trước khi dừng bất cứ gì.
      if (!(await all()).some((one) => one.id === id)) {
         throw new Problem('Không có worktree này.', 'There is no such worktree.');
      }
      // A prune of merged worktrees checks git before anything stops, and again under the reservation.
      // VI: Lần dọn worktree đã merge kiểm tra git trước khi dừng bất cứ gì, và lại lần nữa khi đã giữ chỗ.
      if (merged && !(await listed.isMerged(id))) {
         throw new Problem('Worktree này không còn ở trạng thái đã merge.', 'This worktree is no longer merged and clean.');
      }
      // The ticket of the `flowie worktree rm|prune` that asked, checked again by the daemon as it reserves.
      // VI: Vé của lệnh `flowie worktree rm|prune` đã yêu cầu, được daemon kiểm tra lại khi giữ chỗ.
      const ticket = typeof args[1] === 'string' ? args[1] : undefined;
      await reserveWorktree(daemon!, id, merged, ticket);
      try {
         const removed = await listed.remove(id, false, { merged });
         await daemon!.call('orch.forgetWorktree', id).catch(() => {});
         changed();
         return removed;
      } finally {
         await daemon!.call('worktree.release', id).catch(() => {});
      }
   }
   throw new Problem('Câu hỏi không hợp lệ.', `Unknown question: ${method}`);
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
   liveContents(active)?.focus();
   tellShown();
   void publish();
}

function layOut() {
   const [width, height] = window.getContentSize();
   // The Flowie page sits under the window's own title bar; AI Workspace draws its own and covers all.
   // VI: Trang Flowie nằm dưới thanh tiêu đề riêng của cửa sổ; AI Workspace tự vẽ thanh của nó và phủ toàn bộ.
   bar?.setBounds({ x: 0, y: 0, width, height: TITLE_BAR });
   bar?.setVisible(!paneOpen);
   page.setBounds({ x: 0, y: TITLE_BAR, width, height: Math.max(0, height - TITLE_BAR) });
   pane?.setBounds({ x: 0, y: 0, width, height });
}

// The window's own title bar over the Flowie page (title-bar.html), after Orca's: the window has no
// system title bar or menu bar. Its menu button opens the app menu, which keeps every shortcut.
// VI: Thanh tiêu đề riêng của cửa sổ phía trên trang Flowie (title-bar.html), theo Orca: cửa sổ không có thanh tiêu đề hay
// VI: thanh menu của hệ thống. Nút menu mở menu của app, nơi vẫn giữ mọi phím tắt.
export const TITLE_BAR = 36;
const dark = () => (theme as { scheme?: string } | undefined)?.scheme === 'dark';

function createTitleBar() {
   const view = new WebContentsView({ webPreferences: { preload: join(__dirname, 'title-bar.js') } });
   const contents = view.webContents;
   contents.setWindowOpenHandler(() => ({ action: 'deny' }));
   contents.on('will-navigate', (event) => event.preventDefault());
   contents.ipc.on('title-bar', (_event, action: unknown, x: unknown, y: unknown) => {
      const history = liveContents(page)?.navigationHistory;
      if (!history) return;
      if (action === 'back' && history.canGoBack()) history.goBack();
      else if (action === 'forward' && history.canGoForward()) history.goForward();
      else if (action === 'workspace') toggleWorkspace();
      else if (action === 'menu') popUpMenu(Number(x) || 0, Number(y) || 0);
   });
   contents.on('did-finish-load', showChrome);
   page.webContents.on('did-navigate', showChrome);
   page.webContents.on('did-navigate-in-page', showChrome);
   window.contentView.addChildView(view);
   // It loads once the Flowie page (or the retry page) is ready, so the page stays the window's first.
   // VI: Nó tải khi trang Flowie (hoặc trang thử lại) đã sẵn sàng, để trang vẫn là trang đầu tiên của cửa sổ.
   page.webContents.once('dom-ready', () => {
      if (!contents.isDestroyed()) contents.loadFile(join(__dirname, '../title-bar.html')).catch((error) => console.error(error));
   });
   return view;
}

// The app menu, from a title bar's menu button. VI: Menu của app, mở từ nút menu của một thanh tiêu đề.
export function popUpMenu(x: number, y: number) {
   Menu.getApplicationMenu()?.popup({ window, x: Math.round(x), y: Math.round(y) });
}

// The title bar and the window's buttons follow the page's theme. VI: Thanh tiêu đề và nút cửa sổ theo giao diện của trang.
function showChrome() {
   // Not once the page is gone: the app is quitting. VI: Không làm khi trang đã mất: app đang thoát.
   const history = liveContents(page)?.navigationHistory;
   if (!history) return;
   liveContents(bar)?.send('state', { dark: dark(), back: history.canGoBack(), forward: history.canGoForward(), workspace: signedIn });
   if (process.platform !== 'darwin') {
      try {
         window.setTitleBarOverlay(
            dark() ? { color: '#2a2a2a', symbolColor: '#e5e5e5' } : { color: '#f5f5f5', symbolColor: '#3a3a3a' }
         );
      } catch {
         // A window without an overlay. VI: Cửa sổ không có overlay.
      }
   }
}

// From the Flowie page: open AI Workspace, with Create worktree when nothing is named.
// VI: Từ trang Flowie: mở AI Workspace, kèm Tạo worktree khi không nêu gì.
export function openWorkspace(_task?: unknown) {
   if (!signedIn) return;
   if (!paneOpen) setOpen(true);
   pane?.webContents.send('app:create-worktree');
}

// A notification's place: the window comes forward on AI Workspace, which opens the chat, bot or Activity.
// VI: Nơi của một thông báo: cửa sổ hiện lên ở AI Workspace, rồi mở chat, bot hay Activity tương ứng.
export function openPlace(place: unknown) {
   if (!place || typeof place !== 'object') return;
   // Before the window and sign-in are ready, the place waits. VI: Trước khi cửa sổ và đăng nhập sẵn sàng, chỗ cần mở phải chờ.
   if (!signedIn || !window) {
      pendingPlace = place;
      return;
   }
   pendingPlace = undefined;
   showWindow();
   if (!paneOpen) setOpen(true);
   const send = () => pane?.webContents.send('app:open-place', place);
   if (pane?.webContents.isLoading()) pane.webContents.once('did-finish-load', send);
   else send();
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
      repositories: listings.map(({ repo, worktrees, githubOwner }) => ({
         name: repo.displayName,
         owner: githubOwner,
         workspaces: worktrees
            .filter(({ discovered }) => !discovered)
            .map((worktree) => ({
            id: idOf(worktree.id),
            title: worktree.displayName || worktree.name,
            branch: worktree.branch,
            state: daemon?.running(worktree.id).length ? 'open' : '',
            agent: worktree.createdWithAgent,
            folders: 1,
         })),
      })),
   };
}

async function publish() {
   if (liveContents(page) && workspaces) {
      const tree = await workspaceTree();
      // The page may have closed while the tree was read. VI: Trang có thể đã đóng trong lúc đọc cây.
      liveContents(page)?.send('workspaces', tree);
   }
}

export function setSignedIn(value: boolean) {
   if (!value) showFlowie();
   signedIn = value;
   showChrome();
   if (value && pendingPlace) openPlace(pendingPlace);
}

// The Flowie sidebar asks once drawn; the model is read then, without making the pane.
// VI: Sidebar Flowie hỏi ngay khi vẽ; lúc đó đọc mô hình, chưa cần tạo pane.
export function readWorkspaces() {
   if (signedIn) model();
   return workspaceTree();
}

// Terminals and chats live in the session daemon, so quitting the app can leave them running: the
// person chooses, as in Orca. An update must stop them, since the installer replaces the program the
// daemon runs, so it asks before it does. Nothing is done to the daemon here, because a page with unsaved
// changes can still choose Stay: "keep" is noted and `leaveDaemon` lets go once the quit goes through, and
// "stop" is done by the caller (main.ts) with `stopDaemon` after the page has agreed to be left.
// VI: Terminal và chat sống trong daemon phiên, nên thoát app có thể để chúng chạy tiếp: người dùng chọn, như
// VI: Orca. Khi cập nhật thì phải dừng, vì bộ cài thay chương trình mà daemon đang chạy, nên hỏi trước khi dừng.
// VI: Ở đây không làm gì với daemon, vì trang còn thay đổi chưa lưu vẫn có thể chọn Ở lại: "keep" được ghi lại và
// VI: `leaveDaemon` rời daemon khi lần thoát thật sự diễn ra, còn "stop" do nơi gọi (main.ts) làm bằng `stopDaemon`
// VI: sau khi trang đã đồng ý cho rời đi.
let keeping = false;

export function mayQuit(): 'quit' | 'stop' | 'stay' {
   store?.flush();
   keeping = false;
   if (!daemon) return 'quit';
   const count = daemon.running().length;
   const talking = daemon.state.working;
   if (!count && !talking) {
      keeping = true;
      return 'quit';
   }
   const detail = `AI Workspace: ${count} terminal, ${talking} chat đang chạy / running`;
   if (isRestarting()) {
      const choice = dialog.showMessageBoxSync({
         type: 'question',
         message: 'Khởi động lại để cập nhật? / Restart to update?',
         detail: `${detail}
Cập nhật sẽ dừng các phiên này. / Updating stops them.`,
         buttons: ['Dừng hết và khởi động lại / Stop all and restart', 'Ở lại / Stay'],
         defaultId: 0,
         cancelId: 1,
      });
      return choice === 0 ? 'stop' : 'stay';
   }
   const choice = dialog.showMessageBoxSync({
      type: 'question',
      message: 'Thoát Flowie? / Quit Flowie?',
      detail,
      buttons: [
         'Thoát, phiên vẫn chạy / Quit, keep them running',
         'Dừng hết và thoát / Stop all and quit',
         'Ở lại / Stay',
      ],
      defaultId: 0,
      cancelId: 2,
   });
   if (choice === 0) keeping = true;
   return choice === 0 ? 'quit' : choice === 1 ? 'stop' : 'stay';
}

// The quit goes through (`will-quit`): the app lets go of the daemon it chose to keep running. Only this
// synchronous step is left for so late: once the window's page is gone the app runs no more callbacks.
// VI: Lần thoát diễn ra (`will-quit`): app rời daemon mà người dùng chọn để chạy tiếp. Chỉ bước đồng bộ này được để
// VI: tới lúc muộn như vậy: khi trang của cửa sổ đã mất, app không chạy thêm callback nào nữa.
export function leaveDaemon() {
   if (keeping) daemon?.disconnect();
   keeping = false;
}

// Stops every terminal and chat and the daemon, then closes the pipe so a slow daemon cannot hold the exit.
// VI: Dừng mọi terminal, chat và daemon, rồi đóng pipe để daemon chậm không giữ app lại khi thoát.
export async function stopDaemon() {
   await daemon?.quit();
   daemon?.disconnect();
}

// Only light or dark and the language are taken from the page. VI: Chỉ lấy sáng/tối và ngôn ngữ từ trang.
export function setTheme(value: unknown) {
   theme = value;
   pane?.webContents.send('app:theme', theme);
   showChrome();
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
   // The pane asks for nothing but writing plain text to the clipboard, which its Copy buttons need
   // (a chat answer, a code block, a session's prompt); reading the clipboard and everything else stay denied.
   // VI: Pane chỉ được xin đúng một việc là ghi chữ thường vào clipboard, thứ các nút Sao chép cần (câu trả lời
   // VI: chat, khối code, prompt của phiên); đọc clipboard và mọi quyền khác vẫn bị từ chối.
   contents.session.setPermissionCheckHandler(
      (_contents, permission) => permission === 'clipboard-sanitized-write'
   );
   contents.session.setPermissionRequestHandler((_contents, permission, respond) =>
      respond(permission === 'clipboard-sanitized-write')
   );
   contents.on('focus', () => (active = view));
   answerPane(contents, () => window, { ...model(), close: showFlowie });
   // On Windows the menu would take Ctrl+R, Ctrl+W and others before the terminal gets them; Ctrl+J stays
   // with the app, so the keyboard can always leave.
   // VI: Trên Windows, menu sẽ lấy mất Ctrl+R, Ctrl+W… trước terminal; Ctrl+J vẫn thuộc về app để luôn rời
   // VI: được bằng bàn phím.
   contents.ipc.on('app:terminal-has-keys', (_event, value: boolean) => (terminalHasKeys = value));
   // The pane's title bar opens the app menu too. VI: Thanh tiêu đề của pane cũng mở được menu của app.
   contents.ipc.on('app:menu', (_event, x: unknown, y: unknown) => popUpMenu(Number(x) || 0, Number(y) || 0));
   // Pane links share the existing opener; chat asks for confirmation before sending plain HTTP to an unfamiliar host.
   // VI: Các link trong pane dùng chung trình mở; chat hỏi xác nhận trước khi gửi HTTP không mã hóa đến host lạ.
   contents.ipc.on('app:open-link', (_event, url: unknown, language: unknown) => {
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
         openLink(url, language === 'en' || language === 'vi' ? language : undefined);
      }
   });
   contents.on('before-input-event', (_event, { control, key }) =>
      contents.setIgnoreMenuShortcuts(
         process.platform === 'win32' && terminalHasKeys && control && key.toLowerCase() !== 'j'
      )
   );
   // The status bar's Restart to update. VI: Nút Khởi động lại để cập nhật ở thanh trạng thái.
   contents.ipc.on('app:update-restart', restart);
   // The gear menu (Chrome.tsx): the version it shows, the pages it opens by name (the pane never names an address
   // there), Check for Updates, which needs an installed copy, and Restart Flowie.
   // VI: Menu bánh răng (Chrome.tsx): phiên bản nó hiện, các trang nó mở theo tên (pane không bao giờ nêu địa chỉ ở
   // VI: đây), Check for Updates, cần bản đã cài, và Restart Flowie.
   contents.ipc.handle('app:about', () => ({ version: app.getVersion(), packaged: app.isPackaged }));
   contents.ipc.on('app:open-page', (_event, name: unknown) => openPage(name));
   contents.ipc.on('app:update-check', () => {
      if (app.isPackaged) void checkNow();
   });
   contents.ipc.on('app:relaunch', relaunch);
   // Settings › General and the status bar download a version that Check mode only offered.
   // VI: Settings › General và thanh trạng thái tải bản mà chế độ Check chỉ báo có.
   contents.ipc.on('app:update-download', downloadAvailable);
   contents.on('did-finish-load', () => {
      if (theme) contents.send('app:theme', theme);
      contents.send('app:update', updateStatus());
      // A reloaded pane, also after a renderer crash, starts as hidden until told. VI: Pane vừa tải lại, kể cả sau khi renderer sập, coi như ẩn cho tới khi được báo.
      tellShown();
   });
   contents.on('render-process-gone', (_event, { reason }) => {
      if (reason !== 'clean-exit') contents.reload();
   });
   view.setVisible(false);
   window.contentView.addChildView(view);
   contents.loadFile(join(__dirname, '../ai.html')).catch((error) => console.error(error));
   return view;
}

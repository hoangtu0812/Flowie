import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, parse } from 'node:path';
import { app, dialog, Menu, nativeTheme, net, session, WebContentsView, type BaseWindow, type WebContents } from 'electron';
import { answerPane, gitWriting } from './ai/ipc';
import { Usage } from './ai/usage';
import { Store } from './ai/store';
import type { NewTask } from './ai/flow-pm';
import { flowieAddress } from './ai/flowie';
import { FlowieLink } from './ai/flowie-link';
import { setupState } from './ai/prepare';
import { originRepo, Workspaces } from './ai/workspaces';
import { Problem } from './ai/git';
import { AgentCare } from './agent-care';
import { agentsOf } from './ai/agent-settings';
import { drawDiagram } from './diagram';
import { answerBrowser } from './browser';
import { allowGuests } from './guests';
import { startPeople } from './people';
import { callsOf, chatsOf, Daemon, mobileOf, reserveWorktree, terminalsOf } from './daemon-link';
import { liveContents } from './live';
import { seal, unseal } from './keychain';
import type { ChatState, UpdateNotice } from './ai/types';
import { cancelRestart, checkNow, downloadAvailable, isAgreed, isRestarting, keepRunning, relaunch, restart, restartNow, restartWhenIdle, showUpdatesIn, updateStatus } from './updates';
import { readCrashes, recordCrash } from './crash-log';
import { UPDATE_DEFAULTS, type UpdatePolicy } from './update-policy';

let window: BaseWindow;
let pane: WebContentsView | undefined;
// Tests run the copy from source in English. VI: Test chạy bản từ mã nguồn bằng tiếng Anh.
const locale: 'en' | 'vi' = !app.isPackaged && process.env.FLOWIE_DESKTOP_LANG === 'en' ? 'en' : 'vi';
let store: Store | undefined;
let workspaces: Workspaces | undefined;
let daemon: Daemon | undefined;
let usage: Usage | undefined;
let terminalHasKeys = false;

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

let openLink: (url: string, language: 'en' | 'vi') => void = () => {};
let openPage: (page: unknown) => void = () => {};
let showWindow: () => void = () => {};
let paintCaption: (colour: unknown, docked?: unknown) => void = () => {};
let pendingPlace: unknown;

export function attachWorkspace(
   mainWindow: BaseWindow,
   actions: {
      openLink: (url: string, language: 'en' | 'vi') => void;
      openPage: (page: unknown) => void;
      show: () => void;
      paintCaption: (colour: unknown, docked?: unknown) => void;
   }
) {
   ({ openLink, openPage, show: showWindow, paintCaption } = actions);
   window = mainWindow;
   window.on('resize', layOut);
   window.contentView.on('bounds-changed', layOut);
   window.on('focus', () => liveContents(pane)?.focus());
   window.once('closed', () => liveContents(pane)?.close());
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
   showUpdatesIn({
      status: (status) => liveContents(pane)?.send('app:update', status),
      tell: tellInWindow,
      running: () => ({ agents: daemon?.inTurn() ?? 0, terminals: daemon?.running().length ?? 0 }),
   });
}

// The pane pauses theme effects when the window is hidden or minimized.
// VI: Pane tạm dừng hiệu ứng chủ đề khi cửa sổ bị ẩn hoặc thu nhỏ.
function tellShown() {
   liveContents(pane)?.send('app:shown', window.isVisible() && !window.isMinimized());
}

// A hidden window or a pane still loading leaves update notices to the system dialog.
// VI: Cửa sổ bị ẩn hoặc pane còn đang tải để hộp thoại hệ thống hiển thị thông báo cập nhật.
function tellInWindow(notice: UpdateNotice) {
   if (window.isDestroyed() || !window.isVisible() || window.isMinimized()) return false;
   const target = liveContents(pane);
   if (!target || target.isLoading()) return false;
   target.send('app:update-notice', notice);
   return true;
}

// macOS asks before Flowie may use its Keychain item, again after every update until the app is signed (DTD-1628).
// The person sees why while the question is open, and what is missing if they say no.
// VI: macOS hỏi trước khi Flowie được dùng mục Keychain của mình, và hỏi lại sau mỗi bản cập nhật cho tới khi app được ký
// VI: (DTD-1628). Người dùng thấy lý do khi câu hỏi đang mở, và thấy thiếu gì nếu họ từ chối.
const KEYCHAIN = {
   asking: {
      vi: 'Hệ thống đang hỏi quyền dùng “Flowie Safe Storage”: đó là khoá Flowie dùng để nối với terminal, chat và điện thoại của bạn. Chọn Always Allow để không bị hỏi lại với phiên bản này.',
      en: 'The system is asking to use “Flowie Safe Storage”: the key Flowie uses to reach your terminals, chats and phones. Choose Always Allow so this version does not ask again.',
   },
   refused: {
      vi: 'Flowie không được dùng “Flowie Safe Storage”. Bạn vẫn làm việc bình thường, nhưng các phiên không thể chạy tiếp sau khi thoát Flowie, và kết nối điện thoại có thể tạm ngắt. Mở lại Flowie để được hỏi lại.',
      en: 'Flowie may not use “Flowie Safe Storage”. You can go on working, but sessions cannot keep running after you quit Flowie, and phone access may be paused. Open Flowie again to be asked again.',
   },
};
let keychain: (typeof KEYCHAIN)['asking'] | undefined;

const settingsStore = () => (store ??= new Store(join(app.getPath('userData'), 'ai-workspace.json')));

// The update settings for the background check (updates.ts), read from ai-workspace.json without starting the rest of
// AI Workspace; a change in Settings applies from the next check.
// VI: Cài đặt cập nhật cho lần kiểm tra nền (updates.ts), đọc từ ai-workspace.json mà không khởi động phần còn lại của AI
// VI: Workspace; thay đổi trong Settings áp dụng từ lần kiểm tra kế tiếp.
export const updatePolicy = (): UpdatePolicy => settingsStore().get().settings.updates ?? UPDATE_DEFAULTS;

// The hosts the person chose to always open links to (main.ts asks). VI: Các host người dùng đã chọn luôn mở liên kết tới (main.ts hỏi).
export const linkHosts = () => settingsStore().get().settings.linkHosts ?? [];
export const keepLinkHost = (host: string) =>
   settingsStore().update(({ settings }) => void (settings.linkHosts = [...new Set([...linkHosts(), host])]));

// The connected Flowie's address, for the links main.ts opens; none when nobody connected one. Checked again, since agents can
// write the settings file. VI: Địa chỉ Flowie đang kết nối, cho các link main.ts mở; không có khi chưa ai kết nối. Kiểm tra lại
// VI: vì agent ghi được file cài đặt.
export function connectedAddress() {
   try {
      const address = settingsStore().get().settings.flowie?.address;
      return address && flowieAddress(address);
   } catch {
      return undefined;
   }
}

let care: AgentCare | undefined;
let flowie: FlowieLink | undefined;

function model() {
   store = settingsStore();
   const first = !workspaces;
   workspaces ??= new Workspaces(store);
   // Terminals and chats run in the session daemon; its events go on to the pane.
   // VI: Terminal và chat chạy trong daemon phiên; sự kiện của nó được chuyển tới pane.
   daemon ??= new Daemon(
      (channel, values, order) => {
         if (channel === 'ai:notify:open') return openPlace(values[0]);
         // A turn that ended used some of the plan. VI: Lượt vừa xong đã dùng một phần của gói.
         const state = channel === 'ai:chat:state' ? (values[1] as ChatState | undefined) : undefined;
         if (state && ['idle', 'failed'].includes(state.status)) void usage?.refresh(false, state.agent);
         // A chat's events carry their place, so the pane can lay them over a snapshot that was taken earlier.
         // VI: Sự kiện của chat mang vị trí của nó, để pane đặt chúng lên snapshot được chụp trước đó.
         const ordered = channel === 'ai:chat:record' || channel === 'ai:chat:state' ? [...values, order] : values;
         if (pane && !pane.webContents.isDestroyed()) pane.webContents.send(channel, ...ordered);
      },
      (method, args) => answerDaemon(method, args),
      (state) => {
         keychain = state === 'done' ? undefined : KEYCHAIN[state];
         liveContents(pane)?.send('app:keychain', keychain);
      }
   );
   // The daemon learns at once whether a Flowie window is in front. VI: Daemon biết ngay cửa sổ Flowie có ở phía trước không.
   if (window && process.env.FLOWIE_NOTIFY_FOCUS !== 'test') {
      void daemon.call('app.focus', window.isFocused()).catch(() => {});
   }
   const settings = store;
   // The setting is read by the daemon, which holds the chats. VI: Daemon, nơi giữ các chat, đọc cài đặt này.
   workspaces.removed = (id) => Promise.all([daemon!.call('orch.forgetWorktree', id), daemon!.call('chat.forgetWorktree', id)]);
   workspaces.unchecked = (code) => recordCrash(app.getPath('userData'), 'app', app.getVersion(), { cause: Object.assign(new Error(), { name: 'MergedCheckFailed', code }) });
   if (first) {
      // The window shows how a worktree's preparation goes, and the daemon holds the agents that wait for it.
      // VI: Cửa sổ hiện việc chuẩn bị worktree đi tới đâu, và daemon giữ các agent đang chờ nó.
      workspaces.preparing.changed = (id, setup) => {
         liveContents(pane)?.send('app:worktrees-changed');
         void daemon!.call('orch.prepared', id, setup).catch(() => {});
      };
      workspaces.preparing.recover();
   }
   care ??= new AgentCare(
      () => agentsOf(settings.get().settings),
      () => !!daemon && daemon.state.working + (daemon.state.inTerminals ?? 0) > 0,
      (what) => liveContents(pane)?.send(`ai:agents:${what}`)
   );
   usage ??= new Usage(
      (all) => {
         if (pane && !pane.webContents.isDestroyed()) pane.webContents.send('ai:usage', all);
      },
      (agent) => settings.get().settings.usage?.[agent] !== false
   );
   flowie ??= new FlowieLink(store, join(app.getPath('userData'), 'flowie-token'), (url, init) => net.fetch(url, init), {
      seal,
      open: unseal,
   });
   return {
      store,
      workspaces,
      ptys: terminalsOf(daemon),
      chats: chatsOf(daemon),
      mobile: mobileOf(daemon),
      calls: callsOf(daemon),
      usage,
      care,
      flowie,
   };
}

// The daemon's questions about worktrees, from the `flowie` CLI: the app owns them, so it makes,
// lists and removes them, and tells the pane to show the change.
// VI: Câu hỏi của daemon về worktree, đến từ CLI `flowie`: app quản lý worktree nên app tạo, liệt kê và xoá,
// VI: rồi báo pane hiện thay đổi.
async function answerDaemon(method: string, args: unknown[]) {
   if (method.startsWith('browser.')) {
      const contents = liveContents(pane);
      if (!contents) throw new Problem('Cửa sổ Flowie đang đóng.', 'The Flowie window is closed.');
      return answerBrowser(contents, method, args);
   }
   const listed = workspaces!;
   const all = async (wanted?: string) => (await listed.list(wanted)).flatMap(({ worktrees }) => worktrees);
   const place = (worktree: Awaited<ReturnType<typeof all>>[number]) => ({
      id: worktree.id,
      name: worktree.displayName || worktree.name,
      path: worktree.path,
      branch: worktree.branch,
      parentWorktreeId: worktree.parentWorktreeId,
      setup: setupState(worktree.prepared),
      ...(worktree.isMainWorktree && { main: true as const }),
      ...(worktree.discovered && { discovered: true as const }),
   });
   const changed = () => pane?.webContents.send('app:worktrees-changed');
   // The task for a chat's brief (DTD-1823): none, and nothing asked, while the app has no connection to Flowie. One that is only
   // named, by the text or the branch, is asked for in a linked project alone: elsewhere it may be anything, such as UTF-8.
   // VI: Task cho tóm tắt của chat (DTD-1823): không có, và không hỏi gì, khi app chưa kết nối Flowie. Task chỉ được nhắc tới, trong chữ
   // VI: hoặc tên nhánh, thì chỉ hỏi ở dự án đã liên kết: ở nơi khác nó có thể là bất cứ gì, như UTF-8.
   if (method === 'task.read') {
      const [id, worktreeId, given] = args;
      const address = connectedAddress();
      const linked = settingsStore().get().repos.some((repo) => repo.id === String(worktreeId).split('::')[0] && repo.flowie?.address === address);
      return address && (given || linked) ? flowie!.task(String(id)) : undefined;
   }
   // The task of a plan of the PM (DTD-2441), which only a yes of the person leads to (flow-pm.ts). VI: Task của một kế hoạch do PM lập (DTD-2441), chỉ được tạo sau lời đồng ý của người dùng (flow-pm.ts).
   if (method === 'task.create') return flowie!.createFor(String(args[0]), args[1] as NewTask, String(args[2]));
   if (method === 'app.pid') return process.pid;
   // For a phone (DTD-2170), checked by the daemon. VI: Cho điện thoại (DTD-2170), daemon đã kiểm tra.
   if (method === 'task.list') return flowie!.phoneTasks(String(args[0]), args[1] === true);
   if (method === 'task.page') return flowie!.phoneTask(String(args[0]), String(args[1]));
   if (method === 'worktree.list') return (await all()).map(place);
   if (method === 'worktree.merged') return (await listed.merged()).map(place);
   if (method === 'worktree.show') {
      const found = (await all(String(args[0]))).find(({ id }) => id === args[0]);
      if (!found) throw new Problem('Không có worktree này.', 'There is no such worktree.');
      return place(found);
   }
   if (method === 'worktree.create') {
      // `branch` and `base` come only from a phone, checked in mobile/phone.ts. VI: `branch` và `base` chỉ đến từ điện thoại, đã kiểm tra trong mobile/phone.ts.
      const { from, name, parent, branch, base, start, fresh, again } = (args[0] ?? {}) as { from?: string; name?: string; parent?: string; branch?: string; base?: string; start?: string; fresh?: boolean; again?: boolean };
      const known = await all();
      const repoId = originRepo(known, { from, parent });
      if (!repoId) {
         throw new Problem(
            'Không biết tạo worktree trong dự án nào. Hãy truyền --parent <id worktree> (xem `flowie worktree list`).',
            'Which project the worktree belongs to is unknown. Pass --parent <worktree id> (see `flowie worktree list`).'
         );
      }
      // Only a worktree Flowie lists can be a parent. VI: Chỉ worktree Flowie liệt kê mới làm cha được.
      const parentId = parent && known.some(({ id }) => id === parent) ? parent : undefined;
      const created = await listed.create({
         repoId,
         name: name || undefined,
         branch,
         baseRef: base,
         start,
         fresh: fresh === true,
         branchMode: again === true ? 'existing' : undefined,
         parentWorktreeId: parentId,
      });
      changed();
      return { ...place({ ...created, parentWorktreeId: parentId }), ...(created.behind && { behind: created.behind }) };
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
      if (merged && !(await listed.isMerged(id, true))) {
         throw new Problem('Worktree này không còn ở trạng thái đã merge.', 'This worktree is no longer merged and clean.');
      }
      // The ticket of the `flowie worktree rm|prune` that asked, checked again by the daemon as it reserves.
      // VI: Vé của lệnh `flowie worktree rm|prune` đã yêu cầu, được daemon kiểm tra lại khi giữ chỗ.
      const ticket = typeof args[1] === 'string' ? args[1] : undefined;
      await reserveWorktree(daemon!, id, merged, ticket);
      try {
         const removed = await listed.remove(id, false, { merged });
         changed();
         return removed;
      } finally {
         await daemon!.call('worktree.release', id).catch(() => {});
      }
   }
   throw new Problem('Câu hỏi không hợp lệ.', `Unknown question: ${method}`);
}

function layOut() {
   const [width, height] = window.getContentSize();
   pane?.setBounds({ x: 0, y: 0, width, height });
}

// The application menu is accessible from the AI Workspace title bar.
// VI: Menu ứng dụng mở được từ thanh tiêu đề AI Workspace.
function popUpMenu(x: number, y: number) {
   Menu.getApplicationMenu()?.popup({ window, x: Math.round(x), y: Math.round(y) });
}

export function openWorkspace() {
   if (pane) return;
   pane = createPane();
   pane.webContents.once('did-finish-load', () => window.isDestroyed() || window.isVisible() || window.show());
   layOut();
   pane.webContents.focus();
   if (pendingPlace) openPlace(pendingPlace);
}

// Queue cold-start deep links until the AI view exists and its preload can receive the destination.
// VI: Giữ deep link lúc khởi động cho tới khi có view AI và preload của view nhận được đích đến.
export function openPlace(place: unknown) {
   if (!place || typeof place !== 'object') return;
   const contents = liveContents(pane);
   if (!contents) {
      pendingPlace = place;
      return;
   }
   pendingPlace = undefined;
   showWindow();
   const send = () => liveContents(pane)?.send('app:open-place', place);
   if (contents.isLoading() || !contents.getURL()) contents.once('did-finish-load', send);
   else send();
}

function sendPresentation() {
   liveContents(pane)?.send('app:theme', { lang: locale, scheme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light' });
}

// Terminals and chats live in the session daemon, so quitting the app can leave them running: the
// person chooses. An update must stop them, since the installer replaces the program the
// daemon runs, so it asks before it does. Nothing is done to the daemon here, because a page with unsaved
// changes can still choose Stay: "keep" is noted and `leaveDaemon` lets go once the quit goes through, and
// The main process stops the daemon after the user chooses to stop the running sessions.
// VI: Terminal và chat sống trong daemon phiên, nên thoát app có thể để chúng chạy tiếp: người dùng
// VI: chọn. Khi cập nhật thì phải dừng, vì bộ cài thay chương trình mà daemon đang chạy, nên hỏi trước khi dừng.
// VI: Main process dừng daemon sau khi người dùng chọn dừng các phiên.
let keeping = false;

// A file with unsaved changes: the pane asks about each and quits again, or stays (edits.ts). True means it was asked.
// VI: File còn thay đổi chưa lưu: pane hỏi từng file rồi thoát lại, hoặc ở lại (edits.ts). True nghĩa là đã hỏi.
let unsaved = false;
export function askUnsaved() {
   const contents = liveContents(pane);
   if (!unsaved || !contents) return false;
   showWindow();
   contents.send('app:ask-unsaved');
   return true;
}

// Waits for the Git writes of the window, as a commit whose hook is slow. A short one is not spoken of; for a longer one the person
// sees what is waited for, and may quit at once or stay. The question goes away by itself when Git is done. False: they stay.
// VI: Chờ các thao tác ghi Git của cửa sổ, như commit có hook chậm. Việc ngắn thì không nói gì; lâu hơn thì người dùng thấy đang chờ gì, và
// VI: có thể thoát ngay hoặc ở lại. Câu hỏi tự mất khi Git xong. False: họ ở lại.
const GIT_SHORT = 1500;
export async function gitDone() {
   for (let now = gitWriting(), quiet = true; now; now = gitWriting(), quiet = false) {
      if (quiet && (await Promise.race([now.done.then(() => true), new Promise((resolve) => setTimeout(resolve, GIT_SHORT, false))]))) continue;
      const over = new AbortController();
      let done = false;
      void now.done.then(() => ((done = true), over.abort()));
      showWindow();
      const asked: Electron.MessageBoxOptions = {
         type: 'question',
         message: 'Git đang chạy, Flowie sẽ thoát khi xong / Git is at work, Flowie quits when it is done',
         detail: `Đang chạy: ${now.what}. Thoát ngay có thể làm mất việc này. / Running: ${now.what}. Quitting now may lose it.`,
         buttons: ['Thoát ngay / Quit now', 'Ở lại / Stay'],
         defaultId: 1,
         cancelId: 1,
         signal: over.signal,
      };
      const { response } = await (window && !window.isDestroyed() ? dialog.showMessageBox(window, asked) : dialog.showMessageBox(asked));
      if (!done) return response === 0;
   }
   return true;
}

// Ends the commands that prepare worktrees; each is written down as stopped and can be run again. VI: Kết thúc các lệnh đang chuẩn bị worktree; mỗi lệnh được ghi là đã dừng và chạy lại được.
export const stopPreparing = () => workspaces?.preparing.stopAll();

// A kept bot ends its step, but only the open app begins the next one (flow-runs.ts) and keeps the computer awake (agent-care.ts). Closing the window leaves both on.
// VI: Bot được giữ lại làm hết bước của nó, nhưng chỉ app đang mở mới bắt đầu bước sau (flow-runs.ts) và giữ máy thức (agent-care.ts). Đóng cửa sổ thì cả hai vẫn còn.
const JOBS_STOP = `Việc của PM: nếu thoát, bot làm nốt bước đang chạy rồi việc dừng lại, và máy có thể ngủ. Mở lại Flowie thì việc đi tiếp. Muốn việc chạy tiếp, chọn Ở lại rồi đóng cửa sổ.

Jobs of the PM: if you quit, the bots finish the step they are at, then the job stops, and the computer may go to sleep. It goes on when you open Flowie again. To let it run on, choose Stay, then close the window.`;

export function mayQuit(): 'quit' | 'stop' | 'stay' {
   store?.flush();
   keeping = false;
   if (!daemon) return 'quit';
   const count = daemon.running().length;
   const talking = daemon.state.working;
   if (!count && !talking) {
      // The macOS installer waits until no copy of Flowie runs, and a daemon kept for the phone or automations
      // would hold it forever; the new app starts the daemon again (DTD-1818).
      // VI: Bộ cài macOS chờ tới khi không còn bản Flowie nào chạy, daemon giữ lại cho điện thoại hay automation sẽ
      // VI: giữ nó mãi; app mới sẽ mở lại daemon (DTD-1818).
      // Nor is one kept that the next start could not reach. VI: Daemon mà lần mở sau không tới được cũng không giữ lại.
      if (isRestarting() || daemon.unsaved) return 'stop';
      keeping = true;
      return 'quit';
   }
   const detail = `AI Workspace: ${count} terminal, ${talking} chat đang chạy / running`;
   if (isRestarting()) {
      // A turn that began in the last moment is still asked about. VI: Lượt vừa bắt đầu ở phút chót thì vẫn hỏi.
      if (isAgreed() === 'now' || (isAgreed() === 'idle' && !daemon.inTurn())) return 'stop';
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
   if (daemon.unsaved) {
      const choice = dialog.showMessageBoxSync({
         type: 'question',
         message: 'Thoát Flowie? / Quit Flowie?',
         detail: `${detail}
Flowie không được dùng “Flowie Safe Storage” nên không giữ được các phiên này. / Flowie may not use “Flowie Safe Storage”, so it cannot keep them running.`,
         buttons: ['Dừng hết và thoát / Stop all and quit', 'Ở lại / Stay'],
         defaultId: 1,
         cancelId: 1,
      });
      return choice === 0 ? 'stop' : 'stay';
   }
   const choice = dialog.showMessageBoxSync({
      type: 'question',
      message: 'Thoát Flowie? / Quit Flowie?',
      detail: daemon.state.jobs ? `${detail}\n\n${JOBS_STOP}` : detail,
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

// Flowie's code is over by now, but the process ends only once what the system still does for it has ended: a question of the Keychain
// on the screen, or on Windows something that took up to half a minute. Flowie would stay, out of sight, and keep the next one from
// opening. It gets five seconds to end by itself; then a small program from outside ends it, and only it: never one that started later.
// VI: Mã của Flowie lúc này đã chạy xong, nhưng tiến trình chỉ kết thúc khi việc hệ thống còn làm cho nó đã xong: câu hỏi của Keychain trên
// VI: màn hình, hoặc trên Windows là một việc có khi mất tới nửa phút. Flowie sẽ nằm lại mà không ai thấy, và chặn lần mở sau. Nó có năm
// VI: giây để tự kết thúc; sau đó một chương trình nhỏ bên ngoài kết thúc nó, và chỉ nó: không bao giờ là tiến trình mở sau.
export function endInTime() {
   const [file, args] =
      process.platform === 'win32'
         ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$p = Get-Process -Id ${process.pid}; if (([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() -lt ${Date.now()} -and !$p.WaitForExit(5000)) { $p.Kill() }`]]
         : ['/bin/sh', ['-c', `sleep 5; kill -9 ${process.pid}`]];
   // Not in the app's own folder, which an update replaces. Detached, PowerShell has no console and leaves at once; as it is, Windows ends it with the app.
   // VI: Không nằm trong thư mục của app, vì bản cập nhật sẽ thay thư mục đó. Nếu tách rời thì PowerShell không có console và thoát ngay; để như vầy thì Windows kết thúc nó cùng với app.
   spawn(file as string, args as string[], { cwd: parse(process.execPath).root, detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
}

// Stops every terminal and chat and the daemon, then closes the pipe so a slow daemon cannot hold the exit.
// VI: Dừng mọi terminal, chat và daemon, rồi đóng pipe để daemon chậm không giữ app lại khi thoát.
export async function stopDaemon() {
   await daemon?.quit();
   daemon?.disconnect();
}

function createPane() {
   startPeople({ store: settingsStore(), tell: (channel, value) => liveContents(pane)?.send(channel, value), show: () => showWindow(), window: () => window, lang: () => locale });
   const view = new WebContentsView({
      webPreferences: {
         preload: join(__dirname, 'ai-pane.js'),
         session: paneSession(),
         // PDF and browser tabs are guest pages, held to src/guests.ts. VI: Tab PDF và trình duyệt là trang khách, theo quy định ở src/guests.ts.
         webviewTag: true,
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
   answerPane(contents, () => window, model());
   allowGuests(contents, (url) => openLink(url, locale));
   contents.ipc.on('app:unsaved', (_event, any: unknown) => (unsaved = any === true));
   contents.ipc.on('app:unsaved-answer', (_event, quit: unknown) => {
      if (quit !== true) return cancelRestart();
      unsaved = false;
      app.quit();
   });
   // Keep native menu accelerators from consuming terminal shortcuts on Windows.
   // VI: Không để menu hệ thống nhận mất phím tắt của terminal trên Windows.
   contents.ipc.on('app:terminal-has-keys', (_event, value: boolean) => (terminalHasKeys = value));
   // The pane's title bar opens the app menu too. VI: Thanh tiêu đề của pane cũng mở được menu của app.
   contents.ipc.on('app:menu', (_event, x: unknown, y: unknown) => popUpMenu(Number(x) || 0, Number(y) || 0));
   contents.ipc.on('app:open-link', (_event, url: unknown) => {
      if (typeof url === 'string') openLink(url, locale);
   });
   contents.ipc.on('app:caption', (_event, colour: unknown, docked: unknown) => paintCaption(colour, docked));
   contents.ipc.handle('app:diagram', (_event, code: unknown, look: unknown) => drawDiagram(code, look));
   contents.on('before-input-event', (_event, { control }) =>
      contents.setIgnoreMenuShortcuts(
         process.platform === 'win32' && terminalHasKeys && control
      )
   );
   // The top bar's Restart to update. VI: Nút Khởi động lại để cập nhật ở thanh trên.
   contents.ipc.on('app:update-restart', restart);
   contents.ipc.on('app:update-when-idle', restartWhenIdle);
   contents.ipc.on('app:update-now', restartNow);
   contents.ipc.on('app:update-keep-running', keepRunning);
   // The gear menu (Chrome.tsx): the version it shows, the pages it opens by name (the pane never names an address
   // there), Check for Updates, which needs an installed copy, and Restart Flowie.
   // VI: Menu bánh răng (Chrome.tsx): phiên bản nó hiện, các trang nó mở theo tên (pane không bao giờ nêu địa chỉ ở
   // VI: đây), Check for Updates, cần bản đã cài, và Restart Flowie.
   contents.ipc.handle('app:about', () => ({ version: app.getVersion(), packaged: app.isPackaged, home: homedir() }));
   contents.ipc.on('app:open-page', (_event, name: unknown) => openPage(name));
   contents.ipc.on('app:update-check', () => {
      if (app.isPackaged) void checkNow();
   });
   contents.ipc.on('app:relaunch', relaunch);
   // Errors of the pane, and Settings › General's copy of all recorded ones. VI: Lỗi của pane, và bản sao mọi lỗi đã ghi ở Settings › Chung.
   contents.ipc.on('app:crash', (_event, cause: unknown) => recordCrash(app.getPath('userData'), 'window', app.getVersion(), { cause }));
   contents.ipc.handle('app:crashes', () => readCrashes(app.getPath('userData')).split('\n').length - 1);
   contents.ipc.handle('app:crashes-save', async () => {
      const { filePath } = await dialog.showSaveDialog(window, { defaultPath: `flowie-errors-${new Date().toISOString().slice(0, 10)}.txt` });
      if (!filePath) return;
      const about = `Flowie ${app.getVersion()} · Electron ${process.versions.electron} · ${process.platform} ${process.getSystemVersion()} ${process.arch}`;
      await writeFile(filePath, `${about}\n${readCrashes(app.getPath('userData'))}`);
   });
   // Settings › General and the top bar download a version that Check mode only offered.
   // VI: Settings › General và thanh trên tải bản mà chế độ Check chỉ báo có.
   contents.ipc.on('app:update-download', downloadAvailable);
   // Chromium turns this on when a screen reader, or anything else that reads the window that way, asks for it (Windows and macOS).
   // VI: Chromium bật nó khi trình đọc màn hình, hoặc chương trình khác đọc cửa sổ theo cách đó, yêu cầu (Windows và macOS).
   const tellReader = () => contents.send('app:reader', app.isAccessibilitySupportEnabled());
   contents.on('did-finish-load', () => {
      sendPresentation();
      contents.send('app:update', updateStatus());
      contents.send('app:keychain', keychain);
      tellReader();
      // Without a graphics card (a virtual machine, Remote Desktop, a driver that is blocked) the processor draws every frame.
      // VI: Không có card đồ hoạ (máy ảo, Remote Desktop, driver bị chặn) thì bộ xử lý phải vẽ mọi khung hình.
      contents.send('app:software-drawn', !app.getGPUFeatureStatus().gpu_compositing?.startsWith('enabled'));
      // A reloaded pane, also after a renderer crash, starts as hidden until told. VI: Pane vừa tải lại, kể cả sau khi renderer sập, coi như ẩn cho tới khi được báo.
      tellShown();
   });
   contents.on('render-process-gone', (_event, { reason }) => {
      unsaved = false;
      paintCaption(undefined);
      if (reason !== 'clean-exit') contents.reload();
   });
   nativeTheme.on('updated', sendPresentation);
   app.on('accessibility-support-changed', tellReader);
   contents.once('destroyed', () => {
      nativeTheme.removeListener('updated', sendPresentation);
      app.off('accessibility-support-changed', tellReader);
   });
   window.contentView.addChildView(view);
   contents.loadFile(join(__dirname, '../ai.html')).catch((error) => console.error(error));
   return view;
}

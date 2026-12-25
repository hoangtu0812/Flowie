// The interface's state, one zustand store as in Orca (src/renderer/src/store): repos and worktrees from
// the main process, tabs and tab groups per worktree with their split tree, agent status per pane, and
// what the screen shows. The tab part is saved as the session and comes back after a restart.
// VI: Trạng thái giao diện, một store zustand như Orca: repo và worktree từ tiến trình chính, tab và nhóm tab
// VI: theo worktree cùng cây chia khung, trạng thái agent theo khung, và những gì màn hình đang hiện. Phần tab
// VI: được lưu thành phiên và có lại sau khi mở lại app.
import { create } from 'zustand';
import { chatFeed, upsert, type ChatView } from './chat-feed';
import type { NewBotState } from './NewBot';
import { agentsOf, type AgentsSettings } from '../ai/agent-settings';
import { isCustom } from '../ai/custom-agent';
import type { ActiveTheme } from '../ai/theme-format';
import { DESK } from '../ai/types';
import type {
   AgentId,
   AgentInfo,
   AgentStatus,
   AgentVersions,
   ChatRecord,
   ChatState,
   OpenedContent,
   RepoListing,
   Tab,
   TabGroup,
   ProviderUsage,
   Settings,
   WorkspaceSession,
   PullRequestView,
   UpdateNotice,
   UpdateStatus,
} from '../ai/types';
import { api, RequestFailed, type Failure } from './api';
import { settleEdits, useEdits } from './edits';
import { forgetResults, noteStatus } from './inbox';
import { across, dropLeaf, splitLeaf, withRatio, type Tiles } from './tiles';

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

// The added agents' names join when agents are listed; one that was removed keeps the name its id was made from.
// VI: Tên của agent tự thêm được thêm vào khi liệt kê agent; agent đã bị xoá thì giữ tên mà id của nó được tạo ra từ đó.
export const AGENT_NAMES = new Proxy<Record<AgentId, string>>(
   { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' },
   { get: (names, id: AgentId) => names[id] ?? (isCustom(id) ? id.slice(4) : undefined) }
);

// The agent as people call it, for a tile's title and its buttons. VI: Tên agent như cách mọi người gọi, cho tiêu đề ô và các nút của ô.
export const agentWord = (agent: AgentId) => (agent === 'claude' ? 'Claude' : AGENT_NAMES[agent]);

type Side = 'left' | 'right';
type View = 'workspace' | 'settings' | 'activity' | 'bot' | 'room' | 'automations' | 'mobile';

type State = WorkspaceSession & {
   loaded: boolean;
   // How often the app linked to the daemon again. VI: Số lần app kết nối lại với daemon.
   link: number;
   listings: RepoListing[];
   agents: AgentInfo[];
   agentVersions: AgentVersions;
   settings?: Settings;
   usage: ProviderUsage[];
   agentStatus: Record<string, AgentStatus>;
   view: View;
   // What the sidebar column shows: the workspaces, or Activity as Orca opens it there.
   // VI: Cột sidebar hiện gì: các workspace, hoặc Activity như Orca mở ở đó.
   leftPanel: 'workspaces' | 'activity';
   // Chat, file and diff tabs closed in this window, newest last. VI: Các tab chat, file, diff đã đóng trong cửa sổ này, mới nhất ở cuối.
   closedTabs: Tab[];
   lang: 'vi' | 'en';
   dark: boolean;
   // The custom theme in use (DTD-1783); none means following the Flowie page. VI: Theme tự tạo đang dùng (DTD-1783); không có nghĩa là theo trang Flowie.
   theme?: ActiveTheme;
   // Whether a person can see the pane: false while it is behind the Flowie page or its window is hidden or
   // minimised (workspace.ts sends it on every load and change); unknown counts as not seen.
   // VI: Có ai thấy pane không: sai khi pane nằm sau trang Flowie hoặc cửa sổ bị ẩn hay thu nhỏ (workspace.ts gửi mỗi
   // VI: lần tải và mỗi lần đổi); chưa biết thì coi như không ai thấy.
   shown?: boolean;
   // Developer mode's grid of blocks: 'tile' puts what is chosen in the tile in front, 'block' in a new one; 'file' only looks for a file.
   // VI: Lưới các khối của Developer mode: 'tile' đưa thứ được chọn vào ô đang ở trước, 'block' vào một ô mới; 'file' chỉ tìm file.
   // With `ask` it opens on that block's own question, such as which project. VI: Có `ask` thì mở thẳng câu hỏi của khối đó, ví dụ dự án nào.
   palette?: boolean | 'tile' | 'block' | 'file' | { ask: string };
   // Developer mode: the same tabs as tiles (developer.ts), kept on this computer. VI: Developer mode: cùng các tab, xếp thành ô (developer.ts), lưu trên máy này.
   developer: boolean;
   // Every desk in small, over the window (Desks.tsx). VI: Mọi bàn thu nhỏ, phủ lên cửa sổ (Desks.tsx).
   overview: boolean;
   tiles: Record<string, Tiles>;
   // The tab whose find box is open; `asked` grows each time the shortcut is pressed. VI: Tab đang mở ô tìm; `asked` tăng mỗi lần bấm phím tắt.
   finding?: { tabId: string; asked: number };
   rightPanel: 'files' | 'search' | 'scm' | 'checks' | 'agents';
   fileSearch: { query: string; asked: number };
   sidebarOpen: boolean;
   // Whether the top bar has the room for the plan usage; if not, the list has it at its foot. VI: Thanh trên có đủ chỗ cho mức dùng gói không; nếu không thì nó nằm ở chân danh sách.
   usageInBar: boolean;
   rightOpen: boolean;
   // Developer mode's two columns. A pinned one stands beside the tiles, and `open` is how the person left it; any other is a
   // drawer over them. `sidebarOpen` and `rightOpen` are what shows now, also when a narrow window closed a column by itself.
   // VI: Hai cột của Developer mode. Cột được ghim đứng cạnh các ô, và `open` là lúc rời đi người dùng để nó mở hay ẩn; cột khác là
   // VI: ngăn kéo nổi trên các ô. `sidebarOpen` và `rightOpen` là thứ đang hiện, kể cả khi cửa sổ hẹp tự đóng cột.
   columns: Record<Side, { pinned: boolean; open: boolean }>;
   // A bot's column on its page (DTD-1793), open at any screen width since it holds what needs the owner.
   // VI: Cột của bot trên trang bot (DTD-1793), mở ở mọi độ rộng màn hình vì nó chứa những gì cần chủ.
   botHomeOpen: boolean;
   // The bot whose own Settings show in its column. VI: Bot đang hiện Settings riêng trong cột của nó.
   botSettings?: string;
   create: { open: boolean; repoId?: string; parentWorktreeId?: string; baseRef?: string };
   removing?: string;
   // Worktrees merged into their project's default branch with nothing to lose and no worker running, and the
   // project whose "Clean up merged worktrees" dialog is open.
   // VI: Worktree đã merge vào nhánh mặc định của dự án, không có gì để mất và không worker nào chạy, và dự án đang mở
   // VI: hộp thoại "Dọn các worktree đã merge".
   merged: string[];
   cleaning?: string;
   // Which worktree the clean-up is at. VI: Việc dọn đang ở worktree nào.
   cleanStep?: { at: number; of: number; deleting: boolean };
   mobileOpen?: boolean;
   problem?: Failure;
   // The Flowie update in the status bar, and the Restart or Later question.
   // VI: Bản cập nhật Flowie ở thanh trạng thái, và câu hỏi Khởi động lại hay Để sau.
   update: UpdateStatus;
   askRestart?: UpdateNotice;
   // How the sidebar lists worktrees, kept on this computer. `folded` holds the folded sections ('bots',
   // 'projects') and project repo ids, as Orca keeps its folded groups across restarts.
   // VI: Cách sidebar liệt kê worktree, lưu trên máy này. `folded` giữ các nhóm đang thu gọn ('bots', 'projects')
   // VI: và repo id của dự án đang thu gọn, như Orca giữ nhóm thu gọn qua lần mở app.
   listing: { sort: 'default' | 'recent' | 'name'; hideMain: boolean; folded: string[] };
   chatView: ChatLook;
   host?: string;
   // The item a bot's column opens next (`showItem`). VI: Item mà cột của bot sẽ mở tiếp (`showItem`).
   botItem?: { botId: string; number: number };
   // The bot shown, its open chat, and the New bot dialog.
   // VI: Bot đang hiện, chat đang mở của nó, và hộp thoại Bot mới.
   botId?: string;
   botChatId?: string;
   newBot?: NewBotState;
   // The group chat shown, its open conversation, and the New group chat dialog.
   // VI: Group chat đang hiện, cuộc trò chuyện đang mở của nó, và hộp thoại Group chat mới.
   roomId?: string;
   roomTalkId?: string;
   // The bot whose running part that conversation scrolls to once it is drawn. VI: Bot mà cuộc trò chuyện đó cuộn tới phần đang chạy của nó khi đã vẽ xong.
   roomBotId?: { talkId: string; botId: string };
   newRoom?: boolean;
   // What the pane last read about each worktree's pull request. VI: Những gì pane đọc gần nhất về pull request của mỗi worktree.
   pullRequests: Record<string, PullRequestView>;
};

// The chat's text size and width, after Orca's chat display settings; kept on this computer.
// VI: Cỡ chữ và độ rộng của chat, theo cài đặt hiển thị chat của Orca; lưu trên máy này.
export type ChatLook = { size: number; width: 'comfortable' | 'wide' | 'full' };
export const CHAT_SIZE = { least: 11, most: 18, normal: 14 };
export const CHAT_WIDTHS: Record<ChatLook['width'], string> = { comfortable: '720px', wide: '960px', full: '100%' };
const CHAT_VIEW_KEY = 'flowie.chat.view';
function readChatView(): ChatLook {
   try {
      const saved = JSON.parse(localStorage.getItem(CHAT_VIEW_KEY) ?? '{}') as Partial<ChatLook>;
      const size = Number(saved.size);
      return {
         size: size >= CHAT_SIZE.least && size <= CHAT_SIZE.most ? size : CHAT_SIZE.normal,
         width: saved.width === 'wide' || saved.width === 'full' ? saved.width : 'comfortable',
      };
   } catch {
      return { size: CHAT_SIZE.normal, width: 'comfortable' };
   }
}
export function setChatView(change: Partial<ChatLook>) {
   const before = useApp.getState().chatView;
   const size = Math.min(CHAT_SIZE.most, Math.max(CHAT_SIZE.least, change.size ?? before.size));
   const chatView = { ...before, ...change, size };
   useApp.setState({ chatView });
   try {
      localStorage.setItem(CHAT_VIEW_KEY, JSON.stringify(chatView));
   } catch {
      // A private window keeps it for this run only. VI: Cửa sổ riêng tư chỉ giữ trong lần chạy này.
   }
}

const LISTING_KEY = 'flowie.sidebar.listing';
function readListing(): State['listing'] {
   try {
      const saved = JSON.parse(localStorage.getItem(LISTING_KEY) ?? '{}') as Partial<State['listing']>;
      return {
         sort: saved.sort === 'recent' || saved.sort === 'name' ? saved.sort : 'default',
         hideMain: saved.hideMain === true,
         folded: Array.isArray(saved.folded) ? saved.folded.filter((one) => typeof one === 'string') : [],
      };
   } catch {
      return { sort: 'default', hideMain: false, folded: [] };
   }
}
export function setListing(change: Partial<State['listing']>) {
   const listing = { ...useApp.getState().listing, ...change };
   useApp.setState({ listing });
   try {
      localStorage.setItem(LISTING_KEY, JSON.stringify(listing));
   } catch {
      // The choice lasts until the app closes. VI: Lựa chọn giữ tới khi đóng app.
   }
}
export function toggleFolded(id: string) {
   const { folded } = useApp.getState().listing;
   setListing({ folded: folded.includes(id) ? folded.filter((one) => one !== id) : [...folded, id] });
}

const DEVELOPER_KEY = 'flowie.developer';
const COLUMNS: State['columns'] = { left: { pinned: true, open: true }, right: { pinned: false, open: false } };
// The environment of the pane's process (scripts/build-ui.mjs). VI: Biến môi trường của tiến trình pane (scripts/build-ui.mjs).
declare const PANE_ENV: Record<string, string | undefined>;
// Developer mode, unless the person chose Workspace. Up to 0.38.0 `developer: false` was also written for someone who never
// left Workspace, as when a worktree was removed; only a person who had been in Developer mode has tiles saved with it, and
// `chosen` says the same from then on. The tests of the Workspace frame start there with FLOWIE_LAYOUT.
// VI: Developer mode, trừ khi người dùng đã chọn Workspace. Tới bản 0.38.0, `developer: false` cũng được ghi cho người chưa từng rời
// VI: Workspace, như khi xoá một worktree; chỉ người đã từng ở Developer mode mới có ô được lưu kèm, và từ đó về sau `chosen` nói
// VI: điều này. Test của khung Workspace bắt đầu ở đó nhờ FLOWIE_LAYOUT.
function readDeveloper(): Pick<State, 'developer' | 'tiles' | 'columns'> {
   const usual = typeof PANE_ENV === 'undefined' || PANE_ENV.FLOWIE_LAYOUT !== 'workspace';
   try {
      const saved = JSON.parse(localStorage.getItem(DEVELOPER_KEY) ?? '{}') as Partial<State> & { chosen?: boolean };
      const tiles = Object.entries(saved.tiles ?? {}).filter(([, one]) => typeof one?.active === 'string' && one.root);
      const chosen = saved.developer === true || (saved.developer === false && (saved.chosen === true || tiles.length > 0));
      const column = (side: Side) => {
         const { pinned, open } = { ...COLUMNS[side], ...saved.columns?.[side] };
         return { pinned: pinned === true, open: open === true };
      };
      return { developer: chosen ? saved.developer! : usual, tiles: Object.fromEntries(tiles), columns: { left: column('left'), right: column('right') } };
   } catch {
      return { developer: usual, tiles: {}, columns: COLUMNS };
   }
}
export function saveDeveloper({ developer, tiles, columns }: Pick<State, 'developer' | 'tiles' | 'columns'>) {
   try {
      localStorage.setItem(DEVELOPER_KEY, JSON.stringify({ developer, tiles, columns, chosen: true }));
   } catch {
      // It lasts until the app closes. VI: Giữ tới khi đóng app.
   }
}

// What is open beside the middle when a mode is first shown. On a screen under 1280px the window is too narrow for both
// sidebars of Workspace and a usable middle, so its right one starts folded.
// VI: Những gì mở cạnh vùng giữa khi một chế độ hiện lần đầu. Trên màn hình hẹp hơn 1280px, cửa sổ không đủ chỗ cho hai sidebar của
// VI: Workspace và vùng giữa dùng được, nên sidebar phải của nó gập sẵn.
export const columnsAtFirst = ({ developer, columns: { left, right } }: Pick<State, 'developer' | 'columns'>) => ({
   sidebarOpen: !developer || (left.pinned && left.open),
   rightOpen: developer ? right.pinned && right.open : screen.availWidth >= 1280,
   botHomeOpen: true,
});
const developerAtFirst = readDeveloper();

export const useApp = create<State>(() => ({
   activeWorktreeId: null,
   tabsByWorktree: {},
   groupsByWorktree: {},
   layoutByWorktree: {},
   activeGroupIdByWorktree: {},
   pendingStartupByTabId: {},
   ptyIdByTabId: {},
   loaded: false,
   link: 0,
   listings: [],
   merged: [],
   agents: [],
   agentVersions: {},
   agentStatus: {},
   usage: [],
   view: 'workspace',
   leftPanel: 'workspaces',
   closedTabs: [],
   pullRequests: {},
   update: {},
   listing: readListing(),
   ...developerAtFirst,
   overview: false,
   chatView: readChatView(),
   lang: 'vi',
   dark: matchMedia('(prefers-color-scheme: dark)').matches,
   ...columnsAtFirst(developerAtFirst),
   usageInBar: true,
   rightPanel: 'scm',
   fileSearch: { query: '', asked: 0 },
   create: { open: false },
}));

const set = useApp.setState;
const get = useApp.getState;

// Ctrl+L and the title-bar button: on a bot's page they show or hide the bot's column, elsewhere the right sidebar.
// VI: Ctrl+L và nút trên thanh tiêu đề: ở trang bot thì ẩn hiện cột của bot, nơi khác thì ẩn hiện sidebar phải.
// In Developer mode the bot or group chat in front shows or hides its own. VI: Trong Developer mode, bot hay group chat đang ở trước ẩn hiện cột của chính nó.
export function toggleRight() {
   const state = get();
   const tab = state.developer && state.view === 'workspace' ? frontTab(state) : undefined;
   if (tab?.contentType === 'bot' || tab?.contentType === 'room') return patchTab(tab.worktreeId, tab.id, { column: !tab.column });
   if (state.view === 'bot' || state.view === 'room') return set({ botHomeOpen: !state.botHomeOpen });
   showColumn('right', !state.rightOpen);
}

// Under SLIM the middle takes the whole width and every column is a drawer over it. VI: Dưới SLIM vùng giữa chiếm trọn bề rộng và mọi cột là ngăn kéo nổi trên nó.
export const SLIM = 760;
// The list and the right column, and the least width of the tiles: less than TWO shows only the one in front.
// VI: Danh sách và cột phải, và bề rộng tối thiểu của các ô: dưới TWO thì chỉ hiện ô ở trước.
export const LIST = 268;
export const RIGHT = 340;
export const MIDDLE = 420;
export const TWO = 740;
const TILE = 320;
// What the tiles need beside a column. It follows the widest desk, not the one in sight, so going from desk to desk never
// makes a column come and go. VI: Bề rộng các ô cần khi đứng cạnh một cột. Tính theo bàn rộng nhất, không theo bàn đang xem, nên
// VI: đi từ bàn này sang bàn khác không làm cột lúc hiện lúc ẩn.
const tilesNeed = ({ developer, tiles }: Pick<State, 'developer' | 'tiles'>) => {
   const most = developer ? Math.max(1, ...Object.values(tiles).map(({ root }) => across(root))) : 1;
   return most > 1 ? Math.max(TWO, most * TILE) : MIDDLE;
};
type Columns = Pick<State, 'developer' | 'columns' | 'tiles'>;
// Too little would be left for the tiles beside the list, or beside the right column too. Workspace has a rail of 44.
// VI: Sẽ còn quá ít chỗ cho các ô khi đứng cạnh danh sách, hoặc cạnh cả cột phải. Workspace có rail rộng 44.
export const leftCramped = (state: Columns, width = innerWidth) => width < SLIM || (state.developer && width - LIST - 10 < tilesNeed(state));
export const leftFloats = (state: Columns, width = innerWidth) => leftCramped(state, width) || (state.developer && !state.columns.left.pinned);
export const rightCramped = (state: Columns & Pick<State, 'sidebarOpen'>, width = innerWidth) =>
   width - (state.developer ? 0 : 44) - (state.sidebarOpen && !leftFloats(state, width) ? LIST : 0) - RIGHT < tilesNeed(state);

// The person opens or closes a column. A pinned one is found the same way after a restart; in a window too narrow for it this
// says nothing about how it should be.
// VI: Người dùng mở hay đóng một cột. Cột được ghim thì sau khi mở lại app vẫn như vậy; trong cửa sổ quá hẹp cho nó thì điều này
// VI: không nói gì về ý muốn của họ.
export function showColumn(side: Side, open: boolean) {
   const { developer, columns } = get();
   clearTimeout(closing);
   set(side === 'left' ? { sidebarOpen: open } : { rightOpen: open });
   if (developer && columns[side].pinned && innerWidth >= SLIM) set({ columns: { ...columns, [side]: { pinned: true, open } } });
}
export const togglePin = (side: Side) => set(({ columns }) => ({ columns: { ...columns, [side]: { pinned: !columns[side].pinned, open: true } } }));
// A drawer has done its work once something in it is picked; a pinned list stays. `soon` leaves time for the second press of a
// double click, which renames a tab and keeps it open (`keepDrawer`).
// VI: Ngăn kéo xong việc khi đã chọn một thứ trong đó; danh sách được ghim thì ở lại. `soon` chừa thời gian cho cú bấm thứ hai của
// VI: bấm đúp, cú đó đổi tên tab và giữ ngăn kéo mở (`keepDrawer`).
let closing: ReturnType<typeof setTimeout> | undefined;
export const keepDrawer = () => clearTimeout(closing);
// The keys leave the list as soon as something in it is picked, and go to what was picked: the message box of a chat or group,
// or a terminal. Any other tile takes none, so nothing typed can reach the chat that was in front before. A tile of another desk
// may still have to be drawn, so its box is looked for during a second, unless something else takes the keys first.
// VI: Bàn phím rời danh sách ngay khi chọn một thứ trong đó, và sang thứ vừa chọn: ô nhắn của chat hay group, hoặc terminal. Ô loại
// VI: khác thì không nhận phím, nên chữ gõ ra không thể rơi vào chat ở trước lúc nãy. Ô của bàn khác có thể còn phải vẽ, nên tìm ô
// VI: nhập của nó trong một giây, trừ khi thứ khác nhận bàn phím trước.
function keysToPicked() {
   const had = document.activeElement as HTMLElement | null;
   if (!had?.closest('[data-desk-list]')) return;
   had.blur();
   const last = performance.now() + 1000;
   const look = () => {
      if (document.activeElement !== document.body) return;
      const front = get().tiles[placeOf(get())!]?.active;
      const box = [...document.querySelectorAll<HTMLElement>(`[data-tile="${front}"] :is(.composer textarea, [data-room-box], .xterm-helper-textarea)`)].find((one) => one.checkVisibility());
      if (box) box.focus({ preventScroll: true });
      else if (performance.now() < last) requestAnimationFrame(look);
   };
   // After the click is done with, when what it picked is in front. VI: Sau khi xử lý xong cú bấm, lúc thứ được chọn đã ở trước.
   queueMicrotask(look);
}
export function closeDrawer(soon = false) {
   clearTimeout(closing);
   if (!leftFloats(get())) return;
   keysToPicked();
   const close = () => leftFloats(get()) && set({ sidebarOpen: false });
   // As long as Windows waits for the second press. VI: Bằng thời gian Windows chờ cú bấm thứ hai.
   if (soon) closing = setTimeout(close, 500);
   else close();
}

// The desk in sight: the worktree chosen, or in Developer mode the one that belongs to no project.
// VI: Bàn đang xem: worktree đã chọn, hoặc trong Developer mode là bàn không thuộc dự án nào.
export const placeOf = ({ activeWorktreeId, developer }: Pick<State, 'activeWorktreeId' | 'developer'>) => activeWorktreeId ?? (developer ? DESK : null);

function frontTab(state: State) {
   const place = placeOf(state);
   if (!place) return;
   const groups = state.groupsByWorktree[place] ?? [];
   const id = (groups.find((group) => group.id === state.activeGroupIdByWorktree[place]) ?? groups[0])?.activeTabId;
   return state.tabsByWorktree[place]?.find((tab) => tab.id === id);
}

// Search in files, in the right column, with `query` or what was searched last. VI: Tìm trong file, ở cột phải, với `query` hoặc chữ đã tìm lần trước.
export function searchInFiles(query?: string) {
   const { view, activeWorktreeId, fileSearch } = get();
   if (view !== 'workspace' || !activeWorktreeId) return;
   set({ rightOpen: true, rightPanel: 'search', fileSearch: { query: query ?? fileSearch.query, asked: fileSearch.asked + 1 } });
}

// Opens the find box of the tab in front, or gives it the keys again. VI: Mở ô tìm của tab đang ở trước, hoặc đưa bàn phím về lại đó.
export function findInTab() {
   const state = get();
   const tab = state.view === 'workspace' ? frontTab(state) : undefined;
   if (tab) set({ finding: { tabId: tab.id, asked: (state.finding?.asked ?? 0) + 1 } });
}

export function showProblem(cause: unknown) {
   set({ problem: cause instanceof RequestFailed ? cause.failure : { detail: String(cause) } });
}

// A problem the pane itself words, in both languages. VI: Lỗi do chính pane diễn đạt, bằng cả hai ngôn ngữ.
export const showFailure = (failure: { vi: string; en: string }) => set({ problem: failure });

export const allWorktrees = () => get().listings.flatMap(({ worktrees }) => worktrees);
export const worktreeById = (id: string | null | undefined) =>
   allWorktrees().find((one) => one.id === id);

export async function refresh() {
   try {
      const listings = await api.repos.list();
      set({ listings });
      const known = new Set(listings.flatMap(({ worktrees }) => worktrees.map(({ id }) => id)));
      const { activeWorktreeId } = get();
      if (activeWorktreeId && !known.has(activeWorktreeId)) set({ activeWorktreeId: null });
   } catch (cause) {
      showProblem(cause);
   }
}

// The merged check fetches and runs git in every worktree, so it runs on opening, every few minutes and
// after a cleanup, not on every refresh.
// VI: Kiểm tra đã merge có fetch và chạy git trong mọi worktree, nên chạy khi mở, vài phút một lần và sau khi dọn,
// VI: không phải mỗi lần refresh.
export const checkMerged = () =>
   api.worktrees.merged().then((merged) => {
      set({ merged });
      // The merged mark shows the pull request, so it is read for marked worktrees not opened yet.
      // VI: Dấu đã merge hiện pull request, nên đọc pull request cho worktree có dấu mà chưa được mở.
      for (const id of merged) if (!get().pullRequests[id]) void loadPullRequest(id).catch(() => {});
   }, () => {});

export async function load() {
   const [session] = await Promise.all([api.session.get().catch(() => undefined), refresh()]);
   if (session) set({ ...session, ptyIdByTabId: session.ptyIdByTabId ?? {} });
   set({ loaded: true });
   void checkMerged();
   setInterval(() => void checkMerged(), 5 * 60_000);
   void detectAgents();
   const versions = () => void api.agents.versions().then((agentVersions) => set({ agentVersions }), () => {});
   versions();
   api.agents.onVersions(versions);
   api.agents.onChanged(() => void detectAgents());
   void api.settings.get().then((settings) => set({ settings }), showProblem);
   // The first usage read can end before the reply to `usage:get` arrives (an expired sign-in ends at once,
   // with no network call), and Electron does not order an invoke reply against a separate send. Once a
   // pushed update has been heard, the late reply, which holds the older placeholder, is dropped.
   // VI: Lần đọc usage đầu có thể xong trước khi câu trả lời của `usage:get` tới (đăng nhập hết hạn xong ngay, không gọi
   // VI: mạng), và Electron không bảo đảm thứ tự giữa câu trả lời invoke và một send riêng. Khi đã nghe một bản cập nhật
   // VI: được đẩy tới, câu trả lời tới muộn, chứa bản giữ chỗ cũ hơn, bị bỏ.
   let usageHeard = false;
   api.usage.onChange((usage) => {
      usageHeard = true;
      set({ usage });
   });
   // Terminal agents are followed by the daemon; the pane shows what it says. VI: Daemon theo dõi agent trong terminal; pane hiện điều daemon báo.
   api.pty.onAgent(setAgentStatus);
   void api.pty.agents().then((all) => all.forEach(setAgentStatus), () => {});
   void api.usage.get().then(
      (usage) => {
         if (!usageHeard) set({ usage });
      },
      () => {}
   );
   // Sent whenever the tab part changes, as Orca's session patch; the main process writes it a little
   // later, and at once on quit.
   // VI: Gửi mỗi khi phần tab đổi, như session patch của Orca; tiến trình chính ghi xuống chậm một chút, và
   // VI: ghi ngay khi thoát.
   useApp.subscribe((state, before) => {
      const keys = [
         'activeWorktreeId',
         'tabsByWorktree',
         'groupsByWorktree',
         'layoutByWorktree',
         'activeGroupIdByWorktree',
         'pendingStartupByTabId',
         'ptyIdByTabId',
      ] as const;
      if (keys.every((key) => state[key] === before[key])) return;
      // As it is now: a listener called before this one may have changed it further. VI: Đúng như lúc này: listener được gọi trước có thể đã đổi thêm.
      const now = get();
      api.session.set(Object.fromEntries(keys.map((key) => [key, now[key]])) as WorkspaceSession);
   });
}

// The agent Create worktree and the New menu offer first. VI: Agent mà Create worktree và menu Mới đưa ra trước.
// Changes which agents' usage shows and how. VI: Đổi usage của agent nào được hiện và hiện thế nào.
export async function setUsageSettings(change: Partial<Settings['usage']>) {
   // Settings not loaded yet are read first, so a change never resets the others.
   // VI: Settings chưa nạp thì đọc trước, để một thay đổi không làm mất các lựa chọn khác.
   const settings = get().settings ?? (await api.settings.get());
   const usage = { ...settings.usage, ...get().settings?.usage, ...change };
   set((state) => ({ settings: { ...(state.settings ?? settings), usage } }));
   await api.settings.set({ usage });
}

// Changes the orchestration settings; the daemon reads them for the next command.
// VI: Đổi cài đặt điều phối; daemon đọc chúng cho lệnh kế tiếp.
export async function setOrchestrationSettings(change: Partial<Settings['orchestration']>) {
   const settings = get().settings ?? (await api.settings.get());
   const orchestration = { ...settings.orchestration, ...get().settings?.orchestration, ...change };
   set((state) => ({ settings: { ...(state.settings ?? settings), orchestration } }));
   await api.settings.set({ orchestration });
}

// Changes which notifications the computer shows; the daemon reads them for the next one.
// VI: Đổi những thông báo máy tính hiện; daemon đọc chúng cho thông báo kế tiếp.
export const NOTICE_DEFAULTS = { needs: true, done: true, failed: true, quietFrom: '', quietTo: '' };
export async function setNoticeSettings(change: Partial<NonNullable<Settings['notifications']>>) {
   const settings = get().settings ?? (await api.settings.get());
   const notifications = { ...NOTICE_DEFAULTS, ...settings.notifications, ...get().settings?.notifications, ...change };
   set((state) => ({ settings: { ...(state.settings ?? settings), notifications } }));
   await api.settings.set({ notifications });
}

// Saves a change through main's checks, then shows the settings as main saved them. A refused change throws its reason
// and leaves the settings as they were.
// VI: Lưu một thay đổi qua bước kiểm tra của main, rồi hiện cài đặt đúng như main đã lưu. Thay đổi bị từ chối ném ra lý do
// VI: và giữ nguyên cài đặt cũ.
export async function saveSettings(change: Partial<Settings>) {
   await api.settings.set(change);
   set({ settings: await api.settings.get() });
}

// Turns every theme effect on or off, whatever the theme in use says (DTD-1795).
// VI: Bật hay tắt mọi hiệu ứng theme, bất kể theme đang dùng nói gì (DTD-1795).
export async function setEffects(on: boolean) {
   await api.settings.set({ effects: on });
   set((state) => ({ settings: state.settings && { ...state.settings, effects: on } }));
}

export async function setDefaultAgent(agent: AgentId) {
   await api.settings.set({ defaultAgent: agent });
   set((state) => ({ settings: state.settings && { ...state.settings, defaultAgent: agent } }));
}

export const detectAgents = () =>
   api.agents.detect().then((agents) => {
      for (const { id, name } of agents) if (isCustom(id)) AGENT_NAMES[id] = name;
      set({ agents });
   }, showProblem);

// Settings › Agents (DTD-1796). VI: Settings › Agent (DTD-1796).
export const agentSettings = () => agentsOf(get().settings);
export const setAgentSettings = (change: Partial<AgentsSettings>) => saveSettings({ agents: { ...agentSettings(), ...change } });
// The agents menus offer: those not turned off, or removed since agents were last listed.
// VI: Các agent mà menu đưa ra: những agent không bị tắt, và chưa bị xóa kể từ lần liệt kê agent gần nhất.
export const isOff = ({ settings }: Pick<State, 'settings'>, agent: AgentId) => {
   const { each, custom } = agentsOf(settings);
   return !!each[agent]?.off || (isCustom(agent) && !custom.some(({ id }) => id === agent));
};
export const usableAgents = (state: Pick<State, 'agents' | 'settings'>) => state.agents.filter(({ id }) => !isOff(state, id));
export function useUsableAgents() {
   const agents = useApp((state) => state.agents);
   const settings = useApp((state) => state.settings);
   return usableAgents({ agents, settings });
}
// An added agent has a chat only. VI: Agent tự thêm chỉ có chat.
export const opensIn = (agent: AgentId) => (isCustom(agent) ? 'chat' : (agentSettings().each[agent]?.opens ?? agentSettings().opens));

// Opens an agent as Settings › Agents says: a chat, or its own terminal. VI: Mở agent theo Settings › Agent: chat, hoặc terminal của chính nó.
export async function openAgent(worktreeId: string, options: { agent: AgentId; prompt?: string; groupId?: string }, way = opensIn(options.agent)) {
   if (way === 'terminal') await newTab(worktreeId, options);
   else newChatTab(worktreeId, options);
}

// The default agent when it is installed, otherwise the first installed one.
// VI: Agent mặc định nếu đã cài, không thì agent đầu tiên đã cài.
export function preferredAgent(): AgentId | undefined {
   const { settings } = get();
   const installed = usableAgents(get()).filter(({ installed }) => installed);
   return (
      installed.find(({ id }) => id === settings?.defaultAgent)?.id ?? installed[0]?.id ?? undefined
   );
}

export function selectWorktree(worktreeId: string | null) {
   // The shared desk is there in Developer mode only. VI: Bàn chung chỉ có trong Developer mode.
   set(worktreeId === DESK ? { activeWorktreeId: null, view: 'workspace', developer: true } : { activeWorktreeId: worktreeId, view: 'workspace' });
   if (worktreeId) ensureGroup(worktreeId);
}

export function ensureGroup(worktreeId: string) {
   const groups = get().groupsByWorktree[worktreeId];
   if (groups?.length) return groups[0].id;
   const group: TabGroup = { id: uid(), worktreeId, activeTabId: null, tabOrder: [] };
   set((state) => ({
      groupsByWorktree: { ...state.groupsByWorktree, [worktreeId]: [group] },
      layoutByWorktree: { ...state.layoutByWorktree, [worktreeId]: { type: 'leaf', id: group.id } },
      activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [worktreeId]: group.id },
   }));
   return group.id;
}

const replaceGroup = (state: State, worktreeId: string, group: TabGroup) => ({
   ...state.groupsByWorktree,
   [worktreeId]: (state.groupsByWorktree[worktreeId] ?? []).map((one) =>
      one.id === group.id ? group : one
   ),
});

// A terminal tab, with an agent started in it when one is asked for, as Orca's launch in a tab.
// VI: Một tab terminal, mở agent trong đó khi được yêu cầu, như cách Orca mở agent trong tab.
export async function newTab(
   worktreeId: string,
   {
      agent,
      prompt,
      groupId,
      command: given,
      id = uid(),
      ptyId,
   }: { agent?: AgentId; prompt?: string; groupId?: string; command?: string; id?: string; ptyId?: string } = {}
) {
   const group = groupId ?? get().activeGroupIdByWorktree[worktreeId] ?? ensureGroup(worktreeId);
   // A given command, such as a chat's fork, is typed as it is. VI: Lệnh được đưa sẵn, như fork của chat, gõ nguyên văn.
   const command = given ?? (agent ? await api.agents.startupCommand(agent, prompt) : undefined);
   const tab: Tab = {
      id,
      groupId: group,
      worktreeId,
      contentType: 'terminal',
      label: agent ? AGENT_NAMES[agent] : 'Terminal',
      customLabel: null,
      launchAgent: agent,
      createdAt: Date.now(),
   };
   set((state) => {
      const current = state.groupsByWorktree[worktreeId]?.find(({ id }) => id === group);
      if (!current) return {};
      return {
         tabsByWorktree: {
            ...state.tabsByWorktree,
            [worktreeId]: [...(state.tabsByWorktree[worktreeId] ?? []), tab],
         },
         groupsByWorktree: replaceGroup(state, worktreeId, {
            ...current,
            activeTabId: tab.id,
            tabOrder: [...current.tabOrder, tab.id],
         }),
         activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [worktreeId]: group },
         // Set with the tab, so its pane joins this shell instead of starting another. VI: Đặt cùng tab, để pane nối vào shell này thay vì mở shell khác.
         ptyIdByTabId: ptyId ? { ...state.ptyIdByTabId, [tab.id]: ptyId } : state.ptyIdByTabId,
         pendingStartupByTabId: command
            ? { ...state.pendingStartupByTabId, [tab.id]: { command, launchAgent: agent } }
            : state.pendingStartupByTabId,
      };
   });
   return tab;
}

// Words a new chat opens with in its box, not sent, by chat. VI: Chữ điền sẵn trong ô nhập của chat mới, chưa gửi, theo chat.
export const drafts = new Map<string, string>();
export const draftFiles = new Map<string, File[]>();
// The message box of each open chat, which takes words added to what is typed there.
// VI: Ô nhập của mỗi chat đang mở, nhận thêm chữ vào phần đang gõ.
export const boxes = new Map<string, (text: string, files?: File[]) => void>();
export function addToBox(chatId: string, text: string, files?: File[]) {
   const box = boxes.get(chatId);
   if (box) return box(text, files);
   if (files) draftFiles.set(chatId, [...(draftFiles.get(chatId) ?? []), ...files]);
   drafts.set(chatId, [drafts.get(chatId), text].filter(Boolean).join('\n\n'));
}

// Puts words in the box of the worktree's chat: the one in sight in another pane, otherwise the newest, otherwise a new one.
// VI: Đưa chữ vào ô nhập của chat trong worktree: chat đang hiện ở khung khác, không thì chat mới nhất, không có thì mở chat mới.
export function chatFor(worktreeId: string) {
   const { tabsByWorktree, groupsByWorktree } = get();
   const chats = (tabsByWorktree[worktreeId] ?? []).filter(({ chatId }) => chatId);
   const inSight = groupsByWorktree[worktreeId]?.map(({ activeTabId }) => activeTabId) ?? [];
   return chats.find(({ id }) => inSight.includes(id)) ?? chats.at(-1);
}
// Who reads what is put into that chat. VI: Ai sẽ đọc thứ được đưa vào chat đó.
export const receiver = (worktreeId: string) => agentWord(chatFor(worktreeId)?.launchAgent ?? preferredAgent() ?? 'claude');
export function quoteInChat(worktreeId: string, text: string, files?: File[]) {
   const chat = chatFor(worktreeId);
   if (!chat) {
      const { chatId } = newChatTab(worktreeId, { agent: preferredAgent(), draft: text });
      if (files) draftFiles.set(chatId!, files);
      return;
   }
   activateTab(worktreeId, chat.groupId, chat.id);
   addToBox(chat.chatId!, text, files);
}

// A native chat tab, after Orca's agent-session tabs. The first request waits as the tab's pending
// startup until the chat has opened, so a restart in between does not lose it.
// VI: Tab chat native, theo tab agent-session của Orca. Yêu cầu đầu tiên nằm trong pending startup của tab
// VI: cho tới khi chat mở xong, nên mở lại app giữa chừng cũng không mất.
export function newChatTab(
   worktreeId: string,
   {
      agent = 'claude',
      prompt,
      groupId,
      chatId = crypto.randomUUID(),
      label,
      draft,
   }: { agent?: AgentId; prompt?: string; groupId?: string; chatId?: string; label?: string; draft?: string } = {}
) {
   const group = groupId ?? get().activeGroupIdByWorktree[worktreeId] ?? ensureGroup(worktreeId);
   const tab: Tab = {
      id: uid(),
      groupId: group,
      worktreeId,
      contentType: 'agent-session',
      label: AGENT_NAMES[agent],
      customLabel: label ?? null,
      launchAgent: agent,
      chatId,
      createdAt: Date.now(),
   };
   if (draft) drafts.set(chatId, draft);
   set((state) => {
      const current = state.groupsByWorktree[worktreeId]?.find(({ id }) => id === group);
      if (!current) return {};
      return {
         tabsByWorktree: {
            ...state.tabsByWorktree,
            [worktreeId]: [...(state.tabsByWorktree[worktreeId] ?? []), tab],
         },
         groupsByWorktree: replaceGroup(state, worktreeId, {
            ...current,
            activeTabId: tab.id,
            tabOrder: [...current.tabOrder, tab.id],
         }),
         activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [worktreeId]: group },
         pendingStartupByTabId: prompt?.trim()
            ? {
                 ...state.pendingStartupByTabId,
                 [tab.id]: { command: prompt, launchAgent: agent },
              }
            : state.pendingStartupByTabId,
      };
   });
   return tab;
}

export function clearPendingStartup(tabId: string) {
   set((state) => {
      const { [tabId]: _done, ...pendingStartupByTabId } = state.pendingStartupByTabId;
      return { pendingStartupByTabId };
   });
}

const MOST_CLOSED = 20;

export function activateTab(worktreeId: string, groupId: string, tabId: string) {
   set((state) => {
      const group = state.groupsByWorktree[worktreeId]?.find(({ id }) => id === groupId);
      if (!group) return {};
      return {
         groupsByWorktree: replaceGroup(state, worktreeId, { ...group, activeTabId: tabId }),
         activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [worktreeId]: groupId },
      };
   });
}

// The tab before it comes to the front. VI: Tab đứng trước nó lên phía trước.
const withoutTab = (group: TabGroup, id: string): TabGroup => {
   const tabOrder = group.tabOrder.filter((one) => one !== id);
   return { ...group, tabOrder, activeTabId: group.activeTabId === id ? (tabOrder[Math.max(0, group.tabOrder.indexOf(id) - 1)] ?? null) : group.activeTabId };
};

// `byPerson` is false when the app closes a tab itself, which "Reopen closed tab" then leaves out.
// VI: `byPerson` là false khi chính app đóng tab; "Mở lại tab vừa đóng" khi đó bỏ qua tab này.
export function closeTab(tab: Tab, byPerson = true) {
   if (useEdits.getState()[tab.id]) return void settleEdits([tab.id]).then((settled) => settled && closeTab(tab, byPerson));
   // A closed terminal has ended, so there is nothing to bring back; a bot's chats are listed on its page, and a bot or a
   // group chat has one tab only, which it may have again elsewhere.
   // VI: Terminal đã đóng là đã kết thúc nên không có gì để mở lại; chat của bot có danh sách ở trang của bot, còn bot hay
   // VI: group chat chỉ có một tab, và tab đó có thể đã mở lại ở nơi khác.
   if (byPerson && !['terminal', 'bot', 'room'].includes(tab.contentType) && !tab.worktreeId.startsWith('bot::')) {
      set(({ closedTabs }) => ({ closedTabs: [...closedTabs, tab].slice(-MOST_CLOSED) }));
   }
   forgetResults(({ tabId }) => tabId === tab.id);
   const ptyId = get().ptyIdByTabId[tab.id];
   if (ptyId) void api.pty.kill(ptyId);
   if (tab.chatId) {
      // An open still on its way must not bring the closed chat back. VI: Lời mở còn đang đi không được đưa chat đã đóng trở lại.
      feed.close(tab.chatId);
      void api.chat.close(tab.chatId);
      useChats.setState((chats) => {
         const { [tab.chatId!]: _closed, ...rest } = chats;
         return rest;
      }, true);
   }
   set((state) => {
      const group = state.groupsByWorktree[tab.worktreeId]?.find(({ id }) => id === tab.groupId);
      const { [tab.id]: _pty, ...ptyIdByTabId } = state.ptyIdByTabId;
      const { [tab.id]: _pending, ...pendingStartupByTabId } = state.pendingStartupByTabId;
      const agentStatus = Object.fromEntries(
         Object.entries(state.agentStatus).filter(([, entry]) => entry.tabId !== tab.id)
      );
      return {
         tabsByWorktree: {
            ...state.tabsByWorktree,
            [tab.worktreeId]: (state.tabsByWorktree[tab.worktreeId] ?? []).filter(
               ({ id }) => id !== tab.id
            ),
         },
         groupsByWorktree: group
            ? replaceGroup(state, tab.worktreeId, withoutTab(group, tab.id))
            : state.groupsByWorktree,
         ptyIdByTabId,
         pendingStartupByTabId,
         agentStatus,
      };
   });
}

// The newest closed tab comes back, in its own group when that is still there: a chat with its conversation, a file or diff
// as it is now. VI: Tab đóng gần nhất mở lại, trong nhóm cũ nếu nhóm còn: chat kèm cuộc trò chuyện, file hoặc diff theo nội
// VI: dung hiện tại.
export function reopenTab() {
   const tab = get().closedTabs.findLast(({ worktreeId }) => (worktreeId === DESK ? get().developer : worktreeById(worktreeId)));
   if (!tab) return;
   const { worktreeId } = tab;
   set(({ closedTabs }) => ({ closedTabs: closedTabs.filter((one) => one !== tab) }));
   selectWorktree(worktreeId);
   // It may be open again already, from the history or the Explorer. VI: Có thể nó đã được mở lại từ lịch sử hoặc Explorer.
   const open = (get().tabsByWorktree[worktreeId] ?? []).find(
      (one) => one.chatId === tab.chatId && sameContent(one, tab)
   );
   if (open) return activateTab(worktreeId, open.groupId, open.id);
   const groups = get().groupsByWorktree[worktreeId] ?? [];
   const group = groups.find(({ id }) => id === tab.groupId) ?? groups.find(({ id }) => id === get().activeGroupIdByWorktree[worktreeId]) ?? groups[0]!;
   set((state) => ({
      tabsByWorktree: { ...state.tabsByWorktree, [worktreeId]: [...(state.tabsByWorktree[worktreeId] ?? []), { ...tab, groupId: group.id }] },
      groupsByWorktree: replaceGroup(state, worktreeId, { ...group, tabOrder: [...group.tabOrder, tab.id] }),
   }));
   activateTab(worktreeId, group.id, tab.id);
}

// The tab goes on in another worktree, in front there; nothing in it starts again. VI: Tab chạy tiếp ở worktree khác, đứng trước ở đó; không gì trong nó khởi động lại.
export function moveTab(tab: Tab, worktreeId: string) {
   const groupId = get().activeGroupIdByWorktree[worktreeId] ?? ensureGroup(worktreeId);
   set((state) => ({
      tabsByWorktree: {
         ...state.tabsByWorktree,
         [tab.worktreeId]: (state.tabsByWorktree[tab.worktreeId] ?? []).filter(({ id }) => id !== tab.id),
         [worktreeId]: [...(state.tabsByWorktree[worktreeId] ?? []), { ...tab, worktreeId, groupId }],
      },
      groupsByWorktree: {
         ...state.groupsByWorktree,
         [tab.worktreeId]: (state.groupsByWorktree[tab.worktreeId] ?? []).map((group) => (group.id === tab.groupId ? withoutTab(group, tab.id) : group)),
         [worktreeId]: (state.groupsByWorktree[worktreeId] ?? []).map((group) => (group.id === groupId ? { ...group, activeTabId: tab.id, tabOrder: [...group.tabOrder, tab.id] } : group)),
      },
   }));
   selectWorktree(worktreeId);
}

// Splitting puts a new, empty group beside the one split, as Orca's pane split.
// VI: Chia khung đặt một nhóm mới, trống, cạnh nhóm được chia, như cách Orca chia khung.
export function splitGroup(
   worktreeId: string,
   groupId: string,
   direction: 'horizontal' | 'vertical'
) {
   const group: TabGroup = { id: uid(), worktreeId, activeTabId: null, tabOrder: [] };
   set((state) => ({
      groupsByWorktree: {
         ...state.groupsByWorktree,
         [worktreeId]: [...(state.groupsByWorktree[worktreeId] ?? []), group],
      },
      layoutByWorktree: {
         ...state.layoutByWorktree,
         [worktreeId]: splitLeaf(state.layoutByWorktree[worktreeId] ?? { type: 'leaf', id: groupId }, groupId, direction, group.id),
      },
      activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [worktreeId]: group.id },
   }));
}

// A group goes with its tabs; the last group of a worktree stays. VI: Nhóm đóng cùng các tab; nhóm cuối giữ lại.
export async function closeGroup(worktreeId: string, groupId: string) {
   if (!(await settleEdits(get().tabsByWorktree[worktreeId]?.filter((one) => one.groupId === groupId).map(({ id }) => id) ?? []))) return;
   const state = get();
   const groups = state.groupsByWorktree[worktreeId] ?? [];
   if (groups.length < 2) return;
   for (const tab of (state.tabsByWorktree[worktreeId] ?? []).filter(
      (one) => one.groupId === groupId
   )) {
      closeTab(tab);
   }
   const rest = groups.filter(({ id }) => id !== groupId);
   set((now) => ({
      groupsByWorktree: { ...now.groupsByWorktree, [worktreeId]: rest },
      layoutByWorktree: {
         ...now.layoutByWorktree,
         [worktreeId]: dropLeaf(now.layoutByWorktree[worktreeId]!, groupId) ?? { type: 'leaf', id: rest[0].id },
      },
      activeGroupIdByWorktree: { ...now.activeGroupIdByWorktree, [worktreeId]: rest[0].id },
   }));
}

export function setRatio(worktreeId: string, path: string, ratio: number) {
   set((state) => ({
      layoutByWorktree: {
         ...state.layoutByWorktree,
         [worktreeId]: withRatio(state.layoutByWorktree[worktreeId]!, path, ratio),
      },
   }));
}

export function setPtyId(tabId: string, ptyId: string) {
   set((state) => {
      const { [tabId]: _done, ...pendingStartupByTabId } = state.pendingStartupByTabId;
      return { ptyIdByTabId: { ...state.ptyIdByTabId, [tabId]: ptyId }, pendingStartupByTabId };
   });
}

export function setAgentStatus(entry: AgentStatus) {
   noteStatus(get().agentStatus[entry.paneKey], entry);
   set((state) => {
      const before = state.agentStatus[entry.paneKey];
      const stateStartedAt =
         before && before.state === entry.state ? before.stateStartedAt : entry.stateStartedAt;
      return {
         agentStatus: { ...state.agentStatus, [entry.paneKey]: { ...entry, stateStartedAt } },
      };
   });
}

// Dropping a removed worktree's tabs and layout. VI: Bỏ tab và bố cục của worktree đã xoá.
export function forgetWorktree(worktreeId: string) {
   forgetResults((result) => result.worktreeId === worktreeId);
   set((state) => {
      const without = <T>(record: Record<string, T>) => {
         const { [worktreeId]: _gone, ...rest } = record;
         return rest;
      };
      return {
         tabsByWorktree: without(state.tabsByWorktree),
         groupsByWorktree: without(state.groupsByWorktree),
         layoutByWorktree: without(state.layoutByWorktree),
         activeGroupIdByWorktree: without(state.activeGroupIdByWorktree),
         tiles: without(state.tiles),
         activeWorktreeId: state.activeWorktreeId === worktreeId ? null : state.activeWorktreeId,
      };
   });
}

export const say = (words: { vi: string; en: string }) => words[get().lang];

// Words in the person's language, re-drawn when it changes. VI: Lời theo ngôn ngữ người dùng, vẽ lại khi đổi.
export function useSay() {
   const lang = useApp((state) => state.lang);
   return (words: { vi: string; en: string }) => words[lang];
}

// The tabs named after what they are. VI: Các tab mang tên theo chính loại của chúng.
const NAMES: Record<OpenedContent, string> = { git: 'Git', checks: 'Checks', processes: 'Processes', board: 'Board', diff: 'Diff', file: 'File', browser: 'Browser', bot: 'Bot', room: 'Group chat' };

// Git and the browser are one tab per worktree, whatever commit or page they show. VI: Mỗi worktree có một tab Git và một tab trình duyệt, dù đang hiện commit hay trang nào.
const sameContent = (one: Pick<Tab, 'contentType' | 'path' | 'staged' | 'commit'>, other: typeof one) =>
   one.contentType === other.contentType && (one.contentType === 'browser' || one.path === other.path) && !!one.staged === !!other.staged && (one.contentType === 'git' || one.commit === other.commit);

export const patchTab = (worktreeId: string, id: string, change: Partial<Tab>) =>
   set((state) => ({
      tabsByWorktree: {
         ...state.tabsByWorktree,
         [worktreeId]: (state.tabsByWorktree[worktreeId] ?? []).map((tab) => (tab.id === id ? { ...tab, ...change } : tab)),
      },
   }));

export const isGit = (worktreeId: string) => {
   const repoId = worktreeById(worktreeId)?.repoId;
   return get().listings.some(({ repo }) => repo.id === repoId && repo.kind === 'git');
};

// A diff or file opens in the active group, reusing the tab already showing it, as Orca's editor tabs.
// VI: Diff hoặc file mở ở nhóm đang dùng, dùng lại tab đang hiện nó, như tab editor của Orca.
export function openContentTab(
   worktreeId: string,
   { contentType, path, staged, commit, from, line, column, label, behind }: {
      contentType: OpenedContent; path?: string; staged?: boolean; commit?: string; from?: string; line?: number; column?: number; label?: string;
      // Added without coming to the front. VI: Thêm vào mà không lên phía trước.
      behind?: boolean;
   }
) {
   const groupId = get().activeGroupIdByWorktree[worktreeId] ?? ensureGroup(worktreeId);
   const known = (get().tabsByWorktree[worktreeId] ?? []).find(
      (tab) => sameContent(tab, { contentType, path, staged, commit })
   );
   const location = line ? { line, column } : undefined;
   if (known) {
      if (location) patchTab(worktreeId, known.id, { location });
      if (contentType === 'git' && commit) patchTab(worktreeId, known.id, { commit });
      return activateTab(worktreeId, known.groupId, known.id);
   }
   const tab: Tab = {
      id: uid(),
      groupId,
      worktreeId,
      contentType,
      label: label ?? (path ? path.split('/').pop()! : NAMES[contentType]),
      customLabel: null,
      path,
      staged,
      commit,
      from,
      location,
      createdAt: Date.now(),
   };
   set((state) => {
      const group = state.groupsByWorktree[worktreeId]?.find(({ id }) => id === groupId);
      if (!group) return {};
      return {
         tabsByWorktree: {
            ...state.tabsByWorktree,
            [worktreeId]: [...(state.tabsByWorktree[worktreeId] ?? []), tab],
         },
         groupsByWorktree: replaceGroup(state, worktreeId, {
            ...group,
            activeTabId: behind && group.activeTabId ? group.activeTabId : tab.id,
            tabOrder: [...group.tabOrder, tab.id],
         }),
      };
   });
}

// Open chats as the main process reports them: their state and their records in order.
// VI: Các chat đang mở theo báo cáo của tiến trình chính: trạng thái và bản ghi theo thứ tự.
// `partial`: known only from the daemon's events since this window started, not opened yet.
// VI: `partial`: chỉ biết qua sự kiện của daemon từ khi cửa sổ này mở, chưa được mở.
export type { ChatView };
export const useChats = create<Record<string, ChatView>>(() => ({}));

const feed = chatFeed();

export async function openChat(chatId: string, worktreeId: string, agent?: AgentId) {
   const opening = feed.begin(chatId);
   let opened;
   try {
      opened = await api.chat.open(chatId, worktreeId, agent);
   } catch (cause) {
      feed.fail(chatId, opening);
      throw cause;
   }
   const view = feed.end(chatId, opening, opened);
   if (view) useChats.setState({ [chatId]: view });
}

// A chat tab is named after the agent it runs, which changes when the chat switches agent.
// VI: Tab chat mang tên agent nó chạy, tên đổi khi chat chuyển agent.
export function nameChatTab(tab: Tab, agent: AgentId) {
   // A bot's chat has no tab of its own. VI: Chat của bot không có tab riêng.
   if (tab.launchAgent === agent || tab.worktreeId.startsWith('bot::')) return;
   set((state) => ({
      tabsByWorktree: {
         ...state.tabsByWorktree,
         [tab.worktreeId]: (state.tabsByWorktree[tab.worktreeId] ?? []).map((one) =>
            one.id === tab.id ? { ...one, launchAgent: agent, label: AGENT_NAMES[agent] } : one
         ),
      },
   }));
}

// The person's own name for a tab; an empty one gives the automatic name back.
// VI: Tên người dùng tự đặt cho tab; để trống thì trả lại tên tự động.
export function renameTab(tab: Tab, label: string) {
   const name = label.trim().slice(0, 80) || null;
   set((state) => ({
      tabsByWorktree: {
         ...state.tabsByWorktree,
         [tab.worktreeId]: (state.tabsByWorktree[tab.worktreeId] ?? []).map((one) =>
            one.id === tab.id ? { ...one, customLabel: name } : one
         ),
      },
   }));
}

// Reads again what events keep current, after some were missed. After another link (`relinked`) the daemon may be a new
// one, which has none of the chats this window only heard of, and the terminals attach again.
// VI: Đọc lại những gì được sự kiện giữ cho mới, sau khi lỡ một số. Sau khi kết nối lại (`relinked`) daemon có thể là cái
// VI: mới, không có các chat cửa sổ này chỉ nghe nói tới, và terminal được gắn lại.
export function resync(relinked: boolean) {
   for (const [chatId, { state, partial }] of Object.entries(useChats.getState())) {
      if (partial && relinked) {
         useChats.setState((chats) => {
            const { [chatId]: _, ...rest } = chats;
            return rest;
         }, true);
      } else openChat(chatId, state.worktreeId, state.agent).catch(() => {});
   }
   void api.pty.agents().then((all) => all.forEach(setAgentStatus), () => {});
   if (relinked) set((state) => ({ link: state.link + 1 }));
}

export function listenToChats() {
   // A chat not opened here is still followed from what the daemon says, with the records from then on.
   // VI: Chat chưa mở ở đây vẫn được theo dõi từ những gì daemon báo, với các bản ghi từ lúc đó trở đi.
   api.chat.onState((chatId, state, order) => {
      feed.state(chatId, state, order);
      useChats.setState((chats) => ({ [chatId]: chats[chatId] ? { ...chats[chatId], state } : { records: [], state, partial: true } }));
   });
   api.chat.onRecord((chatId, record, order) => {
      feed.record(chatId, record, order);
      useChats.setState((chats) => {
         const chat = chats[chatId];
         return chat ? { [chatId]: { ...chat, records: upsert(chat.records, record) } } : {};
      });
   });
}

// A worker the daemon started gets its chat tab in its worktree, without taking the person there.
// VI: Worker do daemon mở có tab chat trong worktree của nó, mà không đưa người dùng tới đó.
export async function openWorkerTab(open: {
   worktreeId: string;
   chatId: string;
   agent: AgentId;
   worker?: string;
}) {
   await refresh();
   const known = Object.values(get().tabsByWorktree)
      .flat()
      .some(({ chatId }) => chatId === open.chatId);
   if (known) return;
   const { activeWorktreeId } = get();
   newChatTab(open.worktreeId, { agent: open.agent, chatId: open.chatId, label: open.worker });
   if (activeWorktreeId !== open.worktreeId) set({ activeWorktreeId });
}

// Opens a chat tab on screen. A worktree the person chose to keep hidden is listed again for it (only that
// one), so a worker's chat opens even from there instead of the welcome screen; a worktree that is gone
// says so. A chat with no tab here yet (the worker started while the pane was closed) gets one.
// VI: Mở một tab chat lên màn hình. Worktree mà người dùng chọn giữ ẩn được liệt kê lại cho việc này (chỉ
// VI: riêng nó), để chat của worker mở được cả từ đó thay vì ra màn hình chào; worktree đã mất thì báo ra.
// VI: Chat chưa có tab ở đây (worker mở lúc pane đóng) được tạo tab.
export async function showWorkerChat(chat: { worktreeId: string; chatId: string; agent: AgentId; name?: string }) {
   if (!worktreeById(chat.worktreeId)) {
      await api.repos.reveal(chat.worktreeId).catch(() => {});
      await refresh();
   }
   if (!worktreeById(chat.worktreeId)) {
      return showFailure({
         vi: 'Worktree của worker không còn nữa.',
         en: "The worker's worktree is gone.",
      });
   }
   const find = () =>
      (get().tabsByWorktree[chat.worktreeId] ?? []).find(({ chatId }) => chatId === chat.chatId);
   if (!find()) newChatTab(chat.worktreeId, { agent: chat.agent, chatId: chat.chatId, label: chat.name });
   const tab = find();
   selectWorktree(chat.worktreeId);
   if (tab) activateTab(tab.worktreeId, tab.groupId, tab.id);
}

// A terminal started for a paired phone: the shell already runs, so the window only adds its tab. VI: Terminal mở cho
// VI: điện thoại đã ghép đôi: shell đã chạy, cửa sổ chỉ thêm tab cho nó.
export async function openStartedTerminal({ worktreeId, tabId, ptyId }: { worktreeId: string; tabId: string; ptyId: string }) {
   await refresh();
   await newTab(worktreeId, { id: tabId, ptyId });
}

// Closes the tab of an ended worker's chat, or the tab a phone closed. VI: Đóng tab chat của worker đã kết thúc, hoặc tab điện thoại đã đóng.
export function closeWorkerTab(chatId?: string, tabId?: string) {
   const tab = Object.values(get().tabsByWorktree)
      .flat()
      .find((one) => (tabId ? one.id === tabId : !!chatId && one.chatId === chatId));
   if (tab) closeTab(tab, false);
}

// Reads a worktree's pull request again and keeps it for the panels and the sidebar card.
// VI: Đọc lại pull request của worktree và giữ cho các panel và thẻ ở sidebar.
export async function loadPullRequest(worktreeId: string) {
   const view = await api.git.pullRequest(worktreeId);
   set((state) => ({ pullRequests: { ...state.pullRequests, [worktreeId]: view } }));
   return view;
}

// "Continue in chat", after Orca's resume-in-chat button: the terminal's agent stops, and a chat tab in
// the same group resumes its session in place of the terminal tab.
// VI: "Continue in chat", theo nút resume-in-chat của Orca: agent trong terminal dừng, và một tab chat trong cùng
// VI: nhóm resume phiên đó thay cho tab terminal.
export async function continueInChat(tab: Tab) {
   const ptyId = get().ptyIdByTabId[tab.id];
   if (!ptyId) return;
   const chatId = crypto.randomUUID();
   const { agent } = await api.pty.adopt(ptyId, chatId);
   newChatTab(tab.worktreeId, { agent, chatId, groupId: tab.groupId, label: tab.customLabel || undefined });
   closeTab(tab);
}

// Settings takes the sidebar's place, so anything that shows the sidebar leaves Settings first: Activity, which opens
// in the sidebar column as in Orca, and the sidebar toggle (Ctrl+B), which inside Settings shows the sidebar instead of
// flipping it out of sight.
// VI: Settings chiếm chỗ của sidebar, nên thao tác nào hiện sidebar cũng rời Settings trước: Activity, mở ở cột sidebar
// VI: như Orca, và nút bật/tắt sidebar (Ctrl+B), khi ở Settings thì hiện sidebar thay vì đổi trạng thái mà không thấy.
const outOfSettings = (view: View): View => (view === 'settings' ? 'workspace' : view);

export function openActivity() {
   // Developer mode has no sidebar column, so Activity takes the page. VI: Developer mode không có cột sidebar, nên Activity chiếm cả trang.
   set((state) => (state.developer ? { view: 'activity' } : { leftPanel: 'activity', sidebarOpen: true, view: outOfSettings(state.view) }));
}

export function toggleSidebar() {
   const { view, sidebarOpen } = get();
   if (view === 'settings') set({ view: 'workspace' });
   showColumn('left', view === 'settings' || !sidebarOpen);
}

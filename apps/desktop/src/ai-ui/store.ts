// The interface's state, one zustand store: repos and worktrees from
// the main process, tabs and their tiles per worktree, agent status per pane, and
// what the screen shows. The tab part is saved as the session and comes back after a restart.
// VI: Trạng thái giao diện, một store zustand: repo và worktree từ tiến trình chính, tab và các
// VI: ô theo worktree, trạng thái agent theo khung, và những gì màn hình đang hiện. Phần tab
// VI: được lưu thành phiên và có lại sau khi mở lại app.
import { create } from 'zustand';
import { chatFeed, gathered, mayWait, upsert, type ChatView } from './chat-feed';
import { agentsOf, type AgentsSettings } from '../ai/agent-settings';
import { isCustom } from '../ai/custom-agent';
import type { Pm } from '../ai/flow-saved';
import type { ActiveTheme } from '../ai/theme-format';
import { DESK } from '../ai/types';
import type {
   AgentId,
   AgentInfo,
   ChatAttachment,
   AgentStatus,
   AgentVersions,
   ChatOrder,
   ChatRecord,
   ChatState,
   OpenedContent,
   Repo,
   RepoListing,
   Tab,
   ProviderUsage,
   Settings,
   WorkspaceSession,
   PullRequestView,
   UpdateNotice,
   UpdateStatus,
} from '../ai/types';
import { api, RequestFailed, type Failure } from './api';
import type { SectionId } from './SettingsPage';
import { settleEdits, useEdits } from './edits';
import { CUT } from '../ai/turn';
import { forgetResults, needsYou, noteStatus } from './inbox';
import { heldBy } from '../ai/chat-tasks';
import { readSession } from './old-session';
import { linuxOf } from '../ai/wsl';
import { deskFor, deskOf, landing, shownAt, stillShown, tabsByDesk, workedIn } from './desk-of';
import { desksOfRepos, forOlder, leftProject, toProjectDesks } from './project-desks';
import { across, GAPS, isEmpty, leaves, readTree, TILE, type Layout, type LayoutNode, type Tiles } from './tiles';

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
type View = 'workspace' | 'settings' | 'activity' | 'automations' | 'mobile' | 'people';

type State = WorkspaceSession & {
   loaded: boolean;
   // How often the app linked to the daemon again. VI: Số lần app kết nối lại với daemon.
   link: number;
   // The link after which the terminals are new, as the daemon that had them before ended by itself.
   // VI: Lần kết nối mà từ đó terminal là cái mới, vì daemon giữ chúng trước đó đã tự kết thúc.
   lostAt?: number;
   listings: RepoListing[];
   agents: AgentInfo[];
   agentVersions: AgentVersions;
   settings?: Settings;
   usage: ProviderUsage[];
   agentStatus: Record<string, AgentStatus>;
   view: View;
   // Chat, file and diff tabs closed in this window, newest last. VI: Các tab chat, file, diff đã đóng trong cửa sổ này, mới nhất ở cuối.
   // `desk`: where it was shown, when that was not the desk of its worktree. VI: `desk`: nơi nó từng hiện, khi đó không phải bàn của worktree nó.
   closedTabs: (Tab & { desk?: string })[];
   lang: 'vi' | 'en';
   dark: boolean;
   // A screen reader is in use, which reads past what is in view (workspace.ts). VI: Đang dùng trình đọc màn hình, thứ đọc cả phần ngoài khung nhìn (workspace.ts).
   reader?: boolean;
   // The custom theme in use (DTD-1783); none means following the Flowie page. VI: Theme tự tạo đang dùng (DTD-1783); không có nghĩa là theo trang Flowie.
   theme?: ActiveTheme;
   // Whether a person can see the pane: false while it is behind the Flowie page or its window is hidden or
   // minimised (workspace.ts sends it on every load and change); unknown counts as not seen.
   // VI: Có ai thấy pane không: sai khi pane nằm sau trang Flowie hoặc cửa sổ bị ẩn hay thu nhỏ (workspace.ts gửi mỗi
   // VI: lần tải và mỗi lần đổi); chưa biết thì coi như không ai thấy.
   shown?: boolean;
   // The grid of blocks: 'tile' puts what is chosen in the tile in front, 'block' in a new one; 'file' only looks for a file.
   // VI: Lưới các khối: 'tile' đưa thứ được chọn vào ô đang ở trước, 'block' vào một ô mới; 'file' chỉ tìm file.
   // With `ask` it opens on that block's own question, such as which project. VI: Có `ask` thì mở thẳng câu hỏi của khối đó, ví dụ dự án nào.
   themes?: boolean;
   palette?: boolean | 'tile' | 'block' | 'file' | { ask: string; into?: boolean };
   // Every desk in small, over the window (Desks.tsx). VI: Mọi bàn thu nhỏ, phủ lên cửa sổ (Desks.tsx).
   overview: boolean;
   // What is open over the Dock: one of its menus, or the menu of a desk as `desk:<id>` (Dock.tsx). VI: Thứ đang mở phía trên thanh Dock: một menu của nó, hoặc menu của một bàn dạng `desk:<mã>` (Dock.tsx).
   dockOpen?: string;
   // Which tabs of each desk show and where (tile-actions.ts), kept on this computer. VI: Những tab đang hiện của mỗi bàn và vị trí của chúng (tile-actions.ts), lưu trên máy này.
   tiles: Record<string, Tiles>;
   // What is typed of a commit message, for each worktree; for this run only. VI: Nội dung commit đang gõ dở của từng worktree; chỉ giữ trong lần chạy này.
   commitDrafts: Record<string, string>;
   // The desk of each tab that shows elsewhere than at its worktree (desk-of.ts), kept with the tiles. VI: Bàn của mỗi tab hiện ở nơi khác bàn của worktree nó (desk-of.ts), lưu cùng các ô.
   shownOn: Record<string, string>;
   // The desk the worktrees of a repository share, by its id (desk-of.ts). Read from the listings, never saved. VI: Bàn mà các worktree của một repository dùng chung, theo id của nó (desk-of.ts). Đọc từ danh sách, không bao giờ lưu.
   deskOfRepo: Record<string, string>;
   // The one agent or terminal kept in a corner in place of its tile (Corner.tsx). `front`: it has the keys; `from`: its desk's tiles before and after it left. No restart keeps these two.
   // VI: Agent hoặc terminal duy nhất được giữ ở góc thay cho ô của nó (Corner.tsx). `front`: nó đang nhận phím; `from`: các ô của bàn trước và sau khi nó rời đi. Hai thứ này không được lưu qua lần mở lại.
   corner?: { id: string; top?: boolean; left?: boolean; front?: boolean; from?: { before: LayoutNode; after: LayoutNode } };
   // Typing once into several terminals: the desk it is for and the terminals that get it. Never kept after a restart, and off as soon as
   // that desk is not in sight (tile-actions.ts). VI: Gõ một lần vào nhiều terminal: bàn áp dụng và các terminal nhận chữ. Không bao giờ lưu
   // VI: qua lần mở lại, và tắt ngay khi bàn đó không còn hiện (tile-actions.ts).
   together?: { place: string; ids: string[] };
   // The tab whose find box is open; `asked` grows each time the shortcut is pressed. VI: Tab đang mở ô tìm; `asked` tăng mỗi lần bấm phím tắt.
   finding?: { tabId: string; asked: number };
   // The tab whose name is being changed in the bar of its tile (Tile.tsx). VI: Tab đang được đổi tên ngay trên thanh của ô (Tile.tsx).
   naming?: string;
   rightPanel: 'files' | 'search' | 'scm' | 'checks' | 'agents';
   fileSearch: { query: string; asked: number };
   sidebarOpen: boolean;
   // Whether the top bar has the room for the plan usage; if not, the list has it at its foot. VI: Thanh trên có đủ chỗ cho mức dùng gói không; nếu không thì nó nằm ở chân danh sách.
   usageInBar: boolean;
   rightOpen: boolean;
   // The two columns. A pinned one stands beside the tiles, and `open` is how the person left it; any other is a
   // drawer over them. `sidebarOpen` and `rightOpen` are what shows now, also when a narrow window closed a column by itself.
   // VI: Hai cột. Cột được ghim đứng cạnh các ô, và `open` là lúc rời đi người dùng để nó mở hay ẩn; cột khác là
   // VI: ngăn kéo nổi trên các ô. `sidebarOpen` và `rightOpen` là thứ đang hiện, kể cả khi cửa sổ hẹp tự đóng cột.
   columns: Record<Side, { pinned: boolean; open: boolean }>;
   // How the window looks (Layouts.tsx). VI: Cửa sổ trông thế nào (Layouts.tsx).
   layout: Layout;
   create: { open: boolean; repoId?: string; parentWorktreeId?: string; baseRef?: string };
   removing?: string;
   // The worktree whose branch is being chosen (SwitchBranch.tsx). VI: Worktree đang được chọn nhánh (SwitchBranch.tsx).
   switching?: string;
   // The worktree the right column is kept at, by desk; without one it follows the tile in front. VI: Worktree mà cột phải được ghim, theo bàn; không có thì cột theo ô đang ở trước.
   held: Record<string, string | undefined>;
   // The project whose Flowie project is being chosen (LinkProject.tsx); `added` when it was just added.
   // VI: Dự án đang được chọn dự án Flowie (LinkProject.tsx); `added` khi vừa được thêm.
   linking?: { repoId: string; added?: boolean };
   // The project whose setup for new worktrees is being given (Prepare.tsx). VI: Dự án đang được khai việc chuẩn bị worktree mới (Prepare.tsx).
   preparing?: string;
   // Worktrees merged into their project's default branch with nothing to lose and no worker running, and the
   // project whose "Clean up merged worktrees" dialog is open.
   // VI: Worktree đã merge vào nhánh mặc định của dự án, không có gì để mất và không worker nào chạy, và dự án đang mở
   // VI: hộp thoại "Dọn các worktree đã merge".
   merged: string[];
   cleaning?: string;
   // The project whose repositories or branches are shown (ProjectDialogs.tsx). VI: Dự án đang được xem các repository hoặc các nhánh (ProjectDialogs.tsx).
   project?: { id: string; show: 'repos' | 'branches' };
   // "New chat in which project?" is open (NewChat.tsx). VI: Đang mở "Chat mới ở dự án nào?" (NewChat.tsx).
   newChat?: boolean;
   // Which worktree the clean-up is at. VI: Việc dọn đang ở worktree nào.
   cleanStep?: { at: number; of: number; deleting: boolean };
   mobileOpen?: boolean;
   shortcuts?: boolean;
   section: SectionId;
   problem?: Failure;
   // The Flowie update in the top bar, and the Restart or Later question.
   // VI: Bản cập nhật Flowie ở thanh trên, và câu hỏi Khởi động lại hay Để sau.
   update: UpdateStatus;
   askRestart?: UpdateNotice;
   // The desks and the workers of a chat folded in the list, kept on this computer. VI: Các bàn, và worker của một chat, đang thu gọn trong danh sách; lưu trên máy này.
   listing: { folded: string[] };
   chatView: ChatLook;
   // What the pane last read about each worktree's pull request. VI: Những gì pane đọc gần nhất về pull request của mỗi worktree.
   pullRequests: Record<string, PullRequestView>;
};

// The chat's text size and width; kept on this computer.
// VI: Cỡ chữ và độ rộng của chat; lưu trên máy này.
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
      return { folded: Array.isArray(saved.folded) ? saved.folded.filter((one) => typeof one === 'string') : [] };
   } catch {
      return { folded: [] };
   }
}
export function toggleFolded(id: string) {
   const { folded } = useApp.getState().listing;
   const listing = { folded: folded.includes(id) ? folded.filter((one) => one !== id) : [...folded, id] };
   useApp.setState({ listing });
   try {
      localStorage.setItem(LISTING_KEY, JSON.stringify(listing));
   } catch {
      // The choice lasts until the app closes. VI: Lựa chọn giữ tới khi đóng app.
   }
}

// Its name is older than the tiles being the only layout; what people saved is under it. VI: Tên này có từ trước khi các ô là bố cục duy nhất; những gì người dùng đã lưu nằm ở đó.
const LAYOUT_KEY = 'flowie.developer';
// What was saved before each project had one desk, written once and read by nobody but a person who needs it back.
// VI: Những gì đã lưu trước khi mỗi dự án có một bàn, ghi một lần và chỉ để người cần lấy lại đọc.
export const BEFORE_PROJECTS = 'flowie.developer.before-projects';
const COLUMNS: State['columns'] = { left: { pinned: true, open: true }, right: { pinned: false, open: false } };
// `developer: false` was written by a version with another layout, which the person was using: tiles saved with it are from
// before that, so their tabs are laid out anew (old-session.ts).
// VI: `developer: false` do một bản còn bố cục khác ghi, và người dùng đang dùng bố cục đó: ô lưu kèm là từ trước nữa, nên tab của
// VI: họ được xếp lại (old-session.ts).
function readLayout(): Pick<State, 'tiles' | 'shownOn' | 'columns' | 'corner' | 'layout'> & { marked: boolean } {
   try {
      const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as Partial<State> & { developer?: boolean; away?: Record<string, string> };
      const tiles = Object.entries(saved.developer === false ? {} : (saved.tiles ?? {})).flatMap(([id, one]): [string, Tiles][] => {
         const root = readTree(one?.root);
         return root ? [[id, { ...one, root, active: leaves(root).includes(one.active) ? one.active : leaves(root)[0]! }]] : [];
      });
      const column = (side: Side) => {
         const { pinned, open } = { ...COLUMNS[side], ...saved.columns?.[side] };
         return { pinned: pinned === true, open: open === true };
      };
      const { id, top, left } = saved.corner ?? {};
      const shownOn = Object.fromEntries(Object.entries(saved.away ?? saved.shownOn ?? {}).filter(([, desk]) => typeof desk === 'string'));
      return { marked: !!saved.away, tiles: Object.fromEntries(tiles), shownOn, columns: { left: column('left'), right: column('right') }, layout: saved.layout && Object.hasOwn(GAPS, saved.layout) ? saved.layout : 'loose', ...(typeof id === 'string' && { corner: { id, top: top === true, left: left === true } }) };
   } catch {
      return { marked: false, tiles: {}, shownOn: {}, columns: COLUMNS, layout: 'loose' };
   }
}
// `shownOn` is written so that a version with a desk for each worktree shows the same desks, and `away` as this version keeps it. The older
// one drops `away` when it saves, which tells that it was here. Until the session is read neither can be made, so both stay as they were.
// VI: `shownOn` được ghi sao cho bản còn mỗi worktree một bàn vẫn hiện đúng các bàn đó, còn `away` là dạng bản này giữ. Bản cũ bỏ `away` khi
// VI: lưu, nhờ vậy biết nó đã chạy. Chưa đọc xong phiên thì chưa tạo được cả hai, nên cả hai giữ nguyên như cũ.
export function saveLayout(state: Pick<State, 'tiles' | 'shownOn' | 'columns' | 'corner' | 'layout' | 'loaded' | 'tabsByWorktree' | 'deskOfRepo'>) {
   const { tiles, shownOn, columns, corner, layout } = state;
   try {
      const text = JSON.stringify({ tiles, shownOn: state.loaded ? forOlder(state) : shownOn, ...(marked && { away: shownOn }), columns, layout, corner: corner && { ...corner, front: undefined, from: undefined } });
      // A tab's new title changes nothing here, and terminals change theirs all the time. VI: Tiêu đề mới của tab không đổi gì ở đây, mà terminal thì đổi tiêu đề liên tục.
      if (localStorage.getItem(LAYOUT_KEY) !== text) localStorage.setItem(LAYOUT_KEY, text);
   } catch {
      // It lasts until the app closes. VI: Giữ tới khi đóng app.
   }
}
// `marked`: whether `shownOn` holds only what this version puts there (project-desks.ts). VI: `marked`: `shownOn` có phải chỉ gồm những gì bản này đặt vào không (project-desks.ts).
let { marked, ...keptLayout } = readLayout();

// The state with one desk for each project. What was there before is kept once, before anything of it changes.
// VI: Trạng thái với mỗi dự án một bàn. Những gì có trước đó được giữ lại một lần, trước khi bất cứ phần nào đổi.
type Desks = Pick<State, 'tabsByWorktree' | 'shownOn' | 'tiles' | 'activeTabByWorktree' | 'activeWorktreeId' | 'deskOfRepo'>;
function joinDesks(now: Desks, was: Record<string, string> = {}): Desks {
   const { tabsByWorktree, shownOn, tiles, activeTabByWorktree, activeWorktreeId, deskOfRepo } = leftProject(now, was);
   const before = localStorage.getItem(BEFORE_PROJECTS);
   const { changed, ...joined } = toProjectDesks({ tabsByWorktree, shownOn, tiles, activeTabByWorktree, activeWorktreeId, deskOfRepo }, { again: before !== null, marked });
   if (changed && before === null) {
      try {
         localStorage.setItem(BEFORE_PROJECTS, JSON.stringify({ at: Date.now(), tiles, shownOn, activeTabByWorktree, activeWorktreeId }));
      } catch {
         // No room for a copy is no reason to stay without a desk. VI: Không đủ chỗ cho bản sao thì cũng không vì thế mà không có bàn.
      }
   }
   marked ||= Object.keys(deskOfRepo).length > 0;
   return joined;
}

export const useApp = create<State>(() => ({
   activeWorktreeId: null,
   deskOfRepo: {},
   commitDrafts: {},
   tabsByWorktree: {},
   activeTabByWorktree: {},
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
   section: 'general',
   closedTabs: [],
   pullRequests: {},
   update: {},
   listing: readListing(),
   ...keptLayout,
   overview: false,
   chatView: readChatView(),
   lang: 'vi',
   dark: matchMedia('(prefers-color-scheme: dark)').matches,
   sidebarOpen: keptLayout.columns.left.pinned && keptLayout.columns.left.open,
   rightOpen: keptLayout.columns.right.pinned && keptLayout.columns.right.open,
   usageInBar: true,
   rightPanel: 'scm',
   held: {},
   fileSearch: { query: '', asked: 0 },
   create: { open: false },
}));

const set = useApp.setState;
const get = useApp.getState;

// Ctrl+L and the button of the top bar. VI: Ctrl+L và nút trên thanh trên.
export function toggleRight() {
   const { view, loaded } = get();
   // A page has none, and must not leave one open for the next desk. VI: Trang không có cột này, và không được để nó mở sẵn cho bàn kế tiếp.
   // Until the session is read no worktree is known, which is not the shared desk. VI: Phiên chưa đọc xong thì chưa biết worktree nào, đó không phải là Bàn chung.
   if (view !== 'workspace' || !loaded) return;
   if (rightShows(get())) showColumn('right', false);
   else if (lookOf(get()) !== DESK) showColumn('right', true);
   else openHistory();
}
// The right column is about one worktree; the shared desk, which has none, shows only the history of sessions there.
// VI: Cột phải nói về một worktree; Bàn chung không có worktree nên ở đó chỉ hiện lịch sử phiên.
export const rightShows = (state: State) => state.rightOpen && (state.rightPanel === 'agents' || lookOf(state) !== DESK);
// The sessions agents had on this computer, from any page. VI: Các phiên agent từng có trên máy này, mở được từ mọi trang.
export function openHistory() {
   set({ view: 'workspace', rightPanel: 'agents' });
   showColumn('right', true);
}

// Under SLIM the middle takes the whole width and every column is a drawer over it. VI: Dưới SLIM vùng giữa chiếm trọn bề rộng và mọi cột là ngăn kéo nổi trên nó.
export const SLIM = 760;
// The list and the right column, and the least width of the tiles: less than TWO shows only the one in front.
// VI: Danh sách và cột phải, và bề rộng tối thiểu của các ô: dưới TWO thì chỉ hiện ô ở trước.
export const LIST = 268;
// With two lines for each session. VI: Khi mỗi phiên có hai dòng.
const WIDE_LIST = 306;
export const listWidth = ({ layout }: Pick<State, 'layout'>) => (layout === 'side' ? WIDE_LIST : LIST);
export const RIGHT = 340;
export const MIDDLE = 420;
export const TWO = 740;
// The Dock leaves the tiles 8 px more of the window than the loose look does, so there the same window counts as too narrow for two.
// VI: Kiểu Dock chừa cho các ô nhiều hơn kiểu ô rời 8 px, nên ở đó cùng một cửa sổ mới được tính là quá hẹp cho hai ô.
export const twoIn = ({ layout }: Pick<State, 'layout'>) => (layout === 'dock' ? TWO + 8 : TWO);
// What the tiles need beside a column. It follows the widest desk, not the one in sight, so going from desk to desk never
// makes a column come and go. VI: Bề rộng các ô cần khi đứng cạnh một cột. Tính theo bàn rộng nhất, không theo bàn đang xem, nên
// VI: đi từ bàn này sang bàn khác không làm cột lúc hiện lúc ẩn.
const tilesNeed = ({ tiles }: Pick<State, 'tiles'>) => {
   const most = Math.max(1, ...Object.values(tiles).map(({ root }) => across(root)));
   return most > 1 ? Math.max(TWO, most * TILE) : MIDDLE;
};
type Columns = Pick<State, 'columns' | 'tiles' | 'layout'>;
// Too little would be left for the tiles beside the list, or beside the right column too.
// VI: Sẽ còn quá ít chỗ cho các ô khi đứng cạnh danh sách, hoặc cạnh cả cột phải.
export const leftCramped = (state: Columns, width = innerWidth) => width < SLIM || width - listWidth(state) - 10 < tilesNeed(state);
export const leftFloats = (state: Columns, width = innerWidth) => leftCramped(state, width) || !state.columns.left.pinned;
export const rightCramped = (state: Columns & Pick<State, 'sidebarOpen'>, width = innerWidth) =>
   width - (state.sidebarOpen && !leftFloats(state, width) ? listWidth(state) : 0) - RIGHT < tilesNeed(state);

// The person opens or closes a column. A pinned one is found the same way after a restart; in a window too narrow for it this
// says nothing about how it should be.
// VI: Người dùng mở hay đóng một cột. Cột được ghim thì sau khi mở lại app vẫn như vậy; trong cửa sổ quá hẹp cho nó thì điều này
// VI: không nói gì về ý muốn của họ.
export function showColumn(side: Side, open: boolean) {
   const { columns } = get();
   clearTimeout(closing);
   set(side === 'left' ? { sidebarOpen: open } : { rightOpen: open });
   if (columns[side].pinned && !(side === 'left' ? leftCramped : rightCramped)(get())) set({ columns: { ...columns, [side]: { pinned: true, open } } });
}
// The sessions at the side are of use beside the tiles, so choosing that look opens and pins the list, where there is room for it.
// VI: Các phiên ở bên cạnh chỉ có ích khi đứng cạnh các ô, nên chọn kiểu đó thì danh sách mở và được ghim, nếu đủ chỗ.
export const chooseLayout = (layout: Layout) =>
   set((state) => {
      const next = { layout, columns: layout === 'side' ? { ...state.columns, left: { pinned: true, open: true } } : state.columns };
      return { ...next, sidebarOpen: state.sidebarOpen || (layout === 'side' && !leftCramped({ ...state, ...next })) };
   });
export const togglePin = (side: Side) => set(({ columns }) => ({ columns: { ...columns, [side]: { pinned: !columns[side].pinned, open: true } } }));
// A drawer has done its work once something in it is picked; a pinned list stays. `soon` leaves time for the second press of a
// double click, which renames a tab and keeps it open (`keepDrawer`).
// VI: Ngăn kéo xong việc khi đã chọn một thứ trong đó; danh sách được ghim thì ở lại. `soon` chừa thời gian cho cú bấm thứ hai của
// VI: bấm đúp, cú đó đổi tên tab và giữ ngăn kéo mở (`keepDrawer`).
let closing: ReturnType<typeof setTimeout> | undefined;
export const keepDrawer = () => clearTimeout(closing);
// The keys leave the list as soon as something in it is picked, and go to what was picked: the message box of a chat, or a
// terminal. Any other tile takes none, so nothing typed can reach the chat that was in front before. A tile of another desk
// may still have to be drawn, so its box is looked for during a second, unless something else takes the keys first.
// VI: Bàn phím rời danh sách ngay khi chọn một thứ trong đó, và sang thứ vừa chọn: ô nhắn của chat, hoặc terminal. Ô loại
// VI: khác thì không nhận phím, nên chữ gõ ra không thể rơi vào chat ở trước lúc nãy. Ô của bàn khác có thể còn phải vẽ, nên tìm ô
// VI: nhập của nó trong một giây, trừ khi thứ khác nhận bàn phím trước.
function keysToPicked() {
   const had = document.activeElement as HTMLElement | null;
   if (had?.closest('[data-desk-list]')) keysToFront(had);
}
export function keysToFront(had: HTMLElement) {
   had.blur();
   const last = performance.now() + 1000;
   const look = () => {
      if (document.activeElement !== document.body) return;
      const front = get().tiles[placeOf(get())!]?.active;
      const box = [...document.querySelectorAll<HTMLElement>(`[data-tile="${front}"] :is(.composer textarea, .xterm-helper-textarea)`)].find((one) => one.checkVisibility());
      box?.focus({ preventScroll: true });
      // One not drawn yet does not take them, so it is asked again. VI: Ô chưa vẽ xong thì chưa nhận, nên hỏi lại.
      if (document.activeElement === document.body && performance.now() < last) requestAnimationFrame(look);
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

// The desk in sight, otherwise the one that belongs to no project. A desk, not a place to work: what is opened works where `workOf` says.
// VI: Bàn đang xem, không thì bàn không thuộc dự án nào. Đây là bàn, không phải nơi làm việc: thứ được mở thì làm việc ở nơi `workOf` trả lời.
export const placeOf = ({ activeWorktreeId }: Pick<State, 'activeWorktreeId'>) => activeWorktreeId ?? DESK;

// Whether a tile in sight shows a tab. VI: Có ô nào đang thấy hiện một tab hay không.
export function inSight(state: Pick<State, 'view' | 'activeWorktreeId' | 'tiles'>, tabId: string) {
   const tiles = state.view === 'workspace' ? state.tiles[placeOf(state)] : undefined;
   return !!tiles && (tiles.zoom ? tiles.active === tabId : leaves(tiles.root).includes(tabId));
}
// The tab the corner shows now: the one kept there, unless a tile in sight has it. VI: Tab mà góc đang hiện: tab được giữ ở đó, trừ khi một ô đang thấy đã có nó.
export function cornered(state: State) {
   const { corner } = state;
   const tab = corner && Object.values(state.tabsByWorktree).flat().find(({ id }) => id === corner.id);
   return tab && !inSight(state, tab.id) ? tab : undefined;
}

// The tab of the tile in front; none on a page such as Settings, or in an empty tile. VI: Tab của ô đang ở trước; không có khi đang ở trang như Settings, hoặc ở ô trống.
export function frontTab(state = get()) {
   const place = placeOf(state);
   return state.view === 'workspace' ? tabsByDesk(state)[place]?.find(({ id }) => id === state.tiles[place]?.active) : undefined;
}

// Search in files, in the right column, with `query` or what was searched last. VI: Tìm trong file, ở cột phải, với `query` hoặc chữ đã tìm lần trước.
// The worktree the right column, the search and the keys for Git, a change or a terminal are about: that of the tile in front, which on
// a desk with a worker of another worktree may not be the desk's own (DTD-2195).
// VI: Worktree mà cột phải, việc tìm trong file và các phím mở Git, thay đổi hay terminal nói tới: worktree của ô đang ở trước, có thể
// VI: không phải của bàn khi bàn đang hiện worker của worktree khác (DTD-2195).
export const workOf = (state: State) => frontTab(state)?.worktreeId ?? placeOf(state);
// The one the right column shows: where it is kept, else that of the tile in front. VI: Worktree mà cột phải hiện: nơi nó được ghim, không thì của ô đang ở trước.
export const lookOf = (state: State) => state.held[placeOf(state)] ?? workOf(state);

// What a worktree is called and its branch, to say which one is meant; its project too when that is not the one of the desk in sight.
// VI: Tên của một worktree và nhánh của nó, để nói rõ đang nhắc tới worktree nào; kèm dự án khi đó không phải dự án của bàn đang xem.
export function whereOf(worktreeId: string) {
   const worktree = worktreeById(worktreeId);
   if (!worktree) return undefined;
   const name = worktree.displayName || worktree.name;
   const project = worktree.repoId === worktreeById(placeOf(get()))?.repoId ? undefined : get().listings.find(({ repo }) => repo.id === worktree.repoId)?.repo.displayName;
   // The main worktree is named after its project. VI: Worktree chính mang chính tên dự án.
   return { name: project && project !== name ? `${project} · ${name}` : name, branch: worktree.branch || worktree.head?.slice(0, 8) };
}
export const confirmIn = (worktreeId: string, question: string) => {
   const where = whereOf(worktreeId);
   return confirm(where ? `${question}\n\n${where.name} · ${where.branch}` : question);
};

export function searchInFiles(query?: string) {
   const { view, fileSearch } = get();
   if (view !== 'workspace' || lookOf(get()) === DESK) return;
   set({ rightOpen: true, rightPanel: 'search', fileSearch: { query: query ?? fileSearch.query, asked: fileSearch.asked + 1 } });
}

// Opens the find box of the tab in front, or gives it the keys again. VI: Mở ô tìm của tab đang ở trước, hoặc đưa bàn phím về lại đó.
export function findInTab() {
   const tab = frontTab();
   if (tab) set(({ finding }) => ({ finding: { tabId: tab.id, asked: (finding?.asked ?? 0) + 1 } }));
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
      const branches = new Map(get().listings.flatMap(({ worktrees }) => worktrees.map(({ id, branch }) => [id, branch])));
      const deskOfRepo = desksOfRepos(listings.map(({ repo }) => repo));
      // The same object while nothing changed, so nobody draws again. VI: Vẫn là object cũ khi không có gì đổi, để không nơi nào phải vẽ lại.
      set((state) => (JSON.stringify(deskOfRepo) === JSON.stringify(state.deskOfRepo) ? { listings } : { listings, ...(state.loaded ? joinDesks({ ...state, deskOfRepo }, state.deskOfRepo) : { deskOfRepo }) }));
      // On another branch the pull request and the merged mark are another's. VI: Sang nhánh khác thì pull request và dấu đã merge là của nhánh khác.
      const moved = listings.flatMap(({ worktrees }) => worktrees).filter(({ id, branch }) => branches.has(id) && branches.get(id) !== branch);
      for (const { id } of moved) {
         set(({ pullRequests: { [id]: _old, ...pullRequests }, merged }) => ({ pullRequests, merged: merged.filter((one) => one !== id) }));
         void loadPullRequest(id).catch(() => {});
      }
      if (moved.length) void checkMerged();
      const known = new Set([...listings.flatMap(({ worktrees }) => worktrees.map(({ id }) => id)), ...Object.values(deskOfRepo)]);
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
   if (session) {
      const kept = get().tiles;
      const read = readSession(session, kept);
      const { shownOn, deskOfRepo } = get();
      const isDesk = (id: string) => id === DESK || !!worktreeById(id) || !!read.tabsByWorktree[id]?.length || Object.values(deskOfRepo).includes(id);
      set({ ...read, ...joinDesks({ ...read, shownOn: stillShown({ ...read, shownOn }, isDesk), deskOfRepo }) });
      // Someone who had no tiles until now is told once where the tabs went: the session is saved without its groups from here on.
      // VI: Người trước giờ chưa có ô nào thì được báo một lần các tab đã đi đâu: từ đây phiên được lưu không còn nhóm.
      if (!Object.keys(kept).length && Object.keys(read.tiles).length) {
         showFailure({
            vi: 'Các tab của bạn giờ là các ô trên cùng một màn hình; tab nào không đủ chỗ thì nằm trong khay ở đáy.',
            en: 'Your tabs are now tiles on one screen; any that did not fit are on the shelf at the bottom.',
         });
      }
   }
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
   // Sent whenever the tab part changes; the main process writes it a little
   // later, and at once on quit.
   // VI: Gửi mỗi khi phần tab đổi; tiến trình chính ghi xuống chậm một chút, và
   // VI: ghi ngay khi thoát.
   const keys = [
      'activeWorktreeId',
      'tabsByWorktree',
      'activeTabByWorktree',
      'pendingStartupByTabId',
      'ptyIdByTabId',
   ] as const;
   const send = () => {
      // As it is now: a listener called before this one may have changed it further. VI: Đúng như lúc này: listener được gọi trước có thể đã đổi thêm.
      const now = get();
      const tabs = tabsByDesk(now);
      const desks = Object.fromEntries([...new Set([...Object.keys(tabs), ...Object.keys(now.tiles)])].map((id) => [id, { tiles: now.tiles[id] ? leaves(now.tiles[id].root).filter((one) => !isEmpty(one)) : [], front: now.tiles[id]?.active ?? '', tabs: (tabs[id] ?? []).map((tab) => tab.id) }]));
      api.session.set({ ...(Object.fromEntries(keys.map((key) => [key, now[key]])) as WorkspaceSession), desks });
   };
   useApp.subscribe((state, before) => {
      if (state.tiles !== before.tiles || tabsByDesk(state) !== tabsByDesk(before) || keys.some((key) => state[key] !== before[key])) send();
   });
   // What was read may have been put in order above, and one of an older version has no desks yet. A session that could not be read is not
   // written over. VI: Những gì đọc được có thể vừa được sắp lại ở trên, và phiên do bản cũ lưu chưa có `desks`. Phiên không đọc được thì không ghi đè.
   if (session) send();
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
export const NOTICE_DEFAULTS = { needs: true, done: true, failed: true, people: true, quietFrom: '', quietTo: '' };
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
// Settings as main has them now. VI: Cài đặt như main đang giữ lúc này.
export const loadSettings = () => api.settings.get().then((settings) => set({ settings }), showProblem);

// The Flowie project a folder's project is, while the server it was linked on is the connected one.
// VI: Dự án Flowie của dự án trên máy, khi server lúc liên kết đúng là server đang kết nối.
export const linkOf = (repo: Repo, connection = get().settings?.flowie) => (repo.flowie && repo.flowie.address === connection?.address ? repo.flowie : undefined);

// Adds the folder the person picks, or `folder`, as a project; with Flowie connected it asks which Flowie project that is.
// VI: Thêm thư mục người dùng chọn, hoặc `folder`, làm dự án; khi đã kết nối Flowie thì hỏi đó là dự án Flowie nào.
export async function addRepo(folder?: string, forFlow?: boolean) {
   const repo = folder ? await api.repos.add(folder, forFlow) : await api.repos.pick(forFlow);
   if (!repo) return undefined;
   await refresh();
   if (get().settings?.flowie && !linkOf(repo)) set({ linking: { repoId: repo.id, added: true } });
   return repo;
}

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
export async function openAgent(worktreeId: string, options: { agent: AgentId; prompt?: string }, way = opensIn(options.agent)) {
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

// The PM of a project that chose none: the person's usual agent, with the access set for it. VI: PM của dự án chưa chọn: agent quen dùng của người dùng, với quyền đã đặt cho nó.
export function usualPm(): Pm {
   const own = preferredAgent();
   const agent = own && !isCustom(own) ? own : 'claude';
   const { permission, each } = agentSettings();
   const mode = each[agent]?.permission ?? permission;
   return { agent, permission: mode === 'plan' || (mode === 'auto' && agent !== 'claude') ? 'default' : mode };
}

// Goes to the desk of a worktree; a desk's own id leads to that desk. VI: Tới bàn của một worktree; đưa chính mã bàn thì tới bàn đó.
export const selectWorktree = (worktreeId: string | null) => set((state) => ({ activeWorktreeId: !worktreeId || worktreeId === DESK ? null : deskFor(state, worktreeId), view: 'workspace' }));

// The state with one more tab, in front of its desk. `behind`: what is in front stays there, and the tab waits on the shelf; it is for tabs the
// person at this window did not open, which must not take the keys from what they type in. An empty tile in front is still filled.
// VI: Trạng thái thêm một tab, đứng trước bàn của nó. `behind`: thứ đang ở trước ở nguyên đó, còn tab chờ trong khay; dành cho tab mà
// VI: người ngồi trước cửa sổ này không tự mở, không được giành bàn phím khỏi chỗ họ đang gõ. Ô trống ở trước thì vẫn được điền.
const withTab = (state: State, tab: Tab, behind = false, desk = landing(state, tab.worktreeId)) => ({
   tabsByWorktree: { ...state.tabsByWorktree, [tab.worktreeId]: [...(state.tabsByWorktree[tab.worktreeId] ?? []), tab] },
   ...(desk !== deskFor(state, tab.worktreeId) && { shownOn: { ...state.shownOn, [tab.id]: desk } }),
   activeTabByWorktree: { ...state.activeTabByWorktree, [desk]: (behind && state.activeTabByWorktree[desk]) || tab.id },
});

// A terminal tab, with an agent started in it when one is asked for.
// VI: Một tab terminal, mở agent trong đó khi được yêu cầu.
export async function newTab(
   worktreeId: string,
   {
      agent,
      prompt,
      command: given,
      folder,
      id = uid(),
      ptyId,
      behind,
   }: { agent?: AgentId; prompt?: string; command?: string; folder?: string; id?: string; ptyId?: string; behind?: boolean } = {}
) {
   // A given command, such as a chat's fork, is typed as it is. VI: Lệnh được đưa sẵn, như fork của chat, gõ nguyên văn.
   const command = given ?? (agent ? await api.agents.startupCommand(agent, prompt) : undefined);
   const tab: Tab = {
      id,
      worktreeId,
      contentType: 'terminal',
      label: agent ? AGENT_NAMES[agent] : 'Terminal',
      customLabel: null,
      launchAgent: agent,
      createdAt: Date.now(),
   };
   set((state) => ({
      ...withTab(state, tab, behind),
      // Set with the tab, so its pane joins this shell instead of starting another. VI: Đặt cùng tab, để pane nối vào shell này thay vì mở shell khác.
      ptyIdByTabId: ptyId ? { ...state.ptyIdByTabId, [tab.id]: ptyId } : state.ptyIdByTabId,
      pendingStartupByTabId: command ? { ...state.pendingStartupByTabId, [tab.id]: { command, folder, launchAgent: agent } } : state.pendingStartupByTabId,
   }));
   return tab;
}

// Words a new chat opens with in its box, not sent, by chat. VI: Chữ điền sẵn trong ô nhập của chat mới, chưa gửi, theo chat.
export const drafts = new Map<string, string>();
export const draftFiles = new Map<string, File[]>();
// Chats whose message box holds files or notes, attached and not sent. VI: Các chat mà ô nhắn đang giữ file hoặc ghi chú, đã đính kèm mà chưa gửi.
export const withFiles = new Set<string>();
// The message box of each open chat, which takes words added to what is typed there.
// VI: Ô nhập của mỗi chat đang mở, nhận thêm chữ vào phần đang gõ.
// `kept`: files this chat has already, as those of a message taken back from the queue. VI: `kept`: file chat này đã có sẵn, như của tin lấy lại từ hàng đợi.
// `instead`: the words these take the place of, when they are still there. VI: `instead`: phần chữ được thay bằng chữ này, nếu nó còn ở đó.
export const boxes = new Map<string, (text: string, files?: File[], kept?: ChatAttachment[], instead?: string) => void>();
export const joined = (typed: string, added: string, instead?: string) =>
   instead && typed.includes(instead) ? typed.replace(instead, () => added) : !typed.trim() ? added || typed : added ? `${typed.trimEnd()}\n\n${added}` : typed;
export function addToBox(chatId: string, text: string, files?: File[], instead?: string) {
   const box = boxes.get(chatId);
   if (box) return box(text, files, undefined, instead);
   if (files) draftFiles.set(chatId, [...(draftFiles.get(chatId) ?? []), ...files]);
   drafts.set(chatId, joined(drafts.get(chatId) ?? '', text, instead));
}

// Puts words in the box of the worktree's chat: the one in the tile in front, or in another, otherwise the newest, otherwise a new one.
// VI: Đưa chữ vào ô nhập của chat trong worktree: chat ở ô đang ở trước, hoặc ở ô khác, không thì chat mới nhất, không có thì mở chat mới.
export function chatFor(worktreeId: string) {
   const { tabsByWorktree, tiles: { [landing(get(), worktreeId)]: tiles } } = get();
   const chats = (tabsByWorktree[worktreeId] ?? []).filter(({ chatId }) => chatId);
   const inSight = tiles ? leaves(tiles.root) : [];
   return chats.find(({ id }) => id === tiles?.active) ?? chats.findLast(({ id }) => inSight.includes(id)) ?? chats.at(-1);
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
   activateTab(worktreeId, chat.id);
   addToBox(chat.chatId!, text, files);
}

// A native chat tab. The first request waits as the tab's pending
// startup until the chat has opened, so a restart in between does not lose it.
// VI: Tab chat native. Yêu cầu đầu tiên nằm trong pending startup của tab
// VI: cho tới khi chat mở xong, nên mở lại app giữa chừng cũng không mất.
export function newChatTab(
   worktreeId: string,
   {
      agent = 'claude',
      prompt,
      chatId = crypto.randomUUID(),
      label,
      draft,
      automation,
      behind,
   }: { agent?: AgentId; prompt?: string; chatId?: string; label?: string; draft?: string; automation?: string; behind?: boolean } = {}
) {
   const tab: Tab = {
      id: uid(),
      worktreeId,
      contentType: 'agent-session',
      label: AGENT_NAMES[agent],
      customLabel: label ?? null,
      launchAgent: agent,
      chatId,
      automation,
      createdAt: Date.now(),
   };
   if (draft) drafts.set(chatId, draft);
   set((state) => ({
      ...withTab(state, tab, behind),
      pendingStartupByTabId: prompt?.trim() ? { ...state.pendingStartupByTabId, [tab.id]: { command: prompt, launchAgent: agent } } : state.pendingStartupByTabId,
   }));
   return tab;
}

export function clearPendingStartup(tabId: string) {
   set((state) => {
      const { [tabId]: _done, ...pendingStartupByTabId } = state.pendingStartupByTabId;
      return { pendingStartupByTabId };
   });
}

// The runs of automations this window has shown, by chat, so one whose tab was closed does not come back. Only the newest are kept.
// VI: Các lần chạy của automation mà cửa sổ này đã hiện, theo chat, để lần đã đóng tab không quay lại. Chỉ giữ các lần mới nhất.
const MET = 'flowie.ai.runs';
export const metRuns = new Set<string>();
try {
   for (const chatId of JSON.parse(localStorage.getItem(MET) ?? '[]') as string[]) metRuns.add(chatId);
} catch {
   // Nothing readable was kept. VI: Không giữ được gì đọc được.
}
export function meetRun(...chatIds: string[]) {
   const fresh = chatIds.filter((chatId) => !metRuns.has(chatId));
   if (!fresh.length) return;
   for (const chatId of fresh) metRuns.add(chatId);
   try {
      localStorage.setItem(MET, JSON.stringify([...metRuns].slice(-5000)));
   } catch {
      // Storage full or blocked: known until the window closes. VI: Bộ nhớ đầy hay bị chặn: vẫn biết tới khi đóng cửa sổ.
   }
}

const MOST_CLOSED = 20;

// Brings a tab to the front of the desk it shows at, named by that desk or by its worktree; the tiles follow (tile-actions.ts).
// VI: Đưa một tab lên trước ở bàn đang hiện nó, gọi theo bàn đó hoặc theo worktree của nó; các ô thay đổi theo (tile-actions.ts).
export const activateTab = (place: string, tabId: string) =>
   set((state) => {
      const tab = [...(tabsByDesk(state)[place] ?? []), ...(state.tabsByWorktree[place] ?? [])].find(({ id }) => id === tabId);
      return tab ? { activeTabByWorktree: { ...state.activeTabByWorktree, [deskOf(state, tab)]: tabId } } : {};
   });

// `byPerson` is false when the app closes a tab itself, which "Reopen closed tab" then leaves out.
// VI: `byPerson` là false khi chính app đóng tab; "Mở lại tab vừa đóng" khi đó bỏ qua tab này.
export function closeTab(tab: Tab, byPerson = true) {
   if (useEdits.getState()[tab.id]) return void settleEdits([tab.id]).then((settled) => settled && closeTab(tab, byPerson));
   // A closed terminal has ended, so there is nothing to bring back. VI: Terminal đã đóng là đã kết thúc nên không có gì để mở lại.
   if (byPerson && tab.contentType !== 'terminal') {
      const desk = deskOf(get(), tab);
      set(({ closedTabs }) => ({ closedTabs: [...closedTabs, desk === deskFor(get(), tab.worktreeId) ? tab : { ...tab, desk }].slice(-MOST_CLOSED) }));
   }
   forgetResults(({ tabId, run }) => tabId === tab.id && !run);
   // A run whose tab was closed does not come back. VI: Lần chạy đã đóng tab thì không quay lại.
   if (tab.automation && tab.chatId) meetRun(tab.chatId);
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
      const left = (state.tabsByWorktree[tab.worktreeId] ?? []).filter(({ id }) => id !== tab.id);
      const { [tab.id]: _pty, ...ptyIdByTabId } = state.ptyIdByTabId;
      const { [tab.id]: _desk, ...shownOn } = state.shownOn;
      const desk = deskOf(state, tab);
      const { [tab.id]: _pending, ...pendingStartupByTabId } = state.pendingStartupByTabId;
      const agentStatus = Object.fromEntries(
         Object.entries(state.agentStatus).filter(([, entry]) => entry.tabId !== tab.id)
      );
      return {
         tabsByWorktree: { ...state.tabsByWorktree, [tab.worktreeId]: left },
         shownOn,
         // The tiles say what comes to the front of a desk. VI: Các ô quyết định thứ lên trước ở một bàn.
         activeTabByWorktree:
            state.activeTabByWorktree[desk] === tab.id
               ? { ...state.activeTabByWorktree, [desk]: null }
               : state.activeTabByWorktree,
         ptyIdByTabId,
         pendingStartupByTabId,
         agentStatus,
      };
   });
}

// The newest closed tab comes back: a chat with its conversation, a file or diff as it is now.
// VI: Tab đóng gần nhất mở lại: chat kèm cuộc trò chuyện, file hoặc diff theo nội dung hiện tại.
export function reopenTab() {
   const isDesk = (id: string) => id === DESK || !!worktreeById(id);
   const closed = get().closedTabs.findLast(({ worktreeId }) => isDesk(worktreeId));
   if (!closed) return;
   const { desk, ...tab } = closed;
   const { worktreeId } = tab;
   set(({ closedTabs }) => ({ closedTabs: closedTabs.filter((one) => one !== closed) }));
   // It may be open again already, from the history or the Explorer. VI: Có thể nó đã được mở lại từ lịch sử hoặc Explorer.
   const open = (get().tabsByWorktree[worktreeId] ?? []).find(
      (one) => one.chatId === tab.chatId && sameContent(one, tab)
   );
   const place = open ? deskOf(get(), open) : desk && isDesk(desk) ? desk : deskFor(get(), worktreeId);
   selectWorktree(place);
   if (open) return activateTab(worktreeId, open.id);
   set((state) => withTab(state, tab, false, place));
}

// The tab goes on in another worktree, in front there; nothing in it starts again. VI: Tab chạy tiếp ở worktree khác, đứng trước ở đó; không gì trong nó khởi động lại.
export function moveTab(tab: Tab, worktreeId: string) {
   set((state) => {
      const tabsByWorktree = { ...state.tabsByWorktree, [tab.worktreeId]: (state.tabsByWorktree[tab.worktreeId] ?? []).filter(({ id }) => id !== tab.id) };
      const { [tab.id]: _desk, ...shownOn } = state.shownOn;
      return { shownOn, ...withTab({ ...state, tabsByWorktree, shownOn, activeTabByWorktree: { ...state.activeTabByWorktree, [deskOf(state, tab)]: null } }, { ...tab, worktreeId }, false, deskFor(state, worktreeId)) };
   });
   selectWorktree(worktreeId);
}

// The tab works in another worktree from now on and stays where it shows (desk-of.ts). VI: Từ giờ tab làm việc ở worktree khác và vẫn hiện ở chỗ cũ (desk-of.ts).
export const workIn = (tabId: string, worktreeId: string) => set((state) => workedIn(state, tabId, worktreeId));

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
      const tabs = state.tabsByWorktree[entry.worktreeId] ?? [];
      const tab = tabs.find(({ id, contentType }) => id === entry.tabId && contentType === 'terminal');
      const task = tab && heldBy(tab.task, { ...entry, stateStartedAt });
      return {
         ...(tab && task !== tab.task && { tabsByWorktree: { ...state.tabsByWorktree, [entry.worktreeId]: tabs.map((one) => (one === tab ? { ...tab, task } : one)) } }),
         agentStatus: { ...state.agentStatus, [entry.paneKey]: { ...entry, stateStartedAt } },
      };
   });
}

// A removed worktree's tabs and layout go, but not its chats: what was said there can still be read, and only the person closes it.
// VI: Bỏ các tab và bố cục của worktree đã xoá, trừ các chat: những gì đã nói ở đó vẫn đọc được, và chỉ người dùng mới đóng chúng.
export function forgetWorktree(worktreeId: string) {
   forgetResults((result) => result.worktreeId === worktreeId);
   const chats = useChats.getState();
   set((state) => {
      const without = <T>(record: Record<string, T>) => {
         const { [worktreeId]: _gone, ...rest } = record;
         return rest;
      };
      // Settings › Agents may have them deleted with their worktree. VI: Settings › Agent có thể cho xoá chúng cùng worktree.
      const said = (agentSettings().deleteChats ? [] : (state.tabsByWorktree[worktreeId] ?? [])).filter(({ chatId }) => chatId && (!chats[chatId] || chats[chatId].partial || chats[chatId].records.length));
      const tabsByWorktree = { ...without(state.tabsByWorktree), ...(said.length && { [worktreeId]: said }) };
      return {
         tabsByWorktree,
         activeTabByWorktree: without(state.activeTabByWorktree),
         tiles: without(state.tiles),
         commitDrafts: without(state.commitDrafts),
         // Tabs of other worktrees that were shown there go back to their own. VI: Tab của worktree khác từng hiện ở đó trở về bàn của mình.
         shownOn: stillShown({ tabsByWorktree, shownOn: state.shownOn }, (id) => id !== worktreeId),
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

// What an agent's state says of itself is English and shown as it is, except how a session that ended cut a turn off.
// VI: Dòng chữ kèm trạng thái của agent là tiếng Anh và hiện nguyên văn, trừ câu nói lượt bị ngắt do phiên kết thúc.
export const detailIn = (words: ReturnType<typeof useSay>, detail?: string) => (detail === CUT.en ? words(CUT) : detail);

// The tabs named after what they are. VI: Các tab mang tên theo chính loại của chúng.
const NAMES: Record<OpenedContent, string> = { git: 'Git', checks: 'Checks', processes: 'Processes', workers: 'Workers', flow: 'Team', tasks: 'Tasks', people: 'Chat', diff: 'Diff', file: 'File', browser: 'Browser' };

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

// A run the person opened or wrote in is an ordinary chat of theirs from then on, which nothing closes for them (runs.ts).
// VI: Lần chạy mà người dùng đã mở hay viết vào thì từ đó là chat thường của họ, không gì đóng hộ nữa (runs.ts).
export const ownRun = (tab: Tab) => tab.automation && patchTab(tab.worktreeId, tab.id, { automation: undefined });

// Whether a repeated read may be skipped. The pane is never throttled, so `document.hidden` stays false for a window that is put away. For a
// project inside WSL such reads would keep its Linux running with nobody looking.
// VI: Lần đọc lặp lại có được bỏ qua không. Pane không bao giờ bị giảm tốc nên `document.hidden` vẫn là false khi cửa sổ đã được cất đi. Với dự
// VI: án trong WSL, đọc như vậy sẽ giữ bản Linux của nó chạy mãi dù không ai xem.
export const unseen = (worktreeId: string) =>
   document.hidden || (get().shown === false && !!linuxOf(get().listings.find(({ worktrees }) => worktrees.some(({ id }) => id === worktreeId))?.repo.path ?? ''));
export const isGit = (worktreeId: string) => {
   const repoId = worktreeById(worktreeId)?.repoId;
   return get().listings.some(({ repo }) => repo.id === repoId && repo.kind === 'git');
};

// Opens a tab for something, reusing the one already showing it.
// VI: Mở tab cho một nội dung, dùng lại tab đang hiện nó.
export function openContentTab(
   worktreeId: string,
   { contentType, path, staged, commit, from, line, column, label, behind }: {
      contentType: OpenedContent; path?: string; staged?: boolean; commit?: string; from?: string; line?: number; column?: number; label?: string;
      // Added without coming to the front. VI: Thêm vào mà không lên phía trước.
      behind?: boolean;
   }
) {
   const known = (get().tabsByWorktree[worktreeId] ?? []).find(
      (tab) => sameContent(tab, { contentType, path, staged, commit })
   );
   const location = line ? { line, column } : undefined;
   if (known) {
      if (location) patchTab(worktreeId, known.id, { location });
      if (contentType === 'git' && commit) patchTab(worktreeId, known.id, { commit });
      // It comes to where it is asked for. VI: Nó tới nơi đang gọi nó.
      set((state) => (deskOf(state, known) === landing(state, worktreeId) ? {} : shownAt(state, [known], landing(state, worktreeId))));
      return activateTab(worktreeId, known.id);
   }
   const tab: Tab = {
      id: uid(),
      worktreeId,
      contentType,
      label: label ?? (path ? path.split('/').pop()! : contentType === 'flow' && get().lang === 'vi' ? 'Đội' : NAMES[contentType]),
      customLabel: null,
      path,
      staged,
      commit,
      from,
      location,
      createdAt: Date.now(),
   };
   set((state) => withTab(state, tab, behind));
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
   // What waits is older than the snapshot or part of it, and must not come over it. VI: Thứ đang chờ thì cũ hơn snapshot hoặc đã nằm trong nó, và không được đè lên nó.
   coming.flush();
   const view = feed.end(chatId, opening, opened);
   if (view) useChats.setState({ [chatId]: view });
}

// A chat tab is named after the agent it runs, which changes when the chat switches agent.
// VI: Tab chat mang tên agent nó chạy, tên đổi khi chat chuyển agent.
export function nameChatTab(tab: Tab, agent: AgentId) {
   if (tab.launchAgent === agent) return;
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

// The daemon ended by itself with work in it. What was at work is shown as cut off from here on, before a new daemon says that it
// is at rest, which would read as finished; a chat is read again from its file once there is one. `failure` says why there is none yet.
// VI: Daemon tự kết thúc khi còn việc đang chạy. Từ đây mọi việc đang làm hiện là bị ngắt, trước khi daemon mới nói rằng nó đang nghỉ,
// VI: vốn sẽ bị đọc như đã xong; chat được đọc lại từ file khi đã có daemon mới. `failure` cho biết vì sao chưa có.
export function sessionsGone(failure?: { vi: string; en: string }) {
   coming.flush();
   const at = Date.now();
   for (const [chatId, { state, records, ...chat }] of Object.entries(useChats.getState())) {
      if (state.status === 'idle' || state.status === 'failed') continue;
      const ended = records.map((record): ChatRecord => (record.kind === 'approval' ? (record.state === 'pending' ? { ...record, state: 'cancelled', reason: 'restarted' } : record) : record.kind === 'tool' && !record.done ? { ...record, done: true, isError: true } : 'done' in record ? { ...record, done: true } : record));
      useChats.setState({
         [chatId]: {
            ...chat,
            state: { ...state, status: 'idle', turnStartedAt: undefined },
            records: [...ended, { kind: 'turn', id: crypto.randomUUID(), ms: at - (state.turnStartedAt ?? at), isError: true, error: CUT.en, at }],
         },
      });
   }
   for (const status of Object.values(get().agentStatus)) {
      if (status.state === 'working' || needsYou(status)) setAgentStatus({ ...status, state: 'failed', detail: CUT.en, since: undefined, stateStartedAt: at, updatedAt: at });
   }
   set((state) => ({ lostAt: state.link + 1 }));
   if (failure) {
      return showFailure({
         vi: `Flowie mất kết nối với các phiên đang chạy. ${failure.vi}`,
         en: `Flowie lost the sessions that were running. ${failure.en}`,
      });
   }
   showFailure({
      vi: 'Các phiên đã dừng đột ngột. Những gì đang chạy trong terminal đã kết thúc và câu trả lời đang viết dở bị ngắt. Terminal được mở lại với phiên mới.',
      en: 'The sessions stopped unexpectedly. What ran in the terminals has ended, and replies being written were cut off. The terminals are open again with a new session.',
   });
}

// What the daemon says of the chats, on its way to the screen. Whether a snapshot has it already is asked when it is shown, since one may come
// while it waits. VI: Những gì daemon báo về các chat, trên đường tới màn hình. Snapshot đã có nó hay chưa thì hỏi lúc hiện, vì snapshot có thể tới trong lúc nó chờ.
type Coming = { chatId: string; order?: ChatOrder } & ({ state: ChatState; record?: undefined } | { record: ChatRecord; state?: undefined });
const coming = gathered<Coming>((all) =>
   useChats.setState((chats) => {
      const now: Record<string, ChatView> = {};
      for (const { chatId, order, state, record } of all) {
         if (feed.stale(chatId, order)) continue;
         const chat = now[chatId] ?? chats[chatId];
         if (state) now[chatId] = chat ? { ...chat, state } : { records: [], state, partial: true };
         else if (chat) now[chatId] = { ...chat, records: upsert(chat.records, record) };
      }
      return now;
   })
);
export function listenToChats() {
   // A chat not opened here is still followed from what the daemon says, with the records from then on.
   // VI: Chat chưa mở ở đây vẫn được theo dõi từ những gì daemon báo, với các bản ghi từ lúc đó trở đi.
   api.chat.onState((chatId, state, order) => {
      feed.state(chatId, state, order);
      coming.add({ chatId, order, state }, false);
   });
   api.chat.onRecord((chatId, record, order) => {
      feed.record(chatId, record, order);
      coming.add({ chatId, order, record }, mayWait(record));
   });
}

// The runs of one automation share its name, so each is told by its time, first, where a narrow list does not cut it off.
// VI: Các lần chạy của một automation cùng tên, nên mỗi lần được phân biệt bằng giờ, đặt ở đầu, chỗ danh sách hẹp không cắt mất.
export const runName = (name: string, at: number) =>
   `${new Date(at).toLocaleString(get().lang === 'vi' ? 'vi-VN' : 'en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${name}`;

// A worker the daemon started gets its chat tab in its worktree, without taking the person there.
// VI: Worker do daemon mở có tab chat trong worktree của nó, mà không đưa người dùng tới đó.
export async function openWorkerTab(open: {
   worktreeId: string;
   chatId: string;
   agent: AgentId;
   worker?: string;
   automation?: string;
   at?: number;
}) {
   await refresh();
   const known = Object.values(get().tabsByWorktree)
      .flat()
      .some(({ chatId }) => chatId === open.chatId);
   if (known) return;
   const { activeWorktreeId } = get();
   newChatTab(open.worktreeId, { agent: open.agent, chatId: open.chatId, label: open.worker && open.at ? runName(open.worker, open.at) : open.worker, automation: open.automation, behind: true });
   if (activeWorktreeId !== open.worktreeId) set({ activeWorktreeId });
}

// A terminal started for a paired phone: the shell already runs, so the window only adds its tab. VI: Terminal mở cho
// VI: điện thoại đã ghép đôi: shell đã chạy, cửa sổ chỉ thêm tab cho nó.
export async function openStartedTerminal({ worktreeId, tabId, ptyId }: { worktreeId: string; tabId: string; ptyId: string }) {
   await refresh();
   await newTab(worktreeId, { id: tabId, ptyId, behind: true });
}

// Closes the tab of an ended worker's chat, or the tab a phone closed. VI: Đóng tab chat của worker đã kết thúc, hoặc tab điện thoại đã đóng.
export function closeWorkerTab(chatId?: string, tabId?: string) {
   const tab = Object.values(get().tabsByWorktree)
      .flat()
      .find((one) => (tabId ? one.id === tabId : !!chatId && one.chatId === chatId));
   if (tab) closeTab(tab, false);
}

// Reads a worktree's pull request again and keeps it for the panels and the list.
// VI: Đọc lại pull request của worktree và giữ cho các panel và danh sách.
export async function loadPullRequest(worktreeId: string) {
   const view = await api.git.pullRequest(worktreeId);
   set((state) => ({ pullRequests: { ...state.pullRequests, [worktreeId]: view } }));
   return view;
}

// "Continue in chat": the terminal's agent stops, and a chat tab
// resumes its session in place of the terminal tab.
// VI: "Continue in chat": agent trong terminal dừng, và một tab chat
// VI: resume phiên đó thay cho tab terminal.
export async function continueInChat(tab: Tab) {
   const ptyId = get().ptyIdByTabId[tab.id];
   if (!ptyId) return;
   const chatId = crypto.randomUUID();
   const { agent } = await api.pty.adopt(ptyId, chatId);
   newChatTab(tab.worktreeId, { agent, chatId, label: tab.customLabel || undefined });
   closeTab(tab);
}

export const openActivity = () => set({ view: 'activity' });
export const openSettings = (section: SectionId = 'general') => set({ view: 'settings', section });

// Settings takes the list's place, so asking for the list leaves Settings instead of flipping it out of sight.
// VI: Settings chiếm chỗ của danh sách, nên gọi danh sách thì rời Settings thay vì đổi trạng thái mà không thấy.
export function toggleSidebar() {
   const { view, sidebarOpen } = get();
   if (view === 'settings') set({ view: 'workspace' });
   showColumn('left', view === 'settings' || !sidebarOpen);
}

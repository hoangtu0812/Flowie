// The phone app's state: the paired computers and their links, what each computer last told us (home and
// activity), the settings, and the screen stack. One small store read with useStore(selector); selectors
// return parts of the state as they are, never new objects, so React re-renders only on real change.
// VI: Trạng thái của app điện thoại: các máy đã ghép đôi và kết nối, những gì mỗi máy báo gần nhất (trang chính và
// VI: activity), cài đặt, và chồng màn hình. Một store nhỏ đọc bằng useStore(selector); selector trả về đúng phần
// VI: của state, không tạo object mới, để React chỉ vẽ lại khi có thay đổi thật.
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import { AppState, Dimensions, Linking, Platform, useWindowDimensions } from 'react-native';
import { Link, pairingFrom, type LinkStatus, type Outcome, type Pairing, LostAnswer } from './link';
import { DESK, deskAt, desksOf, draftsToKeep, isTooOld, leadOf, parsed, problemText, rowsOf, sharedImages, spotOf, tabOf } from './places';
import { flowNeeds } from './flows';
import { needKey, randomBytes, toBase64, type HomeView, type NeedItem, type PhoneChange, type PhoneJobLine, type PhoneRoomLine, type PhoneRun, type OverviewTab, type PhoneSession, type PhoneTask, type PhoneTaskColumn, type PhoneUsage, type ResultItem } from './protocol';
import { readOn, roomNeeds } from './room';
import { checkTheme, type Theme } from './theme-format.generated';
import { findUpdate, github, isDue, isNewer, type UpdateCheck } from './updates';
import { expo } from '../app.json';
import { EVEN, fills, hasBeside, holds, isSide, isTablet, keptFrom, keptOf, MOST_TILES, newestKept, sameTab, settled, unshown, type Board, type Kept, type Pane, type Split } from './board';
import { setLanguage, t, type Language } from './words';

// The first of the stack is a computer's first screen, `home`, or pairing before there is one. What is opened lies over it: a `Tab` is
// something open on the computer or a place of it, and the other pages lead to one or belong to one. A worker lies over the chat that
// gave it its work, so Back goes there.
// VI: Đầu chồng là màn đầu tiên của một máy, `home`, hoặc màn ghép đôi khi chưa có máy nào. Thứ được mở nằm trên đó: `Tab` là một thứ đang mở trên
// VI: máy tính hoặc một nơi của máy, còn các trang khác dẫn tới hoặc thuộc về một tab. Worker nằm trên chat đã giao việc cho nó, nên Back về đó.
export type Tab =
   | { name: 'session'; hostId: string; worktreeId: string; tabId?: string }
   | { name: 'terminal'; hostId: string; ptyId: string; title: string }
   // `tab` is the part of Git to show first. VI: `tab` là phần của Git hiện trước.
   | { name: 'changes'; hostId: string; worktreeId: string; chatId?: string; tab?: 'pr' }
   | { name: 'files'; hostId: string; worktreeId: string }
   // A file open as a tile, by its path in the worktree; `line` is one to show at once; `tile` is one the phone only names, such as a web page.
   // VI: File đang mở thành ô, theo đường dẫn trong worktree; `line` là dòng cần hiện ngay; `tile` là ô mà điện thoại chỉ gọi tên được, như một trang web.
   | { name: 'file'; hostId: string; worktreeId: string; path: string; line?: number }
   | { name: 'tile'; hostId: string; worktreeId: string; tabId: string }
   // `commit` is the commit a file is shown from, else it is the worktree's own change.
   // `files` is the list it was opened from, to go through one after another.
   // VI: `commit` là commit chứa file đang xem, không có thì là thay đổi của chính worktree. `files` là danh sách đã mở nó, để xem lần lượt.
   // With `job` it is a file of that job of a PM's room, and `worktreeId` the desk of the room. VI: Có `job` thì là file của việc đó trong phòng PM, và `worktreeId` là bàn của phòng.
   | { name: 'diff'; hostId: string; worktreeId: string; chatId?: string; file: PhoneChange; staged: boolean; commit?: string; files?: PhoneChange[]; job?: string };
export type RunAt = { hostId: string; worktreeId: string; repo: { id: string; name: string }; hosting: 'github' | 'azure'; run: PhoneRun };
export type Route =
   | Tab
   | { name: 'home'; hostId: string }
   // Everything open on a desk, by branch, and a chat to begin there (project.tsx, new-chat.tsx). A tablet shows the first in its list instead.
   // VI: Mọi thứ đang mở trên một bàn, theo nhánh, và một chat sẽ bắt đầu ở đó (project.tsx, new-chat.tsx). Máy tính bảng thì hiện trang đầu trong danh sách.
   | { name: 'project'; hostId: string; desk: string }
   | { name: 'new'; hostId: string; desk: string; tree?: string }
   | { name: 'sessions'; hostId: string }
   | { name: 'read'; hostId: string; session: PhoneSession }
   | { name: 'usage'; hostId: string }
   | { name: 'automations'; hostId: string }
   | { name: 'tasks'; hostId: string; worktreeId?: string }
   // The flow of the project of a worktree; `runId` is the run to show first. VI: Quy trình của dự án chứa worktree; `runId` là lần chạy hiện trước.
   | { name: 'flow'; hostId: string; worktreeId: string; runId?: string }
   // The room of a project's PM: with `job` the thread of that job, with `card` the card to lead to. VI: Phòng PM của một dự án: có `job` là luồng của việc đó, có `card` là thẻ cần đưa tới.
   | { name: 'room'; hostId: string; desk: string; job?: string; card?: string; changes?: true }
   // As the list had it, to show while the rest is read. VI: Đúng như danh sách đang có, để hiện trong lúc đọc phần còn lại.
   | { name: 'task'; hostId: string; worktreeId: string; task: PhoneTask; status: Pick<PhoneTaskColumn, 'name' | 'category' | 'color'> }
   // Chat between people: the list, and the conversation chosen in it (people.generated.ts). No computer has a part in it. VI: Chat giữa người với người: danh sách, và cuộc trò chuyện đang chọn trong đó (people.generated.ts). Không máy tính nào tham gia.
   | { name: 'people' }
   | { name: 'talk' }
   // Of the conversation chosen: its details, and looking in it; and choosing people, for a new one or to add to the group `to`. VI: Của cuộc trò chuyện đang chọn: thông tin và tìm trong đó; và chọn người, cho cuộc mới hoặc để thêm vào nhóm `to`.
   | { name: 'people-info' }
   | { name: 'people-find' }
   | { name: 'people-new'; to?: string }
   // A task from a message of the conversation chosen. VI: Task từ một tin của cuộc trò chuyện đang chọn.
   | { name: 'people-task'; messageId: string }
   | { name: 'pair'; code?: string }
   | { name: 'commit'; hostId: string; worktreeId: string; hash: string }
   // A run of CI as the list had it, and the log of one of its steps (checks.tsx); `repo` is the repository it is of.
   // VI: Một lượt chạy CI đúng như danh sách đang có, và log của một bước trong đó (checks.tsx); `repo` là repository của lượt ấy.
   | ({ name: 'run' } & RunAt)
   | ({ name: 'log'; step: { name: string; log: number; job?: string } } & RunAt)
   | { name: 'settings' }
   | { name: 'look' }
   // The list of credits, or the licence at `at` of it, which `title` names. VI: Danh sách ghi công, hoặc giấy phép thứ `at` trong đó, có tên là `title`.
   | { name: 'notices'; at?: number; title?: string };

export type Settings = {
   // 'desk' for the computer's theme, 'phone' for the phone's light or dark, or the id of one theme. VI: 'desk' là theme của máy tính, 'phone' là sáng hay tối của điện thoại, hoặc id của một theme.
   theme: string;
   // Snow, lights and the like that a theme brings. VI: Tuyết, đèn và những thứ tương tự đi kèm theme.
   effects: boolean;
   haptics: boolean;
   // The letters of the app around the prose, which is always Geist. VI: Chữ của app quanh phần văn, còn phần văn luôn là Geist.
   face: 'mono' | 'sans';
   chatText: 'small' | 'medium' | 'large';
   language: Language;
   // The size of a terminal's letters, before the phone's own text size. VI: Cỡ chữ terminal, trước khi tính cỡ chữ của máy.
   terminalSize: number;
   // Letters typed for a terminal go at once, not at Enter. VI: Chữ gõ cho terminal được gửi ngay, không đợi Enter.
   terminalLive: boolean;
   // Messages kept to use again, newest first. VI: Các tin nhắn giữ lại để dùng lại, mới nhất trước.
   saved: string[];
   // `live`: the notice that stays while agents work, on Android; `quiet`: nothing while its computer is in use. VI: `live`: thông báo ở lại trong lúc agent làm việc, trên Android; `quiet`: không báo gì khi máy tính đó đang được dùng.
   notify: { live: boolean; needs: boolean; done: boolean; failed: boolean; quiet: boolean };
   // `after` is in minutes away from the app. VI: `after` là số phút đã rời app.
   lock: { on: boolean; after: number };
   // The card about desks by project was read, or there was no computer yet when this version came (DTD-2403). VI: Đã đọc thẻ nói về bàn theo dự án,
   // VI: hoặc chưa có máy tính nào khi bản này tới (DTD-2403).
   toldProjects?: boolean;
   // On a tablet, the list beside the tiles is put away. VI: Trên máy tính bảng, danh sách cạnh các ô đang được cất đi.
   noList?: boolean;
   // Commands sent from a terminal's command box, newest first; only on this phone. VI: Lệnh đã gửi từ ô lệnh của terminal,
   // VI: mới nhất trước; chỉ lưu trên điện thoại này.
   commands: { hostId: string; text: string; at: number }[];
};

// A message being written. An image is `sending` until the computer keeps it; `lost` marks one that failed
// because the connection dropped. VI: Tin nhắn đang soạn. Ảnh ở trạng thái `sending` tới khi máy tính giữ nó; `lost` đánh
// VI: dấu ảnh hỏng do rớt kết nối.
export type DraftImage = {
   id: string;
   uri: string;
   name: string;
   state: 'sending' | 'ready' | 'failed';
   ref?: string;
   problem?: string;
   lost?: boolean;
   unreadable?: boolean;
   // For a terminal, whose id stands in the place of the chat's: it leaves the draft once its path is in the terminal.
   // VI: Dành cho terminal, có id đứng ở chỗ id của chat: nó rời bản nháp khi đường dẫn đã ở trong terminal.
   terminal?: boolean;
};
// `once` is the id of a message that may have arrived though its answer did not; it goes with the message when sent again.
// VI: `once` là id của tin có thể đã tới nơi dù câu trả lời không về; nó đi cùng tin đó khi gửi lại.
export type Draft = { text: string; images: DraftImage[]; once?: string };
// A message on its way; `after` is the newest one of the person that the chat showed when it was sent.
// VI: Tin đang được gửi; `after` là tin mới nhất của người dùng mà chat đang hiện lúc gửi.
export type Sending = Draft & { id: number; after?: string };

export type Closing = { hostId: string; tree: string; tab: OverviewTab; title: string; busy: boolean };

export type Drag = { title: string; tile?: number; tab?: Tab; over?: number };
// What was said in a PM's room, or in one job of it, as last read at `at`; `problem` is why the last reading gave nothing, 'old' for a Flowie Desktop without it.
// VI: Những gì đã nói trong phòng PM, hoặc trong một việc của phòng, lần đọc gần nhất là `at`; `problem` là lý do lần đọc cuối không có kết quả, 'old' là Flowie Desktop chưa có phần này.
export type Said<T> = { lines: T[]; at: number; problem?: string };
export type State = {
   rooms: Record<string, Said<PhoneRoomLine> | undefined>;
   threads: Record<string, Said<PhoneJobLine> | undefined>;
   drafts: Record<string, Draft | undefined>;
   sending: Record<string, Sending[] | undefined>;
   loaded: boolean;
   locked: boolean;
   hosts: Pairing[];
   status: Record<string, LinkStatus>;
   homes: Record<string, HomeView | undefined>;
   // Computers whose Flowie Desktop is before 0.42.0: nothing of theirs is kept in `homes`. VI: Các máy có Flowie Desktop trước 0.42.0: không giữ gì của chúng trong `homes`.
   tooOld: Record<string, boolean>;
   // The phone itself has no network, as Android says. VI: Chính điện thoại không có mạng, theo lời Android.
   noNetwork: boolean;
   activity: Record<string, { todo: NeedItem[]; earlier: ResultItem[] } | undefined>;
   // A computer's plan usage, or `old` when its Flowie Desktop has no `mobile.usage` yet.
   // VI: Usage gói của một máy, hoặc `old` khi Flowie Desktop của máy chưa có `mobile.usage`.
   usage: Record<string, PhoneUsage[] | 'old' | undefined>;
   // The theme of each computer; null when it has none in use. VI: Theme của từng máy; null khi máy không áp dụng theme nào.
   themes: Record<string, Theme | null | undefined>;
   // When the turn running in each chat began, by computer and chat. VI: Lúc lượt đang chạy của từng chat bắt đầu, theo máy và chat.
   started: Record<string, Record<string, number | undefined> | undefined>;
   settings: Settings;
   // The pages of the tile that is chosen; a phone has one tile. VI: Các trang của ô đang chọn; điện thoại chỉ có một ô.
   stack: Route[];
   board: Board;
   // The list pulled out over the tiles of an upright tablet, and the sheet of shortcuts.
   // VI: Danh sách được kéo ra trên các ô khi máy tính bảng dựng dọc, và bảng phím tắt.
   drawer?: boolean;
   finding?: boolean;
   // The desk whose page a tablet shows in place of its list. VI: Bàn có trang đang được máy tính bảng hiện thay cho danh sách.
   project?: string;
   keys?: boolean;
   // What the finger carries: a tile, by its place, or a tab from the list; `over` is the tile under it.
   // VI: Thứ ngón tay đang mang: một ô, theo chỗ của nó, hoặc một tab từ danh sách; `over` là ô bên dưới.
   drag?: Drag;
   // Which side the page on top came from, when it took the place of the one beside it. VI: Trang trên cùng đến từ phía nào, khi nó thay chỗ trang bên cạnh.
   turn?: 1 | -1;
   // The agent sessions of each computer, newest first, or `old` when its Flowie Desktop cannot list them.
   // VI: Các phiên agent của từng máy, mới nhất trước, hoặc `old` khi Flowie Desktop của máy chưa liệt kê được.
   sessions: Record<string, PhoneSession[] | 'old' | undefined>;
   // The "Open new" sheet with the place it is for, if one was chosen, and the tab whose closing is asked about.
   // VI: Bảng "Mở mới" kèm nơi sẽ mở nếu đã chọn, và tab đang được hỏi có đóng không.
   // `tree` goes straight to "New worktree". VI: `tree` đi thẳng tới "Worktree mới".
   opening?: { place?: string; tree?: boolean; task?: { id: string; title: string } };
   closing?: Closing;
   // The tab whose sheet is open, `naming` straight at its name. VI: Tab đang mở bảng của nó, `naming` là vào thẳng ô đổi tên.
   held?: Closing & { naming?: boolean };
   // The bell's sheet: the request it shows, by its key, or all of them; `all` returns to the list after an answer.
   // The short message at the top. VI: Bảng của chuông: yêu cầu đang hiện, theo khoá, hoặc tất cả; `all` quay về danh sách
   // VI: sau khi trả lời. Dòng thông báo ngắn ở trên cùng.
   asking?: { hostId?: string; key?: string; all?: boolean };
   toast?: { text: string };
   // Images another app shared, until a chat is picked for them. VI: Ảnh app khác chia sẻ vào, tới khi chọn chat cho chúng.
   shared?: string[];
   update: UpdateCheck;
   checking: boolean;
   // How much of the update is downloaded, in percent, while it is being fetched. VI: Đã tải bao nhiêu phần trăm bản cập nhật, trong lúc đang tải.
   fetching?: number;
};

const HOSTS_KEY = 'flowie.hosts';
const OLD_KEY = 'flowie.pairing';
const SETTINGS_KEY = 'flowie.settings';
const UPDATE_KEY = 'flowie.update';
const DRAFTS_KEY = 'flowie.drafts';
const LAST_KEY = 'flowie.last';
const THEMES_KEY = 'flowie.themes';
const BOARDS_KEY = 'flowie.boards';

let state: State = {
   rooms: {},
   threads: {},
   drafts: {},
   sending: {},
   loaded: false,
   locked: false,
   hosts: [],
   status: {},
   homes: {},
   tooOld: {},
   noNetwork: false,
   activity: {},
   usage: {},
   themes: {},
   settings: { theme: 'desk', effects: true, haptics: true, face: 'mono', chatText: 'medium', language: 'en', terminalSize: 12, terminalLive: false, saved: [], commands: [], notify: { live: true, needs: true, done: true, failed: false, quiet: true }, lock: { on: false, after: 5 } },
   stack: [{ name: 'pair' }],
   board: { panes: [{ id: 0, stack: [{ name: 'pair' }] }], at: 0, split: EVEN, zoom: false },
   sessions: {},
   started: {},
   update: { checkedAt: 0 },
   checking: false,
};
const watchers = new Set<() => void>();
const set = (change: Partial<State> | ((now: State) => Partial<State>)) => {
   const next = { ...state, ...(typeof change === 'function' ? change(state) : change) };
   // The pages of the chosen tile are `stack`; the board follows it. VI: Các trang của ô đang chọn là `stack`; `board` đi theo nó.
   const { board, stack } = next;
   if (board.panes[board.at].stack !== stack) next.board = { ...board, panes: board.panes.map((pane, index) => (index === board.at ? { ...pane, stack } : pane)) };
   if (next.board !== state.board) keepSoon();
   state = next;
   for (const watch of watchers) watch();
};
export const getState = () => state;
export function subscribe(watch: () => void) {
   watchers.add(watch);
   return () => void watchers.delete(watch);
}
export function useStore<T>(pick: (now: State) => T) {
   return useSyncExternalStore(subscribe, () => pick(state));
}

// The draft of one chat. Its words are also kept on the phone, half a second after the last change and when the app leaves,
// so closing the app does not lose them; its images are not, as the photo behind one may be gone by then.
// VI: Bản nháp của một chat. Phần chữ còn được lưu trên máy, nửa giây sau lần sửa cuối và khi app rời đi, nên đóng app không
// VI: làm mất; ảnh thì không, vì ảnh gốc khi đó có thể đã mất.
export const EMPTY_DRAFT: Draft = { text: '', images: [] };
export const changeDraft = (hostId: string, chatId: string, change: (now: Draft) => Partial<Draft>) =>
   set(({ drafts }) => {
      const key = `${hostId}:${chatId}`;
      const { [key]: now = EMPTY_DRAFT, ...others } = drafts;
      keepDrafts();
      // Changed, it is another message. VI: Đã sửa thì là một tin khác.
      return { drafts: { ...others, [key]: { ...now, once: undefined, ...change(now) } } };
   });

// shortcut: the drafts share one value of the safe store, which an older iPhone may refuse above 2 KB; give each its own key
// when the app is released for iOS.
// VI: shortcut: các bản nháp dùng chung một giá trị trong kho an toàn, iPhone cũ có thể từ chối khi quá 2 KB; tách mỗi bản
// VI: một khoá khi phát hành app cho iOS.
let keeping: ReturnType<typeof setTimeout> | undefined;
const saveDrafts = () => {
   clearTimeout(keeping);
   keeping = undefined;
   void SecureStore.setItemAsync(DRAFTS_KEY, JSON.stringify(draftsToKeep(state.drafts))).catch(() => {});
};
const keepDrafts = () => {
   clearTimeout(keeping);
   keeping = setTimeout(saveDrafts, 500);
};
AppState.addEventListener('change', (now) => now !== 'active' && keeping && saveDrafts());
// Back in front, each computer is asked for its news, which also finds a connection that died meanwhile.
// VI: Khi app trở lại, từng máy được hỏi tin mới, nhờ đó cũng phát hiện kết nối đã chết trong lúc ấy.
AppState.addEventListener('change', (now) => now === 'active' && state.hosts.forEach(({ id }) => state.status[id] === 'online' && refresh(id, 0)));

// ---- Screens. VI: Màn hình.

// The computer on screen, or the first one before anything of a computer is. VI: Máy đang xem, hoặc máy đầu tiên khi chưa xem gì của máy nào.
export const hostOf = ({ stack: [root], hosts }: Pick<State, 'stack' | 'hosts'>) => (root.name === 'home' ? root.hostId : hosts[0]?.id);

// The first screen of each computer is one route for good, so what is drawn for it stays while others come and go over it.
// VI: Màn đầu tiên của mỗi máy là một route duy nhất, để những gì đã vẽ cho nó còn nguyên khi các màn khác đến và đi phía trên.
const homes = new Map<string, Route>();
const homeOf = (hostId: string) => {
   if (!homes.has(hostId)) homes.set(hostId, { name: 'home', hostId });
   return homes.get(hostId)!;
};

// Goes to a computer's first screen; the app opens on the one seen last. VI: Về màn đầu tiên của một máy; app mở ra ở máy đã xem gần nhất.
export const showHost = (hostId: string) => {
   leaveDesk();
   const stack = [homeOf(hostId)];
   set({ stack, board: { panes: [{ id: ++paneIds, stack }], at: 0, split: EVEN, zoom: false }, turn: undefined, project: undefined });
   void SecureStore.setItemAsync(LAST_KEY, JSON.stringify({ hostId })).catch(() => {});
};
// Chooses the tile that has a tab, so no tab is in two. VI: Chọn ô đang có tab đó, để không tab nào nằm ở hai ô.
const toItsTile = (tab: Tab) => {
   const at = state.board.panes.findIndex(({ stack }) => holds(settled(stack), tab));
   if (at < 0) return false;
   chooseTile(at);
   set(({ stack }) => ({ stack: stack.slice(0, stack.findIndex((one) => sameTab(one, tab)) + 1), turn: undefined }));
   return true;
};
// Shows a tab over its computer's first screen, and a worker over the chat it works for. A page already there stays as it is.
// VI: Hiện một tab trên màn đầu tiên của máy chứa nó, và một worker trên chat mà nó làm việc cho. Trang vốn đang ở đó thì giữ nguyên.
export function show(tab: Tab) {
   if (hostOf(state) !== tab.hostId || state.stack[0].name !== 'home') showHost(tab.hostId);
   // Still so in a window made as small as a phone, where the tiles wait. VI: Vẫn vậy khi cửa sổ thu nhỏ bằng điện thoại, lúc các ô đang chờ.
   if (onTablet() || state.board.desk) {
      const desk = deskOf(tab);
      if (desk && desk !== state.board.desk) openDesk(tab.hostId, desk);
      set({ drawer: undefined });
      if (toItsTile(tab)) return;
   }
   set(({ stack }) => ({ stack: stackOf(tab, stack), turn: undefined }));
}
const stackOf = (tab: Tab, now: Route[] = [homeOf(tab.hostId)]): Route[] => {
   const { hostId } = tab;
   const lead = tab.name === 'session' ? leadOf(state.homes[hostId], tab.tabId) : undefined;
   const pages: Route[] = [...(lead ? [{ name: 'session' as const, hostId, ...lead }] : []), tab];
   // Opened from the page of its desk, it stays over that page, and Back goes there. VI: Được mở từ trang của bàn chứa nó thì nằm trên trang đó, và Back về đó.
   const from = now.find((one) => one.name === 'project' && one.desk === deskOf(tab));
   return [now[0], ...(from && !onTablet() ? [from] : []), ...pages.map((page) => now.find((one) => JSON.stringify(one) === JSON.stringify(page) || (page.name === 'session' && sameTab(one, page))) ?? page)];
};
// The page of a desk, which a tablet shows in the place of its list, with the tiles of that desk beside it. VI: Trang của một bàn; máy tính bảng hiện
// VI: nó ở chỗ của danh sách, cạnh các ô của bàn đó.
export function openProject(hostId: string, desk: string) {
   if (!onTablet()) return navigate({ name: 'project', hostId, desk });
   if (desk !== state.board.desk || hostId !== hostOf(state)) openDesk(hostId, desk);
   set({ project: desk });
}
export const closeProject = () => set({ project: undefined });
// The tab beside takes the place of the one on top, unless a tile that waits while the window is small has it. VI: Tab bên cạnh thay chỗ tab trên cùng, trừ khi một ô
// VI: đang chờ trong lúc cửa sổ nhỏ đã có nó.
export const turnTo = (tab: Tab, turn: 1 | -1) => void (toItsTile(tab) || set(({ stack }) => ({ stack: [...stack.slice(0, -1), tab], turn })));
// Puts a page over the one it was opened from: the page touched last, which on a tablet may be a list with something open beside it.
// VI: Đặt một trang lên trên trang đã mở nó: trang được chạm gần nhất, mà trên máy tính bảng có thể là một danh sách có thứ đang mở bên cạnh.
let touched: Route | undefined;
export const touch = (route?: Route) => void (touched = route);
export const navigate = (route: Route) =>
   set(({ stack }) => ({ stack: [...stack.slice(0, touched && onTablet() && stack.includes(touched) ? stack.indexOf(touched) + 1 : undefined), route], turn: undefined, drawer: undefined }));
// `task` is one to give to the agent of a new worktree. VI: `task` là task sẽ giao cho agent của worktree mới.
export const openNew = (place?: string, tree?: boolean, task?: { id: string; title: string }) => set({ opening: { place, tree, task } });
export const endOpening = () => set({ opening: undefined });
export const askClose = (closing?: Closing) => set({ closing });

// On a tablet the tiles of a desk fill the screen, with the first screen beside them or, upright, in a drawer.
// VI: Trên máy tính bảng, các ô của một bàn chiếm màn hình, còn màn đầu tiên nằm cạnh chúng hoặc, khi dựng dọc, trong ngăn kéo.
export const useTablet = () => isTablet(useWindowDimensions());
// The list stands beside the tiles now. VI: Danh sách đang nằm cạnh các ô.
export function useListed() {
   const away = useStore((now) => !!now.settings.noList);
   const size = useWindowDimensions();
   return useStore(({ stack, board }) => hasBeside(size, stack, board.panes.length)) && !away;
}
const besideNow = () => hasBeside(Dimensions.get('window'), state.stack, state.board.panes.length);
const onTablet = () => isTablet(Dimensions.get('window'));

// ---- The tiles of a tablet. VI: Các ô của máy tính bảng.

let paneIds = 0;
// How each desk was left: whole while the app runs, and by the ids of its tabs on the device.
// VI: Mỗi bàn được để lại ra sao: nguyên vẹn khi app còn chạy, và theo id các tab trên thiết bị.
const left = new Map<string, Pick<Board, 'panes' | 'at' | 'split'>>();
let boards: Record<string, Kept> = {};
let keepingBoards: ReturnType<typeof setTimeout> | undefined;
const deskKey = (hostId: string, desk: string) => `${hostId}:${desk}`;
const deskOf = (tab: Route) => {
   const view = 'hostId' in tab ? state.homes[tab.hostId] : undefined;
   return (view && 'hostId' in tab && spotOf(desksOf(tab.hostId, view), tab, view)?.desk.id) ?? ('worktreeId' in tab && tab.worktreeId ? deskAt(view, tab.worktreeId) : tabOf(tab, view)?.tree.id);
};
const leaveDesk = () => {
   const { board } = state;
   const hostId = hostOf(state);
   if (!hostId || !board.desk) return;
   left.set(deskKey(hostId, board.desk), { ...board, panes: board.panes.map((pane) => ({ ...pane, stack: settled(pane.stack) })) });
   writeBoards();
};
function writeBoards() {
   clearTimeout(keepingBoards);
   keepingBoards = undefined;
   const { board } = state;
   const hostId = hostOf(state);
   const view = state.homes[hostId ?? ''];
   // A desk is not written while its tabs are unknown, or it would be kept as empty. VI: Không ghi khi chưa biết các tab của bàn, nếu không bàn sẽ được lưu thành trống.
   if (!hostId || !board.desk || !view) return;
   const tabs = board.panes.map(({ stack }) => stack.map((route) => tabOf(route, view)?.tab.id).findLast(Boolean) ?? null);
   boards = newestKept({ ...boards, [deskKey(hostId, board.desk)]: { tabs, at: board.at, split: board.split, used: Date.now() } });
   void SecureStore.setItemAsync(BOARDS_KEY, JSON.stringify(boards)).catch(() => {});
}
function keepSoon() {
   clearTimeout(keepingBoards);
   keepingBoards = setTimeout(writeBoards, 500);
}
AppState.addEventListener('change', (now) => now !== 'active' && keepingBoards && writeBoards());

// Puts a desk in the tiles as it was left on this device, or with the first tiles it has on the computer. `most` is how many at first.
// VI: Đưa một bàn vào các ô đúng như lần trước trên thiết bị này, hoặc với các ô đầu tiên của nó trên máy tính. `most` là số ô lúc đầu.
export function openDesk(hostId: string, id: string, most = 3) {
   const view = state.homes[hostId];
   if (!view) return;
   if (hostOf(state) !== hostId) showHost(hostId);
   leaveDesk();
   const root = homeOf(hostId);
   const desk = desksOf(hostId, view).find((one) => one.id === id);
   const rows = desk ? rowsOf([desk]) : [];
   const key = deskKey(hostId, id);
   const pane = (stack: Route[]): Pane => ({ id: ++paneIds, stack });
   const old = left.get(key);
   const saved = keptOf(boards, hostId, (one) => deskAt(view, one) === id);
   let next: Pick<Board, 'panes' | 'at' | 'split'> | undefined;
   // A tab closed meanwhile leaves its tile empty. VI: Tab đã đóng trong lúc đó để lại ô trống.
   if (old) next = { ...old, panes: old.panes.map(({ id: own, stack }) => ({ id: own, stack: stack[1] && !tabOf(stack[1], view) && stack[1].name !== 'changes' ? [root] : stack })) };
   else if (saved) {
      const panes = saved.tabs.map((tab) => rows.find((row) => row.tab?.id === tab)).map((row) => pane(row ? stackOf(row.route) : [root]));
      next = { panes, at: saved.at, split: saved.split };
   }
   if (!next || next.panes.every(({ stack }) => stack.length === 1)) {
      const first = unshown((desk?.cards ?? []).map(({ route }) => route), []).slice(0, most).map((route) => pane(stackOf(route)));
      next = { panes: first.length ? first : [pane([root])], at: 0, split: EVEN };
   }
   set({ board: { ...next, desk: id, zoom: false }, stack: next.panes[next.at].stack, turn: undefined, ...(state.project && { project: id }) });
}

// The first desk of a visit. What was opened before, as from a notification, is shown on its own desk instead.
// VI: Bàn đầu tiên của lần mở app. Thứ đã mở từ trước, như từ thông báo, thì được hiện trên bàn của chính nó.
export function startDesk(hostId: string, shown: string) {
   // From a window that was as small as a phone: the page of a desk has its place beside the tiles. VI: Từ cửa sổ vốn nhỏ như điện thoại: trang của
   // VI: một bàn có chỗ riêng cạnh các ô.
   const page = state.stack.find(({ name }) => name === 'project') as { desk: string } | undefined;
   const open = state.stack.filter(({ name }) => name !== 'project');
   const at = open.findIndex((route) => tabOf(route, state.homes[hostId]));
   const last = Object.entries(boards).filter(([key]) => key.startsWith(`${hostId}:`)).sort(([, one], [, other]) => other.used - one.used)[0]?.[0].slice(hostId.length + 1);
   const lastDesk = last && deskAt(state.homes[hostId], last);
   const there = desksOf(hostId, state.homes[hostId]!).some(({ id }) => id === lastDesk);
   openDesk(hostId, (at > 0 && deskOf(open[at])) || page?.desk || (there && lastDesk) || shown);
   if (page) set({ project: page.desk });
   if (at > 0) show(open[at] as Tab);
   else if (open.length > 1) set({ stack: open });
}

export function chooseTile(at: number) {
   const { board, stack } = state;
   if (at === board.at || !board.panes[at]) return;
   const own = settled(stack);
   set({ stack: board.panes[at].stack, board: { ...board, at, panes: board.panes.map((pane, index) => (index === board.at ? { ...pane, stack: own } : pane)) }, turn: undefined });
}
// More tiles get what the desk has and none shows yet; with fewer, the chosen one stays. VI: Thêm ô thì lấy những gì bàn có mà chưa ô nào hiện; bớt ô thì ô đang chọn ở lại.
export function setTiles(count: number) {
   const { board } = state;
   const hostId = hostOf(state);
   const view = state.homes[hostId ?? ''];
   if (!hostId || count < 1 || count > MOST_TILES) return;
   const chosen = board.panes[board.at];
   let panes = board.panes;
   if (count < panes.length) {
      panes = panes.slice(0, count);
      if (!panes.includes(chosen)) panes = [...panes.slice(0, -1), chosen];
   }
   const free = view ? unshown((desksOf(hostId, view).find(({ id }) => id === board.desk)?.cards ?? []).map(({ route }) => route), panes) : [];
   while (panes.length < count) panes = [...panes, { id: ++paneIds, stack: free.length ? stackOf(free.shift()!) : [homeOf(hostId)] }];
   set({ board: { ...board, panes, at: panes.indexOf(chosen), zoom: false } });
}
export function swapTiles(one: number, other: number) {
   const { board } = state;
   const panes = [...board.panes];
   if (one === other || !panes[one] || !panes[other]) return;
   [panes[one], panes[other]] = [panes[other], panes[one]];
   set({ board: { ...board, panes, at: panes.indexOf(board.panes[board.at]) } });
}
export const zoomTile = () => set(({ board }) => ({ board: { ...board, zoom: !board.zoom && board.panes.length > 1 } }));
export const setSplit = (split: Split) => set(({ board }) => ({ board: { ...board, split } }));
export const toggleList = () => (besideNow() ? void setSettings({ noList: !state.settings.noList }) : set({ drawer: !state.drawer }));
export const closeDrawer = () => set({ drawer: undefined });
// Brings the list and its search. VI: Mở danh sách cùng ô tìm của nó.
export function find() {
   if (besideNow()) void setSettings({ noList: false });
   else set({ drawer: true });
   set({ finding: true });
}
export const found = () => set({ finding: undefined });
export const showKeys = (keys?: boolean) => set({ keys });
export const setDrag = (drag?: Drag) => set({ drag });
// Lets go of what the finger carries. VI: Thả thứ ngón tay đang mang.
export function drop() {
   const { drag } = state;
   set({ drag: undefined });
   if (drag?.over === undefined) return;
   if (drag.tile !== undefined) return swapTiles(drag.tile, drag.over);
   chooseTile(drag.over);
   if (!drag.tab) return;
   // One that another tile shows changes places with this one; one of another desk brings its desk. VI: Tab đang hiện ở ô khác thì đổi chỗ với ô này; tab của bàn khác thì mở bàn đó.
   const { panes, at } = state.board;
   swapTiles(panes.findIndex(({ stack }) => holds(settled(stack), drag.tab!)), at);
   chooseTile(at);
   show(drag.tab);
}

// A phone on its side: too low for a header, a row of tabs and a message box one over the other, so they share rows. A tablet is
// higher, and a split screen may be wider than high without having the width.
// VI: Điện thoại nằm ngang: quá thấp để đầu trang, dải tab và ô nhập nằm chồng lên nhau, nên chúng nằm chung hàng. Máy tính bảng cao
// VI: hơn, còn màn hình chia đôi có thể rộng hơn cao mà vẫn không đủ rộng.
export function useSide() {
   return isSide(useWindowDimensions());
}

// The one rule of Back: up one page, and from the first screen out of the app, for which false lets Android act.
// VI: Quy tắc duy nhất của Back: lên một trang, và từ màn đầu tiên thì rời app, khi đó trả false để Android xử lý.
export const back = () => {
   if (state.locked) return false;
   if (onTablet()) {
      const { board, stack } = state;
      if (state.drawer) return set(state.project ? { project: undefined } : { drawer: undefined }), true;
      // The tab of a tile stays in it. VI: Tab của một ô thì ở lại trong ô.
      if (!fills(stack) && stack.length < 3) {
         if (board.zoom) return set({ board: { ...board, zoom: false } }), true;
         // The page beside goes back to the list. VI: Trang nằm bên cạnh quay về danh sách.
         if (!state.project || state.settings.noList || !besideNow()) return false;
         return closeProject(), true;
      }
   }
   if (state.stack.length === 1) return false;
   set((now) => ({ stack: now.stack.slice(0, -1), turn: undefined }));
   return true;
};

// Back to a page that is open further down; nothing happens when there is none. VI: Về một trang đang mở ở bên dưới; không có thì không làm gì.
export const backTo = (name: Route['name']) =>
   set(({ stack }) => {
      const at = stack.findLastIndex((route) => route.name === name);
      return at < 0 ? {} : { stack: stack.slice(0, at + 1), turn: undefined };
   });

// A pairing link fills the code in, on the pairing screen if it is there already. VI: Link ghép đôi điền sẵn mã, ngay trên màn ghép đôi nếu đang ở đó.
export const pairWith = (code: string) => (touch(), state.stack.at(-1)?.name === 'pair' ? set((now) => ({ stack: [...now.stack.slice(0, -1), { name: 'pair', code }], turn: undefined })) : navigate({ name: 'pair', code }));

// Opens a chat with `kind` as its agent, or a terminal, on a desk of the computer and shows it. The computer lists the tab once its window has
// saved it. VI: Mở một chat với agent `kind`, hoặc một terminal, trên một bàn của máy tính rồi hiện nó. Máy tính liệt kê tab sau khi cửa sổ đã lưu nó.
export async function openTab(hostId: string, place: string, kind: string, title: string) {
   const made = await call<{ chatId?: string; ptyId?: string }>(hostId, 'mobile.openTab', place, kind);
   setTimeout(() => refresh(hostId, 0), 1000);
   if (made.ptyId) show({ name: 'terminal', hostId, ptyId: made.ptyId, title });
   else openPlace(hostId, place, made.chatId);
   return made;
}

// Shows a chat, or the first one of its place when none is named. VI: Hiện một chat, hoặc chat đầu tiên ở nơi đó khi không nêu chat nào.
export const openPlace = (hostId: string, worktreeId: string, chatId?: string) => show({ name: 'session', hostId, worktreeId, tabId: chatId });

export const ask = (hostId: string, need: NeedItem) => set(({ asking }) => ({ asking: { hostId, key: needKey(need), all: asking?.all } }));
export const askAll = () => set({ asking: { all: true } });
// Leaves a request: back to the list it came from, else the sheet closes. VI: Rời một yêu cầu: về danh sách đã mở nó, không thì đóng bảng.
export const stopAsking = () => set(({ asking }) => ({ asking: asking?.key && asking.all ? { all: true } : undefined }));
export const endAsking = () => set({ asking: undefined });
// A link that opened the app, when it is a share. Android gives the same link again as the app is drawn anew, so it counts once.
// VI: Link đã mở app, khi đó là một lần chia sẻ. Android đưa lại đúng link đó khi app được vẽ lại, nên chỉ tính một lần.
let lastShare = '';
export function share(link: string) {
   const images = sharedImages(link);
   if (!images || link === lastShare) return;
   lastShare = link;
   if (images.length) set({ shared: images, opening: undefined, asking: undefined });
   else toast(t('This image could not be read.'));
}
export const endSharing = () => set({ shared: undefined });
export const setLocked = (locked: boolean) => set({ locked });
export const toast = (text: string) => set({ toast: { text } });
export const clearToast = () => set({ toast: undefined });

// ---- Computers. VI: Máy tính.

const links = new Map<string, Link>();
const listeners = new Map<string, Set<(channel: string, values: unknown[]) => void>>();
const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();
let onNews: (hostId: string, before: HomeView | undefined, after: HomeView) => void = () => {};
let onResult: (hostId: string, result: ResultItem) => void = () => {};

// Notifications hook in here. VI: Thông báo gắn vào đây.
export function watchNews(
   news: typeof onNews,
   result: typeof onResult
) {
   onNews = news;
   onResult = result;
}

const saveHosts = () => SecureStore.setItemAsync(HOSTS_KEY, JSON.stringify(state.hosts));

// Kept when a computer comes, when it goes, when the app leaves the screen, and when another number of requests waits there, for the
// person who opens the app while it is away. Only the number is kept, never what they ask.
// VI: Được lưu khi máy tính kết nối, khi nó mất kết nối, khi app rời màn hình, và khi số yêu cầu đang chờ ở đó thay đổi, cho người mở
// VI: app lúc máy đang vắng. Chỉ lưu con số, không bao giờ lưu nội dung yêu cầu.
const seen = (ids: string[]) => {
   if (!ids.length) return;
   set((now) => ({ hosts: now.hosts.map((one) => (ids.includes(one.id) ? { ...one, lastSeen: Date.now(), waiting: now.homes[one.id]?.needs.length ?? one.waiting } : one)) }));
   void saveHosts();
};
AppState.addEventListener('change', (now) => now === 'background' && seen(state.hosts.filter(({ id }) => state.status[id] === 'online').map(({ id }) => id)));

// Asked of the system: a failed connection reads the same whether the phone or the computer is the one that is away.
// VI: Hỏi hệ thống: một kết nối hỏng thì đọc giống hệt nhau, dù bên vắng mặt là điện thoại hay máy tính.
const heard = ({ isConnected }: NetworkState) => state.noNetwork !== (isConnected === false) && set({ noNetwork: isConnected === false });
addNetworkStateListener(heard);
void getNetworkStateAsync().then(heard, () => {});

export const hostName = (host?: Pairing) => host?.label || host?.name || '';

function connect(pairing: Pairing, ticket?: string): Promise<Outcome> {
   links.get(pairing.id)?.close();
   const link = new Link(
      pairing,
      (channel, values) => {
         if (channel === 'mobile:result') {
            const result = values[0] as ResultItem;
            onResult(pairing.id, result);
            // A finished turn joins Earlier at once when Activity is loaded. VI: Lượt vừa xong vào Earlier ngay khi Activity đã tải.
            set((now) => {
               const list = now.activity[pairing.id];
               return list ? { activity: { ...now.activity, [pairing.id]: { ...list, earlier: [result, ...list.earlier] } } } : {};
            });
         }
         if (channel === 'ai:chat:state') {
            const [chatId, chat] = values as [string, { turnStartedAt?: number }?];
            set(({ started }) => (started[pairing.id]?.[chatId] === chat?.turnStartedAt ? {} : { started: { ...started, [pairing.id]: { ...started[pairing.id], [chatId]: chat?.turnStartedAt } } }));
         }
         if (
            channel === 'ai:chat:state' ||
            channel === 'ai:automations:changed' ||
            // Its name in Flowie Desktop up to 0.46.1. VI: Tên của nó trong Flowie Desktop tới 0.46.1.
            channel === 'ai:bots:changed' ||
            channel === 'ai:pty:exit' ||
            channel === 'ai:agent:status' ||
            channel === 'flow:changed' ||
            channel === 'mobile:result' ||
            channel === 'mobile:changed' ||
            (channel === 'ai:chat:record' && (values[1] as { kind?: string })?.kind === 'approval')
         ) {
            refresh(pairing.id);
         }
         if (channel === 'ai:theme:changed') void loadTheme(pairing.id);
         for (const listen of listeners.get(pairing.id) ?? []) listen(channel, values);
      },
      (status) => {
         if (state.status[pairing.id] === 'online') seen([pairing.id]);
         set((now) => ({ status: { ...now.status, [pairing.id]: status } }));
         if (status === 'online') {
            // Turns may have ended and begun unseen. VI: Có thể đã có lượt kết thúc và bắt đầu mà điện thoại không thấy.
            set(({ started }) => ({ started: { ...started, [pairing.id]: undefined } }));
            refresh(pairing.id, 0);
            void loadTheme(pairing.id);
            sendWatch(pairing.id);
            seen([pairing.id]);
         }
      },
      // Saved by `seen`, as the computer comes online right after. VI: Được `seen` lưu, vì ngay sau đó máy tính thành online.
      (endpoints) => set((now) => ({ hosts: now.hosts.map((one) => (one.id === pairing.id ? { ...one, endpoints } : one)) }))
   );
   links.set(pairing.id, link);
   return link.connect(ticket);
}

export async function load() {
   // What cannot be read, or was damaged, counts as never saved, so the app always opens.
   // VI: Thứ không đọc được hoặc bị hỏng thì coi như chưa từng lưu, để app luôn mở được.
   const [saved, old, settings, update, drafts, place, looks, desks] = await Promise.all(
      [HOSTS_KEY, OLD_KEY, SETTINGS_KEY, UPDATE_KEY, DRAFTS_KEY, LAST_KEY, THEMES_KEY, BOARDS_KEY].map((key) => SecureStore.getItemAsync(key).catch(() => null))
   );
   let hosts = (parsed<Pairing[]>(saved, true) ?? []).filter((one) => one?.id && Array.isArray(one.endpoints));
   const first = parsed<Omit<Pairing, 'id' | 'pairedAt'>>(old);
   // The single pairing of version 0.1 becomes the first computer. VI: Lần ghép đôi duy nhất của bản 0.1 thành máy đầu tiên.
   if (!hosts.length && first) {
      hosts = [{ ...first, id: 'first', pairedAt: Date.now() }];
      await SecureStore.setItemAsync(HOSTS_KEY, JSON.stringify(hosts));
      await SecureStore.deleteItemAsync(OLD_KEY);
   }
   // An option added since these were saved keeps its default. VI: Tuỳ chọn có thêm sau khi lưu thì giữ mặc định.
   const kept = parsed<Partial<Settings>>(settings) ?? {};
   // Up to 0.18.1 "System" was the default; following the computer is now. VI: Tới 0.18.1 mặc định là "Hệ thống"; nay là theo máy tính.
   if (kept.theme === 'system') kept.theme = 'desk';
   setLanguage(kept.language ?? 'en');
   boards = keptFrom(parsed(desks));
   const checked = parsed<UpdateCheck>(update) ?? state.update;
   const words = Object.entries(parsed<Record<string, unknown>>(drafts) ?? {}).filter((one): one is [string, string] => typeof one[1] === 'string');
   // A notification or a pairing link may already have opened something. VI: Thông báo hoặc link ghép đôi có thể đã mở thứ gì đó.
   const [given] = state.stack;
   const known = (id?: string) => hosts.find((host) => host.id === id);
   const shown = known(parsed<{ hostId?: string }>(place)?.hostId) ?? hosts[0];
   const pairing: Route | undefined = given.name === 'pair' && (given.code || !shown) ? given : shown ? undefined : { name: 'pair' };
   if (given.name !== 'home' || !known(given.hostId)) set({ stack: [...(shown ? [homeOf(shown.id)] : []), ...(pairing ? [pairing] : [])] });
   set({
      loaded: true,
      locked: !!kept.lock?.on,
      hosts,
      themes: Object.fromEntries(Object.entries(parsed<Record<string, unknown>>(looks) ?? {}).map(([id, theme]) => [id, themeFrom(theme)])),
      drafts: Object.fromEntries(words.map(([key, text]) => [key, { text, images: [] }])),
      // The version found last time may be the one now installed. VI: Bản tìm thấy lần trước có thể chính là bản đang cài.
      update: checked.found && !isNewer(checked.found.version, expo.version) ? { ...checked, found: undefined } : checked,
      settings: { ...state.settings, ...kept, notify: { ...state.settings.notify, ...kept.notify } },
   });
   for (const host of hosts) void connect(host);
   if (!hosts.length && !kept.toldProjects) void setSettings({ toldProjects: true });
   // Installed or gone: its APK only takes room now. VI: Đã cài hoặc không còn: APK của nó giờ chỉ chiếm chỗ.
   if (!state.update.found) dropApk();
   void checkUpdate();
}

// iOS asks once whether the app may reach the local network, and after a "no" it only fails like a computer that is off.
// VI: iOS chỉ hỏi một lần app có được vào mạng nội bộ không; nếu từ chối thì lỗi trông giống hệt máy tính đang tắt.
export const localNetworkHint = () =>
   Platform.OS === 'ios' ? ' ' + t('Also check that Flowie AI is on in Settings → Privacy & Security → Local Network.') : '';

// Pairs with a new computer; it is kept only when the computer welcomes this phone.
// VI: Ghép đôi với máy mới; chỉ giữ lại khi máy tính chào điện thoại này.
export async function pair(code: string): Promise<{ hostId?: string; problem?: string }> {
   let made: ReturnType<typeof pairingFrom>;
   try {
      made = pairingFrom(code);
   } catch (cause) {
      return {
         problem: /expired/i.test(String((cause as Error).message))
            ? t('Code expired after 10 minutes. Generate a new code on your computer and scan it.')
            : t('Invalid pairing code. Scan the code in AI Workspace → Mobile.'),
      };
   }
   set((now) => ({ hosts: [...now.hosts, made.pairing] }));
   const outcome = await connect(made.pairing, made.ticket);
   if (outcome === 'welcome') {
      // Paired again, a computer takes the place of its earlier pairing and keeps the name given here.
      // VI: Ghép lại thì máy thay cho lần ghép trước của chính nó và giữ tên đã đặt ở đây.
      const before = state.hosts.filter(({ id, desktopKey }) => id !== made.pairing.id && desktopKey === made.pairing.desktopKey);
      const label = before.find((one) => one.label)?.label;
      if (label) set((now) => ({ hosts: now.hosts.map((one) => (one.id === made.pairing.id ? { ...one, label } : one)) }));
      for (const { id } of before) await forget(id);
      await saveHosts();
      return { hostId: made.pairing.id };
   }
   links.get(made.pairing.id)?.close();
   links.delete(made.pairing.id);
   set((now) => ({ hosts: now.hosts.filter(({ id }) => id !== made.pairing.id) }));
   return {
      problem:
         outcome === 'refused'
            ? t('Code already used or expired. Generate a new code on your computer and scan it.')
            : t('Cannot reach {0} (tried {1}). Check Wi-Fi or Tailscale and allow Flowie through the firewall.', made.pairing.name, made.pairing.endpoints.map((one) => one.replace(/^wss?:\/\//, '')).join(', ')) + localNetworkHint(),
   };
}

export async function forget(hostId: string) {
   links.get(hostId)?.close();
   links.delete(hostId);
   set((now) => ({
      hosts: now.hosts.filter(({ id }) => id !== hostId),
      homes: { ...now.homes, [hostId]: undefined },
      sessions: { ...now.sessions, [hostId]: undefined },
      drafts: Object.fromEntries(Object.entries(now.drafts).filter(([key]) => !key.startsWith(`${hostId}:`))),
      rooms: Object.fromEntries(Object.entries(now.rooms).filter(([key]) => !key.startsWith(`${hostId}:`))),
      threads: Object.fromEntries(Object.entries(now.threads).filter(([key]) => !key.startsWith(`${hostId}:`))),
   }));
   if (state.stack.some((route) => 'hostId' in route && route.hostId === hostId)) {
      if (state.hosts[0]) showHost(state.hosts[0].id);
      else set({ stack: [{ name: 'pair' }], turn: undefined });
   }
   saveDrafts();
   for (const key of left.keys()) if (key.startsWith(`${hostId}:`)) left.delete(key);
   boards = Object.fromEntries(Object.entries(boards).filter(([key]) => !key.startsWith(`${hostId}:`)));
   await SecureStore.setItemAsync(BOARDS_KEY, JSON.stringify(boards)).catch(() => {});
   await clearCommands(hostId);
   await saveHosts();
}

export async function rename(hostId: string, label: string) {
   set((now) => ({ hosts: now.hosts.map((one) => (one.id === hostId ? { ...one, label: label.trim() || undefined } : one)) }));
   await saveHosts();
}

export const reconnect = (hostId: string) => {
   const host = state.hosts.find(({ id }) => id === hostId);
   if (host) void connect(host);
};

// The connections of an app that is away, looked after from outside (live-watch.ts). VI: Các kết nối của app đang ở nền, được trông từ bên ngoài (live-watch.ts).
export const pulse = (skip: (hostId: string) => boolean) => [...links].forEach(([hostId, link]) => skip(hostId) || link.pulse() || reconnect(hostId));

// Why a message is back in the box. VI: Vì sao tin nhắn trở lại ô nhập.
export const notSent = (cause: Error) =>
   toast(cause instanceof LostAnswer ? t('The connection dropped. This may have been sent: look above before you send it again.') : t('Message not sent: {0} Your draft is saved.', cause.message));

export function call<T = unknown>(hostId: string, method: string, ...args: unknown[]) {
   const link = links.get(hostId);
   if (!link) return Promise.reject(new Error(t('Not paired.')));
   return link.call<T>(method, args);
}

// A call the computer does only once however often it is sent with the same `once`, as after an answer that got lost.
// VI: Lệnh mà máy tính chỉ làm một lần dù được gửi bao nhiêu lần với cùng `once`, như sau khi câu trả lời bị mất.
export const newOnce = () => toBase64(randomBytes(12));
export function callOnce<T = unknown>(hostId: string, once: string, method: string, ...args: unknown[]) {
   const link = links.get(hostId);
   return link ? link.call<T>(method, args, once) : Promise.reject(new Error(t('Not paired.')));
}

// Sends what was written and empties the box. VI: Gửi nội dung đã viết và xoá ô nhập.
export function sendDraft<T = unknown>(hostId: string, chatId: string, after: string | undefined, method: string, ...args: unknown[]) {
   const draft = state.drafts[`${hostId}:${chatId}`] ?? EMPTY_DRAFT;
   changeDraft(hostId, chatId, () => EMPTY_DRAFT);
   return sendMessage<T>(hostId, chatId, after, draft, method, ...args);
}

// Until the computer answers, the chat shows the message as on its way. If that fails, it is put in the box, before anything new
// there. Messages lost with one connection all fail in the same moment, so they are put back together, in the order they were written.
// VI: Tới khi máy tính trả lời, chat hiện tin là đang gửi. Nếu lỗi, tin vào ô nhập, đứng trước nội dung mới. Các tin mất cùng một
// VI: kết nối đều lỗi trong cùng một khoảnh khắc, nên được trả lại cùng nhau, đúng thứ tự đã viết.
let sends = 0;
const failed = new Map<string, Sending[]>();
export async function sendMessage<T = unknown>(hostId: string, chatId: string, after: string | undefined, { text, images, once = newOnce() }: Draft, method: string, ...args: unknown[]) {
   const key = `${hostId}:${chatId}`;
   const one: Sending = { id: ++sends, text: text.trim(), images, once, after };
   const link = links.get(hostId);
   const show = (change: (now: Sending[]) => Sending[]) => set(({ sending }) => ({ sending: { ...sending, [key]: change(sending[key] ?? []) } }));
   show((now) => [...now, one]);
   try {
      if (!link) throw new Error(t('Not paired.'));
      return await link.call<T>(method, args, once);
   } catch (cause) {
      failed.set(key, [...(failed.get(key) ?? []), one]);
      // The others that failed get their turn first. VI: Nhường lượt cho các tin khác cũng vừa lỗi.
      await null;
      const back = failed.get(key);
      failed.delete(key);
      if (!back) return;
      changeDraft(hostId, chatId, (now) => ({
         text: [...back.map((lost) => lost.text), now.text].filter(Boolean).join('\n'),
         images: [...back.flatMap((lost) => lost.images), ...now.images],
         once: now.text || now.images.length || back.length > 1 ? undefined : back[0].once,
      }));
      notSent(cause as Error);
   } finally {
      show((now) => now.filter((other) => other !== one));
   }
}

// The terminals and chats each computer's screens look at, and the terminals whose last lines a card shows (`tail`); the computer
// sends their streams only to a phone that looks, and is told again after every reconnect.
// VI: Các terminal và chat mà màn hình của từng máy đang xem, và các terminal mà thẻ hiện dòng cuối (`tail`); máy tính chỉ gửi luồng dữ liệu
// VI: của chúng cho điện thoại đang xem, và được báo lại sau mỗi lần kết nối lại.
const watching = new Map<string, Map<string, number>>();

function sendWatch(hostId: string) {
   const keys = [...(watching.get(hostId)?.keys() ?? [])];
   const ids = (kind: string) => keys.filter((key) => key.startsWith(`${kind}:`)).map((key) => key.slice(kind.length + 1));
   void call(hostId, 'mobile.watch', { ptys: ids('pty'), chats: ids('chat'), tails: ids('tail') }).catch(() => {});
}

export function watch(hostId: string, kind: 'pty' | 'chat' | 'tail', id: string) {
   const key = `${kind}:${id}`;
   const all = watching.get(hostId) ?? new Map<string, number>();
   watching.set(hostId, all);
   // The cards of a desk come and go together, so they are told of once. VI: Các thẻ của một bàn đến và đi cùng lúc, nên chỉ báo một lần.
   const send = () => (kind === 'tail' ? sendSoon(hostId) : sendWatch(hostId));
   all.set(key, (all.get(key) ?? 0) + 1);
   send();
   return () => {
      const left = (all.get(key) ?? 1) - 1;
      if (left > 0) all.set(key, left);
      else all.delete(key);
      send();
   };
}
const soon = new Set<string>();
function sendSoon(hostId: string) {
   if (soon.has(hostId)) return;
   soon.add(hostId);
   setTimeout(() => {
      soon.delete(hostId);
      sendWatch(hostId);
   }, 0);
}

// What waits for the person on every computer online; `place` names a computer other than the one on screen.
// VI: Những gì đang chờ người dùng trên mọi máy đang kết nối; `place` ghi tên máy nếu không phải máy đang xem.
export function useNeeds() {
   const hosts = useStore((now) => now.hosts);
   const status = useStore((now) => now.status);
   const homes = useStore((now) => now.homes);
   const shown = useStore(hostOf);
   const online = hosts.filter(({ id }) => status[id] === 'online');
   return online.flatMap((host) => (homes[host.id]?.needs ?? []).map((need) => ({ hostId: host.id, need, place: host.id === shown ? undefined : hostName(host) })));
}

// How many requests were waiting on each computer that is away now, so they do not vanish without a word.
// VI: Bao nhiêu yêu cầu đang chờ trên mỗi máy nay mất kết nối, để chúng không biến mất mà không ai nói gì.
export function useAway() {
   const hosts = useStore((now) => now.hosts);
   const status = useStore((now) => now.status);
   return hosts.flatMap((host) => {
      const count = host.waiting;
      return count && status[host.id] !== 'online' && status[host.id] !== 'refused' ? [{ id: host.id, name: hostName(host), count }] : [];
   });
}

// Closes a tab, on the computer too. Something still running in it is asked about first; its own screen leaves with it.
// VI: Đóng một tab, trên máy tính cũng đóng. Còn thứ đang chạy trong đó thì hỏi trước; màn của chính nó cũng rời đi.
export const closeTab = (tab: Closing) => (tab.busy ? askClose(tab) : void endTab(tab));
export async function endTab({ hostId, tree, tab }: Closing) {
   askClose();
   try {
      await call(hostId, 'mobile.closeTab', tree, tab.id);
   } catch (cause) {
      return toast(t('Could not close the tab: {0}', (cause as Error).message));
   }
   const cut = (stack: Route[]) => {
      const at = stack.findIndex((route) => 'hostId' in route && route.hostId === hostId && tabOf(route, state.homes[hostId])?.tab.id === tab.id);
      return at > 0 ? stack.slice(0, at) : stack;
   };
   const panes = state.board.panes.map((pane) => ({ ...pane, stack: cut(pane.stack) }));
   set((now) => ({ board: { ...now.board, panes }, stack: panes[now.board.at].stack, turn: undefined }));
   refresh(hostId, 0);
}
// What holding a tab offers; on a computer that cannot rename, that is only closing it. VI: Những gì có khi giữ một tab; máy tính không đổi tên được thì chỉ có đóng.
export const holdTab = (tab: Closing) => (state.homes[tab.hostId]?.renames ? set({ held: tab }) : askClose(tab));
export const askName = (tab: Closing) => set({ held: { ...tab, naming: true } });
export const letTabGo = () => set({ held: undefined });
// The computer says so itself once the name has changed. VI: Khi tên đã đổi, chính máy tính sẽ báo.
export const renameTab = ({ hostId, tree, tab }: Closing, name: string) =>
   call(hostId, 'mobile.renameTab', tree, tab.id, name).catch((cause: Error) => toast(t('Could not rename: {0}', cause.message)));

// Whether the computer skipped part of a stream while the phone was behind. VI: Máy tính có bỏ qua một phần luồng khi điện thoại tụt lại không.
export const resynced = (channel: string, values: unknown[], key: string) =>
   channel === 'mobile:resync' && Array.isArray(values[0]) && (values[0] as unknown[]).includes(key);

export function listen(hostId: string, handler: (channel: string, values: unknown[]) => void) {
   const all = listeners.get(hostId) ?? new Set();
   all.add(handler);
   listeners.set(hostId, all);
   return () => void all.delete(handler);
}

// The computer's home again, at most every 400 ms. VI: Lấy lại trang chính của máy, tối đa 400 ms một lần.
export function refresh(hostId: string, wait = 400) {
   // Timers stand still while the app is in the background, and a request is told only once this has loaded.
   // VI: Hẹn giờ đứng yên khi app chạy nền, mà yêu cầu chỉ được báo sau khi phần này tải xong.
   if (AppState.currentState !== 'active') return void loadHome(hostId);
   if (refreshTimers.has(hostId)) return;
   refreshTimers.set(
      hostId,
      setTimeout(() => {
         refreshTimers.delete(hostId);
         void loadHome(hostId);
      }, wait)
   );
}

// Everything of a computer again, for a person who pulled a list down; one that is not connected is tried again first.
// VI: Lấy lại mọi thứ của một máy, khi người dùng kéo danh sách xuống; máy chưa kết nối thì được thử lại trước.
export const reload = (hostId: string) => (state.status[hostId] === 'online' ? loadHome(hostId, true) : Promise.resolve(reconnect(hostId)));

// One at a time per computer; a change meanwhile loads it once more. VI: Mỗi máy một lần tải; có thay đổi trong lúc đó thì tải thêm một lần.
const loading = new Map<string, boolean>();
// `fresh` has the computer read every branch again, and tell when one differs. VI: `fresh` để máy tính đọc lại mọi nhánh, và báo khi có nhánh khác đi.
async function loadHome(hostId: string, fresh?: boolean): Promise<void> {
   if (loading.has(hostId)) return void loading.set(hostId, true);
   loading.set(hostId, false);
   try {
      const view = await call<HomeView>(hostId, 'mobile.home', undefined, { desks: true, projects: true, flows: true, rooms: true, ...(fresh && { fresh }) });
      const tooOld = isTooOld(view);
      if (tooOld !== !!state.tooOld[hostId]) set((now) => ({ tooOld: { ...now.tooOld, [hostId]: tooOld }, ...(tooOld && { homes: { ...now.homes, [hostId]: undefined } }) }));
      if (!tooOld) {
         const before = state.homes[hostId];
         // The shared desk is named in the phone's language. VI: Bàn chung mang tên theo ngôn ngữ của điện thoại.
         for (const tree of view.worktrees) if (tree.id === DESK) tree.name = tree.repo = t('Shared desk');
         view.needs = [...flowNeeds(view), ...roomNeeds(view), ...view.needs];
         set((now) => ({ homes: { ...now.homes, [hostId]: view } }));
         if (view.needs.length !== (state.hosts.find(({ id }) => id === hostId)?.waiting ?? 0)) seen([hostId]);
         onNews(hostId, before, view);
      }
   } catch {
      // The link says it is offline by itself. VI: Kết nối tự báo mất mạng.
   }
   const again = loading.get(hostId);
   loading.delete(hostId);
   if (again) refresh(hostId);
}

// The computer's agent sessions, in Flowie and outside it. VI: Các phiên agent của máy, trong Flowie và bên ngoài.
export async function loadSessions(hostId: string) {
   try {
      const sessions = await call<PhoneSession[]>(hostId, 'mobile.sessions', '');
      set((now) => ({ sessions: { ...now.sessions, [hostId]: sessions } }));
   } catch (cause) {
      if (isOld(cause)) set((now) => ({ sessions: { ...now.sessions, [hostId]: 'old' } }));
   }
}

export async function loadActivity(hostId: string) {
   const activity = await call<{ todo: NeedItem[]; earlier: ResultItem[] }>(hostId, 'mobile.activity');
   set((now) => ({ activity: { ...now.activity, [hostId]: activity } }));
}

// Reads on in the room of a PM, or with `job` in one job of it, from the last line known; what was read stays when the computer is gone. One reading
// at a time; a wish meanwhile reads once more. VI: Đọc tiếp phòng PM, hoặc có `job` là một việc của phòng, từ dòng cuối đã biết; phần đã đọc vẫn còn khi mất máy tính. Mỗi
// VI: lúc một lần đọc; có yêu cầu trong lúc đó thì đọc thêm một lần.
export const saidKey = (hostId: string, desk: string, job = '') => `${hostId}:${desk}${job && ` ${job}`}`;
const reading = new Map<string, boolean>();
export async function readRoom(hostId: string, desk: string, job?: string): Promise<void> {
   const key = saidKey(hostId, desk, job);
   if (reading.has(key)) return void reading.set(key, true);
   reading.set(key, false);
   const last = () => (job ? state.threads : state.rooms)[key]?.lines.at(-1)?.n ?? 0;
   const keep = <T extends { n: number }>(had: Said<T> | undefined, more: T[]): Said<T> => ({ lines: readOn(had?.lines, more), at: Date.now() });
   try {
      if (job) {
         const more = await call<PhoneJobLine[]>(hostId, 'mobile.job', desk, job, last());
         set(({ threads }) => ({ threads: { ...threads, [key]: keep(threads[key], more) } }));
      } else {
         const more = await call<PhoneRoomLine[]>(hostId, 'mobile.room', desk, last());
         set(({ rooms }) => ({ rooms: { ...rooms, [key]: keep(rooms[key], more) } }));
      }
   } catch (cause) {
      // While the computer is gone the room says so by itself. VI: Khi mất máy tính thì phòng tự báo.
      if (state.status[hostId] === 'online' && !(cause instanceof LostAnswer)) {
         const problem = isOld(cause) ? 'old' : problemText(cause);
         if (job) set(({ threads }) => ({ threads: { ...threads, [key]: { lines: threads[key]?.lines ?? [], at: threads[key]?.at ?? 0, problem } } }));
         else set(({ rooms }) => ({ rooms: { ...rooms, [key]: { lines: rooms[key]?.lines ?? [], at: rooms[key]?.at ?? 0, problem } } }));
      }
   }
   const again = reading.get(key);
   reading.delete(key);
   if (again) return readRoom(hostId, desk, job);
}
// Opens the room of a PM, or leads the one that is already open to a card. VI: Mở phòng PM, hoặc đưa phòng đang mở tới một thẻ.
export function openRoom(hostId: string, desk: string, card?: string, job?: string) {
   const at = state.stack.findIndex((route) => route.name === 'room' && route.hostId === hostId && route.desk === desk);
   if (at > 0) set(({ stack }) => ({ stack: stack.slice(0, at), turn: undefined }));
   navigate({ name: 'room', hostId, desk, card, ...(!card && job && { job }) });
}

// An older desktop answers "Not allowed." for a method it does not know. VI: Desktop cũ trả lời "Not allowed." cho method nó chưa biết.
export const isOld = (cause: unknown) => (cause as Error)?.message === 'Not allowed.';

// The computer's theme, kept so the app opens in it. One this app cannot read counts as none. VI: Theme của máy tính, được giữ để app mở ra đúng theme đó. Theme app không đọc được thì coi như không có.
const themeFrom = (given: unknown) => checkTheme(given, undefined, true).theme ?? null;
async function loadTheme(hostId: string) {
   const theme = await call(hostId, 'mobile.theme').then(themeFrom, (cause) => (isOld(cause) ? null : undefined));
   if (theme === undefined || JSON.stringify(theme) === JSON.stringify(state.themes[hostId])) return;
   set((now) => ({ themes: { ...now.themes, [hostId]: theme } }));
   await SecureStore.setItemAsync(THEMES_KEY, JSON.stringify(Object.fromEntries(state.hosts.map(({ id }) => [id, state.themes[id]])))).catch(() => {});
}

export async function loadUsage(hostId: string, asked = false) {
   try {
      const usage = await call<PhoneUsage[]>(hostId, 'mobile.usage', asked);
      set((now) => ({ usage: { ...now.usage, [hostId]: usage } }));
   } catch (cause) {
      if (isOld(cause)) set((now) => ({ usage: { ...now.usage, [hostId]: 'old' } }));
   }
}

export async function setSettings(change: Partial<Settings>) {
   if (change.language) setLanguage(change.language);
   set((now) => ({ settings: { ...now.settings, ...change } }));
   await SecureStore.setItemAsync(SETTINGS_KEY, JSON.stringify(state.settings));
}

export const rememberCommand = (hostId: string, text: string) =>
   setSettings({ commands: [{ hostId, text, at: Date.now() }, ...state.settings.commands.filter((one) => one.hostId !== hostId || one.text !== text)].slice(0, 50) });
export const clearCommands = (hostId: string) => setSettings({ commands: state.settings.commands.filter((one) => one.hostId !== hostId) });

// Looks for a newer app: when it is time, or now when the person asks. A failed look keeps what was found before.
// VI: Tìm bản app mới hơn: khi đến lúc, hoặc ngay khi người dùng yêu cầu. Lần tìm bị lỗi giữ kết quả đã có trước đó.
export async function checkUpdate(asked = false) {
   // On iOS TestFlight brings new versions. VI: Trên iOS, TestFlight lo việc cập nhật.
   if (Platform.OS !== 'android' || state.checking || (!asked && !isDue(state.update))) return;
   set({ checking: true });
   const looked: Partial<UpdateCheck> = await findUpdate(expo.version, github).then(
      (found) => ({ found, failed: false }),
      () => ({ failed: true })
   );
   set((now) => ({ checking: false, update: { ...now.update, ...looked, checkedAt: Date.now() } }));
   await SecureStore.setItemAsync(UPDATE_KEY, JSON.stringify(state.update));
}

// The browser downloads the APK and Android asks before installing it. VI: Trình duyệt tải APK và Android hỏi trước khi cài.
export const downloadInBrowser = (url: string) => void Linking.openURL(url).catch((cause: Error) => toast(t('Could not open the download: {0}', cause.message)));

// One name for every version, so an older download is written over. VI: Một tên cho mọi phiên bản, nên bản tải cũ bị ghi đè.
const apk = () => new File(Paths.cache, 'flowie-update.apk');
function dropApk() {
   try {
      if (apk().exists) apk().delete();
   } catch {
      // Android clears the cache itself when room runs out. VI: Android tự dọn cache khi hết chỗ.
   }
}

// Downloads the newer app and hands it to Android's installer, which asks the person and refuses an APK signed with another key.
// The file must hash to what GitHub published, or it is thrown away. One already here in full is used again: Android may close
// the app when the person first lets it install apps, and they then press Update once more.
// VI: Tải bản app mới rồi đưa cho trình cài đặt của Android; trình này hỏi người dùng và từ chối APK ký bằng khoá khác. File phải
// VI: khớp mã băm GitHub công bố, không thì bị bỏ. File đã tải đủ thì được dùng lại: Android có thể đóng app khi người dùng lần
// VI: đầu cho phép app cài ứng dụng, và họ sẽ bấm Cập nhật lần nữa.
export async function installUpdate() {
   const { found } = state.update;
   if (!found || state.fetching !== undefined) return;
   if (Platform.OS !== 'android' || !found.sha256) return downloadInBrowser(found.url);
   set({ fetching: 0 });
   try {
      const file = apk();
      const isRight = async () => file.exists && (await file.digest('SHA-256')) === found.sha256;
      if (!(await isRight())) {
         await File.createDownloadTask(found.url, file, {
            onProgress: ({ bytesWritten, totalBytes }) => {
               const percent = totalBytes > 0 ? Math.floor((100 * bytesWritten) / totalBytes) : 0;
               // Nothing after the end, or the button would stay busy. VI: Không nhận gì sau khi đã xong, nếu không nút sẽ bận mãi.
               if (state.fetching !== undefined && state.fetching !== percent) set({ fetching: percent });
            },
         })
            .downloadAsync()
            .catch(() => {
               // The module names its own functions in the error, which helps nobody. VI: Lỗi của module nêu tên hàm của nó, không giúp gì cho người dùng.
               throw new Error(t('the download did not finish. Check the network and the free space, then try again.'));
            });
         if (!(await isRight())) {
            dropApk();
            throw new Error(t('the file is not the one that was released.'));
         }
      }
      // Android lets no app open a screen from the background. VI: Android không cho app mở màn hình khi đang ở nền.
      if (AppState.currentState !== 'active') {
         await new Promise<void>((done) => {
            const front = AppState.addEventListener('change', (now) => {
               if (now !== 'active') return;
               front.remove();
               done();
            });
         });
      }
      await file.preview({ mimeType: 'application/vnd.android.package-archive' });
   } catch (cause) {
      toast(t('Could not update the app: {0}', (cause as Error).message));
   } finally {
      set({ fetching: undefined });
   }
}

export async function dismissUpdate() {
   set((now) => ({ update: { ...now.update, dismissed: now.update.found?.version } }));
   await SecureStore.setItemAsync(UPDATE_KEY, JSON.stringify(state.update));
}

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
import { AppState, Linking, Platform, useWindowDimensions } from 'react-native';
import { Link, pairingFrom, type LinkStatus, type Outcome, type Pairing, LostAnswer } from './link';
import { DESK, draftsToKeep, isTooOld, leadOf, parsed, sharedImages, tabOf } from './places';
import { needKey, randomBytes, toBase64, type HomeView, type NeedItem, type PhoneChange, type OverviewTab, type PhoneSession, type PhoneTask, type PhoneTaskColumn, type PhoneUsage, type ResultItem } from './protocol';
import { checkTheme, type Theme } from './theme-format.generated';
import { findUpdate, github, isDue, isNewer, type UpdateCheck } from './updates';
import { expo } from '../app.json';
import { setLanguage, t, type Language } from './words';

// The first of the stack is a computer's first screen, `home`, or pairing before there is one. What is opened lies over it: a `Tab` is
// something open on the computer or a place of it, and the other pages lead to one or belong to one. A worker lies over the chat that
// gave it its work, so Back goes there.
// VI: Đầu chồng là màn đầu tiên của một máy, `home`, hoặc màn ghép đôi khi chưa có máy nào. Thứ được mở nằm trên đó: `Tab` là một thứ đang mở trên
// VI: máy tính hoặc một nơi của máy, còn các trang khác dẫn tới hoặc thuộc về một tab. Worker nằm trên chat đã giao việc cho nó, nên Back về đó.
export type Tab =
   | { name: 'session'; hostId: string; worktreeId: string; tabId?: string }
   | { name: 'terminal'; hostId: string; ptyId: string; title: string }
   | { name: 'changes'; hostId: string; worktreeId: string; chatId?: string }
   | { name: 'files'; hostId: string; worktreeId: string }
   // A file open as a tile, by its path in the worktree; `line` is one to show at once; `tile` is one the phone only names, such as a web page.
   // VI: File đang mở thành ô, theo đường dẫn trong worktree; `line` là dòng cần hiện ngay; `tile` là ô mà điện thoại chỉ gọi tên được, như một trang web.
   | { name: 'file'; hostId: string; worktreeId: string; path: string; line?: number }
   | { name: 'tile'; hostId: string; worktreeId: string; tabId: string }
   // `commit` is the commit a file is shown from, else it is the worktree's own change.
   // `files` is the list it was opened from, to go through one after another.
   // VI: `commit` là commit chứa file đang xem, không có thì là thay đổi của chính worktree. `files` là danh sách đã mở nó, để xem lần lượt.
   | { name: 'diff'; hostId: string; worktreeId: string; chatId?: string; file: PhoneChange; staged: boolean; commit?: string; files?: PhoneChange[] };
export type Route =
   | Tab
   | { name: 'home'; hostId: string }
   | { name: 'sessions'; hostId: string }
   | { name: 'read'; hostId: string; session: PhoneSession }
   | { name: 'usage'; hostId: string }
   | { name: 'automations'; hostId: string }
   | { name: 'tasks'; hostId: string; worktreeId?: string }
   // As the list had it, to show while the rest is read. VI: Đúng như danh sách đang có, để hiện trong lúc đọc phần còn lại.
   | { name: 'task'; hostId: string; worktreeId: string; task: PhoneTask; status: Pick<PhoneTaskColumn, 'name' | 'category' | 'color'> }
   | { name: 'pair'; code?: string }
   | { name: 'commit'; hostId: string; worktreeId: string; hash: string }
   | { name: 'settings' }
   | { name: 'look' };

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
   // `quiet`: nothing while its computer is in use. VI: `quiet`: không báo gì khi máy tính đó đang được dùng.
   notify: { needs: boolean; done: boolean; failed: boolean; quiet: boolean };
   // `after` is in minutes away from the app. VI: `after` là số phút đã rời app.
   lock: { on: boolean; after: number };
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
};
// `once` is the id of a message that may have arrived though its answer did not; it goes with the message when sent again.
// VI: `once` là id của tin có thể đã tới nơi dù câu trả lời không về; nó đi cùng tin đó khi gửi lại.
export type Draft = { text: string; images: DraftImage[]; once?: string };
// A message on its way; `after` is the newest one of the person that the chat showed when it was sent.
// VI: Tin đang được gửi; `after` là tin mới nhất của người dùng mà chat đang hiện lúc gửi.
export type Sending = Draft & { id: number; after?: string };

export type Closing = { hostId: string; tree: string; tab: OverviewTab; title: string; busy: boolean };

type State = {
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
   stack: Route[];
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

let state: State = {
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
   settings: { theme: 'desk', effects: true, haptics: true, face: 'mono', chatText: 'medium', language: 'en', terminalSize: 12, terminalLive: false, saved: [], commands: [], notify: { needs: true, done: true, failed: false, quiet: true }, lock: { on: false, after: 5 } },
   stack: [{ name: 'pair' }],
   sessions: {},
   started: {},
   update: { checkedAt: 0 },
   checking: false,
};
const watchers = new Set<() => void>();
const set = (change: Partial<State> | ((now: State) => Partial<State>)) => {
   state = { ...state, ...(typeof change === 'function' ? change(state) : change) };
   for (const watch of watchers) watch();
};
export const getState = () => state;
export function useStore<T>(pick: (now: State) => T) {
   return useSyncExternalStore(
      (watch) => {
         watchers.add(watch);
         return () => void watchers.delete(watch);
      },
      () => pick(state)
   );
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
   set({ stack: [homeOf(hostId)], turn: undefined });
   void SecureStore.setItemAsync(LAST_KEY, JSON.stringify({ hostId })).catch(() => {});
};
// Shows a tab over its computer's first screen, and a worker over the chat it works for. A page already there stays as it is.
// VI: Hiện một tab trên màn đầu tiên của máy chứa nó, và một worker trên chat mà nó làm việc cho. Trang vốn đang ở đó thì giữ nguyên.
export function show(tab: Tab) {
   const { hostId } = tab;
   const lead = tab.name === 'session' ? leadOf(state.homes[hostId], tab.tabId) : undefined;
   if (hostOf(state) !== hostId || state.stack[0].name !== 'home') showHost(hostId);
   const pages: Route[] = [...(lead ? [{ name: 'session' as const, hostId, ...lead }] : []), tab];
   set(({ stack }) => ({ stack: [stack[0], ...pages.map((page) => stack.find((one) => JSON.stringify(one) === JSON.stringify(page)) ?? page)], turn: undefined }));
}
// The tile beside takes the place of the one on top. VI: Ô bên cạnh thay chỗ ô trên cùng.
export const turnTo = (tab: Tab, turn: 1 | -1) => set(({ stack }) => ({ stack: [...stack.slice(0, -1), tab], turn }));
// Puts a page over what is on screen. VI: Đặt một trang lên trên những gì đang xem.
export const navigate = (route: Route) => set((now) => ({ stack: [...now.stack, route], turn: undefined }));
// `task` is one to give to the agent of a new worktree. VI: `task` là task sẽ giao cho agent của worktree mới.
export const openNew = (place?: string, tree?: boolean, task?: { id: string; title: string }) => set({ opening: { place, tree, task } });
export const endOpening = () => set({ opening: undefined });
export const askClose = (closing?: Closing) => set({ closing });

// From this size on, a tablet, the first screen stays open beside what was opened from it. A phone on its side is as wide but too low
// for it: at most 480 dp or so, while a small tablet keeps about 550 beside its system bars.
// VI: Từ cỡ này, tức máy tính bảng, màn đầu tiên luôn mở bên cạnh thứ được mở từ nó. Điện thoại nằm ngang cũng rộng như thế nhưng quá thấp: cao
// VI: nhất khoảng 480 dp, còn máy tính bảng nhỏ vẫn còn chừng 550 sau khi trừ các thanh hệ thống.
export function useWide() {
   const { width, height } = useWindowDimensions();
   return width >= 840 && height >= 540;
}

// A phone on its side: too low for a header, a row of tabs and a message box one over the other, so they share rows. A tablet is
// higher, and a split screen may be wider than high without having the width.
// VI: Điện thoại nằm ngang: quá thấp để đầu trang, dải tab và ô nhập nằm chồng lên nhau, nên chúng nằm chung hàng. Máy tính bảng cao
// VI: hơn, còn màn hình chia đôi có thể rộng hơn cao mà vẫn không đủ rộng.
export function useSide() {
   const { width, height } = useWindowDimensions();
   return width >= 600 && width > height && height < 540;
}

// The one rule of Back: up one page, and from the first screen out of the app, for which false lets Android act.
// VI: Quy tắc duy nhất của Back: lên một trang, và từ màn đầu tiên thì rời app, khi đó trả false để Android xử lý.
export const back = () => {
   if (state.locked || state.stack.length === 1) return false;
   set((now) => ({ stack: now.stack.slice(0, -1), turn: undefined }));
   return true;
};

// A pairing link fills the code in, on the pairing screen if it is there already. VI: Link ghép đôi điền sẵn mã, ngay trên màn ghép đôi nếu đang ở đó.
export const pairWith = (code: string) => (state.stack.at(-1)?.name === 'pair' ? set((now) => ({ stack: [...now.stack.slice(0, -1), { name: 'pair', code }], turn: undefined })) : navigate({ name: 'pair', code }));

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
      }
   );
   links.set(pairing.id, link);
   return link.connect(ticket);
}

export async function load() {
   // What cannot be read, or was damaged, counts as never saved, so the app always opens.
   // VI: Thứ không đọc được hoặc bị hỏng thì coi như chưa từng lưu, để app luôn mở được.
   const [saved, old, settings, update, drafts, place, looks] = await Promise.all(
      [HOSTS_KEY, OLD_KEY, SETTINGS_KEY, UPDATE_KEY, DRAFTS_KEY, LAST_KEY, THEMES_KEY].map((key) => SecureStore.getItemAsync(key).catch(() => null))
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
   // Installed or gone: its APK only takes room now. VI: Đã cài hoặc không còn: APK của nó giờ chỉ chiếm chỗ.
   if (!state.update.found) dropApk();
   void checkUpdate();
}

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
            : t('Cannot reach {0} (tried {1}). Check Wi-Fi or Tailscale and allow Flowie through the firewall.', made.pairing.name, made.pairing.endpoints.map((one) => one.replace(/^wss?:\/\//, '')).join(', ')),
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
   }));
   if (state.stack.some((route) => 'hostId' in route && route.hostId === hostId)) {
      if (state.hosts[0]) showHost(state.hosts[0].id);
      else set({ stack: [{ name: 'pair' }], turn: undefined });
   }
   saveDrafts();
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
   const at = state.stack.findIndex((route) => 'hostId' in route && route.hostId === hostId && tabOf(route, state.homes[hostId])?.tab.id === tab.id);
   if (at > 0) set((now) => ({ stack: now.stack.slice(0, at), turn: undefined }));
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
export const reload = (hostId: string) => (state.status[hostId] === 'online' ? loadHome(hostId) : Promise.resolve(reconnect(hostId)));

// One at a time per computer; a change meanwhile loads it once more. VI: Mỗi máy một lần tải; có thay đổi trong lúc đó thì tải thêm một lần.
const loading = new Map<string, boolean>();
async function loadHome(hostId: string): Promise<void> {
   if (loading.has(hostId)) return void loading.set(hostId, true);
   loading.set(hostId, false);
   try {
      const view = await call<HomeView>(hostId, 'mobile.home', undefined, { desks: true });
      const tooOld = isTooOld(view);
      if (tooOld !== !!state.tooOld[hostId]) set((now) => ({ tooOld: { ...now.tooOld, [hostId]: tooOld }, ...(tooOld && { homes: { ...now.homes, [hostId]: undefined } }) }));
      if (!tooOld) {
         const before = state.homes[hostId];
         // The shared desk is named in the phone's language. VI: Bàn chung mang tên theo ngôn ngữ của điện thoại.
         for (const tree of view.worktrees) if (tree.id === DESK) tree.name = tree.repo = t('Shared desk');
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
   if (state.checking || (!asked && !isDue(state.update))) return;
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

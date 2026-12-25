// The phone app's state: the paired computers and their links, what each computer last told us (home and
// activity), the settings, and the screen stack. One small store read with useStore(selector); selectors
// return parts of the state as they are, never new objects, so React re-renders only on real change.
// VI: Trạng thái của app điện thoại: các máy đã ghép đôi và kết nối, những gì mỗi máy báo gần nhất (trang chính và
// VI: activity), cài đặt, và chồng màn hình. Một store nhỏ đọc bằng useStore(selector); selector trả về đúng phần
// VI: của state, không tạo object mới, để React chỉ vẽ lại khi có thay đổi thật.
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { AppState, Dimensions, useWindowDimensions } from 'react-native';
import { Link, pairingFrom, type LinkStatus, type Outcome, type Pairing, LostAnswer } from './link';
import { chatPlace, DESK, draftsToKeep, parsed, roomOf, sharedImages, tabOf, isThere } from './places';
import { isBotImage, needKey, randomBytes, toBase64, type HomeView, type NeedItem, type PhoneChange, type OverviewTab, type PhoneUsage, type ResultItem } from './protocol';
import { findUpdate, github, isDue, isNewer, type UpdateCheck } from './updates';
import { expo } from '../app.json';
import { setLanguage, t, type Language } from './words';

// A tab fills the screen and is always the first of the stack: something of one computer the drawer lists, or `start` when
// nothing of it is open. The pages after it lie over it: `botPage` is a bot's items, chats and files, `bot` its Home Chat.
// VI: Một tab chiếm cả màn hình và luôn đứng đầu chồng: một thứ của một máy mà ngăn kéo liệt kê, hoặc `start` khi chưa mở gì
// VI: của máy đó. Các trang sau nó nằm đè lên: `botPage` là item, chat và file của bot, `bot` là Home Chat của nó.
export type Tab =
   | { name: 'start'; hostId: string }
   | { name: 'session'; hostId: string; worktreeId: string; tabId?: string }
   | { name: 'terminal'; hostId: string; ptyId: string; title: string }
   | { name: 'bot'; hostId: string; botId: string }
   | { name: 'room'; hostId: string; roomId: string; talkId?: string }
   | { name: 'changes'; hostId: string; worktreeId: string; chatId?: string }
   | { name: 'files'; hostId: string; worktreeId: string };
export type Route =
   | Tab
   | { name: 'botPage'; hostId: string; botId: string }
   | { name: 'usage'; hostId: string }
   | { name: 'pair'; code?: string }
   | { name: 'commit'; hostId: string; worktreeId: string; hash: string }
   // `commit` is the commit a file is shown from, else it is the worktree's own change.
   // VI: `commit` là commit chứa file đang xem, không có thì là thay đổi của chính worktree.
   | { name: 'diff'; hostId: string; worktreeId: string; chatId?: string; file: PhoneChange; staged: boolean; place: string; commit?: string }
   | { name: 'settings' };

export type Settings = {
   theme: 'system' | 'light' | 'dark';
   language: Language;
   // The size of a terminal's letters, before the phone's own text size. VI: Cỡ chữ terminal, trước khi tính cỡ chữ của máy.
   terminalSize: number;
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
   activity: Record<string, { todo: NeedItem[]; earlier: ResultItem[] } | undefined>;
   // A computer's plan usage, or `old` when its Flowie Desktop has no `mobile.usage` yet.
   // VI: Usage gói của một máy, hoặc `old` khi Flowie Desktop của máy chưa có `mobile.usage`.
   usage: Record<string, PhoneUsage[] | 'old' | undefined>;
   // When the turn running in each chat began, by computer and chat. VI: Lúc lượt đang chạy của từng chat bắt đầu, theo máy và chat.
   started: Record<string, Record<string, number | undefined> | undefined>;
   settings: Settings;
   stack: Route[];
   // The drawer is open, and whether Back opened it. VI: Ngăn kéo đang mở, và có phải do Back mở hay không.
   drawer?: 'open' | 'back';
   // The "Open new" sheet, and the tab whose closing is asked about. VI: Bảng "Mở mới", và tab đang được hỏi có đóng không.
   opening?: boolean;
   closing?: Closing;
   // The bell's sheet: the request it shows, by its key, or all of them; `all` returns to the list after an answer.
   // The short message at the top. VI: Bảng của chuông: yêu cầu đang hiện, theo khoá, hoặc tất cả; `all` quay về danh sách
   // VI: sau khi trả lời. Dòng thông báo ngắn ở trên cùng.
   asking?: { hostId?: string; key?: string; all?: boolean };
   toast?: { text: string };
   // The tab the card in the corner follows while another one is on screen. VI: Tab mà thẻ ở góc theo dõi khi đang xem tab khác.
   pinned?: Tab;
   // How much of a chat's end that card covers, when it rests at the bottom. VI: Thẻ đó che bao nhiêu ở cuối chat khi nó nằm phía dưới.
   taken: number;
   // Images another app shared, until a chat is picked for them. VI: Ảnh app khác chia sẻ vào, tới khi chọn chat cho chúng.
   shared?: string[];
   update: UpdateCheck;
   checking: boolean;
};

const HOSTS_KEY = 'flowie.hosts';
const OLD_KEY = 'flowie.pairing';
const SETTINGS_KEY = 'flowie.settings';
const UPDATE_KEY = 'flowie.update';
const DRAFTS_KEY = 'flowie.drafts';
const LAST_KEY = 'flowie.last';

let state: State = {
   drafts: {},
   sending: {},
   loaded: false,
   locked: false,
   hosts: [],
   status: {},
   homes: {},
   activity: {},
   usage: {},
   settings: { theme: 'system', language: 'en', terminalSize: 12, saved: [], commands: [], notify: { needs: true, done: true, failed: false, quiet: true }, lock: { on: false, after: 5 } },
   stack: [{ name: 'pair' }],
   taken: 0,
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
export const hostOf = ({ stack: [root], hosts }: Pick<State, 'stack' | 'hosts'>) => ('hostId' in root ? root.hostId : hosts[0]?.id);

// The last tab of each computer, kept on the phone, so the app opens where it was left. A closed one is forgotten.
// VI: Tab gần nhất của từng máy, lưu trên điện thoại, để app mở lại đúng chỗ đã rời. Tab đã đóng thì bị quên.
let last: { hostId?: string; tabs: Record<string, Tab | undefined> } = { tabs: {} };
const keepLast = () => void SecureStore.setItemAsync(LAST_KEY, JSON.stringify(last)).catch(() => {});
const lastOf = (hostId: string): Tab => last.tabs[hostId] ?? { name: 'start', hostId };

// Shows a tab in place of the one on screen and the pages over it. The tab already there stays as it is.
// VI: Hiện một tab thay cho tab đang xem và các trang nằm trên nó. Tab vốn đang ở đó thì giữ nguyên.
export function show(tab: Tab, drawer?: State['drawer']) {
   const [now] = state.stack;
   set({ stack: [JSON.stringify(now) === JSON.stringify(tab) ? now : tab], drawer });
   last = { hostId: tab.hostId, tabs: { ...last.tabs, [tab.hostId]: tab.name === 'start' ? undefined : tab } };
   keepLast();
}
// Another computer, on its own last tab, with the drawer open on what it has. VI: Sang máy khác, ở tab gần nhất của nó, ngăn kéo mở để thấy máy đó có gì.
export const showHost = (hostId: string) => {
   show(lastOf(hostId), 'open');
   remembered = state.stack[0];
   dropGone(hostId);
};
// A tab this phone remembered may have been closed on the computer since: once the computer has answered, the start page and the
// drawer take its place. One just opened from the phone is not remembered, so it may come before the computer lists it.
// VI: Tab mà điện thoại đã nhớ có thể đã bị đóng trên máy tính: khi máy tính trả lời, trang bắt đầu và ngăn kéo thay vào chỗ đó. Tab
// VI: vừa mở từ điện thoại không phải tab đã nhớ, nên có thể hiện trước khi máy tính liệt kê nó.
let remembered: Route | undefined;
function dropGone(hostId: string) {
   const view = state.homes[hostId];
   const [root, ...pages] = state.stack;
   if (!view || root !== remembered || !('hostId' in root) || root.hostId !== hostId) return;
   remembered = undefined;
   if (isThere(root, view)) return;
   show({ name: 'start', hostId }, pages.length ? undefined : 'open');
   if (pages.length) set({ stack: [state.stack[0], ...pages] });
}
// Puts a page over what is on screen. VI: Đặt một trang lên trên những gì đang xem.
export const navigate = (route: Route) => set((now) => ({ stack: [...now.stack, route], drawer: undefined }));
export const openDrawer = () => set({ drawer: 'open' });
export const closeDrawer = () => set({ drawer: undefined });
export const openNew = (opening = true) => set({ opening });
export const askClose = (closing?: Closing) => set({ closing });

export const pin = (pinned?: Tab) => set({ pinned });
export const takeEnd = (taken: number) => set({ taken });

// From this size on, a tablet, the drawer stays open beside the tab. A phone on its side is as wide but too low for it: at most
// 480 dp or so, while a small tablet keeps about 550 beside its system bars.
// VI: Từ cỡ này, tức máy tính bảng, ngăn kéo luôn mở bên cạnh tab. Điện thoại nằm ngang cũng rộng như thế nhưng quá thấp: cao nhất
// VI: khoảng 480 dp, còn máy tính bảng nhỏ vẫn còn chừng 550 sau khi trừ các thanh hệ thống.
const isWide = ({ width, height }: { width: number; height: number }) => width >= 840 && height >= 540;
export const useWide = () => isWide(useWindowDimensions());

// The one rule of Back: a page goes up a level, a tab opens the drawer, and an open drawer closes. When it was Back that opened the
// drawer, one more right after leaves the app, which a message says; a tab that has the drawer beside it says so at once. False
// lets Android leave.
// VI: Quy tắc duy nhất của Back: trang con lên một cấp, tab thì mở ngăn kéo, ngăn kéo đang mở thì đóng. Nếu chính Back đã mở ngăn kéo thì
// VI: bấm thêm lần nữa ngay sau đó sẽ rời app, và có dòng nhắc điều này; tab đã có sẵn ngăn kéo bên cạnh thì nhắc ngay. Trả false
// VI: để Android rời app.
const LEAVE_MS = 2500;
let askedAt = 0;
export const back = () => {
   const askOnceMore = () => {
      askedAt = Date.now();
      toast(t('Go back once more to leave the app.'));
   };
   if (state.locked) return false;
   if (state.drawer) {
      if (state.drawer === 'back') askOnceMore();
      closeDrawer();
      return true;
   }
   if (state.stack.length > 1) set((now) => ({ stack: now.stack.slice(0, -1) }));
   else if (state.stack[0].name === 'pair' || Date.now() - askedAt < LEAVE_MS) return false;
   else if (isWide(Dimensions.get('window'))) askOnceMore();
   else set({ drawer: 'back' });
   return true;
};

// A pairing link fills the code in, on the pairing screen if it is there already. VI: Link ghép đôi điền sẵn mã, ngay trên màn ghép đôi nếu đang ở đó.
export const pairWith = (code: string) => (state.stack.at(-1)?.name === 'pair' ? set((now) => ({ stack: [...now.stack.slice(0, -1), { name: 'pair', code }] })) : navigate({ name: 'pair', code }));

// Shows where a chat lives (`chatPlace`): a bot's own tab for its Home Chat, the group chat a member works in, else the chat
// itself. Bots and groups are known only once the computer has answered, so a place opened before that, from a notification,
// is looked up again then.
// VI: Hiện nơi chứa chat (`chatPlace`): tab của bot với Home Chat, group chat mà thành viên đang làm trong đó, nếu không thì
// VI: chính chat đó. Chỉ biết bot và nhóm sau khi máy tính trả lời, nên nơi được mở trước đó, từ thông báo, sẽ được tra lại
// VI: khi ấy.
let unsure: { hostId: string; tab: Route; again: () => void } | undefined;
export function openPlace(hostId: string, worktreeId: string, chatId?: string) {
   const view = state.homes[hostId];
   const group = roomOf(view?.rooms, chatId);
   const place = chatPlace(view?.bots ?? [], worktreeId, chatId);
   show(
      group
         ? { name: 'room', hostId, roomId: group.room.id, talkId: group.talk.id }
         : 'botId' in place
           ? { name: 'bot', hostId, botId: place.botId }
           : { name: 'session', hostId, ...place }
   );
   unsure = view ? undefined : { hostId, tab: state.stack[0], again: () => openPlace(hostId, worktreeId, chatId) };
}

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
   if (images.length) set({ shared: images, opening: false, asking: undefined });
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
            channel === 'ai:bots:changed' ||
            channel === 'ai:pty:exit' ||
            channel === 'ai:agent:status' ||
            channel === 'mobile:result' ||
            channel === 'mobile:changed' ||
            (channel === 'ai:chat:record' && (values[1] as { kind?: string })?.kind === 'approval')
         ) {
            refresh(pairing.id);
         }
         for (const listen of listeners.get(pairing.id) ?? []) listen(channel, values);
      },
      (status) => {
         set((now) => ({ status: { ...now.status, [pairing.id]: status } }));
         if (status === 'online') {
            // Turns may have ended and begun unseen. VI: Có thể đã có lượt kết thúc và bắt đầu mà điện thoại không thấy.
            set(({ started }) => ({ started: { ...started, [pairing.id]: undefined } }));
            refresh(pairing.id, 0);
            sendWatch(pairing.id);
            set((now) => ({
               hosts: now.hosts.map((one) => (one.id === pairing.id ? { ...one, lastSeen: Date.now() } : one)),
            }));
            void saveHosts();
         }
      }
   );
   links.set(pairing.id, link);
   return link.connect(ticket);
}

export async function load() {
   // What cannot be read, or was damaged, counts as never saved, so the app always opens.
   // VI: Thứ không đọc được hoặc bị hỏng thì coi như chưa từng lưu, để app luôn mở được.
   const [saved, old, settings, update, drafts, place] = await Promise.all(
      [HOSTS_KEY, OLD_KEY, SETTINGS_KEY, UPDATE_KEY, DRAFTS_KEY, LAST_KEY].map((key) => SecureStore.getItemAsync(key).catch(() => null))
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
   setLanguage(kept.language ?? 'en');
   const checked = parsed<UpdateCheck>(update) ?? state.update;
   const words = Object.entries(parsed<Record<string, unknown>>(drafts) ?? {}).filter((one): one is [string, string] => typeof one[1] === 'string');
   // A notification or a pairing link may already have opened something. VI: Thông báo hoặc link ghép đôi có thể đã mở thứ gì đó.
   const [given] = state.stack;
   const known = (id?: string) => hosts.some((host) => host.id === id);
   const before = parsed<typeof last>(place);
   const tabs = Object.fromEntries(Object.entries(before?.tabs ?? {}).filter(([id, tab]) => tab?.hostId === id && known(id)));
   last = { hostId: last.hostId ?? before?.hostId, tabs: { ...tabs, ...last.tabs } };
   const shown = hosts.find(({ id }) => id === last.hostId) ?? hosts[0];
   if ('hostId' in given && known(given.hostId)) keepLast();
   else if (shown) set({ stack: [lastOf(shown.id), ...(given.name === 'pair' && given.code ? [given] : [])], drawer: last.tabs[shown.id] ? undefined : 'open' });
   else if (given.name !== 'pair') set({ stack: [{ name: 'pair' }] });
   set({
      loaded: true,
      locked: !!kept.lock?.on,
      hosts,
      drafts: Object.fromEntries(words.map(([key, text]) => [key, { text, images: [] }])),
      // The version found last time may be the one now installed. VI: Bản tìm thấy lần trước có thể chính là bản đang cài.
      update: checked.found && !isNewer(checked.found.version, expo.version) ? { ...checked, found: undefined } : checked,
      settings: { ...state.settings, ...kept, notify: { ...state.settings.notify, ...kept.notify } },
   });
   remembered = state.stack[0];
   for (const host of hosts) void connect(host);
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
      drafts: Object.fromEntries(Object.entries(now.drafts).filter(([key]) => !key.startsWith(`${hostId}:`))),
   }));
   last.tabs[hostId] = undefined;
   if (state.pinned?.hostId === hostId) pin();
   if (state.stack.some((route) => 'hostId' in route && route.hostId === hostId)) {
      if (state.hosts[0]) showHost(state.hosts[0].id);
      else set({ stack: [{ name: 'pair' }], drawer: undefined });
   }
   keepLast();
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
export async function sendMessage<T = unknown>(hostId: string, chatId: string, after: string | undefined, { text, images, once = toBase64(randomBytes(12)) }: Draft, method: string, ...args: unknown[]) {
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

// The terminals and chats each computer's screens look at; the computer sends their streams only to
// a phone that looks, and is told again after every reconnect.
// VI: Các terminal và chat mà màn hình của từng máy đang xem; máy tính chỉ gửi luồng dữ liệu của chúng cho điện thoại
// VI: đang xem, và được báo lại sau mỗi lần kết nối lại.
const watching = new Map<string, Map<string, number>>();

function sendWatch(hostId: string) {
   const keys = [...(watching.get(hostId)?.keys() ?? [])];
   const ids = (kind: string) => keys.filter((key) => key.startsWith(`${kind}:`)).map((key) => key.slice(kind.length + 1));
   void call(hostId, 'mobile.watch', { ptys: ids('pty'), chats: ids('chat') }).catch(() => {});
}

export function watch(hostId: string, kind: 'pty' | 'chat', id: string) {
   const key = `${kind}:${id}`;
   const all = watching.get(hostId) ?? new Map<string, number>();
   watching.set(hostId, all);
   all.set(key, (all.get(key) ?? 0) + 1);
   sendWatch(hostId);
   return () => {
      const left = (all.get(key) ?? 1) - 1;
      if (left > 0) all.set(key, left);
      else all.delete(key);
      sendWatch(hostId);
   };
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

// Closes a tab, on the computer too. Something still running in it is asked about first; the tab on screen leaves for the
// drawer. VI: Đóng một tab, trên máy tính cũng đóng. Còn thứ đang chạy trong đó thì hỏi trước; tab đang xem thì nhường chỗ
// VI: cho ngăn kéo.
export const closeTab = (tab: Closing) => (tab.busy ? askClose(tab) : void endTab(tab));
export async function endTab({ hostId, tree, tab }: Closing) {
   askClose();
   try {
      await call(hostId, 'mobile.closeTab', tree, tab.id);
   } catch (cause) {
      return toast(t('Could not close the tab: {0}', (cause as Error).message));
   }
   const [root] = state.stack;
   if ('hostId' in root && root.hostId === hostId && tabOf(root, state.homes[hostId])?.tab.id === tab.id) show({ name: 'start', hostId }, 'open');
   refresh(hostId, 0);
}

// Whether the computer skipped part of a stream while the phone was behind. VI: Máy tính có bỏ qua một phần luồng khi điện thoại tụt lại không.
export const resynced = (channel: string, values: unknown[], key: string) =>
   channel === 'mobile:resync' && Array.isArray(values[0]) && (values[0] as unknown[]).includes(key);

export function listen(hostId: string, handler: (channel: string, values: unknown[]) => void) {
   const all = listeners.get(hostId) ?? new Set();
   all.add(handler);
   listeners.set(hostId, all);
   return () => void all.delete(handler);
}

// The computer's home again, at most every 400 ms. Bot images already here are named, not sent again, and
// put back into the new answer; a new one is checked once here, so the screens can draw it as it is.
// VI: Lấy lại trang chính của máy, tối đa 400 ms một lần. Ảnh bot đã có thì chỉ nêu id, không gửi lại, và được gắn
// VI: vào câu trả lời mới; ảnh mới được kiểm tra một lần tại đây, để các màn hình vẽ luôn.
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
      const held = (state.homes[hostId]?.bots ?? []).flatMap((bot) => (bot.pictureUrl && bot.pictureId ? [bot.pictureId] : []));
      const view = await call<HomeView>(hostId, 'mobile.home', held);
      const before = state.homes[hostId];
      // The shared desk is named in the phone's language. VI: Bàn chung mang tên theo ngôn ngữ của điện thoại.
      for (const tree of view.worktrees) if (tree.id === DESK) tree.name = tree.repo = t('Shared desk');
      for (const bot of view.bots) {
         if (bot.pictureUrl) bot.pictureUrl = isBotImage(bot.pictureUrl) ? bot.pictureUrl : undefined;
         else if (bot.pictureId) bot.pictureUrl = before?.bots.find((one) => one.pictureId === bot.pictureId)?.pictureUrl;
      }
      set((now) => ({ homes: { ...now.homes, [hostId]: view } }));
      dropGone(hostId);
      onNews(hostId, before, view);
      if (unsure?.hostId === hostId) {
         if (state.stack.length === 1 && state.stack[0] === unsure.tab) unsure.again();
         unsure = undefined;
      }
   } catch {
      // The link says it is offline by itself. VI: Kết nối tự báo mất mạng.
   }
   const again = loading.get(hostId);
   loading.delete(hostId);
   if (again) refresh(hostId);
}

export async function loadActivity(hostId: string) {
   const activity = await call<{ todo: NeedItem[]; earlier: ResultItem[] }>(hostId, 'mobile.activity');
   set((now) => ({ activity: { ...now.activity, [hostId]: activity } }));
}

// An older desktop answers "Not allowed." for a method it does not know. VI: Desktop cũ trả lời "Not allowed." cho method nó chưa biết.
export const isOld = (cause: unknown) => (cause as Error)?.message === 'Not allowed.';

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

export async function dismissUpdate() {
   set((now) => ({ update: { ...now.update, dismissed: now.update.found?.version } }));
   await SecureStore.setItemAsync(UPDATE_KEY, JSON.stringify(state.update));
}

// The phone app's state: the paired computers and their links, what each computer last told us (home and
// activity), the settings, and the screen stack. One small store read with useStore(selector); selectors
// return parts of the state as they are, never new objects, so React re-renders only on real change.
// VI: Trạng thái của app điện thoại: các máy đã ghép đôi và kết nối, những gì mỗi máy báo gần nhất (trang chính và
// VI: activity), cài đặt, và chồng màn hình. Một store nhỏ đọc bằng useStore(selector); selector trả về đúng phần
// VI: của state, không tạo object mới, để React chỉ vẽ lại khi có thay đổi thật.
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { Link, pairingFrom, type LinkStatus, type Outcome, type Pairing } from './link';
import { chatPlace, DESK, draftsToKeep, parsed, roomOf, WORKSPACE_OPTIONS, type Cleared, type WorkspaceOptions } from './places';
import { isBotImage, needKey, type HomeView, type NeedItem, type PhoneChange, type PhoneUsage, type ResultItem } from './protocol';
import { findUpdate, github, isDue, isNewer, type UpdateCheck } from './updates';
import { expo } from '../app.json';
import { setLanguage, t, type Language } from './words';

// `hosts` is the app's first screen with Orca's tabs below (Feed, Bots, Agents, Usage, Automations across every
// computer online); `host` is one computer with its bots and projects; `botPage` is a bot's Items and Chats, `bot`
// its Home Chat.
// VI: `hosts` là màn đầu của app với các tab như Orca bên dưới (Feed, Bots, Agents, Usage, Automations của mọi máy
// VI: đang online); `host` là một máy với các bot và project của nó; `botPage` là Items và Chats của bot, `bot` là
// VI: Home Chat của nó.
export type Route =
   | { name: 'hosts'; tab?: 'feed' | 'bots' | 'agents' | 'usage' | 'automations' }
   | { name: 'botPage'; hostId: string; botId: string }
   | { name: 'pair'; code?: string }
   | { name: 'host'; hostId: string }
   | { name: 'session'; hostId: string; worktreeId: string; tabId?: string; draft?: string }
   | { name: 'terminal'; hostId: string; ptyId: string; title: string }
   | { name: 'bot'; hostId: string; botId: string; draft?: string }
   | { name: 'changes'; hostId: string; worktreeId: string; chatId?: string }
   | { name: 'commit'; hostId: string; worktreeId: string; hash: string }
   // `commit` is the commit a file is shown from, else it is the worktree's own change.
   // VI: `commit` là commit chứa file đang xem, không có thì là thay đổi của chính worktree.
   | { name: 'diff'; hostId: string; worktreeId: string; chatId?: string; file: PhoneChange; staged: boolean; place: string; commit?: string }
   | { name: 'room'; hostId: string; roomId: string; talkId?: string }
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
   workspace: WorkspaceOptions;
   // What Clear hid on the Agents tab. VI: Những gì Clear đã ẩn ở tab Agents.
   cleared?: Cleared;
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
};
export type Draft = { text: string; images: DraftImage[] };

type State = {
   drafts: Record<string, Draft | undefined>;
   loaded: boolean;
   locked: boolean;
   hosts: Pairing[];
   status: Record<string, LinkStatus>;
   homes: Record<string, HomeView | undefined>;
   activity: Record<string, { todo: NeedItem[]; earlier: ResultItem[] } | undefined>;
   // A computer's plan usage, or `old` when its Flowie Desktop has no `mobile.usage` yet.
   // VI: Usage gói của một máy, hoặc `old` khi Flowie Desktop của máy chưa có `mobile.usage`.
   usage: Record<string, PhoneUsage[] | 'old' | undefined>;
   settings: Settings;
   stack: Route[];
   // The request whose sheet is open, by its key, and the short message at the top.
   // VI: Yêu cầu đang mở bảng, theo khoá của nó, và dòng thông báo ngắn ở trên cùng.
   asking?: { hostId: string; key: string };
   toast?: { text: string };
   update: UpdateCheck;
   checking: boolean;
};

const HOSTS_KEY = 'flowie.hosts';
const OLD_KEY = 'flowie.pairing';
const SETTINGS_KEY = 'flowie.settings';
const UPDATE_KEY = 'flowie.update';
const DRAFTS_KEY = 'flowie.drafts';

let state: State = {
   drafts: {},
   loaded: false,
   locked: false,
   hosts: [],
   status: {},
   homes: {},
   activity: {},
   usage: {},
   settings: { theme: 'system', language: 'en', terminalSize: 12, saved: [], commands: [], notify: { needs: true, done: true, failed: false, quiet: true }, lock: { on: false, after: 5 }, workspace: WORKSPACE_OPTIONS },
   stack: [{ name: 'hosts' }],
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
      return { drafts: { ...others, [key]: { ...now, ...change(now) } } };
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

// ---- Screens. VI: Màn hình.

export const navigate = (route: Route) => set((now) => ({ stack: [...now.stack, route] }));
export const replace = (route: Route) => set((now) => ({ stack: [...now.stack.slice(0, -1), route] }));
export const back = () => {
   if (state.stack.length <= 1) return false;
   set((now) => ({ stack: now.stack.slice(0, -1) }));
   return true;
};
export const home = () => set({ stack: [{ name: 'hosts' }] });

// Opens where a chat lives (`chatPlace`): a bot's page for its Home Chat, the group chat a
// member works in, else the worktree on that chat. `instead`
// takes the open screen's place, as moving to another tab does.
// VI: Mở nơi chứa chat (`chatPlace`): trang bot với Home Chat của bot, group chat mà thành viên đang làm
// VI: trong đó, nếu không thì worktree ở đúng chat đó. `instead`
// VI: thay cho màn đang mở, như khi chuyển sang tab khác.
export function openPlace(hostId: string, worktreeId: string, chatId?: string, instead = false) {
   const group = roomOf(state.homes[hostId]?.rooms, chatId);
   if (group) {
      // A request answered from its own group chat leads back to it. VI: Yêu cầu mở từ chính group chat đó thì quay về đúng nó.
      const top = state.stack.at(-1);
      const here = top?.name === 'room' && top.hostId === hostId && top.roomId === group.room.id;
      (instead || here ? replace : navigate)({ name: 'room', hostId, roomId: group.room.id, talkId: group.talk.id });
      return;
   }
   const place = chatPlace(state.homes[hostId]?.bots ?? [], worktreeId, chatId);
   (instead ? replace : navigate)('botId' in place ? { name: 'bot', hostId, botId: place.botId } : { name: 'session', hostId, ...place });
}

export const ask = (hostId: string, need: NeedItem) => set({ asking: { hostId, key: needKey(need) } });
export const stopAsking = () => set({ asking: undefined });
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
   const [saved, old, settings, update, drafts] = await Promise.all(
      [HOSTS_KEY, OLD_KEY, SETTINGS_KEY, UPDATE_KEY, DRAFTS_KEY].map((key) => SecureStore.getItemAsync(key).catch(() => null))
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
   set({
      loaded: true,
      locked: !!kept.lock?.on,
      hosts,
      drafts: Object.fromEntries(words.map(([key, text]) => [key, { text, images: [] }])),
      // The version found last time may be the one now installed. VI: Bản tìm thấy lần trước có thể chính là bản đang cài.
      update: checked.found && !isNewer(checked.found.version, expo.version) ? { ...checked, found: undefined } : checked,
      settings: { ...state.settings, ...kept, notify: { ...state.settings.notify, ...kept.notify }, workspace: { ...state.settings.workspace, ...kept.workspace } },
   });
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

export function call<T = unknown>(hostId: string, method: string, ...args: unknown[]) {
   const link = links.get(hostId);
   if (!link) return Promise.reject(new Error(t('Not paired.')));
   return link.call<T>(method, ...args);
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
      onNews(hostId, before, view);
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

// The bots and automations the daemon keeps, as the pane last heard them. The list comes again when
// the daemon says something changed, and when any chat starts or ends a turn, since a bot's line in the
// sidebar shows its chats' work; at most every 300 ms.
// VI: Bot và automation daemon giữ, theo lần pane nghe gần nhất. Danh sách được lấy lại khi daemon báo có
// VI: thay đổi, và khi chat nào bắt đầu hay kết thúc lượt, vì dòng của bot ở sidebar hiện việc của các chat;
// VI: tối đa 300 ms một lần.
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { BOTS_DEFAULTS, type AutomationView, type BotsSettings, type BotView, type RoomView } from '../ai/bot-types';
import type { AgentId, Tab } from '../ai/types';
import type { RequestView, Worker } from '../ai/orchestration';
import { api } from './api';
import { useInbox } from './inbox';
import { activateTab, AGENT_NAMES, closeDrawer, closeTab, openActivity, openContentTab, patchTab, placeOf, saveSettings, say, selectWorktree, showProblem, useApp } from './store';

export const useBots = create<{ bots: BotView[]; all: BotView[]; automations: AutomationView[]; workers: Worker[]; requests: RequestView[]; rooms: RoomView[]; loaded: boolean }>(() => ({
   // `bots` is what the app shows, empty while Settings › Bots is off; `all` is every bot kept.
   // VI: `bots` là những gì app hiện, rỗng khi Settings › Bot đang tắt; `all` là mọi bot đang giữ.
   bots: [],
   all: [],
   automations: [],
   workers: [],
   // What bots asked each other, by request; cards read their state here. VI: Những gì các bot nhờ nhau; thẻ đọc trạng thái ở đây.
   requests: [],
   rooms: [],
   loaded: false,
}));

// The results Activity lists and counts. A worker's are left out, since its coordinator reports for it; its worktree's
// card still marks them, and what a worker asks the person stays a to-do.
// VI: Các kết quả Activity liệt kê và đếm. Kết quả của worker không có ở đây vì agent điều phối báo thay; thẻ worktree của
// VI: nó vẫn đánh dấu, và điều worker hỏi người dùng vẫn là việc cần làm.
export function useResults() {
   const results = useInbox((state) => state.results);
   const workers = useBots((state) => state.workers);
   const tabs = useApp((state) => state.tabsByWorktree);
   const chats = new Set(workers.map(({ chatId }) => chatId));
   return results.filter(({ worktreeId, tabId }) => !chats.has(tabs[worktreeId]?.find(({ id }) => id === tabId)?.chatId ?? ''));
}

export const botsSettings = () => ({ ...BOTS_DEFAULTS, ...useApp.getState().settings?.bots });
export const setBotsSettings = (change: Partial<BotsSettings>) => saveSettings({ bots: { ...botsSettings(), ...change } });

// Whether a bot may change to another agent: asks first unless Settings › Bots says not to.
// VI: Bot có được đổi sang agent khác không: hỏi trước, trừ khi Settings › Bot tắt việc hỏi.
export const maySwitch = (bot: BotView, agent: AgentId) =>
   !botsSettings().askAgent ||
   confirm(
      say({
         vi: `Đổi agent của ${bot.name} từ ${AGENT_NAMES[bot.agent]} sang ${AGENT_NAMES[agent]}? Các chat và lịch sau này của bot chạy bằng ${AGENT_NAMES[agent]}.`,
         en: `Switch ${bot.name} from ${AGENT_NAMES[bot.agent]} to ${AGENT_NAMES[agent]}? Its later chats and schedules run on ${AGENT_NAMES[agent]}.`,
      })
   );

let timer: ReturnType<typeof setTimeout> | undefined;
export function refreshBots() {
   if (timer) return;
   timer = setTimeout(() => {
      timer = undefined;
      // The workers listed under a bot's chat are the daemon's orchestration records. VI: Worker liệt kê dưới chat của bot là bản ghi điều phối của daemon.
      // A daemon still at work from before an update knows no rooms; its bots show all the same.
      // VI: Daemon còn chạy việc từ trước bản cập nhật chưa biết phòng; các bot của nó vẫn phải hiện.
      void Promise.all([api.bots.list(), api.automations.list(), api.workers(), api.requests(), api.rooms.list().catch(() => [])]).then(
         ([all, automations, workers, requests, rooms]) => {
            const on = botsSettings().enabled;
            useBots.setState({ bots: on ? all : [], all, automations: on ? automations : [], workers, requests, rooms: on ? rooms : [], loaded: true });
         },
         () => {}
      );
   }, 300);
}

export function listenToBots() {
   api.bots.onChanged(refreshBots);
   api.chat.onState(refreshBots);
   refreshBots();
   // Turned on or off in Settings, or read for the first time. VI: Bật hay tắt trong Settings, hoặc đọc được lần đầu.
   useApp.subscribe(({ settings }, before) => settings?.bots?.enabled !== before.settings?.bots?.enabled && refreshBots());
   // Tells the main process which bots are open, on the page or in tiles, as the state changes and before React draws
   // them, so the Files tab's first request already finds its bot.
   // VI: Báo tiến trình chính những bot nào đang mở, ở trang hay trong ô, ngay khi state đổi và trước khi React vẽ, để
   // VI: yêu cầu đầu tiên của tab Files đã tìm thấy bot của nó.
   let told: string | undefined;
   const tell = () => {
      const { view, botId, tabsByWorktree } = useApp.getState();
      const open = Object.values(tabsByWorktree).flat().flatMap(({ contentType, path }) => (contentType === 'bot' && path ? [path] : []));
      if (view === 'bot' && botId) open.push(botId);
      if (told === open.join()) return;
      told = open.join();
      void api.bots.viewing(open).catch(() => {});
   };
   tell();
   useApp.subscribe((state, before) => (state.view !== before.view || state.botId !== before.botId || state.tabsByWorktree !== before.tabsByWorktree) && tell());
}

const pagesOf = (kind: 'bot' | 'room', id: string): Tab[] =>
   Object.values(useApp.getState().tabsByWorktree).flat().filter(({ contentType, path }) => contentType === kind && path === id);

// In Developer mode a bot or a group chat is a tile (DTD-2052). It has one at most, since two panes on a bot's terminal would
// fight over its size: asked for on another desk (`place`) it moves there, otherwise it is shown where it is.
// VI: Trong Developer mode, bot hay group chat là một ô (DTD-2052). Mỗi thứ có nhiều nhất một ô, vì hai pane trên cùng terminal của
// VI: bot sẽ tranh nhau kích thước: được yêu cầu ở bàn khác (`place`) thì nó dời sang đó, không thì hiện ở nơi nó đang đứng.
export function openPage(kind: 'bot' | 'room', id: string, label: string, { place, shown, column }: { place?: string; shown?: string; column?: boolean } = {}) {
   const [open] = pagesOf(kind, id);
   const at = place ?? open?.worktreeId ?? placeOf(useApp.getState())!;
   const moved = open && open.worktreeId !== at ? open : undefined;
   if (moved) closeTab(moved, false);
   closeDrawer();
   selectWorktree(at);
   openContentTab(at, { contentType: kind, path: id, label });
   const [tab] = pagesOf(kind, id);
   if (tab) patchTab(at, tab.id, { shown: shown ?? moved?.shown ?? tab.shown, column: column ?? moved?.column ?? tab.column });
}

// What a bot's or room's page is drawn from: its tab where it is a tile, the page's own state where it is a page.
// VI: Trang của bot hay phòng được vẽ từ đâu: từ tab khi nó là ô, từ state của trang khi nó là cả trang.
export function usePage(kind: 'bot' | 'room', tab: Tab | undefined) {
   const { id, shown, column } = useApp(
      useShallow((state) =>
         tab ? { id: tab.path, shown: tab.shown, column: tab.column } : kind === 'bot' ? { id: state.botId, shown: state.botChatId, column: state.botHomeOpen } : { id: state.roomId, shown: state.roomTalkId, column: state.botHomeOpen }
      )
   );
   const show = (next: string) => (tab ? patchTab(tab.worktreeId, tab.id, { shown: next }) : useApp.setState(kind === 'bot' ? { botChatId: next } : { roomTalkId: next }));
   return { id, shown, column, show };
}

// The bot or group chat in front: the page in Workspace, the tile in front in Developer mode. VI: Bot hay group chat đang ở trước: trang ở Workspace, ô đang chọn ở Developer mode.
export const usePageInFront = () =>
   useApp(
      useShallow((state) => {
         if (!state.developer) return state.view === 'bot' ? { bot: state.botId } : state.view === 'room' ? { room: state.roomId, talk: state.roomTalkId } : {};
         const place = state.view === 'workspace' ? placeOf(state)! : '';
         const tab = state.tabsByWorktree[place]?.find(({ id }) => id === state.tiles[place]?.active);
         return tab?.contentType === 'bot' ? { bot: tab.path } : tab?.contentType === 'room' ? { room: tab.path, talk: tab.shown } : {};
      })
   ) as { bot?: string; room?: string; talk?: string };

// Leaves the page of a bot or room that was removed. VI: Rời trang của bot hay phòng vừa bị xoá.
export function leavePage(kind: 'bot' | 'room', id: string) {
   for (const tab of pagesOf(kind, id)) closeTab(tab, false);
   useApp.setState((state) => (kind === 'bot' && state.botId === id ? { view: 'workspace', botId: undefined } : kind === 'room' && state.roomId === id ? { view: 'workspace', roomId: undefined, roomTalkId: undefined } : {}));
}

// Shows a bot, on its Home Chat unless a chat is named, with its column when `column` says so; one it has in a group chat opens that room, as it has no tab of its own.
// VI: Hiện một bot, ở Home Chat trừ khi chỉ định chat khác, kèm cột của nó khi có `column`; chat của nó trong group chat thì mở phòng đó, vì không có tab riêng.
export function showBot(botId: string, chatId?: string, column?: true) {
   for (const room of chatId ? useBots.getState().rooms : []) {
      const talk = room.talks.find(({ chats }) => chats[botId] === chatId);
      if (talk) return showRoom(room.id, talk.id);
   }
   const bot = useBots.getState().bots.find(({ id }) => id === botId);
   const shown = chatId ?? bot?.homeChatId;
   if (useApp.getState().developer) return openPage('bot', botId, bot?.name ?? 'Bot', { shown, column });
   useApp.setState({ view: 'bot', botId, botChatId: shown, ...(column && { botHomeOpen: true }) });
}

// Shows a group chat, on its newest conversation unless one is named. A named one that was closed is opened again, and
// so is the latest when none is open. With `botId` it scrolls to what that bot is doing there.
// VI: Hiện một group chat, ở cuộc trò chuyện mới nhất trừ khi chỉ định cuộc khác. Cuộc được chỉ định mà đã đóng thì được
// VI: mở lại, và khi không cuộc nào đang mở thì mở lại cuộc mới nhất. Có `botId` thì cuộn tới việc bot đó đang làm ở đấy.
export function showRoom(roomId: string, talkId?: string, botId?: string) {
   const room = useBots.getState().rooms.find(({ id }) => id === roomId);
   const talks = room?.talks ?? [];
   const closed = talkId
      ? talks.find(({ id, ended }) => id === talkId && ended)
      : talks.every(({ ended }) => ended)
        ? [...talks].sort((one, other) => other.at - one.at)[0]
        : undefined;
   const shown = talkId ?? closed?.id;
   useApp.setState({ roomBotId: shown && botId ? { talkId: shown, botId } : undefined });
   if (useApp.getState().developer) openPage('room', roomId, room?.name ?? 'Group chat', { shown });
   else useApp.setState({ view: 'room', roomId, roomTalkId: shown });
   if (closed) void api.rooms.reopenTalk(roomId, closed.id).then(refreshBots, showProblem);
}

// Opens one item of a bot, also from another bot's column (DTD-1873). VI: Mở một item của bot, kể cả từ cột của bot khác (DTD-1873).
export function showItem({ botId, number }: { botId: string; number: number }) {
   const bot = useBots.getState().bots.find(({ id }) => id === botId);
   if (!bot) return;
   useApp.setState({ botItem: { botId, number } });
   showBot(botId, undefined, true);
}

// The letter tile a bot shows instead of a picture, coloured from its name.
// VI: Ô chữ cái bot hiện thay cho ảnh, tô màu theo tên.
const TILES = [
   'from-orange-500 to-rose-500',
   'from-sky-500 to-indigo-500',
   'from-emerald-500 to-teal-600',
   'from-fuchsia-500 to-purple-600',
   'from-amber-500 to-orange-600',
];
export function tileOf(name: string) {
   let hash = 0;
   for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
   return TILES[hash % TILES.length];
}

// Where a notification leads: Activity, a bot (or a bot's chat), or a worktree on the tab of its chat.
// VI: Nơi một thông báo dẫn tới: Activity, một bot (hay chat của bot), hoặc worktree ở đúng tab chat của nó.
export function openPlace(place: unknown) {
   const { worktreeId, chatId, tabId, botId, activity } = (place ?? {}) as {
      worktreeId?: string;
      chatId?: string;
      tabId?: string;
      botId?: string;
      activity?: boolean;
   };
   if (activity) return openActivity();
   const bot = useBots
      .getState()
      .bots.find(({ id, folder }) => id === botId || (worktreeId && `bot::${folder}` === worktreeId));
   if (bot) return showBot(bot.id, chatId);
   // A bot made since the list was read: read it again. VI: Bot mới tạo sau lần đọc danh sách: đọc lại.
   if (botId || worktreeId?.startsWith('bot::')) {
      void api.bots.list().then((bots) => {
         if (!botsSettings().enabled) return;
         useBots.setState({ bots, all: bots, loaded: true });
         const found = bots.find(({ id, folder }) => id === botId || `bot::${folder}` === worktreeId);
         if (found) showBot(found.id, chatId);
      }, () => {});
      return;
   }
   if (!worktreeId) return;
   selectWorktree(worktreeId);
   const tab = (useApp.getState().tabsByWorktree[worktreeId] ?? []).find((one) => (tabId ? one.id === tabId : one.chatId === chatId));
   const group = tab && (useApp.getState().groupsByWorktree[worktreeId] ?? []).find(({ tabOrder }) => tabOrder.includes(tab.id));
   if (tab && group) activateTab(worktreeId, group.id, tab.id);
}

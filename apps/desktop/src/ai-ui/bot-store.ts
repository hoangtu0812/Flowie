// The bots and automations the daemon keeps, as the pane last heard them. The list comes again when
// the daemon says something changed, and when any chat starts or ends a turn, since a bot's line in the
// sidebar shows its chats' work; at most every 300 ms.
// VI: Bot và automation daemon giữ, theo lần pane nghe gần nhất. Danh sách được lấy lại khi daemon báo có
// VI: thay đổi, và khi chat nào bắt đầu hay kết thúc lượt, vì dòng của bot ở sidebar hiện việc của các chat;
// VI: tối đa 300 ms một lần.
import { create } from 'zustand';
import { BOTS_DEFAULTS, type AutomationView, type BotsSettings, type BotView, type RoomView } from '../ai/bot-types';
import type { AgentId } from '../ai/types';
import type { RequestView, Worker } from '../ai/orchestration';
import { api } from './api';
import { useInbox } from './inbox';
import { activateTab, AGENT_NAMES, openActivity, saveSettings, say, selectWorktree, useApp, showProblem } from './store';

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
   // Tells the main process which bot the page shows as the state changes, before React draws the page, so the
   // Files tab's first request already finds its bot.
   // VI: Báo tiến trình chính bot nào đang hiện ngay khi state đổi, trước khi React vẽ trang, để yêu cầu đầu tiên
   // VI: của tab Files đã tìm thấy bot của nó.
   const viewed = () => {
      const { view, botId } = useApp.getState();
      return view === 'bot' ? botId : undefined;
   };
   let told = viewed();
   void api.bots.viewing(told).catch(() => {});
   useApp.subscribe(() => {
      const now = viewed();
      if (now === told) return;
      told = now;
      void api.bots.viewing(now).catch(() => {});
   });
}

// Shows a bot, on its Home Chat unless a chat is named; one it has in a group chat opens that room, as it has no tab of its own.
// VI: Hiện một bot, ở Home Chat trừ khi chỉ định chat khác; chat của nó trong group chat thì mở phòng đó, vì không có tab riêng.
export function showBot(botId: string, chatId?: string) {
   for (const room of chatId ? useBots.getState().rooms : []) {
      const talk = room.talks.find(({ chats }) => chats[botId] === chatId);
      if (talk) return showRoom(room.id, talk.id);
   }
   const bot = useBots.getState().bots.find(({ id }) => id === botId);
   useApp.setState({ view: 'bot', botId, botChatId: chatId ?? bot?.homeChatId });
}

// Shows a group chat, on its newest conversation unless one is named. A named one that was closed is opened again, and
// so is the latest when none is open. With `botId` it scrolls to what that bot is doing there.
// VI: Hiện một group chat, ở cuộc trò chuyện mới nhất trừ khi chỉ định cuộc khác. Cuộc được chỉ định mà đã đóng thì được
// VI: mở lại, và khi không cuộc nào đang mở thì mở lại cuộc mới nhất. Có `botId` thì cuộn tới việc bot đó đang làm ở đấy.
export function showRoom(roomId: string, talkId?: string, botId?: string) {
   const talks = useBots.getState().rooms.find(({ id }) => id === roomId)?.talks ?? [];
   const closed = talkId
      ? talks.find(({ id, ended }) => id === talkId && ended)
      : talks.every(({ ended }) => ended)
        ? [...talks].sort((one, other) => other.at - one.at)[0]
        : undefined;
   useApp.setState({ view: 'room', roomId, roomTalkId: talkId ?? closed?.id, roomBotId: botId });
   if (closed) void api.rooms.reopenTalk(roomId, closed.id).then(refreshBots, showProblem);
}

// Opens one item of a bot, also from another bot's column (DTD-1873). VI: Mở một item của bot, kể cả từ cột của bot khác (DTD-1873).
export function showItem({ botId, number }: { botId: string; number: number }) {
   const bot = useBots.getState().bots.find(({ id }) => id === botId);
   if (bot) useApp.setState({ view: 'bot', botId, botChatId: bot.homeChatId, botHomeOpen: true, botItem: { botId, number } });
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

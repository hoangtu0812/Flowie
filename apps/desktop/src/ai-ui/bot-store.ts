// The bots and automations the daemon keeps, as the pane last heard them. The list comes again when
// the daemon says something changed, and when any chat starts or ends a turn, since a bot's line in the
// sidebar shows its chats' work; at most every 300 ms.
// VI: Bot và automation daemon giữ, theo lần pane nghe gần nhất. Danh sách được lấy lại khi daemon báo có
// VI: thay đổi, và khi chat nào bắt đầu hay kết thúc lượt, vì dòng của bot ở sidebar hiện việc của các chat;
// VI: tối đa 300 ms một lần.
import { create } from 'zustand';
import type { AutomationView, BotView } from '../ai/bot-types';
import type { Worker } from '../ai/orchestration';
import { api } from './api';
import { activateTab, selectWorktree, useApp, openActivity } from './store';

export const useBots = create<{ bots: BotView[]; automations: AutomationView[]; workers: Worker[]; loaded: boolean }>(() => ({
   bots: [],
   automations: [],
   workers: [],
   loaded: false,
}));

let timer: ReturnType<typeof setTimeout> | undefined;
export function refreshBots() {
   if (timer) return;
   timer = setTimeout(() => {
      timer = undefined;
      // The workers listed under a bot's chat are the daemon's orchestration records. VI: Worker liệt kê dưới chat của bot là bản ghi điều phối của daemon.
      void Promise.all([api.bots.list(), api.automations.list(), api.workers()]).then(
         ([bots, automations, workers]) => useBots.setState({ bots, automations, workers, loaded: true }),
         () => {}
      );
   }, 300);
}

export function listenToBots() {
   api.bots.onChanged(refreshBots);
   api.chat.onState(refreshBots);
   refreshBots();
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

// Shows a bot, on its Home Chat unless a chat is named. VI: Hiện một bot, ở Home Chat trừ khi chỉ định chat khác.
export function showBot(botId: string, chatId?: string) {
   const bot = useBots.getState().bots.find(({ id }) => id === botId);
   useApp.setState({ view: 'bot', botId, botChatId: chatId ?? bot?.homeChatId });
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
         useBots.setState({ bots, loaded: true });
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

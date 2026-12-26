// The automations the daemon keeps, as the pane last heard them. The list comes again when the daemon says something changed,
// and when any chat starts or ends a turn, since a run's state is its chat's; at most every 300 ms.
// VI: Các automation daemon giữ, theo lần pane nghe gần nhất. Danh sách được lấy lại khi daemon báo có thay đổi, và khi chat nào
// VI: bắt đầu hay kết thúc lượt, vì trạng thái của một lần chạy là trạng thái chat của nó; tối đa 300 ms một lần.
import { create } from 'zustand';
import type { OldBots, OldChat } from '../ai/old-bots';
import type { AutomationView } from '../ai/schedule';
import { DESK } from '../ai/types';
import { api } from './api';
import { useInbox } from './inbox';
import { countUnread, listed } from './run-tabs';
import { takeRuns } from './runs';
import { activateTab, openActivity, selectWorktree, showWorkerChat, useApp } from './store';
import { useWorkers } from './workers';

// `damaged` are files of automations that could not be read (automations.ts); `old` is what bots and group chats left on this
// computer (old-bots.ts), read once. VI: `damaged` là các file automation không đọc được (automations.ts); `old` là những gì bot và
// VI: group chat để lại trên máy này (old-bots.ts), đọc một lần.
export const useAutomations = create<{ automations: AutomationView[]; damaged: string[]; old?: OldBots; loaded: boolean }>(() => ({ automations: [], damaged: [], loaded: false }));

const allTabs = () => Object.values(useApp.getState().tabsByWorktree).flat();

// The results Activity lists and counts. A worker's are left out, since its coordinator reports for it; its worktree's
// card still marks them, and what a worker asks the person stays a to-do.
// VI: Các kết quả Activity liệt kê và đếm. Kết quả của worker không có ở đây vì agent điều phối báo thay; thẻ worktree của
// VI: nó vẫn đánh dấu, và điều worker hỏi người dùng vẫn là việc cần làm.
export function useResults() {
   const results = useInbox((state) => state.results);
   const workers = useWorkers((state) => state.workers);
   const tabs = useApp((state) => state.tabsByWorktree);
   const chats = new Set(workers.map(({ chatId }) => chatId));
   return listed(results).filter(({ worktreeId, tabId }) => !chats.has(tabs[worktreeId]?.find(({ id }) => id === tabId)?.chatId ?? ''));
}

export function useUnread() {
   const results = useResults();
   const tabs = useApp((state) => state.tabsByWorktree);
   return countUnread(results, Object.values(tabs).flat());
}

// The chats of runs not read yet, with a tab or without. VI: Chat của các lần chạy chưa đọc, còn tab hay không.
export function useUnreadRuns() {
   const results = useInbox((state) => state.results);
   const tabs = useApp((state) => state.tabsByWorktree);
   return new Set(results.filter(({ read }) => !read).map(({ worktreeId, tabId, run }) => run?.chatId ?? tabs[worktreeId]?.find(({ id }) => id === tabId)?.chatId));
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function refreshAutomations() {
   timer ??= setTimeout(() => {
      timer = undefined;
      // A daemon still at work from before an update knows no damaged files; its automations show all the same.
      // VI: Daemon còn chạy việc từ trước bản cập nhật chưa biết file hỏng; automation của nó vẫn phải hiện.
      void Promise.all([api.automations.list(), api.automations.damaged().catch(() => [])]).then(
         ([automations, damaged]) => {
            useAutomations.setState({ automations, damaged, loaded: true });
            takeRuns(automations);
         },
         () => {}
      );
   }, 300);
}

export function listenToAutomations() {
   api.automations.onChanged(refreshAutomations);
   api.chat.onState(refreshAutomations);
   refreshAutomations();
   void api.oldBots().then((old) => useAutomations.setState({ old }), () => {});
}

// An old chat with a bot, or a group chat, goes on as an ordinary chat on the shared desk, or where it is open already.
// VI: Chat cũ với bot, hay group chat, đi tiếp như chat thường ở Bàn chung, hoặc ở nơi nó đang mở sẵn.
export const openOldChat = ({ chatId, agent, name }: OldChat) =>
   showWorkerChat({ worktreeId: allTabs().find((tab) => tab.chatId === chatId)?.worktreeId ?? DESK, chatId, agent, name });

// Where a notification leads: Activity, or a worktree on the tab of its chat, wherever that tab is now.
// VI: Nơi một thông báo dẫn tới: Activity, hoặc worktree ở đúng tab chat của nó, dù tab đó giờ ở đâu.
export function openPlace(place: unknown) {
   const { worktreeId, chatId, tabId, activity } = (place ?? {}) as { worktreeId?: string; chatId?: string; tabId?: string; activity?: boolean };
   if (activity) return openActivity();
   const tab = allTabs().find((one) => (tabId ? one.id === tabId : !!chatId && one.chatId === chatId));
   if (!tab && !worktreeId) return;
   selectWorktree(tab?.worktreeId ?? worktreeId!);
   if (tab) activateTab(tab.worktreeId, tab.id);
}

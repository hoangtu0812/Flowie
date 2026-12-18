// The rules the phone's lists use to read a computer's home, kept free of React Native so
// scripts/check-places.mjs can test them in Node: a terminal's agent state, a worktree's dot, which
// worktrees count as active, what waits in a bot, and where a chat opens.
// VI: Các quy tắc mà danh sách trên điện thoại dùng để đọc trang chính của máy, không phụ thuộc React Native
// VI: để scripts/check-places.mjs kiểm thử được bằng Node: trạng thái agent của terminal, chấm của worktree,
// VI: worktree nào tính là đang chạy, việc chờ trong bot, và chat mở ở đâu.
import type { BotSummary, OverviewTab, OverviewWorktree } from './protocol';

// A live terminal whose agent the daemon follows shows that agent's state.
// VI: Terminal còn sống có agent được daemon theo dõi thì hiện trạng thái của agent.
const AGENT_STATUS: Record<string, string> = { blocked: 'waiting', working: 'working', failed: 'failed', done: 'done' };
export const withAgentState = (tab: OverviewTab): OverviewTab =>
   tab.kind === 'terminal' && tab.status === 'running' && tab.agentState && AGENT_STATUS[tab.agentState]
      ? { ...tab, status: AGENT_STATUS[tab.agentState] }
      : tab;

// A worktree's dot is its most urgent tab's: waiting, then working, then failed, then a live terminal;
// otherwise idle, or ended when it has no tab.
// VI: Chấm của worktree là của tab cấp bách nhất: chờ, rồi đang làm, rồi lỗi, rồi terminal còn sống; còn lại
// VI: là nghỉ, hoặc đã kết thúc khi không có tab nào.
// A live terminal is read by its own status, so one whose agent finished still shows as live.
// VI: Terminal còn sống được đọc theo trạng thái của chính nó, nên terminal có agent đã xong vẫn hiện là còn sống.
const DOT_ORDER = ['waiting', 'working', 'starting', 'failed'];
const liveTerminal = (tab: OverviewTab) => tab.kind === 'terminal' && tab.status === 'running';
export function treeState(tree: OverviewWorktree) {
   const states = tree.tabs.map((tab) => withAgentState(tab).status);
   const urgent = DOT_ORDER.find((status) => states.includes(status));
   if (urgent) return urgent;
   if (tree.tabs.some(liveTerminal)) return 'running';
   return states.length ? 'idle' : 'ended';
}

// Active: an agent waits or works, or a terminal is still alive whatever its agent last did. A failed tab
// alone is not active.
// VI: Đang chạy: có agent chờ hoặc đang làm, hoặc có terminal còn sống bất kể agent của nó vừa làm gì. Chỉ có
// VI: tab lỗi thì không tính.
export const isActive = (tree: OverviewWorktree) =>
   tree.tabs.some((tab) => {
      const status = withAgentState(tab).status;
      return status === 'waiting' || status === 'working' || status === 'starting' || liveTerminal(tab);
   });

// What waits for the person in a bot: questions on its list and permission cards in its chats.
// VI: Những gì chờ người dùng ở một bot: câu hỏi trong danh sách của bot và thẻ xin quyền trong các chat của nó.
export const botRequests = (bot: BotSummary) => bot.needsYou + (bot.waiting ?? 0);

// Where a chat opens: a bot's page for its Home Chat (or when no chat is named), any other chat in its
// worktree, a bot's own chats and workers included.
// VI: Chat mở ở đâu: trang bot với Home Chat của bot (hoặc khi không nêu chat), mọi chat khác mở trong worktree
// VI: của nó, kể cả các chat và worker khác của bot.
export function chatPlace(
   bots: BotSummary[],
   worktreeId: string,
   chatId?: string
): { botId: string } | { worktreeId: string; tabId?: string } {
   const bot = worktreeId.startsWith('bot::') ? bots.find(({ folder }) => `bot::${folder}` === worktreeId) : undefined;
   if (bot && (!chatId || chatId === bot.homeChatId)) return { botId: bot.id };
   return { worktreeId, tabId: chatId };
}

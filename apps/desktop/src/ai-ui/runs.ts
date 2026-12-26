// The runs of automations in this window. The daemon runs them with the app closed too, so what it says of them is compared with the tabs
// here each time: a run nobody saw begin gets its tab, and what it asks or has done then counts as news. Older finished runs that were
// read leave their tabs again; their chats stay in the automation's list of runs.
// VI: Các lần chạy của automation trong cửa sổ này. Daemon chạy chúng cả khi app đóng, nên mỗi lần nghe từ daemon thì so với các tab ở
// VI: đây: lần chạy không ai thấy lúc bắt đầu được mở tab, và điều nó hỏi hay đã làm xong khi đó tính là tin mới. Các lần cũ đã xong và
// VI: đã đọc thì đóng tab; chat của chúng vẫn ở trong danh sách lần chạy của automation.
import type { AutomationView } from '../ai/schedule';
import { DESK, type Tab } from '../ai/types';
import { needsYou, useInbox } from './inbox';
import { olderRuns } from './run-tabs';
import { closeTab, cornered, drafts, meetRun, metRuns, newChatTab, openChat, placeOf, setAgentStatus, useApp, useChats, worktreeById } from './store';

const allTabs = () => Object.values(useApp.getState().tabsByWorktree).flat();

export function takeRuns(automations: AutomationView[]) {
   if (!useApp.getState().loaded) return;
   const runs = automations
      .flatMap(({ id, name, agent, runs }) => runs.flatMap((run) => (run.chatId && run.worktreeId ? [{ automation: id, name, agent, ...run, chatId: run.chatId, worktreeId: run.worktreeId }] : [])))
      .sort((one, other) => one.at - other.at);
   for (const { automation, name, agent, chatId, worktreeId, status, quiet, at } of runs) {
      const known = allTabs().find((tab) => tab.chatId === chatId);
      const unseen = !known && !metRuns.has(chatId) && !quiet && (worktreeId === DESK || !!worktreeById(worktreeId));
      if (unseen) {
         const tab = newChatTab(worktreeId, { agent, chatId, label: name, automation, behind: true });
         // From working, so that what its chat says once read is news, as if this window had been open. VI: Bắt đầu từ đang làm, để điều chat
         // VI: cho biết khi được đọc là tin mới, như thể cửa sổ này vẫn mở.
         setAgentStatus({ paneKey: `${tab.id}:main`, tabId: tab.id, worktreeId, agent, state: 'working', title: name, stateStartedAt: at, updatedAt: Date.now() });
      }
      // One that still works or asks is read even with its tab out of sight. VI: Lần còn đang làm hay đang hỏi được đọc cả khi tab của nó không hiện.
      const going = known && (status === 'working' || status === 'waiting');
      if ((unseen || going) && (useChats.getState()[chatId]?.partial ?? true)) void openChat(chatId, worktreeId, agent).catch(() => {});
   }
   meetRun(...runs.map(({ chatId }) => chatId));
}

function tidyRuns() {
   const state = useApp.getState();
   const unread = new Set(useInbox.getState().results.flatMap(({ tabId, read }) => (read ? [] : [tabId])));
   // Also while a page such as Settings covers it. VI: Kể cả khi một trang như Settings đang che nó.
   const front = state.tiles[placeOf(state)]?.active;
   const corner = cornered(state)?.id;
   const finished = ({ id }: Tab) => {
      const status = state.agentStatus[`${id}:main`];
      return !!status && status.state !== 'working' && !needsYou(status);
   };
   // What the person reads now, has begun to write in, or went on with. VI: Tab người dùng đang đọc, đang viết dở, hoặc đã làm tiếp.
   const keep = ({ id, chatId }: Tab) =>
      unread.has(id) || id === front || id === corner || drafts.has(chatId!) || !!useChats.getState()[chatId!]?.records.some(({ kind }) => kind === 'user');
   for (const tab of olderRuns(allTabs(), finished, keep)) closeTab(tab, false);
}

let timer: ReturnType<typeof setTimeout> | undefined;
const soon = () => {
   timer ??= setTimeout(() => {
      timer = undefined;
      tidyRuns();
   }, 300);
};
export function listenToRuns() {
   useInbox.subscribe(soon);
   useApp.subscribe((state, before) => {
      if (state.agentStatus !== before.agentStatus || state.activeTabByWorktree !== before.activeTabByWorktree || state.activeWorktreeId !== before.activeWorktreeId) soon();
   });
}

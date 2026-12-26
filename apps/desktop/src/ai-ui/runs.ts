// The runs of automations in this window. The daemon runs them with the app closed too, so what it says of them is compared with the tabs
// here each time: a run nobody saw begin gets its tab, and what it asks or has done then counts as news. When a run opens, the finished
// runs of the same automation before it leave their tabs, read or not; that is the only moment tabs go. Their chats stay in the
// automation's list of runs, which says which were not read.
// VI: Các lần chạy của automation trong cửa sổ này. Daemon chạy chúng cả khi app đóng, nên mỗi lần nghe từ daemon thì so với các tab ở
// VI: đây: lần chạy không ai thấy lúc bắt đầu được mở tab, và điều nó hỏi hay đã làm xong khi đó tính là tin mới. Khi một lần chạy mở
// VI: ra, các lần đã xong trước nó của cùng automation rời tab, dù đã đọc hay chưa; đó là lúc duy nhất tab bị đóng hộ. Chat của chúng
// VI: vẫn ở trong danh sách lần chạy của automation, nơi ghi lần nào chưa đọc.
import type { AutomationView } from '../ai/schedule';
import { CUT } from '../ai/turn';
import { DESK, type AgentState, type Tab } from '../ai/types';
import { forgetResults, keepRun, needsYou, noteRun, useInbox } from './inbox';
import { told } from './run-tabs';
import { closeTab, cornered, draftFiles, drafts, meetRun, metRuns, newChatTab, openChat, runName, setAgentStatus, useApp, useChats, withFiles, worktreeById } from './store';
import { leaves } from './tiles';

const allTabs = () => Object.values(useApp.getState().tabsByWorktree).flat();
const statusOfTab = ({ id }: Tab) => useApp.getState().agentStatus[`${id}:main`];
const going = (status?: string) => status === 'started' || status === 'working' || status === 'waiting';

export function takeRuns(automations: AutomationView[]) {
   if (!useApp.getState().loaded) return;
   const runs = automations
      .flatMap(({ id, name, agent, runs }) => runs.flatMap((run) => (run.chatId && run.worktreeId ? [{ automation: id, name, agent, ...run, chatId: run.chatId, worktreeId: run.worktreeId }] : [])))
      .sort((one, other) => one.at - other.at);
   const byChat = new Map(runs.map((run) => [run.chatId, run]));
   const newest = new Map(runs.filter(({ quiet }) => !quiet).map(({ automation, chatId }) => [automation, chatId]));
   for (const { automation, name, agent, chatId, worktreeId, status, quiet, cut, workers, at } of runs) {
      // Its project is not here now: it shows itself once the project is back. VI: Dự án của nó lúc này không có ở đây: nó sẽ tự hiện khi dự án trở lại.
      if (worktreeId !== DESK && !worktreeById(worktreeId)) continue;
      let tab = allTabs().find((one) => one.chatId === chatId);
      const say = (tab: Tab, state: AgentState, detail?: string) =>
         setAgentStatus({ paneKey: `${tab.id}:main`, tabId: tab.id, worktreeId, agent, state, title: name, detail, stateStartedAt: at, updatedAt: Date.now() });
      const fresh = !metRuns.has(chatId);
      if (fresh && !tab && !quiet) {
         // One already followed by another needs no tab to be read later. VI: Lần đã có lần khác theo sau thì không cần tab để đọc về sau.
         const followed = newest.get(automation) !== chatId;
         if (followed && status === 'finished' && !workers) noteRun({ worktreeId, agent, title: name, at, run: { automation, chatId } });
         if (!followed || going(status) || workers || status === 'failed' || cut) {
            tab = newChatTab(worktreeId, { agent, chatId, label: runName(name, at), automation, behind: true });
            // From working, so that what its chat says once read is news, as if this window had been open. VI: Bắt đầu từ đang làm, để điều chat
            // VI: cho biết khi được đọc là tin mới, như thể cửa sổ này vẫn mở.
            say(tab, 'working');
            void openChat(chatId, worktreeId, agent).catch(() => {});
         }
      }
      if (fresh && tab) {
         for (const older of allTabs()) {
            const run = byChat.get(older.chatId ?? '');
            if (older.automation !== automation || older.id === tab.id || (run && (run.at >= at || going(run.status) || run.workers)) || inUse(older)) continue;
            keepRun(older.id, { automation, chatId: older.chatId! });
            closeTab(older, false);
         }
      }
      if (tab && going(status)) {
         meetRun(`going:${chatId}`);
         // One that still works or asks is read even with its tab out of sight. VI: Lần còn đang làm hay đang hỏi được đọc cả khi tab của nó không hiện.
         if (useChats.getState()[chatId]?.partial ?? true) void openChat(chatId, worktreeId, agent).catch(() => {});
      } else if (tab && (fresh || metRuns.has(`going:${chatId}`)) && !metRuns.has(`ended:${chatId}`)) {
         // Seen at work and ended with no window to see it, also cut off with the daemon: news once. The person's own stop is none.
         // VI: Từng thấy đang làm và đã kết thúc khi không có cửa sổ nào thấy, kể cả bị ngắt cùng daemon: là tin mới một lần. Người dùng tự dừng thì không.
         if (!told(statusOfTab(tab), useInbox.getState().results, tab.id, at) && !quiet && (status !== 'stopped' || cut)) {
            say(tab, 'working');
            say(tab, status === 'finished' ? 'done' : 'failed', cut ? CUT.en : undefined);
         }
         meetRun(`ended:${chatId}`);
      }
      meetRun(chatId);
   }
   // What the daemon no longer lists cannot be opened from there. VI: Lần daemon không còn liệt kê thì không mở từ đó được nữa.
   if (useInbox.getState().results.some(({ run }) => run && !byChat.has(run.chatId))) forgetResults(({ run }) => !!run && !byChat.has(run.chatId));
}

// A run's tab that never leaves by itself: at work or asking, failed and not read, in a tile of any desk or in the corner, or with
// something in its message box. One the person opened or wrote in is theirs and names no automation any more (`ownRun`).
// VI: Tab của một lần chạy không bao giờ tự rời đi: đang làm hay đang hỏi, bị lỗi mà chưa đọc, nằm trong một ô của bàn nào đó hay ở góc,
// VI: hoặc có gì đó trong ô nhắn. Lần người dùng đã mở hay đã viết vào là của họ và không còn nêu automation nữa (`ownRun`).
function inUse(tab: Tab) {
   const state = useApp.getState();
   const { id, chatId } = tab;
   const status = statusOfTab(tab);
   return (
      status?.state === 'working' || (!!status && needsYou(status)) ||
      useInbox.getState().results.some((one) => one.tabId === id && !one.read && one.kind === 'failed') ||
      Object.values(state.tiles).some(({ root }) => leaves(root).includes(id)) || cornered(state)?.id === id ||
      drafts.has(chatId!) || draftFiles.has(chatId!) || withFiles.has(chatId!)
   );
}

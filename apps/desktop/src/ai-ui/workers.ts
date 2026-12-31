// The workers that chats and terminals started (`flowie worker start`), from the records the daemon already keeps.
// The daemon says when they change, and a chat's state does as well, for a daemon left running from an older Flowie.
// VI: Các worker mà chat và terminal đã mở (`flowie worker start`), lấy từ bản ghi daemon đã giữ.
// VI: Daemon báo khi chúng đổi, và trạng thái chat cũng báo, dành cho daemon còn chạy từ bản Flowie cũ hơn.
import { useMemo } from 'react';
import { create } from 'zustand';
import type { Shown } from '../ai/orchestration';
import { DESK, type AgentId, type Tab } from '../ai/types';
import { useAutomations } from './automation-store';
import { api } from './api';
import { deskFor, deskOf } from './desk-of';
import { forgetResults } from './inbox';
import { activateTab, frontTab, inSight, newChatTab, openContentTab, ownRun, patchTab, refresh, selectWorktree, showFailure, showProblem, useApp, worktreeById } from './store';
import { showBeside } from './tile-actions';
import { tabTitle } from './Tile';
import { coordinatorOf, leadOf, nestedTabs, ownWords } from './worker-tree';

// `from` is the chat or terminal the dialog gives work from; `answering` the workers' chats whose requests a Workers tile shows.
// VI: `from` là chat hay terminal mà hộp thoại giao việc từ đó; `answering` là chat của các worker có yêu cầu đang hiện trong một ô Workers.
// `names` is what each coordinator was last called, which its workers still go by once its tab is closed; `show` a worker whose line
// a Workers tile is asked to open.
// VI: `names` là tên gần nhất của mỗi coordinator, worker của nó vẫn theo tên đó khi tab đã đóng; `show` là worker mà ô Workers được
// VI: yêu cầu mở dòng.
const NAMES = 'flowie.ai.coordinators';
const kept = (): Record<string, string> => {
   try {
      return JSON.parse(localStorage.getItem(NAMES) ?? '{}');
   } catch {
      return {};
   }
};
export const useWorkers = create<{ workers: Shown[]; from?: Tab; answering: string[]; names: Record<string, string>; show?: string }>(() => ({ workers: [], answering: [], names: kept() }));

const tabOf = (key?: string) => Object.values(useApp.getState().tabsByWorktree).flat().find((tab) => key && coordinatorOf(tab, useApp.getState().ptyIdByTabId) === key);
const tileName = (name?: string) => (name ? `Workers · ${name}` : 'Workers');
function keepNames() {
   const { workers, names } = useWorkers.getState();
   const tiles = Object.values(useApp.getState().tabsByWorktree).flat().filter(({ contentType, path }) => contentType === 'workers' && path);
   const next: typeof names = {};
   for (const key of [...workers.map(({ coordinator }) => coordinator), ...tiles.map(({ path }) => path!)]) {
      // One closed before its workers were read still has its name there. VI: Tab đã đóng trước khi các worker của nó được đọc thì tên vẫn còn ở đó.
      const tab = key in next ? undefined : (tabOf(key) ?? useApp.getState().closedTabs.findLast(({ chatId }) => key === `chat:${chatId}`));
      const name = tab ? tabTitle(tab) : (next[key] ?? names[key] ?? useAutomations.getState().oldNames.find(({ chatId }) => key === `chat:${chatId}`)?.name);
      if (name) next[key] = name;
   }
   for (const { id, worktreeId, path, label } of tiles) if (next[path!] && label !== tileName(next[path!])) patchTab(worktreeId, id, { label: tileName(next[path!]) });
   if (JSON.stringify(next) === JSON.stringify(names)) return;
   useWorkers.setState({ names: next });
   try {
      localStorage.setItem(NAMES, JSON.stringify(next));
   } catch {
      // Storage full or blocked: the names last for this run. VI: Bộ nhớ đầy hay bị chặn: các tên còn trong lần chạy này.
   }
}

const readWorkers = () => api.workers().then((workers) => (useWorkers.setState({ workers }), keepNames()));
let timer: ReturnType<typeof setTimeout> | undefined;
export function refreshWorkers() {
   timer ??= setTimeout(() => {
      timer = undefined;
      void readWorkers().catch(() => {});
   }, 300);
}

export function listenToWorkers() {
   api.onWorkers(refreshWorkers);
   api.chat.onState(refreshWorkers);
   // A tab gets another name, and an agent in a terminal starts to listen, with no chat changing. VI: Tab đổi tên, hay agent trong terminal bắt đầu nghe, mà không chat nào đổi.
   useApp.subscribe((state, before) => {
      if (state.tabsByWorktree !== before.tabsByWorktree || (state.agentStatus !== before.agentStatus && useWorkers.getState().workers.some(({ coordinator }) => coordinator.startsWith('pty:')))) refreshWorkers();
   });
   refreshWorkers();
}

// The tabs of workers that stand under another tab. VI: Các tab của worker nằm dưới một tab khác.
export function useNest() {
   const workers = useWorkers((state) => state.workers);
   const tabs = useApp((state) => state.tabsByWorktree);
   const ptys = useApp((state) => state.ptyIdByTabId);
   return useMemo(() => nestedTabs(Object.values(tabs).flat(), workers, ptys), [tabs, workers, ptys]);
}

// Goes to a tab: at the desk it shows at, or for a worker beside the chat or terminal at the top of those that gave it work, on that
// one's desk, so the person stays where the work was given out (DTD-2195). One sent to a desk of its own is found there.
// VI: Đi tới một tab: ở bàn đang hiện nó, hoặc với worker thì cạnh chat hay terminal trên cùng trong những nơi đã giao việc cho nó, trên bàn của
// VI: nơi đó, để người dùng ở nguyên chỗ đã giao việc (DTD-2195). Worker đã được đưa về bàn riêng thì tìm thấy ở đó.
export function showTab(tab: Tab) {
   const state = useApp.getState();
   const { chatId } = tab;
   const beside = (undo?: () => void) => {
      const now = useApp.getState();
      const { shownOn, tabsByWorktree, ptyIdByTabId } = now;
      const lead = chatId && shownOn[tab.id] !== deskFor(now, tab.worktreeId) ? leadOf(chatId, Object.values(tabsByWorktree).flat(), useWorkers.getState().workers, ptyIdByTabId) : undefined;
      if (lead) {
         undo?.();
         showBeside(tab, lead);
      }
      return !!lead;
   };
   const seen = inSight(state, tab.id);
   if (!seen && beside()) return;
   const desk = deskOf(state, tab);
   selectWorktree(desk);
   activateTab(tab.worktreeId, tab.id);
   // The tab of a new worker comes before the word on who gave it work. The press is answered at once, and put right when that is read,
   // unless the person has gone on by then (DTD-2261). On the desk of its own chat it may have taken the tile of something else by then, which
   // gets it back while no tile has changed since.
   // VI: Tab của worker mới tới trước thông tin ai đã giao việc cho nó. Cú bấm được đáp ngay, rồi sửa lại khi đọc được thông tin đó, trừ khi
   // VI: người dùng đã đi chỗ khác (DTD-2261). Khi ở cùng bàn với chat đó, nó có thể đã chiếm ô của thứ khác, và thứ đó được trả lại ô nếu từ lúc
   // VI: ấy chưa ô nào đổi.
   if (!seen && chatId && !useWorkers.getState().workers.some((worker) => worker.chatId === chatId)) {
      const [before, after] = [state.tiles[desk], useApp.getState().tiles[desk]];
      const undo = () => before && useApp.setState(({ tiles }) => (tiles[desk] === after ? { tiles: { ...tiles, [desk]: before } } : {}));
      void readWorkers().then(() => frontTab()?.id === tab.id && beside(undo), () => {});
   }
}

// Opens a chat tab on screen. A worktree the person chose to keep hidden is listed again for it (only that
// one), so a worker's chat opens even from there instead of the welcome screen; a worktree that is gone
// says so. A chat with no tab here yet (the worker started while the pane was closed) gets one.
// VI: Mở một tab chat lên màn hình. Worktree mà người dùng chọn giữ ẩn được liệt kê lại cho việc này (chỉ
// VI: riêng nó), để chat của worker mở được cả từ đó thay vì ra màn hình chào; worktree đã mất thì báo ra.
// VI: Chat chưa có tab ở đây (worker mở lúc pane đóng) được tạo tab.
export async function showWorkerChat(chat: { worktreeId: string; chatId: string; agent: AgentId; name?: string }) {
   const gone = () => chat.worktreeId !== DESK && !worktreeById(chat.worktreeId);
   if (gone()) {
      await api.repos.reveal(chat.worktreeId).catch(() => {});
      await refresh();
   }
   if (gone()) {
      return showFailure({
         vi: 'Worktree của worker không còn nữa.',
         en: "The worker's worktree is gone.",
      });
   }
   const find = () =>
      (useApp.getState().tabsByWorktree[chat.worktreeId] ?? []).find(({ chatId }) => chatId === chat.chatId);
   if (!find()) newChatTab(chat.worktreeId, { agent: chat.agent, chatId: chat.chatId, label: chat.name, behind: true });
   forgetResults(({ run }) => run?.chatId === chat.chatId);
   const tab = find();
   if (!tab) return;
   ownRun(tab);
   showTab(tab);
}

// What workers told an open terminal that has no agent to hear it, or a chat that is closed: it is for the person. Such a chat is
// opened again, and then it gets the report and goes on; one that is gone leaves the words in the Workers tile.
// VI: Điều worker báo cho một terminal đang mở mà không có agent để nghe, hoặc cho một chat đã đóng: đó là việc của người dùng. Chat
// VI: như vậy được mở lại, rồi nhận báo cáo và làm tiếp; chat không còn nữa thì lời báo vẫn đọc được trong ô Workers.
export function useReports() {
   const workers = useWorkers((state) => state.workers);
   useApp((state) => state.tabsByWorktree);
   return workers.flatMap((worker) => {
      const { said, lead, coordinator } = worker;
      const [kind, chatId] = [coordinator.slice(0, 5), coordinator.slice(5)];
      if (!said || (kind !== 'chat:' && !tabOf(coordinator))) return [];
      const open = async () => {
         if (kind === 'chat:' && lead) {
            await showWorkerChat({ ...lead, chatId, name: useWorkers.getState().names[coordinator] ?? worker.coordinatorName });
            if (tabOf(coordinator)) return;
         }
         const tab = tabOf(coordinator);
         const place = tab ? deskOf(useApp.getState(), tab) : (useApp.getState().activeWorktreeId ?? DESK);
         selectWorktree(place);
         openWorkers(place, tab, worker.id);
      };
      return [{ worker, said, words: ownWords(worker), open: () => void open().catch(showProblem) }];
   });
}

export const startWorker = (from: Tab) => useWorkers.setState({ from });
// From the palette: for the chat or terminal in front, which the worker then reports to. VI: Từ bảng lệnh: cho chat hoặc terminal đang ở trước, và worker sẽ báo lại cho nó.
export function startWorkerHere() {
   const tab = frontTab();
   if (tab && coordinatorOf(tab, useApp.getState().ptyIdByTabId)) return startWorker(tab);
   showFailure({ vi: 'Hãy chọn một chat hoặc terminal trước: worker báo lại cho nơi đó.', en: 'Go to a chat or terminal first: that is where the worker reports.' });
}
// The Workers tile, about one chat or terminal, or about them all. VI: Ô Workers, về một chat hay terminal, hoặc về tất cả.
export function openWorkers(place: string, of?: Tab, show?: string) {
   openContentTab(place, { contentType: 'workers', label: tileName(of && tabTitle(of)), path: of && coordinatorOf(of, useApp.getState().ptyIdByTabId) });
   useWorkers.setState({ show });
}

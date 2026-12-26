// The workers that chats and terminals started (`flowie worker start`), from the records the daemon already keeps.
// The daemon says when they change, and a chat's state does as well, for a daemon left running from an older Flowie.
// VI: Các worker mà chat và terminal đã mở (`flowie worker start`), lấy từ bản ghi daemon đã giữ.
// VI: Daemon báo khi chúng đổi, và trạng thái chat cũng báo, dành cho daemon còn chạy từ bản Flowie cũ hơn.
import { useMemo } from 'react';
import { create } from 'zustand';
import type { Shown } from '../ai/orchestration';
import { DESK, type Tab } from '../ai/types';
import { useAutomations } from './automation-store';
import { api } from './api';
import { frontTab, openContentTab, patchTab, selectWorktree, showFailure, showProblem, showWorkerChat, useApp } from './store';
import { tabTitle } from './Tile';
import { coordinatorOf, nestedTabs, ownWords } from './worker-tree';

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
      const name = tab ? tabTitle(tab) : (next[key] ?? names[key] ?? useAutomations.getState().old?.chats.find(({ chatId }) => key === `chat:${chatId}`)?.name);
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

let timer: ReturnType<typeof setTimeout> | undefined;
export function refreshWorkers() {
   timer ??= setTimeout(() => {
      timer = undefined;
      void api.workers().then((workers) => (useWorkers.setState({ workers }), keepNames()), () => {});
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
         const place = tab?.worktreeId ?? useApp.getState().activeWorktreeId ?? DESK;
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

// The runs of flows (DTD-2281) as the daemon tells them, and the ways to the Flow tile and to a step's session.
// VI: Các lần chạy quy trình (DTD-2281) theo lời daemon, và các lối tới ô Quy trình và tới phiên của một bước.
import { create } from 'zustand';
import type { RunView } from '../ai/flow-runs';
import { DESK, type AgentId, type Tab } from '../ai/types';
import { api } from './api';

import { frontTab, newChatTab, openContentTab, refresh, showFailure, showProblem, useApp, workOf, worktreeById } from './store';
import type { HandedTask } from './task-hands';
import { showBeside } from './tile-actions';
import { showTab } from './workers';

// `giving` is what the dialog was opened with; `show` the run a Flow tile is asked to show.
// VI: `giving` là những gì hộp thoại được mở cùng; `show` là lần chạy mà ô Quy trình được yêu cầu hiện.
export type Giving = { place: string; task?: Pick<HandedTask, 'identifier' | 'title'>; from?: Tab };
export const useFlows = create<{ runs: RunView[]; giving?: Giving; show?: string }>(() => ({ runs: [] }));

export const refreshFlows = () =>
   api.flows.runs().then(
      // An answer that comes late is not put over a newer one. VI: Câu trả lời tới trễ không đè lên câu mới hơn.
      (runs) => useFlows.setState((state) => ({ runs: runs.map((run) => state.runs.find(({ id, rev }) => id === run.id && rev > run.rev) ?? run) })),
      // An older daemon still at work has none. VI: Daemon cũ còn đang chạy thì không có.
      () => {}
   );
export function listenToFlows() {
   api.flows.onChange(() => void refreshFlows());
   void refreshFlows();
}

const projectOf = (place: string) => worktreeById(place)?.repoId ?? place.split('::')[0];
// The runs a place shows: those of its project, or all on the shared desk; those that need the person first, those that ended last.
// VI: Các lần chạy một nơi hiện: của dự án nơi đó, hoặc tất cả ở Bàn chung; lần cần người dùng đứng đầu, lần đã xong đứng cuối.
export const runsAt = (runs: RunView[], place: string) =>
   runs
      .filter(({ worktreeId }) => place === DESK || projectOf(worktreeId) === projectOf(place))
      .toSorted((one, other) => Number(!!one.endedAt) - Number(!!other.endedAt) || Number(!!other.asks.length) - Number(!!one.asks.length) || other.startedAt - one.startedAt);

const flowTabs = () => Object.values(useApp.getState().tabsByWorktree).flat().filter(({ contentType }) => contentType === 'flow');
// Goes to a run: in the Flow tile that already shows its project, or in a new one. VI: Tới một lần chạy: trong ô Quy trình đang hiện dự án của nó, hoặc trong ô mới.
export function openFlow(place: string, show?: string) {
   const tab = flowTabs().find(({ worktreeId }) => projectOf(worktreeId) === projectOf(place)) ?? (show ? flowTabs().find(({ worktreeId }) => worktreeId === DESK) : undefined);
   if (tab) showTab(tab);
   else openContentTab(place, { contentType: 'flow' });
   useFlows.setState({ show });
}

export const giveTask = (giving: Giving) => useFlows.setState({ giving });
// From the palette: for the project in sight. VI: Từ bảng lệnh: cho dự án đang xem.
export function giveTaskHere() {
   const place = workOf(useApp.getState());
   const from = frontTab();
   giveTask({ place, from: from?.chatId ? from : undefined });
}

// A step's session, beside the Flow tile it was pressed in. VI: Phiên của một bước, cạnh ô Quy trình vừa được bấm.
export async function showStep(tile: Tab, { chatId, worktreeId, agent }: { chatId: string; worktreeId: string; agent?: AgentId }, name: string) {
   const find = () => Object.values(useApp.getState().tabsByWorktree).flat().find((tab) => tab.chatId === chatId);
   if (!find() && !worktreeById(worktreeId)) {
      await api.repos.reveal(worktreeId).catch(() => {});
      await refresh();
   }
   if (!worktreeById(worktreeId)) return showFailure({ vi: 'Worktree của bước này không còn nữa.', en: 'The worktree of this step is gone.' });
   if (!find()) newChatTab(worktreeId, { agent, chatId, label: name, behind: true });
   const tab = find();
   if (tab) showBeside(tab, tile);
}

export type Waiting = { run: RunView; ask: RunView['asks'][number]; open: () => void };
export function useFlowAsks(): Waiting[] {
   const runs = useFlows((state) => state.runs);
   return runs.flatMap((run) => run.asks.map((ask) => ({ run, ask, open: () => openFlow(run.worktreeId, run.id) })));
}

// Starts the run and shows it where it was asked for. VI: Bắt đầu lần chạy và hiện nó ở nơi vừa yêu cầu.
export async function startRun(given: Record<string, unknown>, place: string) {
   const run = await api.flows.start(given);
   await refreshFlows();
   openFlow(place, run.id);
}
export const act = (what: Promise<unknown>) => what.then(refreshFlows, (cause) => (showProblem(cause), refreshFlows()));

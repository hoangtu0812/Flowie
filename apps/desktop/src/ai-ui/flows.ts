// The runs of flows (DTD-2281) as the daemon tells them, and the ways to the Flow tile and to a step's session.
// VI: Các lần chạy quy trình (DTD-2281) theo lời daemon, và các lối tới ô Quy trình và tới phiên của một bước.
import { useEffect } from 'react';
import { create } from 'zustand';
import type { RunView } from '../ai/flow-runs';
import { DESK, type AgentId, type Tab } from '../ai/types';
import { api } from './api';
import { deskOf } from './desk-of';

import { draftFiles, drafts, frontTab, newChatTab, openContentTab, refresh, showFailure, showProblem, useApp, useChats, withFiles, workOf, worktreeById } from './store';
import type { HandedTask } from './task-hands';
import { showBeside, showInPlaceOf } from './tile-actions';
import { leaves, MOST_TILES } from './tiles';
import { showTab } from './workers';

// `giving` is what the dialog was opened with; `show` the run a Flow tile is asked to show.
// VI: `giving` là những gì hộp thoại được mở cùng; `show` là lần chạy mà ô Quy trình được yêu cầu hiện.
export type Giving = { place: string; task?: Pick<HandedTask, 'identifier' | 'title'>; from?: Tab };
// `setUp` is the place whose Flow tile is asked to show the drawing board. `follow`, by Flow tile: whether the session beside it goes with
// the step at work, and the tab of the one tile it opened for that.
// VI: `setUp` là nơi mà ô Quy trình được yêu cầu hiện bảng vẽ. `follow`, theo từng ô Quy trình: phiên bên cạnh có đi theo bước đang chạy
// VI: không, và tab của đúng một ô mà nó đã mở cho việc đó.
// `saved` goes up when a phone saves flows, so an open board reads them again. VI: `saved` tăng khi điện thoại lưu quy trình, để bảng vẽ đang mở đọc lại.
type Follow = { on: boolean; opened?: string };
export const useFlows = create<{ runs: RunView[]; giving?: Giving; show?: string; setUp?: string; follow: Record<string, Follow | undefined>; saved: number }>(() => ({ runs: [], follow: {}, saved: 0 }));
const setFollow = (id: string, more: Partial<Follow>) => useFlows.setState(({ follow }) => ({ follow: { ...follow, [id]: { on: false, ...follow[id], ...more } } }));

export const refreshFlows = () =>
   api.flows.runs().then(
      // An answer that comes late is not put over a newer one. VI: Câu trả lời tới trễ không đè lên câu mới hơn.
      (runs) => useFlows.setState((state) => ({ runs: runs.map((run) => state.runs.find(({ id, rev }) => id === run.id && rev > run.rev) ?? run) })),
      // An older daemon still at work has none. VI: Daemon cũ còn đang chạy thì không có.
      () => {}
   );
export function listenToFlows() {
   api.flows.onChange(() => void refreshFlows());
   api.flows.onSaved(() => useFlows.setState(({ saved }) => ({ saved: saved + 1 })));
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
export function setUpFlows(place: string) {
   openFlow(place);
   useFlows.setState({ setUp: place });
}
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
type Session = { chatId: string; worktreeId: string; agent?: AgentId };
const tabOf = (chatId?: string) => Object.values(useApp.getState().tabsByWorktree).flat().find((tab) => tab.chatId === chatId);
async function sessionTab({ chatId, worktreeId, agent }: Session, name: string) {
   const find = () => tabOf(chatId);
   if (!find() && !worktreeById(worktreeId)) {
      await api.repos.reveal(worktreeId).catch(() => {});
      await refresh();
   }
   if (!worktreeById(worktreeId)) return void showFailure({ vi: 'Worktree của bước này không còn nữa.', en: 'The worktree of this step is gone.' });
   if (!find()) newChatTab(worktreeId, { agent, chatId, label: name, behind: true });
   return find();
}
const leavesBy = (tile: Tab) => {
   const state = useApp.getState();
   const tiles = state.tiles[deskOf(state, tile)];
   return tiles ? { zoom: tiles.zoom, ids: leaves(tiles.root) } : { zoom: false, ids: [] };
};
// Pinned there: following ends. VI: Ghim ở đó: thôi đi theo.
export async function showStep(tile: Tab, session: Session, name: string) {
   setFollow(tile.id, { on: false });
   const tab = await sessionTab(session, name);
   if (!tab) return;
   const before = leavesBy(tile).ids.includes(tab.id);
   showBeside(tab, tile);
   if (!before) setFollow(tile.id, { opened: tab.id });
}

// The step at work whose session is to stand beside: the one that does already while it still works, or else the one begun last.
// VI: Bước đang làm có phiên cần đứng cạnh: bước đang đứng đó khi nó còn làm, không thì bước bắt đầu sau cùng.
function atWork({ steps }: RunView, opened?: string) {
   const busy = steps.filter(({ state, chatId, worktreeId }) => (state === 'run' || state === 'ask') && chatId && worktreeId);
   return busy.find(({ chatId }) => opened && tabOf(chatId)?.id === opened) ?? busy.toSorted((one, other) => (other.startedAt ?? 0) - (one.startedAt ?? 0))[0];
}
// A tile is left as it is while the person is in it, has words there that were not sent, or is asked something there.
// VI: Ô được để nguyên khi người dùng đang ở trong nó, còn chữ chưa gửi ở đó, hoặc đang được hỏi điều gì ở đó.
export function inUse(id: string) {
   const tile = document.querySelector(`[data-tile="${CSS.escape(id)}"]`);
   const chatId = Object.values(useApp.getState().tabsByWorktree).flat().find((tab) => tab.id === id)?.chatId;
   return !!tile && (tile.matches(':hover') || tile.contains(document.activeElement) || (!!chatId && (drafts.has(chatId) || draftFiles.has(chatId) || withFiles.has(chatId) || useChats.getState()[chatId]?.state.status === 'waiting')));
}
const going = new Set<string>();
// Brings the session of the step at work to the tile this one opened, and to no other. VI: Đưa phiên của bước đang làm vào đúng ô mà ô này đã mở, không đụng ô nào khác.
async function follow(tile: Tab, run: RunView, name: (step: RunView['steps'][number]) => string) {
   const { opened } = useFlows.getState().follow[tile.id] ?? {};
   const { zoom, ids } = leavesBy(tile);
   const step = atWork(run, opened);
   if (going.has(tile.id) || zoom || !step) return;
   // The person closed or moved the tile it had opened. VI: Người dùng đã đóng hoặc dời ô mà nó mở.
   if (opened && !ids.includes(opened)) return setFollow(tile.id, { on: false, opened: undefined });
   const shown = tabOf(step.chatId);
   if ((shown && ids.includes(shown.id)) || (opened ? inUse(opened) : ids.length >= MOST_TILES)) return;
   going.add(tile.id);
   try {
      const tab = await sessionTab({ chatId: step.chatId!, worktreeId: step.worktreeId!, agent: step.agent }, name(step));
      if (!tab || !useFlows.getState().follow[tile.id]?.on || (opened && inUse(opened))) return;
      if (opened) showInPlaceOf(tab, opened, tile);
      else showBeside(tab, tile, true);
      setFollow(tile.id, { opened: tab.id });
   } catch {
      // Tried again with the next look. VI: Thử lại ở lần xem kế tiếp.
   } finally {
      going.delete(tile.id);
   }
}
// Looks again whenever the tile draws, which it does every second while a run goes on: what kept the session in place may be over.
// VI: Xem lại mỗi khi ô vẽ, mà khi còn lần chạy thì mỗi giây một lần: điều giữ phiên ở yên có thể đã qua.
export function useFollowing(tile: Tab, run: RunView | undefined, visible: boolean, name: (step: RunView['steps'][number]) => string) {
   const on = useFlows((state) => !!state.follow[tile.id]?.on);
   useEffect(() => {
      if (on && visible && run && !run.endedAt) void follow(tile, run, name);
   });
   return on;
}
export const toggleFollow = (tile: Tab) => {
   const { on, opened } = useFlows.getState().follow[tile.id] ?? {};
   setFollow(tile.id, { on: !on, opened: opened && leavesBy(tile).ids.includes(opened) ? opened : undefined });
};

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

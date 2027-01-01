// The runs of flows (DTD-2281) as the daemon tells them, and the ways to the Flow tile and to a step's session.
// VI: Các lần chạy quy trình (DTD-2281) theo lời daemon, và các lối tới ô Quy trình và tới phiên của một bước.
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { FlowEntry } from '../ai/flow-log';
import type { Words } from '../ai/flow';
import type { PmRoom } from '../ai/flow-plan';
import type { RoomView } from '../ai/flow-rooms';
import type { RunView } from '../ai/flow-runs';
import { DESK, type AgentId, type Tab } from '../ai/types';
import { api, RequestFailed } from './api';
import { deskFor, deskOf } from './desk-of';
import { refreshRooms, setWords, usePm, withTask } from './pm-room';
import { roomOfDesk } from './project-desks';

import { addRepo, draftFiles, drafts, frontTab, allWorktrees, isGit, newChatTab, newTab, openContentTab, refresh, selectWorktree, showFailure, showProblem, useApp, useChats, withFiles, workOf, worktreeById } from './store';
import type { HandedTask } from './task-hands';
import { showBeside, showInPlaceOf } from './tile-actions';
import { leaves, MOST_TILES } from './tiles';
import { showTab, useWorkers } from './workers';

// `giving` is what the dialog was opened with; `show` the run a Flow tile is asked to show.
// VI: `giving` là những gì hộp thoại được mở cùng; `show` là lần chạy mà ô Quy trình được yêu cầu hiện.
// `words` come from the room's box, which is emptied by `given` only once the task was taken. VI: `words` tới từ ô nhập của phòng, ô đó chỉ được `given` xoá khi task đã được nhận.
export type Giving = { place: string; task?: Pick<HandedTask, 'identifier' | 'title'>; from?: Tab; words?: string; given?: () => void };
// `setUp` is the place whose Flow tile is asked to show the drawing board. `follow`, by Flow tile: whether the session beside it goes with
// the step at work, and the tab of the one tile it opened for that.
// VI: `setUp` là nơi mà ô Quy trình được yêu cầu hiện bảng vẽ. `follow`, theo từng ô Quy trình: phiên bên cạnh có đi theo bước đang chạy
// VI: không, và tab của đúng một ô mà nó đã mở cho việc đó.
// `saved` goes up when a phone saves flows, so an open board reads them again. VI: `saved` tăng khi điện thoại lưu quy trình, để bảng vẽ đang mở đọc lại.
// `rooms`: the queue and the past tasks of each desk (DTD-2329). `news` goes up when anything in a run or a room changed. `guests`, by Team
// tile: the tab of the bot whose own chat or terminal is shown in the column of that tile (Panes.tsx).
// VI: `rooms`: hàng chờ và các task đã qua của từng bàn (DTD-2329). `news` tăng khi có gì đó trong lần chạy hay phòng vừa đổi. `guests`, theo từng ô
// VI: Đội: tab của bot đang có chat riêng hay terminal hiện trong cột của ô đó (Panes.tsx).
type Follow = { on: boolean; opened?: string };
type Flows = { runs: RunView[]; rooms: RoomView[]; news: number; giving?: Giving; show?: string; setUp?: string; follow: Record<string, Follow | undefined>; guests: Record<string, string | undefined>; saved: number };
export const useFlows = create<Flows>(() => ({ runs: [], rooms: [], news: 0, follow: {}, guests: {}, saved: 0 }));
export const setGuest = (tile: string, tab?: string) => useFlows.setState(({ guests }) => (guests[tile] === tab ? {} : { guests: { ...guests, [tile]: tab } }));
// The desk whose room takes what is given at a place. VI: Bàn có phòng nhận những gì được giao ở một nơi.
export const useDeskFor = (place: string) => useApp((state) => deskFor(state, place));
export function useRoom(desk: string) {
   const rooms = useFlows((state) => state.rooms);
   const deskOfRepo = useApp((state) => state.deskOfRepo);
   return useMemo(() => roomOfDesk(rooms, desk, (id) => deskFor({ deskOfRepo }, id)), [rooms, deskOfRepo, desk]);
}

// What was said in each run, read on from the last entry known. VI: Những gì đã nói trong từng lần chạy, đọc tiếp từ mục cuối đã biết.
export const useLogs = create<Record<string, FlowEntry[] | undefined>>(() => ({}));
const reading = new Map<string, Promise<void>>();
export function readLog(runId: string): Promise<void> {
   // One at a time, so no entry is read twice; what came meanwhile is read by the next. VI: Mỗi lúc một lần đọc, để không mục nào bị đọc hai lần; mục tới trong lúc đó do lần sau đọc.
   const next = (reading.get(runId) ?? Promise.resolve()).then(async () => {
      const had = useLogs.getState()[runId];
      const more = await api.flows.log(runId, had?.at(-1)?.n ?? 0);
      if (more.length || !had) useLogs.setState({ [runId]: [...(had ?? []), ...more] });
   }).catch(() => {});
   reading.set(runId, next);
   return next;
}

const setFollow = (id: string, more: Partial<Follow>) => useFlows.setState(({ follow }) => ({ follow: { ...follow, [id]: { on: false, ...follow[id], ...more } } }));

// The PM rooms are read beside the runs, and one failing leaves the other. VI: Phòng PM được đọc cạnh các lần chạy, bên này lỗi thì bên kia vẫn còn.
export const refreshFlows = () => Promise.all([refreshRuns(), refreshRooms()]);
const refreshRuns = () =>
   Promise.all([api.flows.runs(), api.flows.rooms()]).then(
      // An answer that comes late is not put over a newer one. VI: Câu trả lời tới trễ không đè lên câu mới hơn.
      ([runs, rooms]) => useFlows.setState((state) => ({ rooms, news: state.news + 1, runs: runs.map((run) => state.runs.find(({ id, rev }) => id === run.id && rev > run.rev) ?? run) })),
      // An older daemon still at work has none. VI: Daemon cũ còn đang chạy thì không có.
      () => {}
   );
export function listenToFlows() {
   api.flows.onChange(() => void refreshFlows());
   // A task given by words in a chat opens the room too; without a run it waits there. VI: Task giao bằng lời trong chat cũng mở phòng; không có lần chạy thì nó đang chờ ở đó.
   api.app.on('ai:flow:given', ({ desk, runId }) => void refreshFlows().then(() => openFlow(String(desk), runId ? String(runId) : undefined)));
   api.flows.onSaved(() => useFlows.setState(({ saved }) => ({ saved: saved + 1 })));
   // A project that was just added has a room too, and the daemon only tells of changes in the rooms. Without this its tile would show no PM. VI: Dự án vừa thêm cũng có
   // VI: phòng, mà daemon chỉ báo khi trong phòng có thay đổi. Thiếu bước này, ô của dự án đó sẽ không có PM.
   useApp.subscribe((now, was) => now.deskOfRepo !== was.deskOfRepo && void refreshRooms());
   void refreshFlows();
}

// The desk whose room shows a run: the one it was given at. When that desk is no longer listed, the project's own, so a run at work can
// always be reached and stopped. VI: Bàn có phòng hiện lần chạy: bàn đã giao nó. Khi bàn đó không còn trong danh sách thì là bàn chính của dự
// VI: án, để lần chạy đang làm luôn tới được và dừng được.
export const roomOf = ({ desk }: Pick<RunView, 'desk'>) => deskFor(useApp.getState(), desk === DESK || worktreeById(desk) ? desk : (allWorktrees().find(({ id, isMainWorktree }) => isMainWorktree && id.split('::')[0] === desk.split('::')[0])?.id ?? DESK));
// The runs of a desk's room: those that need the person first, those that ended last. VI: Các lần chạy của phòng một bàn: lần cần người dùng đứng đầu, lần đã xong đứng cuối.
export const runsAt = (runs: RunView[], place: string) =>
   runs
      .filter((run) => roomOf(run) === place)
      .toSorted((one, other) => Number(!!one.endedAt) - Number(!!other.endedAt) || Number(!!other.asks.length) - Number(!!one.asks.length) || other.startedAt - one.startedAt);

const flowTabs = () => Object.values(useApp.getState().tabsByWorktree).flat().filter(({ contentType }) => contentType === 'flow');
export function setUpFlows(place: string) {
   openFlow(place);
   useFlows.setState({ setUp: place });
}
// Opens the room of a desk, or that of a run: each desk has one. VI: Mở phòng của một bàn, hoặc phòng của một lần chạy: mỗi bàn có một phòng.
export function openFlow(place: string, show?: string) {
   const run = useFlows.getState().runs.find(({ id }) => id === show);
   const desk = run ? roomOf(run) : deskFor(useApp.getState(), place);
   const tab = flowTabs().find(({ worktreeId }) => worktreeId === desk);
   if (tab) showTab(tab);
   else {
      selectWorktree(desk);
      openContentTab(desk, { contentType: 'flow' });
   }
   useFlows.setState({ show });
}

// The projects a flow can run in, and one more that the person picks a folder for; undefined when they cancel, and a folder no flow can run in is refused.
// VI: Các dự án mà quy trình chạy được, và thêm một dự án do người dùng chọn thư mục; undefined khi họ huỷ, còn thư mục mà quy trình không chạy được thì bị từ chối.
export const gitProjects = () => allWorktrees().filter(({ id, isMainWorktree }) => isMainWorktree && isGit(id));
export async function addGitProject() {
   const repo = await addRepo(undefined, true);
   const main = repo && gitProjects().find(({ repoId }) => repoId === repo.id);
   if (repo && !main) throw new RequestFailed({ vi: `Không thấy thư mục làm việc của ${repo.displayName}.`, en: `No working folder of ${repo.displayName} was found.` });
   return main?.id;
}

// The PM rooms a desk shows: its project's, or one for each repository of a project that has several.
// VI: Các phòng PM mà một bàn hiện: phòng của dự án, hoặc mỗi repository một phòng khi dự án có nhiều repository.
export const pmRoomsAt = (desk: string) => (usePm.getState().rooms ?? []).filter((room) => deskFor(useApp.getState(), room.desk) === desk);
// A project whose folder has no Git, so its PM cannot work yet. VI: Dự án có thư mục không có Git, nên PM của nó chưa làm việc được.
export const needsGit = (place: string) => place !== DESK && !!worktreeById(place) && !isGit(place);
// Whether the room a place opens is that of a PM, or says what one needs; until the daemon told of its rooms, every project with Git has one (DeskList.tsx).
// VI: Phòng mở ra từ một nơi có phải là phòng của PM, hoặc nói PM cần gì, không; khi daemon chưa kể về các phòng thì dự án nào có Git cũng có (DeskList.tsx).
export const hasPm = (place: string) => (usePm.getState().rooms ? pmRoomsAt(deskFor(useApp.getState(), place)).length > 0 : isGit(place)) || needsGit(place);
// The same for a tab, followed; none for a tab that is no room. VI: Cũng vậy cho một tab, có theo dõi; tab không phải phòng thì không có.
const NO_ROOMS: PmRoom[] = [];
export const usePmRooms = (tab: Pick<Tab, 'contentType' | 'worktreeId'>) => usePm(useShallow(() => (tab.contentType === 'flow' ? pmRoomsAt(tab.worktreeId) : NO_ROOMS)));
// The chats of the PMs and of every bot in a job they lead, also a bot whose step went on in another chat: the person speaks to these in the room.
// VI: Chat của các PM và của mọi bot trong việc do PM dẫn, kể cả bot mà bước của nó đã sang chat khác: người dùng nói với chúng ở trong phòng.
export function usePmChats() {
   const rooms = usePm((state) => state.rooms);
   const runs = useFlows((state) => state.runs);
   const workers = useWorkers((state) => state.workers);
   return useMemo(() => {
      const led = runs.filter((run) => run.led);
      const pms = new Set([...(rooms ?? []).map(({ pm }) => pm.chatId), ...led.map(({ lead }) => lead)]);
      return new Set([...pms, ...led.flatMap(({ steps }) => steps.map(({ chatId }) => chatId)), ...workers.filter(({ coordinator }) => pms.has(coordinator.replace(/^chat:/, ''))).map(({ chatId }) => chatId)]);
   }, [rooms, runs, workers]);
}
// Where the project has a PM, the task goes into the box of its room and is not sent: the person sends it, and the PM answers with a plan.
// VI: Nơi dự án có PM, task được đặt vào ô nhập của phòng và chưa gửi: người dùng tự gửi, rồi PM trả lời bằng một kế hoạch.
export function giveTask(giving: Giving) {
   const { place, task } = giving;
   const room = usePm.getState().rooms?.find(({ desk }) => desk.split('::')[0] === place.split('::')[0]);
   if (!room) return useFlows.setState({ giving });
   setWords(room.desk, withTask(usePm.getState().words[room.desk] ?? '', task));
   usePm.setState({ call: room.desk });
   openFlow(place);
}
// From the palette: for the project in sight. VI: Từ bảng lệnh: cho dự án đang xem.
export function giveTaskHere() {
   const place = workOf(useApp.getState());
   const from = frontTab();
   giveTask({ place, from: from?.chatId ? from : undefined });
}

// A step's session, beside the Flow tile it was pressed in. VI: Phiên của một bước, cạnh ô Quy trình vừa được bấm.
export type Session = { chatId: string; worktreeId: string; agent?: AgentId };
export const tabOf = (chatId?: string) => Object.values(useApp.getState().tabsByWorktree).flat().find((tab) => tab.chatId === chatId);
export async function sessionTab({ chatId, worktreeId, agent }: Session, name: string) {
   const find = () => tabOf(chatId);
   if (!find() && !worktreeById(worktreeId)) {
      await api.repos.reveal(worktreeId).catch(() => {});
      await refresh();
   }
   if (!worktreeById(worktreeId)) return void showFailure({ vi: 'Worktree của bước này không còn nữa.', en: 'The worktree of this step is gone.' });
   if (!find()) newChatTab(worktreeId, { agent, chatId, label: name, behind: true });
   return find();
}
// A terminal where a bot works, one for each bot, for the column of the Team tile. VI: Terminal ở nơi một bot làm việc, mỗi bot một cái, cho cột của ô Đội.
export async function shellTab({ chatId, worktreeId }: Session) {
   const id = `team:${chatId}`;
   const find = () => Object.values(useApp.getState().tabsByWorktree).flat().find((tab) => tab.id === id);
   if (!worktreeById(worktreeId)) {
      await api.repos.reveal(worktreeId).catch(() => {});
      await refresh();
   }
   if (!worktreeById(worktreeId)) return void showFailure({ vi: 'Worktree của bước này không còn nữa.', en: 'The worktree of this step is gone.' });
   return find() ?? newTab(worktreeId, { id, behind: true });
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

// All that waits for the person in the rooms: a question of a job, one of a bot, a plan without a yes, and a job that could not begin.
// `approve`: it takes a yes, not an answer. VI: Mọi thứ đang chờ người dùng trong các phòng: câu hỏi của việc, câu hỏi của bot, kế hoạch chưa được
// VI: đồng ý, và việc không bắt đầu được. `approve`: cần một lời đồng ý, không phải câu trả lời.
export type Waiting = { id: string; title: Words; task: { identifier?: string; title: string }; place: string; agent?: AgentId; at?: number; approve?: boolean; open: () => void };
export function useFlowAsks(): Waiting[] {
   const runs = useFlows((state) => state.runs);
   const rooms = usePm((state) => state.rooms);
   return [
      // A paused job waits for nobody: the person stopped it, and its room says what it will ask. VI: Việc đang tạm dừng không chờ ai: người dùng đã dừng nó, và phòng của nó nói nó sẽ hỏi gì.
      ...runs.filter(({ paused }) => !paused).flatMap(({ id, desk, task, asks, steps }): Waiting[] => {
         const one = { task, place: desk, open: () => openFlow(desk, id) };
         return [
            ...asks.map((ask) => ({ ...one, id: ask.id, title: ask.title, agent: steps.find((step) => step.id === ask.step)?.agent, at: ask.at, approve: ask.why === 'gate' || ask.why === 'start' })),
            ...steps.flatMap(({ question, name, agent }) => (question ? [{ ...one, id: question.id, title: { vi: `${name.vi} hỏi: ${question.text}`, en: `${name.en} asks: ${question.text}` }, agent }] : [])),
         ];
      }),
      ...(rooms ?? []).flatMap(({ desk, plans, jobs }): Waiting[] => [
         ...plans.map(({ id, task, at }) => ({ id, task, at, title: { vi: `Kế hoạch: ${task.title}`, en: `Plan: ${task.title}` }, place: desk, approve: true, open: () => openFlow(desk, id) })),
         ...jobs.flatMap(({ id, task, problem }) => (problem ? [{ id, task, title: { vi: `Chưa bắt đầu được: ${problem.vi}`, en: `Could not begin: ${problem.en}` }, place: desk, open: () => openFlow(desk, id) }] : [])),
      ]),
   ];
}

// Gives the task to the desk's room and opens it, also when the task waits there for its turn. VI: Giao task cho phòng của bàn rồi mở phòng, kể cả khi task phải chờ tới lượt ở đó.
export async function startRun(given: Record<string, unknown>, place: string) {
   // The chat that was to lead it may be gone when its turn comes: it starts from this branch then, not from the project's main one.
   // VI: Chat định dẫn task có thể không còn khi tới lượt: khi đó task bắt đầu từ nhánh này, không phải từ nhánh chính của dự án.
   const { run } = await api.flows.give(deskFor(useApp.getState(), place), { worktreeId: place, ...given });
   await refreshFlows();
   openFlow(place, run?.id);
}
export const act = (what: Promise<unknown>) => what.then(refreshFlows, (cause) => (showProblem(cause), refreshFlows()));

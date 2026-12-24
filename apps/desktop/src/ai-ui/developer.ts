// Developer mode (DTD-2021) is another arrangement of the same tabs: a tile shows one tab, so switching modes, splitting or
// replacing a tile never starts a terminal or a chat again. The tab groups of Workspace stay as they are; what follows a
// newly opened, chosen or closed tab here is only which tiles show.
// VI: Developer mode (DTD-2021) là một cách xếp khác của cùng các tab: mỗi ô hiện một tab, nên đổi chế độ, chia hay thay ô không
// VI: bao giờ mở lại terminal hay chat. Các nhóm tab của Workspace giữ nguyên; khi một tab được mở, chọn hay đóng thì ở đây chỉ
// VI: đổi những ô nào đang hiện.
import type { Tab } from '../ai/types';
import { api } from './api';
import { useBots } from './bot-store';
import { activateTab, closeTab, isGit, newTab, openAgent, openContentTab, opensIn, preferredAgent, saveDeveloper, showProblem, useApp } from './store';
import { beside, dropLeaf, grid, isEmpty, leaves, MOST_TILES, placed, show, splitLeaf, twoRows, without, withRatio, type Direction, type Rect, type Tiles } from './tiles';

type State = ReturnType<typeof useApp.getState>;

// The room the tiles have, as last measured (TileBoard). VI: Chỗ dành cho các ô, theo lần đo gần nhất (TileBoard).
export const room: { box: Rect } = { box: { left: 0, top: 0, width: 1200, height: 700 } };
// The tile the next opened tab goes to, when it was opened for that tile. VI: Ô mà tab mở kế tiếp sẽ vào, khi nó được mở cho chính ô đó.
let into: { id: string; until: number } | undefined;

const setTiles = (worktreeId: string, change: (tiles: Tiles) => Tiles | undefined) =>
   useApp.setState((state) => {
      const { [worktreeId]: now, ...rest } = state.tiles;
      const next = now && change(now);
      return next === now ? {} : { tiles: next ? { ...rest, [worktreeId]: next } : rest };
   });

const frontOf = (state: State, worktreeId: string) => {
   const groups = state.groupsByWorktree[worktreeId] ?? [];
   return (groups.find(({ id }) => id === state.activeGroupIdByWorktree[worktreeId]) ?? groups[0])?.activeTabId ?? undefined;
};

// The first tiles of a worktree: the tabs in front of its groups, then the newest. VI: Các ô đầu tiên của worktree: tab đang ở trước của các nhóm, rồi tab mới nhất.
function first(state: State, worktreeId: string, tabs: Tab[]): Tiles | undefined {
   const front = frontOf(state, worktreeId);
   const inFront = (state.groupsByWorktree[worktreeId] ?? []).map(({ activeTabId }) => activeTabId);
   const newest = [...tabs].sort((a, b) => b.createdAt - a.createdAt).map(({ id }) => id);
   const ids = [...new Set([...inFront, ...newest])].filter((id): id is string => tabs.some((tab) => tab.id === id)).slice(0, MOST_TILES);
   return ids.length ? { root: grid(ids), active: front && ids.includes(front) ? front : ids[0]! } : undefined;
}

// The places of the approved mockup: a change, a chat and Git above; a terminal, a board and the processes below.
// VI: Các vị trí của mockup đã duyệt: một thay đổi, chat và Git ở trên; terminal, bảng việc và tiến trình ở dưới.
const PLACES = ['change', 'chat', 'git', 'terminal', 'board', 'processes'] as const;
const placeOf = ({ contentType, launchAgent }: Tab): (typeof PLACES)[number] =>
   contentType === 'agent-session' || (contentType === 'terminal' && launchAgent) ? 'chat'
      : contentType === 'git' || contentType === 'terminal' || contentType === 'board' || contentType === 'processes' ? contentType
         : 'change';

// Lays a worktree out as the mockup does: the tabs already open keep their place and what is missing is opened next to them.
// Nothing here sends an agent a message.
// VI: Xếp một worktree như mockup: tab đang mở giữ vị trí của mình, thứ còn thiếu được mở thêm bên cạnh. Ở đây không gửi tin nhắn
// VI: nào cho agent.
export async function layOut(worktreeId: string) {
   // Which agents are installed is known a moment after the app starts. VI: Agent nào đã cài thì một lát sau khi mở app mới biết.
   if (!useApp.getState().agents.length) {
      await new Promise<void>((resolve) => {
         const done = () => {
            clearTimeout(timer);
            stop();
            resolve();
         };
         const timer = setTimeout(done, 5000);
         const stop = useApp.subscribe(({ agents }) => agents.length && done());
      });
   }
   const tabs = () => useApp.getState().tabsByWorktree[worktreeId] ?? [];
   const git = isGit(worktreeId);
   const missing = new Set(PLACES.filter((place) => !tabs().some((tab) => placeOf(tab) === place)));
   const status = git && missing.has('change') ? await api.git.status(worktreeId).catch(() => undefined) : undefined;
   const { developer, activeWorktreeId } = useApp.getState();
   if (!developer || activeWorktreeId !== worktreeId) return;
   const front = frontOf(useApp.getState(), worktreeId);
   const agent = preferredAgent();
   const change = status?.unstaged[0] ?? status?.staged[0];
   const bot = useBots.getState().bots[0];
   const open: Record<(typeof PLACES)[number], (() => unknown) | false | undefined> = {
      change: git && (() => openContentTab(worktreeId, change ? { contentType: 'diff', path: change.path, staged: !status!.unstaged.length } : { contentType: 'checks' })),
      // An agent that opens in a terminal would start right away, so it waits to be asked for. VI: Agent mở trong terminal sẽ chạy ngay, nên chờ người dùng tự mở.
      chat: agent && opensIn(agent) === 'chat' && (() => openAgent(worktreeId, { agent })),
      git: git && (() => openContentTab(worktreeId, { contentType: 'git' })),
      terminal: () => newTab(worktreeId),
      board: bot && (() => openContentTab(worktreeId, { contentType: 'board', path: bot.id, label: bot.name })),
      processes: () => openContentTab(worktreeId, { contentType: 'processes' }),
   };
   await Promise.all(PLACES.filter((place) => missing.has(place)).map((place) => open[place] && open[place]())).catch(showProblem);
   // One tab for each place, the newest first, then the others while there is room. VI: Mỗi vị trí một tab, mới nhất trước, rồi tới các tab khác khi còn chỗ.
   const left = tabs().toSorted((a, b) => Number(b.id === front) - Number(a.id === front) || b.createdAt - a.createdAt);
   const rows: [string[], string[]] = [[], []];
   PLACES.forEach((place, index) => {
      const at = left.findIndex((tab) => placeOf(tab) === place);
      if (at >= 0) rows[index < 3 ? 0 : 1].push(left.splice(at, 1)[0]!.id);
   });
   for (const { id } of left) if (rows.flat().length < MOST_TILES) rows[rows[0].length > rows[1].length ? 1 : 0].push(id);
   const ids = rows.flat();
   if (!ids.length) return;
   const active = front && ids.includes(front) ? front : (tabs().find((tab) => ids.includes(tab.id) && placeOf(tab) === 'chat')?.id ?? ids[0]!);
   useApp.setState((state) => ({ tiles: { ...state.tiles, [worktreeId]: { root: twoRows(...rows), active } } }));
   focusTile(worktreeId, active);
}

function follow(state: State, before: State) {
   const id = state.activeWorktreeId;
   if (!state.developer || !state.loaded || !id) return;
   const fresh = !before.developer || !before.loaded || before.activeWorktreeId !== id;
   const [tabs, tabsBefore] = [state.tabsByWorktree[id] ?? [], before.tabsByWorktree[id] ?? []];
   const groupChanged = state.groupsByWorktree[id] !== before.groupsByWorktree[id] || state.activeGroupIdByWorktree[id] !== before.activeGroupIdByWorktree[id];
   if (!fresh && tabs === tabsBefore && !groupChanged) return;
   const open = new Set(tabs.map((tab) => tab.id));
   const now = state.tiles[id];
   // Once for each worktree; a layout with more tiles than this was made by the person. VI: Một lần cho mỗi worktree; bố cục nhiều ô hơn thế là do người dùng tự xếp.
   if (fresh && !state.laidOut.includes(id)) {
      useApp.setState({ laidOut: [...state.laidOut, id] });
      if (!now || leaves(now.root).length < 3) void layOut(id);
   }
   const closed = !fresh && tabsBefore.some((tab) => !open.has(tab.id));
   const front = frontOf(state, id);
   // A tab opened behind the one in front (a worker's) changes no tile. VI: Tab mở phía sau tab đang ở trước (của worker) không đổi ô nào.
   const chosen = front !== undefined && !closed && (fresh || front !== frontOf(before, id) || (groupChanged && tabs === tabsBefore));
   let next = now && without(now, open);
   if (!next) next = first(state, id, tabs);
   else if (chosen) {
      const kinds = new Map(tabs.map((tab) => [tab.id, tab.contentType]));
      const isNew = !leaves(next.root).includes(front);
      const target = into && into.until > Date.now() ? into.id : undefined;
      next = show(next, front, { into: target, isDocument: (tab) => kinds.get(tab) === 'diff' || kinds.get(tab) === 'file', box: room.box });
      if (isNew) into = undefined;
   }
   if (next !== now) {
      const { [id]: _old, ...rest } = state.tiles;
      useApp.setState({ tiles: next ? { ...rest, [id]: next } : rest });
   }
   // The tile left in front after a close is the tab in front too. VI: Ô còn lại ở trước sau khi đóng cũng là tab ở trước.
   if (closed && next && !isEmpty(next.active) && next.active !== front) focusTile(id, next.active);
}

export function listenToTiles() {
   useApp.subscribe(follow);
   useApp.subscribe((state, before) => {
      if (state.developer !== before.developer || state.tiles !== before.tiles || state.laidOut !== before.laidOut) saveDeveloper(state);
   });
}

export const toggleDeveloper = () => useApp.setState((state) => ({ developer: !state.developer }));

export function focusTile(worktreeId: string, id: string) {
   const tab = useApp.getState().tabsByWorktree[worktreeId]?.find((one) => one.id === id);
   setTiles(worktreeId, (tiles) => (tiles.active === id ? tiles : { ...tiles, active: id }));
   if (tab && frontOf(useApp.getState(), worktreeId) !== id) activateTab(worktreeId, tab.groupId, id);
}

export const tilesFull = (worktreeId: string) => leaves(useApp.getState().tiles[worktreeId]?.root ?? { type: 'leaf', id: '' }).length >= MOST_TILES;

const current = () => {
   const { developer, view, activeWorktreeId: id, tiles } = useApp.getState();
   return developer && view === 'workspace' && id && tiles[id] ? { id, tiles: tiles[id] } : undefined;
};

export function splitTile(direction: Direction) {
   const at = current();
   const added = `empty:${crypto.randomUUID()}`;
   if (at) setTiles(at.id, ({ root, active }) => ({ root: splitLeaf(root, active, direction, added), active: added }));
}

export const zoomTile = () => {
   const at = current();
   if (at) setTiles(at.id, ({ zoom, ...tiles }) => (zoom ? tiles : { ...tiles, zoom: true }));
};

// Closing a tile closes its tab, as the tab's own × does; an empty tile just goes. VI: Đóng ô là đóng tab của nó, như nút × của tab; ô trống thì chỉ biến mất.
export function closeTile(worktreeId: string, id: string) {
   const tab = useApp.getState().tabsByWorktree[worktreeId]?.find((one) => one.id === id);
   if (tab) return closeTab(tab);
   setTiles(worktreeId, ({ root, active }) => {
      const left = dropLeaf(root, id);
      return left && { root: left, active: active === id ? leaves(left)[0]! : active };
   });
}

export const resizeTiles = (worktreeId: string, path: string, ratio: number) =>
   setTiles(worktreeId, (tiles) => ({ ...tiles, root: withRatio(tiles.root, path, ratio) }));

export function moveFocus(key: string) {
   const at = current();
   const next = at && beside(placed(at.tiles.root, room.box).tiles, at.tiles.active, key);
   if (!next) return;
   focusTile(at.id, next);
   // Its box, list or first button takes the keys; a terminal takes them by itself. VI: Ô nhập, danh sách hoặc nút đầu của nó nhận phím; terminal tự nhận.
   requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-tile="${next}"] :is(textarea, [role="listbox"], [tabindex="0"], button)`)?.focus({ preventScroll: true }));
}

// What the palette opens next goes to the tile in front. VI: Thứ bảng lệnh mở kế tiếp sẽ vào ô đang ở trước.
export function openIntoTile() {
   const at = current();
   if (at) into = { id: at.tiles.active, until: Date.now() + 10_000 };
}

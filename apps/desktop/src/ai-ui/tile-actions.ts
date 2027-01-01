// What is done with the tiles (DTD-2021): a tile shows one tab, so splitting, moving or replacing a tile never starts a terminal
// or a chat again. The tiles follow the tabs as they are opened, chosen and closed, and the tab of the tile in front is the tab in
// front of its desk.
// VI: Các thao tác với ô (DTD-2021): mỗi ô hiện một tab, nên chia, chuyển hay thay ô không bao giờ mở lại terminal hay chat. Các ô
// VI: thay đổi theo khi tab được mở, chọn hay đóng, và tab của ô đang ở trước là tab đang ở trước của bàn đó.
import { DESK, type Tab } from '../ai/types';
import { api } from './api';
import { deskFor, deskOf, isAway, shownAt, tabsByDesk } from './desk-of';
import { closeTab, cornered, frontTab, inSight, isGit, moveTab, newTab, openAgent, openContentTab, opensIn, placeOf, preferredAgent, saveLayout, showProblem, twoIn, useApp } from './store';
import { useFlows } from './flows';
import { nestedTabs } from './worker-tree';
import { useWorkers } from './workers';
import { beside, dropLeaf, grid, isEmpty, leaves, MOST_TILES, moveLeaf, placed, renameLeaves, replaceLeaf, show, showNear, splitLeaf, twoRows, without, withRatio, type Direction, type Rect, type Side, type Tiles } from './tiles';

type State = ReturnType<typeof useApp.getState>;

// The room the tiles have, as last measured (TileBoard). VI: Chỗ dành cho các ô, theo lần đo gần nhất (TileBoard).
export const room: { box: Rect; gap?: number } = { box: { left: 0, top: 0, width: 1200, height: 700 } };
// The tile the next opened tab goes to, when it was opened for that tile. VI: Ô mà tab mở kế tiếp sẽ vào, khi nó được mở cho chính ô đó.
let into: { id: string; until: number } | undefined;

const put = (state: State, worktreeId: string, tiles: Tiles) => {
   const front = isEmpty(tiles.active) ? null : tiles.active;
   return {
      tiles: { ...state.tiles, [worktreeId]: tiles },
      activeTabByWorktree: (state.activeTabByWorktree[worktreeId] ?? null) === front ? state.activeTabByWorktree : { ...state.activeTabByWorktree, [worktreeId]: front },
   };
};
const setTiles = (worktreeId: string, change: (tiles: Tiles) => Tiles) =>
   useApp.setState((state) => {
      const now = state.tiles[worktreeId];
      const next = now && change(now);
      return !next || next === now ? {} : put(state, worktreeId, next);
   });

const emptyTiles = (count: number): Tiles => {
   const ids = Array.from({ length: count }, () => `empty:${crypto.randomUUID()}`);
   return { root: grid(ids), active: ids[0]! };
};
// Empty tiles to fill, in place of the one empty tile a desk starts with. VI: Các ô trống để tự điền, thay cho ô trống duy nhất lúc bàn chưa có gì.
export const layEmpty = (worktreeId: string, count: number) => setTiles(worktreeId, () => emptyTiles(count));

// The first tiles of a worktree: the tab in front, then the newest; one empty tile when nothing is open, so there is always a
// tile to split or fill.
// VI: Các ô đầu tiên của worktree: tab đang ở trước, rồi các tab mới nhất; chưa mở gì thì một ô trống, nên lúc nào cũng có ô để chia
// VI: hoặc điền.
function first(front: string | null | undefined, tabs: Tab[]): Tiles {
   const ids = tabs.toSorted((a, b) => Number(b.id === front) - Number(a.id === front) || b.createdAt - a.createdAt).map(({ id }) => id).slice(0, MOST_TILES);
   return ids.length ? { root: grid(ids), active: ids[0]! } : emptyTiles(1);
}

// The places of the approved mockup: a change, a chat and Git above; a terminal and the processes below.
// VI: Các vị trí của mockup đã duyệt: một thay đổi, chat và Git ở trên; terminal và tiến trình ở dưới.
const PLACES = ['change', 'chat', 'git', 'terminal', 'processes'] as const;
const spotOf = ({ contentType, launchAgent }: Tab): (typeof PLACES)[number] =>
   contentType === 'agent-session' || (contentType === 'terminal' && launchAgent) ? 'chat'
      : contentType === 'git' || contentType === 'terminal' || contentType === 'processes' ? contentType
         : 'change';

// The full set of five, when asked for: the tabs already open keep their place and what is missing is opened next to them.
// Nothing here sends an agent a message.
// VI: Đủ bộ năm ô, khi được yêu cầu: tab đang mở giữ vị trí của mình, thứ còn thiếu được mở thêm bên cạnh. Ở đây không gửi tin nhắn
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
   const tabs = () => tabsByDesk(useApp.getState())[worktreeId] ?? [];
   const git = isGit(worktreeId);
   const missing = new Set(PLACES.filter((place) => !tabs().some((tab) => spotOf(tab) === place)));
   const status = git && missing.has('change') ? await api.git.status(worktreeId).catch(() => undefined) : undefined;
   const { activeWorktreeId, activeTabByWorktree: { [worktreeId]: front } } = useApp.getState();
   if (activeWorktreeId !== worktreeId) return;
   const agent = preferredAgent();
   const change = status?.unstaged[0] ?? status?.staged[0];
   const open: Record<(typeof PLACES)[number], (() => unknown) | false | undefined> = {
      change: git && (() => openContentTab(worktreeId, change ? { contentType: 'diff', path: change.path, staged: !status!.unstaged.length } : { contentType: 'checks' })),
      // An agent that opens in a terminal would start right away, so it waits to be asked for. VI: Agent mở trong terminal sẽ chạy ngay, nên chờ người dùng tự mở.
      chat: agent && opensIn(agent) === 'chat' && (() => openAgent(worktreeId, { agent })),
      git: git && (() => openContentTab(worktreeId, { contentType: 'git' })),
      terminal: () => newTab(worktreeId),
      processes: () => openContentTab(worktreeId, { contentType: 'processes' }),
   };
   await Promise.all(PLACES.filter((place) => missing.has(place)).map((place) => open[place] && open[place]())).catch(showProblem);
   // One tab for each place, the newest first, then the others while there is room. VI: Mỗi vị trí một tab, mới nhất trước, rồi tới các tab khác khi còn chỗ.
   const left = tabs().toSorted((a, b) => Number(b.id === front) - Number(a.id === front) || b.createdAt - a.createdAt);
   const rows: [string[], string[]] = [[], []];
   PLACES.forEach((place, index) => {
      const at = left.findIndex((tab) => spotOf(tab) === place);
      if (at >= 0) rows[index < 3 ? 0 : 1].push(left.splice(at, 1)[0]!.id);
   });
   for (const { id } of left) if (rows.flat().length < MOST_TILES) rows[rows[0].length > rows[1].length ? 1 : 0].push(id);
   const ids = rows.flat();
   if (!ids.length) return;
   const active = front && ids.includes(front) ? front : (tabs().find((tab) => ids.includes(tab.id) && spotOf(tab) === 'chat')?.id ?? ids[0]!);
   useApp.setState((state) => put(state, worktreeId, { root: twoRows(...rows), active }));
}

const NONE: Tab[] = [];
function follow(state: State, before: State) {
   if (!state.loaded) return;
   const id = placeOf(state);
   const arrived = !before.loaded || placeOf(before) !== id;
   const [tabs, front, now] = [tabsByDesk(state)[id] ?? NONE, state.activeTabByWorktree[id], state.tiles[id]];
   const chosen = !!front && (arrived || front !== before.activeTabByWorktree[id]);
   if (!arrived && !chosen && now && tabs === (tabsByDesk(before)[id] ?? NONE)) return;
   let next = now && without(now, new Set(tabs.map((tab) => tab.id)));
   if (!next) next = first(front, tabs);
   // A tab opened behind the one in front changes no tile. VI: Tab mở phía sau tab đang ở trước không đổi ô nào.
   else if (chosen) {
      const kinds = new Map(tabs.map((tab) => [tab.id, tab.contentType]));
      const isNew = !leaves(next.root).includes(front);
      const target = into && into.until > Date.now() ? into.id : undefined;
      next = show(next, front, { into: target, isDocument: (tab) => kinds.get(tab) === 'diff' || kinds.get(tab) === 'file', box: room.box });
      if (isNew) into = undefined;
   }
   if (next !== now) useApp.setState((state) => put(state, id, next));
}

export function listenToTiles() {
   useApp.subscribe(follow);
   useApp.subscribe((state, before) => {
      if (state.tiles !== before.tiles || state.shownOn !== before.shownOn || state.columns !== before.columns || state.corner !== before.corner || state.layout !== before.layout || state.tabsByWorktree !== before.tabsByWorktree || state.loaded !== before.loaded) saveLayout(useApp.getState());
      stopTogether(state, before);
      // Its own tile came into sight, as when its tab was chosen: it is not in the corner any more. VI: Ô của chính nó vừa hiện, như khi tab của nó được chọn: nó không còn ở góc nữa.
      if (state.loaded && state.corner && !cornered(state) && deskWith(state.corner.id)) useApp.setState({ corner: undefined });
      // Closed, and not only on its way to another desk. VI: Đã đóng, chứ không phải đang được dời sang bàn khác.
      if (state.loaded && state.corner && state.tabsByWorktree !== before.tabsByWorktree && !Object.values(state.tabsByWorktree).flat().some(({ id }) => id === state.corner!.id)) useApp.setState({ corner: undefined });
   });
}

export const focusTile = (worktreeId: string, id: string) => setTiles(worktreeId, (tiles) => (tiles.active === id ? tiles : { ...tiles, active: id }));

export const tilesFull = (worktreeId: string) => leaves(useApp.getState().tiles[worktreeId]?.root ?? { type: 'leaf', id: '' }).length >= MOST_TILES;

const current = () => {
   const { view, tiles } = useApp.getState();
   const id = placeOf(useApp.getState());
   return view === 'workspace' && tiles[id] ? { id, tiles: tiles[id] } : undefined;
};

export function splitTile(direction: Direction) {
   const at = current();
   const added = `empty:${crypto.randomUUID()}`;
   if (at) setTiles(at.id, ({ root, active }) => ({ root: splitLeaf(root, active, direction, added), active: added }));
}

export const toggleOverview = () => useApp.setState(({ overview }) => ({ overview: !overview, palette: false }));

export const zoomTile = () => {
   const at = current();
   if (at) setTiles(at.id, ({ zoom, ...tiles }) => (zoom ? tiles : { ...tiles, zoom: true }));
};

// Closing a tile closes its tab, as the tab's own × does; an empty tile just goes, and the last one stays empty. VI: Đóng ô là đóng tab của nó, như nút × của tab; ô trống thì chỉ biến mất, còn ô cuối cùng thì ở lại, để trống.
export function closeTile(worktreeId: string, id: string) {
   const tab = tabsByDesk(useApp.getState())[worktreeId]?.find((one) => one.id === id);
   if (tab) return leaveTab(tab);
   setTiles(worktreeId, (tiles) => {
      const left = dropLeaf(tiles.root, id);
      return left ? { root: left, active: tiles.active === id ? leaves(left)[0]! : tiles.active } : tiles;
   });
}

// What the person's × does to a tab. A bot at work for a PM was only looked at: its tile goes and it works on, as closing the chat would stop it in
// the middle; its thread opens it again. VI: Nút × của người dùng làm gì với một tab. Bot đang làm việc cho PM chỉ là được mở ra xem: ô biến mất còn
// VI: bot vẫn làm tiếp, vì đóng chat là dừng nó giữa chừng; luồng việc mở lại được.
export function leaveTab(tab: Tab) {
   const state = useApp.getState();
   const desk = deskOf(state, tab);
   const tiles = state.tiles[desk];
   const works = useFlows.getState().runs.some((run) => run.led && !run.endedAt && run.steps.some(({ chatId, state: now }) => chatId === tab.chatId && ['run', 'ask', 'limit'].includes(now)));
   if (works && tiles && leaves(tiles.root).includes(tab.id)) shelveTile(desk, tab.id);
   else closeTab(tab);
}

// The tile goes and its tab stays open on the shelf (Desks.tsx), with whatever runs in it. VI: Ô biến mất còn tab vẫn mở trong khay (Desks.tsx), cùng thứ đang chạy trong đó.
export function shelveTile(worktreeId: string, id: string) {
   if (isEmpty(id)) return closeTile(worktreeId, id);
   setTiles(worktreeId, (tiles) => {
      const root = dropLeaf(tiles.root, id);
      return root ? { root, active: tiles.active === id ? leaves(root)[0]! : tiles.active } : emptyTiles(1);
   });
}
export const shelveFront = () => {
   const at = current();
   if (at) shelveTile(at.id, at.tiles.active);
};

// The terminals a person sees on the desk in front: only those can be typed into together. VI: Các terminal đang thấy trên bàn ở trước: chỉ những terminal đó mới gõ chung được.
const seenShells = (state: State) => {
   const place = placeOf(state);
   return room.box.width < twoIn(state) ? [] : (tabsByDesk(state)[place] ?? []).filter((tab) => tab.contentType === 'terminal' && inSight(state, tab.id));
};
export const canTogether = (state: State) => seenShells(state).length > 1;
// An agent does not get it unless its mark is pressed: what is meant for a shell would be a message to it.
// VI: Agent không nhận trừ khi bấm vào nhãn của nó: chữ dành cho shell sẽ thành tin nhắn gửi cho nó.
export const toggleTogether = () =>
   useApp.setState((state) => ({
      together: state.together || !canTogether(state) ? undefined : { place: placeOf(state), ids: seenShells(state).filter((tab) => !tab.launchAgent && !state.agentStatus[`${tab.id}:main`]).map(({ id }) => id) },
   }));
export const getsTyped = (id: string) =>
   useApp.setState(({ together }) => (together ? { together: { ...together, ids: together.ids.includes(id) ? together.ids.filter((one) => one !== id) : [...together.ids, id] } } : {}));
// Nothing is typed into a terminal out of sight: another desk or page, a zoomed tile or a narrow window ends it, and one put away stops getting it.
// VI: Không gõ gì vào terminal đang khuất: sang bàn hay trang khác, phóng to một ô hay cửa sổ hẹp thì tắt, và terminal được cất đi thì thôi nhận.
// So does one where an agent was started by hand. VI: Terminal vừa được mở agent bằng tay cũng vậy.
export function stopTogether(state = useApp.getState(), before = state) {
   const { together } = state;
   if (!together) return;
   if (together.place !== placeOf(state) || !canTogether(state)) return useApp.setState({ together: undefined });
   const ids = together.ids.filter((id) => inSight(state, id) && (!state.agentStatus[`${id}:main`] || before.agentStatus[`${id}:main`]));
   if (ids.length < together.ids.length) useApp.setState({ together: { ...together, ids } });
}

// Only what runs is worth watching from another desk. VI: Chỉ thứ đang chạy mới đáng theo dõi từ bàn khác.
export const canCorner = (tab: Tab | undefined) => tab?.contentType === 'terminal' || tab?.contentType === 'agent-session';
const deskWith = (id: string) => Object.entries(tabsByDesk(useApp.getState())).find(([, tabs]) => tabs.some((tab) => tab.id === id))?.[0];
// A tile shrinks into the corner at once, in place of the one kept there. VI: Ô thu ngay vào góc, thay cho thứ đang được giữ ở đó.
export function cornerTab(id: string) {
   const place = deskWith(id);
   if (!place) return;
   const { top, left } = useApp.getState().corner ?? {};
   leaveCorner();
   const before = useApp.getState().tiles[place]?.root;
   shelveTile(place, id);
   const after = useApp.getState().tiles[place]?.root;
   useApp.setState({ corner: { id, top, left, from: before && after && { before, after } } });
}
// Back to its desk: where it was, while nobody changed that desk's tiles, otherwise where a tab just opened would go.
// VI: Trở về bàn của nó: đúng chỗ cũ khi chưa ai đổi các ô của bàn, không thì vào chỗ mà một tab vừa mở sẽ vào.
export function leaveCorner() {
   const { corner } = useApp.getState();
   const place = corner && deskWith(corner.id);
   if (!place) return;
   useApp.setState({ corner: undefined });
   const { id, from } = corner;
   setTiles(place, (tiles) =>
      from?.after === tiles.root ? { root: from.before, active: id } : show(tiles, id, { isDocument: () => false, box: room.box })
   );
}
// The key: what is in the corner goes back, otherwise the tile in front goes there. VI: Phím tắt: thứ ở góc trở về, không thì ô đang ở trước vào góc.
export function cornerFront() {
   const { corner } = useApp.getState();
   const tab = frontTab();
   if (corner) leaveCorner();
   else if (tab && canCorner(tab)) cornerTab(tab.id);
}

export const moveTile = (worktreeId: string, id: string, to: string, side: Side) => setTiles(worktreeId, (tiles) => ({ ...moveLeaf(tiles, id, to, side), active: id }));

// A running terminal goes on at another desk. With nothing open there, the project's tiles beside it (Git, Checks, Processes,
// the browser) open there in the same places, so the whole screen is about that project.
// VI: Terminal đang chạy sang tiếp ở bàn khác. Bàn đó chưa mở gì thì các ô của dự án nằm cạnh nó (Git, Checks, Processes, trình
// VI: duyệt) mở ở đó đúng vị trí cũ, để cả màn hình nói về dự án ấy.
export async function moveTerminal(tab: Tab, place: string) {
   const { ptyIdByTabId, tiles } = useApp.getState();
   const desks = tabsByDesk(useApp.getState());
   const from = deskOf(useApp.getState(), tab);
   const to = deskFor(useApp.getState(), place);
   const [before, beside, bare] = [tiles[from], desks[from] ?? [], !desks[to]?.length];
   await api.pty.move(ptyIdByTabId[tab.id]!, place);
   moveTab(tab, place);
   if (!before || !bare) return;
   const names = new Map([[tab.id, tab.id]]);
   for (const id of leaves(before.root)) {
      const kind = beside.find((one) => one.id === id)?.contentType;
      if (!(kind === 'processes' || kind === 'browser' || ((kind === 'git' || kind === 'checks') && isGit(place)))) continue;
      openContentTab(place, { contentType: kind, behind: true });
      const opened = useApp.getState().tabsByWorktree[place]!.find(({ contentType }) => contentType === kind)!.id;
      if (![...names.values()].includes(opened)) names.set(id, opened);
   }
   const root = renameLeaves(before.root, (id) => names.get(id));
   if (root) useApp.setState((state) => put(state, to, { root, active: tab.id }));
}

// Shows a worker's tab beside the tab that gave it work, on that tab's desk (DTD-2195).
// VI: Hiện tab của worker cạnh tab đã giao việc cho nó, trên bàn của tab đó (DTD-2195).
// With `behind` the tile in front stays in front. VI: Có `behind` thì ô đang ở trước vẫn ở trước.
export function showBeside(tab: Tab, lead: Tab, behind = false) {
   useApp.setState((state) => {
      const desk = deskOf(state, lead);
      const moved = { ...state, ...shownAt(state, [tab], desk) };
      const tabs = (tabsByDesk(moved)[desk] ?? []).filter(({ id }) => id !== tab.id);
      const now = state.tiles[desk] && without(state.tiles[desk], new Set([tab.id, ...tabs.map(({ id }) => id)]));
      // Workers here and tabs of another project, the last to come at the end. VI: Các worker ở đây và tab của dự án khác, tới sau cùng đứng cuối.
      const away = Object.keys(moved.shownOn).filter((id) => tabs.some((one) => one.id === id && isAway(moved, one)));
      const { nested } = nestedTabs(tabs, useWorkers.getState().workers, state.ptyIdByTabId);
      const guests = [...away, ...[...nested].filter((id) => !away.includes(id))];
      const { shownOn } = moved;
      const next = showNear(now ?? first(lead.id, tabs), tab.id, lead.id, guests, room.box);
      if (behind && now && leaves(next.root).includes(now.active)) return { shownOn, ...put(moved, desk, { ...next, active: now.active }) };
      return { shownOn, activeWorktreeId: desk === DESK ? null : desk, view: 'workspace', ...put(moved, desk, next) };
   });
}
// Shows a tab in the tile of another on the lead's desk; that one goes to the shelf and nothing in it stops. No other tile changes.
// VI: Hiện một tab trong ô của tab khác trên bàn của `lead`; tab kia vào khay và không gì trong nó dừng lại. Không ô nào khác đổi.
export function showInPlaceOf(tab: Tab, old: string, lead: Tab) {
   useApp.setState((state) => {
      const desk = deskOf(state, lead);
      const now = state.tiles[desk];
      if (!now || !leaves(now.root).includes(old) || leaves(now.root).includes(tab.id)) return {};
      const moved = { ...state, ...shownAt(state, [tab], desk) };
      return { shownOn: moved.shownOn, ...put(moved, desk, { ...now, root: replaceLeaf(now.root, old, { type: 'leaf', id: tab.id }), active: now.active === old ? tab.id : now.active }) };
   });
}
// Whether a tile of a desk shows a tab. VI: Có ô nào của một bàn đang hiện một tab không.
export const inTiles = (desk: string, id: string, { tiles } = useApp.getState()) => !!tiles[desk] && leaves(tiles[desk].root).includes(id);
// The whole desk for one tile, or back. VI: Cả bàn cho một ô, hoặc trở lại.
export const zoomOn = (tab: Tab, on: boolean) => setTiles(deskOf(useApp.getState(), tab), ({ zoom: _, ...tiles }) => (on && leaves(tiles.root).includes(tab.id) ? { ...tiles, active: tab.id, zoom: true } : tiles));
export const isZoomed = (tab: Tab) => !!useApp.getState().tiles[deskOf(useApp.getState(), tab)]?.zoom;

// A tab shown at another desk goes to the desk of its worktree, with the others of that worktree beside it. Nothing in them stops.
// VI: Tab đang hiện ở bàn khác về bàn của worktree nó, cùng các tab khác của worktree đó ở cạnh nó. Không gì trong đó dừng lại.
export function openOwnDesk({ id, worktreeId }: Tab) {
   useApp.setState((state) => {
      const all = state.tabsByWorktree[worktreeId] ?? [];
      const here = all.find((tab) => tab.id === id);
      if (!here) return {};
      const desk = deskFor(state, worktreeId);
      const moved = { ...state, ...shownAt(state, all.filter((tab) => deskOf(state, tab) === deskOf(state, here)), desk, true) };
      const { shownOn, tiles, activeTabByWorktree } = moved;
      return { shownOn, tiles, activeTabByWorktree: { ...activeTabByWorktree, [desk]: id }, activeWorktreeId: desk, view: 'workspace' };
   });
}

export const resizeTiles = (worktreeId: string, path: string, ratio: number) =>
   setTiles(worktreeId, (tiles) => ({ ...tiles, root: withRatio(tiles.root, path, ratio) }));

// The tile on that side comes to the front, or with `swap` changes places with the one there. VI: Ô ở phía đó lên phía trước, hoặc với `swap` thì đổi chỗ với ô đang ở trước.
export function moveFocus(key: string, swap = false) {
   const at = current();
   const next = at && beside(placed(at.tiles.root, room.box).tiles, at.tiles.active, key);
   if (!next) return;
   if (swap) return moveTile(at.id, at.tiles.active, next, 'middle');
   focusTile(at.id, next);
   // Its box, list or first button takes the keys; a terminal takes them by itself. VI: Ô nhập, danh sách hoặc nút đầu của nó nhận phím; terminal tự nhận.
   requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-tile="${next}"] :is(textarea, [role="listbox"], [tabindex="0"], button)`)?.focus({ preventScroll: true }));
}

// What the palette opens next goes to the tile in front. VI: Thứ bảng lệnh mở kế tiếp sẽ vào ô đang ở trước.
export function openIntoTile() {
   const at = current();
   if (at) into = { id: at.tiles.active, until: Date.now() + 10_000 };
}

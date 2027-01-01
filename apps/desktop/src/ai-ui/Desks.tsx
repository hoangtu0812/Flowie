// What shows beyond the tiles in sight (DTD-2080): the shelf at the bottom, with every open tab that no tile
// shows, and the overview, with every desk and its tiles in small. Both read the tabs and tiles as they are and keep nothing.
// VI: Những gì hiện ngoài các ô đang thấy (DTD-2080): khay ở đáy, có mọi tab đang mở mà không ô nào hiện, và toàn
// VI: cảnh, có mọi bàn cùng các ô thu nhỏ. Cả hai đọc tab và ô như hiện có, không giữ thêm gì.
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Shown } from '../ai/orchestration';
import { DESK, type AgentStatus, type Tab } from '../ai/types';
import { runsAgent, useShells } from './commands';
import { room } from './tile-actions';
import { useFinished } from './finished';
import type { RunView } from '../ai/flow-runs';
import { pmRoomsAt, runsAt, useFlows, usePmChats } from './flows';
import { usePm } from './pm-room';
import { needsYou, useInbox, type InboxResult } from './inbox';
import { glide } from './motion';
import { pictureOf } from './Panes';
import { labelOf } from './branch-label';
import { tabsByDesk } from './desk-of';
import { projectsOf } from './project-desks';
import { closeTab, placeOf, selectWorktree, useApp, useSay } from './store';
import { plainTitle, TabIcon, useTabName } from './Tile';
import { beside, isEmpty, leaves, placed, type Rect } from './tiles';
import { cn, Leave, StatusGlyph } from './ui';
import { useUpgrade } from './upgrade';
import { loudest, waitsUnder, workerState } from './worker-tree';
import { showTab, useNest, useWorkers } from './workers';

type State = 'waiting' | 'failed' | 'done' | 'working';
const LOUDEST: (State | undefined)[] = ['waiting', 'failed', 'done', 'working'];
const rank = (state?: State) => (state ? LOUDEST.indexOf(state) : LOUDEST.length);
const NO_TABS: Tab[] = [];

// An agent's state; what it finished counts until it is looked at. VI: Trạng thái của agent; việc nó đã xong được tính cho tới khi người dùng xem.
function agentState(status: AgentStatus | undefined, results: InboxResult[], tabId: string): State | undefined {
   if (status && needsYou(status)) return 'waiting';
   return results.find((one) => one.tabId === tabId && !one.read)?.kind ?? (status?.state === 'working' ? 'working' : undefined);
}
type Known = { results: InboxResult[]; workers: Shown[]; flows: RunView[] };
function agentStateOf(tab: Tab, status: AgentStatus | undefined, { results, workers, flows }: Known): State | undefined {
   if (tab.contentType === 'flow') return runsAt(flows, tab.worktreeId).some(({ asks }) => asks.length) || pmRoomsAt(tab.worktreeId).some(({ plans }) => plans.length) ? 'waiting' : undefined;
   const worker = tab.chatId && workers.find(({ chatId }) => chatId === tab.chatId);
   if (!worker) return agentState(status, results, tab.id);
   const state = workerState(worker, status?.state, workers);
   return state === 'blocked' ? 'waiting' : state === 'inactive' || state === 'idle' ? undefined : state;
}
const useAgentStates = () => {
   const statuses = useApp((state) => state.agentStatus);
   const results = useInbox((inbox) => inbox.results);
   const workers = useWorkers((state) => state.workers);
   const flows = useFlows((state) => state.runs);
   // A plan that waits is read from the rooms. VI: Kế hoạch đang chờ được đọc từ các phòng.
   usePm((state) => state.rooms);
   return (tab: Tab) => agentStateOf(tab, statuses[`${tab.id}:main`], { results, workers, flows });
};
// The state of one tab, for a line that is drawn again only when its own changes: a list may have many, and an agent at work says something
// with every step. VI: Trạng thái của một tab, cho dòng chỉ vẽ lại khi chính nó đổi: danh sách có thể có nhiều dòng, và agent đang làm thì bước nào
// VI: cũng báo.
export function useTabState(tab: Tab): State | undefined {
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const shell = useShells((shells) => shells[tab.id]);
   const workers = useWorkers((state) => state.workers);
   const own = useInbox((inbox) => agentStateOf(tab, status, { results: inbox.results, workers, flows: useFlows.getState().runs }));
   const flow = useFlows((state) => (tab.contentType === 'flow' ? agentStateOf(tab, status, { results: [], workers, flows: state.runs }) : undefined));
   return flow ?? own ?? shellState(tab, shell, status);
}
const shellState = (tab: Tab, { state, text }: { state?: State; text?: string } = {}, status?: AgentStatus) =>
   tab.launchAgent || state === 'done' || runsAgent(text, status?.agent) ? undefined : state;
// A plain terminal's is that of its command, and one that ended well needs no mark. VI: Của terminal thường là trạng thái của lệnh trong đó, và lệnh xong êm xuôi thì không cần dấu.
export const useStates = () => {
   const ofAgent = useAgentStates();
   const shells = useShells();
   const statuses = useApp((state) => state.agentStatus);
   return (tab: Tab) => ofAgent(tab) ?? shellState(tab, shells[tab.id], statuses[`${tab.id}:main`]);
};

// The one thing to know about each desk, for its tab; a worker under the tab that gave it work shows there. VI: Điều cần biết nhất về mỗi bàn, cho tab của nó; worker nằm dưới tab đã giao việc cho nó thì hiện ở đó.
export function useDeskStates() {
   const ofAgent = useAgentStates();
   const open = useApp(tabsByDesk);
   const { nested, under } = useNest();
   return (place: string) =>
      loudest((open[place] ?? NO_TABS)
         .filter(({ id }) => !nested.has(id))
         .map((tab) => (waitsUnder(tab.id, under, ofAgent) ? 'waiting' : ofAgent(tab))));
}

// The desks with a place in the bar, the Dock and the overview: the shared one, then each project that is in sight or has something open.
// VI: Các bàn có chỗ trên thanh, trong Dock và toàn cảnh: Bàn chung, rồi từng dự án đang xem hoặc đang mở gì đó.
export function useDesks() {
   const say = useSay();
   const isOpen = useDeskOpen();
   const projects = useApp((state) => projectsOf(state.listings));
   return [{ id: DESK, name: say({ vi: 'Bàn chung', en: 'Shared desk' }) }, ...projects.filter(({ id }) => isOpen(id)).map(({ id, name }) => ({ id, name }))];
}
// A desk that only holds the chats of workers is reached from the lines under the chat that gave them work.
// VI: Bàn chỉ chứa chat của worker thì vào từ các dòng dưới chat đã giao việc.
function useDeskOpen() {
   const here = useApp(placeOf);
   const open = useApp(tabsByDesk);
   const tiles = useApp((state) => state.tiles);
   const { nested } = useNest();
   return (id: string) => id === here || !!open[id]?.some((tab) => tiles[id] || !nested.has(tab.id));
}

// Where a tab works, after its name in a tooltip. VI: Nơi một tab làm việc, đứng sau tên của nó trong tooltip.
export const useTabPlace = (tab: Tab) => useApp((state) => labelOf(state.listings, tab.worktreeId));

const TabName = ({ tab }: { tab: Tab }) => <>{useTabName(tab)}</>;

// The tabs of the bots that work for a PM: the room tells their work and opens them, so they take no line of their own. One that waits for the
// person keeps its line, and so does one the person has in a tile. Workers of any other chat are not among them.
// VI: Tab của các bot làm việc cho PM: phòng đã kể việc của chúng và mở được chúng, nên chúng không chiếm dòng riêng. Bot đang chờ người dùng thì
// VI: vẫn có dòng, tab người dùng đang để trong ô cũng vậy. Worker của các chat khác không thuộc nhóm này.
export function useBotTabs(): Set<string> {
   const bots = usePmChats();
   const tabs = useApp((state) => state.tabsByWorktree);
   const tiles = useApp((state) => state.tiles);
   const { under } = useNest();
   const ofAgent = useAgentStates();
   const ids = bots.size ? Object.values(tabs).flat().filter((tab) => bots.has(tab.chatId ?? '') && ofAgent(tab) !== 'waiting' && !waitsUnder(tab.id, under, ofAgent)).map(({ id }) => id) : [];
   const shown = ids.length ? new Set(Object.values(tiles).flatMap(({ root }) => leaves(root))) : undefined;
   const list = ids.filter((id) => !shown!.has(id)).join();
   return useMemo(() => new Set(list ? list.split(',') : []), [list]);
}

// The tabs of a desk that no tile shows, without the chats the list has put away; files and diffs, which pile up, come last.
// VI: Các tab của bàn mà không ô nào hiện, trừ các chat danh sách đã cất; file và diff hay dồn lại nên đứng cuối.
export function useShelved(place: string) {
   const tabs = useApp((state) => tabsByDesk(state)[place]) ?? NO_TABS;
   const tiles = useApp((state) => state.tiles[place]);
   const stateOf = useStates();
   const done = useFinished((state) => state.ids);
   const inTiles = new Set(tiles && leaves(tiles.root));
   const bots = useBotTabs();
   const paper = ({ contentType }: Tab) => Number(contentType === 'file' || contentType === 'diff');
   return !tiles ? [] : tabs.filter(({ id }) => !inTiles.has(id) && !done.has(id) && !bots.has(id)).map((tab) => ({ tab, state: stateOf(tab) })).sort((a, b) => rank(a.state) - rank(b.state) || paper(a.tab) - paper(b.tab));
}

// How many tabs the shelf shows until the rest are asked for: the list has them all. VI: Khay hiện bao nhiêu tab trước khi được yêu cầu hiện nốt: danh sách đã có đủ.
const FEW = 6;
export function Shelf({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const all = useShelved(worktreeId);
   const [open, setOpen] = useState(false);
   const shelved = open ? all : all.slice(0, FEW);
   const came = useUpgrade((state) => state.moved.has(worktreeId));
   const row = useRef<HTMLDivElement>(null);
   const places = useRef(new Map<string, { x: number; y: number }>());
   const order = shelved.map(({ tab }) => tab.id).join();
   useLayoutEffect(() => {
      places.current = row.current ? glide(row.current, places.current, (id) => inTiles.current.includes(id)) : new Map();
   }, [order]);
   // The tabs in tiles before the change now being drawn. VI: Các tab nằm trong ô trước thay đổi đang được vẽ.
   const tiles = useApp((state) => state.tiles[worktreeId]);
   const inTiles = useRef<string[]>([]);
   useLayoutEffect(() => {
      inTiles.current = tiles ? leaves(tiles.root) : [];
   }, [tiles]);
   if (!shelved.length) return null;
   // Shown by the style sheet while there is more on its side. VI: File style chỉ hiện nút khi phía đó còn nữa.
   const more = (side: 'left' | 'right') => (
      <button type="button" data-shelf-more={side} aria-label={side === 'left' ? say({ vi: 'Các tab phía trước trong khay', en: 'Earlier tabs on the shelf' }) : say({ vi: 'Các tab còn lại trong khay', en: 'More tabs on the shelf' })} onClick={() => row.current!.scrollBy({ left: row.current!.clientWidth * (side === 'left' ? -0.7 : 0.7), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}>
         {side === 'left' ? <ChevronLeft /> : <ChevronRight />}
      </button>
   );
   return (
      <div ref={row} onWheel={(event) => !event.deltaX && !event.ctrlKey && (row.current!.scrollLeft += event.deltaY)} role="group" aria-label={say({ vi: 'Khay: đang mở nhưng không hiện trong ô nào', en: 'Shelf: open, but in no tile' })} data-shelf className="relative mt-1.5 flex h-9 shrink-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
         {more('left')}
         <span data-shelf-count={all.length} className={cn('shrink-0 px-1.5 text-xs whitespace-nowrap', came ? 'font-semibold text-hot' : 'text-muted-foreground')}>{say({ vi: `Khay · ${all.length}`, en: `Shelf · ${all.length}` })}{came && say({ vi: ' tab từ các bàn cũ', en: ` tab${all.length === 1 ? '' : 's'} from the old desks` })}</span>
         {shelved.map(({ tab, state }) => <Chip key={tab.id} tab={tab} state={state} />)}
         {all.length > shelved.length && <button type="button" data-shelf-rest onClick={() => setOpen(true)} title={say({ vi: 'Hiện các tab còn lại', en: 'Show the other tabs' })} className="h-7 shrink-0 rounded-lg px-1.5 text-xs text-muted-foreground hover:bg-foreground/7 hover:text-foreground">+{all.length - shelved.length}</button>}
         {more('right')}
      </div>
   );
}

// Its close button has no width until the chip is pointed at or the button has the focus: the keyboard gets to it, and it never covers a short
// name. VI: Nút đóng không chiếm bề ngang cho tới khi thẻ được trỏ vào hoặc nút nhận focus: bàn phím vẫn tới được, và nó không che tên ngắn.
function Chip({ tab, state }: { tab: Tab; state?: State }) {
   const say = useSay();
   const name = useTabName(tab);
   const called = plainTitle(tab);
   const label = useTabPlace(tab);
   return (
      <span data-flip={tab.id} data-shelved={tab.id} data-state={state} className={cn('group/chip flex h-7 max-w-[190px] min-w-10 shrink-0 items-center rounded-lg text-[12.5px] hover:bg-foreground/7', state === 'waiting' && 'bg-agent-question/9')}>
         <button type="button" onClick={() => showTab(tab)} title={[[name, label?.text].filter(Boolean).join(' · '), say({ vi: 'Đưa lại vào ô', en: 'Bring back into a tile' })].join('\n')} className="flex h-full min-w-0 items-center gap-1.5 rounded-lg px-[9px] text-muted-foreground group-hover/chip:pr-0.5 hover:text-foreground">
            <TabIcon tab={tab} />
            <span className="min-w-0 truncate">{name}</span>
            {state && <StatusGlyph state={state} />}
         </button>
         <button type="button" aria-label={say({ vi: `Đóng ${called}`, en: `Close ${called}` })} onClick={() => closeTab(tab)} className="inline-flex h-5 w-0 shrink-0 items-center justify-center overflow-hidden rounded text-muted-foreground group-hover/chip:mr-1 group-hover/chip:w-5 hover:bg-foreground/8 hover:text-foreground focus-visible:mr-1 focus-visible:w-5 [&_svg]:size-3.5 [&_svg]:shrink-0">
            <X />
         </button>
      </span>
   );
}

// Every desk at a glance: the shared desk and each project with something open. The arrows go from tile to tile, Enter opens
// the one reached, Escape leaves all as it was.
// VI: Mọi bàn trong một màn: Bàn chung và mỗi dự án đang mở gì đó. Phím mũi tên đi từ ô này sang ô khác, Enter mở ô đang chọn,
// VI: Escape thì để nguyên mọi thứ.
export function Overview() {
   const open = useApp((state) => state.overview);
   return open ? <Opened /> : null;
}

const close = () => useApp.setState({ overview: false });
// To a desk, and to one of its tabs. VI: Tới một bàn, và tới một tab của bàn đó.
export function goTo(place: string, tab?: Tab) {
   if (tab) showTab(tab);
   else selectWorktree(place);
}
function Opened() {
   const say = useSay();
   const here = useApp(placeOf);
   const desks = useDesks();
   const tabs = useApp(tabsByDesk);
   // Above the Dock, which stays. VI: Nằm phía trên thanh Dock, thanh vẫn ở lại.
   const docked = useApp((state) => state.layout === 'dock');
   const box = useRef<HTMLDivElement>(null);
   const about = (id: string) => {
      if (id === DESK) return say({ vi: 'Không thuộc dự án nào', en: 'In no project' });
      const [chats, branches] = [(tabs[id] ?? []).filter(({ chatId }) => chatId).length, new Set((tabs[id] ?? []).map(({ worktreeId }) => worktreeId)).size];
      return say({ vi: `${chats} chat · ${branches} nhánh`, en: `${chats} chat${chats === 1 ? '' : 's'} · ${branches} branch${branches === 1 ? '' : 'es'}` });
   };
   useEffect(() => {
      const before = document.activeElement as HTMLElement | null;
      box.current!.querySelector<HTMLElement>('[data-here] button')?.focus();
      const keys = (event: KeyboardEvent) => {
         if (event.key === 'Escape') {
            close();
            before?.focus?.({ preventScroll: true });
         } else if (event.key.startsWith('Arrow')) {
            const all = [...box.current!.querySelectorAll<HTMLButtonElement>('button:not([inert] *)')];
            const to = beside(new Map(all.map((one, index) => [String(index), one.getBoundingClientRect()])), String(all.indexOf(document.activeElement as HTMLButtonElement)), event.key);
            (to ? all[Number(to)] : undefined)?.focus();
         } else return;
         event.preventDefault();
         event.stopPropagation();
      };
      addEventListener('keydown', keys, true);
      return () => removeEventListener('keydown', keys, true);
   }, []);
   return (
      <div ref={box} role="dialog" aria-modal aria-label={say({ vi: 'Toàn cảnh các bàn', en: 'All desks' })} data-overview className={cn('overview fixed z-50 overflow-auto px-8 pt-[66px] pb-10', docked ? 'inset-x-1.5 top-1.5 bottom-[54px] rounded-xl border border-border' : 'inset-0')} onMouseDown={(event) => event.target === event.currentTarget && close()}>
         <div className="mx-auto grid max-w-[1500px] grid-cols-[repeat(auto-fit,minmax(min(100%,400px),1fr))] gap-x-6 gap-y-7">
            {desks.map((desk, index) => <Desk key={desk.id} {...desk} about={about(desk.id)} here={desk.id === here} index={index} />)}
         </div>
         <Leave to={docked ? 10 : 0} />
      </div>
   );
}

function Desk({ id, name, about, here, index }: { id: string; name: string; about: string; here: boolean; index: number }) {
   const say = useSay();
   const tabs = useApp((state) => tabsByDesk(state)[id]) ?? NO_TABS;
   const tiles = useApp((state) => state.tiles[id]);
   const state = useDeskStates()(id);
   const shelved = useShelved(id);
   const board = useRef<HTMLDivElement>(null);
   const [width, setWidth] = useState(0);
   useLayoutEffect(() => {
      const measure = () => setWidth(board.current!.clientWidth);
      measure();
      const watch = new ResizeObserver(measure);
      watch.observe(board.current!);
      return () => watch.disconnect();
   }, []);
   const scale = width / room.box.width;
   const rects = tiles ? [...placed(tiles.root, room.box, room.gap).tiles] : [];
   const go = (tab?: Tab) => {
      close();
      goTo(id, tab);
   };
   return (
      <section data-desk={id} data-here={here || undefined} className="launch-card min-w-0" style={{ animationDelay: `${index * 45}ms` }}>
         <button type="button" onClick={() => go()} className="mb-2 flex h-8 max-w-full items-center gap-2 rounded-lg px-2 text-left hover:bg-foreground/6">
            <strong className={cn('truncate text-[15px] font-medium', here && 'text-hot')}>{name}</strong>
            {state && <StatusGlyph state={state} />}
            <span className="truncate text-[13px] text-muted-foreground">{about}</span>
         </button>
         <div ref={board} className={cn('relative w-full overflow-hidden rounded-xl bg-shell-frame', here ? 'shadow-[0_0_0_2px_var(--hot)]' : 'shadow-[0_0_0_1px_var(--border)]')} style={{ aspectRatio: `${room.box.width} / ${room.box.height}` }}>
            {/* A desk not opened since the app started has no tiles laid out yet. VI: Bàn chưa mở từ lúc app chạy thì chưa có ô nào được xếp. */}
            {!rects.length && !!tabs.length && <span className="absolute inset-0 grid place-items-center text-[13px] text-muted-foreground">{say({ vi: `${tabs.length} tab, chưa mở lần này`, en: `${tabs.length} tab${tabs.length === 1 ? '' : 's'}, not opened yet` })}</span>}
            {!!scale && rects.map(([tile, rect]) => <Small key={tile} rect={rect} scale={scale} tab={tabs.find((tab) => tab.id === tile)} front={tile === tiles!.active} empty={isEmpty(tile)} onOpen={go} />)}
         </div>
         {!!shelved.length && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
               {shelved.slice(0, 8).map(({ tab, state }) => (
                  <button key={tab.id} type="button" onClick={() => go(tab)} className="flex h-6 max-w-[180px] items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-foreground/6 hover:text-foreground">
                     <TabIcon tab={tab} className="size-3.5" />
                     <span className="truncate"><TabName tab={tab} /></span>
                     {state && <StatusGlyph state={state} />}
                  </button>
               ))}
               {shelved.length > 8 && <span className="px-1 text-xs leading-6 text-muted-foreground">+{shelved.length - 8}</span>}
            </div>
         )}
      </section>
   );
}

// One tile in small: a still picture of its pane, taken once in each colour mode, under its name and its state as they are now.
// VI: Một ô thu nhỏ: hình tĩnh của pane, chụp một lần cho mỗi chế độ màu, dưới tên và trạng thái đúng lúc này.
function Small({ rect, scale, tab, front, empty, onOpen }: { rect: Rect; scale: number; tab?: Tab; front: boolean; empty: boolean; onOpen: (tab?: Tab) => void }) {
   const say = useSay();
   const picture = useRef<HTMLDivElement>(null);
   const state = useStates();
   const now = tab && state(tab);
   const label = useApp((state) => tab && labelOf(state.listings, tab.worktreeId));
   const id = tab?.id;
   const dark = useApp((state) => state.dark);
   const theme = useApp((state) => state.theme);
   useEffect(() => {
      const drawn = id && pictureOf(id);
      if (drawn) picture.current!.replaceChildren(drawn);
   }, [id, dark, theme]);
   return (
      <button type="button" data-small={id} data-state={now} onClick={() => onOpen(tab)} className="group/small absolute overflow-hidden rounded-[7px] bg-background text-left shadow-[0_0_0_1px_var(--border)] outline-none hover:shadow-[0_0_0_2px_var(--hot)] focus-visible:shadow-[0_0_0_2px_var(--hot)]" style={{ left: rect.left * scale, top: rect.top * scale, width: rect.width * scale, height: rect.height * scale }}>
         <div ref={picture} aria-hidden inert data-front={front || undefined} className="tile absolute top-0 left-0 origin-top-left" style={{ width: rect.width, height: rect.height, transform: `scale(${scale})` }} />
         <span className={cn('absolute inset-x-0 bottom-0 z-10 flex items-center gap-1.5 bg-linear-to-t from-background via-background/90 to-transparent px-2 pt-4 pb-1.5 text-xs', now === 'waiting' && 'font-medium text-agent-question')}>
            {tab && <TabIcon tab={tab} className="size-3.5" />}
            {label && <span className="order-last ml-auto max-w-[45%] shrink-0 truncate text-[11px] font-normal text-muted-foreground">{label.text}</span>}
            <span className="min-w-0 truncate">{tab ? <TabName tab={tab} /> : empty ? say({ vi: 'Ô trống', en: 'Empty tile' }) : ''}</span>
            {now && <StatusGlyph state={now} />}
         </span>
      </button>
   );
}

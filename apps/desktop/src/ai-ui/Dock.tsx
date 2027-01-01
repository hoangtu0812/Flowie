// The Dock (DTD-2278), after the approved prototype: one bar at the foot of the window in place of the one on top and of the shelf. It
// holds the desks, the tabs of the desk in sight as icons, the command field, what needs the person and all else the top bar has; its
// menus rise from it. The window's own buttons lie in the bar of the tile in the corner, and the bars of the top tiles move the window
// (styles.css, TileBoard.tsx).
// VI: Thanh Dock (DTD-2278), theo bản mẫu đã duyệt: một thanh ở đáy cửa sổ thay cho thanh trên và khay. Nó chứa các bàn, tab của bàn đang
// VI: xem dưới dạng icon, ô lệnh, việc cần người dùng và mọi thứ khác của thanh trên; menu của nó mở lên từ thanh. Nút cửa sổ nằm trong
// VI: thanh của ô ở góc, và thanh của các ô trên cùng dời được cửa sổ (styles.css, TileBoard.tsx).
import { Activity, AppWindow, Bell, CalendarClock, Layers, LayoutGrid, MessagesSquare, PanelLeft, PanelRight, RefreshCw, Search, Settings, Smartphone, Workflow, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { DESK, type Tab } from '../ai/types';
import { openAgent, openNextWaiting, openResult, resultTitle, useTodos } from './Activity';
import { api } from './api';
import { useResults } from './automation-store';
import { useBlocks, useGroups, type Block } from './Blocks';
import { ApprovalCard } from './chat/Approval';
import { FlowieMark } from './Chrome';
import { tabsByDesk } from './desk-of';
import { useFinished } from './finished';
import { NewChatButton } from './NewChat';
import { projectsOf } from './project-desks';
import { useBotTabs, useDesks, useDeskStates, useShelved, useStates, useTabPlace } from './Desks';
import { hotkey } from './keys';
import { glide, move, TIMES } from './motion';
import { Opened } from './Palette';
import { useRequests } from './ReplyCard';
import { CloseAll, DeskQuestion, ProjectItems, type DeskAsk } from './Sidebar';
import { AGENT_NAMES, inSight, openActivity, openContentTab, openSettings, placeOf, rightShows, selectWorktree, SLIM, toggleRight, toggleSidebar, useApp, useSay, workOf } from './store';
import { leaveTab, openIntoTile, splitTile, toggleOverview } from './tile-actions';
import { TabIcon, useTabName } from './Tile';
import { isEmpty, leaves } from './tiles';
import { useWindowWidth } from './TopBar';
import { AgentLogo, cn, IconButton, MenuItem, MenuLabel, Popover, Running, shortTimeAgo, StatusGlyph } from './ui';
import { useFlowAsks } from './flows';
import { openPeople, usePeople } from './people';
import { mostUsed, outOf, RunsOut, sessionOf, sessionsText, shown, summary, tone, UpdatePill, UsagePanel, useSessions } from './UsageBar';
import { showTab, useNest, useReports, useWorkers } from './workers';

// What leaves the bar, in this order, while the desks have less room than the number beside it. Each is still in the Flowie menu or has
// its keys, and a tab that is put away is in the menu of its desk.
// VI: Những gì rời thanh, theo thứ tự này, khi các bàn còn ít chỗ hơn con số bên cạnh. Mỗi thứ vẫn có trong menu Flowie hoặc có phím tắt,
// VI: còn tab đang cất thì có trong menu của bàn.
const LEAVE = [['usage', 520], ['keys', 360], ['words', 330], ['overview', 300], ['sessions', 300], ['field', 470], ['right', 190], ['shelved', 170], ['list', 120]] as const;
type Leaves = (typeof LEAVE)[number][0];

// How long the row of desks is; `scrollWidth` also counts a desk that is still sliding. VI: Dãy bàn dài bao nhiêu; `scrollWidth` tính cả bàn còn đang trượt.
const longOf = (row: HTMLElement) => {
   const end = row.lastElementChild as HTMLElement;
   return end.offsetLeft + end.offsetWidth;
};

const NO_TABS: Tab[] = [];
const BUTTON = 'size-8 rounded-lg [&_svg]:size-[17px]';
const NUMBER = 'flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground tabular-nums hover:bg-foreground/8 hover:text-foreground aria-expanded:bg-foreground/8 aria-expanded:text-foreground [&_svg]:size-[15px]';

const show = (dockOpen?: string) => useApp.setState({ dockOpen });
// Opened with the keys: they go on in the menu. VI: Mở bằng bàn phím: bàn phím đi tiếp vào menu.
let byKeys = false;
const toggle = (name: string) => ({ detail }: MouseEvent) => {
   byKeys = !detail;
   show(useApp.getState().dockOpen === name ? undefined : name);
};
// To a desk or a tab, from whatever covers the tiles. VI: Tới một bàn hoặc một tab, từ bất cứ thứ gì đang che các ô.
const leave = (go: () => void) => () => {
   useApp.setState({ dockOpen: undefined, overview: false });
   go();
};

// The last menu that was open, for the next one to grow out of. VI: Menu vừa mở trước đó, để menu kế tiếp biến hình từ nó.
let last: { left: number; top: number; width: number; height: number; closed: number } | undefined;
// A menu over the button beside it. VI: Menu nằm trên nút bên cạnh nó.
function Rise({ name, className, children }: { name: string; className: string; children: () => ReactNode }) {
   const open = useApp((state) => state.dockOpen === name);
   const anchor = useRef<HTMLSpanElement>(null);
   const close = useCallback(() => show(), []);
   useLayoutEffect(() => {
      const box = open && anchor.current!.querySelector<HTMLElement>('[popover]');
      if (!box) return;
      const now = { left: box.offsetLeft, top: box.offsetTop, width: box.offsetWidth, height: box.offsetHeight, closed: Infinity };
      if (last && performance.now() - last.closed < 400) {
         const from = `translate(${last.left - now.left}px, ${last.top - now.top}px) scale(${last.width / now.width}, ${last.height / now.height})`;
         move(box, [{ transformOrigin: '0 0', transform: from, opacity: 0.7 }, { transformOrigin: '0 0', transform: 'none', opacity: 1 }], 380);
      }
      if (byKeys) box.querySelector<HTMLElement>('button')?.focus();
      last = now;
      return () => void (now.closed = performance.now());
   }, [open]);
   return (
      <span ref={anchor} className="pointer-events-none absolute inset-0 [&>*]:pointer-events-auto">
         <Popover open={open} onClose={close} anchor={{ get current() { return anchor.current?.parentElement ?? null; } }} leaveTo={6} className={cn('bottom-[44px] max-w-[calc(100vw-16px)] overflow-y-auto', className)}>
            {open && children()}
         </Popover>
      </span>
   );
}

export function Dock() {
   const say = useSay();
   const width = useWindowWidth();
   const place = useApp(placeOf);
   const view = useApp((state) => state.view);
   const open = useApp((state) => state.dockOpen);
   const typing = useApp((state) => state.palette === true);
   const listed = useApp((state) => state.sidebarOpen && state.view !== 'settings');
   const rightShown = useApp(rightShows);
   const overview = useApp((state) => state.overview);
   const usage = useApp((state) => state.usage);
   const left = useApp((state) => state.settings?.usage?.show === 'left');
   const tabs = useApp((state) => tabsByDesk(state)[placeOf(state)]) ?? NO_TABS;
   const sessions = useSessions();
   const needs = useTodos().length + useReports().length + useFlowAsks().length;
   const unseen = useResults().filter(({ read }) => !read).length;
   const [asked, setAsked] = useState<{ id: string; ask: DeskAsk }>();
   const desks = useDesks();
   const most = mostUsed(usage)[0];
   const session = most && sessionOf(most);

   const bar = useRef<HTMLDivElement>(null);
   const strip = useRef<HTMLDivElement>(null);
   // As in the top bar: measured again only when one of these changes, so a number that counts makes no button go.
   // VI: Như ở thanh trên: chỉ đo lại khi một trong những thứ này đổi, nên con số tự nhảy không làm nút nào biến mất.
   const holds = useApp((state) => JSON.stringify([!state.usage.length, state.usage.some(outOf), state.update.ready, state.update.available, state.update.waits === undefined, state.update.percent === undefined, state.lang]));
   const showing = JSON.stringify([width, holds, typing, !!needs, place, tabs.map(({ id }) => id), desks.map(({ id, name }) => [id, name])]);
   const [fit, setFit] = useState({ showing, gone: 0 });
   const gone = fit.showing === showing ? fit.gone : 0;
   const has = (one: Leaves) => LEAVE.findIndex(([name]) => name === one) >= gone;
   // In a narrow window the field has the bar to itself while it is typed in. VI: Trong cửa sổ hẹp, ô lệnh chiếm cả thanh khi đang gõ.
   const alone = typing && width < SLIM;
   useLayoutEffect(() => {
      if (alone) return;
      const [row, all] = [strip.current!, bar.current!];
      if (gone < LEAVE.length && (all.scrollWidth > all.clientWidth + 1 || row.clientWidth < Math.min(longOf(row), LEAVE[gone]![1]))) setFit({ showing, gone: gone + 1 });
      else if (useApp.getState().usageInBar !== !gone) useApp.setState({ usageInBar: !gone });
   }, [showing, gone, alone]);

   // Fades at an end that has more. VI: Mờ dần ở đầu nào còn nữa.
   const fade = () => {
      const row = strip.current;
      if (row) row.dataset.more = `${row.scrollLeft > 2 ? 'left' : ''} ${row.scrollLeft + row.clientWidth < longOf(row) - 2 ? 'right' : ''}`;
   };
   const places = useRef(new Map<string, { x: number; y: number }>());
   useLayoutEffect(() => {
      if (alone) return;
      const row = strip.current!;
      const front = () => {
         const on = row.querySelector<HTMLElement>('[data-dock-desk][data-on]');
         if (on) {
            const [start, end] = [on.offsetLeft - 30, on.offsetLeft + on.offsetWidth + 30];
            if (start < row.scrollLeft || on.offsetWidth + 60 > row.clientWidth) row.scrollLeft = start;
            else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
         }
         fade();
      };
      front();
      places.current = glide(row, places.current);
      const observer = new ResizeObserver(front);
      observer.observe(row);
      return () => observer.disconnect();
   }, [showing, gone, view, alone]);
   // Its number went to zero: nothing to list. VI: Số đếm về không: không còn gì để liệt kê.
   useEffect(() => {
      if ((open === 'needs' && !needs) || (open && typing)) show();
   }, [open, needs, typing]);
   useEffect(() => () => show(), []);

   const pages = { settings: say({ vi: 'Cài đặt', en: 'Settings' }), activity: 'Activity', automations: 'Automations', mobile: 'Mobile', people: 'Chat' };
   const why = view === 'workspace' ? undefined : say({ vi: `Mở một bàn để dùng nút này. Trang ${pages[view]} không có ô nào.`, en: `Open a desk to use this. The ${pages[view]} page has no tiles.` });
   const openProcesses = leave(() => {
      if (view !== 'workspace') selectWorktree(place);
      openContentTab(place, { contentType: 'processes' });
   });

   // Along the bar with the arrows, up into what a button opens, and up and down in it. VI: Đi dọc thanh bằng mũi tên, mũi tên lên mở thứ của nút, rồi lên xuống bên trong.
   const keys = (event: KeyboardEvent) => {
      const at = event.target as HTMLElement;
      if (at.closest('input, textarea, [contenteditable=true]') || event.ctrlKey || event.altKey || event.metaKey) return;
      const menu = at.closest('[popover]');
      const all = [...(menu ?? bar.current!).querySelectorAll<HTMLElement>('button:not(:disabled)')].filter((one) => (menu || !one.closest('[popover]')) && one.checkVisibility());
      const here = all.indexOf(at);
      if (!menu && event.key === 'ArrowUp') at.click();
      else {
         const to = { [menu ? 'ArrowDown' : 'ArrowRight']: here + 1, [menu ? 'ArrowUp' : 'ArrowLeft']: here - 1 + all.length, Home: 0, End: all.length - 1 }[event.key];
         if (to === undefined) return;
         all[to % all.length]?.focus();
         all[to % all.length]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      event.preventDefault();
      event.stopPropagation();
   };

   const field = typing ? <Opened docked /> : (
      <button
         type="button"
         data-dock-field
         title={say({ vi: `Bảng lệnh (${hotkey('Ctrl K')})`, en: `Command palette (${hotkey('Ctrl K')})` })}
         aria-label={say({ vi: `Bảng lệnh (${hotkey('Ctrl K')})`, en: `Command palette (${hotkey('Ctrl K')})` })}
         // The keys stay where they are until the field takes them, and go back there after. VI: Bàn phím ở yên tới khi ô nhận nó, rồi trở lại đúng chỗ đó.
         onMouseDown={(event) => event.preventDefault()}
         onClick={() => useApp.setState({ palette: true })}
         className={cn('flex shrink-0 items-center rounded-[9px] text-muted-foreground [&_svg]:size-4 [&_svg]:shrink-0', has('field') ? 'mx-[3px] h-[30px] w-[224px] gap-2 bg-foreground/6 px-[9px] hover:bg-foreground/10' : 'size-8 justify-center hover:bg-foreground/8 hover:text-foreground')}
      >
         <Search />
         {has('field') && <span className="min-w-0 flex-1 truncate text-left">{say({ vi: 'Tìm hoặc ra lệnh', en: 'Find or run' })}</span>}
         {has('field') && has('keys') && <kbd className="font-mono text-2xs">{hotkey('Ctrl K')}</kbd>}
      </button>
   );
   return (
      <div data-dock onKeyDown={keys} className="pointer-events-none absolute inset-x-0 bottom-1.5 z-50 flex justify-center px-1.5">
         <div ref={bar} data-dock-bar role="toolbar" aria-label="Dock" className={cn('glass pointer-events-auto relative flex h-[42px] max-w-full items-center gap-[3px] rounded-[13px] border border-border px-[5px]', alone && 'w-full [&>span]:w-full')}>
            {!alone && (
               <>
                  <span data-dock-menu className="relative inline-flex">
                     <IconButton label="Menu" expanded={open === 'menu'} active={open === 'menu'} onClick={toggle('menu')} className={cn(BUTTON, 'text-foreground')}><FlowieMark /></IconButton>
                     <Rise name="menu" className="left-0 w-[290px]">{() => <FlowieMenu has={has} sessions={sessions} usage={most && session ? `${shown(session, left)}%` : undefined} onProcesses={openProcesses} onUsage={() => show('usage')} why={why} />}</Rise>
                     {!has('usage') && <Rise name="usage" className="left-0 w-[310px]">{() => <UsagePanel />}</Rise>}
                  </span>
                  {has('list') && <IconButton label={say({ vi: `Danh sách: cần bạn, các bàn (${hotkey('Ctrl B')})`, en: `List: needs you, desks (${hotkey('Ctrl B')})` })} active={listed} onClick={toggleSidebar} className={BUTTON}><PanelLeft /></IconButton>}
                  <span className="mx-1 h-5 w-px shrink-0 bg-border" />
                  <div ref={strip} role="tablist" aria-label={say({ vi: 'Các bàn', en: 'Desks' })} onScroll={fade} onWheel={(event) => !event.deltaX && !event.ctrlKey && (strip.current!.scrollLeft += event.deltaY)} className="dock-desks relative flex min-w-[92px] flex-[0_1_auto] gap-[3px] overflow-x-auto [scrollbar-width:none]">
                     {desks.map((desk) => <Desk key={desk.id} {...desk} on={desk.id === place && view === 'workspace'} here={desk.id === place} tabs={desk.id === place ? tabs : NO_TABS} all={has('shelved')} onAsk={(ask) => setAsked({ id: desk.id, ask })} />)}
                  </div>
                  {has('overview') && <IconButton label={say({ vi: `Toàn cảnh các bàn (${hotkey('Ctrl Shift O')})`, en: `All desks (${hotkey('Ctrl Shift O')})` })} active={overview} onClick={() => (show(), toggleOverview())} className={BUTTON}><Layers /></IconButton>}
                  <span data-dock-plus className="relative inline-flex">
                     <NewChatButton className={BUTTON} open="bottom-[44px] left-1/2 -ml-[172px]" more={why ? undefined : () => show('plus')} />
                     <Rise name="plus" className="left-1/2 -ml-[150px] w-[300px]">{() => <OpenMenu />}</Rise>
                  </span>
               </>
            )}
            {field}
            {!alone && (
               <>
                  {!!needs && (
                     <span data-dock-needs className="relative inline-flex shrink-0">
                        <button type="button" aria-haspopup="dialog" aria-expanded={open === 'needs'} aria-label={say({ vi: `Cần bạn: ${needs}`, en: `Needs you: ${needs}` })} title={say({ vi: `${needs} việc đang chờ bạn`, en: `${needs} waiting for you` })} onClick={toggle('needs')} className="mx-0.5 flex h-[30px] items-center gap-[7px] rounded-[9px] bg-agent-question/12 px-[11px] text-[13px] font-medium whitespace-nowrap text-agent-question hover:bg-agent-question/19 aria-expanded:bg-agent-question/19">
                           <span aria-hidden className="beat size-[7px] shrink-0 rounded-full bg-agent-question" />
                           {has('words') && say({ vi: 'Cần bạn', en: 'Needs you' })}
                           <b className="font-semibold">{needs}</b>
                        </button>
                        <Rise name="needs" className="left-1/2 -ml-[200px] w-[400px]">{() => <NeedsYou />}</Rise>
                     </span>
                  )}
                  <span className="flex shrink-0 items-center text-xs whitespace-nowrap text-muted-foreground"><UpdatePill bare={!has('words')} /></span>
                  {has('usage') && most && (
                     <span data-usage className="relative inline-flex shrink-0">
                        <button type="button" data-usage-agent={most.agent} aria-haspopup="dialog" aria-expanded={open === 'usage'} title={usage.map((one) => `${AGENT_NAMES[one.agent]} · ${summary(one, left)}`).join('\n')} onClick={toggle('usage')} className={NUMBER}>
                           <AgentLogo agent={most.agent} />
                           {session && <span className="h-1.5 w-11 overflow-hidden rounded-full bg-foreground/12"><span className={cn('block h-full', tone(session.usedPercent))} style={{ width: `${Math.min(100, session.usedPercent)}%` }} /></span>}
                           {session && `${shown(session, left)}%`}
                           {/* The time beside a number is that agent's; another's is only marked. VI: Giờ đứng cạnh con số là của agent đó; agent khác thì chỉ có dấu. */}
                           {outOf(most) ? <RunsOut usage={[most]} /> : <RunsOut usage={usage} short />}
                        </button>
                        <Rise name="usage" className="right-0 w-[310px]">{() => <UsagePanel />}</Rise>
                     </span>
                  )}
                  {has('sessions') && <button type="button" data-sessions={sessions} title={say(sessionsText(sessions))} aria-label={say(sessionsText(sessions))} onClick={openProcesses} className={cn(NUMBER, 'min-w-11')}><Activity />{sessions}</button>}
                  <span className="relative inline-flex shrink-0">
                     <IconButton label={say({ vi: 'Vừa xong', en: 'Just finished' })} expanded={open === 'bell'} active={open === 'bell'} onClick={toggle('bell')} className={BUTTON}><Bell /></IconButton>
                     {!!unseen && <span data-bell-count className="pointer-events-none absolute top-0.5 right-0 min-w-3.5 rounded-full bg-hot px-1 text-center text-[10px] leading-3.5 font-semibold text-background">{unseen}</span>}
                     <Rise name="bell" className="right-0 w-[380px]">{() => <Finished />}</Rise>
                  </span>
                  {has('right') && <IconButton label={say({ vi: `File, tìm, Git, Checks, lịch sử agent (${hotkey('Ctrl L')})`, en: `Files, search, Git, checks, agent history (${hotkey('Ctrl L')})` })} active={rightShown && !why} why={why} onClick={toggleRight} className={BUTTON}><PanelRight /></IconButton>}
               </>
            )}
         </div>
         {asked && <DeskQuestion name={desks.find(({ id }) => id === asked.id)?.name ?? ''} ask={asked.ask} onClose={() => setAsked(undefined)} />}
      </div>
   );
}

const STATES = {
   waiting: { vi: 'Agent đang chờ bạn', en: 'An agent is waiting on you' },
   working: { vi: 'Agent đang làm', en: 'An agent is working' },
   done: { vi: 'Agent đã xong', en: 'An agent has finished' },
   failed: { vi: 'Agent gặp lỗi', en: 'An agent failed' },
};
const MOST_ICONS = 7;
// A desk; the one in sight has its tabs beside its name. Pressed again, or with the other button, it opens its menu.
// VI: Một bàn; bàn đang xem có các tab cạnh tên. Bấm lại, hoặc bấm nút chuột phải, thì mở menu của nó.
function Desk({ id, name, on, here, tabs, all, onAsk }: { id: string; name: string; on: boolean; here: boolean; tabs: Tab[]; all: boolean; onAsk: (ask: DeskAsk) => void }) {
   const say = useSay();
   const state = useDeskStates()(id);
   const tiles = useApp((state) => state.tiles[id]);
   const overview = useApp((state) => state.overview);
   const menu = `desk:${id}`;
   const inTiles = new Set(tiles && leaves(tiles.root));
   // Those in tiles always, then the others up to seven; a worker is under its chat in the list, a finished one is folded there.
   // VI: Tab trong ô thì luôn có, rồi tới các tab khác cho đủ bảy; worker nằm dưới chat của nó trong danh sách, chat đã xong thì được cất ở đó.
   const done = useFinished((state) => state.ids);
   const { nested } = useNest();
   const bots = useBotTabs();
   const others = all ? tabs.filter((tab) => !inTiles.has(tab.id) && !done.has(tab.id) && !nested.has(tab.id) && !bots.has(tab.id)).slice(0, Math.max(0, MOST_ICONS - inTiles.size)) : [];
   const shownTabs = tabs.filter((tab) => inTiles.has(tab.id) || others.includes(tab));
   const away = new Set(useShelved(id).map(({ tab }) => tab.id));
   // A tab put away lands on its icon. VI: Tab vừa cất thì đáp xuống icon của nó.
   const icons = useRef<HTMLSpanElement>(null);
   const before = useRef(away);
   const list = [...away].join();
   useLayoutEffect(() => {
      for (const one of away) {
         if (!before.current.has(one)) move(icons.current?.querySelector(`[data-dock-tab="${one}"]`), [{ transform: 'scale(1.35)' }, { transform: 'none' }], TIMES.chip, { delay: TIMES.shelve });
      }
      before.current = away;
   }, [list]);
   return (
      <span data-dock-desk={id} data-on={on || undefined} data-flip={`d-${id}`} className="relative isolate flex h-8 shrink-0 items-center rounded-[9px]" onContextMenu={(event) => (event.preventDefault(), show(menu))}>
         {on && <span aria-hidden data-flip="pill" className="pointer-events-none absolute inset-0 -z-10 rounded-[9px] bg-foreground/10" />}
         <button
            type="button"
            role="tab"
            aria-selected={on}
            data-worktree-tab={id === DESK ? undefined : id}
            data-desk-tab={id === DESK || undefined}
            onClick={(event) => (on && !overview ? toggle(menu)(event) : leave(() => selectWorktree(id))())}
            className={cn('flex h-8 max-w-[180px] items-center gap-2 rounded-[9px] px-2.5 text-[13.5px] whitespace-nowrap', on ? 'pr-[7px] text-foreground' : 'text-muted-foreground hover:text-foreground')}
         >
            {id === DESK && <LayoutGrid className="size-4 shrink-0" />}
            <span className="min-w-0 truncate">{name}</span>
            {!on && state && (
               <span role="img" aria-label={say(STATES[state])} data-desk-state={state} data-waiting={state === 'waiting' || undefined} className="inline-flex shrink-0">
                  {state === 'waiting' ? <span className="beat size-[7px] rounded-full bg-agent-question" /> : <StatusGlyph state={state} />}
               </span>
            )}
         </button>
         {here && on && !!tabs.length && (
            <span ref={icons} role="group" aria-label={say({ vi: 'Tab của bàn này', en: 'Tabs of this desk' })} className="flex items-center gap-px pr-[3px]">
               {shownTabs.map((tab) => <TabButton key={tab.id} tab={tab} away={away.has(tab.id)} front={tiles?.active === tab.id} />)}
            </span>
         )}
         <Rise name={menu} className="left-0 w-[270px]">
            {() => <DeskMenu id={id} name={name} onAsk={onAsk} />}
         </Rise>
      </span>
   );
}

function TabButton({ tab, away, front }: { tab: Tab; away: boolean; front: boolean }) {
   const say = useSay();
   const name = useTabName(tab);
   const state = useStates()(tab);
   const label = useTabPlace(tab);
   const seen = useApp((state) => inSight(state, tab.id));
   const words = `${[name, label?.text].filter(Boolean).join(' · ')}, ${away ? say({ vi: 'đang cất, vẫn chạy', en: 'put away, still running' }) : seen ? say({ vi: 'đang hiện', en: 'showing' }) : say({ vi: 'trong ô khác của bàn', en: 'in another tile of the desk' })}`;
   return (
      <button
         type="button"
         data-dock-tab={tab.id}
         data-shelved={away ? tab.id : undefined}
         data-state={state}
         data-front={front || undefined}
         title={words}
         aria-label={state === 'waiting' ? `${words}, ${say(STATES.waiting)}` : words}
         onClick={leave(() => showTab(tab))}
         onAuxClick={({ button }) => button === 1 && leaveTab(tab)}
         className="dock-tab relative grid size-[27px] place-items-center rounded-[7px] text-foreground hover:bg-foreground/10"
      >
         <TabIcon tab={tab} />
         {state === 'waiting' && <span aria-hidden className="beat absolute top-px right-px size-[7px] rounded-full bg-agent-question" />}
         {state === 'working' && <Running className="absolute top-0 right-0 size-2.5 text-agent-working" />}
      </button>
   );
}

// One line of a menu here: an icon, words that may be cut, and a note. VI: Một dòng của menu ở đây: icon, chữ có thể bị cắt, và ghi chú.
const Line = ({ icon, children, note, onClick, label }: { icon: ReactNode; children: ReactNode; note?: ReactNode; onClick: () => void; label?: string }) => (
   <button type="button" aria-label={label} onClick={onClick} className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-foreground/8 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.6]">
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {note && <small className="shrink-0 text-xs text-muted-foreground">{note}</small>}
   </button>
);
const Rule = () => <hr className="my-1 border-border" />;

function DeskMenu({ id, name, onAsk }: { id: string; name: string; onAsk: (ask: DeskAsk) => void }) {
   const say = useSay();
   const bots = useBotTabs();
   const tabs = (useApp((state) => tabsByDesk(state)[id]) ?? NO_TABS).filter((tab) => !bots.has(tab.id));
   const away = new Set(useShelved(id).map(({ tab }) => tab.id));
   const project = useApp((state) => projectsOf(state.listings).find((one) => one.id === id));
   return (
      <div role="group" aria-label={say({ vi: `Menu của ${name}`, en: `Menu of ${name}` })} data-dock-desk-menu={id}>
         <MenuLabel>{name}</MenuLabel>
         {tabs.map((tab) => <DeskTab key={tab.id} tab={tab} away={away.has(tab.id)} />)}
         {!!tabs.length && <Rule />}
         {project ? <ProjectItems project={project} onPick={show} onAsk={onAsk} /> : <CloseAll id={id} onPick={show} onAsk={onAsk} />}
      </div>
   );
}
function DeskTab({ tab, away }: { tab: Tab; away: boolean }) {
   const say = useSay();
   const name = useTabName(tab);
   const state = useStates()(tab);
   return (
      <div className="flex items-center">
         <Line icon={<TabIcon tab={tab} />} onClick={leave(() => showTab(tab))} note={(away || state) && <span className="flex items-center gap-1.5">{away && say({ vi: 'đang cất', en: 'put away' })}{state && <StatusGlyph state={state} />}</span>}>{name}</Line>
         <IconButton label={say({ vi: `Đóng ${name}`, en: `Close ${name}` })} className="size-6" onClick={() => leaveTab(tab)}><X /></IconButton>
      </div>
   );
}

function FlowieMenu({ has, sessions, usage, why, onProcesses, onUsage }: { has: (one: Leaves) => boolean; sessions: number; usage?: string; why?: string; onProcesses: () => void; onUsage: () => void }) {
   const say = useSay();
   const unread = usePeople((state) => state.unread);
   const [about, setAbout] = useState<{ version: string; packaged: boolean }>();
   const percent = useApp((state) => state.update.percent);
   const here = useRef<HTMLDivElement>(null);
   useEffect(() => void api.app.about().then(setAbout), []);
   return (
      <div ref={here} data-dock-flowie>
         <Line icon={<Settings />} onClick={leave(() => openSettings())}>{say({ vi: 'Cài đặt', en: 'Settings' })}</Line>
         <Line icon={<Layers />} note={hotkey('Ctrl Shift O')} onClick={() => (show(), toggleOverview())}>{say({ vi: 'Toàn cảnh các bàn', en: 'All desks' })}</Line>
         <Line icon={<Activity />} note={say({ vi: `${sessions} phiên chạy`, en: `${sessions} running` })} onClick={onProcesses}>Processes</Line>
         {usage && <Line icon={<Bars />} note={usage} onClick={onUsage}>{say({ vi: 'Hạn mức AI', en: 'AI usage' })}</Line>}
         {!has('right') && !why && <Line icon={<PanelRight />} note={hotkey('Ctrl L')} onClick={leave(toggleRight)}>{say({ vi: 'File, Git, Checks', en: 'Files, Git, checks' })}</Line>}
         {!has('list') && <Line icon={<PanelLeft />} note={hotkey('Ctrl B')} onClick={leave(toggleSidebar)}>{say({ vi: 'Danh sách', en: 'List' })}</Line>}
         <Rule />
         <Line icon={<Bell />} onClick={leave(openActivity)}>Activity</Line>
         <Line icon={<MessagesSquare />} note={unread ? String(unread) : undefined} onClick={leave(openPeople)}>Chat</Line>
         <Line icon={<CalendarClock />} onClick={leave(() => useApp.setState({ view: 'automations' }))}>Automations</Line>
         <Line icon={<Smartphone />} onClick={leave(() => useApp.setState({ view: 'mobile' }))}>Mobile</Line>
         <Rule />
         <MenuItem disabled={!about?.packaged || percent !== undefined} onClick={leave(api.app.checkUpdates)} hint={percent === undefined ? about?.version : `${percent}%`}><RefreshCw />{say({ vi: 'Tìm bản mới', en: 'Check for updates' })}</MenuItem>
         {/* The app's own menu: zoom, full screen, quit. VI: Menu của chính app: thu phóng, toàn màn hình, thoát. */}
         <Line
            icon={<AppWindow />}
            onClick={() => {
               const { left, top } = here.current!.getBoundingClientRect();
               show();
               api.app.menu(left, top);
            }}
         >
            {say({ vi: 'Thu phóng, thoát…', en: 'Zoom, quit…' })}
         </Line>
      </div>
   );
}
const Bars = () => <span aria-hidden className="grid w-4 gap-[3px]"><i className="h-1 w-3 rounded-full bg-current opacity-70" /><i className="h-1 w-4 rounded-full bg-current opacity-35" /></span>;

// Where the next block opens; kept while the app runs. VI: Khối kế tiếp mở ở đâu; giữ trong lần chạy này.
type Where = 'right' | 'below' | 'here';
let kept: Where = 'right';
function OpenMenu() {
   const say = useSay();
   const [where, setWhere] = useState(kept);
   const work = useApp(workOf);
   const blocks = useBlocks(work);
   const groups = useGroups(work);
   // An empty tile in front is filled, not cut. VI: Ô ở trước đang trống thì điền vào, không cắt.
   const room = (then: () => void) => () => {
      const state = useApp.getState();
      const front = state.tiles[placeOf(state)]?.active;
      show();
      if (where === 'here' || (front && isEmpty(front))) openIntoTile();
      else splitTile(where === 'right' ? 'horizontal' : 'vertical');
      then();
   };
   const open = (block: Block) => room(() => (block.ask ? useApp.setState({ palette: { ask: block.id, into: true } }) : block.run()));
   return (
      <div data-dock-open>
         <MenuLabel>{say({ vi: 'Mở ở đâu', en: 'Where' })}</MenuLabel>
         <span role="group" aria-label={say({ vi: 'Mở ở đâu', en: 'Where' })} className="mx-1.5 mt-0.5 mb-1.5 flex rounded-lg border border-border p-0.5 text-[13px]">
            {([['right', say({ vi: 'Bên phải', en: 'Right' })], ['below', say({ vi: 'Bên dưới', en: 'Below' })], ['here', say({ vi: 'Thay ô này', en: 'In this tile' })]] as const).map(([one, words]) => (
               <button key={one} type="button" aria-pressed={where === one} onClick={() => setWhere((kept = one))} className={cn('h-7 flex-1 rounded-md px-1.5 whitespace-nowrap', where === one ? 'bg-foreground/11 text-foreground' : 'text-muted-foreground hover:text-foreground')}>{words}</button>
            ))}
         </span>
         {groups.map(([group, label]) => (
            <div key={group} role="group" aria-label={label}>
               <MenuLabel>{label}</MenuLabel>
               {blocks.filter((one) => one.group === group && one.card).map((block) => (
                  <Line key={block.id} icon={block.icon} onClick={open(block)}>{block.card}</Line>
               ))}
            </div>
         ))}
         <Rule />
         <Line icon={<Search />} onClick={room(() => useApp.setState({ palette: 'tile' }))}>{say({ vi: 'Tìm tab, file, chat cũ…', en: 'Find a tab, file or old chat…' })}</Line>
      </div>
   );
}

// Everything that waits for the person, each answered right here when it can be. VI: Mọi việc đang chờ người dùng, việc nào trả lời được thì trả lời ngay ở đây.
function NeedsYou() {
   const say = useSay();
   const todos = useTodos();
   const reports = useReports();
   const asks = useFlowAsks();
   const requests = useRequests();
   const answering = useWorkers((state) => state.answering);
   const tabs = useApp((state) => state.tabsByWorktree);
   return (
      <div data-dock-requests>
         <MenuLabel>{say({ vi: 'Đang chờ bạn', en: 'Waiting for you' })}</MenuLabel>
         {todos.map((status, index) => {
            const request = requests.find(({ tabId, chatId }) => tabId === status.tabId && !answering.includes(chatId));
            const tab = tabs[status.worktreeId]?.find(({ id }) => id === status.tabId);
            return (
               <div key={status.paneKey} className={cn('flex flex-col gap-2 px-1 py-1.5 text-[13px]', index && 'border-t border-border')}>
                  <Line icon={<AgentLogo agent={status.agent} />} note={say({ vi: 'Mở', en: 'Open' })} onClick={leave(() => openAgent(status.worktreeId, status.tabId))}>
                     {request?.who && <><b className="font-semibold">{request.who}</b> · </>}
                     {tab ? <TabName tab={tab} /> : status.title}
                  </Line>
                  <div className="flex flex-col gap-2 px-2.5">
                     {request ? <ApprovalCard key={request.key} floating chatId={request.chatId} approval={request.approval} root={request.root} agentName={AGENT_NAMES[request.agent]} /> : status.detail && <span className="text-muted-foreground">{status.detail}</span>}
                  </div>
               </div>
            );
         })}
         {reports.map(({ worker, words, open }) => <Line key={worker.id} icon={<AgentLogo agent={worker.agent} />} onClick={leave(open)}><b className="font-semibold">{worker.name}</b> · {words}</Line>)}
         {asks.map(({ id, title, task, open }) => <Line key={id} icon={<Workflow />} onClick={leave(open)}><b className="font-semibold">{task.identifier ?? task.title}</b> · {say(title)}</Line>)}
      </div>
   );
}
const TabName = ({ tab }: { tab: Tab }) => <>{useTabName(tab)}</>;

// The newest results; one is read once it is opened, as in Activity. VI: Các kết quả mới nhất; mở ra thì mới tính là đã xem, như ở Activity.
const FEW = 8;
function Finished() {
   const say = useSay();
   const results = useResults().slice(0, FEW);
   return (
      <div data-dock-finished>
         <MenuLabel>{say({ vi: 'Vừa xong', en: 'Just finished' })}</MenuLabel>
         {results.map((result) => (
            <Line key={result.id} icon={<AgentLogo agent={result.agent} />} onClick={leave(() => openResult(result))} note={<span className="flex items-center gap-1.5">{shortTimeAgo(result.at)}<StatusGlyph state={result.kind} /></span>}>
               <span className={cn(result.read ? 'text-muted-foreground' : 'font-medium')}>{resultTitle(result, say)}</span>
            </Line>
         ))}
         {!results.length && <p className="m-0 px-2.5 py-2 text-[13px] text-muted-foreground">{say({ vi: 'Chưa có gì.', en: 'Nothing yet.' })}</p>}
         <Rule />
         <MenuItem onClick={leave(openActivity)}><Bell />{say({ vi: 'Mở Activity', en: 'Open Activity' })}</MenuItem>
         <MenuItem onClick={leave(openNextWaiting)} hint={hotkey('Ctrl Shift A')}><Activity />{say({ vi: 'Tới agent đang chờ', en: 'Next agent waiting' })}</MenuItem>
      </div>
   );
}

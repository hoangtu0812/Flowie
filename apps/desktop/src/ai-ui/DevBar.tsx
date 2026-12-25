// The window's top bar in Developer mode (DTD-2021), after the approved mockup: the app menu, the list, the shared desk, a tab for each worktree with
// something open (a pulsing dot when an agent there waits on the person), the plan usage and running sessions, and what acts on the tile in front.
// VI: Thanh trên cùng của cửa sổ trong Developer mode (DTD-2021), theo mockup đã duyệt: menu của app, danh sách, Bàn chung, một tab cho mỗi worktree đang
// VI: mở gì đó (chấm nhấp nháy khi agent ở đó đang chờ), mức dùng gói và số phiên đang chạy, và các thao tác lên ô đang chọn.
import { Activity, Bell, Columns2, Layers, LayoutGrid, Maximize2, Minimize2, PanelLeft, PanelRight, Plus, Rows2, Search, Slash } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DESK } from '../ai/types';
import { openNextWaiting } from './Activity';
import { api } from './api';
import { usePageInFront } from './bot-store';
import { FlowieMark, useNeeds } from './Chrome';
import { useDeskStates } from './Desks';
import { splitTile, toggleDeveloper, toggleOverview, zoomTile } from './developer';
import { needsYou } from './inbox';
import { hotkey, MAC } from './keys';
import { glide } from './motion';
import { leftFloats, LIST, openContentTab, placeOf, selectWorktree, toggleRight, toggleSidebar, useApp, useSay } from './store';
import { cn, IconButton, StatusGlyph } from './ui';
import { sessionsText, UpdatePill, UsageBar, useSessions } from './UsageBar';

// The window's width, for the layouts that depend on it. VI: Bề rộng cửa sổ, cho các bố cục phụ thuộc vào nó.
export function useWindowWidth() {
   const [width, setWidth] = useState(innerWidth);
   useEffect(() => {
      const resized = () => setWidth(innerWidth);
      addEventListener('resize', resized);
      return () => removeEventListener('resize', resized);
   }, []);
   return width;
}

export function ModeSwitch() {
   const developer = useApp((state) => state.developer);
   const say = useSay();
   return (
      <span role="group" aria-label={say({ vi: 'Kiểu giao diện', en: 'Layout' })} data-mode={developer ? 'developer' : 'workspace'} className="relative mx-1 inline-flex shrink-0 rounded-lg border border-border p-0.5 text-[13px] [-webkit-app-region:no-drag]">
         <span aria-hidden className={cn('spring absolute inset-y-0.5 w-[calc(50%-2px)] rounded-md bg-foreground/11 transition-transform duration-400', !developer && 'translate-x-full')} />
         {([['Developer', true], ['Workspace', false]] as const).map(([name, on]) => (
            <button
               key={name}
               type="button"
               aria-pressed={developer === on}
               title={hotkey('Ctrl Shift D')}
               onClick={() => developer !== on && toggleDeveloper()}
               className={cn('relative w-[84px] rounded-md py-px text-center', developer === on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
               {name}
            </button>
         ))}
      </span>
   );
}

// What leaves the bar, in this order, while the desks have too little room: the usage once they have less than USAGE_FROM, then
// zoom, split, "/", all desks, "+" and the words of the update button once they have less than DESKS. Each has its key or its place in the list too.
// VI: Những gì rời thanh, theo thứ tự này, khi các bàn thiếu chỗ: mức dùng gói khi còn dưới USAGE_FROM, rồi phóng to, chia, "/",
// VI: toàn cảnh, "+" và chữ trên nút cập nhật khi còn dưới DESKS. Mỗi thứ đều có phím riêng hoặc có trong danh sách.
const LEAVE = ['usage', 'zoom', 'split', 'slash', 'overview', 'open', 'words'] as const;
const USAGE_FROM = 560;
const DESKS = 240;

export function DevBar() {
   const say = useSay();
   const view = useApp((state) => state.view);
   const place = useApp(placeOf);
   const listings = useApp((state) => state.listings);
   const open = useApp((state) => state.tabsByWorktree);
   const statuses = useApp((state) => state.agentStatus);
   const tiles = useApp((state) => state.tiles[placeOf(state) ?? '']);
   const needs = useNeeds();
   const { sessions } = useSessions();
   const width = useWindowWidth();
   const listed = useApp((state) => state.sidebarOpen && state.view !== 'settings');
   const beside = useApp((state) => state.sidebarOpen && state.view !== 'settings' && !leftFloats(state, width));
   const rightOpen = useApp((state) => state.rightOpen);
   const front = usePageInFront();
   const hasColumn = !!(front.bot || front.room);
   const menu = useRef<HTMLSpanElement>(null);
   // On the desk in sight, or on the shared one from a page without tiles. VI: Ở bàn đang xem, hoặc ở Bàn chung khi đang ở trang không có ô.
   const openProcesses = () => {
      if (view !== 'workspace') selectWorktree(place!);
      openContentTab(place!, { contentType: 'processes' });
   };
   const deskState = useDeskStates();
   const waiting = new Set(Object.values(statuses).filter(needsYou).map(({ worktreeId }) => worktreeId));
   const worktrees = listings.flatMap(({ worktrees }) => worktrees).filter(({ id }) => id === place || open[id]?.length);
   const strip = useRef<HTMLDivElement>(null);
   const head = useRef<HTMLDivElement>(null);
   const free = useRef<HTMLSpanElement>(null);
   const headWidth = beside ? LIST - (MAC ? 84 : 8) - 4 : 72;
   // Measured again only when one of these changes: the numbers in the bar count by themselves, and must not make a button go.
   // VI: Chỉ đo lại khi một trong những thứ này đổi: các con số trên thanh tự nhảy, và không được làm nút nào biến mất.
   const holds = useApp((state) => JSON.stringify([state.usage.length, state.settings?.usage, state.update.ready, state.update.available, state.update.waits === undefined, state.lang]));
   const showing = JSON.stringify([width, headWidth, holds, worktrees.map(({ id, name, displayName }) => [id, name, displayName])]);
   const [fit, setFit] = useState({ showing, gone: 0 });
   const gone = fit.showing === showing ? fit.gone : 0;
   const has = (one: (typeof LEAVE)[number]) => LEAVE.indexOf(one) >= gone;
   useLayoutEffect(() => {
      // The head may still be on its way to its width. VI: Phần đầu có thể còn đang chạy tới bề rộng của nó.
      const bar = strip.current!.parentElement!;
      const room = strip.current!.clientWidth + free.current!.offsetWidth - 16 + head.current!.offsetWidth - headWidth - Math.max(0, bar.lastElementChild!.getBoundingClientRect().right - bar.getBoundingClientRect().right);
      if (gone < LEAVE.length && room < Math.min(strip.current!.scrollWidth, gone ? DESKS : USAGE_FROM)) setFit({ showing, gone: gone + 1 });
      else useApp.setState({ usageInBar: !gone });
   }, [showing, gone]);
   const pill = useRef(new Map<string, { x: number; y: number }>());
   useLayoutEffect(() => {
      pill.current = glide(strip.current!, pill.current);
      // The desk in front stays in sight, also when something else in the bar takes room. VI: Bàn đang ở trước luôn trong tầm nhìn, kể cả khi thứ khác trên thanh chiếm chỗ.
      const observer = new ResizeObserver(() => strip.current!.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
      observer.observe(strip.current!);
      return () => observer.disconnect();
   }, [place, view, worktrees.length, width]);
   // A page without tiles switches off what acts on one, and says why. VI: Trang không có ô thì tắt các nút tác động lên ô, và nói lý do.
   const pages = { settings: say({ vi: 'Cài đặt', en: 'Settings' }), activity: 'Activity', automations: 'Automations', mobile: 'Mobile', bot: 'Bot', room: 'Group chat' };
   const why = view === 'workspace' ? undefined : say({ vi: `Mở một bàn để dùng nút này. Trang ${pages[view]} không có ô nào.`, en: `Open a desk to use this. The ${pages[view]} page has no tiles.` });
   const act = (label: string, icon: ReactNode, run: () => void, onTiles = true, active = false) => (
      <IconButton label={label} active={active} onClick={run} why={onTiles ? why : undefined} className="size-8 rounded-lg [&_svg]:size-[17px]">{icon}</IconButton>
   );
   // The right column is about one worktree; a bot or group chat in front shows its own instead. VI: Cột phải nói về một worktree; bot hay group chat đang ở trước thì hiện cột của chính nó.
   const noColumn = why ?? (place === DESK && !hasColumn ? say({ vi: 'Mở bàn của một dự án để xem file, Git và checks của nó.', en: 'Open a project’s desk to see its files, Git and checks.' }) : undefined);
   return (
      <div data-title-bar data-dev-bar className="flex h-[50px] shrink-0 items-center gap-1 [-webkit-app-region:drag]">
         <span className={cn('shrink-0', MAC ? 'w-[84px]' : 'w-2')} />
         {/* As wide as the pinned list, so the desks start where the tiles do. VI: Rộng bằng danh sách đang ghim, để các bàn bắt đầu thẳng với các ô. */}
         <div ref={head} data-list-head className="spring flex shrink-0 items-center gap-1 transition-[width] duration-400" style={{ width: headWidth }}>
            <span ref={menu} className="inline-flex">
               <IconButton label="Menu" onClick={() => { const box = menu.current!.getBoundingClientRect(); api.app.menu(box.left, box.bottom); }} className="size-8 rounded-lg text-foreground [&_svg]:size-[17px]"><FlowieMark /></IconButton>
            </span>
            {act(say({ vi: `Danh sách: cần bạn, bot, các bàn (${hotkey('Ctrl B')})`, en: `List: needs you, bots, desks (${hotkey('Ctrl B')})` }), <PanelLeft />, toggleSidebar, false, listed)}
         </div>
         <div ref={strip} role="tablist" aria-label={say({ vi: 'Các bàn', en: 'Desks' })} style={{ minWidth: gone < LEAVE.length ? 96 : 0 }} className="relative flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
            {[{ id: DESK, name: say({ vi: 'Bàn chung', en: 'Shared desk' }), displayName: undefined }, ...worktrees].map((one) => {
               const on = one.id === place && view === 'workspace';
               const state = deskState(one.id);
               return (
                  <button
                     key={one.id}
                     type="button"
                     role="tab"
                     aria-selected={on}
                     data-worktree-tab={one.id === DESK ? undefined : one.id}
                     data-desk-tab={one.id === DESK || undefined}
                     onClick={() => selectWorktree(one.id)}
                     className={cn('relative isolate flex h-8 max-w-[220px] shrink-0 items-center gap-2 rounded-[9px] px-3 text-[14px]', on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}
                  >
                     {on && <span aria-hidden data-flip="pill" className="absolute inset-0 -z-10 rounded-[9px] bg-foreground/10" />}
                     {one.id === DESK && <LayoutGrid className="size-4 shrink-0" />}
                     <span className="truncate">{one.displayName || one.name}</span>
                     {!waiting.has(one.id) && state && state !== 'waiting' && <span role="img" aria-label={{ working: say({ vi: 'Agent đang làm', en: 'An agent is working' }), done: say({ vi: 'Agent đã xong', en: 'An agent has finished' }), failed: say({ vi: 'Agent gặp lỗi', en: 'An agent failed' }) }[state]} data-desk-state={state} className="inline-flex"><StatusGlyph state={state} /></span>}
                     {waiting.has(one.id) && <span role="img" aria-label={say({ vi: 'Agent đang chờ bạn', en: 'An agent is waiting on you' })} data-waiting className="beat size-[7px] shrink-0 rounded-full bg-agent-question" />}
                  </button>
               );
            })}
         </div>
         {has('overview') && act(say({ vi: `Toàn cảnh các bàn (${hotkey('Ctrl Shift O')})`, en: `All desks (${hotkey('Ctrl Shift O')})` }), <Layers />, toggleOverview, false)}
         {has('open') && act(say({ vi: 'Mở một ô', en: 'Open a block' }), <Plus />, () => useApp.setState({ palette: 'block' }))}
         <span ref={free} className="min-w-4 flex-1" />
         {/* What comes and goes is on the left of what stays, so no button moves. VI: Thứ lúc có lúc không nằm bên trái thứ cố định, nên không nút nào bị dời. */}
         <span className="flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground [-webkit-app-region:no-drag]">
            <UpdatePill short bare={!has('words')} />
            {has('usage') && <UsageBar room={width >= 1600 ? 1 : 2} top />}
            <button type="button" data-sessions={sessions} title={say(sessionsText(sessions))} aria-label={say(sessionsText(sessions))} onClick={openProcesses} className="flex h-8 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 tabular-nums hover:bg-foreground/8 hover:text-foreground">
               <Activity className="size-[15px]" />
               {sessions}
            </button>
         </span>
         {has('zoom') && act(tiles?.zoom ? say({ vi: 'Thu lại', en: 'Leave zoom' }) : say({ vi: 'Phóng to ô đang chọn', en: 'Zoom the tile in front' }), tiles?.zoom ? <Minimize2 /> : <Maximize2 />, zoomTile)}
         {has('split') && act(say({ vi: 'Chia sang phải', en: 'Split right' }), <Columns2 />, () => splitTile('horizontal'))}
         {has('split') && act(say({ vi: 'Chia xuống dưới', en: 'Split down' }), <Rows2 />, () => splitTile('vertical'))}
         {act(say({ vi: `Bảng lệnh (${hotkey('Ctrl K')})`, en: `Command palette (${hotkey('Ctrl K')})` }), <Search />, () => useApp.setState({ palette: true }), false)}
         {has('slash') && act(say({ vi: 'Đổi nội dung ô (/)', en: 'Change what the tile shows (/)' }), <Slash />, () => useApp.setState({ palette: 'tile' }))}
         <span className="relative">
            {act(say({ vi: `Tới agent đang chờ (${hotkey('Ctrl Shift A')})`, en: `Next agent waiting on you (${hotkey('Ctrl Shift A')})` }), <Bell />, openNextWaiting, false)}
            {!!needs && <span data-bell-count className="pointer-events-none absolute top-0.5 right-0 min-w-3.5 rounded-full bg-agent-question px-1 text-center text-[10px] leading-3.5 font-semibold text-background">{needs}</span>}
         </span>
         <IconButton label={say({ vi: `File, tìm, Git, Checks, lịch sử agent (${hotkey('Ctrl L')})`, en: `Files, search, Git, checks, agent history (${hotkey('Ctrl L')})` })} active={rightOpen && !noColumn} why={noColumn} onClick={toggleRight} className="size-8 rounded-lg [&_svg]:size-[17px]"><PanelRight /></IconButton>
         <span className={cn('shrink-0', MAC ? 'w-2.5' : 'w-[146px]')} />
      </div>
   );
}

// The window's top bar in Developer mode (DTD-2021), after the approved mockup: the projects, the shared desk, a tab for each worktree with
// something open (a pulsing dot when an agent there waits on the person), the mode switch, and what acts on the tile in front.
// VI: Thanh trên cùng của cửa sổ trong Developer mode (DTD-2021), theo mockup đã duyệt: các dự án, Bàn chung, một tab cho mỗi worktree đang
// VI: mở gì đó (chấm nhấp nháy khi agent ở đó đang chờ), nút đổi chế độ, và các thao tác lên ô đang chọn.
import { Bell, Columns2, House, Layers, LayoutGrid, Maximize2, Minimize2, Plus, Rows2, Search, Slash } from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { DESK } from '../ai/types';
import { openNextWaiting } from './Activity';
import { useNeeds } from './Chrome';
import { useDeskStates } from './Desks';
import { splitTile, toggleDeveloper, toggleOverview, zoomTile } from './developer';
import { needsYou } from './inbox';
import { hotkey, MAC } from './keys';
import { glide } from './motion';
import { placeOf, selectWorktree, toggleSidebar, useApp, useSay } from './store';
import { cn, IconButton, StatusGlyph } from './ui';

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

export function DevBar() {
   const say = useSay();
   const view = useApp((state) => state.view);
   const place = useApp(placeOf);
   const listings = useApp((state) => state.listings);
   const open = useApp((state) => state.tabsByWorktree);
   const statuses = useApp((state) => state.agentStatus);
   const tiles = useApp((state) => state.tiles[placeOf(state) ?? '']);
   const needs = useNeeds();
   const deskState = useDeskStates();
   const waiting = new Set(Object.values(statuses).filter(needsYou).map(({ worktreeId }) => worktreeId));
   const worktrees = listings.flatMap(({ worktrees }) => worktrees).filter(({ id }) => id === place || open[id]?.length);
   const strip = useRef<HTMLDivElement>(null);
   const pill = useRef(new Map<string, { x: number; y: number }>());
   useLayoutEffect(() => {
      strip.current!.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      pill.current = glide(strip.current!, pill.current);
   }, [place, view, worktrees.length]);
   // A page without tiles switches off what acts on one, and says why. VI: Trang không có ô thì tắt các nút tác động lên ô, và nói lý do.
   const pages = { settings: say({ vi: 'Cài đặt', en: 'Settings' }), activity: 'Activity', automations: 'Automations', mobile: 'Mobile', bot: 'Bot', room: 'Group chat' };
   const why = view === 'workspace' ? undefined : say({ vi: `Mở một bàn để dùng nút này. Trang ${pages[view]} không có ô nào.`, en: `Open a desk to use this. The ${pages[view]} page has no tiles.` });
   const act = (label: string, icon: ReactNode, run: () => void, onTiles = true) => (
      <IconButton label={label} onClick={run} why={onTiles ? why : undefined} className="size-8 rounded-lg [&_svg]:size-[17px]">{icon}</IconButton>
   );
   return (
      <div data-title-bar data-dev-bar className="flex h-[50px] shrink-0 items-center gap-1 [-webkit-app-region:drag]">
         <span className={cn('shrink-0', MAC ? 'w-[84px]' : 'w-2')} />
         <button type="button" onClick={toggleSidebar} title={say({ vi: `Dự án và worktree (${hotkey('Ctrl B')})`, en: `Projects and worktrees (${hotkey('Ctrl B')})` })} className="flex h-8 shrink-0 items-center gap-2 rounded-lg px-3 text-[14px] text-muted-foreground hover:text-foreground">
            <House className="size-4" />
            {say({ vi: 'Dự án', en: 'Projects' })}
         </button>
         <span aria-hidden className="mx-1 h-[18px] w-px shrink-0 bg-border" />
         <div ref={strip} role="tablist" aria-label={say({ vi: 'Các bàn', en: 'Desks' })} className="relative flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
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
         {act(say({ vi: `Toàn cảnh các bàn (${hotkey('Ctrl Shift O')})`, en: `All desks (${hotkey('Ctrl Shift O')})` }), <Layers />, toggleOverview, false)}
         {act(say({ vi: 'Mở một ô', en: 'Open a block' }), <Plus />, () => useApp.setState({ palette: 'block' }))}
         <span className="min-w-4 flex-1" />
         <ModeSwitch />
         {act(tiles?.zoom ? say({ vi: 'Thu lại', en: 'Leave zoom' }) : say({ vi: 'Phóng to ô đang chọn', en: 'Zoom the tile in front' }), tiles?.zoom ? <Minimize2 /> : <Maximize2 />, zoomTile)}
         {act(say({ vi: 'Chia sang phải', en: 'Split right' }), <Columns2 />, () => splitTile('horizontal'))}
         {act(say({ vi: 'Chia xuống dưới', en: 'Split down' }), <Rows2 />, () => splitTile('vertical'))}
         {act(say({ vi: `Bảng lệnh (${hotkey('Ctrl K')})`, en: `Command palette (${hotkey('Ctrl K')})` }), <Search />, () => useApp.setState({ palette: true }), false)}
         {act(say({ vi: 'Đổi nội dung ô (/)', en: 'Change what the tile shows (/)' }), <Slash />, () => useApp.setState({ palette: 'tile' }))}
         <span className="relative">
            {act(say({ vi: `Tới agent đang chờ (${hotkey('Ctrl Shift A')})`, en: `Next agent waiting on you (${hotkey('Ctrl Shift A')})` }), <Bell />, openNextWaiting, false)}
            {!!needs && <span data-bell-count className="pointer-events-none absolute top-0.5 right-0 min-w-3.5 rounded-full bg-agent-question px-1 text-center text-[10px] leading-3.5 font-semibold text-background">{needs}</span>}
         </span>
         <span className={cn('shrink-0', MAC ? 'w-2.5' : 'w-[146px]')} />
      </div>
   );
}

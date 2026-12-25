// The window's own title bar and the icon rail, after Orca's: the window has no system title bar or menu
// bar, so the top row carries the mark, the app menu (…), the sidebar toggle, the
// place to drag the window by, and room for the system's window buttons (right on Windows, left on
// macOS). The rail down the left holds Workspaces, Activity, Automations and Mobile, and at its foot the
// current worktree and the gear menu.
// VI: Thanh tiêu đề riêng của cửa sổ và thanh icon dọc, theo Orca: cửa sổ không có thanh tiêu đề hay thanh menu của hệ
// VI: thống, nên hàng trên cùng mang logo, menu của app (…), nút ẩn/hiện sidebar, chỗ để kéo cửa
// VI: sổ, và chỗ trống cho các nút cửa sổ của hệ thống (bên phải trên Windows, bên trái trên macOS). Thanh dọc bên trái
// VI: có Workspaces, Activity, Automations và Mobile, dưới cùng là worktree đang mở và menu bánh răng.
import {
   Bell,
   BookOpen,
   CalendarClock,
   Crosshair,
   Ellipsis,
   ExternalLink,
   Github,
   Keyboard,
   Layers,
   MessageSquareText,
   PanelLeft,
   PanelRight,
   RefreshCw,
   RotateCcw,
   ScrollText,
   Settings,
   Smartphone,
   UserRound,
   X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { api } from './api';
import { useBots, useResults } from './bot-store';
import { toggleDeveloper } from './developer';
import { ModeSwitch } from './DevBar';
import { needsYou } from './inbox';
import { hotkey, MAC } from './keys';
import { openActivity, selectWorktree, toggleRight, toggleSidebar, useApp, useSay, worktreeById } from './store';
import { cn, Dialog, IconButton, MenuItem, Popover } from './ui';

const mac = navigator.userAgent.includes('Macintosh');

export function TitleBar() {
   const say = useSay();
   const view = useApp((state) => state.view);
   const worktree = useApp((state) => worktreeById(state.activeWorktreeId));
   const showWork = view === 'workspace' && worktree;
   const menu = useRef<HTMLSpanElement>(null);
   const title =
      view === 'mobile'
         ? 'Mobile'
         : view === 'automations'
           ? 'Automations'
           : view === 'settings'
             ? 'Settings'
             : view === 'bot' || view === 'room'
               ? 'Bots'
               : worktree
                 ? worktree.displayName || worktree.name
                 : 'AI Workspace';
   return (
      <div data-title-bar className="flex h-9 shrink-0 items-center gap-0.5 bg-shell-frame [-webkit-app-region:drag]">
         <span className={cn('shrink-0', mac ? 'w-[76px]' : 'w-2')} />
         <button
            type="button"
            onClick={() => selectWorktree(null)}
            title={say({ vi: 'Màn chào', en: 'Home' })}
            className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-semibold hover:bg-foreground/6"
         >
            <FlowieMark />
            Flowie
         </button>
         <span ref={menu} className="inline-flex">
            <IconButton
               label="Menu"
               onClick={() => {
                  const box = menu.current!.getBoundingClientRect();
                  api.app.menu(box.left, box.bottom);
               }}
            >
               <Ellipsis />
            </IconButton>
         </span>
         <IconButton
            label={say({ vi: 'Ẩn/hiện sidebar (Ctrl+B)', en: 'Toggle sidebar (Ctrl+B)' })}
            onClick={toggleSidebar}
         >
            <PanelLeft />
         </IconButton>
         <span className="min-w-0 flex-1 truncate text-center text-xs text-muted-foreground">{title}</span>
         <ModeSwitch />
         {(showWork || view === 'bot' || view === 'room') && (
            <IconButton
               label={say({ vi: 'Ẩn/hiện cột phải (Ctrl+L)', en: 'Toggle right sidebar (Ctrl+L)' })}
               onClick={toggleRight}
            >
               <PanelRight />
            </IconButton>
         )}
         <span className={cn('shrink-0', mac ? 'w-2' : 'w-[146px]')} />
      </div>
   );
}

// The Flowie mark, drawn small. VI: Logo Flowie, vẽ nhỏ.
export function FlowieMark() {
   return (
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
         <path d="M3 11 21 3l-6 18-4-6zM11 15 21 3M11 15v5l2.5-2.5" />
      </svg>
   );
}

// The count Orca puts on Activity: what waits on you plus results not yet seen.
// VI: Số Orca đặt trên Activity: việc đang chờ bạn cộng kết quả chưa xem.
export function useNeeds() {
   const statuses = useApp((state) => state.agentStatus);
   const unread = useResults().filter(({ read }) => !read).length;
   const botNeeds = useBots((state) => state.bots.reduce((sum, bot) => sum + bot.needsYou, 0));
   return Object.values(statuses).filter(needsYou).length + unread + botNeeds;
}

export function Rail() {
   const say = useSay();
   const view = useApp((state) => state.view);
   const panel = useApp((state) => state.leftPanel);
   const needs = useNeeds();
   const item = (label: string, icon: ReactNode, on: boolean, act: () => void, badge?: number) => (
      <span className="relative">
         <IconButton label={label} active={on} onClick={act} className="size-8">
            {icon}
         </IconButton>
         {!!badge && (
            <span data-rail-count={label} className="pointer-events-none absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-agent-question px-1 text-center text-[10px] leading-4 font-semibold text-background">
               {badge}
            </span>
         )}
      </span>
   );
   return (
      <nav data-rail className="flex w-11 shrink-0 flex-col items-center gap-1 bg-shell-frame pt-1.5 pb-2">
         {item('Workspaces', <Layers />, panel === 'workspaces' && (view === 'workspace' || view === 'bot' || view === 'room'), () =>
            useApp.setState((state) => ({
               leftPanel: 'workspaces',
               sidebarOpen: true,
               view: state.view === 'mobile' || state.view === 'settings' ? 'workspace' : state.view,
            }))
         )}
         {item('Activity', <Bell />, panel === 'activity', () =>
            openActivity()
         , needs)}
         {item('Automations', <CalendarClock />, view === 'automations', () => useApp.setState({ view: 'automations' }))}
         {item('Mobile', <Smartphone />, view === 'mobile', () => useApp.setState({ view: 'mobile' }))}
         <span className="flex-1" />
         <IconButton
            label={say({ vi: 'Tới worktree đang mở', en: 'Reveal current' })}
            className="size-8"
            onClick={() => document.querySelector('[data-current=true]')?.scrollIntoView({ block: 'nearest' })}
         >
            <Crosshair />
         </IconButton>
         <GearMenu />
      </nav>
   );
}

// Orca's gear menu at the foot of the rail, kept to what Flowie has: the Flowie account and Settings; the
// keyboard shortcuts, feedback, the feature guide, what's new and GitHub; the version, Check for Updates and
// Restart Flowie. It opens beside the rail with its foot on the gear, so the status bar below stays visible.
// Pages open in the system browser through api.app.openPage.
// VI: Menu bánh răng của Orca ở chân thanh dọc, chỉ giữ những gì Flowie có: tài khoản Flowie và Settings; phím tắt,
// VI: góp ý, hướng dẫn chức năng, có gì mới và GitHub; phiên bản, Check for Updates và Restart Flowie. Menu mở cạnh
// VI: thanh dọc, đáy ngang nút bánh răng, nên thanh trạng thái bên dưới vẫn thấy được. Các trang mở theo tên
// VI: (api.app.openPage): các trang mở trong trình duyệt hệ thống.
export function GearMenu({ className = 'bottom-0 left-10' }: { className?: string }) {
   const say = useSay();
   const view = useApp((state) => state.view);
   const update = useApp((state) => state.update);
   const developer = useApp((state) => state.developer);
   const [open, setOpen] = useState(false);
   const [keys, setKeys] = useState(false);
   const [about, setAbout] = useState<{ version: string; packaged: boolean }>();
   useEffect(() => void api.app.about().then(setAbout), []);
   const pick = (act: () => void) => () => {
      setOpen(false);
      act();
   };
   const close = useCallback(() => setOpen(false), []);
   const anchor = useRef<HTMLSpanElement>(null);
   const list = useRef<HTMLDivElement>(null);
   const items = () => [...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? [])];
   // A menu button's keys: opening focuses the first item, the arrows (and Home, End) move among the items that
   // can be used, from the gear too, and Escape (Popover) closes and gives the focus back to the gear.
   // VI: Phím của nút menu: mở thì focus mục đầu, các phím mũi tên (và Home, End) chuyển giữa các mục dùng được, kể
   // VI: cả khi đang ở nút bánh răng, còn Escape (Popover) đóng menu và trả focus về nút bánh răng.
   useEffect(() => {
      if (open) items()[0]?.focus();
   }, [open]);
   const move = (event: KeyboardEvent) => {
      const all = open ? items() : [];
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = {
         ArrowDown: (at + 1) % all.length,
         ArrowUp: at <= 0 ? all.length - 1 : at - 1,
         Home: 0,
         End: all.length - 1,
      }[event.key];
      if (!all.length || next === undefined) return;
      event.preventDefault();
      all[next]!.focus();
   };
   const outside = <ExternalLink className="size-3!" />;
   return (
      <span ref={anchor} className="relative" onKeyDown={move}>
         <IconButton
            label="Settings menu"
            active={open || view === 'settings'}
            expanded={open}
            className="size-8"
            onClick={() => setOpen(!open)}
         >
            <Settings />
         </IconButton>
         <Popover
            open={open}
            onClose={close}
            anchor={anchor}
            className={cn('max-h-[calc(100vh-4rem)] w-60 overflow-y-auto', className)}
         >
            <div ref={list} role="menu" aria-label="Settings menu" data-gear-menu>
               <MenuItem role="menuitem" onClick={pick(() => api.app.openPage('account'))} hint={outside}>
                  <UserRound />
                  {say({ vi: 'Tài khoản Flowie', en: 'Flowie account' })}
               </MenuItem>
               <MenuItem role="menuitem" onClick={pick(() => useApp.setState({ view: 'settings' }))}>
                  <Settings />
                  Settings
               </MenuItem>
               <hr className="my-1 border-border" />
               {developer && (
                  <MenuItem role="menuitem" onClick={pick(toggleDeveloper)} hint={hotkey('Ctrl Shift D')}>
                     <PanelLeft />
                     {say({ vi: 'Về Workspace', en: 'Back to Workspace' })}
                  </MenuItem>
               )}
               <MenuItem role="menuitem" onClick={pick(() => setKeys(true))}>
                  <Keyboard />
                  {say({ vi: 'Phím tắt', en: 'Keyboard Shortcuts' })}
               </MenuItem>
               <MenuItem role="menuitem" onClick={pick(() => api.app.openPage('feedback'))} hint={outside}>
                  <MessageSquareText />
                  {say({ vi: 'Gửi góp ý', en: 'Send Feedback' })}
               </MenuItem>
               <MenuItem role="menuitem" onClick={pick(() => api.app.openPage('guide'))} hint={outside}>
                  <BookOpen />
                  {say({ vi: 'Hướng dẫn', en: 'Docs' })}
               </MenuItem>
               <MenuItem role="menuitem" onClick={pick(() => api.app.openPage('whats-new'))} hint={outside}>
                  <ScrollText />
                  {say({ vi: 'Có gì mới', en: 'Changelog' })}
               </MenuItem>
               <MenuItem role="menuitem" onClick={pick(() => api.app.openPage('github'))} hint={outside}>
                  <Github />
                  GitHub
               </MenuItem>
               <hr className="my-1 border-border" />
               {/* The same state as the status bar: a downloaded version restarts into it, a download shows how far,
                   and a copy run from source cannot check.
                   VI: Cùng trạng thái với thanh trạng thái: bản đã tải thì khởi động lại vào nó, đang tải thì hiện tới
                   VI: đâu, và bản chạy từ mã nguồn thì không kiểm tra được. */}
               {update.ready ? (
                  <MenuItem role="menuitem" onClick={pick(api.app.restartToUpdate)} hint={update.version}>
                     <RefreshCw />
                     {say({ vi: 'Khởi động lại để cập nhật', en: 'Restart to update' })}
                  </MenuItem>
               ) : update.available ? (
                  <MenuItem role="menuitem" onClick={pick(api.app.downloadUpdate)} hint={update.version}>
                     <RefreshCw />
                     {say({ vi: 'Tải bản mới', en: 'Download update' })}
                  </MenuItem>
               ) : (
                  <MenuItem
                     role="menuitem"
                     disabled={!about?.packaged || update.percent !== undefined}
                     onClick={pick(api.app.checkUpdates)}
                     hint={update.percent !== undefined ? `${update.percent}%` : about && `v${about.version}`}
                  >
                     <RefreshCw />
                     {say({ vi: 'Tìm bản mới', en: 'Check for Updates' })}
                  </MenuItem>
               )}
               <MenuItem role="menuitem" onClick={pick(api.app.relaunch)}>
                  <RotateCcw />
                  {say({ vi: 'Khởi động lại Flowie', en: 'Restart Flowie' })}
               </MenuItem>
            </div>
         </Popover>
         <ShortcutsDialog open={keys} onClose={() => setKeys(false)} />
      </span>
   );
}

// The keyboard shortcuts of AI Workspace and its chats, from the gear menu.
// VI: Phím tắt của AI Workspace và các chat của nó, mở từ menu bánh răng.
function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
   const say = useSay();
   const groups: [{ vi: string; en: string }, [string, { vi: string; en: string }][]][] = [
      [
         { vi: 'Cửa sổ', en: 'Window' },
         [
            ['Ctrl K', { vi: 'Bảng lệnh: tới worktree, tab, file, chạy lệnh', en: 'Command palette: worktrees, tabs, files, commands' }],
            ['Ctrl F', { vi: 'Tìm trong tab này', en: 'Find in this tab' }],
            ['Ctrl Shift F', { vi: 'Tìm trong file', en: 'Search in files' }],
            ['Ctrl B', { vi: 'Ẩn/hiện danh sách bên trái', en: 'Toggle the list on the left' }],
            ['Ctrl L', { vi: 'Ẩn/hiện cột phải', en: 'Toggle the right sidebar' }],
            ['Ctrl Shift T', { vi: 'Mở lại tab vừa đóng', en: 'Reopen closed tab' }],
            ['Ctrl Shift A', { vi: 'Tới agent đang chờ bạn lâu nhất', en: 'Go to the agent waiting on you longest' }],
            ['Ctrl Shift Y', { vi: 'Cho phép yêu cầu trên thẻ ở góc', en: 'Allow the request on the corner card' }],
            ['Ctrl Shift N', { vi: 'Từ chối yêu cầu trên thẻ ở góc', en: 'Deny the request on the corner card' }],
            ['Ctrl Shift D', { vi: 'Đổi giữa Developer và Workspace', en: 'Switch between Developer and Workspace' }],
         ],
      ],
      [
         { vi: 'Developer mode', en: 'Developer mode' },
         [
            ['/', { vi: 'Đổi nội dung ô đang chọn', en: 'Change what the tile in front shows' }],
            [MAC ? '⌥ ⌘ G R N T K A C B O' : 'Ctrl Alt G R N T K A C B O', { vi: 'Mở Git, Diff, agent, terminal, Board, Processes, Checks, trình duyệt, file', en: 'Open Git, Diff, an agent, a terminal, Board, Processes, Checks, a browser, a file' }],
            [MAC ? '⌥ ⌘ S' : 'Ctrl Alt S', { vi: 'Cất ô vào khay, chương trình vẫn chạy', en: 'Put the tile on the shelf, still running' }],
            ['Ctrl Shift O', { vi: 'Toàn cảnh các bàn', en: 'All desks at a glance' }],
            ['Ctrl Shift ↑↓', { vi: 'Trong terminal: tới lệnh trước, lệnh sau', en: 'In a terminal: the command before, the one after' }],
            [MAC ? '⌘ ⌥ ←↑→↓' : 'Ctrl Alt ←↑→↓', { vi: 'Tới ô ở phía đó', en: 'Go to the tile on that side' }],
         ],
      ],
      ...(MAC
         ? []
         : ([
              [
                 { vi: 'Khi đang ở trong terminal', en: 'While in a terminal' },
                 [
                    ['Ctrl Shift K', { vi: 'Bảng lệnh', en: 'Command palette' }],
                    ['Ctrl Shift F', { vi: 'Tìm trong terminal này', en: 'Find in this terminal' }],
                 ],
              ],
           ] as typeof groups)),
      [
         { vi: 'Worktree', en: 'Worktrees' },
         [
            ['Ctrl N', { vi: 'Tạo worktree', en: 'New worktree' }],
            ['Ctrl Enter', { vi: 'Tạo (trong hộp thoại)', en: 'Create (in the dialog)' }],
         ],
      ],
      [
         { vi: 'Chat', en: 'Chat' },
         [
            ['Enter', { vi: 'Gửi tin', en: 'Send' }],
            ['Shift Enter', { vi: 'Xuống dòng', en: 'New line' }],
            ['/', { vi: 'Lệnh của agent', en: 'The agent’s commands' }],
            ['@', { vi: 'Nhắc tới một file', en: 'Mention a file' }],
            ['Ctrl = / Ctrl -', { vi: 'Phóng to/thu nhỏ chữ', en: 'Larger or smaller text' }],
            ['Ctrl 0', { vi: 'Cỡ chữ mặc định', en: 'Default text size' }],
         ],
      ],
   ];
   return (
      <Dialog open={open} onClose={onClose} width="w-[440px]">
         <div className="flex items-center">
            <h2 className="flex-1 text-[15px] font-semibold">{say({ vi: 'Phím tắt', en: 'Keyboard Shortcuts' })}</h2>
            <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={onClose}>
               <X />
            </IconButton>
         </div>
         {groups.map(([title, keys]) => (
            <section key={title.en} className="flex flex-col gap-1">
               <h3 className="text-2xs text-muted-foreground">{say(title)}</h3>
               {keys.map(([key, label]) => (
                  <div key={key} className="flex items-center gap-2 text-[13px]">
                     <span className="flex-1">{say(label)}</span>
                     <kbd className="font-mono text-2xs text-muted-foreground">{hotkey(key)}</kbd>
                  </div>
               ))}
            </section>
         ))}
      </Dialog>
   );
}

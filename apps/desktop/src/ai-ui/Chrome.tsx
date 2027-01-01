// The Flowie mark, the count of what needs the person, the gear menu and the list of keyboard shortcuts.
// VI: Logo Flowie, số việc cần người dùng, menu bánh răng và danh sách phím tắt.
import { oldDesks, useUpgrade } from './upgrade';
import { BookOpen, ExternalLink, Github, Info, Keyboard, LogOut, MessageSquareText, RefreshCw, RotateCcw, ScrollText, Settings, UserRound, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { useUnread } from './automation-store';
import { leaveChat } from './edits';
import { useFlowAsks } from './flows';
import { needsYou } from './inbox';
import { hotkey, MAC, TURN_KEYS } from './keys';
import { usePeople } from './people';
import { openSettings, useApp, useSay } from './store';
import { Dialog, IconButton, menuKeys, MenuItem, Popover } from './ui';
import { useReports } from './workers';

// The Flowie mark, drawn small. VI: Logo Flowie, vẽ nhỏ.
export function FlowieMark() {
   return (
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
         <path d="M3 11 21 3l-6 18-4-6zM11 15 21 3M11 15v5l2.5-2.5" />
      </svg>
   );
}

// The count on Activity: what waits on you plus results not yet seen.
// VI: Số trên Activity: việc đang chờ bạn cộng kết quả chưa xem.
export function useNeeds() {
   const statuses = useApp((state) => state.agentStatus);
   const unread = useUnread();
   return Object.values(statuses).filter(needsYou).length + unread + useReports().length + useFlowAsks().length;
}

// The gear menu, at the foot of the list: the Flowie account and Settings; the
// keyboard shortcuts, feedback, the feature guide, what's new and GitHub; the version, Check for Updates and
// Restart Flowie. Pages open in the system browser through api.app.openPage.
// VI: Menu bánh răng, ở chân danh sách: tài khoản Flowie và Settings; phím tắt,
// VI: góp ý, hướng dẫn chức năng, có gì mới và GitHub; phiên bản, Check for Updates và Restart Flowie. Các trang mở
// VI: trong trình duyệt hệ thống qua api.app.openPage.
export function GearMenu() {
   const say = useSay();
   const view = useApp((state) => state.view);
   const update = useApp((state) => state.update);
   const chatting = usePeople(({ state }) => state.stage !== 'off');
   const account = usePeople(({ state }) => state.me?.name);
   const [open, setOpen] = useState(false);
   const [about, setAbout] = useState<{ version: string; packaged: boolean }>();
   useEffect(() => void api.app.about().then(setAbout), []);
   const pick = (act: () => void) => () => {
      setOpen(false);
      act();
   };
   const close = useCallback(() => setOpen(false), []);
   const anchor = useRef<HTMLSpanElement>(null);
   const list = useRef<HTMLDivElement>(null);
   // Opening focuses the first item, and Escape (Popover) closes and gives the focus back to the gear.
   // VI: Mở thì focus mục đầu, còn Escape (Popover) đóng menu và trả focus về nút bánh răng.
   useEffect(() => {
      if (open) list.current?.querySelector<HTMLElement>('[role=menuitem]:not(:disabled)')?.focus();
   }, [open]);
   const outside = <ExternalLink className="size-3!" />;
   return (
      <span ref={anchor} data-gear className="relative" onKeyDown={menuKeys(list)}>
         <IconButton
            label={say({ vi: 'Menu cài đặt', en: 'Settings menu' })}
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
            className="right-0 bottom-9 max-h-[calc(100vh-4rem)] w-60 overflow-y-auto"
         >
            <div ref={list} role="menu" aria-label={say({ vi: 'Menu cài đặt', en: 'Settings menu' })} data-gear-menu>
               <MenuItem role="menuitem" onClick={pick(() => api.app.openPage('account'))} hint={outside}>
                  <UserRound />
                  {say({ vi: 'Tài khoản Flowie', en: 'Flowie account' })}
               </MenuItem>
               <MenuItem role="menuitem" onClick={pick(() => openSettings())}>
                  <Settings />
                  {say({ vi: 'Cài đặt', en: 'Settings' })}
               </MenuItem>
               {!!oldDesks().length && (
                  <MenuItem role="menuitem" onClick={pick(() => useUpgrade.setState({ open: true }))}>
                     <Info />
                     {say({ vi: 'Bàn cũ của tôi ở đâu?', en: 'Where are my old desks?' })}
                  </MenuItem>
               )}
               {chatting && (
                  <MenuItem role="menuitem" onClick={pick(leaveChat)}>
                     <LogOut />
                     <span className="min-w-0 truncate">{say({ vi: 'Đăng xuất Chat', en: 'Sign out of Chat' })}{account && ` (${account})`}</span>
                  </MenuItem>
               )}
               <hr className="my-1 border-border" />
               <MenuItem role="menuitem" onClick={pick(() => useApp.setState({ shortcuts: true }))}>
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
               {/* The same state as the top bar: a downloaded version restarts into it, a download shows how far,
                   and a copy run from source cannot check.
                   VI: Cùng trạng thái với thanh trên: bản đã tải thì khởi động lại vào nó, đang tải thì hiện tới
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
      </span>
   );
}

// The keyboard shortcuts of AI Workspace and its chats, from the gear menu or the palette.
// VI: Phím tắt của AI Workspace và các chat của nó, mở từ menu bánh răng hoặc bảng lệnh.
export function Shortcuts() {
   const say = useSay();
   const open = useApp((state) => !!state.shortcuts);
   const onClose = () => useApp.setState({ shortcuts: false });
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
         ],
      ],
      [
         { vi: 'Các ô', en: 'Tiles' },
         [
            ['/', { vi: 'Đổi nội dung ô đang chọn', en: 'Change what the tile in front shows' }],
            [MAC ? '⌥ ⌘ G R N T A C B O' : 'Ctrl Alt G R N T A C B O', { vi: 'Mở Git, Diff, agent, terminal, Processes, Checks, trình duyệt, file', en: 'Open Git, Diff, an agent, a terminal, Processes, Checks, a browser, a file' }],
            [MAC ? '⌥ ⌘ S' : 'Ctrl Alt S', { vi: 'Cất ô vào khay, chương trình vẫn chạy', en: 'Put the tile on the shelf, still running' }],
            [MAC ? '⌥ ⌘ P' : 'Ctrl Alt P', { vi: 'Thu agent hoặc terminal vào góc, hoặc trả về chỗ cũ', en: 'Shrink the agent or terminal into the corner, or put it back' }],
            [`${TURN_KEYS.back} · ${TURN_KEYS.ahead}`, { vi: 'Trong ô file: lùi, tới file vừa xem', en: 'In a file tile: back and forward through its files' }],
            ['Ctrl Shift O', { vi: 'Toàn cảnh các bàn', en: 'All desks at a glance' }],
            [MAC ? '⌥ ↑↓' : 'Alt ↑↓', { vi: 'Trong chat: tới tin trước, tin sau của bạn', en: 'In a chat: your message before, the one after' }],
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
         { vi: 'Dự án', en: 'Projects' },
         [
            ['Ctrl N', { vi: 'Chat mới, chọn dự án', en: 'New chat, in which project' }],
            ['Ctrl Enter', { vi: 'Tạo (trong hộp thoại)', en: 'Create (in the dialog)' }],
         ],
      ],
      [
         { vi: 'Chat', en: 'Chat' },
         [
            ['Enter', { vi: 'Gửi tin', en: 'Send' }],
            ['Ctrl Enter', { vi: 'Gửi vào lượt đang chạy (Claude Code, Codex)', en: 'Send into the running turn (Claude Code, Codex)' }],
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

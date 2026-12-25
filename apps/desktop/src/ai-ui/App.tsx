// The AI Workspace shell, as Orca's AppWorkspaceShell: the sidebar on the grey frame, the work on a
// rounded hairline card, the right sidebar, and the status bar; Settings and the landing take the card
// when chosen.
// VI: Khung AI Workspace, như AppWorkspaceShell của Orca: sidebar trên khung xám, phần làm việc trên một
// VI: thẻ bo góc viền mảnh, cột phải, và thanh trạng thái; Settings và màn mở đầu chiếm thẻ khi được chọn.
import {
   Files,
   FileSearch,
   FolderPlus,
   GitBranch,
   History,
   ListChecks,
   PanelRight,
   RefreshCw,
   Activity,
   X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DESK, type RemoveCheck } from '../ai/types';
import { ActivityPage, openNextWaiting } from './Activity';
import { answerFront, ReplyCard } from './ReplyCard';
import { api } from './api';
import { CreateWorktree } from './CreateWorktree';
import { MAC, shortcutOf, type Shortcut } from './keys';
import { BrowserStage } from './BrowserView';
import { Palette } from './Palette';
import { SearchPanel } from './SearchPanel';
import { Checks, Explorer, SourceControl } from './RightPanels';
import { SessionHistory } from './SessionHistory';
import { MobileDialog } from './MobileDialog';
import { AutomationsPage } from './AutomationsPage';
import { BotPage } from './BotPage';
import { NewBotFlow } from './NewBot';
import { NewRoom } from './NewRoom';
import { RoomPage } from './RoomPage';
import { SettingsPage } from './SettingsPage';
import { UsageBar, type Room } from './UsageBar';
import { useBots } from './bot-store';
import { editsIn, settleEdits, UnsavedChanges } from './edits';
import { Sidebar } from './Sidebar';
import {
   AGENT_NAMES,
   checkMerged,
   findInTab,
   forgetWorktree,
   newTab,
   refresh,
   reopenTab,
   searchInFiles,
   selectWorktree,
   showProblem,
   openActivity,
   toggleRight,
   toggleSidebar,
   useApp,
   useSay,
   worktreeById,
   useUsableAgents,
} from './store';
import { AgentLogo, Button, cn, Dialog, IconButton, MenuItem, MenuLabel, StatusGlyph } from './ui';
import { Workbench } from './Workbench';
import { Rail, TitleBar } from './Chrome';
import { openByKey } from './Blocks';
import { moveFocus, shelveFront, toggleDeveloper, toggleOverview } from './developer';
import { Overview } from './Desks';
import { DevBar } from './DevBar';
import { MobilePage } from './MobilePage';
import { ChatFeeds } from './chat/ChatFeeds';

// The window's width, for the layouts that depend on it. VI: Bề rộng cửa sổ, cho các bố cục phụ thuộc vào nó.
function useWindowWidth() {
   const [width, setWidth] = useState(innerWidth);
   useEffect(() => {
      const resized = () => setWidth(innerWidth);
      addEventListener('resize', resized);
      return () => removeEventListener('resize', resized);
   }, []);
   return width;
}

// Under SLIM (a phone's remote desktop, a window at the side) the middle takes the whole width: the sidebar, the right
// sidebar and a bot's column are drawers over it, one at a time, and the sidebar closes once something is picked.
// Back above it, what was open before opens again. Above it, the right sidebar floats while less than MIDDLE is left
// (`rightFloats`): it closes when that starts, so it covers the chat only once asked for, and opens again when it fits.
// VI: Dưới SLIM (remote desktop từ điện thoại, cửa sổ nép một bên) vùng giữa chiếm trọn bề rộng: sidebar, sidebar phải và
// VI: cột của bot là ngăn kéo nổi trên nó, mỗi lúc một cái, và sidebar đóng khi đã chọn xong. Rộng lại thì những gì từng mở
// VI: được mở lại. Trên mức đó, sidebar phải nổi lên khi vùng giữa còn dưới MIDDLE (`rightFloats`): lúc bắt đầu nổi nó
// VI: đóng lại, nên chỉ che chat khi được yêu cầu, và mở lại khi đủ chỗ.
const SLIM = 760;
const MIDDLE = 420;
function useDrawers(slim: boolean, rightFloats: boolean) {
   const open = useApp(useShallow(({ sidebarOpen, rightOpen, botHomeOpen }) => ({ sidebarOpen, rightOpen, botHomeOpen })));
   const picked = useApp((state) => `${state.view} ${state.activeWorktreeId} ${state.botId} ${state.botChatId}`);
   const wide = useRef(open);
   const last = useRef({ slim: false, open, picked });
   useLayoutEffect(() => {
      const before = last.current;
      last.current = { slim, open, picked };
      if (!slim) {
         if (before.slim) useApp.setState(wide.current);
         else wide.current = open;
         return;
      }
      // With nothing chosen yet the sidebar is what to look at. VI: Chưa chọn gì thì sidebar là thứ cần xem.
      if (!before.slim) {
         return useApp.setState(({ view, activeWorktreeId, developer }) => ({ sidebarOpen: view === 'workspace' && !activeWorktreeId && !developer, rightOpen: false, botHomeOpen: false }));
      }
      if (picked !== before.picked && open.sidebarOpen && before.open.sidebarOpen) return useApp.setState({ sidebarOpen: false });
      // The one just opened stays. VI: Cái vừa mở thì ở lại.
      const opened = (['sidebarOpen', 'rightOpen', 'botHomeOpen'] as const).find((key) => open[key] && !before.open[key]);
      if (opened) useApp.setState({ sidebarOpen: false, rightOpen: false, botHomeOpen: false, [opened]: true });
   }, [slim, open, picked]);
   const fits = useRef(false);
   useLayoutEffect(() => {
      if (!rightFloats) {
         if (fits.current) useApp.setState({ rightOpen: true });
         fits.current = false;
      } else if (!slim && useApp.getState().rightOpen) {
         fits.current = true;
         useApp.setState({ rightOpen: false });
      }
   }, [slim, rightFloats]);
}

const SHORTCUTS: Record<Shortcut, () => void> = {
   palette: () => useApp.setState((state) => ({ palette: !state.palette })),
   find: findInTab,
   search: () => searchInFiles(),
   reopen: reopenTab,
   waiting: openNextWaiting,
   allow: () => answerFront('allow'),
   deny: () => answerFront('deny'),
   sidebar: toggleSidebar,
   right: toggleRight,
   developer: toggleDeveloper,
   overview: toggleOverview,
   worktree: () => useApp.setState({ create: { open: true } }),
};

export function App() {
   const width = useWindowWidth();
   const developer = useApp((state) => state.developer);
   // Developer mode gives the tiles the whole width, with the same drawers. VI: Developer mode dành cả bề rộng cho các ô, với cùng các ngăn kéo.
   const slim = width < SLIM || developer;
   const sidebarOpen = useApp((state) => state.sidebarOpen);
   // The rail, the sidebar and the right sidebar are 44, 268 and 340 wide. VI: Rail, sidebar và sidebar phải rộng 44, 268 và 340.
   const rightFloats = developer || width - 44 - (sidebarOpen && !slim ? 268 : 0) - 340 < MIDDLE;
   useDrawers(slim, rightFloats);
   const leftPanel = useApp((state) => state.leftPanel);
   const rightOpen = useApp((state) => state.rightOpen);
   const view = useApp((state) => state.view);
   const active = useApp((state) => state.activeWorktreeId);
   // A new array each time would redraw for ever; useShallow compares the keys.
   // VI: Mỗi lần một mảng mới sẽ vẽ lại mãi; useShallow so sánh từng khoá.
   // A bot's terminals are drawn by the bot's page, so no workbench is mounted for "bot::<folder>".
   // VI: Terminal của bot do trang bot vẽ, nên không gắn workbench nào cho "bot::<thư mục>".
   const opened = useApp(
      useShallow((state) => Object.keys(state.layoutByWorktree).filter((id) => !id.startsWith('bot::')))
   );
   const loaded = useApp((state) => state.loaded);
   const theme = useApp((state) => state.theme);
   const dark = useApp((state) => state.dark);
   // Every change of theme, light or dark and Developer mode, read after the classes are on the page.
   // VI: Mỗi lần đổi theme, sáng/tối hay Developer mode, đọc sau khi các class đã nằm trên trang.
   const shell = useRef<HTMLDivElement>(null);
   useEffect(() => api.app.captionColour(getComputedStyle(shell.current!).color), [developer, dark, theme]);
   const update = useApp((state) => state.update);
   const listings = useApp((state) => state.listings);

   useEffect(() => {
      const keys = (event: KeyboardEvent) => {
         if (useApp.getState().developer && !document.querySelector('[role=dialog]')) {
            // The arrows with both keys go to the tile on that side, with Shift too they change places with it; "/" changes what the tile in front shows.
            // VI: Mũi tên cùng cả hai phím đi tới ô ở phía đó, thêm Shift thì đổi chỗ với nó; "/" đổi nội dung ô đang ở trước.
            const typing = event.target instanceof Element && !!event.target.closest('input, textarea, [contenteditable=true], .xterm');
            const both = event.altKey && (MAC ? event.metaKey : event.ctrlKey);
            if (both && !event.getModifierState('AltGraph') && (event.code === 'KeyS' ? (shelveFront(), true) : openByKey(event.code))) {
               event.preventDefault();
               return event.stopPropagation();
            }
            const slash = event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey;
            if ((both && event.key.startsWith('Arrow')) || slash) {
               event.preventDefault();
               event.stopPropagation();
               return slash ? useApp.setState({ palette: 'tile' }) : moveFocus(event.key, event.shiftKey);
            }
         }
         const shortcut = shortcutOf(event, event.target instanceof Element && !!event.target.closest('.xterm'));
         if (!shortcut) return;
         event.preventDefault();
         event.stopPropagation();
         if (event.repeat && /^(?:allow|deny)$/.test(shortcut)) return;
         SHORTCUTS[shortcut]();
      };
      addEventListener('keydown', keys, true);
      return () => removeEventListener('keydown', keys, true);
   }, []);

   const worktree = worktreeById(active);
   // Developer mode has a desk even with no worktree chosen. VI: Developer mode có bàn cả khi chưa chọn worktree nào.
   const showWork = view === 'workspace' && (worktree || developer);
   return (
      <div ref={shell} className={cn('flex h-full flex-col', developer && 'dev')}>
         {developer ? <DevBar /> : <TitleBar />}
         <div className="relative flex min-h-0 flex-1">
            {!developer && <Rail />}
            {/* Settings has its own column of sections, so the worktree sidebar steps aside, as in Orca. It stays mounted,
                only hidden, so what was typed in it (a search) is still there after Settings.
                VI: Settings có cột mục riêng, nên sidebar worktree tạm ẩn, như Orca. Sidebar vẫn được gắn, chỉ bị ẩn, nên
                VI: những gì đã gõ trong đó (ô tìm) vẫn còn sau khi rời Settings. */}
            {sidebarOpen && (
               <div
                  data-drawer={slim || undefined}
                  className={
                     view === 'settings' ? 'hidden' : slim ? cn('absolute inset-0 z-40 flex bg-foreground/20', !developer && 'left-11') : 'contents'
                  }
                  onClick={(event) => slim && event.target === event.currentTarget && useApp.setState({ sidebarOpen: false })}
               >
                  {developer && <Rail />}
                  {leftPanel === 'activity' ? (
                     <aside className="relative flex w-[300px] shrink-0 flex-col bg-shell-frame">
                        <ActivityPage compact />
                     </aside>
                  ) : (
                     <Sidebar />
                  )}
               </div>
            )}
            <main
               className={cn(
                  'relative flex min-w-0 flex-1',
                  !developer && 'mt-1.5 overflow-hidden rounded-t-lg border border-b-0 border-border bg-background',
                  developer && 'mx-2.5 mb-2.5',
                  developer && !showWork && 'overflow-hidden rounded-xl border border-border bg-background',
                  !developer && !(showWork && rightOpen && !rightFloats) && 'mr-1.5',
                  showWork && rightOpen && !rightFloats && 'rounded-tr-none'
               )}
            >
               {/* Every opened worktree stays mounted, so its terminals keep running and drawing.
               VI: Mọi worktree đã mở vẫn được gắn, nên terminal của nó vẫn chạy và vẫn vẽ. */}
               {opened.map((id) => (
                  <Workbench key={id} worktreeId={id} visible={!!showWork && id === (worktree?.id ?? DESK)} />
               ))}
               {view === 'settings' && <SettingsPage />}
               {view === 'activity' && <ActivityPage />}
               {view === 'mobile' && <MobilePage />}
               {view === 'bot' && <BotPage />}
               {view === 'room' && <RoomPage />}
               {view === 'automations' && <AutomationsPage />}
               {!showWork && view === 'workspace' && loaded && <Landing empty={!listings.length} />}
            </main>
            {showWork && worktree && rightOpen && <RightSidebar worktreeId={worktree.id} floating={rightFloats} />}
         </div>
         {(!developer || update.ready || update.available) && <StatusBar />}
         <CreateWorktree />
         <BrowserStage />
         <Overview />
         <Palette />
         <RemoveWorktree />
         <CleanUpMerged />
         <MobileDialog />
         <NewBotFlow />
         <NewRoom />
         <ChatFeeds />
         <UnsavedChanges />
         <ReplyCard />
         <Problem />
         <RestartToUpdate />
      </div>
   );
}

// No worktree chosen: Orca's landing. VI: Chưa chọn worktree: màn mở đầu của Orca.
function Landing({ empty }: { empty: boolean }) {
   const say = useSay();
   const agents = useUsableAgents();
   const add = () => void api.repos.pick().then((repo) => repo && refresh(), showProblem);
   return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
         <div className="text-[22px] font-bold tracking-[0.08em]">FLOWIE AI</div>
         <p className="m-0 text-muted-foreground">
            {empty
               ? say({ vi: 'Thêm một dự án để bắt đầu.', en: 'Add a project to get started.' })
               : say({
                    vi: 'Chọn một worktree bên trái, hoặc tạo mới.',
                    en: 'Choose a worktree on the left, or create one.',
                 })}
         </p>
         <div className="w-[380px] rounded-xl border border-border p-1.5 text-left">
            <MenuLabel>Agents</MenuLabel>
            {agents.map(({ id, installed, version }) => (
               <MenuItem
                  key={id}
                  disabled={!installed || empty}
                  onClick={() => useApp.setState({ create: { open: true } })}
                  hint={installed ? version : say({ vi: 'chưa cài', en: 'not installed' })}
               >
                  <AgentLogo agent={id} />
                  {say({ vi: `${AGENT_NAMES[id]} mới`, en: `New ${AGENT_NAMES[id]} agent` })}
               </MenuItem>
            ))}
         </div>
         <div className="flex gap-2">
            <Button
               primary
               disabled={empty}
               onClick={() => useApp.setState({ create: { open: true } })}
            >
               Create worktree
            </Button>
            <Button onClick={add}>
               <FolderPlus className="size-4" />
               Add project
            </Button>
         </div>
      </div>
   );
}

// The right sidebar's icon row, as Orca's activity bar; its panels come with later steps.
// VI: Hàng icon của cột phải, như activity bar của Orca; các phần bên trong có ở các bước sau.
function RightSidebar({ worktreeId, floating }: { worktreeId: string; floating: boolean }) {
   const say = useSay();
   const panel = useApp((state) => state.rightPanel);
   const worktree = worktreeById(worktreeId);
   const items = [
      ['files', <Files key="f" />, 'Explorer'],
      ['search', <FileSearch key="s" />, say({ vi: 'Tìm trong file', en: 'Search in files' })],
      ['scm', <GitBranch key="g" />, 'Source Control'],
      ['checks', <ListChecks key="c" />, 'Checks'],
      ['agents', <History key="h" />, 'Agents'],
   ] as const;
   return (
      <aside
         data-right-sidebar={floating ? 'floating' : 'inline'}
         className={cn(
            'mt-1.5 mr-1.5 flex w-[340px] shrink-0 flex-col rounded-tr-lg border border-b-0 border-border bg-background',
            floating ? 'absolute inset-y-0 right-0 z-30 max-w-[calc(100%-50px)] rounded-tl-lg shadow-floating' : 'border-l-0'
         )}
      >
         <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
            {items.map(([key, icon, label]) => (
               <IconButton
                  key={key}
                  label={label}
                  active={panel === key}
                  onClick={() => useApp.setState({ rightPanel: key })}
               >
                  {icon}
               </IconButton>
            ))}
            <span className="flex-1" />
            <IconButton
               label={say({ vi: 'Ẩn cột phải (Ctrl+L)', en: 'Hide right sidebar (Ctrl+L)' })}
               onClick={() => useApp.setState({ rightOpen: false })}
            >
               <PanelRight />
            </IconButton>
         </div>
         {panel === 'scm' && worktree?.branch !== undefined && (
            <SourceControl worktreeId={worktreeId} />
         )}
         {panel === 'search' && <SearchPanel worktreeId={worktreeId} />}
         {panel === 'files' && <Explorer worktreeId={worktreeId} />}
         {panel === 'checks' && <Checks worktreeId={worktreeId} />}
         {panel === 'agents' && <SessionHistory worktreeId={worktreeId} />}
      </aside>
   );
}

// The status bar, after prototype v3: plan usage on the left; on the right the sessions running (each
// terminal, and each chat that is working or waiting), which go on after the app closes, then what
// needs the person, bots' items included, as Activity counts them.
// VI: Thanh dưới, theo prototype v3: usage gói bên trái; bên phải là số phiên đang chạy (mỗi terminal, và mỗi
// VI: chat đang làm hay đang chờ), vẫn chạy sau khi đóng app, rồi số việc cần người dùng, tính cả item của bot,
// VI: đúng như Activity đếm.
function StatusBar() {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const statuses = useApp((state) => state.agentStatus);
   const terminals = useApp((state) => Object.keys(state.ptyIdByTabId).length);
   // The tabs come whole and the chat ids are worked out here, so the selector stays stable.
   // VI: Lấy nguyên danh sách tab rồi tính id chat ở đây, để selector giữ ổn định.
   const tabs = useApp((state) => state.tabsByWorktree);
   const chatTabs = new Set(
      Object.values(tabs)
         .flat()
         .filter(({ contentType }) => contentType === 'agent-session')
         .map(({ id }) => id)
   );
   const botNeeds = useBots((state) => state.bots.reduce((sum, bot) => sum + bot.needsYou, 0));
   const busyChats = Object.values(statuses).filter(
      ({ tabId, state }) => (chatTabs.has(tabId) || tabId.startsWith('bot-tab-')) && (state === 'working' || state === 'blocked')
   ).length;
   const sessions = terminals + busyChats;
   const needs =
      Object.values(statuses).filter(({ state }) => state === 'blocked' || state === 'waiting').length +
      botNeeds;
   const update = useApp((state) => state.update);
   const usage = useApp((state) => state.usage);
   const showLeft = useApp((state) => state.settings?.usage?.show);
   // What does not fit is shortened a step at a time, measured again whenever the width or what is shown changes.
   // VI: Không đủ chỗ thì rút gọn từng bước, đo lại mỗi khi độ rộng hay nội dung đổi.
   const bar = useRef<HTMLElement>(null);
   const width = useWindowWidth();
   const showing = JSON.stringify([width, usage, showLeft, update, sessions, needs, lang]);
   const [fit, setFit] = useState<{ showing: string; room: Room }>({ showing, room: 0 });
   const room = fit.showing === showing ? fit.room : 0;
   useLayoutEffect(() => {
      if (room < 2 && bar.current && bar.current.scrollWidth > bar.current.clientWidth) setFit({ showing, room: (room + 1) as Room });
   }, [showing, room]);
   return (
      <footer ref={bar} data-room={room} className="flex h-6 shrink-0 items-center gap-4 px-3.5 text-xs whitespace-nowrap text-muted-foreground *:shrink-0">
         <UsageBar room={room} />
         <span className="flex-1" />
         {/* A new Flowie downloading, then the restart that installs it; the taskbar button shows the download too.
         VI: Bản Flowie mới đang tải, rồi nút khởi động lại để cài; nút taskbar cũng hiện tiến trình tải. */}
         {update.waits !== undefined ? (
            <span className="flex h-[18px] items-center gap-1.5 rounded-full bg-foreground/10 pr-0.5 pl-2 text-foreground" data-update-waits={update.waits}>
               <RefreshCw className="size-3" />
               {say({ vi: `Cập nhật khi agent xong · còn ${update.waits}`, en: `Updates when agents finish · ${update.waits} left` })}
               <button
                  type="button"
                  aria-label={say({ vi: 'Không cập nhật lúc này', en: 'Do not update now' })}
                  title={say({ vi: 'Không cập nhật lúc này', en: 'Do not update now' })}
                  onClick={api.app.keepRunning}
                  className="grid size-4 place-items-center rounded-full hover:bg-foreground/15"
               >
                  <X className="size-3" />
               </button>
            </span>
         ) : update.ready ? (
            <button
               type="button"
               onClick={api.app.restartToUpdate}
               title={`Flowie ${update.version}`}
               className="flex h-[18px] items-center gap-1.5 rounded-full bg-primary px-2 text-primary-foreground hover:bg-primary/90"
            >
               <RefreshCw className="size-3" />
               {say({ vi: 'Khởi động lại để cập nhật', en: 'Restart to update' })}
            </button>
         ) : update.available ? (
            // Check mode found a version and waits to be asked. VI: Chế độ Check tìm thấy bản mới và chờ được yêu cầu.
            <button
               type="button"
               onClick={api.app.downloadUpdate}
               className="flex h-[18px] items-center gap-1.5 rounded-full bg-primary px-2 text-primary-foreground hover:bg-primary/90"
            >
               <RefreshCw className="size-3" />
               {say({ vi: `Tải Flowie ${update.version}`, en: `Download Flowie ${update.version}` })}
            </button>
         ) : (
            update.percent !== undefined && (
               <span className="flex items-center gap-1.5" data-update-percent={update.percent}>
                  {say({
                     vi: `Đang tải Flowie ${update.version ?? ''} · ${update.percent}%`,
                     en: `Downloading Flowie ${update.version ?? ''} · ${update.percent}%`,
                  })}
                  <span
                     role="progressbar"
                     aria-valuenow={update.percent}
                     className="h-1 w-16 overflow-hidden rounded-full bg-foreground/10"
                  >
                     <span className="block h-full bg-primary" style={{ width: `${update.percent}%` }} />
                  </span>
               </span>
            )
         )}
         <span className="flex items-center gap-1.5" data-sessions={sessions}>
            <Activity className="size-[13px]" />
            {room
               ? say({ vi: `${sessions} phiên chạy`, en: `${sessions} running` })
               : say({ vi: `${sessions} phiên chạy · vẫn chạy khi đóng app`, en: `${sessions} running · keeps running when the app closes` })}
         </span>
         {!!needs && (
            <button
               type="button"
               onClick={openActivity}
               className="flex h-[18px] items-center gap-1.5 rounded-full bg-foreground/8 px-2 text-foreground hover:bg-foreground/12"
            >
               <StatusGlyph state="blocked" />
               {say({ vi: `${needs} cần bạn`, en: `${needs} need${needs === 1 ? 's' : ''} you` })}
            </button>
         )}
      </footer>
   );
}

// Orca's delete: says what would be lost, refuses the main worktree, keeps an unmerged branch.
// VI: Cách xoá của Orca: nói rõ những gì sẽ mất, không xoá worktree chính, giữ nhánh chưa merge.
function RemoveWorktree() {
   const say = useSay();
   const removing = useApp((state) => state.removing);
   const [check, setCheck] = useState<RemoveCheck>();
   const [busy, setBusy] = useState(false);
   const worktree = worktreeById(removing);
   useEffect(() => {
      setCheck(undefined);
      if (removing) void api.worktrees.checkRemoval(removing).then(setCheck, showProblem);
   }, [removing]);
   const close = () => useApp.setState({ removing: undefined });
   const remove = async (withChildren = false) => {
      if (!removing || !check) return;
      if (!(await settleEdits(editsIn([removing, ...(withChildren ? check.children : [])])))) return;
      setBusy(true);
      try {
         // Children go first, each keeping its own unmerged branch. VI: Worktree con xoá trước, mỗi con giữ nhánh chưa merge.
         if (withChildren) {
            for (const child of check.children) {
               await api.worktrees.remove(child, false);
               forgetWorktree(child);
            }
         }
         const { branchKept } = await api.worktrees.remove(removing, check.dirtyFiles > 0);
         forgetWorktree(removing);
         await refresh();
         close();
         if (branchKept) {
            useApp.setState({
               problem: {
                  vi: `Đã xoá worktree. Nhánh ${branchKept} chưa merge nên được giữ lại.`,
                  en: `Worktree deleted. Branch ${branchKept} is not merged, so it was kept.`,
               },
            });
         }
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
      }
   };
   const lines = check
      ? [
           check.runningTerminals > 0 &&
              say({
                 vi: `${check.runningTerminals} terminal đang chạy sẽ bị dừng.`,
                 en: `${check.runningTerminals} running terminal(s) will be stopped.`,
              }),
           check.dirtyFiles > 0 &&
              say({
                 vi: `${check.dirtyFiles} file chưa commit sẽ mất.`,
                 en: `${check.dirtyFiles} uncommitted file(s) will be lost.`,
              }),
           check.unpushedCommits > 0 &&
              say({
                 vi: `${check.unpushedCommits} commit chưa push; nhánh được giữ lại.`,
                 en: `${check.unpushedCommits} commit(s) not pushed; the branch is kept.`,
              }),
           check.children.length > 0 &&
              say({
                 vi: `Có ${check.children.length} worktree con.`,
                 en: `It has ${check.children.length} child worktree(s).`,
              }),
           check.locked && say({ vi: 'Worktree đang bị khoá.', en: 'The worktree is locked.' }),
        ].filter(Boolean)
      : [];
   return (
      <Dialog open={!!removing} onClose={close} width="w-[460px]">
         <h2 className="m-0 text-lg font-semibold">
            {say({ vi: 'Xoá worktree?', en: 'Delete worktree?' })}
         </h2>
         <p className="m-0 font-mono text-xs break-all text-muted-foreground">{worktree?.path}</p>
         {!check && (
            <p className="m-0 text-muted-foreground">
               {say({ vi: 'Đang kiểm tra…', en: 'Checking…' })}
            </p>
         )}
         {lines.map((line) => (
            <p key={line as string} className="m-0">
               {line}
            </p>
         ))}
         <div className="flex justify-end gap-2">
            <Button onClick={close}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            {!!check?.children.length && (
               <Button
                  disabled={busy || check.locked || check.isMainWorktree}
                  onClick={() => void remove()}
               >
                  {say({ vi: 'Chỉ xoá worktree này', en: 'Only this worktree' })}
               </Button>
            )}
            <Button
               primary
               disabled={!check || busy || check.locked || check.isMainWorktree}
               onClick={() => void remove(!!check?.children.length)}
               className="bg-destructive text-background hover:bg-destructive/90"
            >
               {check?.children.length
                  ? say({
                       vi: `Xoá worktree này và ${check.children.length} worktree con`,
                       en: `Delete this and ${check.children.length} child worktree(s)`,
                    })
                  : say({ vi: 'Xoá', en: 'Delete' })}
            </Button>
         </div>
      </Dialog>
   );
}

// "Clean up merged worktrees": lists what will go before anything does. Each worktree is checked again as it
// is removed, so one that changed meanwhile is kept and named; remote branches are never touched.
// VI: "Dọn các worktree đã merge": liệt kê những gì sẽ bị xoá trước khi xoá. Mỗi worktree được kiểm tra lại khi xoá,
// VI: nên cái nào vừa thay đổi thì được giữ và nêu tên; nhánh trên remote không bao giờ bị đụng tới.
function CleanUpMerged() {
   const say = useSay();
   const repoId = useApp((state) => state.cleaning);
   const merged = useApp((state) => state.merged);
   const listing = useApp((state) => state.listings.find(({ repo }) => repo.id === repoId));
   const step = useApp((state) => state.cleanStep);
   const [busy, setBusy] = useState(false);
   const [stopping, setStopping] = useState(false);
   const chosen = (listing?.worktrees ?? []).filter(({ id }) => merged.includes(id));
   const close = () => useApp.setState({ cleaning: undefined });
   // While it runs, Cancel and Escape stop it; the dialog closes once it has. VI: Khi đang chạy, Huỷ và Escape dừng nó; hộp thoại đóng khi đã dừng.
   const cancel = () => {
      if (!busy) return close();
      setStopping(true);
      void api.worktrees.stopPruning().catch(showProblem);
   };
   const clean = async () => {
      if (!(await settleEdits(editsIn(chosen.map(({ id }) => id))))) return;
      setBusy(true);
      setStopping(false);
      useApp.setState({ cleanStep: undefined });
      try {
         const { failed, kept } = await api.worktrees.pruneMerged(chosen.map(({ id }) => id));
         const left = new Set([...kept, ...failed.map(({ id }) => id)]);
         for (const { id } of chosen) if (!left.has(id)) forgetWorktree(id);
         await refresh();
         await checkMerged();
         close();
         if (failed.length) {
            const name = (id: string) => worktreeById(id)?.name ?? id;
            useApp.setState({
               problem: {
                  vi: failed.map(({ id, error }) => `${name(id)}: ${error.vi ?? error.detail}`).join('; '),
                  en: failed.map(({ id, error }) => `${name(id)}: ${error.en ?? error.detail}`).join('; '),
               },
            });
         }
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
      }
   };
   return (
      <Dialog open={!!repoId} onClose={cancel} width="w-[460px]">
         <h2 className="m-0 text-lg font-semibold">
            {say({ vi: 'Dọn các worktree đã merge?', en: 'Clean up merged worktrees?' })}
         </h2>
         <p className="m-0 text-muted-foreground">
            {say({
               vi: 'Các worktree này đã merge vào nhánh chính, không có gì chưa commit hay chưa push, và chỉ có file build tạo lại được (như node_modules, dist). Thư mục và nhánh local của chúng sẽ bị xoá; nhánh trên remote được giữ.',
               en: 'These worktrees are merged into the default branch with nothing uncommitted or unpushed, and only rebuildable output (such as node_modules, dist) besides. Their folders and local branches will be deleted; remote branches are kept.',
            })}
         </p>
         <ul data-clean-list className="m-0 flex max-h-64 flex-col gap-1 overflow-auto p-0">
            {chosen.map((one) => (
               <li key={one.id} className="list-none">
                  <span className="text-sm">{one.displayName || one.name}</span>
                  <span className="ml-2 font-mono text-2xs text-muted-foreground">{one.branch}</span>
               </li>
            ))}
         </ul>
         <div className="flex justify-end gap-2">
            {busy && (
               <span role="status" data-clean-step className="mr-auto self-center text-sm text-muted-foreground">
                  {stopping
                     ? say({ vi: 'Đang dừng…', en: 'Stopping…' })
                     : step &&
                       (step.deleting
                          ? say({ vi: `Đang xoá ${step.at}/${step.of}…`, en: `Deleting ${step.at}/${step.of}…` })
                          : say({ vi: `Đang kiểm tra ${step.at}/${step.of}…`, en: `Checking ${step.at}/${step.of}…` }))}
               </span>
            )}
            <Button disabled={stopping && busy} onClick={cancel}>
               {say({ vi: 'Huỷ', en: 'Cancel' })}
            </Button>
            <Button
               primary
               disabled={busy || !chosen.length}
               onClick={() => void clean()}
               className="bg-destructive text-background hover:bg-destructive/90"
            >
               {busy
                  ? say({ vi: 'Đang dọn…', en: 'Cleaning up…' })
                  : say({ vi: `Xoá ${chosen.length} worktree`, en: `Delete ${chosen.length} worktree(s)` })}
            </Button>
         </div>
      </Dialog>
   );
}

// "Flowie x.y.z is ready. Restart to update?", asked here instead of a system dialog while AI Workspace is shown.
// VI: "Flowie x.y.z đã sẵn sàng. Khởi động lại để cập nhật?", hỏi ở đây thay cho hộp thoại hệ thống khi AI Workspace đang hiện.
function RestartToUpdate() {
   const say = useSay();
   const notice = useApp((state) => state.askRestart);
   const close = () => useApp.setState({ askRestart: undefined });
   const answer = (then: () => void) => () => {
      close();
      then();
   };
   const agents = notice?.running?.agents ?? 0;
   return (
      <Dialog open={!!notice} onClose={close} width="w-[460px]">
         {notice && (
            <>
               <h2 className="m-0 text-lg font-semibold">{say(notice.title)}</h2>
               {notice.detail && <p className="m-0 text-muted-foreground">{say(notice.detail)}</p>}
               {agents > 0 && (
                  <Button primary onClick={answer(api.app.updateWhenIdle)}>
                     {say({ vi: 'Cập nhật khi agent xong', en: 'Update when agents finish' })}
                  </Button>
               )}
               <div className={cn('flex gap-2', agents ? '*:flex-1' : 'justify-end')}>
                  <Button onClick={close}>{say({ vi: 'Để sau', en: 'Later' })}</Button>
                  {notice.running ? (
                     <Button primary={!agents} onClick={answer(api.app.updateNow)}>
                        {say({ vi: 'Dừng hết và cập nhật ngay', en: 'Stop all and update now' })}
                     </Button>
                  ) : (
                     <Button primary onClick={answer(api.app.restartToUpdate)}>
                        {say({ vi: 'Khởi động lại', en: 'Restart' })}
                     </Button>
                  )}
               </div>
            </>
         )}
      </Dialog>
   );
}

function Problem() {
   const say = useSay();
   const problem = useApp((state) => state.problem);
   if (!problem) return null;
   return (
      <div className="fixed right-4 bottom-8 z-50 flex max-w-[420px] items-start gap-3 rounded-lg border border-border bg-popover px-4 py-3 shadow-floating">
         <span className="flex-1 whitespace-pre-wrap">
            {(problem.vi && say({ vi: problem.vi, en: problem.en ?? '' })) || problem.detail}
         </span>
         <IconButton
            label={say({ vi: 'Đóng', en: 'Close' })}
            onClick={() => useApp.setState({ problem: undefined })}
         >
            <X />
         </IconButton>
      </div>
   );
}

// Used by the Flowie page's "show this worktree". VI: Dùng khi trang Flowie yêu cầu hiện một worktree.
export const openWorktree = (id: string) => {
   selectWorktree(id);
   const tabs = useApp.getState().tabsByWorktree[id];
   if (!tabs?.length) void newTab(id).catch(showProblem);
};

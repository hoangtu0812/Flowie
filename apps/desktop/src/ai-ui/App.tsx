// The AI Workspace shell: the top bar with the desks, or the Dock at the foot in its place, the list on the left, the tiles of the desk in
// sight, and the right column; Settings and the other pages take the place of the tiles on a card.
// VI: Khung AI Workspace: thanh trên cùng có các bàn, hoặc thanh Dock ở đáy thay cho nó, danh sách bên trái, các ô của bàn đang xem, và cột
// VI: phải; Settings và các trang khác chiếm chỗ của các ô, trên một thẻ.
import {
   Files,
   FileSearch,
   GitBranch,
   GitMerge,
   History,
   ListChecks,
   PanelRight,
   Pin,
   SquareTerminal,
   TriangleAlert,
   X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { DESK, type RemoveCheck } from '../ai/types';
import { ActivityPage, openNextWaiting } from './Activity';
import { answerFront, ReplyCard } from './ReplyCard';
import { api } from './api';
import { CreateWorktree } from './CreateWorktree';
import { GiveTask } from './GiveTask';
import { StartWorker } from './StartWorker';
import { MAC, shortcutOf, type Shortcut } from './keys';
import { BrowserStage } from './BrowserView';
import { ThemePicker } from './ThemePicker';
import { Palette } from './Palette';
import { SearchPanel } from './SearchPanel';
import { Checks, Explorer, HoldColumn, SourceControl } from './RightPanels';
import { SessionHistory } from './SessionHistory';
import { MobileDialog } from './MobileDialog';
import { AutomationsPage } from './AutomationsPage';
import { NewPeopleChat } from './PeopleList';
import { toggleFind } from './people';
import { PeoplePage } from './PeoplePage';
import { SettingsPage } from './SettingsPage';
import { editsIn, settleEdits, UnsavedChanges } from './edits';
import { SwitchBranch } from './SwitchBranch';
import { LinkProject } from './LinkProject';
import { PrepareProject, startPrepared } from './Prepare';
import { Shortcuts } from './Chrome';
import {
   checkMerged,
   closeDrawer,
   findInTab,
   forgetWorktree,
   leftCramped,
   leftFloats,
   refresh,
   reopenTab,
   rightCramped,
   rightShows,
   searchInFiles,
   showColumn,
   newTab,
   placeOf,
   showProblem,
   SLIM,
   toggleRight,
   toggleSidebar,
   useApp,
   useSay,
   frontTab,
   lookOf,
   worktreeById,
} from './store';
import { Button, cn, Dialog, IconButton, Leave } from './ui';
import { tabsByDesk } from './desk-of';
import { Workbench } from './Workbench';
import { openByKey } from './Blocks';
import { cornerFront, moveFocus, shelveFront, toggleOverview } from './tile-actions';
import { Corner } from './Corner';
import { Overview } from './Desks';
import { DeskList, PinButton } from './DeskList';
import { Dock } from './Dock';
import { TopBar, useWindowWidth } from './TopBar';
import { MobilePage } from './MobilePage';
import { askNewChat } from './NewChat';
import { ProjectDialogs } from './ProjectDialogs';
import { projectsOf } from './project-desks';
import { Upgraded } from './Upgraded';
import { move } from './motion';
import { TabIcon, tabTitle, Where } from './Tile';
import { labelOf } from './branch-label';
import { MovedNotice, MoveDialog } from './ChatMove';
import { MemoryNotice } from './SettingsMemory';
import { ShareDialog } from './ShareDialog';
import { ChatFeeds } from './chat/ChatFeeds';

// Under SLIM (a phone's remote desktop, a window at the side) the middle takes the whole width: the list and the right column are
// drawers over it, one at a time. Back above it, what was open before opens again. A left drawer closes once something is
// picked, also a list that is not pinned. A column closes when too little would be left for the middle beside it (`tight`), so it
// covers the middle only once asked for, and opens again when it fits.
// VI: Dưới SLIM (remote desktop từ điện thoại, cửa sổ nép một bên) vùng giữa chiếm trọn bề rộng: danh sách và cột phải là ngăn kéo nổi
// VI: trên nó, mỗi lúc một cái. Rộng lại thì những gì từng mở được mở lại. Ngăn kéo trái đóng khi đã chọn xong, kể cả danh sách
// VI: không được ghim. Một cột đóng khi vùng giữa bên cạnh nó sẽ còn quá ít chỗ (`tight`), nên chỉ che vùng giữa khi được yêu cầu, và
// VI: mở lại khi đủ chỗ.
function useDrawers(slim: boolean, floating: boolean, tight: { sidebarOpen: boolean; rightOpen: boolean }) {
   const open = useApp(useShallow(({ sidebarOpen, rightOpen }) => ({ sidebarOpen, rightOpen })));
   const picked = useApp((state) => `${state.view} ${state.activeWorktreeId}`);
   const kept = useRef(open);
   const last = useRef({ slim: false, open, picked });
   useLayoutEffect(() => {
      const before = last.current;
      last.current = { slim, open, picked };
      if (!slim && before.slim) return useApp.setState(kept.current);
      if (!slim || !before.slim) kept.current = open;
      if (slim && !before.slim) return useApp.setState({ sidebarOpen: false, rightOpen: false });
      if (floating && picked !== before.picked && open.sidebarOpen && before.open.sidebarOpen) return closeDrawer(true);
      if (!slim) return;
      // The one just opened stays. VI: Cái vừa mở thì ở lại.
      if (open.sidebarOpen && !before.open.sidebarOpen) useApp.setState({ rightOpen: false });
      else if (open.rightOpen && !before.open.rightOpen) useApp.setState({ sidebarOpen: false });
   }, [slim, floating, open, picked]);
   useRoomFor('sidebarOpen', slim, tight.sidebarOpen);
   useRoomFor('rightOpen', slim, tight.rightOpen);
}
function useRoomFor(column: 'sidebarOpen' | 'rightOpen', slim: boolean, tight: boolean) {
   const fits = useRef(false);
   useLayoutEffect(() => {
      if (!tight) {
         if (fits.current) useApp.setState({ [column]: true });
         fits.current = false;
      } else if (!slim && useApp.getState()[column]) {
         fits.current = true;
         useApp.setState({ [column]: false });
      }
   }, [column, slim, tight]);
}

const SHORTCUTS: Record<Shortcut, () => void> = {
   palette: () => useApp.setState((state) => ({ palette: !state.palette })),
   find: () => (useApp.getState().view === 'people' ? toggleFind() : findInTab()),
   search: () => searchInFiles(),
   reopen: reopenTab,
   waiting: openNextWaiting,
   allow: () => answerFront('allow'),
   deny: () => answerFront('deny'),
   sidebar: toggleSidebar,
   right: toggleRight,
   overview: toggleOverview,
   chat: askNewChat,
};

export function App() {
   const width = useWindowWidth();
   const slim = width < SLIM;
   const sidebarOpen = useApp((state) => state.sidebarOpen);
   const floating = useApp((state) => leftFloats(state, width));
   const rightPinned = useApp((state) => state.columns.right.pinned);
   const listTight = useApp((state) => state.columns.left.pinned && leftCramped(state, width));
   const rightTight = useApp((state) => rightCramped(state, width));
   const rightFloats = rightTight || !rightPinned;
   useDrawers(slim, floating, { sidebarOpen: listTight, rightOpen: rightTight });
   const rightShown = useApp(rightShows);
   const view = useApp((state) => state.view);
   const place = useApp(placeOf);
   // The desk in sight and every one with tabs. A new array each time would redraw for ever; useShallow compares the ids.
   // VI: Bàn đang xem và mọi bàn có tab. Mỗi lần một mảng mới sẽ vẽ lại mãi; useShallow so sánh từng mã.
   const opened = useApp(
      useShallow((state) => [...new Set([...Object.keys(tabsByDesk(state)), placeOf(state)])].sort())
   );
   const layout = useApp((state) => state.layout);
   const joined = layout === 'joined';
   const docked = layout === 'dock';
   const theme = useApp((state) => state.theme);
   const dark = useApp((state) => state.dark);
   // Every change of theme, light or dark, read after the classes are on the page.
   // VI: Mỗi lần đổi theme, sáng/tối, đọc sau khi các class đã nằm trên trang.
   const shell = useRef<HTMLDivElement>(null);
   useEffect(() => api.app.caption(getComputedStyle(shell.current!).color, docked), [dark, theme, docked]);
   // The bar that takes over comes from its own edge, and a page rises from the Dock. VI: Thanh vừa thay chỗ đi vào từ phía mép của nó, và trang thì mọc lên từ thanh Dock.
   const page = useRef<HTMLElement>(null);
   const before = useRef({ docked, view });
   useLayoutEffect(() => {
      const old = before.current;
      before.current = { docked, view };
      if (old.docked !== docked) move(shell.current!.querySelector(docked ? '[data-dock]' : '[data-title-bar]'), [{ opacity: 0.3, transform: `translateY(${docked ? 58 : -50}px)` }, { opacity: 1, transform: 'none' }], 520);
      else if (docked && view !== 'workspace' && old.view !== view) move(page.current, [{ opacity: 0.4, transform: 'translateY(26px) scale(0.965)', transformOrigin: '0 100%' }, { opacity: 1, transform: 'none', transformOrigin: '0 100%' }], 420);
   }, [docked, view]);

   useEffect(() => {
      const keys = (event: KeyboardEvent) => {
         if (!document.querySelector('[role=dialog]')) {
            // The arrows with both keys go to the tile on that side, with Shift too they change places with it; "/" changes what the tile in front shows.
            // VI: Mũi tên cùng cả hai phím đi tới ô ở phía đó, thêm Shift thì đổi chỗ với nó; "/" đổi nội dung ô đang ở trước.
            const typing = event.target instanceof Element && !!event.target.closest('input, textarea, [contenteditable=true], .xterm');
            const both = event.altKey && (MAC ? event.metaKey : event.ctrlKey);
            if (both && !event.getModifierState('AltGraph') && (event.code === 'KeyS' ? (shelveFront(), true) : event.code === 'KeyP' ? (cornerFront(), true) : openByKey(event.code))) {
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

   // Agents that waited for their worktree open as it becomes ready. VI: Agent đã chờ worktree thì mở khi nó sẵn sàng.
   const listings = useApp((state) => state.listings);
   useEffect(startPrepared, [listings]);

   const showWork = view === 'workspace';
   const loose = !joined && !docked;
   const look = useApp(lookOf);
   const looking = useApp((state) => !!labelOf(state.listings, look) || !!worktreeById(look));
   const listBeside = sidebarOpen && !floating && view !== 'settings';
   const right = showWork && rightShown && (looking || look === DESK);
   // The corner of the tiles that the window's own buttons lie in: none while a column stands there. VI: Góc của các ô mà nút cửa sổ nằm vào: không có khi một cột đang đứng ở đó.
   const caption = docked && (MAC ? !listBeside && 'left' : !(right && !rightFloats) && 'right');
   return (
      // What reaches past the window is cut, not scrolled to: bringing a row into sight would move the whole page, bar and all.
      // VI: Phần vượt ra ngoài cửa sổ thì bị cắt chứ không cuộn tới được: nếu không, đưa một dòng vào tầm nhìn sẽ đẩy cả trang, kể cả thanh trên.
      <div ref={shell} data-layout={joined || docked ? layout : undefined} className="room relative flex h-full flex-col overflow-clip">
         {!docked && <TopBar />}
         <div className={cn('relative flex min-h-0 flex-1', docked && 'mb-[54px] px-1.5 pt-1.5')}>
            {/* Settings has its own column of sections, so the list steps aside. It stays mounted, only hidden, so it is as it
                was after Settings. VI: Settings có cột mục riêng, nên danh sách tạm ẩn. Nó vẫn được gắn, chỉ bị ẩn, nên sau khi rời
                VI: Settings nó vẫn như cũ. */}
            {sidebarOpen && (
               <div
                  data-drawer={floating || undefined}
                  className={view === 'settings' ? 'hidden' : floating ? cn('absolute inset-0 z-40 flex bg-foreground/20', docked ? 'px-1.5 pt-1.5' : '-top-px') : 'contents'}
                  // The press leaves the keys in the list, which gives them back as it closes. VI: Cú nhấn để bàn phím ở lại danh sách, danh sách trả lại khi đóng.
                  onMouseDown={(event) => event.target === event.currentTarget && event.preventDefault()}
                  onClick={(event) => floating && event.target === event.currentTarget && useApp.setState({ sidebarOpen: false })}
               >
                  <DeskList floating={floating} />
               </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
            <main
               ref={page}
               data-caption={caption || undefined}
               className={cn(
                  'relative flex min-h-0 min-w-0 flex-1',
                  !joined && !docked && ['mr-2.5 mb-2.5', !listBeside && 'ml-2.5'],
                  !showWork && !(view === 'people' && loose) && ['surface overflow-hidden', !joined && 'rounded-xl border border-border']
               )}
            >
               {/* Every desk with tabs stays mounted, so its terminals keep running and drawing.
               VI: Mọi bàn có tab vẫn được gắn, nên terminal ở đó vẫn chạy và vẫn vẽ. */}
               {opened.map((id) => (
                  <Workbench key={id} worktreeId={id} desk={showWork ? place : undefined} />
               ))}
               <Corner />
               {docked && !showWork && <div data-drag className="absolute inset-x-0 top-0 h-10" />}
               <div className={docked && !showWork ? 'absolute inset-x-0 top-10 bottom-0 flex' : 'contents'}>
                  {view === 'settings' && <SettingsPage />}
                  {view === 'activity' && <ActivityPage />}
                  {view === 'mobile' && <MobilePage />}
                  {view === 'automations' && <AutomationsPage />}
                  {view === 'people' && <PeoplePage beside={listBeside} apart={loose} />}
               </div>
            </main>
            <ReplyCard under={!showWork} docked={docked} />
            </div>
            {right && <RightSidebar follows={look} floating={rightFloats} />}
         </div>
         {docked && <Dock />}
         <ProjectDialogs />
         <CreateWorktree />
         <StartWorker />
         <GiveTask />
         <BrowserStage />
         <Overview />
         <Palette />
         <ThemePicker />
         <RemoveWorktree />
         <SwitchBranch />
         <LinkProject />
         <PrepareProject />
         <CleanUpMerged />
         <Upgraded />
         <MobileDialog />
         <NewPeopleChat />
         <ChatFeeds />
         <MoveDialog />
         <ShareDialog />
         <MovedNotice />
         <MemoryNotice />
         <UnsavedChanges />
         <Problem />
         <Shortcuts />
         <RestartToUpdate />
      </div>
   );
}

// The right sidebar's icon row, one icon for each panel.
// VI: Hàng icon của cột phải, mỗi panel một icon.
// `follows`: the worktree of the tile in front, or the one it is kept at. While a question asked here is open the column stays with the worktree it was asked about.
// VI: `follows`: worktree của ô đang ở trước, hoặc nơi cột được ghim. Khi một câu hỏi mở từ đây còn hiện, cột ở lại với worktree mà câu hỏi đó nói tới.
function RightSidebar({ follows, floating }: { follows: string; floating: boolean }) {
   const say = useSay();
   const [asking, hold] = useReducer((open: number, more: number) => open + more, 0);
   const [worktreeId, setWorktreeId] = useState(follows);
   if (!asking && worktreeId !== follows) setWorktreeId(follows);
   const label = useApp((state) => labelOf(state.listings, worktreeId));
   const panel = useApp((state) => state.rightPanel);
   const pinned = useApp((state) => state.columns.right.pinned);
   const layout = useApp((state) => state.layout);
   const joined = layout === 'joined' && !floating;
   const docked = layout === 'dock';
   const box = useRef<HTMLElement>(null);
   useEffect(() => void move(box.current, [{ opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'none' }], 420), []);
   const worktree = worktreeById(worktreeId);
   const items = ([
      ['files', <Files key="f" />, 'Explorer'],
      ['search', <FileSearch key="s" />, say({ vi: 'Tìm trong file', en: 'Search in files' })],
      ['scm', <GitBranch key="g" />, 'Source Control'],
      ['checks', <ListChecks key="c" />, 'Checks'],
      ['agents', <History key="h" />, 'Agents'],
   ] as const).filter(([key]) => worktreeId !== DESK || key === 'agents');
   return (
      <aside
         ref={box}
         data-right-sidebar={floating ? 'floating' : 'inline'}
         className={cn(
            'flex w-[340px] shrink-0 flex-col border-border',
            joined ? 'border-l' : docked ? 'rounded-xl border' : 'mr-2.5 mb-2.5 rounded-xl border',
            floating ? cn('glass absolute z-30 max-w-[calc(100%-50px)]', docked ? 'top-1.5 right-1.5 bottom-0' : 'inset-y-0 right-0') : cn('surface', docked && 'ml-2')
         )}
      >
         <div className={cn('flex shrink-0 items-center border-b border-border px-2', docked ? 'h-[46px] gap-0.5' : 'h-9 gap-1')}>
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
            {/* In the Dock look the window's own buttons lie here, so a new terminal is asked for one line lower, and the button that hides the column is in the Dock.
                VI: Ở kiểu Dock, nút cửa sổ nằm ở đây, nên nút mở terminal mới nằm ở dòng dưới, còn nút ẩn cột nằm trong thanh Dock. */}
            {!docked && <NewTerminal worktreeId={worktreeId} />}
            {!docked && <span className="flex-1" />}
            <PinButton side="right" pinned={pinned} floating={floating} />
            {docked ? <span data-drag className="h-full flex-1" /> : (
               <IconButton
                  label={say({ vi: 'Ẩn cột phải (Ctrl+L)', en: 'Hide right sidebar (Ctrl+L)' })}
                  onClick={() => showColumn('right', false)}
               >
                  <PanelRight />
               </IconButton>
            )}
         </div>
         {worktreeId !== DESK && <ColumnWhere key={worktreeId} worktreeId={worktreeId} />}
         <HoldColumn.Provider value={hold}>
         {label?.gone && panel !== 'agents' && <p className="m-0 p-3.5 text-muted-foreground">{say({ vi: 'Worktree này không còn, nên không có file hay thay đổi để xem.', en: 'This worktree is gone, so there are no files or changes to show.' })}</p>}
         {panel === 'scm' && worktree?.branch !== undefined && (
            <SourceControl key={worktreeId} worktreeId={worktreeId} />
         )}
         {panel === 'search' && worktree && <SearchPanel worktreeId={worktreeId} />}
         {panel === 'files' && worktree && <Explorer worktreeId={worktreeId} />}
         {panel === 'checks' && worktree && <Checks key={worktreeId} worktreeId={worktreeId} />}
         {panel === 'agents' && <SessionHistory worktreeId={worktreeId} />}
         </HoldColumn.Provider>
      </aside>
   );
}

function NewTerminal({ worktreeId, className }: { worktreeId: string; className?: string }) {
   const say = useSay();
   const label = useApp((state) => labelOf(state.listings, worktreeId));
   if (!label || !worktreeById(worktreeId)) return null;
   return <IconButton label={say({ vi: `Terminal mới ở ${label.text}`, en: `New terminal on ${label.text}` })} className={className} onClick={() => void newTab(worktreeId).catch(showProblem)}><SquareTerminal /></IconButton>;
}

// Which branch the column is about and why: it follows the tile in front, or is kept here by the person. It lights up as that changes.
// VI: Cột đang nói về nhánh nào và vì sao: nó theo ô đang ở trước, hoặc được người dùng ghim ở đây. Dòng này sáng lên khi điều đó thay đổi.
function ColumnWhere({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const docked = useApp((state) => state.layout === 'dock');
   const desk = useApp(placeOf);
   const kept = useApp((state) => state.held[desk]);
   const label = useApp((state) => labelOf(state.listings, worktreeId));
   const front = useApp((state) => (kept ? undefined : frontTab(state)));
   const keep = kept ? say({ vi: 'Bỏ ghim, theo ô đang chọn', en: 'Unpin, follow the tile in front' }) : say({ vi: 'Ghim ở nhánh này', en: 'Keep this branch' });
   return (
      <div data-column-where className={cn('column-where shrink-0 border-b border-border py-1.5 pr-2 pl-3', kept ? 'bg-foreground/5' : 'bg-hot/7')}>
         <div className="flex items-center gap-1.5">
            {label?.gone ? <TriangleAlert aria-hidden className="size-[14px] shrink-0 text-destructive" /> : <GitBranch aria-hidden className="size-[14px] shrink-0 text-muted-foreground" />}
            <b data-where={worktreeId} title={label?.text} className="min-w-0 flex-1 truncate text-[13px] font-semibold">{label?.text ?? worktreeById(worktreeId)?.name}</b>
            {docked && <NewTerminal worktreeId={worktreeId} className="size-6" />}
            <IconButton label={keep} active={!!kept} className="size-6" onClick={() => useApp.setState(({ held }) => ({ held: { ...held, [desk]: kept ? undefined : worktreeId } }))}><Pin /></IconButton>
         </div>
         <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5">
            {kept ? say({ vi: 'Đã ghim. Đổi chat thì cột này vẫn ở đây.', en: 'Kept here when you go to another chat.' }) : front ? <><span className="shrink-0">{say({ vi: 'Theo', en: 'Follows' })}</span><TabIcon tab={front} /><span className="min-w-0 truncate">{tabTitle(front)}</span></> : say({ vi: 'Theo ô đang chọn', en: 'Follows the tile in front' })}
         </div>
      </div>
   );
}

// Deletes a worktree: says what would be lost, refuses the main worktree, keeps an unmerged branch.
// VI: Xoá một worktree: nói rõ những gì sẽ mất, không xoá worktree chính, giữ nhánh chưa merge.
function RemoveWorktree() {
   const say = useSay();
   const removing = useApp((state) => state.removing);
   const [check, setCheck] = useState<RemoveCheck>();
   const [more, setMore] = useState(false);
   const [busy, setBusy] = useState(false);
   const worktree = worktreeById(removing);
   useEffect(() => {
      setCheck(undefined);
      setMore(false);
      if (removing) void api.worktrees.checkRemoval(removing).then(setCheck, showProblem);
   }, [removing]);
   const close = () => useApp.setState({ removing: undefined });
   const remove = async (withChildren = false) => {
      if (!removing || !check) return;
      if (!(await settleEdits(editsIn([removing, ...(withChildren ? check.children : [])])))) return;
      setBusy(true);
      try {
         // An agent may have written there since the question was asked: what was not shown is not deleted. VI: Agent có thể đã ghi thêm từ lúc hỏi: thứ
         // VI: chưa được cho xem thì không xoá.
         const seen = await api.worktrees.checkRemoval(removing);
         const grown = seen.dirtyFiles > check.dirtyFiles || seen.runningTerminals > check.runningTerminals || seen.children.some((child) => !check.children.includes(child));
         setMore(grown);
         if (grown) return setCheck(seen);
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
      <Dialog open={!!removing} onClose={close} width="w-[520px]">
         <h2 className="m-0 text-lg font-semibold">
            {say({ vi: 'Xoá worktree?', en: 'Delete worktree?' })}
         </h2>
         {removing && <Where worktreeId={removing} />}
         <p className="m-0 font-mono text-xs break-all text-muted-foreground">{worktree?.path}</p>
         {!check && (
            <p className="m-0 text-muted-foreground">
               {say({ vi: 'Đang kiểm tra…', en: 'Checking…' })}
            </p>
         )}
         {more && !busy && (
            <p role="alert" className="m-0 font-medium text-destructive">
               {say({ vi: 'Chưa xoá: vừa có thêm thứ sẽ mất. Hãy xem lại.', en: 'Not deleted: there is more to lose than a moment ago. Look again.' })}
            </p>
         )}
         {lines.map((line) => (
            <p key={line as string} className="m-0">
               {line}
            </p>
         ))}
         <div className="flex flex-wrap justify-end gap-2 [&>button]:whitespace-nowrap">
            {busy && (
               <span role="status" className="mr-auto self-center text-sm text-muted-foreground">
                  {say({ vi: 'Đang xoá worktree…', en: 'Deleting the worktree…' })}
               </span>
            )}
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
               className="bg-destructive! text-background hover:bg-destructive/90!"
            >
               {busy
                  ? say({ vi: 'Đang xoá…', en: 'Deleting…' })
                  : check?.children.length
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
   const id = useApp((state) => state.cleaning);
   const merged = useApp((state) => state.merged);
   const project = useApp((state) => projectsOf(state.listings).find((one) => one.id === id));
   const tabs = useApp((state) => state.tabsByWorktree);
   const step = useApp((state) => state.cleanStep);
   const [busy, setBusy] = useState(false);
   const [stopping, setStopping] = useState(false);
   const stopped = useRef(false);
   const pulls = useApp((state) => state.pullRequests);
   const all = (project?.repos ?? []).flatMap(({ worktrees }) => worktrees).filter(({ isMainWorktree }) => !isMainWorktree);
   const chosen = all.filter(({ id }) => merged.includes(id));
   const staying = all.filter(({ id }) => !merged.includes(id));
   // Why the others stay, read one after another so that many branches do not start many gits at once.
   // VI: Vì sao các nhánh khác được giữ, đọc lần lượt từng nhánh để dự án nhiều nhánh không chạy nhiều git cùng lúc.
   const [checks, setChecks] = useState<Record<string, RemoveCheck>>({});
   const asked = project ? staying.map(({ id }) => id).join('\n') : '';
   useEffect(() => {
      let over = false;
      setChecks({});
      void (async () => {
         for (const one of asked.split('\n').filter(Boolean)) {
            if (over) return;
            const check = await api.worktrees.checkRemoval(one).catch(() => undefined);
            if (check && !over) setChecks((now) => ({ ...now, [one]: check }));
         }
      })();
      return () => void (over = true);
   }, [asked]);
   const nameOf = (one: (typeof all)[number]) => one.branch || one.displayName || one.name;
   const repoOf = (one: (typeof all)[number]) => project!.repos.length > 1 && project!.repos.find(({ repo }) => repo.id === one.repoId)?.repo.displayName;
   const chatsOf = (id: string) => (tabs[id] ?? []).filter(({ chatId }) => chatId).length;
   const mergedIn = (id: string) => {
      const pull = pulls[id]?.pr;
      return pull?.state === 'merged' && say({ vi: `Đã gộp ở #${pull.number}`, en: `Merged in #${pull.number}` });
   };
   const keptFor = (id: string) => {
      const files = checks[id]?.dirtyFiles;
      if (files) return say({ vi: `Giữ lại: còn ${files} file chưa commit`, en: `Kept: ${files} file${files === 1 ? '' : 's'} not committed` });
      if (checks[id]?.locked) return say({ vi: 'Giữ lại: worktree đang bị khoá', en: 'Kept: the worktree is locked' });
      return say({ vi: 'Giữ lại: chưa thấy là đã gộp', en: 'Kept: not seen as merged' });
   };
   const close = () => useApp.setState({ cleaning: undefined });
   // While it runs, Cancel and Escape stop it; the dialog closes once it has. VI: Khi đang chạy, Huỷ và Escape dừng nó; hộp thoại đóng khi đã dừng.
   const cancel = () => {
      if (!busy) return close();
      stopped.current = true;
      setStopping(true);
      void api.worktrees.stopPruning().catch(showProblem);
   };
   const clean = async () => {
      stopped.current = false;
      setBusy(true);
      setStopping(false);
      useApp.setState({ cleanStep: undefined });
      try {
         // Cancel while a file is being saved: that file is still saved, no other is asked about, and nothing goes.
         // VI: Huỷ trong lúc đang lưu file: file đó vẫn được lưu, không hỏi file nào nữa, và không gì bị xoá.
         const settled = await settleEdits(editsIn(chosen.map(({ id }) => id)), () => stopped.current);
         if (stopped.current) return close();
         if (!settled) return;
         const { failed, kept } = await api.worktrees.pruneMerged(chosen.map(({ id }) => id));
         const left = new Set([...kept, ...failed.map(({ id }) => id)]);
         for (const { id } of chosen) if (!left.has(id)) forgetWorktree(id);
         // Not waited for: reading it all again may fetch too. VI: Không chờ: đọc lại tất cả cũng có thể phải fetch.
         close();
         void refresh().then(checkMerged).catch(showProblem);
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
      <Dialog open={!!project} onClose={cancel} width="w-[460px]">
         <h2 className="m-0 text-lg font-semibold">
            {say({ vi: `Dọn nhánh đã gộp của ${project?.name ?? ''}`, en: `Tidy merged branches of ${project?.name ?? ''}` })}
         </h2>
         <p className="m-0 text-muted-foreground">
            {say({
               vi: 'Xoá thư mục worktree và nhánh trên máy này; nhánh trên remote được giữ. Mọi thay đổi ở đây đều đã commit, đã push và đã gộp; ngoài ra chỉ còn file build tạo lại được (như node_modules, dist). Chat vẫn còn và đọc lại được.',
               en: 'This deletes the worktree folder and the branch on this computer; the remote branch is kept. Everything there is committed, pushed and merged; besides that there is only rebuildable output (such as node_modules, dist). The chats stay and can be read.',
            })}
         </p>
         <ul data-clean-list className="m-0 flex max-h-64 flex-col gap-1 overflow-auto rounded-lg border border-border px-2.5 py-1.5">
            {[...chosen, ...staying].map((one) => {
               const goes = chosen.includes(one);
               const Mark = goes ? GitMerge : GitBranch;
               const about = goes ? [repoOf(one), mergedIn(one.id), say({ vi: `${chatsOf(one.id)} chat`, en: `${chatsOf(one.id)} chat${chatsOf(one.id) === 1 ? '' : 's'}` })] : [repoOf(one), keptFor(one.id)];
               return (
                  <li key={one.id} data-kept={!goes || undefined} className={cn('flex list-none items-center gap-2', !goes && 'text-muted-foreground')}>
                     <Mark aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                     <span className="min-w-0">
                        <span className={cn('block truncate font-mono text-[12.5px]', goes && 'font-medium')} title={nameOf(one)}>{nameOf(one)}</span>
                        <span className="block text-xs text-muted-foreground">{about.filter(Boolean).join(' · ')}</span>
                     </span>
                  </li>
               );
            })}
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
               className="bg-destructive! text-background hover:bg-destructive/90!"
            >
               {busy
                  ? say({ vi: 'Đang dọn…', en: 'Cleaning up…' })
                  : say({ vi: `Xoá ${chosen.length} nhánh`, en: `Delete ${chosen.length} branch${chosen.length === 1 ? '' : 'es'}` })}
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

// It goes by itself once there was time to read it: not under the pointer or the keys, and the time starts again when the person comes
// back from another window. Beside the app, so it stands above the dialog whose action failed.
// VI: Thông báo tự rút khi đã đủ thời gian đọc: không rút khi con trỏ hay bàn phím đang ở đó, và tính lại từ đầu khi người dùng quay về
// VI: từ cửa sổ khác. Nằm cạnh app nên đứng trên hộp thoại có thao tác vừa hỏng.
function Problem() {
   const say = useSay();
   const docked = useApp((state) => state.layout === 'dock');
   const problem = useApp((state) => state.problem);
   const words = problem && ((problem.vi && say({ vi: problem.vi, en: problem.en ?? '' })) || problem.detail);
   const [held, setHeld] = useState(false);
   useEffect(() => {
      if (!problem) return setHeld(false);
      if (held) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const away = () => clearTimeout(timer);
      const read = () => {
         away();
         timer = setTimeout(() => useApp.setState({ problem: undefined }), 3800 + 60 * (words?.length ?? 0));
      };
      if (document.hasFocus()) read();
      addEventListener('focus', read);
      addEventListener('blur', away);
      return () => {
         away();
         removeEventListener('focus', read);
         removeEventListener('blur', away);
      };
   }, [problem, held, words]);
   if (!problem) return null;
   return createPortal(
      <div data-problem role="alert" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} className={cn('pop-in glass fixed right-4 z-50 flex max-w-[420px] items-start gap-3 rounded-xl border border-border px-4 py-3 [--pop-from:14px]', docked ? 'bottom-[62px]' : 'bottom-8')}>
         <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {words}
         </span>
         <IconButton
            label={say({ vi: 'Đóng', en: 'Close' })}
            onClick={() => useApp.setState({ problem: undefined })}
         >
            <X />
         </IconButton>
         <Leave to={8} />
      </div>,
      document.body
   );
}

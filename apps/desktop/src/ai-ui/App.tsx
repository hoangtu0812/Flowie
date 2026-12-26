// The AI Workspace shell: the top bar with the desks, the list on the left, the tiles of the desk in sight, and the right
// column; Settings and the other pages take the place of the tiles on a card.
// VI: Khung AI Workspace: thanh trên cùng có các bàn, danh sách bên trái, các ô của bàn đang xem, và cột phải; Settings và các trang
// VI: khác chiếm chỗ của các ô, trên một thẻ.
import {
   Files,
   FileSearch,
   GitBranch,
   History,
   ListChecks,
   PanelRight,
   X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { RemoveCheck } from '../ai/types';
import { ActivityPage, openNextWaiting } from './Activity';
import { answerFront, ReplyCard } from './ReplyCard';
import { api } from './api';
import { useAutomations } from './automation-store';
import { CreateWorktree } from './CreateWorktree';
import { StartWorker } from './StartWorker';
import { MAC, shortcutOf, type Shortcut } from './keys';
import { BrowserStage } from './BrowserView';
import { Palette } from './Palette';
import { SearchPanel } from './SearchPanel';
import { Checks, Explorer, SourceControl } from './RightPanels';
import { SessionHistory } from './SessionHistory';
import { MobileDialog } from './MobileDialog';
import { AutomationsPage } from './AutomationsPage';
import { SettingsPage } from './SettingsPage';
import { editsIn, settleEdits, UnsavedChanges } from './edits';
import { SwitchBranch } from './SwitchBranch';
import { LinkProject } from './LinkProject';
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
   searchInFiles,
   showColumn,
   placeOf,
   showProblem,
   SLIM,
   toggleRight,
   toggleSidebar,
   useApp,
   useSay,
   worktreeById,
} from './store';
import { Button, cn, Dialog, IconButton } from './ui';
import { Workbench } from './Workbench';
import { openByKey } from './Blocks';
import { cornerFront, moveFocus, shelveFront, toggleOverview } from './tile-actions';
import { Corner } from './Corner';
import { Overview } from './Desks';
import { DeskList, PinButton } from './DeskList';
import { TopBar, useWindowWidth } from './TopBar';
import { MobilePage } from './MobilePage';
import { move } from './motion';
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
   find: findInTab,
   search: () => searchInFiles(),
   reopen: reopenTab,
   waiting: openNextWaiting,
   allow: () => answerFront('allow'),
   deny: () => answerFront('deny'),
   sidebar: toggleSidebar,
   right: toggleRight,
   overview: toggleOverview,
   worktree: () => useApp.setState({ create: { open: true } }),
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
   const rightOpen = useApp((state) => state.rightOpen);
   const view = useApp((state) => state.view);
   const place = useApp(placeOf);
   // The desk in sight and every one with tabs. A new array each time would redraw for ever; useShallow compares the ids.
   // VI: Bàn đang xem và mọi bàn có tab. Mỗi lần một mảng mới sẽ vẽ lại mãi; useShallow so sánh từng mã.
   const opened = useApp(
      useShallow((state) => [...new Set([...Object.keys(state.tabsByWorktree), placeOf(state)])].sort())
   );
   const theme = useApp((state) => state.theme);
   const dark = useApp((state) => state.dark);
   // Every change of theme, light or dark, read after the classes are on the page.
   // VI: Mỗi lần đổi theme, sáng/tối, đọc sau khi các class đã nằm trên trang.
   const shell = useRef<HTMLDivElement>(null);
   useEffect(() => api.app.captionColour(getComputedStyle(shell.current!).color), [dark, theme]);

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

   const showWork = view === 'workspace';
   const worktree = useApp(() => worktreeById(place));
   return (
      // What reaches past the window is cut, not scrolled to: bringing a row into sight would move the whole page, bar and all.
      // VI: Phần vượt ra ngoài cửa sổ thì bị cắt chứ không cuộn tới được: nếu không, đưa một dòng vào tầm nhìn sẽ đẩy cả trang, kể cả thanh trên.
      <div ref={shell} className="relative flex h-full flex-col overflow-clip bg-shell-frame">
         <TopBar />
         <BotsGone />
         <div className="relative flex min-h-0 flex-1">
            {/* Settings has its own column of sections, so the list steps aside. It stays mounted, only hidden, so it is as it
                was after Settings. VI: Settings có cột mục riêng, nên danh sách tạm ẩn. Nó vẫn được gắn, chỉ bị ẩn, nên sau khi rời
                VI: Settings nó vẫn như cũ. */}
            {sidebarOpen && (
               <div
                  data-drawer={floating || undefined}
                  className={view === 'settings' ? 'hidden' : floating ? 'absolute inset-0 -top-px z-40 flex bg-foreground/20' : 'contents'}
                  // The press leaves the keys in the list, which gives them back as it closes. VI: Cú nhấn để bàn phím ở lại danh sách, danh sách trả lại khi đóng.
                  onMouseDown={(event) => event.target === event.currentTarget && event.preventDefault()}
                  onClick={(event) => floating && event.target === event.currentTarget && useApp.setState({ sidebarOpen: false })}
               >
                  <DeskList floating={floating} />
               </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
            <main
               className={cn(
                  'relative mr-2.5 mb-2.5 flex min-h-0 min-w-0 flex-1',
                  !(sidebarOpen && !floating && view !== 'settings') && 'ml-2.5',
                  !showWork && 'overflow-hidden rounded-xl border border-border bg-background'
               )}
            >
               {/* Every desk with tabs stays mounted, so its terminals keep running and drawing.
               VI: Mọi bàn có tab vẫn được gắn, nên terminal ở đó vẫn chạy và vẫn vẽ. */}
               {opened.map((id) => (
                  <Workbench key={id} worktreeId={id} visible={showWork && id === place} />
               ))}
               <Corner />
               {view === 'settings' && <SettingsPage />}
               {view === 'activity' && <ActivityPage />}
               {view === 'mobile' && <MobilePage />}
               {view === 'automations' && <AutomationsPage />}
            </main>
            <ReplyCard under={!showWork} />
            </div>
            {showWork && worktree && rightOpen && <RightSidebar worktreeId={worktree.id} floating={rightFloats} />}
         </div>
         <CreateWorktree />
         <StartWorker />
         <BrowserStage />
         <Overview />
         <Palette />
         <RemoveWorktree />
         <SwitchBranch />
         <LinkProject />
         <CleanUpMerged />
         <MobileDialog />
         <ChatFeeds />
         <UnsavedChanges />
         <Problem />
         <Shortcuts />
         <RestartToUpdate />
      </div>
   );
}

// The right sidebar's icon row, as Orca's activity bar; its panels come with later steps.
// VI: Hàng icon của cột phải, như activity bar của Orca; các phần bên trong có ở các bước sau.
function RightSidebar({ worktreeId, floating }: { worktreeId: string; floating: boolean }) {
   const say = useSay();
   const panel = useApp((state) => state.rightPanel);
   const pinned = useApp((state) => state.columns.right.pinned);
   const box = useRef<HTMLElement>(null);
   useEffect(() => void move(box.current, [{ opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'none' }], 420), []);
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
         ref={box}
         data-right-sidebar={floating ? 'floating' : 'inline'}
         className={cn(
            'mr-2.5 mb-2.5 flex w-[340px] shrink-0 flex-col rounded-xl border border-border bg-background',
            floating && 'absolute inset-y-0 right-0 z-30 max-w-[calc(100%-50px)] shadow-floating'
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
            <PinButton side="right" pinned={pinned} floating={floating} />
            <IconButton
               label={say({ vi: 'Ẩn cột phải (Ctrl+L)', en: 'Hide right sidebar (Ctrl+L)' })}
               onClick={() => showColumn('right', false)}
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
      <Dialog open={!!removing} onClose={close} width="w-[520px]">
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
         <div className="flex flex-wrap justify-end gap-2 [&>button]:whitespace-nowrap">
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
               className="bg-destructive! text-background hover:bg-destructive/90!"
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

// Said once on a computer that had bots or group chats: they were taken out, what goes on by itself, and where the rest is.
// It stands above the tiles, not over them, so it covers no button of theirs.
// VI: Báo một lần trên máy từng có bot hay group chat: chúng đã được bỏ, điều gì tự chạy tiếp, và phần còn lại ở đâu. Nó nằm
// VI: phía trên các ô chứ không đè lên, nên không che nút nào của chúng.
const TOLD = 'flowie.bots-gone';
function BotsGone() {
   const say = useSay();
   const old = useAutomations((state) => state.old);
   const [told, setTold] = useState(() => !!localStorage.getItem(TOLD));
   const loaded = useApp((state) => state.loaded);
   if (told || !loaded || !old || !(old.bots || old.chats.length)) return null;
   const done = () => {
      localStorage.setItem(TOLD, '1');
      setTold(true);
   };
   return (
      <div role="status" data-bots-gone className="mx-2.5 mb-2.5 flex shrink-0 items-start gap-3 rounded-xl border border-border bg-background px-4 py-3">
         <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            <b className="font-semibold">{say({ vi: 'Flowie không còn bot, item của bot và group chat', en: 'Bots, their items and group chats are gone from Flowie' })}</b>
            <span>{say({ vi: 'Automation của bot tự chạy tiếp, trong trang Automations. Chat cũ mở lại được như chat thường: tìm "chat cũ" trong bảng lệnh.', en: 'Automations of your bots go on by themselves, on the Automations page. Old chats open again as ordinary chats: search for "old chats" in the command palette.' })}</span>
            <span className="text-xs break-all text-muted-foreground">{say({ vi: `File của bot vẫn ở ${old.folder}, item của chúng ở ${old.items}`, en: `The bots’ files are still in ${old.folder}, their items in ${old.items}` })}</span>
            {!!old.chats.length && (
               <Button className="h-7" onClick={() => (done(), useApp.setState({ palette: { ask: 'old-bots' } }))}>{say({ vi: 'Mở một chat cũ', en: 'Open an old chat' })}</Button>
            )}
         </div>
         <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={done}>
            <X />
         </IconButton>
      </div>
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

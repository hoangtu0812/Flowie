// The AI Workspace shell, as Orca's AppWorkspaceShell: the sidebar on the grey frame, the work on a
// rounded hairline card, the right sidebar, and the status bar; Settings and the landing take the card
// when chosen.
// VI: Khung AI Workspace, như AppWorkspaceShell của Orca: sidebar trên khung xám, phần làm việc trên một
// VI: thẻ bo góc viền mảnh, cột phải, và thanh trạng thái; Settings và màn mở đầu chiếm thẻ khi được chọn.
import {
   Files,
   FolderPlus,
   GitBranch,
   History,
   ListChecks,
   PanelLeft,
   PanelRight,
   SquareTerminal,
   X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { RemoveCheck } from '../ai/types';
import { ActivityPage } from './Activity';
import { api } from './api';
import { CreateWorktree } from './CreateWorktree';
import { Explorer, SourceControl } from './RightPanels';
import { Sidebar } from './Sidebar';
import {
   AGENT_NAMES,
   forgetWorktree,
   newTab,
   refresh,
   selectWorktree,
   showProblem,
   useApp,
   useSay,
   worktreeById,
} from './store';
import { AgentLogo, Button, cn, Dialog, IconButton, MenuItem, MenuLabel, StatusGlyph } from './ui';
import { Workbench } from './Workbench';

export function App() {
   const sidebarOpen = useApp((state) => state.sidebarOpen);
   const rightOpen = useApp((state) => state.rightOpen);
   const view = useApp((state) => state.view);
   const active = useApp((state) => state.activeWorktreeId);
   // A new array each time would redraw for ever; useShallow compares the keys.
   // VI: Mỗi lần một mảng mới sẽ vẽ lại mãi; useShallow so sánh từng khoá.
   const opened = useApp(useShallow((state) => Object.keys(state.layoutByWorktree)));
   const loaded = useApp((state) => state.loaded);
   const listings = useApp((state) => state.listings);
   const say = useSay();

   useEffect(() => {
      const keys = (event: KeyboardEvent) => {
         const mod = event.ctrlKey || event.metaKey;
         if (!mod) return;
         const key = event.key.toLowerCase();
         if (key === 'b') useApp.setState((state) => ({ sidebarOpen: !state.sidebarOpen }));
         else if (key === 'l') useApp.setState((state) => ({ rightOpen: !state.rightOpen }));
         else if (key === 'n') useApp.setState({ create: { open: true } });
         else return;
         event.preventDefault();
      };
      addEventListener('keydown', keys, true);
      return () => removeEventListener('keydown', keys, true);
   }, []);

   const worktree = worktreeById(active);
   const showWork = view === 'workspace' && worktree;
   return (
      <div className="flex h-full flex-col">
         <div className="flex min-h-0 flex-1">
            {sidebarOpen ? (
               <Sidebar />
            ) : (
               <div className="flex w-10 shrink-0 flex-col items-center pt-1.5">
                  <IconButton
                     label={say({ vi: 'Hiện sidebar (Ctrl+B)', en: 'Show sidebar (Ctrl+B)' })}
                     onClick={() => useApp.setState({ sidebarOpen: true })}
                  >
                     <PanelLeft />
                  </IconButton>
               </div>
            )}
            <main
               className={cn(
                  'relative mt-1.5 flex min-w-0 flex-1 overflow-hidden rounded-t-lg border border-b-0 border-border bg-background',
                  !(showWork && rightOpen) && 'mr-1.5',
                  showWork && rightOpen && 'rounded-tr-none'
               )}
            >
               {/* Every opened worktree stays mounted, so its terminals keep running and drawing.
               VI: Mọi worktree đã mở vẫn được gắn, nên terminal của nó vẫn chạy và vẫn vẽ. */}
               {opened.map((id) => (
                  <Workbench key={id} worktreeId={id} visible={!!showWork && id === active} />
               ))}
               {view === 'settings' && <SettingsPage />}
               {view === 'activity' && <ActivityPage />}
               {view === 'workspace' && !worktree && loaded && <Landing empty={!listings.length} />}
            </main>
            {showWork && rightOpen && <RightSidebar worktreeId={worktree.id} />}
         </div>
         <StatusBar />
         <CreateWorktree />
         <RemoveWorktree />
         <Problem />
      </div>
   );
}

// No worktree chosen: Orca's landing. VI: Chưa chọn worktree: màn mở đầu của Orca.
function Landing({ empty }: { empty: boolean }) {
   const say = useSay();
   const agents = useApp((state) => state.agents);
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

function SettingsPage() {
   const say = useSay();
   const agents = useApp((state) => state.agents);
   return (
      <div className="flex-1 overflow-auto px-8 py-6">
         <div className="flex max-w-[760px] flex-col gap-3">
            <div className="flex items-center">
               <h1 className="m-0 flex-1 text-xl font-semibold">Settings</h1>
               <IconButton
                  label={say({ vi: 'Đóng', en: 'Close' })}
                  onClick={() => useApp.setState({ view: 'workspace' })}
               >
                  <X />
               </IconButton>
            </div>
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               {say({ vi: 'Agent trên máy này', en: 'Agents on this computer' })}
            </h3>
            {agents.map(({ id, name, installed, version }) => (
               <div
                  key={id}
                  className={cn(
                     'flex items-center gap-3 rounded-lg border border-border px-4 py-3',
                     !installed && 'opacity-60'
                  )}
               >
                  <AgentLogo agent={id} className="size-[22px]" />
                  <div className="flex-1">
                     <b>{name}</b>{' '}
                     {version && (
                        <span className="font-mono text-xs text-muted-foreground">v{version}</span>
                     )}
                     <div className="text-xs text-muted-foreground">
                        {installed
                           ? say({ vi: 'Đã cài', en: 'Installed' })
                           : say({ vi: 'Chưa cài', en: 'Not installed' })}
                     </div>
                  </div>
               </div>
            ))}
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               Orchestration · Usage
            </h3>
            <p className="m-0 text-muted-foreground">
               {say({
                  vi: 'Điều phối nhiều agent (DTD-1678) và hạn mức sử dụng (DTD-1661) sẽ có ở các bước sau.',
                  en: 'Orchestration (DTD-1678) and usage limits (DTD-1661) come in later steps.',
               })}
            </p>
         </div>
      </div>
   );
}

// The right sidebar's icon row, as Orca's activity bar; its panels come with later steps.
// VI: Hàng icon của cột phải, như activity bar của Orca; các phần bên trong có ở các bước sau.
function RightSidebar({ worktreeId }: { worktreeId: string }) {
   const say = useSay();
   const [panel, setPanel] = useState<'files' | 'scm' | 'checks' | 'agents'>('scm');
   const worktree = worktreeById(worktreeId);
   const items = [
      ['files', <Files key="f" />, 'Explorer'],
      ['scm', <GitBranch key="g" />, 'Source Control'],
      ['checks', <ListChecks key="c" />, 'Checks'],
      ['agents', <History key="h" />, 'Agents'],
   ] as const;
   return (
      <aside className="mt-1.5 mr-1.5 flex w-[340px] shrink-0 flex-col rounded-tr-lg border border-b-0 border-l-0 border-border bg-background">
         <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
            {items.map(([key, icon, label]) => (
               <IconButton
                  key={key}
                  label={label}
                  active={panel === key}
                  onClick={() => setPanel(key)}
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
         {panel === 'files' && <Explorer worktreeId={worktreeId} />}
         {(panel === 'checks' || panel === 'agents') && (
            <p className="m-0 p-3.5 text-[12.5px] text-muted-foreground">
               {panel === 'checks'
                  ? say({
                       vi: 'Checks của pull request có ở bước sau.',
                       en: 'Pull request checks come in a later step.',
                    })
                  : say({
                       vi: 'Lịch sử phiên agent có ở bước chat (DTD-1674).',
                       en: 'Agent session history comes with chat (DTD-1674).',
                    })}
            </p>
         )}
      </aside>
   );
}

function StatusBar() {
   const say = useSay();
   const statuses = useApp((state) => state.agentStatus);
   const terminals = useApp((state) => Object.keys(state.ptyIdByTabId).length);
   const needs = Object.values(statuses).filter(
      ({ state }) => state === 'blocked' || state === 'waiting'
   ).length;
   return (
      <footer className="flex h-6 shrink-0 items-center gap-4 px-3.5 text-xs text-muted-foreground">
         <span className="flex items-center gap-1.5">
            <SquareTerminal className="size-[13px]" />
            {say({
               vi: `${terminals} terminal đang chạy`,
               en: `${terminals} terminal${terminals === 1 ? '' : 's'} running`,
            })}
         </span>
         <span className="flex-1" />
         {!!needs && (
            <button
               type="button"
               onClick={() => useApp.setState({ view: 'activity' })}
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
   const remove = async () => {
      if (!removing || !check) return;
      setBusy(true);
      try {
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
                 vi: `Có ${check.children.length} worktree con; chúng không bị xoá.`,
                 en: `It has ${check.children.length} child worktree(s); they are not deleted.`,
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
            <Button
               primary
               disabled={!check || busy || check.locked || check.isMainWorktree}
               onClick={() => void remove()}
               className="bg-destructive text-white hover:bg-destructive/90"
            >
               {say({ vi: 'Xoá', en: 'Delete' })}
            </Button>
         </div>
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

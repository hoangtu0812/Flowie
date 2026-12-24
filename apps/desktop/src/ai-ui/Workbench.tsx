// The tab area of a worktree, as Orca's tab groups: a split tree of groups, each with a strip of pill
// tabs (agent logo and state), a + menu and pane actions; an empty group shows a small launch card.
// VI: Vùng tab của một worktree, như nhóm tab của Orca: cây chia khung các nhóm, mỗi nhóm có dải tab dạng
// VI: viên thuốc (logo và trạng thái agent), menu + và thao tác khung; nhóm trống hiện thẻ mở nhỏ.
import {
   Columns2,
   Ellipsis,
   FileCode2,
   FileDiff,
   GitBranch,
   Plus,
   Rows2,
   SquareTerminal,
   Undo2,
   X,
   MessageSquare,
} from 'lucide-react';
import { agentsOf, type OpensIn } from '../ai/agent-settings';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { markTabRead, useInbox } from './inbox';
import { isCustom } from '../ai/custom-agent';
import type { AgentId, LayoutNode, Tab, TabGroup } from '../ai/types';
import { ChatPane } from './chat/ChatPane';
import { DiffView } from './DiffView';
import { GitView } from './GitView';
import { FileView } from './FileView';
import { FindBox } from './Find';
import { isDirty, useEdits } from './edits';
import {
   activateTab,
   AGENT_NAMES,
   closeGroup,
   closeTab,
   newTab,
   quoteInChat,
   reopenTab,
   setRatio,
   showProblem,
   splitGroup,
   useApp,
   useSay,
   renameTab,
   isGit,
   openAgent,
   openContentTab,
   opensIn,
   useUsableAgents,
   worktreeById,
} from './store';
import { cleanTitle, TerminalPane } from './TerminalPane';
import { AgentLogo, cn, IconButton, MenuItem, MenuLabel, Popover, StatusGlyph } from './ui';

const NO_TABS: Tab[] = [];

// Whether this worktree is the one shown. A tab sets `visibility: visible` on itself, which would
// override a hidden parent, so each tab is told directly.
// VI: Worktree này có đang được hiện không. Tab tự đặt `visibility: visible`, sẽ đè lên cha đang ẩn, nên
// VI: từng tab được báo trực tiếp.
const Shown = createContext(true);

export function Workbench({ worktreeId, visible }: { worktreeId: string; visible: boolean }) {
   const layout = useApp((state) => state.layoutByWorktree[worktreeId]);
   if (!layout) return null;
   return (
      <div className="absolute inset-0 flex" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <Shown.Provider value={visible}>
            <Node worktreeId={worktreeId} node={layout} path="" />
         </Shown.Provider>
      </div>
   );
}

function Node({ worktreeId, node, path }: { worktreeId: string; node: LayoutNode; path: string }) {
   const box = useRef<HTMLDivElement>(null);
   if (node.type === 'leaf') return <GroupPanel worktreeId={worktreeId} groupId={node.id} />;
   const row = node.direction === 'horizontal';
   const ratio = node.ratio ?? 0.5;
   const drag = (event: React.PointerEvent) => {
      const bounds = box.current!.getBoundingClientRect();
      const move = (moved: PointerEvent) =>
         setRatio(
            worktreeId,
            path,
            row
               ? (moved.clientX - bounds.left) / bounds.width
               : (moved.clientY - bounds.top) / bounds.height
         );
      const up = () => {
         removeEventListener('pointermove', move);
         removeEventListener('pointerup', up);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      event.preventDefault();
   };
   return (
      <div ref={box} className={cn('flex min-h-0 min-w-0 flex-1', row ? 'flex-row' : 'flex-col')}>
         <div className="flex min-h-0 min-w-0" style={{ flex: `${ratio} 1 0` }}>
            <Node worktreeId={worktreeId} node={node.first} path={`${path}0`} />
         </div>
         {/* A 1px seam, wider to the mouse. VI: Đường ranh 1px, rộng hơn với chuột. */}
         <div
            onPointerDown={drag}
            className={cn(
               'relative z-10 shrink-0 bg-border after:absolute after:content-[""]',
               row
                  ? 'w-px cursor-col-resize after:inset-y-0 after:-inset-x-[7px]'
                  : 'h-px cursor-row-resize after:inset-x-0 after:-inset-y-[7px]'
            )}
         />
         <div className="flex min-h-0 min-w-0" style={{ flex: `${1 - ratio} 1 0` }}>
            <Node worktreeId={worktreeId} node={node.second} path={`${path}1`} />
         </div>
      </div>
   );
}

function GroupPanel({ worktreeId, groupId }: { worktreeId: string; groupId: string }) {
   const say = useSay();
   const shown = useContext(Shown);
   const group = useApp((state) =>
      state.groupsByWorktree[worktreeId]?.find(({ id }) => id === groupId)
   ) as TabGroup | undefined;
   // A result is read once its tab is in view. VI: Kết quả thành đã đọc khi tab của nó được hiện.
   const inView = shown ? group?.activeTabId : undefined;
   const unseen = useInbox((inbox) =>
      inView ? inbox.results.some(({ tabId, read }) => tabId === inView && !read) : false
   );
   useEffect(() => {
      if (inView && unseen) markTabRead(inView);
   }, [inView, unseen]);
   const tabs = useApp((state) => state.tabsByWorktree[worktreeId]) ?? NO_TABS;
   const focused = useApp((state) => state.activeGroupIdByWorktree[worktreeId] === groupId);
   const groupCount = useApp((state) => state.groupsByWorktree[worktreeId]?.length ?? 1);
   const canReopen = useApp((state) => state.closedTabs.some(({ worktreeId: id }) => worktreeById(id)));
   const finding = useApp((state) => !!group?.activeTabId && state.finding?.tabId === group.activeTabId);
   const [menu, setMenu] = useState<'new' | 'pane' | null>(null);
   if (!group) return null;
   const mine = group.tabOrder
      .map((id) => tabs.find((tab) => tab.id === id))
      .filter(Boolean) as Tab[];
   const start = (agent?: AgentId, way?: OpensIn) => {
      setMenu(null);
      void (agent ? openAgent(worktreeId, { agent, groupId }, way) : newTab(worktreeId, { groupId })).catch(showProblem);
   };
   const openGit = isGit(worktreeId)
      ? () => {
           setMenu(null);
           useApp.setState((state) => ({ activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [worktreeId]: groupId } }));
           openContentTab(worktreeId, { contentType: 'git' });
        }
      : undefined;
   return (
      <section
         className="flex min-h-0 min-w-0 flex-1 flex-col"
         onPointerDown={() =>
            !focused &&
            useApp.setState((state) => ({
               activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [worktreeId]: groupId },
            }))
         }
      >
         <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border px-1.5">
            <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
               {mine.map((tab) => (
                  <TabPill
                     key={tab.id}
                     tab={tab}
                     active={group.activeTabId === tab.id}
                     soft={!focused}
                     onClick={() => activateTab(worktreeId, groupId, tab.id)}
                  />
               ))}
            </div>
            <div className="relative">
               <IconButton
                  label={say({ vi: 'Tab mới', en: 'New tab' })}
                  onClick={() => setMenu('new')}
               >
                  <Plus />
               </IconButton>
               <Popover
                  open={menu === 'new'}
                  onClose={() => setMenu(null)}
                  className="top-8 left-0 w-64"
               >
                  <NewMenu onPick={start} onGit={openGit} />
               </Popover>
            </div>
            <div className="relative ml-auto">
               <IconButton label="Pane actions" onClick={() => setMenu('pane')}>
                  <Ellipsis />
               </IconButton>
               <Popover
                  open={menu === 'pane'}
                  onClose={() => setMenu(null)}
                  className="top-8 right-0 w-64"
               >
                  <MenuItem
                     disabled={!canReopen}
                     hint="Ctrl Shift T"
                     onClick={() => {
                        setMenu(null);
                        reopenTab();
                     }}
                  >
                     <Undo2 />
                     {say({ vi: 'Mở lại tab vừa đóng', en: 'Reopen closed tab' })}
                  </MenuItem>
                  <MenuItem
                     onClick={() => {
                        setMenu(null);
                        splitGroup(worktreeId, groupId, 'horizontal');
                     }}
                  >
                     <Columns2 />
                     {say({ vi: 'Chia sang phải', en: 'Split right' })}
                  </MenuItem>
                  <MenuItem
                     onClick={() => {
                        setMenu(null);
                        splitGroup(worktreeId, groupId, 'vertical');
                     }}
                  >
                     <Rows2 />
                     {say({ vi: 'Chia xuống dưới', en: 'Split down' })}
                  </MenuItem>
                  <MenuItem
                     disabled={groupCount < 2}
                     onClick={() => {
                        setMenu(null);
                        void closeGroup(worktreeId, groupId);
                     }}
                  >
                     <X />
                     {say({ vi: 'Đóng khung', en: 'Close pane' })}
                  </MenuItem>
               </Popover>
            </div>
         </div>
         <div className="relative min-h-0 flex-1">
            {mine.map((tab) =>
               tab.contentType === 'terminal' ? (
                  <TerminalPane
                     key={tab.id}
                     tab={tab}
                     visible={shown && group.activeTabId === tab.id}
                  />
               ) : tab.contentType === 'agent-session' && tab.chatId ? (
                  <ChatPane
                     key={tab.id}
                     tab={tab}
                     visible={shown && group.activeTabId === tab.id}
                  />
               ) : tab.contentType === 'file' ? (
                  <FileView
                     key={tab.id}
                     tab={tab}
                     onQuote={(quote) => quoteInChat(worktreeId, quote)}
                     visible={shown && group.activeTabId === tab.id}
                  />
               ) : tab.contentType === 'git' ? (
                  <GitView key={tab.id} tab={tab} visible={shown && group.activeTabId === tab.id} />
               ) : (
                  <DiffView
                     key={tab.id}
                     tab={tab}
                     onQuote={(quote) => quoteInChat(worktreeId, quote)}
                     visible={shown && group.activeTabId === tab.id}
                  />
               )
            )}
            {shown && finding && <FindBox />}
            {!mine.length && <PaneLanding onPick={start} onGit={openGit} />}
         </div>
      </section>
   );
}

function TabPill({
   tab,
   active,
   soft,
   onClick,
}: {
   tab: Tab;
   active: boolean;
   soft: boolean;
   onClick: () => void;
}) {
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const named = useApp((state) => agentsOf(state.settings).nameTabs);
   const title = tab.customLabel || (named && status && cleanTitle(status.title)) || tab.label;
   const [naming, setNaming] = useState<string>();
   const unsaved = useEdits((edits) => isDirty(edits[tab.id]));
   const say = useSay();
   return (
      <div
         data-tab-kind={tab.contentType}
         onClick={onClick}
         onAuxClick={(event) => event.button === 1 && closeTab(tab)}
         className={cn(
            'group/tab flex h-[26px] max-w-[220px] min-w-[88px] shrink-0 items-center gap-1.5 rounded-md pr-1 pl-2 text-[12.5px]',
            active
               ? cn('bg-pill-active text-foreground', soft && 'opacity-80')
               : 'text-muted-foreground hover:bg-foreground/6'
         )}
      >
         {(status || tab.launchAgent) && <StatusGlyph state={status?.state ?? 'idle'} />}
         {tab.contentType === 'git' ? (
            <GitBranch className="size-[15px]" />
         ) : tab.contentType === 'diff' ? (
            <FileDiff className="size-[15px]" />
         ) : tab.contentType === 'file' ? (
            <FileCode2 className="size-[15px]" />
         ) : tab.launchAgent ? (
            <AgentLogo agent={tab.launchAgent} />
         ) : (
            <SquareTerminal className="size-[15px]" />
         )}
         {naming === undefined ? (
            <span
               className="min-w-0 flex-1 truncate"
               title={say({ vi: 'Bấm đúp để đổi tên', en: 'Double-click to rename' })}
               onDoubleClick={(event) => {
                  event.stopPropagation();
                  setNaming(title);
               }}
            >
               {title}
            </span>
         ) : (
            <input
               autoFocus
               value={naming}
               aria-label={say({ vi: 'Tên tab', en: 'Tab name' })}
               onClick={(event) => event.stopPropagation()}
               onChange={(event) => setNaming(event.target.value)}
               onBlur={() => {
                  renameTab(tab, naming);
                  setNaming(undefined);
               }}
               onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                  if (event.key === 'Escape') setNaming(undefined);
               }}
               className="min-w-0 flex-1 rounded border border-border bg-background px-1 text-[12.5px] outline-none"
            />
         )}
         {unsaved && (
            <span data-unsaved role="img" aria-label={say({ vi: 'Chưa lưu', en: 'Unsaved' })} title={say({ vi: 'Chưa lưu', en: 'Unsaved' })} className="size-2 shrink-0 rounded-full bg-foreground" />
         )}
         <button
            type="button"
            aria-label="Close tab"
            onClick={(event) => {
               event.stopPropagation();
               closeTab(tab);
            }}
            className="inline-flex size-4 items-center justify-center rounded-sm opacity-0 group-hover/tab:opacity-70 hover:bg-foreground/10"
         >
            <X className="size-3" />
         </button>
      </div>
   );
}

// Every agent opens as a native chat, as in Orca, or in a terminal when asked.
// VI: Mọi agent mở thành chat native như Orca, hoặc trong terminal khi chọn.
function NewMenu({ onPick, onGit }: { onPick: (agent?: AgentId, way?: OpensIn) => void; onGit?: () => void }) {
   const say = useSay();
   const listed = useUsableAgents();
   const defaultAgent = useApp((state) => state.settings?.defaultAgent);
   const agents = [...listed].sort(
      (a, b) => Number(b.id === defaultAgent) - Number(a.id === defaultAgent)
   );
   const chatting = agents.filter(({ installed }) => installed);
   return (
      <>
         <MenuLabel>Agents</MenuLabel>
         {agents.map(({ id, installed }) => (
            <MenuItem
               key={id}
               disabled={!installed}
               onClick={() => onPick(id)}
               hint={
                  !installed
                     ? say({ vi: 'chưa cài', en: 'not installed' })
                     : id === defaultAgent && 'Default'
               }
            >
               <AgentLogo agent={id} />
               {say({ vi: `${AGENT_NAMES[id]} mới`, en: `New ${AGENT_NAMES[id]} agent` })}
            </MenuItem>
         ))}
         {/* The other way to open each. VI: Cách mở còn lại của từng agent. */}
         {chatting.filter(({ id }) => !isCustom(id)).map(({ id }) =>
            opensIn(id) === 'chat' ? (
               <MenuItem key={`${id}-terminal`} onClick={() => onPick(id, 'terminal')}>
                  <SquareTerminal />
                  {say({ vi: `${AGENT_NAMES[id]} trong terminal`, en: `${AGENT_NAMES[id]} in a terminal` })}
               </MenuItem>
            ) : (
               <MenuItem key={`${id}-chat`} onClick={() => onPick(id, 'chat')}>
                  <MessageSquare />
                  {say({ vi: `${AGENT_NAMES[id]} trong chat`, en: `${AGENT_NAMES[id]} in a chat` })}
               </MenuItem>
            )
         )}
         <MenuLabel>{say({ vi: 'Mới', en: 'New' })}</MenuLabel>
         <MenuItem onClick={() => onPick()}>
            <SquareTerminal />
            {say({ vi: 'Terminal mới', en: 'New Terminal' })}
         </MenuItem>
         {onGit && (
            <MenuItem onClick={onGit}>
               <GitBranch />
               {say({ vi: 'Git: nhánh và commit', en: 'Git: branches and commits' })}
            </MenuItem>
         )}
      </>
   );
}

// Orca's empty pane: a centred card with the agents and a terminal. VI: Khung trống kiểu Orca.
function PaneLanding({ onPick, onGit }: { onPick: (agent?: AgentId, way?: OpensIn) => void; onGit?: () => void }) {
   return (
      <div className="absolute inset-0 flex items-center justify-center">
         <div className="w-[380px] rounded-xl border border-border p-1.5">
            <NewMenu onPick={onPick} onGit={onGit} />
         </div>
      </div>
   );
}

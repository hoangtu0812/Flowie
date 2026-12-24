// The command palette (DTD-2013), Ctrl/⌘ K or the sidebar's Search: one box to go to a worktree, a tab or a file, or to run
// a command.
// VI: Bảng lệnh (DTD-2013), Ctrl/⌘ K hoặc ô Tìm của sidebar: một ô để tới worktree, tab hay file, hoặc chạy một lệnh.
import { ArrowRight, FileCode2, FileDiff, FileSearch, FolderGit2, GitBranch, MessageSquare, PanelLeft, Plus, Settings, SquareTerminal, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { openNextWaiting } from './Activity';
import { api } from './api';
import { needsYou } from './inbox';
import { hotkey } from './keys';
import { matching } from './palette-match';
import { activateTab, AGENT_NAMES, allWorktrees, isOff, newTab, openAgent, isGit, openContentTab, opensIn, reopenTab, searchInFiles, selectWorktree, showProblem, toggleSidebar, useApp, useSay } from './store';
import { AgentLogo, cn, Dialog } from './ui';

type Entry = { id: string; name: string; more?: string; hint?: string; icon: ReactNode; run: () => void };
const MOST_FILES = 50;

export function Palette() {
   const open = useApp((state) => state.palette);
   return open ? <Opened /> : null;
}

function Opened() {
   const say = useSay();
   const [query, setQuery] = useState('');
   const [picked, setPicked] = useState(0);
   const [files, setFiles] = useState<string[]>([]);
   const list = useRef<HTMLDivElement>(null);
   const state = useApp();
   const worktreeId = state.view === 'workspace' ? state.activeWorktreeId : null;
   const before = useRef(document.activeElement as HTMLElement | null);
   useEffect(() => {
      if (worktreeId) void api.files.list(worktreeId).then(setFiles, () => {});
   }, [worktreeId]);
   const close = (back = true) => {
      useApp.setState({ palette: false });
      if (back) before.current?.focus?.({ preventScroll: true });
   };

   const places: Entry[] = useMemo(() => {
      const waits = new Set(Object.values(state.agentStatus).filter(needsYou).map((status) => status.worktreeId));
      const repoName = new Map(state.listings.map(({ repo }) => [repo.id, repo.displayName]));
      const worktrees = allWorktrees()
         .filter(({ discovered }) => !discovered)
         .map((one) => ({
            id: one.id,
            name: one.displayName || one.name,
            more: [repoName.get(one.repoId), one.branch].filter(Boolean).join(' · '),
            hint:
               one.id === state.activeWorktreeId
                  ? say({ vi: 'worktree · đang mở', en: 'worktree · current' })
                  : waits.has(one.id)
                    ? say({ vi: 'worktree · đang chờ bạn', en: 'worktree · waiting on you' })
                    : 'worktree',
            icon: <FolderGit2 />,
            run: () => selectWorktree(one.id),
         }));
      const kinds = {
         terminal: [<SquareTerminal key="t" />, say({ vi: 'tab terminal', en: 'terminal tab' })],
         'agent-session': [<MessageSquare key="c" />, say({ vi: 'tab chat', en: 'chat tab' })],
         diff: [<FileDiff key="d" />, say({ vi: 'tab diff', en: 'diff tab' })],
         git: [<GitBranch key="g" />, 'Git'],
         file: [<FileCode2 key="f" />, say({ vi: 'tab file', en: 'file tab' })],
      } as const;
      const tabs = (worktreeId ? (state.tabsByWorktree[worktreeId] ?? []) : []).map((tab) => ({
         id: tab.id,
         name: tab.customLabel ?? tab.label,
         more: tab.path,
         hint: kinds[tab.contentType][1],
         icon: tab.launchAgent ? <AgentLogo agent={tab.launchAgent} /> : kinds[tab.contentType][0],
         run: () => activateTab(worktreeId!, tab.groupId, tab.id),
      }));
      return [...worktrees, ...tabs];
   }, [state.listings, state.agentStatus, state.activeWorktreeId, state.tabsByWorktree, worktreeId, state.lang]);
   const fileEntries: Entry[] = useMemo(
      () =>
         files.map((path) => ({
            id: `file:${path}`,
            name: path.split('/').pop()!,
            more: path,
            hint: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
            icon: <FileCode2 />,
            run: () => openContentTab(worktreeId!, { contentType: 'file', path }),
         })),
      [files, worktreeId]
   );
   const commands: Entry[] = useMemo(() => {
      const agents = state.agents.filter(({ id, installed }) => installed && !isOff(state, id));
      return [
         ...(worktreeId
            ? [
                 ...agents.map(({ id }) => ({
                    id: `agent:${id}`,
                    name: say({ vi: `Agent ${AGENT_NAMES[id]} mới`, en: `New ${AGENT_NAMES[id]} agent` }),
                    hint: opensIn(id) === 'chat' ? 'chat' : 'terminal',
                    icon: <AgentLogo agent={id} />,
                    run: () => void openAgent(worktreeId, { agent: id }).catch(showProblem),
                 })),
                 { id: 'terminal', name: say({ vi: 'Terminal mới', en: 'New terminal' }), icon: <SquareTerminal />, run: () => void newTab(worktreeId).catch(showProblem) },
                 ...(isGit(worktreeId) ? [{ id: 'git', name: say({ vi: 'Git: nhánh và commit', en: 'Git: branches and commits' }), icon: <GitBranch />, run: () => openContentTab(worktreeId, { contentType: 'git' }) }] : []),
                 { id: 'search', name: say({ vi: 'Tìm trong file', en: 'Search in files' }), hint: hotkey('Ctrl Shift F'), icon: <FileSearch />, run: () => searchInFiles() },
              ]
            : []),
         { id: 'worktree', name: say({ vi: 'Tạo worktree', en: 'New worktree' }), hint: hotkey('Ctrl N'), icon: <Plus />, run: () => useApp.setState({ create: { open: true } }) },
         ...(state.closedTabs.length ? [{ id: 'reopen', name: say({ vi: 'Mở lại tab vừa đóng', en: 'Reopen closed tab' }), hint: hotkey('Ctrl Shift T'), icon: <Undo2 />, run: reopenTab }] : []),
         { id: 'waiting', name: say({ vi: 'Tới agent đang chờ bạn', en: 'Next agent waiting on you' }), hint: hotkey('Ctrl Shift A'), icon: <ArrowRight />, run: openNextWaiting },
         { id: 'sidebar', name: say({ vi: 'Ẩn/hiện sidebar', en: 'Toggle the sidebar' }), hint: hotkey('Ctrl B'), icon: <PanelLeft />, run: toggleSidebar },
         { id: 'settings', name: say({ vi: 'Cài đặt', en: 'Settings' }), icon: <Settings />, run: () => useApp.setState({ view: 'settings' }) },
      ];
   }, [state.agents, state.settings, state.closedTabs.length, worktreeId, state.lang]);

   const typed = query.trim();
   const found = [...matching(places, typed), ...(typed ? matching(fileEntries, typed, MOST_FILES) : [])];
   const runs = matching(commands, typed);
   const shown = [...found, ...runs];
   const at = Math.min(picked, shown.length - 1);
   const run = (entry?: Entry) => {
      if (!entry) {
         if (!typed || !worktreeId) return;
         close(false);
         return searchInFiles(typed);
      }
      close(false);
      entry.run();
   };
   useEffect(() => {
      list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
   }, [at, query]);

   const row = (entry: Entry, index: number) => (
      <div
         key={entry.id}
         id={`palette-${index}`}
         role="option"
         aria-selected={index === at}
         onMouseMove={() => index !== at && setPicked(index)}
         onClick={() => run(entry)}
         className={cn('flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] [&_svg]:size-[15px] [&_svg]:shrink-0', index === at && 'bg-foreground/8')}
      >
         {entry.icon}
         <span className="shrink-0 truncate">{entry.name}</span>
         <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">{entry.hint}</span>
      </div>
   );
   const label = 'px-2.5 pt-2 pb-1 text-2xs text-muted-foreground';
   return (
      <Dialog open onClose={close} width="w-[600px] max-w-[calc(100vw-24px)]" bare>
         <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="palette-list"
            aria-activedescendant={at >= 0 ? `palette-${at}` : undefined}
            value={query}
            onChange={(event) => {
               setQuery(event.target.value);
               setPicked(0);
            }}
            onKeyDown={(event) => {
               const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
               if (by && shown.length) setPicked((at + by + shown.length) % shown.length);
               else if (event.key === 'Enter' && !event.nativeEvent.isComposing) run(shown[at]);
               else if (!by) return;
               event.preventDefault();
            }}
            aria-label={say({ vi: 'Bảng lệnh', en: 'Command palette' })}
            placeholder={say({ vi: 'Tới worktree, tab, file, hoặc chạy một lệnh', en: 'Go to a worktree, tab or file, or run a command' })}
            className="h-12 w-full shrink-0 rounded-t-xl border-b border-border bg-transparent px-4 text-[14.5px] outline-none"
         />
         <div ref={list} id="palette-list" role="listbox" className="h-[min(420px,60vh)] overflow-auto p-1.5">
            {!!found.length && <div className={label}>{say({ vi: 'Đi tới', en: 'Go to' })}</div>}
            {found.map(row)}
            {!!runs.length && <div className={label}>{say({ vi: 'Lệnh', en: 'Commands' })}</div>}
            {runs.map((entry, index) => row(entry, found.length + index))}
            {!shown.length && (
               <p className="px-2.5 py-3 text-[13px] text-muted-foreground">
                  {say({ vi: 'Không có gì khớp.', en: 'Nothing matches.' })}
                  {worktreeId && say({ vi: ` Bấm Enter để tìm “${typed}” trong file.`, en: ` Enter searches “${typed}” in files.` })}
               </p>
            )}
         </div>
         <div className="flex h-8 shrink-0 items-center gap-4 border-t border-border px-4 text-xs text-muted-foreground">
            <span><kbd className="font-mono">↑↓</kbd> {say({ vi: 'chọn', en: 'choose' })}</span>
            <span><kbd className="font-mono">Enter</kbd> {say({ vi: 'mở', en: 'open' })}</span>
            <span><kbd className="font-mono">Esc</kbd> {say({ vi: 'đóng', en: 'close' })}</span>
         </div>
      </Dialog>
   );
}

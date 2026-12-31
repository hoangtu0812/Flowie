// The command palette (DTD-2013), Ctrl/⌘ K: one box to go to a worktree, a tab or a file, or to run
// a command.
// VI: Bảng lệnh (DTD-2013), Ctrl/⌘ K: một ô để tới worktree, tab hay file, hoặc chạy một lệnh.
import { ArrowRight, CalendarClock, Columns2, Copy, FileCode2, FileSearch, FileText, FolderGit2, GitBranch, History, Keyboard, Layers, MessageSquareText, MessagesSquare, Minus, Palette as PaletteIcon, PanelLeft, PanelsTopLeft, Pencil, PictureInPicture2, Plus, Rows2, Search, Settings, Smartphone, Undo2 } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DESK, type Tab, type TabContent } from '../ai/types';
import { openNextWaiting } from './Activity';
import { api } from './api';
import { blockKey, named, useBlocks, useGroups, type Block, type Choice } from './Blocks';
import { canCorner, canTogether, cornerFront, openIntoTile, openOwnDesk, shelveFront, splitTile, toggleOverview, toggleTogether } from './tile-actions';
import { needsYou } from './inbox';
import { hotkey } from './keys';
import { LAYOUTS } from './Layouts';
import { matching } from './palette-match';
import { labelOf } from './branch-label';
import { isAway, tabsByDesk } from './desk-of';
import { chatIn } from './NewChat';
import { projectsOf } from './project-desks';
import { useTabTasks } from './task-hands';
import { useTasks } from './tasks';
import { showTab } from './workers';
import { activateTab, chooseLayout, frontTab, isGit, openContentTab, openHistory, openSettings, placeOf, receiver, reopenTab, searchInFiles, selectWorktree, showProblem, toggleSidebar, useApp, useSay, workOf, worktreeById } from './store';
import { openPeople } from './people';
import { showRaw, terminalCommands, useRaw } from './commands';
import { sendCommand } from './TerminalPane';
import { CORNER, CORNER_KEYS, OWN_DESK, renameInTile, SHELVE_KEYS, TabIcon, tabTitle, TOGETHER } from './Tile';
import { cn, Dialog, Popover } from './ui';

// `note` stands beside the name. VI: `note` đứng cạnh tên.
type Entry = { id: string; name: string; note?: string; more?: string; word?: string; hint?: string; icon: ReactNode; run: () => void };
const MOST_FILES = 50;
const FEW_CHATS = 8;

export function Palette() {
   const open = useApp((state) => state.palette);
   // In the Dock look its first page is typed in the bar itself (Dock.tsx). VI: Ở kiểu Dock, trang đầu của nó gõ ngay trong thanh (Dock.tsx).
   const docked = useApp((state) => state.layout === 'dock');
   return open === true ? (docked ? null : <Opened />) : open ? <Launcher key={typeof open === 'string' ? open : open.ask} open={open} /> : null;
}

// The files of a worktree as entries to open. VI: Các file của một worktree thành mục để mở.
// Undefined until they are read. VI: Chưa đọc xong thì là undefined.
function useFiles(worktreeId: string | null): Entry[] | undefined {
   const [files, setFiles] = useState<string[]>();
   useEffect(() => {
      if (worktreeId) void api.files.list(worktreeId).then(setFiles, () => setFiles([]));
      else setFiles([]);
   }, [worktreeId]);
   return useMemo(
      () =>
         files?.map((path) => ({
            id: `file:${path}`,
            name: path.split('/').pop()!,
            more: path,
            hint: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
            icon: <FileCode2 />,
            run: () => openContentTab(worktreeId!, { contentType: 'file', path }),
         })),
      [files, worktreeId]
   );
}

// The same menu as an empty tile's (Blocks.tsx), over the tiles. Typing narrows the cards, by the name of each old
// chat too, and finds the desk's other tabs and files below them. A card that asks shows its choices in place of the menu.
// VI: Cùng menu với ô trống (Blocks.tsx), nằm trên các ô. Gõ chữ thì lọc các thẻ, cả theo tên từng chat cũ, và tìm các
// VI: tab và file khác của bàn ở bên dưới. Thẻ nào hỏi thêm thì các lựa chọn của nó hiện thay cho menu.
function Launcher({ open }: { open: 'tile' | 'block' | 'file' | { ask: string; into?: boolean } }) {
   const say = useSay();
   const from = typeof open === 'object' ? open.ask : '';
   const [step, setStep] = useState(from);
   const [query, setQuery] = useState('');
   const [picked, setPicked] = useState(0);
   const list = useRef<HTMLDivElement>(null);
   const before = useRef(document.activeElement as HTMLElement | null);
   const desk = useApp(placeOf);
   const tabs = useApp((state) => tabsByDesk(state)[desk]);
   const work = useApp(workOf);
   const blocks = useBlocks(work);
   const groups = useGroups(work);
   const files = useFiles(work === DESK ? null : work);
   const ask = blocks.find(({ id }) => id === step)?.ask;
   const typed = query.trim();
   const shownCards: (Choice & Partial<Block>)[] = open === 'file' ? [] : matching(ask ? ask.choices() : typed ? named(blocks).map((block) => ({ ...block, more: block.what })) : blocks.filter(({ card }) => card), typed);
   // What is open on another branch comes after the files of the one in front, not before those are read, and says which it is: one name can
   // stand for a file of each, and Enter would open the wrong one.
   // VI: Thứ đang mở ở nhánh khác đứng sau các file của nhánh đang xem, không hiện trước khi đọc xong các file đó, và ghi rõ nhánh nào: một tên
   // VI: có thể là file của từng nhánh, và Enter sẽ mở nhầm.
   const elsewhere = ({ worktreeId, contentType }: Tab) => worktreeId !== work && worktreeId !== DESK && contentType !== 'agent-session';
   const openTabs = (some: (tab: Tab) => boolean) => typed && !ask && open !== 'file' ? matching((tabs ?? []).filter(some).map((tab) => ({ id: tab.id, name: tab.customLabel ?? tab.label, more: tab.path, hint: elsewhere(tab) ? labelOf(useApp.getState().listings, tab.worktreeId)?.text : 'tab', icon: <TabIcon tab={tab} />, run: () => activateTab(desk, tab.id) })), typed) : [];
   const rows: Entry[] = [...openTabs((tab) => !elsewhere(tab)), ...((typed && !ask) || open === 'file' ? matching(files ?? [], typed, MOST_FILES) : []), ...(files ? openTabs(elsewhere) : [])];
   const all = [...shownCards, ...rows];
   const at = Math.min(picked, all.length - 1);
   const close = (back = true) => {
      useApp.setState({ palette: false });
      if (back) before.current?.focus?.({ preventScroll: true });
   };
   const goTo = (next: string) => {
      setStep(next);
      setQuery('');
      setPicked(0);
   };
   const run = (entry?: { id: string; run: () => void; stays?: boolean; ask?: unknown }) => {
      if (!entry) return;
      if (entry.stays) return entry.run();
      if (entry.ask) return goTo(entry.id);
      close(false);
      if (open === 'tile' || (typeof open === 'object' && open.into)) openIntoTile();
      entry.run();
   };
   useEffect(() => {
      list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
   }, [at, query]);
   const move = (key: string) => {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
         // To the nearest option of the next row, whatever grid it is in. VI: Tới lựa chọn gần nhất của hàng kế tiếp, dù nằm trong lưới nào.
         const by = key === 'ArrowDown' ? 1 : -1;
         const options = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
         const here = options[at];
         const beyond = here ? options.filter((one) => (one.offsetTop - here.offsetTop) * by > 0) : [];
         const row = Math.min(...beyond.map((one) => one.offsetTop * by));
         const [to] = beyond.filter((one) => one.offsetTop * by === row).sort((a, b) => Math.abs(a.offsetLeft - here!.offsetLeft) - Math.abs(b.offsetLeft - here!.offsetLeft));
         return to ? options.indexOf(to) : at;
      }
      // In the box these two move the caret once something is typed. VI: Khi đã gõ chữ thì hai phím này di chuyển con trỏ trong ô nhập.
      if (!typed && key === 'ArrowRight') return Math.min(all.length - 1, at + 1);
      if (!typed && key === 'ArrowLeft') return Math.max(0, at - 1);
   };
   const option = (index: number) => ({ id: `palette-${index}`, role: 'option', 'aria-selected': index === at, onMouseMove: () => index !== at && setPicked(index) });
   const hint = ask ? ask.title : open === 'file' ? say({ vi: 'Tìm file để mở…', en: 'Find a file to open…' }) : open === 'tile' ? say({ vi: 'Đổi ô đang chọn thành…', en: 'Change this tile to…' }) : say({ vi: 'Mở thêm một ô…', en: 'Open another tile…' });
   const sections = ask || typed ? [{ label: '', cards: shownCards }] : groups.map(([group, label]) => ({ label, cards: shownCards.filter((one) => one.group === group) }));
   return (
      // Escape in a question goes back to the menu it came from. VI: Escape khi đang hỏi thì về lại menu trước đó.
      <Dialog open onClose={() => (step !== from ? goTo(from) : close())} width="w-[780px] max-w-[calc(100vw-40px)] rounded-[18px]!" bare>
         <div className="flex h-[54px] shrink-0 items-center gap-3 border-b border-border px-5">
            <Search className="size-[18px] shrink-0" />
            <input
               key={step}
               autoFocus
               role="combobox"
               aria-expanded
               aria-controls="palette-list"
               aria-activedescendant={at >= 0 ? `palette-${at}` : undefined}
               aria-label={hint}
               // Not controlled, as in Find: on macOS the first letters typed as the box appears could be lost otherwise.
               // VI: Không điều khiển từ React, như ô Find: nếu không, trên macOS chữ gõ ngay lúc ô vừa hiện có thể bị mất.
               onChange={(event) => {
                  setQuery(event.target.value);
                  setPicked(0);
               }}
               onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  const to = move(event.key);
                  if (to !== undefined) setPicked(to);
                  else if (event.key === 'Enter') run(all[at]);
                  else return;
                  event.preventDefault();
               }}
               placeholder={hint}
               className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground"
            />
            <kbd className="rounded-md border border-border px-2 text-xs leading-5">Esc</kbd>
         </div>
         <div ref={list} id="palette-list" role="listbox" data-launcher className="max-h-[min(540px,72vh)] overflow-auto px-5 pt-3 pb-5">
            {sections.map(({ label, cards }) => !!cards.length && (
               <div key={label} role="group" aria-label={label || undefined} className="mb-3 grid grid-cols-1 gap-x-4 sm:grid-cols-2 md:grid-cols-3">
                  {label && <div aria-hidden className="col-span-full px-1 pb-1.5 text-[13px] font-medium text-muted-foreground">{label}</div>}
                  {cards.map((block) => {
                     const index = shownCards.indexOf(block);
                     return (
                     <div
                        key={block.id}
                        {...option(index)}
                        data-card={block.id}
                        aria-label={block.name}
                        style={{ animationDelay: `${40 + index * 18}ms` }}
                        onClick={() => run(block)}
                        className={cn('launch-card border-t px-1 pt-2.5 pb-3', index === at ? 'border-hot [&_svg]:text-hot' : 'border-border')}
                     >
                        <span className="flex items-center gap-2.5 text-sm font-medium [&_svg]:size-4 [&_svg]:shrink-0">
                           {block.icon}
                           <span className="min-w-0 truncate">{typed || ask ? block.name : block.card}</span>
                           {block.letter && <kbd className="ml-auto shrink-0 rounded-[5px] bg-foreground/8 px-1.5 font-mono text-2xs leading-[18px] font-normal text-muted-foreground">{blockKey(block.letter)}</kbd>}
                        </span>
                        <span className="mt-1 line-clamp-2 text-xs leading-[1.5] text-muted-foreground">{block.what}</span>
                     </div>
                     );
                  })}
               </div>
            ))}
            {rows.map((entry, index) => (
               <div
                  key={entry.id}
                  {...option(shownCards.length + index)}
                  onClick={() => run(entry)}
                  className={cn('flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] [&_svg]:size-[15px] [&_svg]:shrink-0', shownCards.length + index === at && 'bg-foreground/8')}
               >
                  {entry.icon}
                  <span className="shrink-0 truncate">{entry.name}</span>
                  <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">{entry.hint}</span>
               </div>
            ))}
            {!all.length && <p className="px-1 text-[13px] text-muted-foreground">{say({ vi: 'Không có gì khớp.', en: 'Nothing matches.' })}</p>}
         </div>
      </Dialog>
   );
}

// `docked`: a box in the Dock with the list over it, in place of a dialog. VI: `docked`: một ô nhập trong thanh Dock với danh sách phía trên, thay cho hộp thoại.
export function Opened({ docked }: { docked?: boolean }) {
   const say = useSay();
   const [query, setQuery] = useState('');
   const [picked, setPicked] = useState(0);
   const list = useRef<HTMLDivElement>(null);
   const state = useApp();
   // What the tile in front works on; at the shared desk there may be none. VI: Nơi ô đang ở trước làm việc; ở Bàn chung thì có thể không có.
   const work = workOf(state);
   const worktreeId = state.view === 'workspace' && work !== DESK ? work : null;
   // Where a new tab goes: the worktree, or the shared desk. VI: Nơi tab mới mở ra: worktree, hoặc Bàn chung.
   const desk = state.view === 'workspace' ? placeOf(state) : null;
   const before = useRef(document.activeElement as HTMLElement | null);
   const fileEntries = useFiles(worktreeId);
   const close = (back = true) => {
      useApp.setState({ palette: false });
      if (back) before.current?.focus?.({ preventScroll: true });
   };

   const tabTasks = useTabTasks();
   const some = !!query.trim();
   const places: Entry[] = useMemo(() => {
      const tasks = tabTasks;
      const titles = new Map(Object.values(useTasks.getState().boards).flatMap((board) => board.tasks.map(({ identifier, title }) => [identifier, title])));
      const projects = projectsOf(state.listings);
      const deskState = new Map(projects.map(({ id }) => [id, (tabsByDesk(state)[id] ?? []).some((tab) => { const status = state.agentStatus[`${tab.id}:main`]; return !!status && needsYou(status); })]));
      const desks: Entry[] = projects.map(({ id, name }) => ({
         id,
         name,
         hint: id === state.activeWorktreeId ? say({ vi: 'Dự án · đang mở', en: 'Project · current' }) : deskState.get(id) ? say({ vi: 'Dự án · đang chờ bạn', en: 'Project · waiting on you' }) : say({ vi: 'Dự án', en: 'Project' }),
         icon: <FolderGit2 />,
         run: () => selectWorktree(id),
      }));
      // Every chat, wherever it is: found by its name, its project, its branch, the old name of that desk, and its task.
      // VI: Mọi chat, ở bất cứ đâu: tìm được theo tên, dự án, nhánh, tên cũ của bàn đó, và task của nó.
      // Those of the desk in sight first; until something is typed only a few, so the commands stay near.
      // VI: Chat của bàn đang xem đứng trước; khi chưa gõ gì thì chỉ hiện vài chat, để các lệnh vẫn ở gần.
      const chats: Entry[] = Object.entries(tabsByDesk(state)).toSorted(([one], [other]) => Number(other === desk) - Number(one === desk)).flatMap(([at, all]) => all.filter(({ chatId }) => chatId).map((tab) => {
         const label = labelOf(state.listings, tab.worktreeId);
         const place = [projects.find(({ id }) => id === at)?.name ?? say({ vi: 'Bàn chung', en: 'Shared desk' }), label?.text].filter(Boolean).join(' · ');
         const own = tasks[tab.id] ?? [];
         return { id: tab.id, name: tabTitle(tab), more: [place, ...(label?.names ?? []), ...own.flatMap((id) => [id, titles.get(id)])].filter(Boolean).join(' '), note: place, hint: own.at(-1) ?? say({ vi: 'chat', en: 'chat' }), icon: <TabIcon tab={tab} />, run: () => showTab(tab) };
      }));
      const kinds: Record<TabContent, string> = {
         terminal: say({ vi: 'tab terminal', en: 'terminal tab' }),
         'agent-session': say({ vi: 'tab chat', en: 'chat tab' }),
         tasks: say({ vi: 'tab task', en: 'tasks tab' }),
         diff: say({ vi: 'tab diff', en: 'diff tab' }),
         git: 'Git',
         file: say({ vi: 'tab file', en: 'file tab' }),
         checks: 'Checks',
         processes: 'Processes',
         workers: 'Workers',
         flow: say({ vi: 'đội bot, quy trình', en: 'team, flow' }),
         browser: say({ vi: 'trình duyệt', en: 'browser' }),
         people: say({ vi: 'chat đồng nghiệp', en: 'people chat' }),
      };
      const tabs = (desk ? (tabsByDesk(state)[desk] ?? []) : []).filter(({ chatId }) => !chatId).map((tab) => ({
         id: tab.id,
         name: tab.contentType === 'people' ? tabTitle(tab) : (tab.customLabel ?? tab.label),
         more: tab.path,
         // On another branch than the tile in front. VI: Ở nhánh khác với ô đang ở trước.
         note: tab.worktreeId !== work ? labelOf(state.listings, tab.worktreeId)?.text : undefined,
         hint: kinds[tab.contentType],
         icon: <TabIcon tab={tab} />,
         run: () => activateTab(desk!, tab.id),
      }));
      return [...desks, ...(some ? chats : chats.slice(0, FEW_CHATS)), ...tabs];
   }, [state.listings, state.agentStatus, state.activeWorktreeId, state.tabsByWorktree, state.shownOn, desk, state.lang, tabTasks, some]);
   const menu = useBlocks(work);
   const blocks = useMemo(() => (desk ? named(menu) : []), [menu, desk]);
   const commands: Entry[] = useMemo(() => {
      const front = frontTab();
      const shell = front && terminalCommands.get(front.id);
      const last = shell?.last();
      const list = last && shell!.result(last);
      return [
         ...blocks,
         ...(front && shell && last
            ? [
                 { id: 'copy-output', name: say({ vi: 'Chép kết quả lệnh vừa chạy', en: 'Copy the last command’s output' }), hint: last.text.slice(0, 40), icon: <Copy />, run: () => void navigator.clipboard.writeText(shell.output(last)).catch(showProblem) },
                 { id: 'send-output', name: say({ vi: `Đưa lệnh vừa chạy cho ${receiver(front.worktreeId)}`, en: `Give the last command to ${receiver(front.worktreeId)}` }), hint: last.text.slice(0, 40), icon: <MessageSquareText />, run: () => sendCommand(front, shell, last) },
                 ...(list && state.settings?.readable?.[list.read.kind] !== false ? [{ id: 'raw-output', name: useRaw.getState()[last.at.id] ? say({ vi: 'Xem lệnh vừa chạy dạng dễ đọc', en: 'Show the last command as a list' }) : say({ vi: 'Xem chữ gốc của lệnh vừa chạy', en: 'Show the last command’s raw text' }), hint: last.text.slice(0, 40), icon: <FileText />, run: () => showRaw(last, !useRaw.getState()[last.at.id]) }] : []),
              ]
            : []),
         ...(front && canCorner(front) ? [{ id: 'rename', name: say({ vi: 'Đổi tên phiên này', en: 'Rename this session' }), more: 'rename session tab đổi tên phiên', hint: tabTitle(front), icon: <Pencil />, run: () => renameInTile(front.id) }] : []),
         ...(front && isAway(state, front) ? [{ id: 'own-desk', name: say(OWN_DESK), more: 'worker desk bàn riêng', hint: worktreeById(front.worktreeId)?.name, icon: <PanelsTopLeft />, run: () => openOwnDesk(front) }] : []),
         ...(front ? [{ id: 'shelve', name: say({ vi: 'Cất ô vào khay', en: 'Put the tile on the shelf' }), hint: SHELVE_KEYS, icon: <Minus />, run: shelveFront }] : []),
         ...(state.corner || canCorner(front) ? [{ id: 'corner', name: say(state.corner ? CORNER.leave : CORNER.keep), hint: CORNER_KEYS, icon: <PictureInPicture2 />, run: cornerFront }] : []),
         ...(desk && canTogether(state) ? [{ id: 'together', name: say(state.together ? TOGETHER.stop : TOGETHER.start), icon: <Keyboard />, run: toggleTogether }] : []),
         ...(desk
            ? [
                 { id: 'split-right', name: say({ vi: 'Chia ô sang phải', en: 'Split the tile to the right' }), more: 'split', icon: <Columns2 />, run: () => splitTile('horizontal') },
                 { id: 'split-down', name: say({ vi: 'Chia ô xuống dưới', en: 'Split the tile down' }), more: 'split', icon: <Rows2 />, run: () => splitTile('vertical') },
              ]
            : []),
         { id: 'overview', name: say({ vi: 'Toàn cảnh các bàn', en: 'All desks at a glance' }), hint: hotkey('Ctrl Shift O'), icon: <Layers />, run: toggleOverview },
         ...(worktreeId ? [{ id: 'search', name: say({ vi: 'Tìm trong file', en: 'Search in files' }), hint: hotkey('Ctrl Shift F'), icon: <FileSearch />, run: () => searchInFiles() }] : []),
         ...(worktreeId && isGit(worktreeId) ? [{ id: 'switch-branch', name: say({ vi: 'Chuyển nhánh', en: 'Switch branch' }), icon: <GitBranch />, run: () => useApp.setState({ switching: worktreeId }) }] : []),
         ...projectsOf(state.listings).map(({ id, name }): Entry => ({ id: `chat-in:${id}`, name: say({ vi: `Chat mới ở ${name}`, en: `New chat in ${name}` }), more: 'new chat mới', hint: id === state.activeWorktreeId ? hotkey('Ctrl N') : undefined, icon: <Plus />, run: () => chatIn(id) })),
         ...projectsOf(state.listings).filter(({ repos }) => repos.some(({ repo }) => repo.kind === 'git')).map(({ id, name }): Entry => ({ id: `branches:${id}`, name: say({ vi: `Các nhánh của ${name}`, en: `Branches of ${name}` }), more: 'worktree branch nhánh', icon: <GitBranch />, run: () => useApp.setState({ project: { id, show: 'branches' } }) })),
         { id: 'worktree', name: say({ vi: 'Tạo worktree', en: 'New worktree' }), icon: <Plus />, run: () => useApp.setState({ create: { open: true } }) },
         ...(state.closedTabs.length ? [{ id: 'reopen', name: say({ vi: 'Mở lại tab vừa đóng', en: 'Reopen closed tab' }), hint: hotkey('Ctrl Shift T'), icon: <Undo2 />, run: reopenTab }] : []),
         { id: 'waiting', name: say({ vi: 'Tới agent đang chờ bạn', en: 'Next agent waiting on you' }), hint: hotkey('Ctrl Shift A'), icon: <ArrowRight />, run: openNextWaiting },
         { id: 'sidebar', name: say({ vi: 'Ẩn/hiện danh sách bên trái', en: 'Toggle the list on the left' }), more: 'sidebar', hint: hotkey('Ctrl B'), icon: <PanelLeft />, run: toggleSidebar },
         { id: 'history', name: say({ vi: 'Lịch sử phiên', en: 'Session history' }), more: 'history old chats group chat lịch sử chat cũ nhóm', icon: <History />, run: openHistory },
         { id: 'settings', name: say({ vi: 'Cài đặt', en: 'Settings' }), icon: <Settings />, run: () => openSettings() },
         // The pages of the menus, by the words of both languages. VI: Các trang trong menu, theo chữ của cả hai ngôn ngữ.
         { id: 'people', name: 'Chat', more: 'chat people message nhắn tin đồng nghiệp', icon: <MessagesSquare />, run: openPeople },
         { id: 'automations', name: 'Automations', more: 'automation schedule tự động hẹn giờ', icon: <CalendarClock />, run: () => useApp.setState({ view: 'automations' }) },
         { id: 'phone', name: say({ vi: 'Điện thoại', en: 'Phone' }), more: 'phone mobile điện thoại', icon: <Smartphone />, run: () => useApp.setState({ view: 'mobile' }) },
         { id: 'change-theme', name: say({ vi: 'Đổi theme…', en: 'Change theme…' }), more: 'theme color colour màu giao diện', icon: <PaletteIcon />, run: () => useApp.setState({ themes: true }) },
         { id: 'theme', name: say({ vi: 'Theme và giao diện', en: 'Theme and appearance' }), more: 'theme appearance giao diện', icon: <PaletteIcon />, run: () => openSettings('appearance') },
         ...LAYOUTS.map(({ id, name, icon: Icon }) => ({ id: `layout-${id}`, name: say({ vi: `Bố cục: ${name.vi}`, en: `Layout: ${name.en}` }), more: 'layout bố cục', hint: id === state.layout ? say({ vi: 'đang dùng', en: 'in use' }) : undefined, icon: <Icon />, run: () => chooseLayout(id) })),
         { id: 'shortcuts', name: say({ vi: 'Phím tắt', en: 'Keyboard shortcuts' }), more: 'keyboard shortcuts phím tắt', icon: <Keyboard />, run: () => useApp.setState({ shortcuts: true }) },
      ];
   }, [blocks, state.closedTabs.length, state.corner, state.shownOn, state.layout, state.listings, state.activeWorktreeId, worktreeId, state.lang]);

   const typed = query.trim();
   const found = [...matching(places, typed), ...(typed ? matching(fileEntries ?? [], typed, MOST_FILES) : [])];
   const runs = matching(commands, typed);
   const lists = [
      { title: say({ vi: 'Đi tới', en: 'Go to' }), entries: found },
      { title: say({ vi: 'Lệnh', en: 'Commands' }), entries: runs },
   ];
   const shown = lists.flatMap(({ entries }) => entries);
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
         <span className={cn('truncate', entry.note ? 'min-w-0' : 'shrink-0')}>{entry.name}</span>
         {entry.note && <span className="min-w-0 shrink-[2] truncate text-xs text-muted-foreground">{entry.note}</span>}
         <span className={cn('ml-auto truncate text-xs text-muted-foreground', entry.note ? 'shrink-0' : 'min-w-0')}>{entry.hint}</span>
      </div>
   );
   const label = 'px-2.5 pt-2 pb-1 text-2xs text-muted-foreground';
   const anchor = useRef<HTMLSpanElement>(null);
   // Closed with its own keys: what had them before gets them back, as a dialog does. VI: Đóng bằng phím của nó: thứ giữ bàn phím trước đó nhận lại, như hộp thoại.
   useEffect(() => () => {
      if (docked && document.activeElement === document.body) before.current?.focus?.({ preventScroll: true });
   }, []);
   const input = (
         <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="palette-list"
            aria-activedescendant={at >= 0 ? `palette-${at}` : undefined}
            // Not controlled, as in Find: on macOS the first letters typed as the box appears could be lost otherwise.
            // VI: Không điều khiển từ React, như ô Find: nếu không, trên macOS chữ gõ ngay lúc ô vừa hiện có thể bị mất.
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
            placeholder={say({ vi: 'Tìm dự án, chat, nhánh, task hoặc lệnh', en: 'Find a project, chat, branch, task or command' })}
            className={docked ? 'min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none' : 'h-12 w-full shrink-0 rounded-t-xl border-b border-border bg-transparent px-4 text-sm outline-none'}
         />
   );
   const results = (
      <>
         <div ref={list} id="palette-list" role="listbox" className="h-[min(420px,60vh)] overflow-auto p-1.5">
            {lists.map(({ title, entries }, at) => (
               <Fragment key={title}>
                  {!!entries.length && <div className={label}>{title}</div>}
                  {entries.map((entry, index) => row(entry, (at ? lists[0]!.entries.length : 0) + index))}
               </Fragment>
            ))}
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
      </>
   );
   return docked ? (
      <span ref={anchor} className="relative mx-[3px] flex w-[440px] min-w-[240px] shrink">
         <label data-dock-field className="flex h-[30px] min-w-0 flex-1 items-center gap-2 rounded-[9px] bg-background/70 px-[9px] shadow-[0_0_0_1px_color-mix(in_srgb,var(--hot)_62%,transparent)] [&_svg]:size-4 [&_svg]:shrink-0">
            <Search />
            {input}
            <kbd className="font-mono text-2xs text-muted-foreground">Esc</kbd>
         </label>
         <Popover open onClose={close} anchor={anchor} leaveTo={6} className="bottom-[44px] left-1/2 -ml-[min(320px,50vw-8px)] w-[min(640px,100vw-16px)] p-0">
            {results}
         </Popover>
      </span>
   ) : (
      <Dialog open onClose={close} width="w-[600px] max-w-[calc(100vw-24px)]" bare>
         {input}
         {results}
      </Dialog>
   );
}

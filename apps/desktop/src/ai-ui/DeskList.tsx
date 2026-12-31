// The list on the left (DTD-2109), after the approved plan: what needs the person, the shared
// desk and each worktree with its open tabs, then the projects with the worktrees nothing is open in. Pinned it stands
// beside the tiles; otherwise it is a drawer over them. The order is the one the person chose and never follows what the
// agents do, and what needs the person has a place of its own above it, so nothing moves under the pointer.
// VI: Danh sách bên trái (DTD-2109), theo kế hoạch đã chọn: việc cần người dùng, Bàn chung
// VI: và từng worktree với các tab đang mở, rồi các dự án với những worktree chưa mở gì. Được ghim thì đứng cạnh các ô, không thì là
// VI: ngăn kéo nổi trên các ô. Thứ tự là do người dùng chọn và không chạy theo việc của agent, còn việc cần người dùng có chỗ riêng
// VI: ở phía trên, nên không gì tự dời dưới con trỏ.
import { Bell, CalendarClock, ChevronRight, FolderGit2, FolderPlus, GitFork, LayoutGrid, MessagesSquare, Pencil, Pin, Plus, Smartphone, Workflow, X } from 'lucide-react';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CUT } from '../ai/turn';
import { cleanTitle, DESK, SETUP, type RepoListing, type Tab, type Worktree } from '../ai/types';
import { openAgent as openStatus, useTodos } from './Activity';
import { took } from './chat/activity';
import { goTo, useDeskStates, useStates } from './Desks';
import { Doing } from './Doing';
import { GearMenu, useNeeds } from './Chrome';
import { isDirty, useEdits } from './edits';
import { MAC } from './keys';
import { glide, move } from './motion';
import { addProject, DeskMenu, Fold, Found, inOrder, ListingOptions, MergedMark, ProjectHead, PullBadge } from './Sidebar';
import { isAway, tabsByDesk } from './desk-of';
import { AGENT_NAMES, closeDrawer, closeTab, keepDrawer, openActivity, placeOf, selectWorktree, SLIM, toggleFolded, togglePin, useApp, useSay, worktreeById } from './store';
import { RENAME, RenameBox, TabIcon, useTabName } from './Tile';
import { AgentLogo, cn, IconButton, shortTimeAgo, StatusGlyph, useTicking } from './ui';
import { UsageBar } from './UsageBar';
import { SETUP_WORDS, stuckOn, waitsFor, waitsUnder, type nestedTabs } from './worker-tree';
import { useFlowAsks } from './flows';
import { usePeople } from './people';
import { useNest, useReports, useWorkers } from './workers';

const NO_TABS: Tab[] = [];
// The tabs of workers, under the tab that gave them work. VI: Tab của các worker, nằm dưới tab đã giao việc cho chúng.
const Nest = createContext<ReturnType<typeof nestedTabs>>({ under: new Map(), nested: new Set() });
const ROW = 'relative flex h-[30px] w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px]';
const ROW_BUTTON = 'absolute z-10 inline-flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 [&_svg]:size-3.5';

export function PinButton({ side, pinned, floating }: { side: 'left' | 'right'; pinned: boolean; floating: boolean }) {
   const say = useSay();
   return (
      <IconButton label={pinned && floating ? say({ vi: 'Đã ghim, nhưng đang nổi vì các ô cần chỗ. Bấm để bỏ ghim', en: 'Pinned, but floating while the tiles need the room. Press to unpin' }) : pinned ? say({ vi: 'Bỏ ghim, chỉ hiện khi mở', en: 'Unpin, show only when opened' }) : say({ vi: 'Ghim cạnh các ô', en: 'Pin beside the tiles' })} active={pinned} onClick={() => togglePin(side)}>
         <Pin className={cn('spring transition-transform duration-400', !pinned && 'rotate-45')} />
      </IconButton>
   );
}

export function DeskList({ floating }: { floating: boolean }) {
   const say = useSay();
   const view = useApp((state) => state.view);
   const place = useApp(placeOf);
   const listings = useApp((state) => state.listings);
   const open = useApp(tabsByDesk);
   const works = useApp((state) => state.tabsByWorktree);
   const listing = useApp((state) => state.listing);
   const front = useApp((state) => state.tiles[placeOf(state)]?.active);
   const pinned = useApp((state) => state.columns.left.pinned);
   const needs = useNeeds();
   const nest = useNest();
   const folded = listing.folded.includes('projects');
   const isOpen = ({ id }: Worktree) => id === place || !!open[id]?.length || !!works[id]?.length;
   const box = useRef<HTMLElement>(null);
   const list = useRef<HTMLDivElement>(null);
   const [pointed, setPointed] = useState(false);
   const usageInBar = useApp((state) => state.usageInBar);
   const layout = useApp((state) => state.layout);
   const pill = useRef(new Map<string, { x: number; y: number }>());
   useEffect(() => void (floating && move(box.current, [{ transform: 'translateX(-40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420)), []);
   // Read from `pointerover`, not from React's enter: that one is lost when the pointer comes from something just taken away,
   // like the message box of an agent that starts to answer.
   // VI: Đọc từ `pointerover`, không dùng sự kiện enter của React: sự kiện đó bị mất khi con trỏ đến từ một thứ vừa bị gỡ, như ô
   // VI: nhập của agent bắt đầu trả lời.
   useEffect(() => {
      const over = ({ target }: PointerEvent) => setPointed(box.current!.contains(target as Node));
      addEventListener('pointerover', over);
      return () => removeEventListener('pointerover', over);
   }, []);
   // Over the tiles it takes the keys, on the row in front. Closed without a choice (Escape, its button, a press beside it) it
   // gives them back; after a choice they are already with what was picked (`closeDrawer`).
   // VI: Khi nổi trên các ô, nó nhận bàn phím, ở dòng đang ở trước. Đóng mà không chọn gì (Escape, nút của nó, bấm ra ngoài) thì nó
   // VI: trả lại; đã chọn thì bàn phím đang ở thứ vừa chọn (`closeDrawer`).
   useLayoutEffect(() => {
      if (!floating) return;
      const aside = box.current!;
      const before = document.activeElement as HTMLElement | null;
      if (!aside.contains(before)) (aside.querySelector<HTMLElement>('[data-row-on] button') ?? aside.querySelector<HTMLElement>('[aria-current]') ?? aside.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
      const escape = (event: KeyboardEvent) => {
         const { key, target } = event;
         if (key !== 'Escape' || target instanceof HTMLInputElement || (target !== document.body && !aside.contains(target as Node))) return;
         // Used up here, so the chat behind does not stop its turn. VI: Phím đã dùng ở đây, để chat phía sau không dừng lượt của nó.
         event.preventDefault();
         useApp.setState({ sidebarOpen: false });
      };
      addEventListener('keydown', escape);
      return () => {
         removeEventListener('keydown', escape);
         if (aside.contains(document.activeElement)) before?.focus({ preventScroll: true });
      };
   }, [floating]);
   // Only the mark behind the row in front slides; the rows stay where they are. With an empty tile in
   // front the desk's own line comes in sight.
   // VI: Chỉ dấu nền của dòng đang ở trước trượt đi; các dòng đứng yên. Khi ô ở trước để trống thì dòng của chính bàn đó được đưa vào tầm nhìn.
   useLayoutEffect(() => {
      (list.current!.querySelector('[data-row-on]') ?? list.current!.querySelector('[aria-current]'))?.scrollIntoView({ block: 'nearest' });
      pill.current = glide(list.current!, pill.current);
   }, [front, place, view]);
   const unread = usePeople((state) => state.unread);
   // What waits on the person is told apart from messages by the colour. VI: Việc đang chờ người dùng khác tin nhắn ở màu.
   const page = (label: string, icon: ReactNode, name: 'activity' | 'automations' | 'mobile' | 'people', badge = 0) => (
      <span className="relative">
         <IconButton label={label} active={view === name} onClick={() => (name === 'activity' ? openActivity() : useApp.setState({ view: name }))}>{icon}</IconButton>
         {!!badge && <span aria-hidden className={cn('pointer-events-none absolute rounded-full text-center font-semibold', name === 'people' ? '-top-1 -right-1 min-w-4 bg-primary px-[5px] text-[10.5px] leading-4 text-primary-foreground' : '-top-0.5 -right-0.5 min-w-3.5 bg-agent-question px-1 text-[10px] leading-3.5 text-background')}>{badge > 99 ? '99+' : badge}</span>}
      </span>
   );
   return (
      // Above the tiles, which slide out from under it once it is pinned: over it they would take a press on a row.
      // The gap beside it is for the edge of a tile that asks or gets what is typed, which lies outside the tile.
      // VI: Nằm trên các ô, vì khi vừa ghim các ô trượt ra từ bên dưới nó: nếu nằm đè lên, chúng sẽ nhận mất cú bấm vào một dòng.
      // VI: Khoảng hở bên cạnh dành cho viền của ô đang hỏi hoặc đang nhận chữ gõ, viền này nằm ngoài ô.
      <aside ref={box} data-desk-list data-floating={floating || undefined} aria-label={say({ vi: 'Danh sách', en: 'List' })} onPointerLeave={() => setPointed(false)} className={cn('relative z-10 flex shrink-0 flex-col', layout !== 'dock' ? 'room' : floating ? 'glass' : 'surface', layout === 'joined' ? 'w-[268px] border-r border-border' : layout === 'side' ? 'mr-0.5 w-[304px]' : layout === 'dock' ? 'mr-2 w-[258px] overflow-clip rounded-xl border border-border' : 'mr-0.5 w-[266px]')}>
         {/* Room for the window's own buttons, which lie here on macOS. VI: Chỗ cho các nút cửa sổ, trên macOS chúng nằm ở đây. */}
         {layout === 'dock' && MAC && <div data-drag className="h-11 shrink-0" />}
         <NeedsYou still={pointed} />
         <div ref={list} className="relative min-h-0 flex-1 overflow-y-auto pb-3 pl-2 [scrollbar-gutter:stable] [scrollbar-width:thin]">
            <Nest.Provider value={nest}>
            <Desk id={DESK} name={say({ vi: 'Bàn chung', en: 'Shared desk' })} />
            {listings.flatMap(({ repo, worktrees }) =>
               family(inOrder(worktrees, { ...listing, hideMain: false }))
                  .filter(({ id }) => id === place || open[id]?.some((tab) => !nest.nested.has(tab.id)))
                  .map((one) => <Desk key={one.id} id={one.id} worktree={one} project={repo.displayName} name={nameOf(one, repo.displayName)} />)
            )}
            </Nest.Provider>
            <div className="mt-4 flex h-7 items-center pl-2.5 text-xs text-muted-foreground">
               <Fold id="projects" folded={folded}>{say({ vi: 'Dự án', en: 'Projects' })}</Fold>
               <ListingOptions />
               <IconButton label={say({ vi: 'Thêm dự án', en: 'Add project' })} onClick={() => void addProject()}><FolderPlus /></IconButton>
               <IconButton label={say({ vi: 'Tạo worktree (Ctrl N)', en: 'New worktree (Ctrl N)' })} onClick={() => useApp.setState({ create: { open: true } })}><Plus /></IconButton>
            </div>
            {!folded && listings.map((one) => <Rest key={one.repo.id} {...one} isOpen={isOpen} />)}
            {!folded && !listings.length && (
               <button type="button" onClick={() => void addProject()} className={cn(ROW, 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground')}>
                  <FolderPlus className="size-[15px] shrink-0" />
                  {say({ vi: 'Thêm một dự án trên máy', en: 'Add a project from this computer' })}
               </button>
            )}
         </div>
         {!usageInBar && <div className="shrink-0 px-3 pb-1 text-xs text-muted-foreground"><UsageBar /></div>}
         <div className="flex h-10 shrink-0 items-center gap-1 px-2.5 pb-2">
            {page('Activity', <Bell />, 'activity', needs)}
            {page(unread ? say({ vi: `Chat, ${unread} tin chưa đọc`, en: `Chat, ${unread} unread` }) : 'Chat', <MessagesSquare />, 'people', unread)}
            {page('Automations', <CalendarClock />, 'automations')}
            {page('Mobile', <Smartphone />, 'mobile')}
            <span className="flex-1" />
            {innerWidth >= SLIM && <PinButton side="left" pinned={pinned} floating={floating} />}
            <GearMenu />
         </div>
      </aside>
   );
}

// Each worktree followed by those made from it. VI: Mỗi worktree rồi tới những worktree tạo từ nó.
function family(worktrees: Worktree[]): Worktree[] {
   const known = new Set(worktrees.map(({ id }) => id));
   const under = (parent?: string): Worktree[] =>
      worktrees.filter(({ parentWorktreeId }) => (parent ? parentWorktreeId === parent : !parentWorktreeId || !known.has(parentWorktreeId))).flatMap((one) => [one, ...under(one.id)]);
   // Two that name each other as the parent belong to no root; they still show. VI: Hai worktree nhận nhau làm cha thì không thuộc gốc nào; chúng vẫn hiện.
   const all = under();
   return [...all, ...worktrees.filter((one) => !all.includes(one))];
}
// A main worktree is named after its folder, which is mostly the project's name again, so its branch says more.
// VI: Worktree chính mang tên thư mục, phần lớn lại là tên dự án, nên nhánh của nó cho biết nhiều hơn.
const nameOf = (one: Worktree, project: string) => one.displayName && one.displayName !== project ? one.displayName : (one.isMainWorktree && one.branch) || one.name;

// A worktree on no branch shows its commit, in short. VI: Worktree không ở nhánh nào thì hiện commit của nó, dạng rút gọn.
const Commit = ({ of }: { of?: Worktree }) => of && !of.branch && of.head ? <span data-commit className="shrink-0 font-mono text-2xs text-muted-foreground">{of.head.slice(0, 8)}</span> : null;

const Heading = ({ children }: { children: ReactNode }) => <div className="mt-3 flex h-7 items-center px-2.5 text-xs text-muted-foreground">{children}</div>;

// What waits on the person, the same as Activity's "To do". It opens and closes smoothly, and with the pointer over the list
// (`still`) it stays as it is until the pointer leaves: a row must not slide away under a click. Only what it lists is held, so its words
// follow the language at once.
// VI: Những gì đang chờ người dùng, giống "To do" của Activity. Nó mở và thu êm, và khi con trỏ đang ở trên danh sách (`still`) thì
// VI: giữ nguyên cho tới khi con trỏ rời đi: không để một dòng trượt mất dưới cú bấm. Chỉ giữ những gì được liệt kê, nên chữ của nó đổi
// VI: theo ngôn ngữ ngay.
function NeedsYou({ still }: { still: boolean }) {
   const say = useSay();
   const now = { todo: useTodos(), reports: useReports(), asks: useFlowAsks() };
   const held = useRef(now);
   if (!still) held.current = now;
   const { todo, reports, asks } = held.current;
   const tabs = useApp((state) => state.tabsByWorktree);
   const inner = useRef<HTMLDivElement>(null);
   const [height, setHeight] = useState<number>();
   useLayoutEffect(() => {
      const observer = new ResizeObserver(() => setHeight(inner.current!.offsetHeight));
      observer.observe(inner.current!);
      return () => observer.disconnect();
   }, []);
   const row = (key: string, icon: ReactNode, name: string, chip: string, act: () => void, more?: string) => (
      <button
         key={key}
         type="button"
         data-needs={key}
         title={more}
         onClick={() => {
            act();
            closeDrawer();
         }}
         className={cn(ROW, 'mb-0.5 bg-agent-question/9 hover:bg-agent-question/15')}
      >
         {icon}
         <span className="min-w-0 flex-1 truncate">{name}</span>
         {/* Darker than the mark's own colour: small text needs more contrast on this tint. VI: Đậm hơn màu của dấu: chữ nhỏ trên nền này cần tương phản cao hơn. */}
         <span className="shrink-0 text-xs text-[color-mix(in_oklab,var(--agent-question)_80%,var(--foreground))]">{chip}</span>
      </button>
   );
   const shown = (!!todo.length || !!reports.length || !!asks.length) && (
      <section aria-label={say({ vi: 'Cần bạn', en: 'Needs you' })} className="px-2">
         <Heading>{say({ vi: 'Cần bạn', en: 'Needs you' })}</Heading>
         {asks.map(({ run, ask, open }) => row(`flow:${ask.id}`, <Workflow className="size-4 shrink-0 text-hot" />, run.task.identifier ? `${run.task.identifier} · ${say(ask.title)}` : say(ask.title), ask.why === 'gate' || ask.why === 'start' ? say({ vi: 'chờ duyệt', en: 'to approve' }) : say({ vi: 'hỏi bạn', en: 'asks you' }), open, run.task.title))}
         {todo.map((status) =>
            row(
               status.paneKey,
               <AgentLogo agent={status.agent} />,
               tabs[status.worktreeId]?.find(({ id }) => id === status.tabId)?.customLabel || cleanTitle(status.title) || (status.agent ? AGENT_NAMES[status.agent] : 'Agent'),
               status.state === 'blocked' ? say({ vi: 'chờ duyệt', en: 'to approve' }) : say({ vi: 'hỏi bạn', en: 'asks you' }),
               () => openStatus(status.worktreeId, status.tabId),
               status.detail
            )
         )}
         {reports.map(({ worker, said, words, open }) => row(`report:${worker.id}`, <AgentLogo agent={worker.agent} />, worker.name, said.type === 'question' ? say({ vi: 'hỏi bạn', en: 'asks you' }) : said.type === 'done' ? say({ vi: 'đã báo xong', en: 'reported' }) : say({ vi: 'có tin', en: 'has news' }), open, words))}
      </section>
   );
   return (
      <div className="shrink-0 overflow-hidden transition-[height] duration-400 ease-in-out motion-reduce:transition-none" style={{ height }}>
         <div ref={inner} className="max-h-[38vh] overflow-y-auto [scrollbar-width:thin]">{shown}</div>
      </div>
   );
}

// A desk's line and its open tabs. VI: Dòng của một bàn và các tab đang mở ở đó.
function Desk({ id, name, project, worktree }: { id: string; name: string; project?: string; worktree?: Worktree }) {
   const say = useSay();
   const tabs = useApp((state) => tabsByDesk(state)[id]) ?? NO_TABS;
   const here = useApp((state) => state.view === 'workspace' && placeOf(state) === id);
   const { nested } = useContext(Nest);
   const state = useDeskStates()(id);
   const side = useApp((state) => state.layout === 'side');
   const go = () => {
      goTo(id);
      closeDrawer();
   };
   return (
      <section data-desk-section={id} aria-label={project ? `${project} · ${name}` : name}>
         <div className={cn('group/desk flex items-center gap-1 rounded-lg pr-0.5 pl-2.5', side ? 'mt-2 h-8 text-[12.5px]' : 'mt-3 h-7 text-xs')}>
            <button type="button" aria-current={here || undefined} onClick={go} title={worktree && [worktree.branch, worktree.path].filter(Boolean).join('\n')} className={cn('flex h-full min-w-0 flex-1 items-center gap-1.5 text-left hover:text-foreground', here ? 'text-foreground' : 'text-muted-foreground')}>
               {worktree?.parentWorktreeId && <GitFork aria-label={say({ vi: 'Worktree con', en: 'Child worktree' })} className="size-3 shrink-0" />}
               {side ? (
                  <>
                     {worktree ? <FolderGit2 className="size-[15px] shrink-0" /> : <LayoutGrid className="size-[15px] shrink-0" />}
                     <span className="shrink-0 font-medium text-foreground">{project ?? name}</span>
                     {project && <span data-desk-branch className="min-w-0 truncate text-muted-foreground">{worktree?.displayName && worktree.displayName !== project ? worktree.displayName : worktree?.branch || name}</span>}
                  </>
               ) : (
                  <span className="min-w-0 truncate">{project ? `${project} · ` : ''}<span className={cn(here && 'font-medium')}>{name}</span></span>
               )}
               <Commit of={worktree} />
               {state && state !== 'working' && <StatusGlyph state={state} />}
            </button>
            {worktree && <PullBadge worktreeId={id} />}
            {worktree && <Merged worktreeId={id} />}
            <span className="relative flex shrink-0 opacity-0 group-hover/desk:opacity-100 focus-within:opacity-100">
               <IconButton
                  label={say({ vi: `Mở thêm ở ${name}`, en: `Open something at ${name}` })}
                  className="size-6"
                  onClick={() => {
                     go();
                     useApp.setState({ palette: 'block' });
                  }}
               >
                  <Plus />
               </IconButton>
               {(worktree || !!tabs.length) && <DeskMenu id={id} name={project ? `${project} · ${name}` : name} worktree={worktree} />}
            </span>
         </div>
         {tabs.filter((tab) => !nested.has(tab.id)).map((tab) => <TabRow key={tab.id} tab={tab} />)}
      </section>
   );
}

// A tab's line, then those of the workers it gave work to, wherever their worktree is; they fold away under it.
// VI: Dòng của một tab, rồi tới dòng của các worker mà nó đã giao việc, dù worktree của chúng ở đâu; chúng thu gọn được dưới nó.
function TabRow({ tab, depth = 0 }: { tab: Tab; depth?: number }) {
   const say = useSay();
   const on = useApp((state) => state.view === 'workspace' && state.tiles[placeOf(state)]?.active === tab.id);
   const { under } = useContext(Nest);
   const kids = under.get(tab.id);
   // What was opened from a worker shown here says whose it is; the worker itself has its name. VI: Thứ mở từ một worker đang hiện ở đây thì ghi là của ai; chính worker thì đã có tên.
   const of = useApp((state) => (!depth && isAway(state, tab) ? worktreeById(tab.worktreeId)?.name : undefined));
   const workers = useWorkers((state) => state.workers);
   const worker = workers.find(({ chatId }) => chatId === tab.chatId);
   const waits = worker && waitsFor(worker, workers);
   const stuck = !!worker && stuckOn(worker, workers).length > 0;
   const foldId = `workers:${tab.id}`;
   const folded = useApp((state) => state.listing.folded.includes(foldId));
   const name = useTabName(tab);
   const whose = of && !name.includes(of) ? of : undefined;
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const stateOf = useStates();
   const state = folded && waitsUnder(tab.id, under, stateOf) ? 'waiting' : stateOf(tab);
   const unsaved = useEdits((edits) => isDirty(edits[tab.id]));
   const [naming, setNaming] = useState(false);
   const line = useRef<HTMLDivElement>(null);
   const rename = () => {
      keepDrawer();
      setNaming(true);
   };
   const working = status?.state === 'working';
   useTicking(working);
   const side = useApp((state) => state.layout === 'side');
   const waiting = stuck ? say({ vi: 'Chưa bắt đầu được', en: 'Cannot start' }) : waits?.length ? `${say({ vi: 'Chờ', en: 'Waits for' })} ${waits.map((one) => (one === SETUP ? say(SETUP_WORDS) : one)).join(', ')}` : '';
   const now = Date.now();
   const time = side ? '' : !status || waits?.length ? '' : working ? took(now - status.stateStartedAt) : shortTimeAgo(status.stateStartedAt);
   return (
      <>
      <div ref={line} style={depth ? { paddingLeft: 10 + depth * 18 } : undefined} data-worker-row={depth || undefined} data-tab-row={tab.id} data-kind={tab.contentType} data-row-on={on || undefined} data-state={state} className={cn('list-row group/row isolate', ROW, side && 'h-[50px]! rounded-[9px]!', on ? 'text-foreground' : 'text-foreground/80 hover:bg-foreground/5 hover:text-foreground')} onAuxClick={(event) => event.button === 1 && closeTab(tab)}>
         {/* It slides over the rows, so it lets presses through: the second of a double click must reach its row. VI: Nó trượt trên các dòng nên cho cú bấm đi qua: cú thứ hai của bấm đúp phải tới được dòng của nó. */}
         {on && <span aria-hidden data-flip="row" className="pointer-events-none absolute inset-0 -z-10 rounded-lg bg-foreground/9" />}
         <TabIcon tab={tab} />
         {naming ? (
            <RenameBox
               tab={tab}
               onDone={() => {
                  setNaming(false);
                  requestAnimationFrame(() => document.activeElement === document.body && line.current?.querySelector('button')?.focus());
               }}
            />
         ) : (
            <button
               type="button"
               data-row-open={!kids || undefined}
               aria-current={on || undefined}
               title={say({ vi: `${name}\nBấm đúp hoặc F2 để đổi tên`, en: `${name}\nDouble-click or F2 to rename` })}
               onClick={(event) => {
                  // A press with the mouse may be the first of the two that rename it. VI: Cú bấm chuột có thể là cú đầu trong hai cú để đổi tên.
                  closeDrawer(event.detail > 0);
                  goTo(tab.worktreeId, tab);
               }}
               onDoubleClick={rename}
               onKeyDown={(event) => event.key === 'F2' && rename()}
               className={cn('flex h-full min-w-0 flex-1 text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-ring', !kids && 'group-hover/row:pr-11', side ? 'flex-col justify-center' : 'items-center gap-2')}
            >
               <span className={cn('max-w-full shrink-0 truncate', side && 'font-medium')}>{name}</span>
               {side && <span data-doing className="max-w-full truncate text-xs text-muted-foreground">{whose && `${whose} · `}{waiting || <Doing tab={tab} />}</span>}
               {!side && whose && <span data-row-of className="min-w-0 truncate text-2xs text-muted-foreground">{whose}</span>}
               {!side && working && status.detail && <span className="min-w-0 truncate font-mono text-2xs text-muted-foreground">{status.detail}</span>}
               {!side && waiting && <span className="min-w-0 truncate text-2xs text-muted-foreground">{waiting}</span>}
               {!side && status?.detail === CUT.en && <span className="min-w-0 truncate text-2xs text-destructive" title={say(CUT)}>{say(CUT).split(':')[0]}</span>}
            </button>
         )}
         {unsaved && <span role="img" aria-label={say({ vi: 'Chưa lưu', en: 'Unsaved' })} className="size-2 shrink-0 rounded-full bg-foreground" />}
         {kids && (
            <button type="button" data-workers-fold aria-expanded={!folded} aria-label={say({ vi: `${kids.length} worker của ${name}`, en: `${kids.length} worker${kids.length === 1 ? '' : 's'} of ${name}` })} onClick={() => toggleFolded(foldId)} className="relative z-10 inline-flex h-5 shrink-0 items-center gap-0.5 rounded px-1 text-2xs tabular-nums text-muted-foreground hover:bg-foreground/10 hover:text-foreground">
               {kids.length}
               <ChevronRight className={cn('size-3 transition-transform motion-reduce:transition-none', !folded && 'rotate-90')} />
            </button>
         )}
         {/* Beside a fold button this keeps its room: that button would otherwise move as the pointer comes, and leave Close under it.
             VI: Bên cạnh nút thu gọn thì phần này giữ nguyên chỗ: nếu không, nút đó sẽ dời đi khi con trỏ tới, để lại nút Đóng ngay dưới con trỏ. */}
         {(!!kids || !!time || !!state) && (
            <span data-row-end={kids ? 'keeps' : 'goes'} className={cn('flex shrink-0 items-center gap-2', kids ? 'min-w-11 justify-end group-hover/row:invisible' : 'group-hover/row:hidden')}>
               {time && <span className={cn('text-2xs tabular-nums', working ? 'text-agent-working' : 'text-muted-foreground')}>{time}</span>}
               {state && <StatusGlyph state={state} />}
            </span>
         )}
         {!naming && (
            <>
               <button type="button" data-row-tool aria-label={`${say(RENAME)} ${name}`} title={`${say(RENAME)} (F2)`} onClick={rename} className={cn(ROW_BUTTON, 'right-7')}>
                  <Pencil />
               </button>
               <button type="button" aria-label={say({ vi: `Đóng ${name}`, en: `Close ${name}` })} onClick={() => closeTab(tab)} className={cn(ROW_BUTTON, 'right-1')}>
                  <X />
               </button>
            </>
         )}
      </div>
      {!folded && kids?.map(({ tab: one }) => <TabRow key={one.id} tab={one} depth={depth + 1} />)}
      </>
   );
}

// A project and its worktrees with nothing open; one that is open has its place above. Two or more made from other worktrees,
// mostly by agents that are done, fold into one line.
// VI: Một dự án và các worktree chưa mở gì; worktree đang mở có chỗ ở trên. Từ hai worktree tạo từ worktree khác trở lên, phần lớn do
// VI: các agent đã xong việc, thì gộp thành một dòng.
function Rest({ repo, worktrees, error, errorVi, githubOwner, isOpen }: RepoListing & { isOpen: (one: Worktree) => boolean }) {
   const say = useSay();
   const listing = useApp((state) => state.listing);
   const [unfolded, setUnfolded] = useState(false);
   const folded = listing.folded.includes(repo.id);
   const [showIdle, setShowIdle] = useState(false);
   const found = worktrees.filter(({ discovered }) => discovered);
   const rest = family(inOrder(worktrees.filter(({ discovered }) => !discovered), listing)).filter((one) => !isOpen(one));
   const idle = rest.filter(({ parentWorktreeId }) => worktrees.some(({ id }) => id === parentWorktreeId));
   const folds = idle.length > 1;
   const row = (one: Worktree) => (
      <div key={one.id} data-worktree-row={one.id} className={cn('group/desk', ROW, 'pr-1 text-foreground/80 hover:bg-foreground/5 hover:text-foreground')}>
         <button
            type="button"
            onClick={() => {
               selectWorktree(one.id);
               closeDrawer();
            }}
            title={[one.branch, one.path].filter(Boolean).join('\n')}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left after:absolute after:inset-0"
         >
            {one.parentWorktreeId && <GitFork aria-label={say({ vi: 'Worktree con', en: 'Child worktree' })} className="size-3 shrink-0" />}
            <span className="min-w-0 truncate">{nameOf(one, repo.displayName)}</span>
            <Commit of={one} />
         </button>
         <PullBadge worktreeId={one.id} />
         <Merged worktreeId={one.id} />
         <span className="relative z-10 flex shrink-0 opacity-0 group-hover/desk:opacity-100 focus-within:opacity-100"><DeskMenu id={one.id} name={nameOf(one, repo.displayName)} worktree={one} /></span>
      </div>
   );
   return (
      <div>
         <ProjectHead repo={repo} worktrees={worktrees} githubOwner={githubOwner} folded={folded} />
         {error && <p className="px-2.5 text-xs [overflow-wrap:anywhere] text-destructive select-text">{say({ vi: errorVi ?? error, en: error })}</p>}
         {!folded && rest.filter((one) => !folds || !idle.includes(one)).map(row)}
         {!folded && folds && (
            <button type="button" data-idle={idle.length} aria-expanded={showIdle} onClick={() => setShowIdle(!showIdle)} className={cn(ROW, 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground')}>
               <GitFork className="size-3 shrink-0" />
               {say({ vi: `${idle.length} worktree con đang nghỉ`, en: `${idle.length} idle child worktrees` })}
               <ChevronRight className={cn('size-3 shrink-0', showIdle && 'rotate-90')} />
            </button>
         )}
         {!folded && folds && showIdle && idle.map(row)}
         {!folded && !!found.length && <Found repoId={repo.id} count={found.length} open={unfolded} onToggle={() => setUnfolded(!unfolded)} />}
         {!folded && unfolded && found.filter((one) => !isOpen(one)).map(row)}
      </div>
   );
}

function Merged({ worktreeId }: { worktreeId: string }) {
   const safe = useApp((state) => state.merged.includes(worktreeId));
   const merged = useApp((state) => state.pullRequests[worktreeId]?.pr?.state === 'merged');
   return safe || merged ? <MergedMark worktreeId={worktreeId} safe={safe} /> : null;
}

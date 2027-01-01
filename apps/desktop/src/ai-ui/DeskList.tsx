// The list on the left (DTD-2109, by project since DTD-2401), after the approved mockups: what needs the person, what they look for, the
// shared desk, then each project with its chats and terminals, whatever branch those work on. Pinned it stands beside the tiles; otherwise
// it is a drawer over them. The order never follows what the agents do, and what needs the person has a place of its own above it, so
// nothing moves under the pointer.
// VI: Danh sách bên trái (DTD-2109, theo dự án từ DTD-2401), theo các bản mẫu đã duyệt: việc cần người dùng, ô lọc, Bàn chung, rồi từng dự án
// VI: với các chat và terminal của nó, dù chúng làm ở nhánh nào. Được ghim thì đứng cạnh các ô, không thì là ngăn kéo nổi trên các ô. Thứ tự
// VI: không chạy theo việc của agent, còn việc cần người dùng có chỗ riêng ở phía trên, nên không gì tự dời dưới con trỏ.
import { Bell, CalendarClock, CheckCheck, ChevronRight, Folder, FolderPlus, GitBranch, GitMerge, ListFilter, MessagesSquare, Pencil, Pin, Plus, Smartphone, SquareKanban, TriangleAlert, Users, Workflow, X } from 'lucide-react';
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CUT } from '../ai/turn';
import { cleanTitle, DESK, SETUP, type Tab } from '../ai/types';
import { openAgent as openStatus, useTodos } from './Activity';
import { took } from './chat/activity';
import { labelOf } from './branch-label';
import { goTo, useBotTabs, useDeskStates, useTabState } from './Desks';
import { Doing } from './Doing';
import { GearMenu, useNeeds } from './Chrome';
import { isDirty, useEdits } from './edits';
import { MAC } from './keys';
import { useFinished } from './finished';
import { crowded, matches, setFilter, useFilter } from './list-filter';
import { glide, move } from './motion';
import { chatIn } from './NewChat';
import { projectsOf, type Project } from './project-desks';
import { addProject, ProjectMenu, SharedMenu } from './Sidebar';
import { deskFor, isAway, tabsByDesk } from './desk-of';
import { AGENT_NAMES, closeDrawer, keepDrawer, openActivity, placeOf, SLIM, toggleFolded, togglePin, useApp, useSay, worktreeById } from './store';
import { PmPicture, pmTitle, RENAME, RenameBox, TabIcon, tabTitle, useTabName } from './Tile';
import { takesTasks, useTabTasks } from './task-hands';
import { useTasks } from './tasks';
import { AgentLogo, cn, IconButton, shortTimeAgo, StatusGlyph, useTicking } from './ui';
import { UsageBar } from './UsageBar';
import { leaveTab } from './tile-actions';
import { SETUP_WORDS, stuckOn, waitsFor, waitsUnder, workerState, type nestedTabs } from './worker-tree';
import { openFlow, useFlowAsks, usePmRooms } from './flows';
import { useBots } from './pm-bots';
import { countsOf, tallyOf } from './pm-room';
import { Dots } from './TeamBot';
import { usePeople } from './people';
import { PeopleList, toProjects } from './PeopleList';
import { useNest, useReports, useWorkers } from './workers';

const NO_TABS: Tab[] = [];
// What every row has to know, worked out once for the whole list. `hits`: the tabs that match what is looked for, when something is.
// VI: Những gì mọi dòng cần biết, tính một lần cho cả danh sách. `hits`: các tab khớp với thứ đang tìm, khi có tìm.
type Facts = ReturnType<typeof nestedTabs> & { crowded: Set<string>; tasks: Record<string, string[]>; bots: Set<string>; hits?: Set<string> };
const Facts = createContext<Facts>({ under: new Map(), nested: new Set(), crowded: new Set(), tasks: {}, bots: new Set() });
// Whether a tab or a worker under it, however deep, matches. VI: Một tab, hoặc worker nằm dưới nó dù sâu bao nhiêu, có khớp không.
const hit = ({ hits, under }: Facts, id: string): boolean => !hits || hits.has(id) || !!under.get(id)?.some(({ tab }) => hit({ hits, under } as Facts, tab.id));
const ROW = 'relative flex h-[30px] w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px]';
const SUB = `${ROW} text-[12.5px]! text-muted-foreground hover:bg-foreground/5 hover:text-foreground`;
const CHEVRON = 'size-[13px] shrink-0 text-muted-foreground transition-transform duration-300 ease-out motion-reduce:transition-none';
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
   const projects = useApp((state) => projectsOf(state.listings));
   const open = useApp(tabsByDesk);
   const front = useApp((state) => state.tiles[placeOf(state)]?.active);
   const pinned = useApp((state) => state.columns.left.pinned);
   const needs = useNeeds();
   const facts = useFacts();
   const looking = !!facts.hits;
   const [showIdle, setShowIdle] = useState(false);
   // Folded away beside those in use, not when there is nothing else to see. VI: Chỉ gấp lại khi đứng cạnh các dự án đang dùng, không gấp khi chẳng còn gì khác để xem.
   const unused = projects.filter(({ id }) => id !== place && !open[id]?.length);
   const idle = unused.length < projects.length ? unused : [];
   const box = useRef<HTMLElement>(null);
   const list = useRef<HTMLDivElement>(null);
   const [pointed, setPointed] = useState(false);
   const usageInBar = useApp((state) => state.usageInBar);
   const layout = useApp((state) => state.layout);
   const pill = useRef(new Map<string, { x: number; y: number }>());
   const glow = useFilter((state) => state.glow);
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
      (list.current!.querySelector('[data-glow]') ?? list.current!.querySelector('[data-row-on]') ?? list.current!.querySelector('[aria-current]'))?.scrollIntoView({ block: 'nearest' });
      pill.current = glide(list.current!, pill.current);
   }, [front, place, view, glow]);
   const unread = usePeople((state) => state.unread);
   // The Chat page has its conversations here, while this stands beside it. VI: Trang Chat để các cuộc trò chuyện ở đây, khi cột này đứng cạnh nó.
   const talking = usePeople(({ state }) => state.stage === 'open') && view === 'people' && !floating;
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
      <aside ref={box} data-desk-list data-floating={floating || undefined} aria-label={say({ vi: 'Danh sách', en: 'List' })} onPointerLeave={() => setPointed(false)} className={cn('relative z-10 flex shrink-0 flex-col', layout !== 'dock' ? 'room' : floating ? 'glass' : 'surface', layout === 'joined' ? 'border-r border-border' : layout === 'dock' ? 'mr-2 overflow-clip rounded-xl border border-border' : 'mr-0.5', talking ? 'w-[300px] min-[1760px]:w-[348px]' : layout === 'side' ? 'w-[304px]' : layout === 'joined' ? 'w-[268px]' : 'w-[266px]')}>
         {/* Room for the window's own buttons, which lie here on macOS. VI: Chỗ cho các nút cửa sổ, trên macOS chúng nằm ở đây. */}
         {layout === 'dock' && MAC && <div data-drag className="h-11 shrink-0" />}
         {(!looking || talking) && <NeedsYou still={pointed} />}
         {talking ? <PeopleList onBack={toProjects} /> : <FilterBox found={facts.hits?.size} tasks={facts.tasks} />}
         <div ref={list} hidden={talking} className="relative min-h-0 flex-1 overflow-y-auto pb-3 pl-2 [scrollbar-gutter:stable] [scrollbar-width:thin]">
            <Facts.Provider value={facts}>
               <Section id={DESK} />
               {projects.filter((one) => !idle.includes(one)).map((one) => <Section key={one.id} id={one.id} project={one} />)}
               {!looking && !!idle.length && (
                  <button type="button" data-idle={idle.length} aria-expanded={showIdle} onClick={() => setShowIdle(!showIdle)} className={cn(SUB, 'mt-2.5')}>
                     <Folder className="size-[15px] shrink-0" />
                     <span className="min-w-0 flex-1 truncate">{say({ vi: `${idle.length} dự án không mở gì`, en: `${idle.length} project${idle.length === 1 ? '' : 's'} with nothing open` })}</span>
                     <ChevronRight className={cn(CHEVRON, showIdle && 'rotate-90')} />
                  </button>
               )}
               {!looking && showIdle && idle.map((one) => <Section key={one.id} id={one.id} project={one} />)}
            </Facts.Provider>
            {!looking && (
               <button type="button" onClick={() => void addProject()} className={cn(SUB, 'mt-3')}>
                  <FolderPlus className="size-[15px] shrink-0" />
                  {projects.length ? say({ vi: 'Thêm dự án', en: 'Add project' }) : say({ vi: 'Thêm một dự án trên máy', en: 'Add a project from this computer' })}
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

// Everything the rows share. The names are read when something is looked for, not followed: a chat that renames itself meanwhile is found by
// the next letter typed. VI: Mọi thứ các dòng dùng chung. Tên được đọc khi có tìm kiếm chứ không theo dõi: chat tự đổi tên giữa chừng thì được tìm
// VI: thấy ở chữ gõ tiếp theo.
function useFacts(): Facts {
   const nest = useNest();
   const tasks = useTabTasks();
   const bots = useBotTabs();
   const words = useFilter((state) => state.words);
   const tabsByWorktree = useApp((state) => state.tabsByWorktree);
   const listings = useApp((state) => state.listings);
   const busy = useApp((state) =>
      Object.values(state.tabsByWorktree).flat().filter(({ id, worktreeId, chatId, launchAgent }) => worktreeId !== DESK && (chatId || launchAgent) && ['working', 'waiting', 'blocked'].includes(state.agentStatus[`${id}:main`]?.state ?? '')).map(({ id }) => id).join()
   );
   return useMemo(() => {
      const tabs = Object.values(tabsByWorktree).flat();
      const atWork = new Set(busy.split(','));
      const titles = new Map(Object.values(useTasks.getState().boards).flatMap((board) => board.tasks.map(({ identifier, title }) => [identifier, title])));
      const found = words.trim() && tabs.filter((tab) => matches(words, { name: tabTitle(tab), label: labelOf(listings, tab.worktreeId), tasks: (tasks[tab.id] ?? []).map((id) => ({ id, title: titles.get(id) })) }));
      return { ...nest, tasks, bots, crowded: crowded(tabs.filter(({ id }) => atWork.has(id)), nest.under), hits: found ? new Set(found.map(({ id }) => id)) : undefined };
   }, [nest, tasks, bots, words, tabsByWorktree, listings, busy]);
}

// What the list is narrowed to. While the box has the keys it offers the branches and tasks that are open, so none has to be typed.
// VI: Danh sách đang được lọc theo gì. Khi ô nhập đang nhận phím, nó đưa ra các nhánh và task đang mở để không phải gõ.
function FilterBox({ found, tasks }: { found?: number; tasks: Record<string, string[]> }) {
   const say = useSay();
   const words = useFilter((state) => state.words);
   const [inside, setInside] = useState(false);
   // A press on a line below takes the focus first. The branches offered go only once it is let go: the list would otherwise move up under the
   // pointer, and the press would land on nothing.
   // VI: Bấm vào một dòng bên dưới thì ô lọc mất focus trước. Các nhánh gợi ý chỉ ẩn khi đã nhả chuột: nếu không, danh sách sẽ dời lên dưới con
   // VI: trỏ và cú bấm rơi vào chỗ trống.
   const leave = () => {
      if (!document.querySelector(':active')) return setInside(false);
      const done = new AbortController();
      for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, () => (done.abort(), setTimeout(() => setInside(false))), { signal: done.signal });
   };
   const wanted = words.trim().toLowerCase();
   const offered = useApp((state) => inside || wanted ? JSON.stringify([...new Set(Object.values(state.tabsByWorktree).flat().flatMap((tab) => {
      const label = tab.chatId && labelOf(state.listings, tab.worktreeId);
      return label && !label.main && !label.gone ? [label.branch] : [];
   }))]) : '[]');
   const ids = [...new Set(Object.values(tasks).flat())];
   const chips = [...(JSON.parse(offered) as string[]).map((word) => ({ word, task: false })), ...ids.map((word) => ({ word, task: true }))].filter(({ word }) => word.toLowerCase().includes(wanted)).slice(0, 9);
   return (
      <div role="search" className="shrink-0 pt-2 pb-0.5" onFocus={() => setInside(true)} onBlur={({ currentTarget, relatedTarget }) => currentTarget.contains(relatedTarget as Node) || leave()}>
         <div className="mx-2 mt-0.5 flex h-[30px] items-center gap-1.5 rounded-lg border border-border bg-background/60 pr-1 pl-[9px] focus-within:border-ring">
            <ListFilter aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <input
               data-list-filter
               value={words}
               onChange={({ target }) => setFilter(target.value)}
               onKeyDown={(event) => {
                  if (event.key !== 'Escape' || !words) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setFilter('');
               }}
               placeholder={say({ vi: 'Lọc: nhánh, task, tên', en: 'Filter: branch, task, name' })}
               aria-label={say({ vi: 'Lọc danh sách', en: 'Filter the list' })}
               className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
            />
            {words && <IconButton label={say({ vi: 'Bỏ lọc', en: 'Clear' })} className="size-6 [&_svg]:size-3.5" onClick={() => setFilter('')}><X /></IconButton>}
         </div>
         {(inside || wanted) && !!chips.length && (
            // The press leaves the keys in the box. VI: Cú bấm để bàn phím ở lại ô nhập.
            <div data-filter-chips className="mx-2 mt-1.5 flex flex-wrap gap-1" onMouseDown={(event) => event.preventDefault()}>
               {chips.map(({ word, task }) => {
                  const on = word.toLowerCase() === wanted;
                  return (
                     <button key={word} type="button" aria-pressed={on} onClick={() => setFilter(on ? '' : word)} className={cn('inline-flex h-[22px] max-w-full items-center gap-1 rounded-md border border-border px-[7px] text-xs [&_svg]:size-3 [&_svg]:shrink-0', on ? 'bg-foreground text-background' : 'text-foreground hover:bg-foreground/6')}>
                        {task ? <SquareKanban /> : <GitBranch />}
                        <span className="min-w-0 truncate">{word}</span>
                     </button>
                  );
               })}
            </div>
         )}
         {found !== undefined && <p role="status" data-found={found} className="mx-2.5 mt-1.5 mb-0 text-xs text-muted-foreground">{say({ vi: `${found} mục khớp, gồm cả chat đã xong`, en: `${found} match${found === 1 ? 'es' : ''}, finished ones too` })}</p>}
      </div>
   );
}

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
   // Which project it is in: the branch does not matter for an answer. VI: Nó thuộc dự án nào: để trả lời thì không cần biết nhánh.
   const projects = useApp((state) => projectsOf(state.listings));
   const project = (worktreeId: string) => projects.find(({ id }) => id === deskFor(useApp.getState(), worktreeId))?.name;
   const row = (key: string, icon: ReactNode, name: string, chip: string, act: () => void, more?: string, of?: string) => (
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
         <span className="min-w-0 flex-1 truncate">{name}{of && <span className="text-xs text-muted-foreground"> {of}</span>}</span>
         {/* Darker than the mark's own colour: small text needs more contrast on this tint. VI: Đậm hơn màu của dấu: chữ nhỏ trên nền này cần tương phản cao hơn. */}
         <span className="shrink-0 text-xs text-[color-mix(in_oklab,var(--agent-question)_80%,var(--foreground))]">{chip}</span>
      </button>
   );
   const shown = (!!todo.length || !!reports.length || !!asks.length) && (
      <section aria-label={say({ vi: 'Cần bạn', en: 'Needs you' })} className="px-2">
         <Heading>{say({ vi: 'Cần bạn', en: 'Needs you' })}</Heading>
         {asks.map(({ id, title, task, place, approve, open }) => row(`flow:${id}`, <Workflow className="size-4 shrink-0 text-hot" />, task.identifier ? `${task.identifier} · ${say(title)}` : say(title), approve ? say({ vi: 'chờ duyệt', en: 'to approve' }) : say({ vi: 'hỏi bạn', en: 'asks you' }), open, task.title, project(place)))}
         {todo.map((status) =>
            row(
               status.paneKey,
               <AgentLogo agent={status.agent} />,
               tabs[status.worktreeId]?.find(({ id }) => id === status.tabId)?.customLabel || cleanTitle(status.title) || (status.agent ? AGENT_NAMES[status.agent] : 'Agent'),
               status.state === 'blocked' ? say({ vi: 'chờ duyệt', en: 'to approve' }) : say({ vi: 'hỏi bạn', en: 'asks you' }),
               () => openStatus(status.worktreeId, status.tabId),
               status.detail,
               project(status.worktreeId)
            )
         )}
         {reports.map(({ worker, said, words, open }) => row(`report:${worker.id}`, <AgentLogo agent={worker.agent} />, worker.name, said.type === 'question' ? say({ vi: 'hỏi bạn', en: 'asks you' }) : said.type === 'done' ? say({ vi: 'đã báo xong', en: 'reported' }) : say({ vi: 'có tin', en: 'has news' }), open, words, project(worker.worktreeId)))}
      </section>
   );
   return (
      <div className="shrink-0 overflow-hidden transition-[height] duration-400 ease-in-out motion-reduce:transition-none" style={{ height }}>
         <div ref={inner} className="max-h-[38vh] overflow-y-auto [scrollbar-width:thin]">{shown}</div>
      </div>
   );
}

// A desk's line and its open tabs: a project, or the shared desk. The arrow folds it and the name goes there; they are two buttons, since a
// project with nothing open can only be reached from here where the top bar leaves the desks to this list.
// VI: Dòng của một bàn và các tab đang mở ở đó: một dự án, hoặc Bàn chung. Mũi tên để thu gọn, còn tên thì đi tới đó; đây là hai nút, vì khi
// VI: thanh trên nhường các bàn cho danh sách này thì dự án chưa mở gì chỉ tới được từ đây.
const Section = memo(function Section({ id, project }: { id: string; project?: Project }) {
   const say = useSay();
   const facts = useContext(Facts);
   const tabs = useApp((state) => tabsByDesk(state)[id]) ?? NO_TABS;
   const here = useApp((state) => state.view === 'workspace' && placeOf(state) === id);
   const shut = useApp((state) => state.listing.folded.includes(id)) && !facts.hits;
   const done = useFinished((state) => state.ids);
   const [showDone, setShowDone] = useState(false);
   const mergedCount = useApp((state) => (project ? project.repos.flatMap(({ worktrees }) => worktrees).filter((one) => state.merged.includes(one.id)).length : 0));
   const name = project?.name ?? say({ vi: 'Bàn chung', en: 'Shared desk' });
   // Looking for a bot by its name still finds it. VI: Tìm bot theo tên thì vẫn thấy.
   const all = tabs.filter((tab) => !facts.nested.has(tab.id) && hit(facts, tab.id) && (!!facts.hits || !facts.bots.has(tab.id)));
   const old = facts.hits ? [] : all.filter((tab) => done.has(tab.id));
   if (facts.hits && !all.length) return null;
   const row = (tab: Tab) => <TabRow key={tab.id} tab={tab} />;
   // The room stands first, where its PM stood before it was opened. VI: Phòng đứng đầu, đúng chỗ PM của nó đã đứng trước khi phòng được mở.
   const room = tabs.find(({ contentType }) => contentType === 'flow');
   const now = all.filter((tab) => !old.includes(tab)).toSorted((one, other) => Number(other === room) - Number(one === room));
   return (
      <section data-desk-section={id} aria-label={name} className="mt-2.5">
         <div className="group/desk flex h-[30px] items-center rounded-lg pr-0.5 pl-0">
            <button
               type="button"
               data-fold={id}
               aria-expanded={!shut}
               aria-label={shut ? say({ vi: `Mở ${name}`, en: `Unfold ${name}` }) : say({ vi: `Thu gọn ${name}`, en: `Fold ${name}` })}
               title={shut ? say({ vi: 'Mở phần bên dưới', en: 'Unfold what is under it' }) : say({ vi: 'Thu gọn phần bên dưới', en: 'Fold what is under it' })}
               onClick={() => toggleFolded(id)}
               className="flex h-full w-6 shrink-0 items-center rounded-lg pl-1 hover:[&>svg]:text-foreground"
            >
               <ChevronRight className={cn(CHEVRON, !shut && 'rotate-90')} />
            </button>
            <button
               type="button"
               data-go-desk={id}
               aria-current={here || undefined}
               title={say({ vi: `Tới bàn ${name}`, en: `Go to ${name}` })}
               onClick={() => {
                  goTo(id);
                  closeDrawer();
               }}
               className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left text-[13px] font-semibold text-foreground"
            >
               <span className="min-w-0 truncate">{name}</span>
               {project && project.repos.length > 1 && <span className="shrink-0 text-xs font-normal text-muted-foreground">{project.repos.length} {say({ vi: 'repo', en: 'repos' })}</span>}
               {shut && <FoldedState id={id} />}
            </button>
            <span className="relative flex shrink-0 opacity-55 group-hover/desk:opacity-100 focus-within:opacity-100">
               <IconButton label={say({ vi: `Chat mới ở ${name}`, en: `New chat in ${name}` })} className="size-6 [&_svg]:size-3.5" onClick={() => (chatIn(id), closeDrawer())}><Plus /></IconButton>
               {project ? <ProjectMenu project={project} /> : <SharedMenu />}
            </span>
         </div>
         {project?.repos.map(({ repo, error, errorVi }) => error && <p key={repo.id} className="m-0 px-2.5 pb-1 text-xs [overflow-wrap:anywhere] text-destructive select-text">{say({ vi: errorVi ?? error, en: error })}</p>)}
         {!shut && !facts.hits && !room && project && <PmRow id={id} git={project.repos.some(({ repo }) => repo.kind !== 'folder')} />}
         {!shut && now.map(row)}
         {!shut && !!old.length && (
            <button type="button" data-finished={old.length} aria-expanded={showDone} onClick={() => setShowDone(!showDone)} className={SUB}>
               <CheckCheck className="size-[15px] shrink-0" />
               <span className="min-w-0 flex-1 truncate">{say({ vi: `${old.length} chat đã xong`, en: `${old.length} finished chat${old.length === 1 ? '' : 's'}` })}</span>
               <ChevronRight className={cn(CHEVRON, showDone && 'rotate-90')} />
            </button>
         )}
         {!shut && showDone && old.map(row)}
         {!shut && !facts.hits && !!mergedCount && (
            <button type="button" data-tidy={mergedCount} onClick={() => useApp.setState({ cleaning: id })} className={SUB}>
               <GitMerge className="size-[15px] shrink-0" />
               <span className="min-w-0 flex-1 truncate">{say({ vi: `${mergedCount} nhánh đã gộp`, en: `${mergedCount} merged branch${mergedCount === 1 ? '' : 'es'}` })}</span>
               <span className="shrink-0 text-hot">{say({ vi: 'Dọn', en: 'Tidy' })}</span>
            </button>
         )}
      </section>
   );
});

// The PM of a project whose room is not open yet: a press opens it. For a folder without Git it opens what the PM needs (FlowView.tsx). It is there before the daemon told of its rooms, which only bring
// the count: a line that came later would push the list down under the pointer. VI: PM của dự án chưa mở phòng: bấm là mở. Với thư mục không có Git thì nó mở ra điều PM cần (FlowView.tsx). Dòng này có mặt
// VI: trước cả khi daemon cho biết các phòng, vì phòng chỉ mang thêm con số: nếu hiện trễ, nó sẽ đẩy danh sách xuống ngay dưới con trỏ.
function PmRow({ id, git }: { id: string; git: boolean }) {
   const say = useSay();
   const pms = useBots(usePmRooms({ contentType: 'flow', worktreeId: id }));
   const jobs = tallyOf(pms);
   return (
      <button type="button" data-pm-row={id} onClick={() => (closeDrawer(), openFlow(id))} className={cn(ROW, 'pr-2 text-foreground/80 hover:bg-foreground/5 hover:text-foreground')}>
         <PmPicture pose={jobs.wait ? 'ask' : 'wait'} className="mr-1 -ml-1 size-[22px]" />
         <span className="min-w-0 flex-1 truncate">{pmTitle(pms) ?? 'PM'}{git && <span className="sr-only"> {say(countsOf(...pms))}</span>}</span>
         {git ? <PmEnd jobs={jobs} /> : <span className="shrink-0 text-xs text-muted-foreground">{say({ vi: 'cần Git', en: 'needs Git' })}</span>}
      </button>
   );
}
function PmEnd({ jobs }: { jobs: ReturnType<typeof tallyOf> }) {
   const say = useSay();
   if (jobs.wait) return <span aria-hidden data-pm-waits className="shrink-0 text-xs text-[color-mix(in_oklab,var(--agent-question)_80%,var(--foreground))]">{say({ vi: `${jobs.wait} chờ bạn`, en: `${jobs.wait} for you` })}</span>;
   return jobs.run ? <span data-beat={4} className="flex shrink-0"><Dots /></span> : null;
}

// What a folded desk must still tell. VI: Điều mà một bàn đang thu gọn vẫn phải cho biết.
function FoldedState({ id }: { id: string }) {
   const say = useSay();
   const state = useDeskStates()(id);
   const pms = useBots(usePmRooms({ contentType: 'flow', worktreeId: id }));
   const jobs = tallyOf(pms);
   // What waits for the person goes before all else. VI: Việc đang chờ người dùng đứng trước mọi thứ khác.
   if (jobs.wait) return <><span className="sr-only">{say(countsOf(...pms))}</span><PmEnd jobs={jobs} /></>;
   return state && state !== 'done' ? <StatusGlyph state={state} /> : <PmEnd jobs={jobs} />;
}

// A tab's line, then those of the workers it gave work to, wherever their worktree is; they fold away under it.
// VI: Dòng của một tab, rồi tới dòng của các worker mà nó đã giao việc, dù worktree của chúng ở đâu; chúng thu gọn được dưới nó.
const TabRow = memo(function TabRow({ tab, depth = 0 }: { tab: Tab; depth?: number }) {
   const say = useSay();
   const on = useApp((state) => state.view === 'workspace' && state.tiles[placeOf(state)]?.active === tab.id);
   const facts = useContext(Facts);
   const { under } = facts;
   const kids = under.get(tab.id);
   const label = useApp((state) => labelOf(state.listings, tab.worktreeId));
   const glows = useFilter((state) => state.glow.includes(tab.id));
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
   const own = useTabState(tab);
   const below = useApp((state) => folded && waitsUnder(tab.id, under, (one) => {
      const live = state.agentStatus[`${one.id}:main`]?.state;
      const worker = workers.find(({ chatId }) => chatId === one.chatId);
      const now = worker ? workerState(worker, live, workers) : live;
      return now === 'blocked' ? 'waiting' : now;
   }));
   // The room of a PM tells how its jobs stand, in the same numbers as its head. VI: Phòng của PM cho biết các việc đang ra sao, cùng những con số như ở đầu phòng.
   const pms = useBots(usePmRooms(tab));
   const jobs = pms.length ? tallyOf(pms) : undefined;
   const state = jobs ? (jobs.wait ? 'waiting' : jobs.run ? 'working' : undefined) : below ? 'waiting' : own;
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
   const rest = useFinished((state) => (status ? undefined : state.rests[tab.chatId ?? '']));
   const time = side || waits?.length ? '' : !status ? (rest ? shortTimeAgo(rest) : '') : working ? took(now - status.stateStartedAt) : shortTimeAgo(status.stateStartedAt);
   const cutOff = status?.detail === CUT.en && <span className="min-w-0 truncate text-2xs text-destructive" title={say(CUT)}>{say(CUT).split(':')[0]}</span>;
   const task = facts.tasks[tab.id]?.at(-1);
   const near = facts.crowded.has(tab.id);
   const Mark = label?.gone ? TriangleAlert : near ? Users : GitBranch;
   // In a project an agent, in a chat or in a terminal, says on its second line where it works; anything else only when that is not the main folder.
   // VI: Trong dự án, agent, ở chat hay trong terminal, cho biết ở dòng thứ hai nó làm ở đâu; thứ khác chỉ nói khi đó không phải thư mục chính.
   const two = !side && !!label && takesTasks(tab);
   const place = label && (tab.chatId || tab.contentType === 'terminal' || !label.main) && (
      <span data-branch={label.text} title={near ? say({ vi: `Một agent khác cũng đang làm ở ${label.text}`, en: `Another agent is at work on ${label.text} too` }) : label.text} className={cn('flex min-w-0 items-center gap-1.5 overflow-hidden text-[11.5px] leading-4 [&_svg]:size-[11px] [&_svg]:shrink-0', near ? 'text-agent-question' : 'text-muted-foreground', !side && !two && 'max-w-1/2 shrink-0')}>
         <Mark aria-hidden className={cn(label.gone && 'text-destructive')} />
         <span className="min-w-0 truncate">{label.gone ? say({ vi: 'worktree không còn', en: 'worktree gone' }) : label.text}</span>
         {task && !label.text.toLowerCase().includes(task.toLowerCase()) && <span data-task className="max-w-full shrink-0 truncate text-muted-foreground">· {task}</span>}
      </span>
   );
   return (
      <>
      <div ref={line} style={depth ? { paddingLeft: 10 + depth * 18 } : undefined} data-worker-row={depth || undefined} data-tab-row={tab.id} data-kind={tab.contentType} data-row-on={on || undefined} data-glow={glows || undefined} data-state={state} className={cn('list-row group/row isolate', ROW, 'pr-2', side && 'h-[50px]! rounded-[9px]!', two && 'h-[46px]!', glows && 'row-glow', on ? 'text-foreground' : 'text-foreground/80 hover:bg-foreground/5 hover:text-foreground')} onAuxClick={(event) => event.button === 1 && leaveTab(tab)}>
         {/* It slides over the rows, so it lets presses through: the second of a double click must reach its row. VI: Nó trượt trên các dòng nên cho cú bấm đi qua: cú thứ hai của bấm đúp phải tới được dòng của nó. */}
         {on && <span aria-hidden data-flip="row" className="pointer-events-none absolute inset-0 -z-10 rounded-lg bg-foreground/9" />}
         {jobs ? <PmPicture pose={jobs.wait ? 'ask' : 'wait'} className="mr-1 -ml-1 size-[22px]" /> : <TabIcon tab={tab} />}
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
               title={[name, working && status.detail, say({ vi: 'Bấm đúp hoặc F2 để đổi tên', en: 'Double-click or F2 to rename' })].filter(Boolean).join('\n')}
               onClick={(event) => {
                  // A press with the mouse may be the first of the two that rename it. VI: Cú bấm chuột có thể là cú đầu trong hai cú để đổi tên.
                  closeDrawer(event.detail > 0);
                  goTo(tab.worktreeId, tab);
               }}
               onDoubleClick={rename}
               onKeyDown={(event) => event.key === 'F2' && rename()}
               className={cn('flex h-full min-w-0 flex-1 text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-ring', !kids && 'group-hover/row:pr-11', side || two ? 'flex-col justify-center' : 'items-center gap-1.5')}
            >
               <span className={cn('truncate', side || two ? 'max-w-full shrink-0' : 'min-w-0', side && 'font-medium')}>{name}</span>
               {jobs && <span className="sr-only">{say(countsOf(...pms))}</span>}
               {side && <span data-doing className="flex max-w-full min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">{place}{place && '·'}{whose && !label ? `${whose} · ` : ''}<span className="min-w-0 flex-1 truncate">{waiting || <Doing tab={tab} />}</span></span>}
               {two && <span className="flex max-w-full min-w-0 items-center gap-1.5">{place}{(waiting || (working && status.detail)) && <span className="min-w-0 truncate text-[11.5px] leading-4 text-muted-foreground">· {waiting || status!.detail}</span>}{cutOff}</span>}
               {!side && !two && place}
               {!side && !label && whose && <span data-row-of className="min-w-0 truncate text-2xs text-muted-foreground">{whose}</span>}
               {!side && !two && waiting && <span className="min-w-0 truncate text-2xs text-muted-foreground">{waiting}</span>}
               {!side && !two && cutOff}
            </button>
         )}
         {unsaved && <span role="img" aria-label={say({ vi: 'Chưa lưu', en: 'Unsaved' })} className="size-2 shrink-0 rounded-full bg-foreground" />}
         {kids && (
            <button type="button" data-workers-fold aria-expanded={!folded || !!facts.hits} aria-label={say({ vi: `${kids.length} worker của ${name}`, en: `${kids.length} worker${kids.length === 1 ? '' : 's'} of ${name}` })} onClick={() => toggleFolded(foldId)} className="relative z-10 inline-flex h-5 shrink-0 items-center gap-0.5 rounded px-1 text-2xs tabular-nums text-muted-foreground hover:bg-foreground/10 hover:text-foreground">
               {kids.length}
               <ChevronRight className={cn('size-3 transition-transform motion-reduce:transition-none', !folded && 'rotate-90')} />
            </button>
         )}
         {/* Beside a fold button this keeps its room: that button would otherwise move as the pointer comes, and leave Close under it.
             VI: Bên cạnh nút thu gọn thì phần này giữ nguyên chỗ: nếu không, nút đó sẽ dời đi khi con trỏ tới, để lại nút Đóng ngay dưới con trỏ. */}
         {(!!kids || !!time || !!state) && (
            <span data-row-end={kids ? 'keeps' : 'goes'} className={cn('flex shrink-0 items-center gap-2', kids ? 'min-w-11 justify-end group-hover/row:invisible' : 'group-hover/row:hidden')}>
               {time && <span className={cn('text-2xs tabular-nums', working ? 'text-agent-working' : 'text-muted-foreground')}>{time}</span>}
               {jobs?.wait || jobs?.run ? <PmEnd jobs={jobs} /> : state && <StatusGlyph state={state} />}
            </span>
         )}
         {!naming && (
            <>
               <button type="button" data-row-tool aria-label={`${say(RENAME)} ${name}`} title={`${say(RENAME)} (F2)`} onClick={rename} className={cn(ROW_BUTTON, 'right-7')}>
                  <Pencil />
               </button>
               <button type="button" aria-label={say({ vi: `Đóng ${name}`, en: `Close ${name}` })} onClick={() => leaveTab(tab)} className={cn(ROW_BUTTON, 'right-1')}>
                  <X />
               </button>
            </>
         )}
      </div>
      {(!folded || !!facts.hits) && kids?.filter(({ tab: one }) => hit(facts, one.id)).map(({ tab: one }) => <TabRow key={one.id} tab={one} depth={depth + 1} />)}
      </>
   );
});

// What a tab looks like as a tile (DTD-2021): its icon and title, and the bar at its top.
// VI: Một tab trông thế nào khi là ô (DTD-2021): icon và tiêu đề, và thanh trên cùng.
import { Activity, FileCode2, FileDiff, FolderGit2, GitBranch, Globe, GripVertical, Keyboard, ListChecks, Maximize2, Minimize2, Minus, Network, PanelsTopLeft, Pencil, PictureInPicture2, SquareKanban, SquareTerminal, Users, X } from 'lucide-react';
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { agentsOf } from '../ai/agent-settings';
import { cleanTitle, type Tab, type TabContent } from '../ai/types';
import { deskOf, isAway, tabsByDesk } from './desk-of';
import { canCorner, canTogether, closeTile, cornerTab, focusTile, getsTyped, openOwnDesk, shelveTile, toggleTogether, zoomTile } from './tile-actions';
import { MAC } from './keys';
import type { PmRoom } from '../ai/flow-plan';
import { needsGit, pmRoomsAt, usePmRooms } from './flows';
import { pmName } from './pm-room';
import { glide } from './motion';
import { peopleTitle, usePeople } from './people';
import { PeopleIcon } from './PeopleFace';
import { renameTab, useApp, useSay, whereOf } from './store';
import { leftOut, runsAgent, useLines, usePrompts, useShells } from './commands';
import { Bot } from './TeamBot';
import { withLead, type Pose } from './team-room';
import { isEmpty } from './tiles';
import { AgentLogo, cn, IconButton } from './ui';

const ICONS: Record<Exclude<TabContent, 'agent-session' | 'people'>, typeof X> = {
   terminal: SquareTerminal, diff: FileDiff, file: FileCode2, git: GitBranch, checks: ListChecks, processes: Activity, workers: Network, flow: Users, tasks: SquareKanban, browser: Globe,
};
// The PM as the room draws it, for the tab of a project that has one. VI: PM như phòng vẽ, cho tab của dự án có PM.
const PM = withLead([]);
export const PmPicture = ({ pose, className }: { pose?: Pose; className?: string }) => <Bot steps={PM} id={PM[0]!.id} pose={pose} className={className} />;
export function TabIcon({ tab, className = 'size-[15px]' }: { tab: Tab; className?: string }) {
   const pm = !!usePmRooms(tab).length;
   if (tab.contentType === 'people') return <PeopleIcon id={tab.path} />;
   const Icon = tab.contentType === 'agent-session' ? undefined : ICONS[tab.contentType];
   if (pm) return <PmPicture className={className} />;
   return !Icon || tab.launchAgent ? <AgentLogo agent={tab.launchAgent} className={className} /> : <Icon className={cn(className, 'shrink-0')} />;
}

// The room of several projects has one name only when their PMs do. VI: Phòng của nhiều dự án chỉ có một tên khi các PM cùng tên.
export function pmTitle(rooms: PmRoom[]) {
   const names = [...new Set(rooms.map((room) => pmName(room)[useApp.getState().lang]))];
   return names.length > 1 ? 'PM' : names[0];
}
// What a tab is called: as the person named it, else by its program. VI: Tên của tab: theo người dùng đặt, không thì theo chương trình trong đó.
export const tabTitle = (tab: Tab, status = useApp.getState().agentStatus[`${tab.id}:main`], named = agentsOf(useApp.getState().settings).nameTabs) =>
   tab.customLabel || (named && status && cleanTitle(status.title)) || (tab.contentType === 'flow' ? (pmTitle(pmRoomsAt(tab.worktreeId)) ?? (needsGit(tab.worktreeId) ? 'PM' : { vi: 'Đội', en: 'Team' }[useApp.getState().lang])) : tab.contentType === 'people' ? peopleTitle(tab.path) : tab.label);
// Where a tab is searched for or closed by name: as it was opened, but the tiles whose name is looked up, a room and a conversation, by that one.
// VI: Khi tìm hay đóng tab theo tên: dùng tên lúc mở, riêng ô có tên phải tra (phòng và cuộc trò chuyện) thì dùng tên tra được.
export const plainTitle = (tab: Tab) => (tab.contentType === 'flow' || tab.contentType === 'people' ? tabTitle(tab) : (tab.customLabel ?? tab.label));
export function useTabTitle(tab: Tab) {
   useApp((state) => state.lang);
   usePmRooms(tab);
   usePeople(() => tab.contentType === 'people' && peopleTitle(tab.path));
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const named = useApp((state) => agentsOf(state.settings).nameTabs);
   return tabTitle(tab, status, named);
}
// The same for a terminal whose agent was not started by the app: its command, or the session of the agent typed there. Said in its tile, the
// list and the shelf alike. VI: Cũng vậy, với terminal không do app mở agent: lệnh của nó, hoặc phiên của agent được gõ ở đó. Ô, danh sách và
// VI: khay đều dùng tên này.
export function useTabName(tab: Tab) {
   const command = useShells((shells) => (tab.launchAgent ? undefined : shells[tab.id]?.text)) || undefined;
   const agent = useApp((state) => state.agentStatus[`${tab.id}:main`]?.agent);
   const title = useTabTitle(command ? { ...tab, label: command } : tab);
   return command && !tab.customLabel && !runsAgent(command, agent) ? command : title;
}

// The box a tab's name turns into: Enter or leaving it keeps the name, Escape does not. VI: Ô nhập thay cho tên tab: Enter hoặc rời ô thì giữ tên mới, Escape thì không.
export function RenameBox({ tab, onDone, className }: { tab: Tab; onDone: () => void; className?: string }) {
   const say = useSay();
   const dropped = useRef(false);
   // As it was when the box opened: left as it is, the title goes on following the program. VI: Tên lúc ô nhập mở ra: không sửa gì thì tiêu đề vẫn đi theo chương trình.
   const [name] = useState(useTabTitle(tab));
   return (
      <input
         autoFocus
         defaultValue={name}
         aria-label={say({ vi: 'Tên tab', en: 'Tab name' })}
         onFocus={(event) => event.target.select()}
         onClick={(event) => event.stopPropagation()}
         onBlur={(event) => {
            if (!dropped.current && event.target.value !== name) renameTab(tab, event.target.value);
            onDone();
         }}
         onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            dropped.current = event.key === 'Escape';
            // Used up here: in a chat's tile Escape also stops its turn. VI: Phím dùng xong ở đây: trong ô chat, Escape còn dừng lượt của nó.
            event.preventDefault();
            event.currentTarget.blur();
         }}
         className={cn('min-w-0 flex-1 rounded border border-border bg-background px-1 text-[13px] text-foreground outline-none', className)}
      />
   );
}

// The tab whose tile a pane is drawn in; none for a panel in the right column. VI: Tab có ô mà pane đang được vẽ trong đó; bảng ở cột phải thì không có.
export const InTile = createContext<Tab | undefined>(undefined);

export const RENAME = { vi: 'Đổi tên', en: 'Rename' };
export const renameInTile = (id: string) => useApp.setState({ naming: id });
// A session's name in the bar of its tile, or the box to change it in. VI: Tên của phiên trên thanh của ô, hoặc ô nhập để đổi tên.
export function TileName({ tab, children }: { tab: Tab; children: ReactNode }) {
   const naming = useApp((state) => state.naming === tab.id);
   if (!naming) return children;
   return (
      <RenameBox
         tab={tab}
         className="h-6 min-w-24"
         onDone={() => {
            useApp.setState({ naming: undefined });
            // Back to the message box or the terminal, unless another place was pressed. VI: Trả bàn phím về ô nhập tin hoặc terminal, trừ khi vừa bấm vào chỗ khác.
            requestAnimationFrame(() => document.activeElement === document.body && document.querySelector<HTMLElement>(`[data-tile="${tab.id}"] textarea`)?.focus({ preventScroll: true }));
         }}
      />
   );
}

export const SHELVE_KEYS = MAC ? '⌥⌘S' : 'Ctrl Alt S';
export const CORNER_KEYS = MAC ? '⌥⌘P' : 'Ctrl Alt P';
export const CORNER = {
   keep: { vi: 'Thu vào góc màn hình', en: 'Shrink into the corner' },
   leave: { vi: 'Trả về chỗ cũ', en: 'Back to its place' },
};
export const OWN_DESK = { vi: 'Mở bàn riêng', en: 'Open its own desk' };
export const TOGETHER = {
   start: { vi: 'Gõ vào mọi terminal đang hiện', en: 'Type into every terminal in sight' },
   stop: { vi: 'Thôi gõ vào nhiều terminal', en: 'Stop typing into several terminals' },
};
// Says whether a terminal gets what is typed, and changes it. The keys stay in the terminal. VI: Cho biết terminal có nhận chữ đang gõ không, và đổi được điều đó. Bàn phím vẫn ở terminal.
export function TypedMark({ id }: { id: string }) {
   const say = useSay();
   const gets = useApp((state) => state.together?.ids.includes(id));
   // The one in front runs something while this one waits, or the other way round (commands.ts). VI: Ô ở trước đang chạy gì đó còn ô này đang chờ, hoặc ngược lại (commands.ts).
   const front = useApp((state) => state.tiles[state.together?.place ?? '']?.active);
   const lines = useLines();
   const skipped = usePrompts((prompts) => !!gets && !!front && leftOut(front, id, prompts, lines));
   const words = skipped ? say({ vi: 'Tạm bỏ qua', en: 'Left out for now' }) : gets ? say({ vi: 'Nhận chữ bạn gõ', en: 'Gets what you type' }) : say({ vi: 'Không nhận', en: 'Does not get it' });
   return (
      <button
         type="button"
         data-typed-mark={skipped ? 'left' : gets ? 'on' : 'off'}
         aria-pressed={gets}
         title={skipped ? say({ vi: 'Một terminal đang chạy lệnh, có thể đang hỏi mật khẩu, còn terminal kia đang chờ lệnh', en: 'One of the two runs something, which may be asking for a password, while the other waits for a command' }) : gets ? say({ vi: 'Nhận mọi chữ bạn gõ, kể cả mật khẩu. Bấm để terminal này không nhận nữa', en: 'It gets all you type, passwords too. Press to leave this terminal out' }) : say({ vi: 'Bấm để terminal này cũng nhận', en: 'Press to include this terminal' })}
         onMouseDown={(event) => event.preventDefault()}
         onClick={() => getsTyped(id)}
         className={cn('inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs font-medium [&_svg]:size-3.5', skipped ? 'border-agent-question border-dashed bg-background text-agent-question' : gets ? 'border-transparent bg-agent-question text-background' : 'border-border bg-background text-muted-foreground')}
      >
         <Keyboard />
         <span className="@max-[380px]/tile:sr-only">{words}</span>
      </button>
   );
}
// `grip` is where a tile without a bar is taken to be moved. VI: `grip` là chỗ cầm để dời một ô không có thanh.
export function TileButtons({ worktreeId, id, grip }: { worktreeId: string; id: string; grip?: boolean }) {
   const say = useSay();
   const zoomed = useApp((state) => state.tiles[worktreeId]?.zoom);
   const runs = useApp((state) => canCorner(tabsByDesk(state)[worktreeId]?.find((tab) => tab.id === id)));
   const shells = useApp((state) => canTogether(state) && tabsByDesk(state)[worktreeId]?.find((tab) => tab.id === id)?.contentType === 'terminal');
   const typing = useApp((state) => !!state.together);
   return (
      <span data-tile-buttons className="tile-more flex shrink-0 items-center">
         {grip && !zoomed && (
            <span data-tile-grip title={say({ vi: 'Kéo để dời ô', en: 'Drag to move the tile' })} className="inline-flex size-6 items-center justify-center text-muted-foreground">
               <GripVertical className="size-4" />
            </span>
         )}
         <IconButton
            label={zoomed ? say({ vi: 'Thu lại', en: 'Leave zoom' }) : say({ vi: 'Phóng to ô', en: 'Zoom tile' })}
            className="size-6"
            onClick={() => {
               focusTile(worktreeId, id);
               zoomTile();
            }}
         >
            {zoomed ? <Minimize2 /> : <Maximize2 />}
         </IconButton>
         {shells && (
            <span className="contents @max-[260px]/tile:hidden" onMouseDown={(event) => event.preventDefault()}>
               <IconButton label={say(typing ? TOGETHER.stop : TOGETHER.start)} active={typing} className="size-6" onClick={toggleTogether}>
                  <Keyboard />
               </IconButton>
            </span>
         )}
         {/* A narrow tile has the key and the palette for it. VI: Ô hẹp thì dùng phím tắt và bảng lệnh. */}
         {runs && (
            <span className="contents @max-[260px]/tile:hidden">
               <IconButton label={say(RENAME)} className="size-6" onClick={() => renameInTile(id)}>
                  <Pencil />
               </IconButton>
               <IconButton label={`${say(CORNER.keep)} (${CORNER_KEYS})`} className="size-6" onClick={() => cornerTab(id)}>
                  <PictureInPicture2 />
               </IconButton>
            </span>
         )}
         {!isEmpty(id) && (
            <IconButton label={say({ vi: `Cất vào khay, vẫn chạy tiếp (${SHELVE_KEYS})`, en: `Put on the shelf, still running (${SHELVE_KEYS})` })} className="size-6" onClick={({ detail }) => detail < 2 && shelveTile(worktreeId, id)}>
               <Minus />
            </IconButton>
         )}
         {/* The second press of a double one lands on the tile that took the room. VI: Cú bấm thứ hai của bấm đúp rơi vào ô vừa lấy chỗ. */}
         <IconButton label={say({ vi: 'Đóng ô', en: 'Close tile' })} className="size-6" onClick={({ detail }) => detail < 2 && closeTile(worktreeId, id)}>
            <X />
         </IconButton>
      </span>
   );
}

// Whose files a tile shown at another desk works on, and the way to a desk of its own (DTD-2195). A very narrow tile keeps the mark,
// which says the rest when pointed at. VI: Ô đang hiện ở bàn khác làm việc trên file của ai, và lối về bàn riêng của nó (DTD-2195). Ô rất hẹp
// VI: chỉ giữ biểu tượng, trỏ vào thì thấy đủ.
export function WorksIn({ tab }: { tab: Tab }) {
   const say = useSay();
   useApp((state) => state.listings);
   const where = whereOf(tab.worktreeId);
   if (!where) return null;
   const { name, branch } = where;
   return (
      <>
         <span data-works-in={tab.worktreeId} title={say({ vi: `Làm việc trên worktree ${name}\nNhánh ${branch}`, en: `Works in the worktree ${name}\nBranch ${branch}` })} className="inline-flex h-[22px] max-w-[45%] min-w-6 items-center gap-1 rounded-md bg-hot/10 px-1.5 text-xs text-foreground [&_svg]:size-[13px] [&_svg]:shrink-0">
            <FolderGit2 aria-hidden />
            <span className="min-w-0 truncate @max-[300px]/tile:sr-only">{name}</span>
            {branch && <GitBranch aria-hidden className="@max-[300px]/tile:hidden" />}
            {branch && <span className="min-w-0 truncate @max-[300px]/tile:sr-only">{branch}</span>}
         </span>
         <span className="contents @max-[300px]/tile:hidden">
            <IconButton label={say(OWN_DESK)} className="size-6" onClick={() => openOwnDesk(tab)}>
               <PanelsTopLeft />
            </IconButton>
         </span>
      </>
   );
}

// The same for the right column and for a question that acts on a worktree. VI: Cũng vậy cho cột phải và cho câu hỏi tác động lên một worktree.
export function Where({ worktreeId }: { worktreeId: string }) {
   useApp((state) => state.listings);
   const where = whereOf(worktreeId);
   return where ? (
      <span data-where={worktreeId} title={`${where.name} · ${where.branch}`} className="flex min-w-0 items-center gap-1 text-[13px] text-foreground [&_svg]:size-[14px] [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
         <FolderGit2 aria-hidden />
         <span className="min-w-0 truncate">{where.name}</span>
         {where.branch && <GitBranch aria-hidden className="ml-1" />}
         {where.branch && <span className="min-w-0 truncate font-mono text-xs">{where.branch}</span>}
      </span>
   ) : null;
}

// `named` is false for a pane whose own bar already names it. VI: `named` là false cho pane mà thanh của nó đã có tên.
export function PaneBar({ children, className, named = true }: { children?: ReactNode; className?: string; named?: boolean }) {
   const tab = useContext(InTile);
   const naming = useApp((state) => !!tab && state.naming === tab.id);
   const desk = useApp((state) => tab && deskOf(state, tab));
   const away = useApp((state) => isAway(state, tab ?? undefined));
   return tab ? (
      <div data-tile-bar className="@container flex h-[46px] shrink-0 items-center gap-2 border-b border-border pr-2 pl-3.5 text-xs text-muted-foreground">
         {named && <TileTitle tab={tab} />}
         {/* The tile's buttons are at its right edge, also with nothing before them. VI: Các nút của ô nằm ở mép phải, kể cả khi trước chúng không có gì. */}
         {children ?? <span className="flex-1" />}
         {away && !naming && <WorksIn tab={tab} />}
         {!naming && <TileButtons worktreeId={desk!} id={tab.id} />}
      </div>
   ) : (
      <div className={cn('flex min-h-8 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-0.5 text-xs text-muted-foreground', className)}>{children}</div>
   );
}

// Two or more views of one tile; the mark behind the chosen one slides. A view with an icon is only that in a narrow tile, where the
// words of some languages leave the other buttons no room.
// VI: Hai hay nhiều cách xem của một ô; dấu nền ở cách đang chọn trượt theo. Cách xem có icon thì ở ô hẹp chỉ còn icon, vì chữ của
// VI: vài ngôn ngữ không chừa chỗ cho các nút khác.
// `icons` shows them beside the words too, not only in a narrow tile. VI: `icons` cho hiện biểu tượng cạnh chữ, không chỉ khi ô hẹp.
export function Views<T extends string>({ value, options, onChange, icons }: { value: T; icons?: boolean; options: readonly (readonly [T, string, ReactNode?])[]; onChange: (value: T) => void }) {
   const box = useRef<HTMLSpanElement>(null);
   const places = useRef(new Map<string, { x: number; y: number }>());
   useLayoutEffect(() => {
      places.current = glide(box.current!, places.current);
   }, [value]);
   return (
      <span ref={box} className="relative inline-flex shrink-0 rounded-lg border border-border p-0.5 text-[13px]">
         {options.map(([one, label, icon]) => (
            <button key={one} type="button" title={icon ? label : undefined} aria-pressed={one === value} onClick={() => onChange(one)} className={cn('relative isolate h-[23px] rounded-md px-2.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring', icons && 'inline-flex items-center gap-1.5', icon && '@max-[520px]/tile:px-1.5', one === value ? 'text-foreground' : 'hover:text-foreground')}>
               {one === value && <span aria-hidden data-flip="view" className="pointer-events-none absolute inset-0 -z-10 rounded-md bg-foreground/11" />}
               {icon ? (
                  <>
                     <span className="@max-[520px]/tile:sr-only">{label}</span>
                     <span aria-hidden className={cn('@max-[520px]/tile:block [&_svg]:size-[15px]', icons ? '-order-1' : 'hidden')}>{icon}</span>
                  </>
               ) : label}
            </button>
         ))}
      </span>
   );
}

function TileTitle({ tab }: { tab: Tab }) {
   return (
      <>
         <TabIcon tab={tab} className="size-[17px] text-hot" />
         <strong className="min-w-0 truncate text-sm font-medium text-foreground">{useTabTitle(tab)}</strong>
      </>
   );
}

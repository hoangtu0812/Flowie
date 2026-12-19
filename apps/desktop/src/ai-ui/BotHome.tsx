// A bot's Home column, after Orca's bot home (DTD-1776, DTD-1793): a tab strip with Home, Connectors, Chats and
// Files, then on Home the bot with what needs its owner, its open and closed items, its project, its automations and
// its Suggestions. Connectors is only an empty state until real connectors exist; Chats lists each chat with every
// worker it started; Files is the Explorer on the bot's home. Every row is one line cut with "…" and no card border;
// the data and the calls are the bot's own (BotView, api.bots).
// VI: Cột Home của bot, theo trang bot của Orca (DTD-1776, DTD-1793): dải tab Home, Connectors, Chats và Files, rồi ở
// VI: Home là bot cùng những gì cần chủ, việc đang mở và đã đóng, dự án, các automation và Suggestions. Connectors chỉ
// VI: là trạng thái trống tới khi có connector thật; Chats liệt kê mỗi chat cùng mọi worker nó đã mở; Files là
// VI: Explorer trên thư mục nhà của bot. Mỗi dòng chỉ một dòng, cắt "…", không viền thẻ; dữ liệu và lệnh gọi vẫn là
// VI: của bot (BotView, api.bots).
import {
   CalendarClock,
   ChevronDown,
   ChevronRight,
   Chrome,
   CircleCheck,
   CircleX,
   Eye,
   Figma,
   Files,
   Github,
   House,
   ListFilter,
   Mail,
   MessageSquare,
   MessagesSquare,
   Moon,
   MoreHorizontal,
   Plug,
   Plus,
   Search,
   Send,
   Settings as Gear,
   Slack,
   X,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { BotView } from '../ai/bot-types';
import { BotTile } from './BotTile';
import { Markdown } from './chat/Markdown';
import { api } from './api';
import { partitionBotItems, projectMonogram, shortSchedule, waitingOn } from './bot-items';
import { botMood } from './bot-mood';
import { refreshBots, useBots } from './bot-store';
import { chatGroups, ranFor } from './bot-workers';
import { took } from './chat/activity';
import { Explorer } from './RightPanels';
import { showProblem, showWorkerChat, useApp, useSay } from './store';
import { Button, cn, Dialog, IconButton, MenuItem, Popover, shortTimeAgo, StatusGlyph, useTicking } from './ui';

type Item = BotView['items'][number];

// How many closed items show before "Show all". VI: Số việc đã đóng hiện trước khi bấm "Xem tất cả".
const CLOSED_SHOWN = 5;
// How many workers a chat shows on the Chats tab before "Show N more", as in Orca.
// VI: Số worker một chat hiện ở tab Chats trước "Show N more", như Orca.
const WORKERS_SHOWN = 5;

const TABS = [
   { id: 'home', icon: House, label: 'Home' },
   { id: 'connectors', icon: Plug, label: 'Connectors' },
   { id: 'chats', icon: MessagesSquare, label: 'Chats' },
   { id: 'files', icon: Files, label: 'Files' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const STATUS_WORDS = {
   planned: { vi: 'Đã lên kế hoạch', en: 'Planned' },
   working: { vi: 'Đang làm', en: 'In progress' },
   waiting: { vi: 'Đang chờ', en: 'Waiting' },
};

const ring = 'focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none';
const row = cn('flex min-h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-[13px] hover:bg-foreground/5', ring);
const aside = 'shrink-0 text-xs text-muted-foreground tabular-nums';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
   return (
      <section>
         <div className="mt-5 mb-1 px-1.5 text-xs font-medium text-muted-foreground">{title}</div>
         {children}
      </section>
   );
}

export function BotHome({ bot, onSettings, onChat }: { bot: BotView; onSettings: () => void; onChat: (chatId: string) => void }) {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const [tab, setTab] = useState<TabId>('home');
   const [menu, setMenu] = useState(false);
   const [filter, setFilter] = useState(false);
   const [projects, setProjects] = useState(false);
   const [showClosed, setShowClosed] = useState(true);
   const [allClosed, setAllClosed] = useState(false);
   // The Needs you item whose answer is open under its row. VI: Việc Cần bạn đang bung phần trả lời dưới dòng.
   const [answering, setAnswering] = useState<number>();
   // Written answers by item number, kept here so switching to Chats and back keeps them. BotPage keys this
   // column by bot, so a draft never shows on another bot's item with the same number.
   // VI: Câu trả lời đang viết theo số việc, giữ ở đây để sang Chats rồi quay lại vẫn còn. BotPage đặt key cột
   // VI: này theo bot, nên nháp không bao giờ hiện ở việc cùng số của bot khác.
   const [drafts, setDrafts] = useState<Record<number, string>>({});
   // The item whose detail is open, by number; read from the bot each render so it follows the bot's updates.
   // VI: Việc đang mở chi tiết, theo số; đọc lại từ bot mỗi lần vẽ để theo cập nhật của bot.
   const [detail, setDetail] = useState<number>();
   const { needsYou, open, closed } = partitionBotItems(bot.items);
   const waiting = needsYou.map(({ number }) => number).join();
   // A draft goes when its item leaves Needs you (answered with an option, in chat, or closed), so it does not
   // come back if the item asks again later.
   // VI: Nháp bị bỏ khi việc rời Cần bạn (trả lời bằng lựa chọn, trong chat, hoặc bị đóng), để không hiện lại nếu
   // VI: sau này việc hỏi lần nữa.
   useEffect(() => {
      const keep = new Set(waiting.split(','));
      setDrafts((all) => {
         const left = Object.fromEntries(Object.entries(all).filter(([number]) => keep.has(number)));
         return Object.keys(left).length === Object.keys(all).length ? all : left;
      });
   }, [waiting]);
   const ids = useId();
   const tabs = TABS.map(({ id }) => id);
   // Left and Right move between the tabs, as the WAI-ARIA tabs pattern asks; only the chosen tab is in the Tab order.
   // VI: Phím trái và phải chuyển giữa các tab theo mẫu tabs của WAI-ARIA; chỉ tab đang chọn nằm trong thứ tự Tab.
   const arrows = (event: React.KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = tabs[(tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      setTab(next);
      document.getElementById(`${ids}-${next}`)?.focus();
   };
   const color = listings.find(({ repo }) => repo.displayName === bot.project)?.repo.badgeColor;
   const tabClass = (on: boolean) =>
      cn('flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px]', ring, on ? 'bg-foreground/9' : 'text-muted-foreground hover:bg-foreground/5');
   return (
      <aside className="flex w-[360px] shrink-0 flex-col border-l border-border" data-bot-home>
         <div
            className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2"
            role="tablist"
            aria-label={say({ vi: `Cột của ${bot.name}`, en: `${bot.name}'s column` })}
            onKeyDown={arrows}
         >
            {TABS.map(({ id, icon: Icon, label }) => (
               <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`${ids}-${id}`}
                  aria-controls={`${ids}-panel`}
                  aria-selected={tab === id}
                  tabIndex={tab === id ? 0 : -1}
                  data-bot-tab={id}
                  className={tabClass(tab === id)}
                  onClick={() => setTab(id)}
               >
                  <Icon className="size-3.5" />
                  {label}
                  {id === 'home' && bot.needsYou > 0 && (
                     <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-semibold text-background tabular-nums" data-home-badge>
                        {bot.needsYou}
                     </span>
                  )}
               </button>
            ))}
         </div>
         {/* The scrollbar's room is always kept: a suggestion's why line shows on keyboard focus and hides when a
             mouse press moves focus, and a scrollbar coming or going with it would slide Start and Dismiss sideways
             between press and release, so the click would miss the button.
             VI: Luôn chừa chỗ cho thanh cuộn: dòng lý do của gợi ý hiện khi focus bằng bàn phím và ẩn khi nhấn chuột
             làm đổi focus, nếu thanh cuộn hiện hay mất theo thì Start và Dismiss trượt ngang giữa lúc nhấn và nhả,
             cú click sẽ trượt khỏi nút. */}
         <div
            className={cn('min-h-0 flex-1', tab === 'files' ? 'flex flex-col' : 'overflow-y-auto px-3 [scrollbar-gutter:stable] py-3.5')}
            role="tabpanel"
            id={`${ids}-panel`}
            aria-labelledby={`${ids}-${tab}`}
         >
            {tab === 'files' ? (
               <Explorer worktreeId={`bot::${bot.folder}`} />
            ) : tab === 'connectors' ? (
               <Connectors bot={bot} />
            ) : tab === 'chats' ? (
               <Chats bot={bot} onChat={onChat} />
            ) : (
               <>
                  <div className="flex items-center gap-2.5 px-1.5">
                     <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-9" mood={botMood(bot)} />
                     <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{bot.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                           {bot.needsYou
                              ? say({ vi: `${bot.needsYou} cần bạn`, en: `${bot.needsYou} needs you` })
                              : say({ vi: 'Không có gì cần bạn', en: 'Nothing needs you' })}
                        </div>
                     </div>
                     <div className="relative">
                        <IconButton label={say({ vi: 'Lọc', en: 'Filter' })} active={!showClosed} onClick={() => setFilter(!filter)}>
                           <ListFilter />
                        </IconButton>
                        <Popover open={filter} onClose={() => setFilter(false)} className="top-8 right-0">
                           <label className="flex items-center gap-2 px-2 py-1.5 text-[13px] whitespace-nowrap">
                              <input type="checkbox" checked={showClosed} onChange={(event) => setShowClosed(event.target.checked)} />
                              {say({ vi: 'Hiện việc đã đóng', en: 'Show closed' })}
                           </label>
                        </Popover>
                     </div>
                     <IconButton label="Settings" onClick={onSettings}>
                        <Gear />
                     </IconButton>
                     <div className="relative">
                        <IconButton label={say({ vi: 'Thêm', en: 'More' })} onClick={() => setMenu(!menu)}>
                           <MoreHorizontal />
                        </IconButton>
                        <Popover open={menu} onClose={() => setMenu(false)} className="top-8 right-0">
                           <MenuItem
                              onClick={() => {
                                 setMenu(false);
                                 if (!confirm(say({ vi: `Gỡ ${bot.name} khỏi Flowie? Thư mục vẫn được giữ.`, en: `Remove ${bot.name} from Flowie? Its folder is kept.` }))) return;
                                 void api.bots.remove(bot.id).then(() => {
                                    useApp.setState({ view: 'workspace', botId: undefined });
                                    refreshBots();
                                 }, showProblem);
                              }}
                           >
                              {say({ vi: 'Gỡ bot', en: 'Remove bot' })}
                           </MenuItem>
                        </Popover>
                     </div>
                  </div>

                  <div data-bot-items>
                     {!!needsYou.length && (
                        <Section title={say({ vi: 'Cần bạn', en: 'Needs you' })}>
                           {needsYou.map((item) => (
                              <NeedsYou
                                 key={item.number}
                                 bot={bot}
                                 item={item}
                                 open={answering === item.number}
                                 text={drafts[item.number] ?? ''}
                                 onText={(text) => setDrafts((all) => ({ ...all, [item.number]: text }))}
                                 onToggle={() => setAnswering(answering === item.number ? undefined : item.number)}
                                 onDetail={() => setDetail(item.number)}
                              />
                           ))}
                        </Section>
                     )}
                     {!!open.length && (
                        <Section title={say({ vi: 'Đang mở', en: 'Open' })}>
                           {open.map((item) => (
                              <OpenItem key={item.number} item={item} onDetail={() => setDetail(item.number)} />
                           ))}
                        </Section>
                     )}
                     {showClosed && !!closed.length && (
                        <Section title={say({ vi: 'Đã đóng', en: 'Closed' })}>
                           {(allClosed ? closed : closed.slice(0, CLOSED_SHOWN)).map((item) => (
                              <button key={item.number} type="button" className={row} data-item={item.number} data-item-closed onClick={() => setDetail(item.number)}>
                                 {item.status === 'done' ? (
                                    <CircleCheck className="size-3.5 shrink-0 text-agent-done" />
                                 ) : (
                                    <CircleX className="size-3.5 shrink-0 text-muted-foreground" />
                                 )}
                                 <span className="shrink-0 text-muted-foreground tabular-nums">#{item.number}</span>
                                 <span className="min-w-0 flex-1 truncate text-muted-foreground" title={item.title}>
                                    {item.title}
                                 </span>
                                 <span className={aside}>{shortTimeAgo(item.closedAt ?? item.updatedAt)}</span>
                              </button>
                           ))}
                           {!allClosed && closed.length > CLOSED_SHOWN && (
                              <button type="button" className={cn(row, 'pl-7 text-xs text-muted-foreground')} onClick={() => setAllClosed(true)}>
                                 {say({ vi: `Xem tất cả (${closed.length})`, en: `Show all (${closed.length})` })}
                              </button>
                           )}
                        </Section>
                     )}
                  </div>

                  <ItemDetail item={bot.items.find(({ number }) => number === detail)} onClose={() => setDetail(undefined)} />

                  <Section title="Project">
                     <div className="relative">
                        <button type="button" className={row} onClick={() => setProjects(!projects)}>
                           <span
                              className="inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] text-[10px] font-semibold"
                              style={
                                 color
                                    ? { color, background: `color-mix(in srgb, ${color} 20%, transparent)` }
                                    : { background: 'color-mix(in srgb, var(--foreground) 8%, transparent)' }
                              }
                           >
                              {bot.project ? projectMonogram(bot.project) : '+'}
                           </span>
                           <span className={cn('min-w-0 truncate', !bot.project && 'text-muted-foreground')}>
                              {bot.project || say({ vi: 'Chọn dự án', en: 'Choose a project' })}
                           </span>
                        </button>
                        <Popover open={projects} onClose={() => setProjects(false)} className="top-8 left-0">
                           {listings.map(({ repo }) => (
                              <MenuItem
                                 key={repo.id}
                                 onClick={() => {
                                    setProjects(false);
                                    void api.bots.update(bot.id, { project: repo.displayName }).then(refreshBots, showProblem);
                                 }}
                              >
                                 {repo.displayName}
                              </MenuItem>
                           ))}
                           {bot.project && (
                              <MenuItem
                                 onClick={() => {
                                    setProjects(false);
                                    void api.bots.update(bot.id, { project: '' }).then(refreshBots, showProblem);
                                 }}
                              >
                                 {say({ vi: 'Bỏ dự án', en: 'No project' })}
                              </MenuItem>
                           )}
                        </Popover>
                     </div>
                  </Section>

                  <Section title="Automations">
                     <div className={cn(row, 'hover:bg-transparent')} data-automation="tidy">
                        <Moon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">Tidy memory</span>
                        <span className={aside} title={bot.tidy.lastError}>
                           {bot.tidy.running ? say({ vi: 'đang chạy', en: 'running' }) : bot.tidy.on ? bot.tidy.at : say({ vi: 'tắt', en: 'off' })}
                        </span>
                     </div>
                     <div className={cn(row, 'group hover:bg-transparent')} data-automation="look">
                        <Eye className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">Look around</span>
                        {bot.look.running ? (
                           <span className="shrink-0 text-xs text-agent-working">{say({ vi: 'đang chạy', en: 'running' })}</span>
                        ) : (
                           <>
                              {/* Shown on hover or keyboard focus only, as in Orca; always in the DOM so Tab reaches it.
                                  VI: Chỉ hiện khi rê chuột hoặc focus bàn phím, như Orca; luôn có trong DOM để Tab tới được. */}
                              <button
                                 type="button"
                                 className={cn(
                                    'shrink-0 rounded-full border border-border bg-background px-2 text-xs leading-5 opacity-0 shadow-xs group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-foreground/5',
                                    ring
                                 )}
                                 onClick={() => void api.bots.lookNow(bot.id).then(refreshBots, showProblem)}
                              >
                                 Look now
                              </button>
                              <span className={aside}>{bot.look.on ? shortSchedule(bot.lookNextAt) : say({ vi: 'tắt', en: 'off' })}</span>
                           </>
                        )}
                     </div>
                     {bot.automations.map((automation) => (
                        <div key={automation.id} className={cn(row, 'hover:bg-transparent')} data-automation={automation.name}>
                           <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
                           <span className="min-w-0 flex-1 truncate" title={automation.name}>
                              {automation.name}
                           </span>
                           <span className={aside}>{automation.enabled ? shortSchedule(automation.nextRunAt) : say({ vi: 'tắt', en: 'off' })}</span>
                        </div>
                     ))}
                     <div className="mt-0.5 pr-1.5 pl-7.5 text-xs text-muted-foreground">
                        {say({
                           vi: `Nhờ ${bot.name} trong chat để chạy việc theo lịch hoặc khi có chuyện xảy ra.`,
                           en: `Ask ${bot.name} in chat to run something on a schedule or when something happens.`,
                        })}
                     </div>
                  </Section>

                  <Section title="Suggestions">
                     {bot.suggestions.length ? (
                        <div data-suggestions>
                           {bot.suggestions.map((suggestion) => (
                              <SuggestionRow key={suggestion.id} suggestion={suggestion} onChat={onChat} />
                           ))}
                        </div>
                     ) : (
                        <div className="px-1.5 text-xs text-muted-foreground">
                           {say({ vi: 'Look around sẽ gợi ý việc tiếp theo ở đây.', en: 'Look around suggests next steps here.' })}
                        </div>
                     )}
                  </Section>
               </>
            )}
         </div>
      </aside>
   );
}

// An open item that is not waiting on the owner: a dot by status (amber working, blue waiting on something
// else, grey planned), its number and title, and when it last moved or "stale". A Waiting item also says
// what it waits for, as one short line (DTD-1738).
// VI: Việc đang mở không chờ chủ: chấm theo trạng thái (vàng đang làm, xanh chờ việc khác, xám đã lên kế hoạch),
// VI: số và tiêu đề, và lần cập nhật cuối hoặc "nằm im". Việc Waiting nói thêm đang chờ gì, một dòng ngắn (DTD-1738).
function OpenItem({ item, onDetail }: { item: Item; onDetail: () => void }) {
   const say = useSay();
   const waitFor = item.status === 'waiting' ? waitingOn(item.note) : '';
   return (
      <button
         type="button"
         className={cn(row, 'flex-wrap')}
         data-item={item.number}
         data-status={item.status}
         title={say(STATUS_WORDS[item.status as keyof typeof STATUS_WORDS])}
         onClick={onDetail}
      >
         <span
            className={cn(
               'size-2 shrink-0 rounded-full',
               item.status === 'working' ? 'bg-agent-working' : item.status === 'waiting' ? 'bg-unread' : 'bg-foreground/25'
            )}
         />
         <span className="shrink-0 text-muted-foreground tabular-nums">#{item.number}</span>
         <span className="min-w-0 flex-1 truncate">{item.title}</span>
         <span className={aside}>{item.stale ? say({ vi: 'nằm im', en: 'stale' }) : shortTimeAgo(item.updatedAt)}</span>
         {waitFor && (
            <span className="-mt-1 mb-0.5 basis-full truncate pl-4 text-2xs text-muted-foreground" data-waiting-on>
               {say({ vi: 'Chờ', en: 'Waiting for' })}: {waitFor}
            </span>
         )}
      </button>
   );
}

// An item that needs the owner, as one row; the row opens its question, its options as buttons and a written
// answer just below it, so answering stays one click away. The written answer is the column's draft (`text`),
// so it survives a look at the Chats tab; it is cleared once the bot has the answer, and kept when sending fails.
// VI: Việc cần chủ, thành một dòng; bấm dòng thì bung ngay bên dưới câu hỏi, các lựa chọn thành nút và ô trả lời,
// VI: để trả lời vẫn chỉ cách một cú bấm. Câu trả lời đang viết là nháp của cột (`text`), nên còn nguyên khi xem
// VI: tab Chats; nháp bị xóa khi bot đã nhận câu trả lời, và được giữ khi gửi lỗi.
function NeedsYou({
   bot,
   item,
   open,
   text,
   onText,
   onToggle,
   onDetail,
}: {
   bot: BotView;
   item: Item;
   open: boolean;
   text: string;
   onText: (text: string) => void;
   onToggle: () => void;
   onDetail: () => void;
}) {
   const say = useSay();
   const answer = (words: string) => void api.bots.answer(bot.id, item.number, words).then(refreshBots, showProblem);
   return (
      <div data-needs-you={item.number}>
         <button type="button" className={row} aria-expanded={open} onClick={onToggle}>
            <span className="size-2 shrink-0 rounded-full bg-agent-question" />
            <span className="shrink-0 text-muted-foreground tabular-nums">#{item.number}</span>
            <span className="min-w-0 flex-1 truncate" title={item.title}>
               {item.title}
            </span>
            <span className={aside}>{shortTimeAgo(item.updatedAt)}</span>
         </button>
         {open && (
            <div className="flex flex-col gap-1.5 pt-1 pr-1.5 pb-2 pl-6 text-[13px]">
               {item.ask && <div>{item.ask}</div>}
               {!!item.options?.length && (
                  <div className="flex flex-wrap gap-1">
                     {item.options.map((option, index) => (
                        <Button key={option} className="h-7" primary={item.recommended === index + 1} onClick={() => answer(option.split('|')[0].trim())}>
                           {option.split('|')[0].trim()}
                        </Button>
                     ))}
                  </div>
               )}
               <form
                  className="flex gap-1"
                  onSubmit={(event) => {
                     event.preventDefault();
                     if (!text.trim()) return;
                     void api.bots.answer(bot.id, item.number, text).then(() => {
                        onText('');
                        refreshBots();
                     }, showProblem);
                  }}
               >
                  <input
                     value={text}
                     onChange={(event) => onText(event.target.value)}
                     placeholder={say({ vi: 'Trả lời…', en: 'Answer…' })}
                     className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-[13px]"
                  />
                  <Button className="h-7" type="submit">
                     {say({ vi: 'Gửi', en: 'Send' })}
                  </Button>
               </form>
               <button type="button" className={cn('self-start text-xs text-muted-foreground hover:text-foreground hover:underline', ring)} data-item-open onClick={onDetail}>
                  {say({ vi: 'Chi tiết', en: 'Details' })}
               </button>
            </div>
         )}
      </div>
   );
}

// One suggestion as one line with a dot on the right. Hover or keyboard focus lights the row and swaps the dot
// for Start and Dismiss over a fade, so the cut text runs under them without a hard edge; the fade is the
// lit row's own colour, mixed from the theme, so it holds in Light and Dark. The why is the title's tooltip for
// the mouse; for the keyboard, focus on Start or Dismiss shows it as a line under the row, and screen readers
// hear each button with the suggestion's title in its name and the why as its description, so a list of
// suggestions does not read as "Start, Dismiss, Start, Dismiss".
// VI: Một gợi ý thành một dòng với chấm bên phải. Rê chuột hoặc focus bàn phím làm sáng dòng và thay chấm bằng
// VI: Start và Dismiss trên một dải mờ, để chữ bị cắt chạy xuống dưới mà không có mép cứng; dải mờ đúng màu dòng
// VI: đang sáng, pha từ theme, nên đúng ở cả Light và Dark. Với chuột, lý do (why) là tooltip của tiêu đề; với
// VI: bàn phím, focus vào Start hoặc Dismiss hiện lý do thành một dòng dưới gợi ý, và trình đọc màn hình đọc mỗi
// VI: nút kèm tiêu đề gợi ý trong tên và lý do làm mô tả, để danh sách không chỉ nghe "Start, Dismiss" lặp lại.
function SuggestionRow({ suggestion, onChat }: { suggestion: BotView['suggestions'][number]; onChat: (chatId: string) => void }) {
   const say = useSay();
   const why = useId();
   const lit = 'color-mix(in srgb, var(--foreground) 5%, var(--background))';
   const dismiss = say({ vi: 'Bỏ qua', en: 'Dismiss' });
   return (
      <div className="group rounded-md text-[13px] focus-within:bg-foreground/5 hover:bg-foreground/5" data-suggestion={suggestion.title}>
         <div className="relative flex min-h-8 items-center gap-2 pr-2 pl-7.5">
            <span className="min-w-0 flex-1 truncate" title={suggestion.why ? `${suggestion.title} — ${suggestion.why}` : suggestion.title}>
               {suggestion.title}
            </span>
            <span className="size-1.5 shrink-0 rounded-full bg-foreground group-focus-within:opacity-0 group-hover:opacity-0" />
            <div
               className="absolute inset-y-0 right-0 flex items-center gap-1 rounded-r-md pr-1.5 pl-10 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
               style={{ background: `linear-gradient(to left, ${lit} 70%, transparent)` }}
            >
               <button
                  type="button"
                  aria-label={`Start: ${suggestion.title}`}
                  aria-describedby={suggestion.why ? why : undefined}
                  className={cn('h-6 rounded-full border border-border bg-background px-2.5 text-xs font-medium shadow-xs hover:bg-foreground/5', ring)}
                  onClick={() =>
                     void api.bots.startSuggestion(suggestion.id).then(({ chatId }) => {
                        onChat(chatId);
                        refreshBots();
                     }, showProblem)
                  }
               >
                  Start
               </button>
               <button
                  type="button"
                  aria-label={`${dismiss}: ${suggestion.title}`}
                  aria-describedby={suggestion.why ? why : undefined}
                  title={dismiss}
                  className={cn('inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/8 hover:text-foreground', ring)}
                  onClick={() => void api.bots.dismissSuggestion(suggestion.id).then(refreshBots, showProblem)}
               >
                  <X className="size-3.5" />
               </button>
            </div>
         </div>
         {suggestion.why && (
            <p id={why} role="tooltip" className="hidden pr-2 pb-1.5 pl-7.5 text-xs text-muted-foreground group-has-[:focus-visible]:block" data-suggestion-why>
               {suggestion.why}
            </p>
         )}
      </div>
   );
}

const ITEM_STATUS = {
   planned: { vi: 'Đã lên kế hoạch', en: 'Planned' },
   working: { vi: 'Đang làm', en: 'In progress' },
   waiting: { vi: 'Đang chờ', en: 'Waiting' },
   needs_you: { vi: 'Cần bạn', en: 'Needs you' },
   done: { vi: 'Xong', en: 'Done' },
   canceled: { vi: 'Đã hủy', en: 'Canceled' },
};

// One item in full: its whole title, description, what counts as done, what it waits for and the notes over
// time. The texts are drawn as the chat draws them, so links and PR or URL references open.
// VI: Một việc đầy đủ: tiêu đề cả câu, mô tả, khi nào coi là xong, đang chờ gì và các ghi chú theo thời gian.
// VI: Nội dung vẽ như chat vẽ nên link và mã PR hoặc URL bấm được.
function ItemDetail({ item, onClose }: { item?: BotView['items'][number]; onClose: () => void }) {
   const say = useSay();
   const part = (label: string, text?: string) =>
      text?.trim() ? (
         <section>
            <div className="text-2xs font-semibold text-muted-foreground uppercase">{label}</div>
            <Markdown text={text} />
         </section>
      ) : null;
   return (
      <Dialog open={!!item} onClose={onClose}>
         {item && (
            <div className="flex flex-col gap-3 text-[13px]" data-item-detail={item.number}>
               <div>
                  <div className="text-2xs text-muted-foreground">
                     #{item.number} · {say(ITEM_STATUS[item.status])}
                     {item.stale && ` · ${say({ vi: 'nằm im', en: 'stale' })}`}
                  </div>
                  <h2 className="text-base font-semibold break-words">{item.title}</h2>
               </div>
               {part(say({ vi: 'Mô tả', en: 'Description' }), item.description)}
               {part(say({ vi: 'Khi nào coi là xong', en: 'Done when' }), item.doneMeans)}
               {part(item.status === 'waiting' ? say({ vi: 'Đang chờ', en: 'Waiting for' }) : say({ vi: 'Ghi chú', en: 'Note' }), item.note)}
               {!!item.comments.length && (
                  <section>
                     <div className="text-2xs font-semibold text-muted-foreground uppercase">{say({ vi: 'Ghi chú theo thời gian', en: 'Notes over time' })}</div>
                     <div className="mt-1 flex flex-col gap-2">
                        {item.comments.map((comment, at) => (
                           <div key={`${at}-${comment.at}`} data-item-comment>
                              <div className="text-2xs text-muted-foreground">
                                 {comment.by === 'bot' ? say({ vi: 'Bot', en: 'Bot' }) : say({ vi: 'Bạn', en: 'You' })} · {new Date(comment.at).toLocaleString()}
                              </div>
                              <Markdown text={comment.text} />
                           </div>
                        ))}
                     </div>
                  </section>
               )}
               <div className="flex justify-end">
                  <Button onClick={onClose}>{say({ vi: 'Đóng', en: 'Close' })}</Button>
               </div>
            </div>
         )}
      </Dialog>
   );
}

// The apps a connector will reach, as Orca's empty state shows them. VI: Các app connector sẽ nối tới, như trạng thái trống của Orca.
const CONNECTOR_APPS = [
   { name: 'Slack', icon: Slack },
   { name: 'Telegram', icon: Send },
   { name: 'Google', icon: Chrome },
   { name: 'Gmail', icon: Mail },
   { name: 'Figma', icon: Figma },
   { name: 'GitHub', icon: Github },
];

// Connectors as an empty state only: no connector exists yet, so "Add a connector" says it is coming instead of
// opening a form that could not save anything.
// VI: Connectors chỉ là trạng thái trống: chưa có connector nào, nên "Add a connector" báo sắp có thay vì mở một
// VI: form không lưu được gì.
function Connectors({ bot }: { bot: BotView }) {
   const say = useSay();
   const [asked, setAsked] = useState(false);
   return (
      <div className="flex flex-col items-center gap-3 px-2 pt-6 text-center" data-bot-connectors>
         <div className="flex gap-2">
            {CONNECTOR_APPS.map(({ name, icon: Icon }) => (
               <span key={name} title={name} className="inline-flex size-8 items-center justify-center rounded-lg border border-border">
                  <Icon className="size-4" />
               </span>
            ))}
         </div>
         <p className="m-0 text-[13px] text-muted-foreground">
            {say({
               vi: `Gọi ${bot.name} từ Slack, GitHub và Linear. Kết nối Google và các app khác để bot dùng.`,
               en: `Reach ${bot.name} in Slack, GitHub and Linear. Connect Google and other apps it can use.`,
            })}
         </p>
         <Button primary onClick={() => setAsked(true)}>
            <Plus className="size-4" />
            {say({ vi: 'Thêm connector', en: 'Add a connector' })}
         </Button>
         {asked && (
            <p className="m-0 text-xs text-muted-foreground" role="status">
               {say({ vi: 'Connector sắp có.', en: 'Connectors are coming soon.' })}
            </p>
         )}
      </div>
   );
}

// The Chats tab: a search over chats and workers, then each chat (folded by its header) with its last line and
// time, and under it every worker it started with its state and how long it ran; a running worker counts to now.
// VI: Tab Chats: ô tìm chat và worker, rồi mỗi chat (gập bằng dòng tiêu đề) với dòng cuối và thời gian, bên dưới là
// VI: mọi worker chat đó đã mở cùng trạng thái và thời gian chạy; worker đang chạy tính tới hiện tại.
function Chats({ bot, onChat }: { bot: BotView; onChat: (chatId: string) => void }) {
   const say = useSay();
   const workers = useBots((state) => state.workers);
   const [query, setQuery] = useState('');
   const [folded, setFolded] = useState<Record<string, boolean>>({});
   const [all, setAll] = useState<Record<string, boolean>>({});
   // Only the Home Chat has a last line in BotView; the others show their title alone.
   // VI: Chỉ Home Chat có dòng cuối trong BotView; các chat khác chỉ hiện tiêu đề.
   const chats = bot.chats
      .filter(({ ended, kind }) => !ended && (kind === 'home' || kind === 'chat' || kind === 'automation'))
      .map((chat) =>
         chat.kind === 'home'
            ? { ...chat, title: 'Home Chat', preview: bot.lastText, at: bot.lastActivityAt }
            : { ...chat, preview: undefined, at: chat.createdAt }
      );
   const groups = chatGroups(chats, workers, query);
   // A running worker's time is redrawn every second. VI: Thời gian của worker đang chạy được vẽ lại mỗi giây.
   useTicking(groups.some(({ workers: under }) => under.some(({ status }) => status === 'running')));
   const now = Date.now();
   return (
      <div className="flex flex-col gap-2" data-bot-chats>
         <label className="flex h-8 items-center gap-2 rounded-md border border-border px-2 focus-within:border-ring">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <input
               value={query}
               onChange={(event) => setQuery(event.target.value)}
               placeholder={say({ vi: 'Tìm chat và worker', en: 'Search chats and workers' })}
               className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
            />
         </label>
         {!groups.length && <div className="px-1.5 text-xs text-muted-foreground">{say({ vi: 'Không tìm thấy.', en: 'Nothing found.' })}</div>}
         {groups.map(({ chat, workers: under }) => {
            const open = !folded[chat.chatId] || !!query.trim();
            const shown = all[chat.chatId] ? under : under.slice(0, WORKERS_SHOWN);
            return (
               <section key={chat.chatId}>
                  <div className="flex items-start gap-0.5">
                     <IconButton
                        label={open ? say({ vi: 'Thu gọn', en: 'Collapse' }) : say({ vi: 'Mở rộng', en: 'Expand' })}
                        className="size-6"
                        onClick={() => setFolded((was) => ({ ...was, [chat.chatId]: open }))}
                     >
                        {open ? <ChevronDown /> : <ChevronRight />}
                     </IconButton>
                     <button
                        type="button"
                        className={cn('flex min-w-0 flex-1 flex-col rounded-md px-1 py-0.5 text-left hover:bg-foreground/5', ring)}
                        data-home-chat={chat.title}
                        onClick={() => onChat(chat.chatId)}
                     >
                        <span className="flex w-full items-center gap-2 text-[13px] font-medium">
                           {chat.kind === 'automation' && <CalendarClock className="size-3.5 shrink-0 text-muted-foreground" />}
                           {chat.kind === 'chat' && <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />}
                           <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                           <span className={aside}>{shortTimeAgo(chat.at)}</span>
                        </span>
                        {chat.preview && <span className="w-full truncate text-xs text-muted-foreground">{chat.preview}</span>}
                     </button>
                  </div>
                  {open &&
                     shown.map((worker) => {
                        const ran = ranFor(worker, now);
                        return (
                           <button
                              key={worker.id}
                              type="button"
                              className={cn(row, 'pl-7')}
                              data-bot-worker={worker.id}
                              title={worker.task}
                              onClick={() => void showWorkerChat(worker)}
                           >
                              <StatusGlyph state={worker.status === 'running' ? 'working' : worker.status === 'destroyed' ? 'inactive' : 'done'} />
                              <span className="min-w-0 flex-1 truncate">{worker.name}</span>
                              <span className={aside}>{ran === undefined ? '' : took(ran)}</span>
                           </button>
                        );
                     })}
                  {open && under.length > shown.length && (
                     <button type="button" className={cn(row, 'pl-7 text-xs text-muted-foreground')} onClick={() => setAll((was) => ({ ...was, [chat.chatId]: true }))}>
                        {say({ vi: `Xem thêm ${under.length - shown.length}`, en: `Show ${under.length - shown.length} more` })}
                     </button>
                  )}
               </section>
            );
         })}
      </div>
   );
}

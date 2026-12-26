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
   ArrowLeft,
   ArrowRightLeft,
   ArrowUp,
   CalendarClock,
   Check,
   ChevronDown,
   ChevronRight,
   ChevronUp,
   Chrome,
   CircleAlert,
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
   Star,
   X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { boundRepo, type BotView, type ItemQuestion } from '../ai/bot-types';
import { BotSettings } from './BotSettings';
import { BotTile } from './BotTile';
import { Markdown, OpenFile } from './chat/Markdown';
import { api } from './api';
import { partitionBotItems, projectMonogram, questionsOf, repoLabel, shortSchedule, waitingOn } from './bot-items';
import { botMood } from './bot-mood';
import { leavePage, refreshBots, showItem, useBots } from './bot-store';
import { chatGroups, givenWorkers, itemTimeline, type ItemEntry } from './bot-workers';
import { ranFor, waitsFor } from './worker-tree';
import { useWorkers } from './workers';
import { took } from './chat/activity';
import { OfferRow } from './OfferCard';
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

export function BotHome({
   bot,
   floating,
   onChat,
}: {
   bot: BotView;
   // Drawn over the chat, on a page too narrow for both. VI: Vẽ đè lên chat, khi trang quá hẹp cho cả hai.
   floating?: boolean;
   onChat: (chatId: string) => void;
}) {
   const say = useSay();
   const listings = useApp((state) => state.listings);
   const all = useBots((state) => state.bots);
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
   // An item opened from another bot's column (`showItem`). VI: Item được mở từ cột của bot khác (`showItem`).
   const opening = useApp((state) => state.botItem);
   useEffect(() => {
      if (opening?.botId !== bot.id) return;
      setTab('home');
      setDetail(opening.number);
      useApp.setState({ botItem: undefined, botSettings: undefined });
   }, [opening, bot.id]);
   // The bot's Settings, shown in the Home tab in place of the list. VI: Settings của bot, hiện trong tab Home thay cho danh sách.
   const settings = useApp((state) => state.botSettings === bot.id);
   const setSettings = (on: boolean) => useApp.setState({ botSettings: on ? bot.id : undefined });
   useEffect(() => () => useApp.setState((state) => (state.botSettings === bot.id ? { botSettings: undefined } : {})), []);
   const shownItem = bot.items.find(({ number }) => number === detail);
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
   const repos = listings.map(({ repo }) => repo);
   const bound = boundRepo(repos, bot.project, navigator.userAgent.includes('Windows'));
   const color = typeof bound === 'object' ? bound.badgeColor : undefined;
   const projectName =
      typeof bound === 'object' ? repoLabel(repos, bound) : bound === 'ambiguous' ? `${say({ vi: 'Không rõ', en: 'Ambiguous' })}: ${bot.project}` : bot.project;
   const tabClass = (on: boolean) =>
      cn('flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px]', ring, on ? 'bg-foreground/9' : 'text-muted-foreground hover:bg-foreground/5');
   return (
      <aside
         className={cn(
            'flex w-[360px] max-w-full shrink-0 flex-col border-l border-border',
            floating && 'absolute top-9 right-0 bottom-0 z-30 bg-background shadow-floating'
         )}
         data-bot-home
         data-floating={floating || undefined}
      >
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
                  title={label}
                  className={tabClass(tab === id)}
                  onClick={() => setTab(id)}
               >
                  <Icon className="size-3.5" />
                  <span className="@max-[380px]/tile:sr-only">{label}</span>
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
            ) : settings ? (
               <BotSettings
                  bot={bot}
                  onClose={() => setSettings(false)}
                  onConnectors={() => {
                     setSettings(false);
                     setTab('connectors');
                  }}
               />
            ) : shownItem ? (
               <ItemDetail
                  bot={bot}
                  item={shownItem}
                  text={drafts[shownItem.number] ?? ''}
                  onText={(text) => setDrafts((all) => ({ ...all, [shownItem.number]: text }))}
                  onClose={() => setDetail(undefined)}
               />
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
                     <IconButton label="Settings" onClick={() => setSettings(true)}>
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
                                    leavePage('bot', bot.id);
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
                     {bot.offers.some(({ status }) => status === 'open') && (
                        <Section title={say({ vi: 'Đề xuất bot mới', en: 'New bots offered' })}>
                           {bot.offers
                              .filter(({ status }) => status === 'open')
                              .map((offer) => (
                                 <OfferRow key={offer.id} offer={offer} />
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
                              <button
                                 key={item.number}
                                 type="button"
                                 className={row}
                                 data-item={item.number}
                                 data-item-closed
                                 data-item-given={item.to && `${item.to.name} #${item.to.number}`}
                                 onClick={() => (item.to && holderOf(all, item.to) ? showItem(item.to) : setDetail(item.number))}
                              >
                                 {item.to ? (
                                    <ArrowRightLeft className="size-3.5 shrink-0 text-muted-foreground" />
                                 ) : item.status === 'done' ? (
                                    <CircleCheck className="size-3.5 shrink-0 text-agent-done" />
                                 ) : (
                                    <CircleX className="size-3.5 shrink-0 text-muted-foreground" />
                                 )}
                                 <span className="shrink-0 text-muted-foreground tabular-nums">#{item.number}</span>
                                 <span className="min-w-0 flex-1 truncate text-muted-foreground" title={item.title}>
                                    {item.title}
                                 </span>
                                 {item.to ? (
                                    <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">
                                       → {item.to.name} #{item.to.number}
                                    </span>
                                 ) : (
                                    <span className={aside}>{shortTimeAgo(item.closedAt ?? item.updatedAt)}</span>
                                 )}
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
                              {bot.project ? projectMonogram(typeof bound === 'object' ? bound.displayName : bot.project) : '+'}
                           </span>
                           <span className={cn('min-w-0 truncate', !bot.project && 'text-muted-foreground')}>
                              {projectName || say({ vi: 'Chọn dự án', en: 'Choose a project' })}
                           </span>
                        </button>
                        <Popover open={projects} onClose={() => setProjects(false)} className="top-8 left-0">
                           {listings.map(({ repo }) => (
                              <MenuItem
                                 key={repo.id}
                                 onClick={() => {
                                    setProjects(false);
                                    void api.bots.update(bot.id, { project: repo.path }).then(refreshBots, showProblem);
                                 }}
                              >
                                 {repoLabel(repos, repo)}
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
               <Answer bot={bot} item={item} text={text} onText={onText} />
               <button type="button" className={cn('self-start text-xs text-muted-foreground hover:text-foreground hover:underline', ring)} data-item-open onClick={onDetail}>
                  {say({ vi: 'Chi tiết', en: 'Details' })}
               </button>
            </div>
         )}
      </div>
   );
}

// What a Needs you item asks, its options (the recommended one stands out) and a box for any other answer, which
// keeps a half-written answer in the column's drafts. Used under the item's row and on its detail's card.
// VI: Câu item Cần bạn hỏi, các lựa chọn (lựa chọn gợi ý nổi bật) và ô cho câu trả lời khác, giữ câu viết dở trong
// VI: nháp của cột. Dùng dưới dòng của item và trên thẻ trong chi tiết của nó.
export function Answer({ bot, item, text, onText }: { bot: BotView; item: Item; text: string; onText: (text: string) => void }) {
   const say = useSay();
   // Bound to the question shown, once: nothing more is sent while an answer is on its way.
   // VI: Buộc vào câu đang hiện, một lần: không gửi thêm gì khi một câu trả lời đang đi.
   const [busy, setBusy] = useState(false);
   const inFlight = useRef(false);
   const shown = questionsOf(item).findIndex(({ answer, skipped }) => answer === undefined && !skipped);
   const answer = (words: string, done?: () => void) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      void api.bots
         .answer(bot.id, item.number, words, Math.max(0, shown), item.askedAt ?? 0)
         .then(() => {
            done?.();
            refreshBots();
         }, showProblem)
         .finally(() => {
            inFlight.current = false;
            setBusy(false);
         });
   };
   return (
      <>
         {item.ask && <div>{item.ask}</div>}
         {!!item.options?.length && (
            <div className="flex flex-wrap gap-1">
               {item.options.map((option, index) => (
                  <Button key={option} className="h-7" primary={item.recommended === index + 1} disabled={busy} onClick={() => answer(option.split('|')[0].trim())}>
                     {option.split('|')[0].trim()}
                  </Button>
               ))}
            </div>
         )}
         <form
            className="flex gap-1"
            onSubmit={(event) => {
               event.preventDefault();
               if (text.trim()) answer(text, () => onText(''));
            }}
         >
            <input
               value={text}
               onChange={(event) => onText(event.target.value)}
               placeholder={say({ vi: 'Trả lời…', en: 'Answer…' })}
               className="h-7 min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 text-[13px]"
            />
            <Button className="h-7" type="submit" disabled={busy}>
               {say({ vi: 'Gửi', en: 'Send' })}
            </Button>
         </form>
      </>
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
   // A mouse press leaves focus where it is: moving it would hide the why line shown on keyboard focus, and in a
   // short, scrolled column the rows would shift under the pointer between press and release, losing the click.
   // VI: Nhấn chuột giữ nguyên focus: đổi focus sẽ ẩn dòng lý do đang hiện khi focus bàn phím, và trong cột thấp đã
   // VI: cuộn, các dòng sẽ dịch dưới con trỏ giữa lúc nhấn và nhả, làm mất cú click.
   const keepFocus = (event: React.MouseEvent) => event.preventDefault();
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
                  onMouseDown={keepFocus}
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
                  onMouseDown={keepFocus}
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

// Status dots as the Home column draws them. VI: Chấm trạng thái như cột Home vẽ.
const STATUS_DOT = {
   planned: 'bg-foreground/25',
   working: 'bg-agent-working',
   waiting: 'bg-unread',
   needs_you: 'bg-agent-question',
   done: 'bg-agent-done',
   canceled: 'bg-muted-foreground/50',
};
// What the owner may move an item to; Needs you is the bot's to set, with its question.
// VI: Trạng thái chủ được chuyển item sang; Cần bạn là của bot đặt, kèm câu hỏi.
const MOVES = ['planned', 'working', 'waiting', 'done', 'canceled'] as const;
// "Dec 17, 11:47 AM", as Orca writes an item's times. VI: "Dec 17, 11:47 AM", như Orca ghi thời gian của item.
const when = (at: number) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// The bot that has an item given to or from another, while both are still there. VI: Bot đang giữ item được giao đi hay
// VI: nhận về, khi cả hai còn đó.
const holderOf = (bots: BotView[], place: { botId: string; number: number }) =>
   bots.find(({ id, items }) => id === place.botId && items.some(({ number }) => number === place.number));

// Who has the item, and giving it to another bot (DTD-1873): a menu of the other bots, then a dialog for the owner's
// words. An item that came from another bot, or went to one, links to it there.
// VI: Ai đang giữ item, và giao nó cho bot khác (DTD-1873): menu các bot khác, rồi hộp thoại cho lời của chủ. Item tới từ bot
// VI: khác, hay đã sang bot khác, có link tới item ở đó.
function Holder({ bot, item, running, once, busy }: { bot: BotView; item: Item; running: string[]; once: (request: () => Promise<void>, done?: () => void) => void; busy: boolean }) {
   const say = useSay();
   const bots = useBots((state) => state.bots);
   const [menu, setMenu] = useState(false);
   const [target, setTarget] = useState<BotView>();
   const [note, setNote] = useState('');
   const closed = item.status === 'done' || item.status === 'canceled';
   const others = bots.filter(({ id }) => id !== bot.id);
   const holder = (one: BotView) => (
      <>
         <BotTile name={one.name} picture={one.picture} url={one.pictureUrl} size="size-4" />
         <span className="min-w-0 truncate">{one.name}</span>
      </>
   );
   const link = (place: NonNullable<Item['from']>, words: string) =>
      holderOf(bots, place) ? (
         <button type="button" className={cn('min-w-0 truncate rounded-md text-left underline-offset-2 hover:underline', ring)} onClick={() => showItem(place)}>
            {words}
         </button>
      ) : (
         <span className="min-w-0 truncate">{words}</span>
      );
   const close = () => setTarget(undefined);
   const to = item.to;
   return (
      <>
         <dl className="m-0 grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1" data-item-holder>
            <dt className="text-muted-foreground">{say({ vi: 'Phụ trách', en: 'Assignee' })}</dt>
            <dd className="relative m-0 flex min-w-0">
               {to ? (
                  link(to, `${to.name} #${to.number}`)
               ) : closed || !others.length ? (
                  <span className="flex min-w-0 items-center gap-1.5">{holder(bot)}</span>
               ) : (
                  <button
                     type="button"
                     aria-haspopup="menu"
                     aria-expanded={menu}
                     className={cn('-ml-1 flex h-6 max-w-full items-center gap-1.5 rounded-md px-1 hover:bg-foreground/5', ring)}
                     onClick={() => setMenu(!menu)}
                  >
                     {holder(bot)}
                     <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
               )}
               <Popover open={menu} onClose={() => setMenu(false)} className="top-7 left-0 max-h-64 w-56 overflow-y-auto">
                  {[bot, ...others].map((one) => {
                     const off = one.active === false && one.id !== bot.id;
                     return (
                        <MenuItem
                           key={one.id}
                           disabled={off}
                           onClick={() => {
                              setMenu(false);
                              if (one.id === bot.id) return;
                              setNote('');
                              setTarget(one);
                           }}
                        >
                           {holder(one)}
                           {one.id === bot.id && <Check className="ml-auto" />}
                           {off && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{say({ vi: 'Đang tạm dừng', en: 'Paused' })}</span>}
                        </MenuItem>
                     );
                  })}
               </Popover>
            </dd>
            {item.from && (
               <>
                  <dt className="text-muted-foreground">{say({ vi: 'Trước đây', en: 'Before' })}</dt>
                  <dd className="m-0 flex min-w-0">{link(item.from, say({ vi: `#${item.from.number} của ${item.from.name}`, en: `#${item.from.number} of ${item.from.name}` }))}</dd>
               </>
            )}
         </dl>
         <Dialog open={!!target} onClose={close} width="w-[460px] max-w-[92vw]">
            {target && (
               <form
                  className="flex flex-col gap-3 text-[13px]"
                  data-give-item
                  // Escape closes this dialog only, not the item behind it. VI: Escape chỉ đóng hộp thoại này, không đóng item phía sau.
                  onKeyDown={(event) => {
                     if (event.key !== 'Escape') return;
                     event.stopPropagation();
                     close();
                  }}
                  onSubmit={(event) => {
                     event.preventDefault();
                     once(() => api.bots.giveItem(bot.id, item.number, target.id, note.trim() || undefined).then((place) => (close(), refreshBots(), showItem(place))));
                  }}
               >
                  <h2 className="m-0 text-base font-semibold break-words">{say({ vi: `Giao #${item.number} cho ${target.name}`, en: `Give #${item.number} to ${target.name}` })}</h2>
                  <div className="break-words text-muted-foreground">{item.title}</div>
                  <label className="flex flex-col gap-1">
                     <span className="text-xs font-semibold text-muted-foreground">{say({ vi: 'Lời bàn giao (có thể bỏ trống)', en: 'Hand-over note (optional)' })}</span>
                     <textarea
                        autoFocus
                        rows={4}
                        maxLength={4000}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        className="resize-none rounded-lg border border-border bg-foreground/3 px-2.5 py-2 text-[13px]"
                     />
                  </label>
                  {!!running.length && (
                     <div className="flex items-start gap-1.5 text-agent-question" data-give-running>
                        <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                        <span className="min-w-0 break-words">
                           {say({
                              vi: `Worker ${running.join(', ')} còn đang chạy cho item này. Nó vẫn chạy tiếp và báo về ${bot.name}.`,
                              en: `The worker ${running.join(', ')} still runs for this item. It goes on and reports to ${bot.name}.`,
                           })}
                        </span>
                     </div>
                  )}
                  <div className="text-muted-foreground">
                     {say({
                        vi: `${target.name} nhận item kèm mọi bình luận và bắt đầu làm ngay.`,
                        en: `${target.name} gets the item with every comment and starts on it now.`,
                     })}
                  </div>
                  <div className="flex justify-end gap-2">
                     <Button onClick={close}>{say({ vi: 'Hủy', en: 'Cancel' })}</Button>
                     <Button primary type="submit" disabled={busy}>
                        {say({ vi: 'Giao item', en: 'Give item' })}
                     </Button>
                  </div>
               </form>
            )}
         </Dialog>
      </>
   );
}

// One item in full, in the Home tab in place of the list, after Orca: "← Home", "#n" and the title, a status menu
// that moves the item at once, when it was made, a chip for each worker started on it, the description, what counts
// as done, what it waits for, then the timeline as cards (the bot's and the owner's notes, and "Worker finished"
// when a worker on it stops), and the question when it needs the owner. Links to files of the bot's home open in a
// tab beside the bot's chats; Escape goes back to Home.
// VI: Một việc đầy đủ, trong tab Home thay cho danh sách, theo Orca: "← Home", "#n" và tiêu đề, menu trạng thái đổi
// VI: item ngay, lúc tạo, một chip cho mỗi worker làm việc này, mô tả, khi nào coi là xong, đang chờ gì, rồi dòng thời
// VI: gian dạng thẻ (ghi chú của bot và của chủ, và "Worker finished" khi worker của nó dừng), và câu hỏi khi cần chủ.
// VI: Link tới file trong nhà bot mở thành tab cạnh các chat của bot; Escape quay về Home.
function ItemDetail({
   bot,
   item,
   text,
   onText,
   onClose,
}: {
   bot: BotView;
   item: Item;
   text: string;
   onText: (text: string) => void;
   onClose: () => void;
}) {
   const say = useSay();
   const workers = useWorkers((state) => state.workers);
   const bots = useBots((state) => state.bots);
   const [menu, setMenu] = useState(false);
   const [expanded, setExpanded] = useState<Record<number, boolean>>({});
   // The open questions and what the owner has picked for each, kept here so the card and the reply box share them;
   // they start again when the bot asks something new.
   // VI: Các câu hỏi đang mở và chủ đã chọn gì cho từng câu, giữ ở đây để thẻ và ô trả lời dùng chung; bắt đầu lại khi
   // VI: bot hỏi điều mới.
   const questions = item.status === 'needs_you' ? questionsOf(item) : [];
   // Everything about the questions the owner could see change: a new question, new options, or an answer given on
   // the phone; any of them starts the picks again from what is saved.
   // VI: Mọi điều chủ có thể thấy đổi ở câu hỏi: câu mới, lựa chọn mới, hay câu trả lời từ điện thoại; điều nào cũng làm
   // VI: phần đã chọn bắt đầu lại từ những gì đã lưu.
   const asked = JSON.stringify([item.askedAt, questions]);
   const version = item.askedAt ?? 0;
   const [sending, setSending] = useState(false);
   const picked = (): Record<number, Pick> =>
      Object.fromEntries(questions.flatMap((one, index) => (one.answer !== undefined || one.skipped ? [[index, { answer: one.answer, skipped: one.skipped }]] : [])));
   // The next question with nothing picked, after the one just picked; -1 once every question has an answer or a skip,
   // so all of them fold into their lines until one is opened again.
   // VI: Câu kế tiếp chưa chọn gì, sau câu vừa chọn; -1 khi mọi câu đã có câu trả lời hay bỏ qua, để tất cả gập thành
   // VI: dòng cho tới khi một câu được mở lại.
   const firstOpen = (all: Record<number, Pick>, after = -1) => {
      const open = questions.map((_, index) => index).filter((index) => !all[index]);
      return open.find((index) => index > after) ?? open[0] ?? -1;
   };
   const [picks, setPicks] = useState(picked);
   const [current, setCurrent] = useState(() => firstOpen(picked()));
   const [replying, setReplying] = useState(true);
   useEffect(() => {
      const start = picked();
      setPicks(start);
      setCurrent(firstOpen(start));
      setReplying(true);
   }, [asked]);
   const pick = (index: number, one: Pick) => {
      const next = { ...picks, [index]: one };
      setPicks(next);
      setCurrent(firstOpen(next, index));
   };
   // One request at a time: a second click or Enter while one is on its way does nothing, and the daemon refuses a
   // send for questions already answered.
   // VI: Mỗi lần một yêu cầu: bấm hay Enter lần hai khi yêu cầu đang đi không làm gì, và daemon từ chối lần gửi cho bộ
   // VI: câu đã được trả lời.
   const inFlight = useRef(false);
   const once = (request: () => Promise<void>, done?: () => void) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setSending(true);
      void request()
         .then(() => {
            done?.();
            refreshBots();
         }, showProblem)
         .finally(() => {
            inFlight.current = false;
            setSending(false);
         });
   };
   // Send goes only when every question has its own outcome: an option, Other words or Skip.
   // VI: Send chỉ gửi khi mọi câu đã có kết quả riêng: một lựa chọn, chữ Other hay Skip.
   const decided = questions.every((_, index) => picks[index]);
   const send = () => {
      if (!decided) return;
      once(
         () =>
            questions.length === 1
               ? api.bots.answer(bot.id, item.number, picks[0].answer ?? '', 0, version)
               : api.bots.answerQuestions(
                    bot.id,
                    item.number,
                    questions.map((_, index) => (picks[index].skipped ? { skip: true as const } : { answer: picks[index].answer! })),
                    version
                 ),
         () => setPicks({})
      );
   };
   // A number picks that option of the question replied to, other words answer it; one question is sent at once.
   // Without a question (× pressed, or none open) the words are a comment on the item and answer nothing.
   // VI: Một con số chọn lựa chọn đó của câu đang trả lời, chữ khác là câu trả lời; một câu hỏi thì gửi ngay. Không có
   // VI: câu hỏi (đã bấm ×, hay không còn câu mở) thì chữ là ghi chú trên item và không trả lời câu nào.
   const reply = (words: string) => {
      const question = replying ? questions[current] : undefined;
      if (!question) return once(() => api.bots.comment(bot.id, item.number, words), () => onText(''));
      const options = (question.options ?? []).map(labelOf);
      const number = Number(words);
      const answer = Number.isInteger(number) && number >= 1 && number <= options.length ? options[number - 1] : words;
      if (questions.length > 1) {
         onText('');
         return pick(current, { answer });
      }
      once(() => api.bots.answer(bot.id, item.number, answer, 0, version), () => onText(''));
   };
   const back = useRef<HTMLButtonElement>(null);
   // Focus starts on "← Home", so the keyboard is in the detail and Escape reaches it.
   // VI: Focus bắt đầu ở "← Home", để bàn phím ở trong chi tiết và Escape tới được.
   useEffect(() => back.current?.focus(), [item.number]);
   const linked = givenWorkers(workers, bots, bot.id, item);
   const running = linked.filter(({ status }) => status === 'running').map(({ name }) => name);
   const timeline = itemTimeline(item.comments, linked);
   const move = (status: (typeof MOVES)[number]) => {
      setMenu(false);
      void api.bots.setItemStatus(bot.id, item.number, status).then(refreshBots, showProblem);
   };
   const part = (label: string, words?: string) =>
      words?.trim() ? (
         <section>
            <div className="text-2xs font-semibold text-muted-foreground uppercase">{label}</div>
            <Markdown text={words} />
         </section>
      ) : null;
   return (
      <OpenFile.Provider value={`bot::${bot.folder}`}>
         <div
            className="flex min-h-full flex-col gap-3 px-1.5 text-[13px]"
            data-item-detail={item.number}
            onKeyDown={(event) => {
               if (event.key !== 'Escape' || event.defaultPrevented) return;
               event.preventDefault();
               onClose();
            }}
         >
            <button
               ref={back}
               type="button"
               data-item-back
               className={cn('-ml-1 flex items-center gap-1 self-start rounded-md px-1 text-xs text-muted-foreground hover:text-foreground', ring)}
               onClick={onClose}
            >
               <ArrowLeft className="size-3.5" />
               Home
            </button>
            <h2 className="m-0 text-base font-semibold break-words">
               <span className="text-muted-foreground">#{item.number}</span> {item.title}
            </h2>
            <div className="-mt-1 flex items-center gap-3">
               <div className="relative">
                  <button
                     type="button"
                     aria-haspopup="menu"
                     aria-expanded={menu}
                     disabled={!!item.to}
                     data-item-status={item.status}
                     className={cn('-ml-1 flex h-6 items-center gap-1.5 rounded-md px-1 hover:bg-foreground/5', ring)}
                     onClick={() => setMenu(!menu)}
                  >
                     <span className={cn('size-2 rounded-full', STATUS_DOT[item.status])} />
                     {item.to ? say({ vi: 'Đã giao', en: 'Given' }) : say(ITEM_STATUS[item.status])}
                     {!item.to && <ChevronDown className="size-3.5 text-muted-foreground" />}
                  </button>
                  <Popover open={menu} onClose={() => setMenu(false)} className="top-7 left-0">
                     {MOVES.map((status) => (
                        <MenuItem key={status} onClick={() => move(status)}>
                           <span className={cn('size-2 rounded-full', STATUS_DOT[status])} />
                           {say(ITEM_STATUS[status])}
                        </MenuItem>
                     ))}
                  </Popover>
               </div>
               <span className={aside}>{when(item.createdAt)}</span>
               {item.stale && <span className={aside}>{say({ vi: 'nằm im', en: 'stale' })}</span>}
            </div>
            <Holder bot={bot} item={item} running={running} once={once} busy={sending} />
            {!!linked.length && (
               <div className="flex flex-wrap gap-1.5">
                  {linked.map((worker) => (
                     <button
                        key={worker.id}
                        type="button"
                        data-item-worker={worker.name}
                        title={worker.task}
                        className={cn('flex h-6 max-w-full items-center gap-1.5 rounded-md border border-border px-2 text-xs hover:bg-foreground/5', ring)}
                        onClick={() => void showWorkerChat(worker)}
                     >
                        <StatusGlyph state={waitsFor(worker, workers).length ? 'inactive' : worker.status === 'running' ? 'working' : worker.status === 'destroyed' ? 'inactive' : 'done'} />
                        <span className="truncate">{worker.name}</span>
                     </button>
                  ))}
               </div>
            )}
            {part(say({ vi: 'Mô tả', en: 'Description' }), item.description)}
            {part(say({ vi: 'Khi nào coi là xong', en: 'Done when' }), item.doneMeans)}
            {part(item.status === 'waiting' ? say({ vi: 'Đang chờ', en: 'Waiting for' }) : say({ vi: 'Ghi chú', en: 'Note' }), item.note)}
            {timeline.map((entry, index) => (
               <Entry
                  key={`${entry.at}-${index}`}
                  bot={bot}
                  entry={entry}
                  open={!!expanded[index]}
                  onOpen={() => setExpanded((was) => ({ ...was, [index]: !was[index] }))}
               />
            ))}
            {!!questions.length && (
               <QuestionCard
                  bot={bot}
                  item={item}
                  questions={questions}
                  picks={picks}
                  current={current}
                  onPick={pick}
                  onCurrent={setCurrent}
                  canSend={decided && !sending}
                  onSend={send}
               />
            )}
            {!item.to && <ReplyBox
               question={replying ? questions[current] : undefined}
               current={current}
               count={questions.length}
               text={text}
               onText={onText}
               onCurrent={setCurrent}
               onStop={() => setReplying(false)}
               busy={sending}
               onSubmit={reply}
            />}
         </div>
      </OpenFile.Provider>
   );
}

// What the owner has picked for one question before sending: an answer (an option's label or their own words) or a
// skip. VI: Chủ đã chọn gì cho một câu hỏi trước khi gửi: một câu trả lời (nhãn lựa chọn hoặc lời của chủ) hay bỏ qua.
type Pick = { answer?: string; skipped?: boolean };
// An option's label: older bots wrote "label|description". VI: Nhãn của lựa chọn: bot cũ viết "nhãn|mô tả".
const labelOf = (option: string) => option.split('|')[0].trim();

// The Needs you card, after Orca: questions already picked fold into a "✓ question: answer" line that reopens on a
// click, the open question lists its options numbered with ★ on the recommended one, "Other…" for the owner's own
// words and Skip (with several questions), then "X of N answered" and Send, which sends every answer in one message.
// One question sends through bots.answer, as older daemons know it; several through bots.answerQuestions.
// VI: Thẻ Cần bạn, theo Orca: câu đã chọn gập thành dòng "✓ câu hỏi: câu trả lời", bấm để mở lại; câu đang mở liệt kê
// VI: lựa chọn đánh số với ★ ở lựa chọn gợi ý, "Other…" cho lời riêng của chủ và Skip (khi có nhiều câu), rồi
// VI: "X of N answered" và Send, gửi mọi câu trả lời trong một tin. Một câu thì gửi qua bots.answer như daemon cũ biết;
// VI: nhiều câu thì qua bots.answerQuestions.
function QuestionCard({
   bot,
   item,
   questions,
   picks,
   current,
   onPick,
   onCurrent,
   canSend,
   onSend,
}: {
   bot: BotView;
   item: Item;
   questions: ItemQuestion[];
   picks: Record<number, Pick>;
   current: number;
   onPick: (index: number, pick: Pick) => void;
   onCurrent: (index: number) => void;
   canSend: boolean;
   onSend: () => void;
}) {
   const say = useSay();
   const [other, setOther] = useState('');
   const [writing, setWriting] = useState(false);
   const answered = questions.filter((_, index) => picks[index]).length;
   const many = questions.length > 1;
   return (
      <div className="flex flex-col gap-2 rounded-lg border border-border p-3" data-item-question>
         <div className="flex items-center gap-2">
            <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-5" />
            <span className="font-medium">{bot.name}</span>
            <span className="rounded-full bg-agent-question/15 px-1.5 text-2xs font-medium text-agent-question">{say(ITEM_STATUS.needs_you)}</span>
            <span className={cn(aside, 'ml-auto')}>{when(item.updatedAt)}</span>
         </div>
         {questions.map((question, index) => {
            const pick = picks[index];
            if (index !== current) {
               return (
                  <button
                     key={index}
                     type="button"
                     data-question-line={index + 1}
                     className={cn('flex items-start gap-2 rounded-md px-1 text-left text-muted-foreground hover:bg-foreground/5', ring)}
                     onClick={() => onCurrent(index)}
                  >
                     {pick ? <Check className="mt-0.5 size-3.5 shrink-0 text-unread" /> : <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/50" />}
                     <span className="min-w-0 flex-1">
                        <span className="line-clamp-1">{question.text}</span>
                        {pick && <span className="text-foreground">{pick.skipped ? say({ vi: 'Bỏ qua', en: 'Skipped' }) : pick.answer}</span>}
                     </span>
                  </button>
               );
            }
            const options = (question.options ?? []).map(labelOf);
            const choose = (answer: string) => {
               setWriting(false);
               setOther('');
               onPick(index, { answer });
            };
            return (
               <div key={index} className="flex flex-col gap-1.5" data-question-open={index + 1}>
                  <div className="flex items-start gap-2">
                     <span className="min-w-0 flex-1 font-semibold break-words">{question.text}</span>
                     {many && (
                        <button type="button" className={cn('shrink-0 rounded-md px-1 text-xs text-muted-foreground hover:text-foreground', ring)} onClick={() => onPick(index, { skipped: true })}>
                           Skip
                        </button>
                     )}
                  </div>
                  <div className="flex flex-col rounded-lg bg-foreground/4 p-1" role="group" aria-label={question.text}>
                     {options.map((option, at) => (
                        <button
                           key={option}
                           type="button"
                           data-option={at + 1}
                           aria-pressed={pick?.answer === option}
                           className={cn(
                              'flex min-h-8 items-center gap-2 rounded-md px-2 text-left hover:bg-card',
                              pick?.answer === option && 'bg-card shadow-sm',
                              ring
                           )}
                           onClick={() => choose(option)}
                        >
                           <span className="inline-flex size-5 shrink-0 items-center justify-center rounded border border-border text-2xs text-muted-foreground tabular-nums">{at + 1}</span>
                           <span className="min-w-0 flex-1 break-words">{option}</span>
                           {question.recommended === at + 1 && (
                              <Star className="size-3.5 shrink-0 fill-unread text-unread" aria-label={say({ vi: 'Gợi ý', en: 'Recommended' })} />
                           )}
                        </button>
                     ))}
                     {writing ? (
                        <input
                           autoFocus
                           value={other}
                           onChange={(event) => setOther(event.target.value)}
                           onKeyDown={(event) => {
                              if (event.key === 'Enter' && other.trim()) choose(other.trim());
                              if (event.key === 'Escape') {
                                 event.preventDefault();
                                 setWriting(false);
                              }
                           }}
                           placeholder={say({ vi: 'Câu trả lời của bạn, rồi Enter', en: 'Your answer, then Enter' })}
                           aria-label="Other"
                           className="h-8 rounded-md border border-border bg-transparent px-2"
                        />
                     ) : (
                        <button
                           type="button"
                           data-option="other"
                           className={cn('flex min-h-8 items-center gap-2 rounded-md px-2 text-left text-muted-foreground hover:bg-card', ring)}
                           onClick={() => setWriting(true)}
                        >
                           <span className="inline-flex size-5 shrink-0 items-center justify-center rounded border border-border text-2xs tabular-nums">{options.length + 1}</span>
                           Other…
                        </button>
                     )}
                  </div>
               </div>
            );
         })}
         <div className="flex items-center gap-2">
            <span className="flex-1 text-xs text-muted-foreground tabular-nums" data-answered>
               {answered} of {questions.length} answered
            </span>
            <Button primary className="h-7" disabled={!canSend} onClick={onSend}>
               Send
            </Button>
         </div>
      </div>
   );
}

// The reply box pinned under an item's detail, after Orca: "Replying to: <question>" (× replies to the item instead),
// a box where a number picks that option and other words answer the question, a "1 / N ▲▼" pager over the questions,
// and send. Without a question the words go to the bot as a reply on the item. No microphone or attachments.
// VI: Ô trả lời ghim dưới chi tiết item, theo Orca: "Replying to: <câu hỏi>" (× thì trả lời cho item), ô nhập nơi một
// VI: con số chọn lựa chọn đó và chữ khác trả lời câu hỏi, bộ chuyển "1 / N ▲▼" qua các câu, và nút gửi. Không có câu
// VI: hỏi thì chữ tới bot như một câu trả lời trên item. Không có micro hay đính kèm.
function ReplyBox({
   question,
   current,
   count,
   text,
   onText,
   onCurrent,
   onStop,
   busy,
   onSubmit,
}: {
   question?: ItemQuestion;
   current: number;
   count: number;
   text: string;
   onText: (text: string) => void;
   onCurrent: (index: number) => void;
   onStop: () => void;
   busy: boolean;
   onSubmit: (words: string) => void;
}) {
   const say = useSay();
   return (
      <form
         className="sticky bottom-0 -mx-1.5 mt-auto bg-background pt-2"
         data-item-reply
         onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() && !busy) onSubmit(text.trim());
         }}
      >
         <div className="flex flex-col gap-1.5 rounded-xl border border-border p-2 shadow-xs">
            {question && (
               <div className="flex max-w-full items-center gap-1.5 self-start rounded-md bg-foreground/6 px-2 py-0.5 text-xs" data-replying-to>
                  <span className="size-1.5 shrink-0 rounded-full bg-agent-question" />
                  <span className="min-w-0 truncate">Replying to: {question.text}</span>
                  <button type="button" aria-label={say({ vi: 'Thôi trả lời câu này', en: 'Stop replying to this question' })} className={cn('shrink-0 rounded text-muted-foreground hover:text-foreground', ring)} onClick={onStop}>
                     <X className="size-3" />
                  </button>
               </div>
            )}
            <input
               value={text}
               onChange={(event) => onText(event.target.value)}
               placeholder="Reply or pick an option"
               aria-label={say({ vi: 'Trả lời', en: 'Reply' })}
               className="h-7 min-w-0 bg-transparent px-1 text-[13px] outline-none"
            />
            <div className="flex items-center justify-end gap-1">
               {question && count > 1 && (
                  <>
                     <span className="mr-1 text-xs text-muted-foreground tabular-nums" data-question-pager>
                        {current + 1} / {count}
                     </span>
                     <IconButton label={say({ vi: 'Câu trước', en: 'Previous question' })} className="size-6" onClick={() => onCurrent((current + count - 1) % count)}>
                        <ChevronUp />
                     </IconButton>
                     <IconButton label={say({ vi: 'Câu sau', en: 'Next question' })} className="size-6" onClick={() => onCurrent((current + 1) % count)}>
                        <ChevronDown />
                     </IconButton>
                  </>
               )}
               <button
                  type="submit"
                  aria-label={say({ vi: 'Gửi trả lời', en: 'Send reply' })}
                  disabled={!text.trim() || busy}
                  className={cn('inline-flex size-7 items-center justify-center rounded-full bg-foreground/10 hover:bg-foreground/15 disabled:opacity-50', ring)}
               >
                  <ArrowUp className="size-4" />
               </button>
            </div>
         </div>
      </form>
   );
}

// Past this many characters or lines a card folds under "Show more".
// VI: Quá số ký tự hoặc số dòng này thì thẻ gập dưới "Show more".
// shortcut: counts characters and lines, not the drawn height; measure the box if short wide lines fold wrongly.
const LONG_TEXT = 280;
const LONG_LINES = 5;

// One card of an item's timeline: who wrote it with their picture and when, then the words, folded when long.
// VI: Một thẻ trong dòng thời gian của item: ai viết kèm ảnh và lúc nào, rồi nội dung, gập lại khi dài.
function Entry({ bot, entry, open, onOpen }: { bot: BotView; entry: ItemEntry; open: boolean; onOpen: () => void }) {
   const say = useSay();
   // A note of the bot that had the item before keeps that bot's name. VI: Ghi chú của bot giữ item trước đó vẫn mang tên bot ấy.
   const by = useBots((state) => (entry.bot ? state.bots.find(({ id }) => id === entry.bot!.id) : bot));
   const name = entry.bot?.name ?? bot.name;
   const { given } = entry;
   const long = entry.text.length > LONG_TEXT || entry.text.split('\n').length > LONG_LINES;
   return (
      <div className="rounded-lg border border-border p-3" data-item-comment data-item-entry={entry.worker ? 'worker' : entry.by}>
         <div className="mb-1 flex items-center gap-2">
            {entry.by === 'bot' ? (
               <BotTile name={name} picture={by?.picture} url={by?.pictureUrl} size="size-5" />
            ) : (
               <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[10px] font-semibold">
                  {say({ vi: 'B', en: 'Y' })}
               </span>
            )}
            <span className="min-w-0 flex-1 truncate font-medium">{entry.by === 'bot' ? name : say({ vi: 'Bạn', en: 'You' })}</span>
            <span className={aside}>{when(entry.at)}</span>
         </div>
         {entry.worker && (
            <div className="text-muted-foreground">
               Worker finished: <span className="text-foreground">{entry.worker.name}</span>
            </div>
         )}
         {entry.text && (
            <div className={cn(entry.worker && 'text-muted-foreground', long && !open && 'max-h-[6.5rem] overflow-hidden')}>
               <Markdown
                  text={
                     given
                        ? say({ vi: `Giao từ ${given.from} sang ${given.to}`, en: `Given from ${given.from} to ${given.to}` }) + (given.note ? `: ${given.note}` : '.')
                        : entry.text
                  }
               />
            </div>
         )}
         {long && (
            <button
               type="button"
               aria-expanded={open}
               className={cn('mt-1 flex items-center gap-0.5 rounded-md text-xs font-medium underline-offset-2 hover:underline', ring)}
               onClick={onOpen}
            >
               {open ? say({ vi: 'Thu gọn', en: 'Show less' }) : say({ vi: 'Xem thêm', en: 'Show more' })}
               <ChevronRight className={cn('size-3.5', open && '-rotate-90')} />
            </button>
         )}
      </div>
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
   const workers = useWorkers((state) => state.workers);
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
                        const waits = waitsFor(worker, workers);
                        return (
                           <button
                              key={worker.id}
                              type="button"
                              className={cn(row, 'pl-7')}
                              data-bot-worker={worker.id}
                              title={worker.task}
                              onClick={() => void showWorkerChat(worker)}
                           >
                              <StatusGlyph state={waitsFor(worker, workers).length ? 'inactive' : worker.status === 'running' ? 'working' : worker.status === 'destroyed' ? 'inactive' : 'done'} />
                              <span className="min-w-0 flex-1 truncate">{worker.name}</span>
                              <span className={cn(aside, 'max-w-[55%] truncate')}>{waits.length ? `${say({ vi: 'Chờ', en: 'Waits for' })} ${waits.join(', ')}` : ran === undefined ? '' : took(ran)}</span>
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

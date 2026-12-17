// A bot's Home column, after Orca's bot home (DTD-1776): a tab strip with Home and the bot's chats, then the
// bot with what needs its owner, its open and closed items, its project, its automations and its Suggestions.
// Every row is one line cut with "…" and no card border; the data and the calls are the bot's own (BotView, api.bots).
// VI: Cột Home của bot, theo trang bot của Orca (DTD-1776): dải tab Home và các chat của bot, rồi bot cùng những gì
// VI: cần chủ, việc đang mở và đã đóng, dự án, các automation và Suggestions. Mỗi dòng chỉ một dòng, cắt "…", không
// VI: viền thẻ; dữ liệu và lệnh gọi vẫn là của bot (BotView, api.bots).
import {
   CalendarClock,
   CircleCheck,
   CircleX,
   Eye,
   House,
   ListFilter,
   MessageSquare,
   Moon,
   MoreHorizontal,
   Settings as Gear,
   X,
} from 'lucide-react';
import { useState } from 'react';
import type { BotView } from '../ai/bot-types';
import { BotTile } from './BotTile';
import { Markdown } from './chat/Markdown';
import { api } from './api';
import { partitionBotItems, projectMonogram, shortSchedule, waitingOn } from './bot-items';
import { botMood } from './bot-mood';
import { refreshBots } from './bot-store';
import { showProblem, useApp, useSay } from './store';
import { Button, cn, Dialog, IconButton, MenuItem, Popover, shortTimeAgo } from './ui';

type Item = BotView['items'][number];

// How many closed items show before "Show all". VI: Số việc đã đóng hiện trước khi bấm "Xem tất cả".
const CLOSED_SHOWN = 5;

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
   const [tab, setTab] = useState<'home' | 'chats'>('home');
   const [menu, setMenu] = useState(false);
   const [filter, setFilter] = useState(false);
   const [projects, setProjects] = useState(false);
   const [showClosed, setShowClosed] = useState(true);
   const [allClosed, setAllClosed] = useState(false);
   // The Needs you item whose answer is open under its row. VI: Việc Cần bạn đang bung phần trả lời dưới dòng.
   const [answering, setAnswering] = useState<number>();
   // The item whose detail is open, by number; read from the bot each render so it follows the bot's updates.
   // VI: Việc đang mở chi tiết, theo số; đọc lại từ bot mỗi lần vẽ để theo cập nhật của bot.
   const [detail, setDetail] = useState<number>();
   const { needsYou, open, closed } = partitionBotItems(bot.items);
   const chats = bot.chats.filter(({ ended, kind }) => !ended && (kind === 'home' || kind === 'chat' || kind === 'automation'));
   const color = listings.find(({ repo }) => repo.displayName === bot.project)?.repo.badgeColor;
   const tabClass = (on: boolean) =>
      cn('flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px]', ring, on ? 'bg-foreground/9' : 'text-muted-foreground hover:bg-foreground/5');
   return (
      <aside className="flex w-[316px] shrink-0 flex-col border-l border-border" data-bot-home>
         <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'home'} className={tabClass(tab === 'home')} onClick={() => setTab('home')}>
               <House className="size-3.5" />
               Home
               {bot.needsYou > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-semibold text-background tabular-nums" data-home-badge>
                     {bot.needsYou}
                  </span>
               )}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'chats'} className={tabClass(tab === 'chats')} onClick={() => setTab('chats')}>
               <MessageSquare className="size-3.5" />
               Chats
            </button>
         </div>
         <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3.5">
            {tab === 'chats' ? (
               chats.map((chat) => (
                  <button key={chat.chatId} type="button" className={row} data-home-chat={chat.title} onClick={() => onChat(chat.chatId)}>
                     {chat.kind === 'home' ? (
                        <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-4" />
                     ) : chat.kind === 'automation' ? (
                        <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
                     ) : (
                        <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                     )}
                     <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                     <span className={aside}>{shortTimeAgo(chat.createdAt)}</span>
                  </button>
               ))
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
                              <SuggestionRow key={suggestion.id} suggestion={suggestion} />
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
// answer just below it, so answering stays one click away.
// VI: Việc cần chủ, thành một dòng; bấm dòng thì bung ngay bên dưới câu hỏi, các lựa chọn thành nút và ô trả lời,
// VI: để trả lời vẫn chỉ cách một cú bấm.
function NeedsYou({
   bot,
   item,
   open,
   onToggle,
   onDetail,
}: {
   bot: BotView;
   item: Item;
   open: boolean;
   onToggle: () => void;
   onDetail: () => void;
}) {
   const say = useSay();
   const [text, setText] = useState('');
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
                     if (text.trim()) answer(text);
                     setText('');
                  }}
               >
                  <input
                     value={text}
                     onChange={(event) => setText(event.target.value)}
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
// lit row's own colour, mixed from the theme, so it holds in Light and Dark. The why is the title's tooltip.
// VI: Một gợi ý thành một dòng với chấm bên phải. Rê chuột hoặc focus bàn phím làm sáng dòng và thay chấm bằng
// VI: Start và Dismiss trên một dải mờ, để chữ bị cắt chạy xuống dưới mà không có mép cứng; dải mờ đúng màu dòng
// VI: đang sáng, pha từ theme, nên đúng ở cả Light và Dark. Lý do (why) là tooltip của tiêu đề.
function SuggestionRow({ suggestion }: { suggestion: BotView['suggestions'][number] }) {
   const say = useSay();
   const lit = 'color-mix(in srgb, var(--foreground) 5%, var(--background))';
   return (
      <div
         className="group relative flex min-h-8 items-center gap-2 rounded-md pr-2 pl-7.5 text-[13px] focus-within:bg-foreground/5 hover:bg-foreground/5"
         data-suggestion={suggestion.title}
      >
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
               className={cn('h-6 rounded-full border border-border bg-background px-2.5 text-xs font-medium shadow-xs hover:bg-foreground/5', ring)}
               onClick={() =>
                  void api.bots.startSuggestion(suggestion.id).then(({ chatId }) => {
                     useApp.setState({ botChatId: chatId });
                     refreshBots();
                  }, showProblem)
               }
            >
               Start
            </button>
            <button
               type="button"
               aria-label={say({ vi: 'Bỏ qua', en: 'Dismiss' })}
               title={say({ vi: 'Bỏ qua', en: 'Dismiss' })}
               className={cn('inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/8 hover:text-foreground', ring)}
               onClick={() => void api.bots.dismissSuggestion(suggestion.id).then(refreshBots, showProblem)}
            >
               <X className="size-3.5" />
            </button>
         </div>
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

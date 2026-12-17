// A bot's page, after prototype v3 (Nunu) and Orca's bot home: a tab strip with Home and the bot's other
// chats, the chat itself, and on the right the bot's Home column — what needs its owner, its project,
// its automations with Look around and Tidy memory, and its Suggestions with Start and Dismiss.
// VI: Trang của bot, theo prototype v3 (Nunu) và trang bot của Orca: dải tab có Home và các chat khác của bot,
// VI: chính cuộc chat, và bên phải là cột Home của bot — những gì cần chủ, dự án, các automation cùng Look
// VI: around và Tidy memory, và Suggestions với Start và Dismiss.
import {
   Brush,
   CalendarClock,
   Eye,
   FolderGit2,
   MoreHorizontal,
   Plus,
   Settings as Gear,
   SquareTerminal,
   Undo2,
   X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { BotView, LookEvery } from '../ai/bot-types';
import type { AgentId, ChatPermissionMode, Tab } from '../ai/types';
import { BotTile } from './BotTile';
import { api } from './api';
import { waitingOn } from './bot-items';
import { refreshBots, showBot, useBots } from './bot-store';
import { ChatPane } from './chat/ChatPane';
import { Markdown } from './chat/Markdown';
import { activateTab, AGENT_NAMES, closeTab, showProblem, useApp, useSay } from './store';
import { TerminalPane } from './TerminalPane';
import { Button, cn, Dialog, IconButton, MenuItem, Popover, shortTimeAgo } from './ui';

// The tab a chat pane needs, for a bot's chat. VI: Tab mà pane chat cần, cho chat của bot.
const tabOf = (bot: BotView, chatId: string, label: string): Tab => ({
   id: `bot-tab-${chatId}`,
   groupId: `bot-${bot.id}`,
   worktreeId: `bot::${bot.folder}`,
   contentType: 'agent-session',
   label,
   customLabel: null,
   launchAgent: bot.agent,
   chatId,
   createdAt: bot.createdAt,
});

export function BotPage() {
   const say = useSay();
   const botId = useApp((state) => state.botId);
   const chosen = useApp((state) => state.botChatId);
   const bot = useBots((state) => state.bots.find(({ id }) => id === botId));
   const loaded = useBots((state) => state.loaded);
   const [settings, setSettings] = useState(false);
   // The bot's terminals, which Run on a command block opens: tabs beside its chats, in the bot's own group.
   // VI: Các terminal của bot, do nút Chạy trên khối lệnh mở: tab cạnh các chat, trong nhóm riêng của bot.
   const terminalOf = bot ? `bot::${bot.folder}` : '';
   const group = useApp((state) => state.groupsByWorktree[terminalOf]?.[0]);
   const terminals = useApp((state) => state.tabsByWorktree[terminalOf])?.filter(({ contentType }) => contentType === 'terminal') ?? [];
   const terminal = terminals.find(({ id }) => id === group?.activeTabId);
   if (!bot) {
      return (
         <div className="flex flex-1 items-center justify-center text-muted-foreground">
            {loaded ? say({ vi: 'Không có bot này.', en: 'There is no such bot.' }) : ''}
         </div>
      );
   }
   const chats = bot.chats.filter(({ ended, kind }) => !ended && (kind === 'home' || kind === 'chat' || kind === 'automation'));
   const chatId = chats.some((chat) => chat.chatId === chosen) ? chosen! : bot.homeChatId;
   const shown = chats.find((chat) => chat.chatId === chatId);
   return (
      <div className="flex min-w-0 flex-1" data-bot={bot.name}>
         <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
               {chats.map((chat) => (
                  <div
                     key={chat.chatId}
                     className={cn(
                        'group flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px]',
                        chat.chatId === chatId && !terminal ? 'bg-foreground/9' : 'text-muted-foreground hover:bg-foreground/5'
                     )}
                  >
                     <button
                        type="button"
                        data-bot-chat={chat.title}
                        className="flex items-center gap-1.5"
                        onClick={() => {
                           useApp.setState({ botChatId: chat.chatId });
                           if (group) activateTab(terminalOf, group.id, '');
                        }}
                     >
                        {chat.kind === 'home' ? <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-4" /> : chat.kind === 'automation' ? <CalendarClock className="size-3.5" /> : null}
                        <span className="max-w-[160px] truncate">{chat.title}</span>
                     </button>
                     {chat.kind !== 'home' && (
                        <button
                           type="button"
                           aria-label={say({ vi: 'Đóng chat', en: 'Close chat' })}
                           className="opacity-0 group-hover:opacity-100"
                           onClick={() =>
                              void api.bots.closeChat(bot.id, chat.chatId).then(refreshBots, showProblem)
                           }
                        >
                           <X className="size-3.5" />
                        </button>
                     )}
                  </div>
               ))}
               {terminals.map((tab) => (
                  <div
                     key={tab.id}
                     data-tab-kind="terminal"
                     className={cn(
                        'group flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px]',
                        tab.id === terminal?.id ? 'bg-foreground/9' : 'text-muted-foreground hover:bg-foreground/5'
                     )}
                  >
                     <button
                        type="button"
                        className="flex items-center gap-1.5"
                        onClick={() => group && activateTab(terminalOf, group.id, tab.id)}
                     >
                        <SquareTerminal className="size-3.5" />
                        <span className="max-w-[160px] truncate">{tab.customLabel || tab.label}</span>
                     </button>
                     <button
                        type="button"
                        aria-label={say({ vi: 'Đóng terminal', en: 'Close terminal' })}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        onClick={() => closeTab(tab)}
                     >
                        <X className="size-3.5" />
                     </button>
                  </div>
               ))}
               <IconButton
                  label={say({ vi: 'Chat mới', en: 'New chat' })}
                  onClick={() =>
                     void api.bots.newChat(bot.id).then((chat) => {
                        refreshBots();
                        useApp.setState({ botChatId: chat.chatId });
                     }, showProblem)
                  }
               >
                  <Plus />
               </IconButton>
            </div>
            <div className="relative min-h-0 flex-1">
               {shown && (
                  <ChatPane
                     key={chatId}
                     tab={tabOf(bot, chatId, shown.kind === 'home' ? 'Home' : shown.title)}
                     bot={{ name: bot.name, picture: bot.picture, url: bot.pictureUrl }}
                     visible={!terminal}
                  />
               )}
               {terminals.map((tab) => (
                  <TerminalPane key={tab.id} tab={tab} visible={tab.id === terminal?.id} />
               ))}
            </div>
         </div>
         <BotHome bot={bot} onSettings={() => setSettings(true)} />
         <BotSettings bot={bot} open={settings} onClose={() => setSettings(false)} />
      </div>
   );
}

function Heading({ children }: { children: React.ReactNode }) {
   return (
      <div className="mt-4 mb-1 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
         {children}
      </div>
   );
}

function BotHome({ bot, onSettings }: { bot: BotView; onSettings: () => void }) {
   const say = useSay();
   const [menu, setMenu] = useState(false);
   const [projects, setProjects] = useState(false);
   const listings = useApp((state) => state.listings);
   // The item whose detail is open, by number; read from the bot each render so it follows the bot's updates.
   // VI: Việc đang mở chi tiết, theo số; đọc lại từ bot mỗi lần vẽ để theo cập nhật của bot.
   const [detail, setDetail] = useState<number>();
   const open = bot.items.filter(({ status }) => ['needs_you', 'working', 'waiting', 'planned'].includes(status));
   const needs = open.filter(({ status }) => status === 'needs_you');
   const others = open.filter(({ status }) => status !== 'needs_you');
   // "12 PM", "3:30 PM", as prototype v3 writes the next run. VI: "12 PM", "3:30 PM", như prototype v3 ghi lần chạy tới.
   const time = (at?: number) => {
      if (!at) return '';
      const when = new Date(at);
      return when.toLocaleTimeString('en-US', {
         hour: 'numeric',
         ...(when.getMinutes() ? { minute: '2-digit' } : {}),
      });
   };
   return (
      <aside className="flex w-[300px] shrink-0 flex-col overflow-y-auto border-l border-border px-3 py-2" data-bot-home>
         <div className="flex items-center gap-2">
            <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-6" />
            <b className="min-w-0 flex-1 truncate">{bot.name}</b>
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

         {needs.length || others.length ? (
            <div className="mt-2 flex flex-col gap-1.5" data-bot-items>
               {needs.map((item) => (
                  <NeedsYou key={item.number} bot={bot} item={item} onDetail={() => setDetail(item.number)} />
               ))}
               {others.map((item) => {
                  // Waiting is the bot waiting for something else, not for you: blue, and it says what for.
                  // VI: Waiting là bot chờ việc khác, không chờ bạn: màu xanh, và nói chờ gì.
                  const waitFor = item.status === 'waiting' ? waitingOn(item.note) : '';
                  return (
                     <button
                        key={item.number}
                        type="button"
                        className="flex w-full items-start gap-2 rounded-md px-1 py-0.5 text-left text-[13px] hover:bg-foreground/5"
                        data-item={item.number}
                        onClick={() => setDetail(item.number)}
                     >
                        <span
                           className={cn(
                              'mt-1.5 size-2 shrink-0 rounded-full',
                              item.status === 'working' ? 'bg-agent-working' : item.status === 'waiting' ? 'bg-unread' : 'bg-foreground/25'
                           )}
                        />
                        <span className="min-w-0 flex-1">
                           <span className="block truncate">
                              #{item.number} {item.title}
                           </span>
                           {waitFor && (
                              <span className="block truncate text-2xs text-muted-foreground" data-waiting-on>
                                 {say({ vi: 'Chờ', en: 'Waiting for' })}: {waitFor}
                              </span>
                           )}
                        </span>
                        <span className="text-2xs text-muted-foreground">
                           {item.stale ? say({ vi: 'nằm im', en: 'stale' }) : { planned: 'Planned', working: 'In progress', waiting: 'Waiting' }[item.status as 'planned']}
                        </span>
                     </button>
                  );
               })}
            </div>
         ) : (
            <div className="mt-2 text-[13px] text-muted-foreground">
               {say({ vi: 'Không có gì cần bạn', en: 'Nothing needs you' })}
            </div>
         )}

         <ItemDetail item={bot.items.find(({ number }) => number === detail)} onClose={() => setDetail(undefined)} />

         <Heading>Project</Heading>
         <div className="relative">
            <button
               type="button"
               className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-[13px] hover:bg-foreground/5"
               onClick={() => setProjects(!projects)}
            >
               <FolderGit2 className="size-4 shrink-0" />
               <span className="min-w-0 truncate">{bot.project || say({ vi: 'Chọn dự án', en: 'Choose a project' })}</span>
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

         <Heading>Automations</Heading>
         <div className="flex flex-col gap-0.5 text-[13px]">
            <div className="flex items-center gap-2 px-1 py-1" data-automation="look">
               <Eye className="size-4 shrink-0" />
               <span className="flex-1">Look around</span>
               {bot.look.running ? (
                  <span className="text-2xs text-agent-working">{say({ vi: 'đang chạy', en: 'running' })}</span>
               ) : (
                  <button
                     type="button"
                     className="text-2xs text-muted-foreground hover:text-foreground"
                     onClick={() => void api.bots.lookNow(bot.id).then(refreshBots, showProblem)}
                  >
                     {bot.look.on ? time(bot.lookNextAt) : say({ vi: 'tắt', en: 'off' })} · Look now
                  </button>
               )}
            </div>
            <div className="flex items-center gap-2 px-1 py-1" data-automation="tidy">
               <Brush className="size-4 shrink-0" />
               <span className="flex-1">Tidy memory</span>
               <span className="text-2xs text-muted-foreground" title={bot.tidy.lastError}>
                  {bot.tidy.running ? say({ vi: 'đang chạy', en: 'running' }) : bot.tidy.on ? bot.tidy.at : say({ vi: 'tắt', en: 'off' })}
               </span>
            </div>
            {bot.automations.map((automation) => (
               <div key={automation.id} className="flex items-center gap-2 px-1 py-1" data-automation={automation.name}>
                  <CalendarClock className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{automation.name}</span>
                  <span className="text-2xs text-muted-foreground">
                     {automation.enabled ? time(automation.nextRunAt) : say({ vi: 'tắt', en: 'off' })}
                  </span>
               </div>
            ))}
            <div className="px-1 text-xs text-muted-foreground">
               {say({
                  vi: `Nhờ ${bot.name} chạy việc theo lịch: Automations ở sidebar, hoặc nói với ${bot.name}.`,
                  en: `Ask ${bot.name} to run work on a schedule: Automations in the sidebar, or tell ${bot.name}.`,
               })}
            </div>
         </div>

         <Heading>Suggestions</Heading>
         {bot.suggestions.length ? (
            <div className="flex flex-col gap-2" data-suggestions>
               {bot.suggestions.map((suggestion) => (
                  <div key={suggestion.id} className="rounded-lg border border-border p-2 text-[13px]" data-suggestion={suggestion.title}>
                     <div className="flex items-start gap-1.5">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-agent-question" />
                        <span className="font-medium">{suggestion.title}</span>
                     </div>
                     {suggestion.why && <div className="mt-0.5 text-xs text-muted-foreground">{suggestion.why}</div>}
                     <div className="mt-1.5 flex gap-1.5">
                        <Button
                           className="h-7"
                           primary
                           onClick={() =>
                              void api.bots.startSuggestion(suggestion.id).then(({ chatId }) => {
                                 useApp.setState({ botChatId: chatId });
                                 refreshBots();
                              }, showProblem)
                           }
                        >
                           Start
                        </Button>
                        <Button
                           className="h-7"
                           onClick={() => void api.bots.dismissSuggestion(suggestion.id).then(refreshBots, showProblem)}
                        >
                           Dismiss
                        </Button>
                     </div>
                  </div>
               ))}
            </div>
         ) : (
            <div className="text-xs text-muted-foreground">
               {say({ vi: 'Look around sẽ gợi ý việc tiếp theo ở đây.', en: 'Look around suggests next steps here.' })}
            </div>
         )}
      </aside>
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

// An item that needs the owner: its question, its options as buttons, or a written answer.
// VI: Item cần chủ: câu hỏi, các lựa chọn thành nút, hoặc câu trả lời viết tay.
function NeedsYou({ bot, item, onDetail }: { bot: BotView; item: BotView['items'][number]; onDetail: () => void }) {
   const say = useSay();
   const [text, setText] = useState('');
   const answer = (words: string) => void api.bots.answer(bot.id, item.number, words).then(refreshBots, showProblem);
   return (
      <div className="rounded-lg border border-agent-question/50 bg-agent-question/8 p-2 text-[13px]" data-needs-you={item.number}>
         <div className="text-2xs font-semibold text-agent-question uppercase">{say({ vi: 'Cần bạn', en: 'Needs you' })} · #{item.number}</div>
         <button type="button" className="block w-full text-left font-medium hover:underline" data-item-open onClick={onDetail}>
            {item.title}
         </button>
         {item.ask && <div className="mt-0.5">{item.ask}</div>}
         {!!item.options?.length && (
            <div className="mt-1.5 flex flex-wrap gap-1">
               {item.options.map((option, index) => (
                  <Button key={option} className="h-7" primary={item.recommended === index + 1} onClick={() => answer(option.split('|')[0].trim())}>
                     {option.split('|')[0].trim()}
                  </Button>
               ))}
            </div>
         )}
         <form
            className="mt-1.5 flex gap-1"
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
      </div>
   );
}

const LOOK_EVERY: { value: LookEvery; vi: string; en: string }[] = [
   { value: 'every-4h', vi: '4 giờ một lần (8, 12, 16, 20 giờ)', en: 'Every 4 hours (8, 12, 4, 8)' },
   { value: 'every-2h', vi: '2 giờ một lần', en: 'Every 2 hours' },
   { value: 'twice-daily', vi: 'Hai lần mỗi ngày (9, 15 giờ)', en: 'Twice a day (9, 3)' },
   { value: 'mornings', vi: 'Mỗi sáng (9 giờ)', en: 'Mornings (9)' },
];

const field = 'h-8 rounded-md border border-border bg-transparent px-2 text-[13px]';

function BotSettings({ bot, open, onClose }: { bot: BotView; open: boolean; onClose: () => void }) {
   const say = useSay();
   const update = (change: Record<string, unknown>) => void api.bots.update(bot.id, change).then(refreshBots, showProblem);
   return (
      <Dialog open={open} onClose={onClose} width="w-[560px]">
         <div className="flex items-center gap-2">
            <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-6" />
            <h2 className="m-0 flex-1 text-lg font-semibold">{bot.name}</h2>
            <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={onClose}>
               <X />
            </IconButton>
         </div>
         <div className="text-xs text-muted-foreground select-text">{bot.home}</div>
         <label className="flex items-center gap-3 text-[13px]">
            <span className="w-40">Agent</span>
            <select className={field} value={bot.agent} onChange={(event) => update({ agent: event.target.value as AgentId })}>
               {(['claude', 'codex', 'antigravity'] as const).map((agent) => (
                  <option key={agent} value={agent}>
                     {AGENT_NAMES[agent]}
                  </option>
               ))}
            </select>
         </label>
         <label className="flex items-center gap-3 text-[13px]">
            <span className="w-40">{say({ vi: 'Quyền', en: 'Permissions' })}</span>
            <select
               className={field}
               value={bot.permissionMode ?? ''}
               onChange={(event) => update({ permissionMode: (event.target.value || '') as ChatPermissionMode })}
            >
               <option value="">{say({ vi: 'Như cài đặt chung', en: 'As in Settings' })}</option>
               <option value="default">Ask</option>
               <option value="acceptEdits">Accept edits</option>
               <option value="bypassPermissions">Full access</option>
            </select>
         </label>
         <label className="flex items-center gap-3 text-[13px]">
            <span className="w-40">{say({ vi: 'Item nằm im sau', en: 'Items go stale after' })}</span>
            <select className={field} value={bot.itemsStaleDays} onChange={(event) => update({ itemsStaleDays: Number(event.target.value) })}>
               {[3, 5, 7, 14].map((days) => (
                  <option key={days} value={days}>
                     {days} {say({ vi: 'ngày', en: 'days' })}
                  </option>
               ))}
               <option value={3650}>{say({ vi: 'Không bao giờ', en: 'Never' })}</option>
            </select>
         </label>
         <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-[13px]">
            <label className="flex items-center gap-2 font-medium">
               <input type="checkbox" checked={bot.look.on} onChange={(event) => update({ look: { on: event.target.checked } })} />
               Look around
               {bot.look.failures > 0 && (
                  <span className="text-2xs font-normal text-destructive">
                     {say({ vi: `${bot.look.failures} lần lỗi liền`, en: `${bot.look.failures} failures in a row` })}
                  </span>
               )}
            </label>
            <select className={field} value={bot.look.every} onChange={(event) => update({ look: { every: event.target.value } })}>
               {LOOK_EVERY.map((every) => (
                  <option key={every.value} value={every.value}>
                     {say(every)}
                  </option>
               ))}
            </select>
            <label className="flex items-center gap-2">
               <input type="checkbox" checked={bot.look.weekdaysOnly} onChange={(event) => update({ look: { weekdaysOnly: event.target.checked } })} />
               {say({ vi: 'Chỉ ngày thường', en: 'Weekdays only' })}
            </label>
            <textarea
               defaultValue={bot.look.focus}
               onBlur={(event) => update({ look: { focus: event.target.value } })}
               placeholder={say({ vi: 'Tìm gì (để trống: mọi thứ đang chờ bạn)', en: 'Look for (empty: anything waiting on you)' })}
               className="min-h-14 rounded-md border border-border bg-transparent p-2"
            />
         </div>
         <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-[13px]">
            <label className="flex items-center gap-2 font-medium">
               <input type="checkbox" checked={bot.tidy.on} onChange={(event) => update({ tidy: { on: event.target.checked } })} />
               Tidy memory
               <input
                  type="time"
                  className={cn(field, 'ml-auto')}
                  value={bot.tidy.at}
                  onChange={(event) => update({ tidy: { at: event.target.value } })}
               />
               <Button className="h-8" onClick={() => void api.bots.tidyNow(bot.id).then(refreshBots, showProblem)}>
                  {say({ vi: 'Dọn ngay', en: 'Tidy now' })}
               </Button>
            </label>
            {bot.tidy.lastError && (
               <div className="text-xs text-destructive">
                  {say({ vi: 'Lần dọn trước bị bỏ: ', en: 'The last tidy-up was refused: ' })}
                  {bot.tidy.lastError}
               </div>
            )}
            {!!bot.memoryChanges.length && (
               <div className="flex max-h-48 flex-col gap-1 overflow-y-auto" data-memory-changes>
                  {bot.memoryChanges.map((change) => (
                     <div key={change.id} className="flex items-start gap-2 text-xs">
                        <span className="w-24 shrink-0 text-muted-foreground">
                           {change.by} · {shortTimeAgo(change.at)}
                        </span>
                        <span className="min-w-0 flex-1">
                           {change.added.map((line) => (
                              <div key={`+${line}`} className="truncate text-agent-done">+ {line}</div>
                           ))}
                           {change.removed.map((line) => (
                              <div key={`-${line}`} className="truncate text-muted-foreground line-through">− {line}</div>
                           ))}
                        </span>
                        {change.undoable && change.by !== 'undo' && (
                           <IconButton
                              label="Undo"
                              onClick={() => void api.bots.undoMemory(bot.id, change.id).then(refreshBots, showProblem)}
                           >
                              <Undo2 />
                           </IconButton>
                        )}
                     </div>
                  ))}
               </div>
            )}
         </div>
      </Dialog>
   );
}

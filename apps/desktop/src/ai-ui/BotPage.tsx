// A bot's page, after prototype v3 (Nunu) and Orca's bot home: a tab strip with Home and the bot's other
// chats, its terminals and the files opened from its Files tab, the chat itself, the bot's Home column on the
// right (BotHome.tsx, shown and hidden with the right sidebar, Ctrl+L) and the bot's Settings.
// VI: Trang của bot, theo prototype v3 (Nunu) và trang bot của Orca: dải tab có Home và các chat khác của bot,
// VI: terminal và các file mở từ tab Files, chính cuộc chat, cột Home của bot bên phải (BotHome.tsx, ẩn hiện cùng
// VI: cột phải, Ctrl+L) và Settings của bot.
import { CalendarClock, FileText, Plus, SquareTerminal, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { BotView, LookEvery } from '../ai/bot-types';
import type { AgentId, ChatPermissionMode, Tab } from '../ai/types';
import { BotHome } from './BotHome';
import { BotTile } from './BotTile';
import { CodeView } from './CodeView';
import { api } from './api';
import { refreshBots, showBot, useBots } from './bot-store';
import { ChatPane } from './chat/ChatPane';
import { activateTab, AGENT_NAMES, closeTab, showProblem, useApp, useSay } from './store';
import { TerminalPane } from './TerminalPane';
import { Button, cn, Dialog, IconButton, MenuItem, Popover, shortTimeAgo } from './ui';

// The page width in pixels under which the bot's column floats: room for its 360 px and a 200 px chat.
// VI: Độ rộng trang (px) dưới mức này thì cột của bot nổi: đủ cho 360 px của cột và chat rộng 200 px.
const FLOAT_BELOW = 560;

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
   const homeOpen = useApp((state) => state.botHomeOpen);
   // Below FLOAT_BELOW the page has no room for both, so the bot's column floats over the chat, under its tab strip,
   // instead of squeezing it to a sliver; Ctrl+L still hides it.
   // VI: Dưới FLOAT_BELOW trang không đủ chỗ cho cả hai, nên cột của bot nổi trên chat, dưới dải tab của chat, thay vì
   // VI: ép chat còn một vệt; Ctrl+L vẫn ẩn được nó.
   const [floating, setFloating] = useState(false);
   const watch = useCallback((node: HTMLDivElement | null) => {
      if (!node) return;
      const observer = new ResizeObserver(([entry]) => setFloating(entry.contentRect.width < FLOAT_BELOW));
      observer.observe(node);
      return () => observer.disconnect();
   }, []);
   // The bot's terminals, which Run on a command block opens, and the files its Files tab opens: tabs beside its
   // chats, in the bot's own group.
   // VI: Các terminal của bot, do nút Chạy trên khối lệnh mở, và các file do tab Files mở: tab cạnh các chat, trong
   // VI: nhóm riêng của bot.
   const terminalOf = bot ? `bot::${bot.folder}` : '';
   const group = useApp((state) => state.groupsByWorktree[terminalOf]?.[0]);
   const terminals =
      useApp((state) => state.tabsByWorktree[terminalOf])?.filter(({ contentType }) => contentType === 'terminal' || contentType === 'file') ?? [];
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
   // Shows one of the bot's chats in place of any terminal. VI: Hiện một chat của bot thay cho terminal đang mở.
   const pick = (id: string) => {
      useApp.setState({ botChatId: id });
      if (group) activateTab(terminalOf, group.id, '');
   };
   return (
      <div ref={watch} className="relative flex min-w-0 flex-1" data-bot={bot.name}>
         <div className="flex min-w-0 flex-1 flex-col">
            {/* Many chats, terminals and files scroll sideways instead of running under the bot's column.
                VI: Nhiều chat, terminal và file thì cuộn ngang thay vì tràn xuống dưới cột của bot. */}
            <div className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-2 [scrollbar-width:none]">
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
                        onClick={() => pick(chat.chatId)}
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
                     data-tab-kind={tab.contentType}
                     className={cn(
                        'group flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px]',
                        tab.id === terminal?.id ? 'bg-foreground/9' : 'text-muted-foreground hover:bg-foreground/5'
                     )}
                  >
                     <button
                        type="button"
                        className="flex items-center gap-1.5"
                        title={tab.path}
                        onClick={() => group && activateTab(terminalOf, group.id, tab.id)}
                     >
                        {tab.contentType === 'file' ? <FileText className="size-3.5" /> : <SquareTerminal className="size-3.5" />}
                        <span className="max-w-[160px] truncate">{tab.customLabel || tab.label}</span>
                     </button>
                     <button
                        type="button"
                        aria-label={tab.contentType === 'file' ? say({ vi: 'Đóng file', en: 'Close file' }) : say({ vi: 'Đóng terminal', en: 'Close terminal' })}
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
               {terminals.map((tab) =>
                  tab.contentType === 'file' ? (
                     <CodeView key={tab.id} tab={tab} visible={tab.id === terminal?.id} />
                  ) : (
                     <TerminalPane key={tab.id} tab={tab} visible={tab.id === terminal?.id} />
                  )
               )}
            </div>
         </div>
         {homeOpen && <BotHome key={bot.id} bot={bot} floating={floating} onSettings={() => setSettings(true)} onChat={pick} />}
         <BotSettings bot={bot} open={settings} onClose={() => setSettings(false)} />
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

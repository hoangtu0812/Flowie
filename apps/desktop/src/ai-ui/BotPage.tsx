// A bot's page, after prototype v3 (Nunu) and Orca's bot home: a tab strip with Home and the bot's other
// chats, its terminals and the files opened from its Files tab, the chat itself, and the bot's Home column on the
// right (BotHome.tsx, shown and hidden with Ctrl+L), which also holds the bot's Settings (BotSettings.tsx).
// VI: Trang của bot, theo prototype v3 (Nunu) và trang bot của Orca: dải tab có Home và các chat khác của bot,
// VI: terminal và các file mở từ tab Files, chính cuộc chat, và cột Home của bot bên phải (BotHome.tsx, ẩn hiện bằng
// VI: Ctrl+L), nơi chứa cả Settings của bot (BotSettings.tsx).
import { ArrowRight, CalendarClock, FileText, Plus, SquareTerminal, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { BotView } from '../ai/bot-types';
import type { Tab } from '../ai/types';
import { BotHome } from './BotHome';
import { BotTile } from './BotTile';
import { FileView } from './FileView';
import { api } from './api';
import { refreshBots, showRoom, useBots } from './bot-store';
import { ChatPane } from './chat/ChatPane';
import { activateTab, addToBox, closeTab, showProblem, useApp, useSay } from './store';
import { TerminalPane } from './TerminalPane';
import { cn, IconButton, StatusGlyph } from './ui';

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
   const rooms = useBots((state) => state.rooms);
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
            {/* The bot at work in group chats: a line for each conversation, which leads to what it is doing there.
                VI: Bot đang làm trong group chat: mỗi cuộc trò chuyện một dòng, dẫn tới việc nó đang làm ở đó. */}
            {rooms.flatMap((room) =>
               room.talks
                  .filter(({ busy }) => busy.some(({ botId }) => botId === bot.id))
                  .map((talk) => (
                     <button
                        key={talk.id}
                        type="button"
                        data-bot-in-room={room.name}
                        title={talk.title}
                        onClick={() => showRoom(room.id, talk.id, bot.id)}
                        className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3 text-left text-[13px] text-muted-foreground hover:bg-foreground/5"
                     >
                        <StatusGlyph state="working" />
                        <span className="min-w-0 truncate">{say({ vi: `Đang làm trong ${room.name}`, en: `Working in ${room.name}` })}</span>
                        <ArrowRight className="size-3.5 shrink-0" />
                     </button>
                  ))
            )}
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
                     <FileView
                        key={tab.id}
                        tab={tab}
                        visible={tab.id === terminal?.id}
                        onQuote={(quote) => {
                           pick(chatId);
                           addToBox(chatId, quote);
                        }}
                     />
                  ) : (
                     <TerminalPane key={tab.id} tab={tab} visible={tab.id === terminal?.id} />
                  )
               )}
            </div>
         </div>
         {homeOpen && <BotHome key={bot.id} bot={bot} floating={floating} onChat={pick} />}
      </div>
   );
}

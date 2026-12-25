// A bot's page, after prototype v3 (Nunu) and Orca's bot home: a tab strip with Home and the bot's other
// chats, its terminals and the files opened from its Files tab, the chat itself, and the bot's Home column on the
// right (BotHome.tsx, shown and hidden with Ctrl+L), which also holds the bot's Settings (BotSettings.tsx).
// VI: Trang của bot, theo prototype v3 (Nunu) và trang bot của Orca: dải tab có Home và các chat khác của bot,
// VI: terminal và các file mở từ tab Files, chính cuộc chat, và cột Home của bot bên phải (BotHome.tsx, ẩn hiện bằng
// VI: Ctrl+L), nơi chứa cả Settings của bot (BotSettings.tsx).
// With a `tab` it is a tile of Developer mode (DTD-2052) and gets a bar with the bot's name on top. VI: Có `tab` thì nó là một ô của Developer mode (DTD-2052) và có thêm thanh mang tên bot ở trên.
import { ArrowRight, CalendarClock, FileText, PanelRight, Plus, SquareTerminal, X } from 'lucide-react';
import { useCallback, useContext, useState, type ReactNode } from 'react';
import type { BotView } from '../ai/bot-types';
import type { Tab } from '../ai/types';
import { BotHome } from './BotHome';
import { BotTile } from './BotTile';
import { FileView } from './FileView';
import { api } from './api';
import { refreshBots, showRoom, useBots, usePage } from './bot-store';
import { ChatPane, StatusChip } from './chat/ChatPane';
import { activateTab, addToBox, closeTab, patchTab, showProblem, useApp, useChats, useSay } from './store';
import { TerminalPane } from './TerminalPane';
import { InTile, PaneBar } from './Tile';
import { cn, IconButton, StatusGlyph, useTicking } from './ui';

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

export function BotPage({ tab, visible = true }: { tab?: Tab; visible?: boolean }) {
   const say = useSay();
   const { id: botId, shown: chosen, column: homeOpen, show } = usePage('bot', tab);
   const bot = useBots((state) => state.bots.find(({ id }) => id === botId));
   const loaded = useBots((state) => state.loaded);
   const rooms = useBots((state) => state.rooms);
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
         <PageFrame tab={tab} visible={visible} bar={null}>
            <div className="flex flex-1 items-center justify-center text-muted-foreground">
               {loaded ? say({ vi: 'Không có bot này.', en: 'There is no such bot.' }) : ''}
            </div>
         </PageFrame>
      );
   }
   const chats = bot.chats.filter(({ ended, kind }) => !ended && (kind === 'home' || kind === 'chat' || kind === 'automation'));
   const chatId = chats.some((chat) => chat.chatId === chosen) ? chosen! : bot.homeChatId;
   const shown = chats.find((chat) => chat.chatId === chatId);
   // Shows one of the bot's chats in place of any terminal. VI: Hiện một chat của bot thay cho terminal đang mở.
   const pick = (id: string) => {
      show(id);
      if (group) activateTab(terminalOf, group.id, '');
   };
   const needs = bot.items.filter(({ status }) => status === 'needs_you').length;
   return (
      <PageFrame
         tab={tab}
         visible={visible}
         bar={
            <>
               <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-6" />
               <strong className="min-w-0 truncate text-sm font-medium text-foreground">{bot.name}</strong>
               <ChatChip chatId={chatId} />
               {needs > 0 && <span className="hidden h-5 shrink-0 items-center rounded-full bg-agent-question/14 px-2 whitespace-nowrap text-agent-question @sm:inline-flex">{say({ vi: `${needs} việc cần bạn`, en: needs === 1 ? '1 needs you' : `${needs} need you` })}</span>}
            </>
         }
      >
      <div ref={watch} className="relative flex min-h-0 min-w-0 flex-1" data-bot={bot.name}>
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
                        show(chat.chatId);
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
                     visible={visible && !terminal}
                  />
               )}
               {terminals.map((tab) =>
                  tab.contentType === 'file' ? (
                     <FileView
                        key={tab.id}
                        tab={tab}
                        visible={visible && tab.id === terminal?.id}
                        onQuote={(quote) => {
                           pick(chatId);
                           addToBox(chatId, quote);
                        }}
                     />
                  ) : (
                     <TerminalPane key={tab.id} tab={tab} visible={visible && tab.id === terminal?.id} />
                  )
               )}
            </div>
         </div>
         {homeOpen && <BotHome key={bot.id} bot={bot} floating={floating} onChat={pick} />}
      </div>
      </PageFrame>
   );
}

// How the open chat stands. VI: Tình trạng của chat đang mở.
function ChatChip({ chatId }: { chatId: string }) {
   const state = useChats((chats) => chats[chatId]?.state);
   const spoke = useChats((chats) => !!chats[chatId]?.records.length);
   useTicking(state?.status === 'working');
   if (!state) return null;
   return <StatusChip state={state.status === 'starting' ? 'working' : state.status === 'idle' && spoke ? 'done' : state.status} since={state.turnStartedAt} />;
}

// A bot's or room's page as a tile: a bar of its own, and what is inside is drawn as on the page, not as tiles in a tile. Without a tab, just the page.
// VI: Trang của bot hay phòng khi là một ô: có thanh riêng, còn bên trong vẽ như ở cả trang chứ không phải ô trong ô. Không có tab thì chỉ là trang.
export function PageFrame({ tab, visible, bar, children }: { tab?: Tab; visible: boolean; bar: ReactNode; children: ReactNode }) {
   const say = useSay();
   const inTile = useContext(InTile);
   if (!tab) return children;
   return (
      <div data-pane={tab.id} data-page className="absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         {inTile && (
            <PaneBar named={!bar}>
               {bar}
               <span className="flex-1" />
               <IconButton label={say({ vi: 'Ẩn/hiện cột bên phải', en: 'Toggle the right column' })} className="size-6" active={tab.column} onClick={() => patchTab(tab.worktreeId, tab.id, { column: !tab.column })}>
                  <PanelRight />
               </IconButton>
            </PaneBar>
         )}
         <InTile.Provider value={undefined}>{children}</InTile.Provider>
      </div>
   );
}

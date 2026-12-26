// An agent or bot out of sight that waits for the person is answered from a card in the corner, after Tern (DTD-2044): the
// same card as in its chat, so the same request is answered and one no longer open is refused. The card never takes the focus,
// and steps back while the person types. VI: Agent hay bot đang khuất mà chờ người dùng thì trả lời được từ một thẻ ở góc, theo
// VI: Tern (DTD-2044): cùng thẻ như trong chat của nó, nên trả lời đúng yêu cầu đó và yêu cầu đã hết hiệu lực bị từ chối. Thẻ không
// VI: bao giờ giành focus, và lùi lại khi người dùng đang gõ.
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DESK, type ChatAnswer, type ChatRecord } from '../ai/types';
import { openAgent } from './Activity';
import { api } from './api';
import { Answer } from './BotHome';
import { showBot, useBots } from './bot-store';
import { BotTile } from './BotTile';
import { ApprovalCard } from './chat/Approval';
import { hotkey } from './keys';
import { AGENT_NAMES, cornered, inSight, showProblem, useApp, useChats, useSay, worktreeById, type ChatView } from './store';
import { AgentLogo, Button, cn, IconButton } from './ui';
import { useWorkers } from './workers';

const TYPING_MS = 1500;
// A shortcut pressed for one card must not answer the next, which the person has not read. VI: Phím tắt bấm cho thẻ này không được trả lời thẻ kế tiếp mà người dùng chưa đọc.
const READ_MS = 600;
type Approval = Extract<ChatRecord, { kind: 'approval' }>;

// Only a chat that says it waits is looked through, since long ones stream many times a second. VI: Chỉ xem chat đang báo là chờ, vì chat dài cập nhật nhiều lần mỗi giây.
const pendingIn = ({ state, records }: ChatView) => (state.status === 'waiting' ? records : []).findLast((record): record is Approval => record.kind === 'approval' && record.state === 'pending');

function useWaiting() {
   const say = useSay();
   const chats = useChats();
   const bots = useBots((state) => state.bots);
   const rooms = useBots((state) => state.rooms);
   const workers = useWorkers((state) => state.workers);
   const app = useApp();
   const { tabsByWorktree } = app;
   const seen = (worktreeId: string, tabId: string) => inSight(app, worktreeId, tabId) || cornered(app)?.id === tabId;
   const inTabs = Object.values(tabsByWorktree).flat().flatMap((tab) => {
      const chat = tab.chatId ? chats[tab.chatId] : undefined;
      const approval = chat && pendingIn(chat);
      if (!approval || seen(tab.worktreeId, tab.id)) return [];
      const worktree = worktreeById(tab.worktreeId);
      return [{ key: approval.id, chatId: tab.chatId!, approval, agent: chat.state.agent, who: (workers.some(({ chatId }) => chatId === tab.chatId) && tab.customLabel) || worktree?.displayName || worktree?.name || (tab.worktreeId === DESK ? say({ vi: 'Bàn chung', en: 'Shared desk' }) : ''), root: worktree?.path, open: () => openAgent(tab.worktreeId, tab.id) }];
   });
   // The bots and group chats in sight; their column is not always open. VI: Các bot và group chat đang hiện; cột của chúng không phải lúc nào cũng mở.
   const pages = Object.values(tabsByWorktree).flat().filter((tab) => (tab.contentType === 'bot' || tab.contentType === 'room') && seen(tab.worktreeId, tab.id));
   const inRooms = new Set(pages.flatMap(({ path, shown }) => {
      const talks = (rooms.find(({ id }) => id === path)?.talks ?? []).filter(({ ended }) => !ended);
      return Object.values((talks.find(({ id }) => id === shown) ?? talks.toSorted((one, other) => other.at - one.at)[0])?.chats ?? {});
   }));
   const ofBots = bots.flatMap((bot) => {
      const shown = (chatId?: string) =>
         pages.some((tab) => tab.path === bot.id && (chatId ? (tab.shown ?? bot.homeChatId) === chatId : tab.column)) ||
         (!!chatId && inRooms.has(chatId));
      const asks = bot.chats.flatMap(({ chatId }) => {
         const chat = chats[chatId];
         const approval = chat && pendingIn(chat);
         return approval && !shown(chatId) ? [{ key: approval.id, chatId, approval, agent: chat.state.agent, who: bot.name, bot, open: () => showBot(bot.id, chatId) }] : [];
      });
      // The bot's column shows its questions whichever chat is open. VI: Cột của bot hiện câu hỏi của nó dù đang mở chat nào.
      const items = shown() ? [] : bot.items.filter(({ status, ask }) => status === 'needs_you' && ask).map((item) => ({ key: `${bot.id}#${item.number}#${item.askedAt}`, item, who: bot.name, bot, open: () => showBot(bot.id, item.chatId) }));
      return [...asks, ...items];
   });
   return [...inTabs, ...ofBots];
}
export type Waiting = ReturnType<typeof useWaiting>[number];

// The card in sight, for its shortcuts (App.tsx). VI: Thẻ đang hiện, cho phím tắt của nó (App.tsx).
let front: { chatId: string; approval: Approval; since: number } | undefined;
export function answerFront(decision: ChatAnswer['decision']) {
   if (!front || Date.now() - front.since < READ_MS || front.approval.toolName === 'AskUserQuestion') return;
   const { chatId, approval } = front;
   front = undefined;
   api.chat.answer(chatId, approval.id, { decision }).catch(showProblem);
}

export function ReplyCard() {
   const say = useSay();
   const [later, setLater] = useState<string[]>([]);
   const [typing, setTyping] = useState(false);
   const [words, setWords] = useState<Record<string, string>>({});
   const card = useRef<HTMLDivElement>(null);
   const answering = useWorkers((state) => state.answering);
   const waiting = useWaiting().filter((one) => !later.includes(one.key) && !('chatId' in one && answering.includes(one.chatId)));
   const one = waiting[0];
   useEffect(() => {
      let timer: ReturnType<typeof setTimeout>;
      const typed = ({ target }: Event) => {
         if (!(target instanceof Element) || card.current?.contains(target)) return;
         setTyping(true);
         clearTimeout(timer);
         timer = setTimeout(() => setTyping(false), TYPING_MS);
      };
      // Heard after React, not in the capture phase: a state set before React hears of the typing makes it draw at once, with
      // any redraw still waiting, and that writes the old text back into the box being typed in.
      // VI: Nghe sau React, không ở pha capture: đổi state trước khi React biết có chữ gõ khiến nó vẽ ngay, kèm mọi lần vẽ còn
      // VI: chờ, và lần vẽ đó ghi chữ cũ đè lên ô đang gõ.
      addEventListener('input', typed);
      return () => {
         clearTimeout(timer);
         removeEventListener('input', typed);
      };
   }, []);
   const approval = one && 'approval' in one ? one : undefined;
   useEffect(() => {
      front = approval && !typing ? { chatId: approval.chatId, approval: approval.approval, since: Date.now() } : undefined;
      return () => void (front = undefined);
   }, [one?.key, typing]);
   if (!one) return null;
   const bot = 'bot' in one ? one.bot : undefined;
   return (
      <div
         ref={card}
         role="region"
         aria-label={say({ vi: 'Agent đang chờ bạn', en: 'An agent waits for you' })}
         data-reply-card
         inert={typing}
         className={cn(
            'fixed top-[52px] right-3.5 z-40 flex max-h-[calc(100vh-100px)] w-[380px] max-w-[calc(100vw-28px)] flex-col gap-2.5 overflow-auto rounded-xl border border-agent-question/50 bg-[color-mix(in_oklab,var(--agent-question)_7%,var(--background))] px-3.5 py-3 text-[13px] shadow-floating transition-[translate,opacity] duration-200 motion-reduce:transition-none',
            typing && '-translate-y-2 opacity-0'
         )}
      >
         <div className="flex items-center gap-2">
            {bot ? <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-4" /> : approval && <AgentLogo agent={approval.agent} />}
            <b className="min-w-0 truncate font-semibold">{one.who}</b>
            <span className="flex-1" />
            {waiting.length > 1 && <span className="text-muted-foreground">1/{waiting.length}</span>}
            <IconButton label={say({ vi: 'Ẩn thẻ', en: 'Hide card' })} onClick={() => setLater((before) => [...before, one.key])} className="size-6">
               <X />
            </IconButton>
         </div>
         {approval ? (
            <ApprovalCard key={one.key} floating chatId={approval.chatId} approval={approval.approval} root={'root' in approval ? approval.root : undefined} agentName={AGENT_NAMES[approval.agent]} />
         ) : (
            'item' in one && <Answer key={one.key} bot={one.bot} item={one.item} text={words[one.key] ?? ''} onText={(text) => setWords({ [one.key]: text })} />
         )}
         <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {approval && approval.approval.toolName !== 'AskUserQuestion' && (
               <span className="text-2xs whitespace-nowrap">
                  <kbd>{hotkey('Ctrl Shift Y')}</kbd> {say({ vi: 'cho phép', en: 'allow' })} · <kbd>{hotkey('Ctrl Shift N')}</kbd> {say({ vi: 'từ chối', en: 'deny' })}
               </span>
            )}
            <span className="flex-1" />
            <Button className="h-7 shrink-0 whitespace-nowrap" onClick={one.open}>
               {bot ? say({ vi: 'Mở bot', en: 'Open bot' }) : say({ vi: 'Mở tab', en: 'Open tab' })}
            </Button>
         </div>
      </div>
   );
}

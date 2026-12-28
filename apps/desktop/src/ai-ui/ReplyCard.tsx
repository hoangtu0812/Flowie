// An agent out of sight that waits for the person is answered from a card in the corner, after Tern (DTD-2044): the
// same card as in its chat, so the same request is answered and one no longer open is refused. The card never takes the focus,
// and steps back while the person types. VI: Agent đang khuất mà chờ người dùng thì trả lời được từ một thẻ ở góc, theo
// VI: Tern (DTD-2044): cùng thẻ như trong chat của nó, nên trả lời đúng yêu cầu đó và yêu cầu đã hết hiệu lực bị từ chối. Thẻ không
// VI: bao giờ giành focus, và lùi lại khi người dùng đang gõ.
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DESK, type ChatAnswer, type ChatRecord } from '../ai/types';
import { openAgent } from './Activity';
import { api } from './api';
import { ApprovalCard } from './chat/Approval';
import { hotkey } from './keys';
import { AGENT_NAMES, cornered, inSight, showProblem, useApp, useChats, useSay, worktreeById, type ChatView } from './store';
import { AgentLogo, Button, cn, IconButton, Leave } from './ui';
import { useWorkers } from './workers';

const TYPING_MS = 1500;
// A shortcut pressed for one card must not answer the next, which the person has not read. VI: Phím tắt bấm cho thẻ này không được trả lời thẻ kế tiếp mà người dùng chưa đọc.
const READ_MS = 600;
type Approval = Extract<ChatRecord, { kind: 'approval' }>;

// Only a chat that says it waits is looked through, since long ones stream many times a second. VI: Chỉ xem chat đang báo là chờ, vì chat dài cập nhật nhiều lần mỗi giây.
const pendingIn = ({ state, records }: ChatView) => (state.status === 'waiting' ? records : []).findLast((record): record is Approval => record.kind === 'approval' && record.state === 'pending');

// Every request a chat waits on; `seen` when its tile or the corner shows it already. VI: Mọi yêu cầu mà một chat đang chờ; `seen` khi ô của nó hoặc góc đã hiện yêu cầu đó.
export function useRequests() {
   const say = useSay();
   const chats = useChats();
   const workers = useWorkers((state) => state.workers);
   const app = useApp();
   const { tabsByWorktree } = app;
   const seen = (tabId: string) => inSight(app, tabId) || cornered(app)?.id === tabId;
   return Object.values(tabsByWorktree).flat().flatMap((tab) => {
      const chat = tab.chatId ? chats[tab.chatId] : undefined;
      const approval = chat && pendingIn(chat);
      if (!approval) return [];
      const worktree = worktreeById(tab.worktreeId);
      return [{ key: approval.id, tabId: tab.id, seen: seen(tab.id), chatId: tab.chatId!, approval, agent: chat.state.agent, who: (workers.some(({ chatId }) => chatId === tab.chatId) && tab.customLabel) || worktree?.displayName || worktree?.name || (tab.worktreeId === DESK ? say({ vi: 'Bàn chung', en: 'Shared desk' }) : ''), root: worktree?.path, open: () => openAgent(tab.worktreeId, tab.id) }];
   });
}
export type Waiting = ReturnType<typeof useRequests>[number];

// The card in sight, for its shortcuts (App.tsx). VI: Thẻ đang hiện, cho phím tắt của nó (App.tsx).
let front: { chatId: string; approval: Approval; since: number } | undefined;
export function answerFront(decision: ChatAnswer['decision']) {
   if (!front || Date.now() - front.since < READ_MS || front.approval.toolName === 'AskUserQuestion') return;
   const { chatId, approval } = front;
   front = undefined;
   api.chat.answer(chatId, approval.id, { decision }).catch(showProblem);
}

// `under`: below a page (Settings, Automations…), which gets lower for it, so the card covers none of the page's own buttons;
// at its left, for notices come up at the right. styles.css puts it beside a dialog that opens over the page.
// VI: `under`: nằm dưới một trang (Settings, Automations…), trang thấp lại nhường chỗ, nên thẻ không che nút nào của trang;
// VI: ở bên trái, vì thông báo hiện ở bên phải. styles.css đặt nó cạnh hộp thoại mở đè lên trang.
// `docked`: it rises from the "Needs you" button of the Dock instead, on every page, and steps aside while a menu of the Dock is open.
// VI: `docked`: thay vào đó nó mọc lên từ nút "Cần bạn" của thanh Dock, ở mọi trang, và nhường chỗ khi một menu của thanh đang mở.
export function ReplyCard({ under, docked }: { under: boolean; docked: boolean }) {
   const say = useSay();
   const [later, setLater] = useState<string[]>([]);
   const [typing, setTyping] = useState(false);
   const card = useRef<HTMLDivElement>(null);
   const answering = useWorkers((state) => state.answering);
   const covered = useApp(({ dockOpen, palette, overview }) => docked && (!!dockOpen || !!palette || overview));
   const waiting = useRequests().filter((one) => !one.seen && !covered && !later.includes(one.key) && !answering.includes(one.chatId));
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
   useEffect(() => {
      front = one && !typing ? { chatId: one.chatId, approval: one.approval, since: Date.now() } : undefined;
      return () => void (front = undefined);
   }, [one?.key, typing]);
   // Over the button it comes from, and inside the window. VI: Nằm trên nút mà nó mọc ra, và trong phạm vi cửa sổ.
   const neck = useRef<HTMLSpanElement>(null);
   useLayoutEffect(() => {
      if (!one || !docked) return;
      const bar = document.querySelector('[data-dock-bar]')!;
      const place = () => {
         const from = bar.querySelector('[data-dock-needs]')?.getBoundingClientRect();
         if (!from || !card.current) return;
         const middle = from.left + from.width / 2;
         const { offsetWidth } = card.current;
         const left = Math.max(6, Math.min(innerWidth - offsetWidth - 6, middle - offsetWidth / 2));
         Object.assign(card.current.style, { left: `${left}px`, transformOrigin: `${middle - left}px 100%` });
         neck.current!.style.left = `${middle - 1}px`;
      };
      place();
      const observer = new ResizeObserver(place);
      for (const part of [bar, ...bar.children]) observer.observe(part);
      addEventListener('resize', place);
      return () => {
         observer.disconnect();
         removeEventListener('resize', place);
      };
   }, [one?.key, docked]);
   if (!one) return null;
   return (
      <>
         {docked && <span ref={neck} aria-hidden data-dock-neck className={cn('pointer-events-none fixed bottom-[49px] z-[51] h-2 w-0.5 rounded-full bg-agent-question/60 transition-opacity', typing && 'opacity-0')} />}
         <div
            ref={card}
            role="region"
            aria-label={say({ vi: 'Agent đang chờ bạn', en: 'An agent waits for you' })}
            data-reply-card={under ? 'under' : ''}
            inert={typing}
            className={cn(
               'glass z-40 flex w-[380px] max-w-[calc(100vw-28px)] flex-col gap-2.5 overflow-auto rounded-xl border border-agent-question/50 px-3.5 py-3 text-[13px] transition-[translate,opacity] duration-200 motion-reduce:transition-none',
               docked ? 'fixed bottom-[58px] max-h-[calc(100vh-120px)] [--pop-from:22px]' : under ? 'mx-2.5 mb-2.5 max-h-[45vh] shrink-0 self-start' : 'fixed top-[52px] right-3.5 max-h-[calc(100vh-100px)]',
               typing ? cn(docked ? 'translate-y-2' : '-translate-y-2', 'opacity-0') : 'pop-in'
            )}
         >
            <div className="flex items-center gap-2">
               <AgentLogo agent={one.agent} />
               <b className="min-w-0 truncate font-semibold">{one.who}</b>
               <span className="flex-1" />
               {waiting.length > 1 && <span className="text-muted-foreground">1/{waiting.length}</span>}
               <IconButton label={say({ vi: 'Ẩn thẻ', en: 'Hide card' })} onClick={() => setLater((before) => [...before, one.key])} className="size-6">
                  <X />
               </IconButton>
            </div>
            <ApprovalCard key={one.key} floating chatId={one.chatId} approval={one.approval} root={one.root} agentName={AGENT_NAMES[one.agent]} />
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
               {one.approval.toolName !== 'AskUserQuestion' && (
                  <span className="text-2xs whitespace-nowrap">
                     <kbd>{hotkey('Ctrl Shift Y')}</kbd> {say({ vi: 'cho phép', en: 'allow' })} · <kbd>{hotkey('Ctrl Shift N')}</kbd> {say({ vi: 'từ chối', en: 'deny' })}
                  </span>
               )}
               <span className="flex-1" />
               <Button className="h-7 shrink-0 whitespace-nowrap" onClick={one.open}>
                  {say({ vi: 'Mở tab', en: 'Open tab' })}
               </Button>
            </div>
            <Leave to={docked ? 8 : undefined} />
         </div>
      </>
   );
}

// A group chat's page (DTD-1874): its conversations as tabs, each post of the owner with what the bots answered under it
// and a stop for the whole chain, the message box, and the room's column on the right (Ctrl+L).
// VI: Trang của group chat (DTD-1874): các cuộc trò chuyện là tab, mỗi bài của owner kèm những gì các bot trả lời bên dưới và nút
// VI: dừng cả chuỗi, ô nhập tin, và cột của phòng bên phải (Ctrl+L).
// It is a tile (DTD-2052), as a bot's page. VI: Nó là một ô (DTD-2052), như trang của bot.
import { ArrowRight, ArrowUp, AtSign, ChevronDown, ChevronRight, History, MessagesSquare, MoreHorizontal, Paperclip, Plus, Square, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { MOST_HOPS, type BotView, type RoomPost, type RoomView, type RoomWoke } from '../ai/bot-types';
import { flushSync } from 'react-dom';
import type { Worker } from '../ai/orchestration';
import { turnOf, workOf } from '../ai/turn';
import type { ChatRecord, Tab } from '../ai/types';
import { api } from './api';
import { leavePage, refreshBots, showBot, showRoom, useBots } from './bot-store';
import { PageFrame } from './BotPage';
import { BotTile } from './BotTile';
import { took } from './chat/activity';
import { ApprovalCard } from './chat/Approval';
import { AttachmentChip, useAttached } from './chat/Attachment';
import { TurnView, Work } from './chat/ChatPane';
import { modesOf } from './chat/Composer';
import { Markdown } from './chat/Markdown';
import { AnswerChoices, answersLabel, membersOf, roomLine, RoomTiles, TalkTitle, type TalkView } from './RoomParts';
import { useWorkers } from './workers';
import { AGENT_NAMES, drafts, openChat, patchTab, showProblem, showWorkerChat, useApp, useChats, useSay } from './store';
import { Button, cn, Dialog, IconButton, MenuItem, MenuLabel, Popover, shortTimeAgo, StatusGlyph, useTicking } from './ui';

// The page width under which the column floats over the conversation, as on a bot's page. VI: Độ rộng trang mà dưới mức này cột nổi trên cuộc trò chuyện, như trang của bot.
const FLOAT_BELOW = 560;

export function RoomPage({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const show = (shown: string) => patchTab(tab.worktreeId, tab.id, { shown });
   const all = useBots((state) => state.all);
   const room = useBots((state) => state.rooms.find(({ id }) => id === tab.path));
   const loaded = useBots((state) => state.loaded);
   const [floating, setFloating] = useState(false);
   // The history list: closed, or open towards the side that has room for it. VI: Danh sách lịch sử: đóng, hoặc mở về phía còn đủ chỗ.
   const [history, setHistory] = useState<'left' | 'right'>();
   const historyButton = useRef<HTMLSpanElement>(null);
   const showHistory = () => setHistory((historyButton.current?.getBoundingClientRect().left ?? 0) + 370 > innerWidth ? 'right' : 'left');
   const watch = useCallback((node: HTMLDivElement | null) => {
      if (!node) return;
      const observer = new ResizeObserver(([entry]) => setFloating(entry.contentRect.width < FLOAT_BELOW));
      observer.observe(node);
      return () => observer.disconnect();
   }, []);
   if (!room) {
      return (
         <PageFrame tab={tab} visible={visible} bar={null}>
            <div className="flex flex-1 items-center justify-center text-muted-foreground">
               {loaded ? say({ vi: 'Không có phòng này.', en: 'There is no such room.' }) : ''}
            </div>
         </PageFrame>
      );
   }
   const open = room.talks.filter(({ ended }) => !ended);
   const talk = open.find(({ id }) => id === tab.shown) ?? [...open].sort((one, other) => other.at - one.at)[0];
   const newTalk = () =>
      void api.rooms.newTalk(room.id).then(({ id }) => {
         refreshBots();
         show(id);
      }, showProblem);
   return (
      <PageFrame
         tab={tab}
         visible={visible}
         bar={
            <>
               <MessagesSquare className="size-[17px] shrink-0 text-hot" />
               <strong className="min-w-0 truncate text-sm font-medium text-foreground">{room.name}</strong>
               <RoomTiles room={room} size="size-6" />
               {room.talks.some(({ busy }) => busy.length) && <span className="hidden h-5 min-w-0 items-center truncate rounded-full bg-foreground/8 px-2 whitespace-nowrap @sm:inline-flex">{roomLine(room.talks, all, say)}</span>}
            </>
         }
      >
      <div ref={watch} className="relative flex min-h-0 min-w-0 flex-1" data-room-page={room.name}>
         <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
               <div className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
               {open.map((one) => (
                  <div
                     key={one.id}
                     className={cn('group flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px]', one.id === talk?.id ? 'bg-foreground/9' : 'text-muted-foreground hover:bg-foreground/5')}
                  >
                     <button type="button" data-room-tab={one.id} className="flex items-center gap-1.5" onClick={() => show(one.id)}>
                        <MessagesSquare className="size-3.5" />
                        <span className="max-w-[180px] truncate">
                           <TalkTitle talk={one} />
                        </span>
                     </button>
                     <button
                        type="button"
                        aria-label={say({ vi: 'Đóng cuộc trò chuyện', en: 'Close conversation' })}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        onClick={() => {
                           if ((one.busy.length || one.open.length) && !confirm(say({ vi: 'Bot đang làm trong cuộc trò chuyện này. Đóng và dừng chúng?', en: 'Bots are at work in this conversation. Close it and stop them?' }))) return;
                           void api.rooms.closeTalk(room.id, one.id).then(refreshBots, showProblem);
                        }}
                     >
                        <X className="size-3.5" />
                     </button>
                  </div>
               ))}
               <IconButton label={say({ vi: 'Cuộc trò chuyện mới', en: 'New conversation' })} onClick={newTalk}>
                  <Plus />
               </IconButton>
               </div>
               <Closed key={room.id} room={room} side={history} anchor={historyButton} onOpen={showHistory} onClose={() => setHistory(undefined)} />
            </div>
            {talk ? (
               <Talk key={talk.id} room={room} talk={talk} />
            ) : (
               <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-5 text-center" data-room-none>
                  <MessagesSquare className="size-8 text-muted-foreground" />
                  <h2 className="m-0 text-[15px] font-semibold">{say({ vi: 'Không còn cuộc trò chuyện nào đang mở', en: 'No conversation is open' })}</h2>
                  <p className="m-0 text-[13px] text-muted-foreground">{say({ vi: 'Mở lại một cuộc trong Lịch sử, hoặc bắt đầu cuộc mới.', en: 'Open one again from History, or start a new one.' })}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                     <Button onClick={showHistory}>
                        <History className="size-4" />
                        {say({ vi: 'Lịch sử', en: 'History' })}
                     </Button>
                     <Button primary onClick={newTalk}>
                        <Plus className="size-4" />
                        {say({ vi: 'Cuộc trò chuyện mới', en: 'New conversation' })}
                     </Button>
                  </div>
                  <p className="m-0 text-xs text-muted-foreground">{say({ vi: 'Lần sau mở phòng, cuộc có bài mới nhất tự mở lại.', en: 'Next time you open the room, the latest conversation opens again.' })}</p>
               </div>
            )}
         </div>
         {tab.column && <Column key={room.id} room={room} floating={floating} />}
      </div>
      </PageFrame>
   );
}

// When a closed conversation was last written in: the time today, "Yesterday", else the day.
// VI: Lần viết cuối của cuộc đã đóng: hôm nay thì ghi giờ, hôm qua ghi "Hôm qua", cũ hơn ghi ngày.
function dayOf(at: number, say: ReturnType<typeof useSay>) {
   const then = new Date(at);
   const day = new Date();
   if (then.toDateString() === day.toDateString()) return then.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
   day.setDate(day.getDate() - 1);
   return then.toDateString() === day.toDateString() ? say({ vi: 'Hôm qua', en: 'Yesterday' }) : then.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
}

// The history button and its list of closed conversations, newest first: a click opens one again, the bin deletes it
// for good after asking.
// VI: Nút lịch sử và danh sách cuộc đã đóng, mới nhất trước: bấm để mở lại, thùng rác xoá hẳn sau khi hỏi.
function Closed({ room, side, anchor, onOpen, onClose }: { room: RoomView; side?: 'left' | 'right'; anchor: RefObject<HTMLSpanElement | null>; onOpen: () => void; onClose: () => void }) {
   const say = useSay();
   const [deleting, setDeleting] = useState<TalkView>();
   const closed = room.talks.filter(({ ended }) => ended).sort((one, other) => other.at - one.at);
   const title = (talk: TalkView) => talk.title || say({ vi: 'Cuộc trò chuyện mới', en: 'New conversation' });
   return (
      <span ref={anchor} className="relative">
         <IconButton label={say({ vi: 'Lịch sử', en: 'History' })} expanded={!!side} active={!!side} onClick={side ? onClose : onOpen}>
            <History />
         </IconButton>
         <Popover open={!!side} onClose={onClose} anchor={anchor} className={cn('top-8 flex max-h-96 w-[360px] flex-col p-1.5', side === 'right' ? 'right-0' : 'left-0')}>
            <div className="flex items-center gap-2 px-2 py-1">
               <b className="flex-1 text-[13px] font-semibold">{say({ vi: 'Lịch sử', en: 'History' })}</b>
               {closed.length > 0 && <span className="text-2xs text-muted-foreground">{say({ vi: `${closed.length} cuộc đã đóng`, en: `${closed.length} closed` })}</span>}
            </div>
            {!closed.length && <p className="m-0 px-2 py-4 text-center text-[13px] text-muted-foreground">{say({ vi: 'Chưa có cuộc trò chuyện nào đã đóng.', en: 'No closed conversations yet.' })}</p>}
            {closed.length > 0 && (
               <>
                  <div className="min-h-0 overflow-y-auto">
                     {closed.map((talk) => (
                        <div key={talk.id} data-room-closed={talk.id} className="group flex items-center gap-1 rounded-md pr-1 hover:bg-foreground/8">
                           <button
                              type="button"
                              className="flex min-w-0 flex-1 items-start gap-2 px-2 py-1.5 text-left"
                              onClick={() => {
                                 onClose();
                                 showRoom(room.id, talk.id);
                              }}
                           >
                              <MessagesSquare className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                              <span className="min-w-0 flex-1">
                                 <span className="flex items-center gap-2 text-[13px]">
                                    <span className="min-w-0 flex-1 truncate font-medium">{title(talk)}</span>
                                    <span className="text-2xs text-muted-foreground">{dayOf(talk.at, say)}</span>
                                 </span>
                                 <span className="block truncate text-xs text-muted-foreground">
                                    {talk.last?.name ?? say({ vi: 'Bạn', en: 'You' })}: {talk.last?.text}
                                 </span>
                              </span>
                           </button>
                           <IconButton
                              label={say({ vi: 'Xoá cuộc trò chuyện', en: 'Delete conversation' })}
                              className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                              onClick={() => {
                                 onClose();
                                 setDeleting(talk);
                              }}
                           >
                              <Trash2 />
                           </IconButton>
                        </div>
                     ))}
                  </div>
                  <p className="m-0 px-2 pt-1.5 pb-0.5 text-2xs text-muted-foreground">
                     {say({ vi: 'Bấm một cuộc để mở lại và nhắn tiếp. Cuộc không có bài không hiện ở đây.', en: 'Click one to open it again and go on. Conversations without posts are not listed.' })}
                  </p>
               </>
            )}
         </Popover>
         <Dialog open={!!deleting} onClose={() => setDeleting(undefined)} width="w-[440px]" role="alertdialog">
            {deleting && (
               <>
                  <h2 className="m-0 text-lg font-semibold">{say({ vi: `Xoá hẳn cuộc trò chuyện “${title(deleting)}”?`, en: `Delete the conversation “${title(deleting)}” for good?` })}</h2>
                  <p className="m-0 text-muted-foreground">
                     {say({ vi: 'Các bài trong cuộc này bị xoá và không lấy lại được. Các cuộc khác và chat riêng của bot vẫn còn.', en: 'Its posts are deleted and cannot be brought back. Other conversations and the bots’ own chats stay.' })}
                  </p>
                  <div className="flex justify-end gap-2">
                     <Button onClick={() => setDeleting(undefined)}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
                     <Button
                        className="border-transparent bg-destructive text-white hover:bg-destructive/90!"
                        onClick={() => {
                           setDeleting(undefined);
                           void api.rooms.removeTalk(room.id, deleting.id).then(refreshBots, showProblem);
                        }}
                     >
                        {say({ vi: 'Xoá', en: 'Delete' })}
                     </Button>
                  </div>
               </>
            )}
         </Dialog>
      </span>
   );
}

function Talk({ room, talk }: { room: RoomView; talk: TalkView }) {
   const say = useSay();
   const all = useBots((state) => state.all);
   const workers = useWorkers((state) => state.workers);
   const link = useApp((state) => state.link);
   const [posts, setPosts] = useState<RoomPost[]>();
   // The conversation as it was when the posts were read, so a bot's running part goes in the same step as its post comes.
   // VI: Cuộc trò chuyện đúng lúc các bài được đọc, để phần đang chạy của bot mất đi cùng lúc bài của nó hiện ra.
   const [seen, setSeen] = useState(talk);
   // The daemon tells of any change by a new list of rooms (bot-store.ts), so the posts are read again with it.
   // VI: Daemon báo mọi thay đổi bằng danh sách phòng mới (bot-store.ts), nên các bài được đọc lại theo nó.
   useEffect(() => {
      let gone = false;
      void api.rooms.posts(room.id, talk.id).then((next) => {
         if (gone) return;
         setPosts(next);
         setSeen(talk);
      }, () => {});
      return () => void (gone = true);
   }, [room, talk.id, link]);
   const members = membersOf(room, all);
   const names = [...new Set([...members.map(({ name }) => name), ...(posts ?? []).flatMap(({ name }) => name ?? [])])];
   const mine = workers.filter(({ status, coordinator }) => status === 'running' && Object.values(talk.chats).some((chatId) => coordinator === `chat:${chatId}`));
   useTicking(seen.busy.length > 0);

   // New posts and steps keep the end in view unless the reader has scrolled up. VI: Bài và bước mới giữ phần cuối trong tầm nhìn, trừ khi người đọc đã cuộn lên.
   const list = useRef<HTMLDivElement>(null);
   const atEnd = useRef(true);
   const count = `${posts?.length} ${seen.busy.map(({ botId, waiting }) => botId + waiting)}`;
   const nearEnd = (at: HTMLDivElement) => at.scrollHeight - at.scrollTop - at.clientHeight < 40;
   // Someone sent here to see what one bot does (`roomBotId`) is taken to that part instead, and again until every running
   // part has its steps, as those above and below it change its place.
   // VI: Người được đưa tới đây để xem một bot làm gì (`roomBotId`) thì được cuộn tới phần đó, và cuộn lại cho tới khi mọi phần
   // VI: đang chạy đã có các bước, vì những phần ở trên và dưới làm nó đổi chỗ.
   const follow = () => {
      const at = list.current;
      const jump = useApp.getState().roomBotId;
      // Several rooms can be in sight as tiles; the jump is for one conversation. VI: Nhiều phòng có thể cùng hiện dưới dạng ô; lần nhảy chỉ dành cho một cuộc trò chuyện.
      const roomBotId = jump?.talkId === talk.id ? jump.botId : undefined;
      if (!at) return;
      const part = roomBotId && at.querySelector(`[data-room-busy="${roomBotId}"]`);
      if (part) {
         part.scrollIntoView({ block: 'start' });
         atEnd.current = nearEnd(at);
         const chats = useChats.getState();
         if (seen.busy.some(({ botId }) => !chats[talk.chats[botId]] || chats[talk.chats[botId]].partial)) return;
      } else if (atEnd.current) at.scrollTo({ top: at.scrollHeight });
      if (roomBotId && posts) useApp.setState({ roomBotId: undefined });
   };
   // Also when someone is sent to a conversation already in sight. VI: Cả khi được đưa tới một cuộc trò chuyện đang hiện sẵn.
   const sentTo = useApp(({ roomBotId }) => (roomBotId?.talkId === talk.id ? roomBotId : undefined));
   useLayoutEffect(follow, [count, sentTo]);

   const asks = (posts ?? []).filter((post) => !post.botId);
   return (
      <>
         <div
            ref={list}
            className="min-h-0 flex-1 overflow-y-auto"
            data-room-posts
            onScroll={({ currentTarget }) => (atEnd.current = nearEnd(currentTarget))}
         >
            <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-5 py-5">
               {posts && !posts.length && (
                  <p className="m-0 py-10 text-center text-[13px] text-muted-foreground">
                     {say({ vi: 'Nhắn cả phòng để bắt đầu. Dùng @ để gọi đúng một bot.', en: 'Message the room to start. Use @ to call one bot.' })}
                  </p>
               )}
               {asks.map((ask) => (
                  <Chain key={ask.id} room={room} talk={seen} follow={follow} ask={ask} replies={posts!.filter((post) => post.botId && post.root === ask.id)} names={names} workers={mine.filter(({ root }) => root === ask.id)} />
               ))}
            </div>
         </div>
         <Box room={room} talk={talk} members={members} onPosted={(post) => {
            atEnd.current = true;
            setPosts((now) => (now?.some(({ id }) => id === post.id) ? now : [...(now ?? []), post]));
            refreshBots();
         }} />
      </>
   );
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// One post of the owner and everything that came of it. VI: Một bài của owner và mọi thứ sinh ra từ nó.
function Chain({ room, talk, follow, ask, replies, names, workers }: { room: RoomView; talk: TalkView; follow: () => void; ask: RoomPost; replies: RoomPost[]; names: string[]; workers: Worker[] }) {
   const say = useSay();
   const all = useBots((state) => state.all);
   const nameOf = (id: string) => all.find((bot) => bot.id === id)?.name ?? replies.find(({ botId }) => botId === id)?.name ?? '?';
   const busy = talk.busy.filter(({ root }) => root === ask.id);
   const waits = talk.open.filter(({ botId, root }) => root === ask.id && !busy.some((one) => one.botId === botId));
   const joined = new Set([...replies.map(({ botId }) => botId), ...busy.map(({ botId }) => botId), ...waits.map(({ botId }) => botId)]).size;
   const hops = say({ vi: `${ask.hops ?? 0} / ${MOST_HOPS} lần chuyển việc`, en: `${ask.hops ?? 0} / ${MOST_HOPS} hand-overs` });
   const goesOn = !ask.stopped && busy.length + waits.length + workers.length > 0;
   const row = (id: string, key: string, children: ReactNode) => {
      const bot = all.find((one) => one.id === id);
      return (
         <div key={key} className="flex gap-2.5">
            <BotTile name={nameOf(id)} picture={bot?.picture} url={bot?.pictureUrl} size="size-7" />
            <div className="min-w-0 flex-1">{children}</div>
         </div>
      );
   };
   return (
      <section className="flex flex-col gap-3" data-room-ask={ask.id}>
         <div className="flex max-w-[85%] flex-col gap-1.5 self-end rounded-2xl bg-foreground/6 px-4 py-2.5 text-[14px] leading-[1.6]" title={clock(ask.at)}>
            <Markdown text={ask.text} names={names} />
            {!!ask.attachments?.length && (
               <span className="flex flex-wrap gap-1.5">
                  {ask.attachments.map((file) => (
                     <AttachmentChip key={file.path} file={file} />
                  ))}
               </span>
            )}
         </div>
         {(joined > 0 || ask.stopped) && (
            <div className="flex min-h-7 items-center gap-2 text-[12.5px] text-muted-foreground" data-room-chain>
               <span className="flex-1">
                  {ask.stopped ? say({ vi: 'Đã dừng', en: 'Stopped' }) : say({ vi: `${joined} bot đã tham gia`, en: joined === 1 ? '1 bot took part' : `${joined} bots took part` })} · {hops}
               </span>
               {goesOn && (
                  <Button className="h-7 text-destructive" onClick={() => void api.rooms.stop(room.id, talk.id, ask.id).then(refreshBots, showProblem)}>
                     <Square className="size-3" />
                     {say({ vi: 'Dừng cả chuỗi', en: 'Stop all' })}
                  </Button>
               )}
            </div>
         )}
         {(replies.length > 0 || goesOn) && (
            <div className="flex flex-col gap-4 border-l border-border pl-4">
               {replies.map((post) =>
                  row(
                     post.botId!,
                     post.id,
                     <div data-room-post={post.name}>
                        <div className="text-[13px]">
                           <b className="font-semibold">{post.name}</b> <span className="ml-1 text-2xs text-muted-foreground">{clock(post.at)}</span>
                        </div>
                        {post.ms !== undefined && <Worked room={room} talk={talk} post={post} ms={post.ms} root={all.find(({ id }) => id === post.botId)?.home} />}
                        {post.text && (
                           <div className="text-[14px] leading-[1.6]">
                              <Markdown text={post.text} names={names} />
                           </div>
                        )}
                        {post.error && <div className="text-[13px] text-destructive">{post.error}</div>}
                        {post.woke?.map((woke) => (
                           <div key={woke.botId + woke.refused} data-room-woke={woke.name} className="mt-1 flex items-center gap-1 text-[12.5px] text-muted-foreground">
                              <ArrowRight className="size-3 shrink-0" />
                              {wokeWords(woke, say)}
                           </div>
                        ))}
                     </div>
                  )
               )}
               {goesOn && busy.map(({ botId }) => row(botId, `busy-${botId}`, <Working chatId={talk.chats[botId]} bot={all.find(({ id }) => id === botId)} follow={follow} />))}
               {goesOn && waits.map(({ botId }, at) => row(botId, `wait-${botId}-${at}`, <div className="pt-1 text-[13px] text-muted-foreground">{say({ vi: `${nameOf(botId)} sẽ làm khi xong việc đang làm`, en: `${nameOf(botId)} starts once it is free` })}</div>))}
               {goesOn &&
                  workers.map((worker) => (
                     <button
                        key={worker.id}
                        type="button"
                        data-room-worker={worker.id}
                        title={worker.task}
                        onClick={() => void showWorkerChat(worker)}
                        className="flex items-center gap-2 self-start rounded-md px-1.5 py-1 text-[13px] hover:bg-foreground/5"
                     >
                        <StatusGlyph state="working" />
                        Worker {worker.name}
                     </button>
                  ))}
            </div>
         )}
         {ask.stopped && (
            <p className="m-0 text-[12.5px] text-muted-foreground" data-room-stopped>
               {ask.stopped.length
                  ? say({ vi: `Bạn đã dừng. ${ask.stopped.map(nameOf).join(', ')} không chạy tiếp cho yêu cầu này.`, en: `You stopped this. ${ask.stopped.map(nameOf).join(', ')} will not go on with it.` })
                  : say({ vi: 'Bạn đã dừng yêu cầu này.', en: 'You stopped this request.' })}
            </p>
         )}
         {!!ask.cut?.length && !ask.stopped && (
            <p className="m-0 text-[12.5px] text-muted-foreground" data-room-cut>
               {say({ vi: `Flowie khởi động lại khi ${ask.cut.map(nameOf).join(', ')} đang làm. Hãy nhắn lại nếu bạn vẫn cần.`, en: `Flowie restarted while ${ask.cut.map(nameOf).join(', ')} was at work. Post again if you still need it.` })}
            </p>
         )}
      </section>
   );
}

const wokeWords = ({ name, refused }: RoomWoke, say: ReturnType<typeof useSay>) =>
   refused === 'hops'
      ? say({ vi: `Không đánh thức ${name}: đã đủ ${MOST_HOPS} lần chuyển việc cho bài này`, en: `${name} was not woken: this post has had its ${MOST_HOPS} hand-overs` })
      : refused === 'paused'
        ? say({ vi: `Không đánh thức ${name}: bot đang tạm dừng`, en: `${name} was not woken: the bot is paused` })
        : say({ vi: `Đã đánh thức ${name}`, en: `Woke ${name}` });

// How long a bot worked on its post: folded, and a click reads its steps from the daemon and shows them as its own chat does.
// VI: Bot đã làm bài này bao lâu: gấp lại, bấm vào thì đọc các bước từ daemon và hiện như trong chat riêng của nó.
function Worked({ room, talk, post, ms, root }: { room: RoomView; talk: TalkView; post: RoomPost; ms: number; root?: string }) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const [steps, setSteps] = useState<ChatRecord[]>();
   const toggle = () => {
      setOpen(!open);
      if (open) return;
      void api.rooms.steps(room.id, talk.id, post.id).then(
         (turn) => setSteps(workOf(turn, !!post.error)),
         (cause) => {
            setOpen(false);
            showProblem(cause);
         }
      );
   };
   return (
      <div className="mt-1 mb-3.5 flex flex-col gap-3.5 text-[14px] leading-[1.6]">
         <button type="button" data-room-worked aria-expanded={open} onClick={toggle} className="flex w-full items-center gap-1 border-b border-border pb-2 text-left text-[13.5px] text-muted-foreground">
            Worked for {took(ms)}
            {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
         </button>
         {open && !!steps?.length && <Work records={steps} root={root} />}
         {open && steps && !steps.length && <p className="m-0 text-[13px] text-muted-foreground">{say({ vi: 'Các bước này không còn được lưu.', en: 'These steps are no longer kept.' })}</p>}
      </div>
   );
}

// A member at work, as its own chat shows it: for how long, its steps and the answer as it is written; and its question to
// the owner. Its chat is followed only while it works.
// VI: Một thành viên đang làm, như chat riêng của nó hiện: từ bao lâu, các bước và câu trả lời đang viết; và điều nó hỏi
// VI: owner. Chat của nó chỉ được theo dõi khi đang làm.
function Working({ chatId, bot, follow }: { chatId: string; bot?: BotView; follow: () => void }) {
   const say = useSay();
   const chat = useChats((chats) => chats[chatId]);
   const folder = bot?.folder;
   const agent = bot?.agent;
   useEffect(() => {
      if (folder && agent) void openChat(chatId, `bot::${folder}`, agent).catch(showProblem);
   }, [chatId, folder, agent]);
   const records = chat?.records ?? [];
   // The turn just ended stays until its post takes its place. VI: Lượt vừa kết thúc còn ở lại tới khi bài của nó thay chỗ.
   const last = records.at(-1);
   const end = last?.kind === 'turn' ? last : undefined;
   const asked = records.filter((record): record is Extract<ChatRecord, { kind: 'approval' }> => record.kind === 'approval' && record.state === 'pending');
   useLayoutEffect(follow, [chat?.records]);
   return (
      <div className="flex flex-col gap-2" data-room-working={bot?.name} data-room-busy={bot?.id}>
         <div className="text-[13px] font-semibold">{bot?.name}</div>
         <div className="flex flex-col gap-3.5 text-[14px] leading-[1.6]">
            <TurnView
               turn={{ work: workOf(turnOf(records, end?.id), true) }}
               chatId={chatId}
               live
               startedAt={chat?.state.turnStartedAt ?? (end && end.at - end.ms)}
               root={bot?.home}
               newest
               status={chat?.state.status}
               approvalPending={asked.length > 0}
               behind={false}
            />
         </div>
         {asked.length > 0 && (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
               <span className="size-2 shrink-0 rounded-full bg-agent-question" />
               {say({ vi: 'Chờ bạn duyệt', en: 'Waiting for your approval' })}
            </div>
         )}
         {asked.map((approval) => (
            <ApprovalCard key={approval.id} chatId={chatId} approval={approval} root={bot?.home} agentName={bot?.name} />
         ))}
      </div>
   );
}

// The message box: `@` offers the members, files go along, and who answers can be changed here.
// VI: Ô nhập tin: `@` gợi ý thành viên, gửi kèm được file, và đổi được ai trả lời.
function Box({ room, talk, members, onPosted }: { room: RoomView; talk: TalkView; members: BotView[]; onPosted: (post: RoomPost) => void }) {
   const say = useSay();
   const [text, setText] = useState(() => drafts.get(talk.id) ?? '');
   const [caret, setCaret] = useState(0);
   const [at, setAt] = useState(0);
   const [closed, setClosed] = useState(false);
   const [menu, setMenu] = useState(false);
   const [sending, setSending] = useState(false);
   const { attached, attach, setAttached } = useAttached(talk.id);
   const picker = useRef<HTMLInputElement>(null);
   const area = useRef<HTMLTextAreaElement>(null);
   const who = useRef<HTMLButtonElement>(null);
   // What is typed stays when another tab or page is opened. VI: Chữ đang gõ còn nguyên khi mở tab hay trang khác.
   useEffect(() => void (text ? drafts.set(talk.id, text) : drafts.delete(talk.id)), [text]);
   const word = closed ? undefined : /(?:^|\s)@([^@\n]{0,60})$/.exec(text.slice(0, caret))?.[1];
   const options = word === undefined ? [] : members.filter(({ name }) => name.toLowerCase().includes(word.toLowerCase()));
   // The caret is set before the next key arrives, or fast typing would land at the end. VI: Con trỏ được đặt trước phím kế tiếp, nếu không chữ gõ nhanh sẽ rơi xuống cuối.
   const put = (next: string, position: number) => {
      flushSync(() => {
         setText(next);
         setCaret(position);
      });
      area.current?.focus();
      area.current?.setSelectionRange(position, position);
   };
   const pick = (bot: BotView) => {
      const start = caret - (word?.length ?? 0);
      put(`${text.slice(0, start)}${bot.name} ${text.slice(caret)}`, start + bot.name.length + 1);
      setClosed(true);
   };
   const send = async () => {
      if (sending || (!text.trim() && !attached.length)) return;
      setSending(true);
      try {
         onPosted(await api.rooms.post(room.id, talk.id, text, attached.map(({ file }) => file)));
         setText('');
         setAttached([]);
      } catch (cause) {
         showProblem(cause);
      }
      setSending(false);
      requestAnimationFrame(() => area.current?.focus());
   };
   const answers = (choice: RoomView['answers'], one?: string) => {
      setMenu(false);
      void api.rooms.update(room.id, { answers: choice, one }).then(refreshBots, showProblem);
   };
   return (
      <div className="mx-auto w-full max-w-[760px] shrink-0 px-5 pb-4">
         <div
            className="relative flex flex-col gap-2 rounded-2xl border border-border bg-background px-3 pt-3 pb-2 shadow-sm focus-within:border-ring"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
               event.preventDefault();
               void attach([...event.dataTransfer.files]);
            }}
         >
            {options.length > 0 && (
               <div role="listbox" className="absolute bottom-full left-2 z-30 mb-1 w-60 rounded-lg border border-border bg-card p-1 shadow-floating">
                  {options.map((bot, index) => (
                     <button
                        key={bot.id}
                        type="button"
                        role="option"
                        aria-selected={index === at % options.length}
                        data-room-mention={bot.name}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => pick(bot)}
                        className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]', index === at % options.length ? 'bg-foreground/8' : 'hover:bg-foreground/5')}
                     >
                        <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} />
                        <span className="min-w-0 flex-1 truncate">{bot.name}</span>
                     </button>
                  ))}
               </div>
            )}
            {attached.length > 0 && (
               <div className="flex flex-wrap gap-1.5">
                  {attached.map(({ file, preview }) => (
                     <AttachmentChip key={file.path} file={file} preview={preview} onRemove={() => setAttached((now) => now.filter((one) => one.file !== file))} />
                  ))}
               </div>
            )}
            <textarea
               ref={area}
               autoFocus
               rows={1}
               value={text}
               data-room-box
               aria-label={say({ vi: 'Nhắn cả phòng', en: 'Message the room' })}
               placeholder={say({ vi: 'Nhắn cả phòng, @ để gọi một bot', en: 'Message the room, @ to call one bot' })}
               className="field-sizing-content max-h-[200px] min-h-[24px] w-full resize-none bg-transparent px-1 text-[14px] leading-[1.6] outline-none"
               onChange={(event) => {
                  setText(event.target.value);
                  setCaret(event.target.selectionStart);
                  setClosed(false);
                  setAt(0);
               }}
               onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
               onPaste={(event) => {
                  const files = [...event.clipboardData.files];
                  if (!files.length) return;
                  event.preventDefault();
                  void attach(files);
               }}
               onKeyDown={(event) => {
                  // Not while an input method is still composing a word. VI: Không khi bộ gõ còn đang ghép chữ.
                  if (event.nativeEvent.isComposing) return;
                  if (options.length) {
                     if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                        event.preventDefault();
                        return setAt((now) => (now + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
                     }
                     if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
                        event.preventDefault();
                        return pick(options[at % options.length]);
                     }
                     if (event.key === 'Escape') return setClosed(true);
                  }
                  if (event.key === 'Enter' && !event.shiftKey) {
                     event.preventDefault();
                     void send();
                  }
               }}
            />
            <div className="flex items-center gap-1">
               <input
                  ref={picker}
                  type="file"
                  multiple
                  hidden
                  onChange={(event) => {
                     void attach([...(event.target.files ?? [])]);
                     event.target.value = '';
                  }}
               />
               <IconButton label={say({ vi: 'Đính kèm file', en: 'Attach files' })} onClick={() => picker.current?.click()}>
                  <Paperclip />
               </IconButton>
               <IconButton
                  label={say({ vi: 'Gọi một bot', en: 'Call a bot' })}
                  onClick={() => {
                     const before = text.slice(0, caret);
                     const sign = before && !/\s$/.test(before) ? ' @' : '@';
                     setClosed(false);
                     setAt(0);
                     put(before + sign + text.slice(caret), caret + sign.length);
                  }}
               >
                  <AtSign />
               </IconButton>
               <span className="relative min-w-0">
                  <button ref={who} type="button" data-room-who aria-expanded={menu} onClick={() => setMenu(!menu)} className="flex h-7 max-w-full items-center gap-1 rounded-md px-1.5 text-[12.5px] text-muted-foreground hover:bg-foreground/6">
                     <span className="truncate">
                        {say({ vi: 'Trả lời:', en: 'Answers:' })} <b className="font-medium text-foreground">{answersLabel(room.answers, members.find(({ id }) => id === room.one)?.name, say)}</b>
                     </span>
                     <ChevronDown className="size-3 shrink-0" />
                  </button>
                  <Popover open={menu} onClose={() => setMenu(false)} anchor={who} className="bottom-8 left-0 w-56">
                     <MenuItem onClick={() => answers('mentioned')}>{answersLabel('mentioned', undefined, say)}</MenuItem>
                     <MenuLabel>{say({ vi: 'Một bot cố định', en: 'One chosen bot' })}</MenuLabel>
                     {members.map((bot) => (
                        <MenuItem key={bot.id} onClick={() => answers('one', bot.id)}>
                           <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-4" />
                           {bot.name}
                        </MenuItem>
                     ))}
                     <div className="my-1 border-t border-border" />
                     <MenuItem onClick={() => answers('all')}>{answersLabel('all', undefined, say)}</MenuItem>
                  </Popover>
               </span>
               <span className="flex-1" />
               <button
                  type="button"
                  aria-label={say({ vi: 'Gửi', en: 'Send' })}
                  disabled={sending || (!text.trim() && !attached.length)}
                  onClick={() => void send()}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-40"
               >
                  <ArrowUp className="size-4" />
               </button>
            </div>
         </div>
      </div>
   );
}

// The room's column: its members, who answers, the limit, and deleting the room.
// VI: Cột của phòng: thành viên, ai trả lời, giới hạn, và xoá phòng.
function Column({ room, floating }: { room: RoomView; floating: boolean }) {
   const say = useSay();
   const all = useBots((state) => state.all);
   const members = membersOf(room, all);
   const others = all.filter(({ id }) => !room.members.includes(id));
   // The menu open now: the room's, a member's (by id) or the bots to add. VI: Menu đang mở: của phòng, của một thành viên (theo id) hay các bot để thêm.
   const [menu, setMenu] = useState('');
   const [name, setName] = useState<string>();
   const change = (next: Parameters<typeof api.rooms.update>[1]) => {
      setMenu('');
      void api.rooms.update(room.id, next).then(refreshBots, showProblem);
   };
   const rename = () => {
      if (name?.trim() && name.trim() !== room.name) change({ name });
      setName(undefined);
   };
   const remove = () => {
      setMenu('');
      if (!confirm(say({ vi: `Xoá phòng ${room.name}? Các cuộc trò chuyện trong phòng bị xoá và không lấy lại được. Các bot vẫn còn.`, en: `Delete the room ${room.name}? Its conversations are deleted and cannot be brought back. The bots stay.` }))) return;
      void api.rooms.remove(room.id).then(() => {
         leavePage('room', room.id);
         refreshBots();
      }, showProblem);
   };
   const title = 'text-xs font-semibold text-muted-foreground';
   return (
      <aside
         className={cn('flex w-[320px] max-w-full shrink-0 flex-col gap-5 overflow-y-auto border-l border-border px-4 py-4', floating && 'absolute top-9 right-0 bottom-0 z-30 bg-background shadow-floating')}
         data-room-column
         data-floating={floating || undefined}
      >
         <div className="flex items-center gap-2.5">
            <RoomTiles room={room} size="size-6" />
            <div className="min-w-0 flex-1">
               {name === undefined ? (
                  <div className="truncate text-[15px] font-semibold">{room.name}</div>
               ) : (
                  <input
                     autoFocus
                     value={name}
                     maxLength={60}
                     aria-label={say({ vi: 'Tên phòng', en: 'Room name' })}
                     onChange={(event) => setName(event.target.value)}
                     onBlur={rename}
                     onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === 'Enter') rename();
                        if (event.key === 'Escape') setName(undefined);
                     }}
                     className="h-7 w-full rounded-md border border-border bg-transparent px-2 text-[13px] outline-none focus:border-ring"
                  />
               )}
               <div className="text-xs text-muted-foreground">{say({ vi: `${members.length} bot · trên máy này`, en: `${members.length} bots · on this computer` })}</div>
            </div>
            <div className="relative">
               <IconButton label={say({ vi: 'Tuỳ chọn phòng', en: 'Room options' })} onClick={() => setMenu(menu === 'room' ? '' : 'room')}>
                  <MoreHorizontal />
               </IconButton>
               <Popover open={menu === 'room'} onClose={() => setMenu('')} className="top-8 right-0 w-40">
                  <MenuItem
                     onClick={() => {
                        setMenu('');
                        setName(room.name);
                     }}
                  >
                     {say({ vi: 'Đổi tên', en: 'Rename' })}
                  </MenuItem>
                  <MenuItem onClick={remove}>{say({ vi: 'Xoá phòng...', en: 'Delete room...' })}</MenuItem>
               </Popover>
            </div>
         </div>
         <section className="flex flex-col gap-1">
            <h3 className={cn('m-0 mb-1', title)}>{say({ vi: 'Thành viên', en: 'Members' })}</h3>
            {members.map((bot, index) => (
               <div key={bot.id} data-room-member={bot.name} className="flex items-center gap-2.5 py-1">
                  <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-7" />
                  <div className="min-w-0 flex-1">
                     <div className="truncate text-[13px] font-medium">{bot.name}</div>
                     <div className="truncate text-xs text-muted-foreground">
                        {AGENT_NAMES[bot.agent]} · {modesOf(bot.agent)[bot.permissionMode ?? 'default'].label}
                        {bot.active === false && ` · ${say({ vi: 'Tạm dừng', en: 'Paused' })}`}
                     </div>
                  </div>
                  <div className="relative">
                     <IconButton label={say({ vi: `Tuỳ chọn cho ${bot.name}`, en: `Options for ${bot.name}` })} onClick={() => setMenu(menu === bot.id ? '' : bot.id)}>
                        <MoreHorizontal />
                     </IconButton>
                     <Popover open={menu === bot.id} onClose={() => setMenu('')} className="top-8 right-0 w-44">
                        <MenuItem onClick={() => showBot(bot.id)}>{say({ vi: 'Mở chat riêng', en: 'Open its own chat' })}</MenuItem>
                        <MenuItem disabled={index === 0} onClick={() => change({ members: [bot.id, ...room.members.filter((id) => id !== bot.id)] })}>
                           {say({ vi: 'Đưa lên đầu', en: 'Move to the top' })}
                        </MenuItem>
                        <MenuItem disabled={members.length === 1} onClick={() => change({ members: room.members.filter((id) => id !== bot.id) })}>{say({ vi: 'Bỏ khỏi phòng', en: 'Remove from the room' })}</MenuItem>
                     </Popover>
                  </div>
               </div>
            ))}
            <div className="relative">
               <button type="button" data-room-add disabled={!others.length} onClick={() => setMenu(menu === 'add' ? '' : 'add')} className="flex h-8 items-center gap-2 rounded-md px-1.5 text-[13px] text-muted-foreground hover:bg-foreground/5 disabled:opacity-45">
                  <Plus className="size-4" />
                  {say({ vi: 'Thêm bot', en: 'Add a bot' })}
               </button>
               <Popover open={menu === 'add'} onClose={() => setMenu('')} className="top-8 left-0 max-h-60 w-56 overflow-y-auto">
                  {others.map((bot) => (
                     <MenuItem key={bot.id} onClick={() => change({ members: [...room.members, bot.id] })}>
                        <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-4" />
                        {bot.name}
                     </MenuItem>
                  ))}
               </Popover>
            </div>
         </section>
         <section className="flex flex-col gap-2">
            <h3 className={cn('m-0', title)}>{say({ vi: 'Ai trả lời bài của bạn', en: 'Who answers your posts' })}</h3>
            <AnswerChoices members={members} answers={room.answers} one={room.one} onPick={(answers, one) => change({ answers, one })} />
         </section>
         <section className="flex flex-col gap-1.5">
            <h3 className={cn('m-0', title)}>{say({ vi: 'Giới hạn', en: 'Limit' })}</h3>
            <p className="m-0 text-[13px]">{say({ vi: `Tối đa ${MOST_HOPS} lần chuyển việc cho mỗi bài của bạn.`, en: `At most ${MOST_HOPS} hand-overs for each of your posts.` })}</p>
         </section>
         <section className="flex flex-col items-start gap-2">
            <h3 className={cn('m-0', title)}>{say({ vi: 'Phòng', en: 'Room' })}</h3>
            <Button className="text-destructive" onClick={remove}>
               {say({ vi: 'Xoá phòng...', en: 'Delete room...' })}
            </Button>
            <p className="m-0 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
               {say({ vi: 'Bot giữ nguyên chat riêng và trí nhớ khi rời phòng hoặc khi phòng bị xoá.', en: 'Bots keep their own chat and memory when they leave the room or it is deleted.' })}
            </p>
         </section>
      </aside>
   );
}

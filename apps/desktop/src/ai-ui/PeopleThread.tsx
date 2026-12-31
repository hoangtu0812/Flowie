// One conversation between people (DTD-2419), on the Chat page or in a tile, after the approved mockup (DTD-2418). A message is only ever drawn as text:
// nothing in it becomes HTML, and a link opens in the browser.
// VI: Một cuộc trò chuyện giữa người với người (DTD-2419), ở trang Chat hoặc trong một ô, theo bản mẫu đã duyệt (DTD-2418). Tin nhắn chỉ được vẽ như
// VI: chữ: không gì trong đó thành HTML, và liên kết mở bằng trình duyệt.
import { ArrowDown, ArrowLeft, ArrowUp, BellOff, CircleAlert, Clock, Columns2, File, MessagesSquare, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { clock, dayLabel, oneLine, othersIn, partsOf, titleOf, type Conversation, type Message, type Quote } from '../ai/people-text';
import type { Tab } from '../ai/types';
import { api } from './api';
import { faceOf, initials } from './GitView';
import { dropMessage, loadNewer, loadOlder, looking, markRead, openBeside, openThread, retryMessage, seeThread, sendMessage, setDraft, usePeople, type Outgoing } from './people';
import { useSay } from './store';
import { PaneBar } from './Tile';
import { Button, cn, IconButton } from './ui';

// Closer to the end than this counts as reading the newest message. VI: Cách cuối ít hơn mức này được coi là đang đọc tin mới nhất.
const NEAR_END = 60;
const NOBODY: string[] = [];

export function Face({ name, size = 32, online }: { name: string; size?: number; online?: boolean }) {
   const colour = faceOf(name);
   return (
      <span aria-hidden className="relative grid shrink-0 place-items-center rounded-full font-semibold" style={{ width: size, height: size, fontSize: size * 0.38, background: `color-mix(in oklab, ${colour} 26%, var(--card))`, color: `color-mix(in oklab, ${colour} 45%, var(--foreground))` }}>
         {initials(name.replace(/\s*[([].*$/, ''))}
         {online && <i className="absolute -right-px -bottom-px size-[9px] rounded-full border-2 border-background bg-agent-done" />}
      </span>
   );
}
export function ConversationFace({ conversation, me, size = 32, dot = true }: { conversation: Conversation; me?: string; size?: number; dot?: boolean }) {
   const others = othersIn(conversation, me);
   if (conversation.kind === 'direct') return <Face name={others[0]?.name ?? '?'} size={size} online={dot && others[0]?.isOnline} />;
   const [one, other] = others;
   const small = Math.round(size * 0.66);
   return (
      <span aria-hidden className="relative block shrink-0" style={{ width: size, height: size }}>
         <span className="absolute top-0 left-0"><Face name={one?.name ?? '?'} size={small} /></span>
         <span className="absolute right-0 bottom-0 rounded-full ring-2 ring-background"><Face name={other?.name ?? conversation.name ?? '?'} size={small} /></span>
      </span>
   );
}

// In the lists of tiles, where an agent has its mark. VI: Trong các danh sách ô, ở chỗ agent có dấu của nó.
export function PeopleIcon({ id }: { id?: string }) {
   const conversation = usePeople(({ threads, conversations }) => (id ? (threads[id]?.conversation ?? conversations?.find((one) => one.id === id)) : undefined));
   const me = usePeople(({ state }) => state.me?.id);
   return conversation ? <ConversationFace conversation={conversation} me={me} size={20} dot={false} /> : <MessagesSquare className="size-[15px] shrink-0" />;
}

// `onBack`: the page shows the list and this one after the other. VI: `onBack`: trang hiện danh sách rồi mới tới phần này, lần lượt.
export function PeopleThread({ id, tab, seen, onBack }: { id: string; tab?: Tab; seen: boolean; onBack?: () => void }) {
   const say = useSay();
   const thread = usePeople(({ threads }) => threads[id]);
   const me = usePeople(({ state }) => state.me?.id);
   const open = usePeople(({ state }) => state.stage === 'open');
   const conversation = thread?.conversation;
   useEffect(() => {
      if (open && (tab || !usePeople.getState().threads[id])) void openThread(id);
   }, [id, open, tab?.id]);
   useEffect(() => (seen && open ? seeThread(id) : undefined), [id, seen, open]);
   const title = conversation && titleOf(conversation, me);
   const other = conversation && othersIn(conversation, me)[0];
   const about = conversation && (conversation.kind === 'group'
      ? say({ vi: `${conversation.memberCount} thành viên · ${conversation.onlineCount} online`, en: `${conversation.memberCount} members · ${conversation.onlineCount} online` })
      : other?.isOnline ? 'Online' : 'Offline');
   const head = (
      <>
         {conversation && <ConversationFace conversation={conversation} me={me} size={28} />}
         <span className="min-w-0 leading-[17px]">
            <strong className="block truncate text-[14px] font-medium text-foreground">{title ?? 'Chat'}</strong>
            {about && <span className="block truncate text-xs text-muted-foreground @max-[470px]/tile:hidden">{about}</span>}
         </span>
         <span className="flex-1" />
         {conversation?.muted && <BellOff aria-label={say({ vi: 'Đã tắt thông báo', en: 'Muted' })} className="size-3.5 shrink-0 text-muted-foreground" />}
      </>
   );
   return (
      <section data-people-thread={id} aria-label={title ?? 'Chat'} className="@container/tile flex h-full min-h-0 min-w-0 flex-1 flex-col">
         {tab ? <PaneBar named={false}>{head}</PaneBar> : (
            <div className="flex h-[46px] shrink-0 items-center gap-2 border-b border-border pr-2 pl-3.5">
               {onBack && <IconButton label={say({ vi: 'Về danh sách', en: 'Back to chats' })} className="-ml-2" onClick={onBack}><ArrowLeft /></IconButton>}
               {head}
               {conversation && <IconButton label={say({ vi: 'Mở cạnh chat agent', en: 'Open beside an agent chat' })} onClick={() => openBeside(id)}><Columns2 /></IconButton>}
            </div>
         )}
         <Offline />
         {thread?.status === 'missing' || thread?.status === 'failed' ? (
            <Middle role="alert">
               <ShieldAlert aria-hidden className="size-4" />
               <b className="font-medium text-foreground">{thread.status === 'missing' ? say({ vi: 'Không mở được cuộc trò chuyện', en: 'Chat unavailable' }) : say({ vi: 'Không tải được cuộc trò chuyện.', en: 'Could not load this chat.' })}</b>
               {thread.status === 'missing' ? <span>{say({ vi: 'Cuộc trò chuyện không tồn tại hoặc bạn không phải thành viên.', en: 'It was not found or you are not a member.' })}</span> : <Button onClick={() => void openThread(id)}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>}
            </Middle>
         ) : conversation && thread.status === 'ready' ? (
            <Stream key={id} conversation={conversation} seen={seen} />
         ) : <Loading />}
      </section>
   );
}

export const Middle = ({ children, role }: { children: ReactNode; role?: 'alert' | 'status' }) => (
   <div role={role} className="flex min-h-0 flex-1 overflow-auto">
      <div className="m-auto flex max-w-[420px] flex-col items-center gap-2 px-4 py-10 text-center text-[13px] text-muted-foreground">{children}</div>
   </div>
);
export const Bone = ({ className, width }: { className: string; width: string }) => <span aria-hidden className={cn('block animate-pulse rounded-xl bg-foreground/8', className)} style={{ width }} />;
function Loading() {
   const say = useSay();
   return (
      <div aria-busy className="flex min-h-0 flex-1 flex-col justify-end overflow-hidden px-[18px] pb-4">
         <span role="status" className="sr-only">{say({ vi: 'Đang tải cuộc trò chuyện…', en: 'Loading chat…' })}</span>
         <div className="mx-auto flex w-full max-w-[720px] flex-col gap-3.5">
            {[[58, false], [36, false], [44, true], [66, false], [30, true]].map(([width, mine]) => (
               <div key={String(width)} className={cn('flex gap-2.5', mine && 'justify-end')}>
                  {!mine && <span aria-hidden className="size-7 shrink-0 animate-pulse rounded-full bg-foreground/8" />}
                  <Bone width={`${width}%`} className={mine ? 'h-9' : 'h-11'} />
               </div>
            ))}
         </div>
      </div>
   );
}

// Said after a few seconds only, since the connection is made anew now and then by itself. VI: Chỉ báo sau vài giây, vì kết nối thỉnh thoảng tự làm lại.
function Offline() {
   const say = useSay();
   const online = usePeople(({ state }) => state.online || state.stage !== 'open');
   const [shown, setShown] = useState(false);
   useEffect(() => {
      if (online) return setShown(false);
      const timer = setTimeout(() => setShown(true), 3000);
      return () => clearTimeout(timer);
   }, [online]);
   if (!shown || online) return null;
   return (
      <div role="status" data-people-offline className="flex shrink-0 items-center gap-2.5 border-b border-border bg-agent-question/9 px-3.5 py-[7px] text-[12.5px]">
         <WifiOff aria-hidden className="size-3.5 shrink-0 text-agent-question" />
         {say({ vi: 'Đang kết nối lại… Tin nhắn sẽ được gửi khi có mạng.', en: 'Reconnecting… Messages will send when you are back online.' })}
      </div>
   );
}

function Stream({ conversation, seen }: { conversation: Conversation; seen: boolean }) {
   const say = useSay();
   const lang = say({ vi: 'vi', en: 'en' }) as 'vi' | 'en';
   const { id, members } = conversation;
   const thread = usePeople(({ threads }) => threads[id])!;
   const { messages, hasNewer, newAfter, opened, target } = thread;
   const me = usePeople(({ state }) => state.me?.id);
   const myName = usePeople(({ state }) => state.me?.name);
   const online = usePeople(({ state }) => state.online);
   const queue = usePeople(({ outgoing }) => outgoing);
   const typing = usePeople((state) => state.typing[id]) ?? NOBODY;
   const known = new Set(messages.map(({ clientKey }) => clientKey));
   const waiting = hasNewer ? [] : queue.filter((one) => one.conversationId === id && !known.has(one.clientKey));
   const box = useRef<HTMLDivElement>(null);
   const content = useRef<HTMLDivElement>(null);
   // Whether new messages keep the end in view. VI: Tin mới có giữ phần cuối trong khung nhìn không.
   const stick = useRef(true);
   const placed = useRef(0);
   const last = useRef<{ first?: string; height: number }>({ height: 0 });
   const loading = useRef(false);
   // What comes after this number while it is open rises into place. VI: Tin có số sau số này, tới khi đang mở, thì trượt lên chỗ của nó.
   const settled = useRef(0);
   const [away, setAway] = useState(false);
   const [left, setLeft] = useState(0);
   const [flash, setFlash] = useState<string>();

   const read = useCallback(() => {
      if (stick.current && seen && looking() && !usePeople.getState().threads[id]?.hasNewer) void markRead(id);
   }, [id, seen]);
   const load = (work: (id: string) => Promise<void>) => {
      if (loading.current) return;
      loading.current = true;
      // Scrolling again tries a failed page once more. VI: Cuộn tiếp sẽ thử lại trang bị lỗi.
      void work(id).catch(() => {}).finally(() => (loading.current = false));
   };
   const onScroll = () => {
      const element = box.current!;
      const now = usePeople.getState().threads[id];
      // A tile out of sight has no height; its place is kept. VI: Ô khuất không có chiều cao; vị trí của nó được giữ.
      if (!now || !element.clientHeight) return;
      const below = element.scrollHeight - element.scrollTop - element.clientHeight;
      stick.current = below < NEAR_END && !now.hasNewer;
      setAway(now.hasNewer || below > 600);
      if (stick.current) setLeft(now.messages.at(-1)?.seq ?? 0);
      if (element.scrollTop < 300 && now.hasOlder) load(loadOlder);
      else if (below < 300 && now.hasNewer) load(loadNewer);
      read();
   };
   useLayoutEffect(() => {
      const element = box.current!;
      const { first, height } = last.current;
      if (placed.current !== opened) {
         placed.current = opened;
         settled.current = messages.at(-1)?.seq ?? 0;
         setLeft(settled.current);
         const at = target && element.querySelector(`[data-message="${CSS.escape(target)}"]`);
         stick.current = !at;
         if (at) {
            at.scrollIntoView({ block: 'center', behavior: 'instant' });
            setFlash(target);
         } else {
            element.scrollTop = element.scrollHeight;
            const line = element.querySelector('[data-new-messages]');
            if (line && line.getBoundingClientRect().top < element.getBoundingClientRect().top) line.scrollIntoView({ block: 'start', behavior: 'instant' });
         }
      } else if (first && first !== messages[0]?.id && messages.some((message) => message.id === first)) {
         // Older ones came in above: what is on screen stays where it is. VI: Tin cũ vừa thêm phía trên: phần đang nhìn đứng yên.
         element.scrollTop += element.scrollHeight - height;
      } else if (stick.current) element.scrollTop = element.scrollHeight;
      last.current = { first: messages[0]?.id, height: element.scrollHeight };
      onScroll();
   }, [messages, waiting.length, opened, target]);
   useEffect(() => {
      const element = box.current!;
      // The message box and the pane change the room without a new message. VI: Ô soạn và khung làm đổi khoảng trống dù không có tin mới.
      const observer = new ResizeObserver(() => {
         if (stick.current) element.scrollTop = element.scrollHeight;
         last.current.height = element.scrollHeight;
      });
      observer.observe(element);
      observer.observe(content.current!);
      return () => observer.disconnect();
   }, []);
   useEffect(() => {
      read();
      addEventListener('focus', read);
      return () => removeEventListener('focus', read);
   }, [read]);
   useEffect(() => {
      if (!flash) return;
      const timer = setTimeout(() => setFlash(undefined), 2200);
      return () => clearTimeout(timer);
   }, [flash]);

   const newest = messages.at(-1);
   const seenBy = newest?.author.id === me && !hasNewer && !waiting.length ? members.filter((member) => member.id !== me && member.lastReadSeq >= newest!.seq) : [];
   const firstNew = newAfter === undefined ? undefined : messages.find(({ seq, author }) => seq > newAfter && author.id !== me)?.id;
   const fresh = messages.filter(({ seq, author }) => seq > left && author.id !== me).length;
   const typists = typing.flatMap((person) => members.find((member) => member.id === person)?.name ?? []);
   const names = members.map(({ name }) => name).join('\n');
   const title = titleOf(conversation, me);
   const gone = conversation.kind === 'direct' && othersIn(conversation, me)[0]?.active === false;
   let day = '';
   let author: string | undefined;
   return (
      <>
         <div className="relative flex min-h-0 flex-1 flex-col">
            {/* The box keeps its own place when older messages come in above. VI: Khung tự giữ vị trí khi tin cũ được thêm phía trên. */}
            <div ref={box} data-people-stream onScroll={onScroll} tabIndex={0} className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain px-[18px] outline-offset-[-2px] [overflow-anchor:none] [scrollbar-width:thin] @max-[470px]/tile:px-3">
               <div ref={content} role="log" aria-label={say({ vi: 'Tin nhắn', en: 'Messages' })} className="mx-auto mt-auto flex w-full max-w-[720px] flex-col pb-2 text-[14px] leading-[1.6]">
                  {!messages.length && !waiting.length && (
                     <div className="flex flex-col items-center gap-2 py-12 text-center text-[13px] text-muted-foreground">
                        <ConversationFace conversation={conversation} me={me} size={52} dot={false} />
                        <b className="text-[14px] font-medium text-foreground">{title}</b>
                        <span>{conversation.kind === 'group' ? say({ vi: 'Nhóm mới. Người vào sau vẫn đọc được mọi tin từ đầu.', en: 'A new group. People who join later can read everything from the start.' }) : say({ vi: 'Chưa có tin nhắn. Người kia chỉ thấy cuộc trò chuyện này khi bạn gửi tin đầu tiên.', en: 'No messages yet. The other person sees this chat once you send the first message.' })}</span>
                     </div>
                  )}
                  {/* One list, so a message keeps its place on the page as the server confirms it. VI: Một danh sách chung, để tin giữ nguyên chỗ trên trang khi máy chủ xác nhận nó. */}
                  {[...messages, ...waiting].map((one) => {
                     const sent = 'seq' in one ? one : undefined;
                     const label = dayLabel(one.createdAt, lang);
                     const newDay = label !== day;
                     const by = sent?.author.id ?? me;
                     const isNew = !!sent && sent.id === firstNew;
                     const first = newDay || isNew || by !== author;
                     day = label;
                     author = by;
                     return (
                        <div key={one.clientKey ?? sent!.id} data-message={sent?.id} className={cn('flex flex-col', (!sent || sent.seq > settled.current) && 'people-fresh')}>
                           {newDay && <Rule>{label}</Rule>}
                           {isNew && <Rule hot>{say({ vi: 'Tin mới', en: 'New messages' })}</Rule>}
                           {sent ? <Bubble message={sent} mine={by === me} me={me} called={`@${myName}`} first={first} names={names} flash={flash === sent.id} /> : <Unsent message={one as Outgoing} first={first} online={online} />}
                        </div>
                     );
                  })}
                  {!!seenBy.length && (
                     <div data-people-seen className="mt-1 flex items-center justify-end gap-1 text-xs text-muted-foreground">
                        {say({ vi: 'Đã xem', en: 'Seen' })}
                        {conversation.kind === 'group' && seenBy.slice(0, 8).map((member) => <span key={member.id} title={member.name}><span className="sr-only">{member.name}</span><Face name={member.name} size={16} /></span>)}
                        {seenBy.length > 8 && `+${seenBy.length - 8}`}
                     </div>
                  )}
               </div>
            </div>
            {(!!fresh || away) && (
               <button
                  type="button"
                  aria-label={fresh ? undefined : say({ vi: 'Tới tin mới nhất', en: 'Go to the latest message' })}
                  onClick={() => {
                     if (hasNewer) return void openThread(id);
                     stick.current = true;
                     box.current!.scrollTo({ top: box.current!.scrollHeight });
                  }}
                  className={cn('people-fresh absolute bottom-2 left-1/2 z-10 flex h-[30px] -translate-x-1/2 items-center gap-1.5 rounded-full px-[13px] text-[12.5px] font-medium shadow-lg [&_svg]:size-3.5', fresh ? 'bg-hot text-background' : 'border border-border bg-background text-foreground')}
               >
                  <ArrowDown aria-hidden />
                  {!!fresh && say({ vi: `${fresh} tin mới`, en: `${fresh} new message${fresh > 1 ? 's' : ''}` })}
               </button>
            )}
         </div>
         <div role="status" className="mx-auto flex h-[22px] w-full max-w-[740px] shrink-0 items-center gap-2 px-[18px] text-xs text-muted-foreground">
            {!!typists.length && (
               <>
                  <i aria-hidden className="people-dots inline-flex gap-[3px]"><b /><b /><b /></i>
                  <span className="truncate">{typists.length > 2 ? say({ vi: `${typists.length} người đang nhập…`, en: `${typists.length} people are typing…` }) : say({ vi: `${typists.join(', ')} đang nhập…`, en: `${typists.join(', ')} ${typists.length > 1 ? 'are' : 'is'} typing…` })}</span>
               </>
            )}
         </div>
         {gone ? <p className="m-0 px-3.5 pb-[18px] text-center text-[12.5px] text-muted-foreground">{say({ vi: `${title} không còn trong workspace, nên không nhắn thêm được.`, en: `${title} is no longer in the workspace, so you cannot write here.` })}</p> : <Composer id={id} to={title} onSend={() => (stick.current = true)} />}
      </>
   );
}

const Rule = ({ children, hot }: { children: ReactNode; hot?: boolean }) => (
   <div data-new-messages={hot || undefined} className={cn('mt-4 mb-2 flex items-center gap-2.5 text-xs before:h-px before:flex-1 after:h-px after:flex-1', hot ? 'font-medium text-hot before:bg-hot/40 after:bg-hot/40' : 'text-muted-foreground before:bg-border after:bg-border')}>{children}</div>
);
const ROW = 'relative flex gap-2.5 py-px';
const OWN_WORDS = 'rounded-[14px] bg-foreground/8 px-[13px] py-[7px]';
const WORDS = 'm-0 [overflow-wrap:anywhere] whitespace-pre-wrap select-text';
const excerpt = (quote: Quote, say: ReturnType<typeof useSay>) => (quote.deleted ? say({ vi: 'Tin nhắn đã bị xoá.', en: 'Message deleted.' }) : oneLine(quote.excerpt) || quote.filename || '');
export const briefOf = excerpt as (quote: Pick<Quote, 'deleted' | 'excerpt' | 'filename'>, say: ReturnType<typeof useSay>) => string;

// `names`, one to a line, so an unchanged list of members does not draw every message again. VI: `names`, mỗi dòng một tên, để danh sách thành viên không đổi thì không phải vẽ lại mọi tin.
const Bubble = memo(function Bubble({ message, mine, me, called, first, names, flash }: { message: Message; mine: boolean; me?: string; called: string; first: boolean; names: string; flash: boolean }) {
   const say = useSay();
   const { author, content, replyTo, reactions, attachments, issues, createdAt, editedAt, deletedAt } = message;
   const at = clock(createdAt);
   return (
      <div title={at} className={cn(ROW, first ? 'mt-3.5' : 'mt-0.5', mine ? 'justify-end' : !first && 'pl-[38px]', flash && 'people-flash')}>
         {!mine && first && <span className="mt-0.5"><Face name={author.name} size={28} /></span>}
         <div className={cn('flex min-w-0 flex-col gap-[5px]', mine ? 'max-w-[80%] items-end' : 'max-w-[min(88%,620px)] items-start @max-[470px]/tile:max-w-[94%]')}>
            {!mine && first && <div className="flex items-baseline gap-2 leading-5"><b className="text-[13px] font-semibold">{author.name}</b><time dateTime={createdAt} className="text-[11.5px] text-muted-foreground">{at}</time></div>}
            {deletedAt ? <p className="m-0 text-muted-foreground italic">{say({ vi: 'Tin nhắn đã bị xoá.', en: 'Message deleted.' })}</p> : (
               <>
                  {replyTo && (
                     <div className="w-full border-l-2 border-hot/55 py-px pl-[9px] text-[12.5px] leading-[18px] text-muted-foreground">
                        <b className="font-medium text-foreground">{replyTo.authorId === me ? say({ vi: 'Bạn', en: 'You' }) : replyTo.authorName}</b>
                        <span className="block truncate">{excerpt(replyTo, say)}</span>
                     </div>
                  )}
                  {content && (
                     <p className={cn(WORDS, mine && OWN_WORDS)}>
                        {partsOf(content, names.split('\n')).map(({ kind, text }, at) =>
                           kind === 'text' ? text
                           : kind === 'bold' ? <strong key={at} className="font-semibold">{text}</strong>
                           : kind === 'code' ? <code key={at} className="rounded-[5px] bg-foreground/8 px-[5px] py-px font-mono text-[12.5px]">{text}</code>
                           : kind === 'mention' ? <span key={at} className={cn('font-medium text-[color-mix(in_srgb,var(--hot)_78%,var(--foreground))]', text === called && 'rounded-[5px] bg-hot/16 px-1')}>{text}</span>
                           : <a key={at} href={text} title={text} onClick={(event) => (event.preventDefault(), api.app.openLink(text))} onAuxClick={(event) => event.preventDefault()} className="text-hot underline underline-offset-2">{text}</a>
                        )}
                        {editedAt && <span className="ml-1.5 text-[11.5px] text-muted-foreground">{say({ vi: 'đã sửa', en: 'edited' })}</span>}
                     </p>
                  )}
                  {/* shortcut: files, reactions and tasks can be seen, not yet acted on; DTD-2420 makes them so. VI: tệp, cảm xúc và task mới chỉ xem được; DTD-2420 cho thao tác. */}
                  {attachments.map((file) => (
                     <span key={file.id} className="flex h-[42px] max-w-[270px] items-center gap-[9px] rounded-[10px] border border-border pr-3 pl-2.5 text-[13px] leading-[17px]">
                        <File aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0"><span className="block truncate">{file.filename}</span><small className="block text-[11.5px] text-muted-foreground">{file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`}</small></span>
                     </span>
                  ))}
                  {issues.map((issue) => (
                     <span key={issue.identifier} className="flex max-w-full min-w-0 items-center gap-2 rounded-[10px] border border-border px-2.5 py-1.5 text-[12.5px] leading-[18px]">
                        {issue.status && <i aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: issue.status.color }} />}
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">{issue.identifier}</span>
                        <span className={cn('truncate', !issue.accessible && 'text-muted-foreground')}>{issue.accessible ? issue.title : say({ vi: 'Bạn không có quyền xem task này', en: 'You cannot see this task' })}</span>
                     </span>
                  ))}
                  {!!reactions.length && <div className="flex flex-wrap gap-1">{reactions.map(({ emoji, count, reacted }) => <span key={emoji} className={cn('rounded-full border px-2 text-xs leading-[22px]', reacted ? 'border-hot/50 bg-hot/10' : 'border-border')}>{emoji} {count}</span>)}</div>}
               </>
            )}
            {mine && first && <span className="text-[11.5px] leading-4 text-muted-foreground">{at}</span>}
         </div>
      </div>
   );
});

function Unsent({ message, first, online }: { message: Outgoing; first: boolean; online: boolean }) {
   const say = useSay();
   const { clientKey, content, error } = message;
   const small = 'inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-foreground hover:bg-foreground/8 [&_svg]:size-3';
   return (
      <div data-unsent={error === undefined ? 'waiting' : 'refused'} className={cn(ROW, 'justify-end', first ? 'mt-3.5' : 'mt-0.5')}>
         <div className="flex max-w-[80%] min-w-0 flex-col items-end gap-[5px]">
            <p className={cn(WORDS, OWN_WORDS, error === undefined && 'opacity-55')}>{content}</p>
            {error === undefined ? (
               <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock aria-hidden className="size-[13px]" />{online ? say({ vi: 'Đang gửi…', en: 'Sending…' }) : say({ vi: 'Chờ gửi', en: 'Waiting to send' })}</span>
            ) : (
               <span role="alert" className="flex flex-wrap items-center justify-end gap-1.5 text-xs text-removed">
                  <CircleAlert aria-hidden className="size-[13px]" />
                  <span title={error}>{say({ vi: 'Chưa gửi được.', en: 'Not sent.' })}</span>
                  <button type="button" className={small} onClick={() => retryMessage(clientKey)}><RefreshCw aria-hidden />{say({ vi: 'Gửi lại', en: 'Retry' })}</button>
                  <button type="button" className={small} onClick={() => dropMessage(clientKey)}>{say({ vi: 'Xoá', en: 'Delete' })}</button>
               </span>
            )}
         </div>
      </div>
   );
}

function Composer({ id, to, onSend }: { id: string; to: string; onSend: () => void }) {
   const say = useSay();
   const text = usePeople(({ drafts }) => drafts[id]) ?? '';
   const send = () => {
      const words = text.trim();
      if (!words) return;
      onSend();
      sendMessage(id, words);
   };
   const label = say({ vi: `Nhắn tới ${to}`, en: `Message ${to}` });
   return (
      <div className="composer mx-auto mb-3 w-[calc(100%-24px)] max-w-[740px] shrink-0 rounded-xl border border-border bg-foreground/3 px-3 pt-2.5 pb-2 focus-within:border-ring">
         <textarea
            rows={1}
            value={text}
            maxLength={10_000}
            placeholder={label}
            aria-label={label}
            onChange={({ target }) => setDraft(id, target.value)}
            onKeyDown={(event) => {
               if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
               event.preventDefault();
               send();
            }}
            className="block max-h-40 min-h-6 w-full resize-none border-0 bg-transparent text-[14px] leading-6 [field-sizing:content] outline-none placeholder:text-muted-foreground"
         />
         <div className="flex justify-end pt-1">
            <button type="button" disabled={!text.trim()} title={say({ vi: 'Gửi (Enter)', en: 'Send (Enter)' })} aria-label={say({ vi: 'Gửi', en: 'Send' })} onClick={send} className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity active:scale-[0.97] disabled:opacity-40 [&_svg]:size-4">
               <ArrowUp aria-hidden />
            </button>
         </div>
      </div>
   );
}

// One conversation between people (DTD-2419), on the Chat page or in a tile, after the approved mockup (DTD-2418). A message is only ever drawn as text:
// nothing in it becomes HTML, and a link opens in the browser.
// VI: Một cuộc trò chuyện giữa người với người (DTD-2419), ở trang Chat hoặc trong một ô, theo bản mẫu đã duyệt (DTD-2418). Tin nhắn chỉ được vẽ như
// VI: chữ: không gì trong đó thành HTML, và liên kết mở bằng trình duyệt.
import { ArrowDown, ArrowLeft, BellOff, ChevronDown, ChevronUp, Columns2, ExternalLink, PanelRight, Pencil, Search, ShieldAlert, UserPlus, WifiOff, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { dayLabel, othersIn, titleOf, together, type Conversation, type Message } from '../ai/people-text';
import type { Tab } from '../ai/types';
import { attachFiles, detailsOpen, findChat, jumpTo, loadNewer, loadOlder, looking, markRead, openBeside, openProfile, openThread, seeThread, showDetails, toggleFind, usePeople, type Outgoing } from './people';
import { Composer, WIDTH } from './PeopleComposer';
import { AskAbout, membersLine, type Asked } from './PeopleDetails';
import { places } from './Find';
import { ConversationFace, Face } from './PeopleFace';
import { Bubble, Unsent } from './PeopleMessage';
import { useSay } from './store';
import { PaneBar } from './Tile';
import { Button, cn, IconButton } from './ui';

// Closer to the end than this counts as reading the newest message. VI: Cách cuối ít hơn mức này được coi là đang đọc tin mới nhất.
const NEAR_END = 60;
const NOBODY: string[] = [];

// `onBack`: the page shows the list and this one after the other. VI: `onBack`: trang hiện danh sách rồi mới tới phần này, lần lượt.
export function PeopleThread({ id, tab, seen, onBack }: { id: string; tab?: Tab; seen: boolean; onBack?: () => void }) {
   const say = useSay();
   const thread = usePeople(({ threads }) => threads[id]);
   const me = usePeople(({ state }) => state.me?.id);
   const open = usePeople(({ state }) => state.stage === 'open');
   const finding = usePeople((state) => !tab && state.finding === id);
   const details = usePeople(detailsOpen);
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
            <strong className="block truncate text-[14px] font-semibold text-foreground">{title ?? 'Chat'}</strong>
            {about && <span className="block truncate text-xs text-muted-foreground">{(conversation.kind === 'group' || other?.isOnline) && <i aria-hidden className="mr-1.5 inline-block size-[7px] rounded-full bg-agent-done align-[1px]" />}{about}</span>}
         </span>
         <span className="flex-1" />
         {conversation?.muted && <BellOff aria-label={say({ vi: 'Đã tắt thông báo', en: 'Muted' })} className="size-3.5 shrink-0 text-muted-foreground" />}
      </>
   );
   return (
      <section data-people-thread={id} aria-label={title ?? 'Chat'} className="@container/tile flex h-full min-h-0 min-w-0 flex-1 flex-col">
         {tab ? <PaneBar named={false}>{head}</PaneBar> : (
            <div className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border pr-2 pl-3.5 @max-[470px]/tile:h-[46px]">
               {onBack && <IconButton label={say({ vi: 'Về danh sách', en: 'Back to chats' })} className="-ml-2" onClick={onBack}><ArrowLeft /></IconButton>}
               {head}
               {conversation && (
                  <>
                     <IconButton label={say({ vi: 'Tìm trong cuộc trò chuyện', en: 'Search in this chat' })} active={finding} onClick={toggleFind}><Search /></IconButton>
                     <IconButton label={say({ vi: 'Mở cạnh chat agent', en: 'Open beside an agent chat' })} onClick={() => openBeside(id)}><Columns2 /></IconButton>
                     <IconButton label={say({ vi: 'Thông tin', en: 'Details' })} active={details} expanded={details} onClick={() => showDetails(!details)}><PanelRight /></IconButton>
                  </>
               )}
            </div>
         )}
         <Offline />
         {finding && <Finder id={id} />}
         {thread?.status === 'missing' || thread?.status === 'failed' ? (
            <Middle role="alert">
               <ShieldAlert aria-hidden className="size-4" />
               <b className="font-medium text-foreground">{thread.status === 'missing' ? say({ vi: 'Không mở được cuộc trò chuyện', en: 'Chat unavailable' }) : say({ vi: 'Không tải được cuộc trò chuyện.', en: 'Could not load this chat.' })}</b>
               {thread.status === 'missing' ? <span>{say({ vi: 'Cuộc trò chuyện không tồn tại hoặc bạn không phải thành viên.', en: 'It was not found or you are not a member.' })}</span> : <Button onClick={() => void openThread(id)}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>}
            </Middle>
         ) : conversation && thread.status === 'ready' ? (
            <Stream key={id} conversation={conversation} seen={seen} bare={!tab && details} />
         ) : <Loading />}
      </section>
   );
}

// The newest first, as the server gives them. VI: Mới nhất trước, đúng như máy chủ trả.
function Finder({ id }: { id: string }) {
   const say = useSay();
   const [words, setWords] = useState('');
   const [found, setFound] = useState<{ words: string; messages?: Message[]; more?: boolean }>();
   const [at, setAt] = useState(0);
   const wanted = words.trim();
   useEffect(() => {
      if (!wanted) return;
      let current = true;
      const timer = setTimeout(() => void findChat(wanted, id).then((answer) => {
         if (!current) return;
         setFound({ words: wanted, ...answer });
         setAt(0);
         if (answer.messages[0]) jumpTo(id, answer.messages[0].id);
      }, () => current && setFound({ words: wanted })), 250);
      return () => {
         current = false;
         clearTimeout(timer);
      };
   }, [wanted]);
   const now = found?.words === wanted ? found : undefined;
   const bar = useRef<HTMLDivElement>(null);
   const messages = usePeople(({ threads }) => threads[id]?.messages);
   useEffect(() => {
      const stream = bar.current?.parentElement?.querySelector('[data-people-stream]');
      if (!stream || !now) return;
      CSS.highlights.set('find', new Highlight(...places(stream, wanted, true).filter(({ startContainer }) => startContainer.parentElement?.closest('[data-words]'))));
      return () => void CSS.highlights.delete('find');
   }, [now, messages]);
   const hits = now?.messages ?? [];
   const go = (step: number) => {
      if (!hits.length) return;
      const next = (at + step + hits.length) % hits.length;
      setAt(next);
      jumpTo(id, hits[next]!.id);
   };
   const label = say({ vi: 'Tìm trong cuộc trò chuyện này', en: 'Search in this chat' });
   return (
      <div ref={bar} role="search" className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border pr-2 pl-3.5 text-[13px]">
         <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
         <input
            autoFocus
            value={words}
            onChange={({ target }) => setWords(target.value)}
            onKeyDown={(event) => {
               if (event.nativeEvent.isComposing) return;
               if (event.key === 'Enter') go(event.shiftKey ? -1 : 1);
               else if (event.key === 'Escape') (event.stopPropagation(), toggleFind());
               else return;
               event.preventDefault();
            }}
            placeholder={label}
            aria-label={label}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
         />
         <span role="status" className="text-xs text-muted-foreground tabular-nums">{!wanted ? '' : !now ? say({ vi: 'Đang tìm…', en: 'Searching…' }) : !now.messages ? say({ vi: 'Không tìm được', en: 'Search failed' }) : hits.length ? `${at + 1}/${hits.length}${now.more ? '+' : ''}` : say({ vi: 'Không thấy', en: 'None' })}</span>
         <IconButton label={say({ vi: 'Kết quả cũ hơn', en: 'Older result' })} className="size-6 [&_svg]:size-3.5" onClick={() => go(1)}><ChevronUp /></IconButton>
         <IconButton label={say({ vi: 'Kết quả mới hơn', en: 'Newer result' })} className="size-6 [&_svg]:size-3.5" onClick={() => go(-1)}><ChevronDown /></IconButton>
         <IconButton label={say({ vi: 'Đóng tìm kiếm', en: 'Close search' })} className="size-6 [&_svg]:size-3.5" onClick={toggleFind}><X /></IconButton>
      </div>
   );
}

export const Middle = ({ children, role }: { children: ReactNode; role?: 'alert' | 'status' }) => (
   <div role={role} className="flex min-h-0 flex-1 overflow-auto">
      <div className="m-auto flex max-w-[420px] flex-col items-center gap-2 px-4 py-10 text-center text-[13px] text-muted-foreground">{children}</div>
   </div>
);
export const Bone = ({ className, width }: { className: string; width: string }) => <span aria-hidden className={cn('block animate-pulse rounded-2xl bg-foreground/8', className)} style={{ width }} />;
function Loading() {
   const say = useSay();
   return (
      <div aria-busy className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', ROOM)}>
         <span role="status" className="sr-only">{say({ vi: 'Đang tải cuộc trò chuyện…', en: 'Loading chat…' })}</span>
         <div className={cn('mx-auto flex w-full flex-col gap-4', WIDTH)}>
            {[[58, false], [36, false], [44, true], [66, false], [30, true]].map(([width, mine]) => (
               <div key={String(width)} className={cn('flex gap-3', mine && 'justify-end')}>
                  {!mine && <span aria-hidden className="size-8 shrink-0 animate-pulse rounded-full bg-foreground/8" />}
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

// `bare`: the details stand beside it, with the buttons the start of the conversation has otherwise. VI: `bare`: cột thông tin đang đứng cạnh, có sẵn các nút mà phần mở đầu thường có.
function Stream({ conversation, seen, bare }: { conversation: Conversation; seen: boolean; bare: boolean }) {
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
   // Made anew when a page has come or failed. VI: Được tạo mới khi một trang đã về hoặc bị lỗi.
   const [asked, setAsked] = useState<{ failed?: 'older' | 'newer' }>({});
   // What comes after this number while it is open rises into place. VI: Tin có số sau số này, tới khi đang mở, thì trượt lên chỗ của nó.
   const settled = useRef(0);
   const [away, setAway] = useState(false);
   const [left, setLeft] = useState(0);
   const [flash, setFlash] = useState<string>();
   const [over, setOver] = useState(false);

   const read = useCallback(() => {
      if (stick.current && seen && looking() && !usePeople.getState().threads[id]?.hasNewer) void markRead(id);
   }, [id, seen]);
   const load = (way: 'older' | 'newer') => {
      if (loading.current) return;
      loading.current = true;
      const done = (failed?: typeof way) => {
         loading.current = false;
         setAsked({ failed });
      };
      (way === 'older' ? loadOlder : loadNewer)(id).then(() => done(), () => done(way));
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
      // One that failed waits for the person. VI: Trang bị lỗi thì chờ người dùng.
      if (element.scrollTop < 300 && now.hasOlder && asked.failed !== 'older') load('older');
      else if (below < 300 && now.hasNewer && asked.failed !== 'newer') load('newer');
      read();
   };
   const look = useRef(onScroll);
   look.current = onScroll;
   useLayoutEffect(() => {
      const element = box.current!;
      const { first, height } = last.current;
      if (placed.current !== opened) {
         placed.current = opened;
         setAsked({});
         settled.current = messages.at(-1)?.seq ?? 0;
         // A quote among the messages already here leaves the count alone. On another page, nothing that was there before counts as new.
         // VI: Trích dẫn tới một tin đã có ở đây thì giữ nguyên số đếm. Ở trang khác thì không gì có từ trước bị tính là mới.
         setLeft((was) => (first === messages[0]?.id ? was : Math.max(was, settled.current)));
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
   // A page that does not fill the room leaves nothing to scroll, so what follows is asked for here. VI: Trang chưa lấp đầy khung thì không có gì để cuộn, nên phần tiếp theo được xin ở đây.
   useLayoutEffect(() => look.current(), [asked]);
   useEffect(() => {
      const element = box.current!;
      // The message box and the pane change the room without a new message. VI: Ô soạn và khung làm đổi khoảng trống dù không có tin mới.
      const observer = new ResizeObserver(() => {
         if (stick.current) element.scrollTop = element.scrollHeight;
         last.current.height = element.scrollHeight;
         look.current();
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
   // One to a line, so an unchanged list does not draw the message again. VI: Mỗi dòng một tên, để danh sách không đổi thì không phải vẽ lại tin.
   const namesOf = (ids: string[]) => members.filter((member) => ids.includes(member.id)).map(({ name }) => name).join('\n');
   const title = titleOf(conversation, me);
   const { readOnly = false } = conversation;
   const gone = readOnly || (conversation.kind === 'direct' && othersIn(conversation, me)[0]?.active === false);
   const shown = [...messages, ...waiting];
   const dayOf = (at: number) => dayLabel(shown[at]!.createdAt, lang);
   const byOf = (at: number) => { const one = shown[at]!; return 'seq' in one ? one.author.id : me; };
   // Whether it begins a group of messages. VI: Tin này có mở đầu một cụm tin không.
   const leads = (at: number) => !at || byOf(at) !== byOf(at - 1) || dayOf(at) !== dayOf(at - 1) || (shown[at] as Message).id === firstNew || !together(shown[at - 1]!.createdAt, shown[at]!.createdAt);
   return (
      <div
         className="flex min-h-0 flex-1 flex-col"
         onDragOver={(event) => {
            if (gone || !event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            setOver(true);
         }}
         onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
         onDrop={(event) => {
            setOver(false);
            if (gone || !event.dataTransfer.files.length) return;
            event.preventDefault();
            attachFiles(id, [...event.dataTransfer.files]);
         }}
      >
         <div className="relative flex min-h-0 flex-1 flex-col">
            {/* The box keeps its own place when older messages come in above. VI: Khung tự giữ vị trí khi tin cũ được thêm phía trên. */}
            <div ref={box} data-people-stream onScroll={onScroll} tabIndex={0} className={cn('flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain outline-offset-[-2px] [overflow-anchor:none] [scrollbar-width:thin] @min-[470px]/tile:px-0! @min-[470px]/tile:[scrollbar-gutter:stable_both-edges]', ROOM)}>
               <div ref={content} role="log" aria-label={say({ vi: 'Tin nhắn', en: 'Messages' })} className={cn('mx-auto flex w-full flex-col text-[14px] leading-[1.6] @min-[470px]/tile:w-[calc(100cqw-48px)] @min-[1000px]/tile:text-[15px]', WIDTH)}>
                  {!thread.hasOlder && <Start conversation={conversation} me={me} empty={!messages.length && !waiting.length} bare={bare} />}
                  {thread.hasOlder && <More failed={asked.failed === 'older'} onRetry={() => load('older')} />}
                  {/* One list, so a message keeps its place on the page as the server confirms it. VI: Một danh sách chung, để tin giữ nguyên chỗ trên trang khi máy chủ xác nhận nó. */}
                  {shown.map((one, at) => {
                     const sent = 'seq' in one ? one : undefined;
                     const newDay = !at || dayOf(at) !== dayOf(at - 1);
                     const by = byOf(at);
                     const isNew = !!sent && sent.id === firstNew;
                     const first = leads(at);
                     const end = at === shown.length - 1 || leads(at + 1);
                     const top = newDay || isNew;
                     return (
                        <div key={one.clientKey ?? sent!.id} data-message={sent?.id} className={cn('flex flex-col', (!sent || sent.seq > settled.current) && 'people-fresh')}>
                           {newDay && <Rule close={!at && !thread.hasOlder}>{dayOf(at)}</Rule>}
                           {isNew && <Rule hot>{say({ vi: 'Tin mới', en: 'New messages' })}</Rule>}
                           {sent ? <Bubble message={sent} mine={by === me} me={me} called={`@${myName}`} first={first} end={end} top={top} names={namesOf(sent.mentionIds)} readOnly={readOnly} flash={flash === sent.id} /> : <Unsent message={one as Outgoing} me={me} names={namesOf((one as Outgoing).mentionIds)} first={first} end={end} top={top} online={online} />}
                        </div>
                     );
                  })}
                  {hasNewer && <More newer failed={asked.failed === 'newer'} onRetry={() => load('newer')} />}
                  {!!seenBy.length && (
                     <div data-people-seen className="mt-1.5 flex h-5 items-center justify-end gap-[3px] text-[11.5px] text-muted-foreground">
                        {say({ vi: 'Đã xem', en: 'Seen' })}
                        {conversation.kind === 'group' && seenBy.slice(0, 8).map((member) => <span key={member.id} title={member.name}><span className="sr-only">{member.name}</span><Face name={member.name} size={18} /></span>)}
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
                  className={cn('people-fresh absolute bottom-2.5 left-1/2 z-10 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full px-[13px] text-[12.5px] font-medium shadow-lg [&_svg]:size-3.5', fresh ? 'bg-hot text-background' : 'border border-border bg-background text-foreground')}
               >
                  <ArrowDown aria-hidden />
                  {!!fresh && say({ vi: `${fresh} tin mới`, en: `${fresh} new message${fresh > 1 ? 's' : ''}` })}
               </button>
            )}
         </div>
         <div role="status" className={cn('mx-auto flex h-[26px] w-[calc(100%-48px)] shrink-0 items-center gap-2 text-xs text-muted-foreground @max-[470px]/tile:w-[calc(100%-20px)]', WIDTH)}>
            {!!typists.length && (
               <>
                  {typists.length === 1 && <Face name={typists[0]!} size={20} />}
                  <i aria-hidden className="people-dots inline-flex gap-[3px]"><b /><b /><b /></i>
                  <span className="truncate">{typists.length > 2 ? say({ vi: `${typists.length} người đang nhập…`, en: `${typists.length} people are typing…` }) : say({ vi: `${typists.join(', ')} đang nhập…`, en: `${typists.join(', ')} ${typists.length > 1 ? 'are' : 'is'} typing…` })}</span>
               </>
            )}
         </div>
         {gone ? <p className="m-0 px-3.5 pb-[18px] text-center text-[12.5px] text-muted-foreground">{readOnly ? say({ vi: 'Bạn chỉ đọc được cuộc trò chuyện này. Muốn nhắn tiếp, hãy tìm người này trong Chat: hai bạn cần cùng ở một workspace.', en: 'You can only read this chat. To write again, find this person in Chat: you need a workspace you are both in.' }) : say({ vi: `${title} không còn trong workspace, nên không nhắn thêm được.`, en: `${title} is no longer in the workspace, so you cannot write here.` })}</p> : <Composer id={id} to={title} over={over} onSend={() => (stick.current = true)} />}
      </div>
   );
}

// Stands where more messages come in, always of one height, so nothing moves when it changes. VI: Nằm ở chỗ tin tiếp theo sẽ vào, luôn cùng chiều cao, để không gì xê dịch khi nó đổi.
function More({ newer, failed, onRetry }: { newer?: boolean; failed: boolean; onRetry: () => void }) {
   const say = useSay();
   return (
      <div role={failed ? 'alert' : 'status'} className="flex h-10 shrink-0 items-center justify-center gap-2 text-xs text-muted-foreground">
         {failed ? (
            <>
               {newer ? say({ vi: 'Không tải được các tin mới hơn.', en: 'Newer messages could not be loaded.' }) : say({ vi: 'Không tải được các tin cũ hơn.', en: 'Older messages could not be loaded.' })}
               <Button onClick={onRetry}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>
            </>
         ) : newer ? say({ vi: 'Đang tải tin mới hơn…', en: 'Loading newer messages…' }) : say({ vi: 'Đang tải tin cũ hơn…', en: 'Loading older messages…' })}
      </div>
   );
}

// The start of a conversation, once there is nothing older: who it is with and what is usually done first, so a short one does not begin in an empty half.
// VI: Phần mở đầu cuộc trò chuyện, khi không còn tin cũ hơn: với ai và những việc hay làm trước, để cuộc ngắn không bắt đầu bằng nửa màn hình trống.
function Start({ conversation, me, empty, bare }: { conversation: Conversation; me?: string; empty: boolean; bare: boolean }) {
   const say = useSay();
   const [asking, setAsking] = useState<Asked>();
   const group = conversation.kind === 'group';
   const other = group ? undefined : othersIn(conversation, me)[0];
   return (
      <div data-people-start className="flex items-start gap-[18px] pt-2.5 pb-3 @min-[1000px]/tile:pt-[18px] @max-[470px]/tile:gap-[13px]">
         <span className="shrink-0 @max-[470px]/tile:[zoom:.8]"><ConversationFace conversation={conversation} me={me} size={64} /></span>
         <div className="min-w-0 flex-1">
            <h2 className="m-0 text-[20px] leading-[26px] font-semibold [overflow-wrap:anywhere] @min-[1000px]/tile:text-[24px] @min-[1000px]/tile:leading-[30px] @max-[470px]/tile:text-[17px] @max-[470px]/tile:leading-[22px]">{titleOf(conversation, me)}</h2>
            <p className="mt-[3px] mb-0 max-w-[560px] text-[13px] leading-[19px] text-muted-foreground">
               {group ? `${membersLine(conversation, say)}. ${say({ vi: 'Người vào sau đọc được mọi tin từ đầu.', en: 'People who join later can read everything from the start.' })}`
               : `${other?.title ? `${other.title} · ` : ''}${empty ? say({ vi: 'Người kia chỉ thấy cuộc trò chuyện này khi bạn gửi tin đầu tiên.', en: 'The other person sees this chat once you send the first message.' }) : say({ vi: 'Đây là đầu cuộc trò chuyện của hai người.', en: 'This is the start of your chat.' })}`}
            </p>
            {!bare && (group || other?.active) && (
               <div className="mt-3 flex flex-wrap gap-2">
                  {group ? (
                     <>
                        <Button onClick={() => setAsking('add')}><UserPlus aria-hidden className="size-4" />{say({ vi: 'Thêm người', en: 'Add people' })}</Button>
                        <Button onClick={() => setAsking('rename')}><Pencil aria-hidden className="size-4" />{say({ vi: 'Đổi tên', en: 'Rename' })}</Button>
                     </>
                  ) : <Button onClick={() => openProfile(other!.id, conversation.id)}><ExternalLink aria-hidden className="size-4" />{say({ vi: 'Hồ sơ', en: 'Profile' })}</Button>}
               </div>
            )}
         </div>
         <AskAbout asking={asking} conversation={conversation} onClose={() => setAsking(undefined)} />
      </div>
   );
}

// The room around the messages. VI: Khoảng quanh các tin.
const ROOM = 'px-6 pt-5 pb-3 @max-[470px]/tile:px-3 @max-[470px]/tile:pt-3.5 @max-[470px]/tile:pb-2';
// `close`: right under the start of the conversation. VI: `close`: ngay dưới phần mở đầu.
const Rule = ({ children, hot, close }: { children: ReactNode; hot?: boolean; close?: boolean }) => (
   <div data-new-messages={hot || undefined} className={cn('mb-3 flex items-center gap-3.5 text-xs leading-[1.5] before:h-px before:flex-1 after:h-px after:flex-1', hot ? 'mt-[18px] font-medium text-hot before:bg-hot/60 after:bg-hot/60' : [close ? 'mt-2.5' : 'mt-[26px]', 'text-muted-foreground before:bg-border/60 after:bg-border/60'])}><span className={cn('rounded-full px-[11px] py-0.5', hot ? 'bg-hot/14' : 'bg-foreground/5')}>{children}</span></div>
);

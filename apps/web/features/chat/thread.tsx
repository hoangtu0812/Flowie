'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ChevronLeft, Info, PanelRight, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAccountTime } from '@/features/shared/account-time';
import { usePageEntity } from '@/features/shared/document-title';
import { useMessages } from '@/features/shared/use-messages';
import { cn } from '@/lib/utils';
import { useNotificationsStore } from '@/store/notifications-store';
import { deleteMessage } from './chat-api';
import { ConversationAvatar, PersonAvatar } from './chat-avatar';
import { isWatching } from './chat-notification';
import { useChatStore } from './chat-store';
import { conversationTitle, dayLabel, otherMembers, presence, shortName } from './chat-text';
import type { ChatMessage, Conversation } from './chat-types';
import { Composer } from './composer';
import { ConfirmDialog, TaskDialog } from './dialogs';
import { FoundMessage, useChatSearch } from './conversation-list';
import { Message, OutgoingMessage, type MessageActions } from './message';
import { messages } from './messages.vi';

const HEAD_BUTTON =
   'flex size-9 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-accent hover:text-foreground';
/** Closer than this to the end counts as reading the newest message. VI: Cách cuối ít hơn mức này được coi là đang đọc tin mới nhất. */
const NEAR_END = 60;

export function Thread({
   id,
   base,
   narrow,
   searching,
   onSearching,
   detailsOpen,
   onDetails,
}: {
   id: string;
   base: string;
   narrow: boolean;
   searching: boolean;
   onSearching: (open: boolean) => void;
   detailsOpen: boolean;
   onDetails: () => void;
}) {
   const tx = useMessages(messages);
   const thread = useChatStore((state) => state.threads[id]);
   const me = useChatStore((state) => state.me);
   const open = useChatStore((state) => state.open);
   const conversation = thread?.conversation;
   const title = conversation && conversationTitle(conversation, me);
   usePageEntity(title);

   if (thread?.status === 'missing' || thread?.status === 'failed')
      return (
         <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <h2 className="text-base font-semibold">
               {tx(thread.status === 'missing' ? 'Chat unavailable' : 'Could not load this chat.')}
            </h2>
            {thread.status === 'missing' && (
               <p className="text-muted-foreground">
                  {tx('It was not found or you are not a member.')}
               </p>
            )}
            <div className="mt-2 flex gap-2">
               {thread.status === 'failed' && (
                  <Button className="rounded-full" onClick={() => void open(id)}>
                     {tx('Try again')}
                  </Button>
               )}
               <Button asChild variant="outline" className="rounded-full">
                  <Link href={base}>{tx('Back to chats')}</Link>
               </Button>
            </div>
         </div>
      );

   const other = conversation && otherMembers(conversation, me)[0];
   return (
      <section aria-label={title ?? tx('Chat')} className="flex min-w-0 flex-1 flex-col">
         <header
            className={cn(
               'flex h-15 shrink-0 items-center border-b',
               narrow ? 'gap-2 px-2' : 'gap-3 px-5'
            )}
         >
            {narrow && (
               <Link href={base} aria-label={tx('Back to chats')} className={HEAD_BUTTON}>
                  <ChevronLeft className="size-5" />
               </Link>
            )}
            {conversation ? (
               <>
                  <ConversationAvatar conversation={conversation} me={me} size={narrow ? 38 : 40} />
                  <div className="min-w-0 flex-1 leading-tight">
                     <h2 className={cn('truncate font-semibold', narrow ? 'text-base' : 'text-sm')}>
                        {title}
                     </h2>
                     <p className="truncate text-xs text-muted-foreground">
                        {conversation.kind === 'group'
                           ? tx('{members} members · {online} online', {
                                members: conversation.memberCount,
                                online: conversation.onlineCount,
                             })
                           : tx(presence(other))}
                     </p>
                  </div>
                  {!narrow && (
                     <button
                        type="button"
                        title={tx('Search in this chat')}
                        aria-label={tx('Search in this chat')}
                        aria-pressed={searching}
                        className={HEAD_BUTTON}
                        onClick={() => onSearching(!searching)}
                     >
                        <Search className="size-4" />
                     </button>
                  )}
                  <button
                     type="button"
                     title={tx('Details')}
                     aria-label={tx('Details')}
                     aria-pressed={narrow ? undefined : detailsOpen}
                     className={HEAD_BUTTON}
                     onClick={onDetails}
                  >
                     {narrow ? <Info className="size-4" /> : <PanelRight className="size-4" />}
                  </button>
               </>
            ) : (
               <Skeleton className="h-8 w-48" />
            )}
         </header>
         {searching && <SearchBar id={id} base={base} onClose={() => onSearching(false)} />}
         <OfflineBanner />
         {thread?.status === 'ready' && conversation ? (
            <Stream key={id} conversation={conversation} narrow={narrow} />
         ) : (
            <div role="status" aria-label={tx('Loading chat…')} className="flex-1 p-6">
               <div className="mx-auto max-w-4xl space-y-6">
                  {['w-3/5', 'w-2/5', 'w-1/2'].map((width) => (
                     <div key={width} className="flex gap-3">
                        <Skeleton className="size-9 rounded-full" />
                        <Skeleton className={cn('h-14 rounded-2xl', width)} />
                     </div>
                  ))}
               </div>
            </div>
         )}
      </section>
   );
}

/** Shows after a few seconds only: the socket reopens by itself about every 15 minutes. VI: Chỉ hiện sau vài giây: socket tự mở lại khoảng 15 phút một lần. */
function OfflineBanner() {
   const tx = useMessages(messages);
   const online = useChatStore((state) => state.online);
   const [shown, setShown] = useState(false);
   useEffect(() => {
      if (online) return setShown(false);
      const timer = setTimeout(() => setShown(true), 3_000);
      return () => clearTimeout(timer);
   }, [online]);
   if (!shown) return null;
   return (
      <p
         role="status"
         className="shrink-0 bg-amber-100 px-4 py-2 text-center text-xs font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-200"
      >
         {tx('Reconnecting… Messages will send when you are back online.')}
      </p>
   );
}

function SearchBar({ id, base, onClose }: { id: string; base: string; onClose: () => void }) {
   const tx = useMessages(messages);
   const [query, setQuery] = useState('');
   const found = useChatSearch(query.trim(), id);
   return (
      <div className="relative z-10 shrink-0 border-b px-4 py-2">
         <div className="mx-auto flex max-w-4xl items-center gap-1">
            <Input
               autoFocus
               value={query}
               placeholder={tx('Search in this chat')}
               aria-label={tx('Search in this chat')}
               className="rounded-full"
               onChange={(event) => setQuery(event.target.value)}
               onKeyDown={(event) => event.key === 'Escape' && onClose()}
            />
            <button
               type="button"
               aria-label={tx('Close search')}
               className={HEAD_BUTTON}
               onClick={onClose}
            >
               <X className="size-4" />
            </button>
         </div>
         {query.trim() && (
            <div className="absolute inset-x-4 top-full mx-auto mt-1 max-h-80 max-w-4xl overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg">
               {found?.messages.map((message) => (
                  <FoundMessage
                     key={message.id}
                     message={message}
                     href={`${base}/${id}?message=${message.id}`}
                     onClick={onClose}
                  />
               ))}
               {!found?.messages.length && (
                  <p className="py-4 text-center text-muted-foreground">
                     {tx(
                        !found
                           ? 'Searching…'
                           : found.failed
                             ? 'Search failed. Try again.'
                             : 'Nothing found.'
                     )}
                  </p>
               )}
            </div>
         )}
      </div>
   );
}

/**
 * Stands where messages are still to come. Its height never changes, so the messages do not move.
 * VI: Đứng ở chỗ còn tin chưa tải. Chiều cao không đổi, để các tin không xê dịch.
 */
function MorePage({
   failed,
   loading,
   error,
   onRetry,
}: {
   failed: boolean;
   loading: keyof typeof messages;
   error: keyof typeof messages;
   onRetry: () => void;
}) {
   const tx = useMessages(messages);
   return (
      <p
         role={failed ? 'alert' : undefined}
         className="flex h-10 items-center justify-center gap-2 text-xs text-muted-foreground"
      >
         {tx(failed ? error : loading)}
         {failed && (
            <button type="button" className="underline" onClick={onRetry}>
               {tx('Try again')}
            </button>
         )}
      </p>
   );
}

function Stream({ conversation, narrow }: { conversation: Conversation; narrow: boolean }) {
   const tx = useMessages(messages);
   const { timezone, locale } = useAccountTime();
   const { id, members, lastReadSeq } = conversation;
   const thread = useChatStore((state) => state.threads[id])!;
   const { messages: shown, hasOlder, hasNewer, newAfter, opened, target } = thread;
   const queue = useChatStore((state) => state.outgoing);
   const outgoing = queue.filter((item) => item.conversationId === id);
   const typing = useChatStore((state) => state.typing[id]) ?? [];
   const { me, open, loadOlder, loadNewer, read, setMessage, setDraft } = useChatStore.getState();
   const box = useRef<HTMLDivElement>(null);
   const content = useRef<HTMLDivElement>(null);
   /** Whether new messages keep the end in view. VI: Có giữ phần cuối trong khung nhìn khi tin mới tới hay không. */
   const stick = useRef(true);
   const placed = useRef<number>(undefined);
   const last = useRef<{ first?: string; height: number }>({ height: 0 });
   const loading = useRef(false);
   /**
    * A new value after each page, so the place is looked at again: a page that does not fill the room
    * causes no scrolling. A side that failed waits for the person.
    * VI: Giá trị mới sau mỗi trang, để xem lại vị trí: trang chưa đầy khung thì không gây ra cuộn. Phía bị lỗi
    * VI: thì chờ người dùng.
    */
   const [asked, setAsked] = useState<{ failed?: 'older' | 'newer' }>({});
   const [away, setAway] = useState(false);
   const [flash, setFlash] = useState<string>();
   const [removing, setRemoving] = useState<ChatMessage>();
   const [task, setTask] = useState<ChatMessage>();

   const show = useCallback((messageId: string, smooth = false) => {
      const element = document.getElementById(`message-${messageId}`);
      if (!element) return false;
      stick.current = false;
      element.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'instant' });
      setFlash(messageId);
      return true;
   }, []);
   useEffect(() => {
      if (!flash) return;
      const timer = setTimeout(() => setFlash(undefined), 2_000);
      return () => clearTimeout(timer);
   }, [flash]);

   const markRead = useCallback(async () => {
      const current = useChatStore.getState().threads[id];
      if (!stick.current || current?.hasNewer || !isWatching()) return;
      const mentioned = current?.conversation?.mentioned;
      await read(id);
      // Reading here also reads the Inbox notice of the mention. VI: Đọc ở đây cũng đánh dấu đã đọc thông báo nhắc tên trong Inbox.
      if (mentioned) void useNotificationsStore.getState().loadNotifications();
   }, [id, read]);

   const load = useCallback(
      (side: 'older' | 'newer') => {
         if (loading.current) return;
         loading.current = true;
         const done = (failed?: typeof side) => {
            loading.current = false;
            setAsked({ failed });
         };
         void (side === 'older' ? loadOlder : loadNewer)(id).then(
            () => done(),
            () => done(side)
         );
      },
      [id, loadOlder, loadNewer]
   );
   const onScroll = useCallback(() => {
      const element = box.current;
      const current = useChatStore.getState().threads[id];
      if (!element || !current) return;
      const below = element.scrollHeight - element.scrollTop - element.clientHeight;
      stick.current = below < NEAR_END && !current.hasNewer;
      setAway(current.hasNewer || below > 600);
      if (element.scrollTop < 300 && current.hasOlder && asked.failed !== 'older') load('older');
      else if (below < 300 && current.hasNewer && asked.failed !== 'newer') load('newer');
      void markRead();
   }, [id, load, asked, markRead]);

   useLayoutEffect(() => {
      const element = box.current;
      if (!element) return;
      const { first, height } = last.current;
      if (placed.current !== opened) {
         placed.current = opened;
         setAsked({});
         if (!target || !show(target)) {
            stick.current = true;
            element.scrollTop = element.scrollHeight;
            const line = element.querySelector('[data-new-messages]');
            if (line && line.getBoundingClientRect().top < element.getBoundingClientRect().top)
               line.scrollIntoView({ block: 'start' });
         }
      } else if (first && first !== shown[0]?.id && shown.some((message) => message.id === first)) {
         // Older messages were added above: keep what is on screen in place.
         // VI: Tin cũ vừa thêm phía trên: giữ nguyên phần đang nhìn.
         element.scrollTop += element.scrollHeight - height;
      } else if (stick.current) element.scrollTop = element.scrollHeight;
      last.current = { first: shown[0]?.id, height: element.scrollHeight };
      onScroll();
   }, [shown, outgoing.length, opened, target, show, onScroll]);
   useEffect(() => {
      const element = box.current;
      if (!element || !content.current) return;
      // The writing box and the typing line change the room without a new message.
      // VI: Ô soạn và dòng "đang nhập" làm đổi khoảng trống dù không có tin mới.
      const observer = new ResizeObserver(() => {
         if (stick.current) element.scrollTop = element.scrollHeight;
         last.current.height = element.scrollHeight;
         onScroll();
      });
      observer.observe(element);
      observer.observe(content.current);
      return () => observer.disconnect();
   }, [onScroll]);
   useEffect(() => {
      const looked = () => void markRead();
      window.addEventListener('focus', looked);
      document.addEventListener('visibilitychange', looked);
      return () => {
         window.removeEventListener('focus', looked);
         document.removeEventListener('visibilitychange', looked);
      };
   }, [markRead]);

   const toEnd = () => {
      if (hasNewer) return void open(id);
      stick.current = true;
      box.current?.scrollTo({ top: box.current.scrollHeight });
   };
   const actions: MessageActions = {
      reply: (message) => setDraft(id, (draft) => ({ ...draft, replyTo: message })),
      remove: setRemoving,
      task: setTask,
      jump: (messageId) => {
         if (!show(messageId, true)) void open(id, messageId);
      },
   };

   const newest = shown.at(-1);
   const seenBy =
      newest?.author.id === me && !hasNewer && !outgoing.length
         ? members.filter((member) => member.id !== me && member.lastReadSeq >= newest!.seq)
         : [];
   const firstNew =
      newAfter === undefined
         ? undefined
         : shown.find((message) => message.seq > newAfter && message.author.id !== me)?.id;
   const typists = typing.flatMap((userId) => members.find((member) => member.id === userId) ?? []);
   let day = '';

   return (
      <>
         <div className="relative flex min-h-0 flex-1 flex-col">
            <div
               ref={box}
               data-testid="chat-stream"
               data-image-gallery
               onScroll={onScroll}
               className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain [overflow-anchor:none]"
            >
               <div
                  ref={content}
                  role="log"
                  aria-label={tx('Messages')}
                  className={cn('mx-auto mt-auto w-full max-w-4xl pb-3', narrow ? 'px-3' : 'px-6')}
               >
                  {hasOlder && (
                     <MorePage
                        failed={asked.failed === 'older'}
                        loading="Loading older messages…"
                        error="Older messages could not be loaded."
                        onRetry={() => setAsked({})}
                     />
                  )}
                  {shown.map((message) => {
                     const label = dayLabel(message.createdAt, {
                        timezone,
                        locale,
                        today: tx('Today'),
                        yesterday: tx('Yesterday'),
                     });
                     const newDay = label !== day;
                     day = label;
                     return (
                        <Fragment key={message.id}>
                           {newDay && (
                              <div className="mt-4 mb-2 flex justify-center">
                                 <span className="rounded-full bg-muted px-3 py-[0.2rem] text-[11.5px] font-medium text-muted-foreground">
                                    {label}
                                 </span>
                              </div>
                           )}
                           {message.id === firstNew && (
                              <div
                                 data-new-messages
                                 className="mt-3 mb-1 flex items-center gap-3 text-[11.5px] font-semibold text-destructive before:h-px before:flex-1 before:bg-destructive/35 after:h-px after:flex-1 after:bg-destructive/35"
                              >
                                 {tx('New messages')}
                              </div>
                           )}
                           <Message
                              message={message}
                              members={members}
                              narrow={narrow}
                              flash={flash === message.id}
                              actions={actions}
                           />
                        </Fragment>
                     );
                  })}
                  {hasNewer && (
                     <MorePage
                        failed={asked.failed === 'newer'}
                        loading="Loading newer messages…"
                        error="Newer messages could not be loaded."
                        onRetry={() => setAsked({})}
                     />
                  )}
                  {!hasNewer &&
                     outgoing.map((item) => (
                        <OutgoingMessage
                           key={item.clientKey}
                           item={item}
                           members={members}
                           narrow={narrow}
                        />
                     ))}
                  {seenBy.length > 0 && (
                     <div
                        data-testid="seen-by"
                        className={cn(
                           'mt-1 flex items-center justify-end gap-1 text-[11.5px] text-muted-foreground',
                           narrow ? 'pr-11' : 'pr-[2.85rem]'
                        )}
                     >
                        {conversation.kind === 'direct' ? (
                           tx('Seen')
                        ) : (
                           <>
                              {tx('Seen by')}
                              {seenBy.slice(0, 8).map((member) => (
                                 <span key={member.id} title={member.name}>
                                    <span className="sr-only">{member.name}</span>
                                    <PersonAvatar person={member} size={16} />
                                 </span>
                              ))}
                              {seenBy.length > 8 && `+${seenBy.length - 8}`}
                           </>
                        )}
                     </div>
                  )}
                  {typists.length > 0 && (
                     <div
                        role="status"
                        className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"
                     >
                        <PersonAvatar person={typists[0]} size={24} />
                        <span
                           aria-hidden="true"
                           className="inline-flex gap-[3px] rounded-full bg-muted px-2.5 py-2"
                        >
                           {[0, 200, 400].map((delay) => (
                              <i
                                 key={delay}
                                 className="size-[5px] animate-pulse rounded-full bg-muted-foreground motion-reduce:animate-none"
                                 style={{ animationDelay: `${delay}ms` }}
                              />
                           ))}
                        </span>
                        {typists.length === 1
                           ? tx('{name} is typing…', { name: shortName(typists[0].name) })
                           : typists.length === 2
                             ? tx('{names} are typing…', {
                                  names: typists.map(({ name }) => shortName(name)).join(', '),
                               })
                             : tx('Several people are typing…')}
                     </div>
                  )}
               </div>
            </div>
            {away && (
               <button
                  type="button"
                  title={tx('Go to the latest message')}
                  aria-label={tx('Go to the latest message')}
                  className="absolute right-4 bottom-3 flex size-9 items-center justify-center rounded-full border bg-popover shadow-md"
                  onClick={toEnd}
               >
                  <ArrowDown className="size-4" />
                  {newest && !hasNewer && newest.seq > lastReadSeq && (
                     <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-destructive" />
                  )}
               </button>
            )}
         </div>
         {conversation.readOnly ? (
            <p
               role="status"
               className="shrink-0 border-t px-4 py-3 text-center text-muted-foreground"
            >
               {tx(
                  'You can only read this chat. To write, open it from a workspace you are both in.'
               )}
            </p>
         ) : (
            <Composer conversation={conversation} narrow={narrow} onSent={toEnd} />
         )}
         {removing && (
            <ConfirmDialog
               title={tx('Delete this message?')}
               description={tx('Everyone in the chat will see "Message deleted." instead.')}
               action={tx('Delete')}
               onClose={() => setRemoving(undefined)}
               onConfirm={async () => setMessage(await deleteMessage(removing.id))}
            />
         )}
         {task && (
            <TaskDialog
               message={task}
               onClose={() => setTask(undefined)}
               onCreated={(message, code) => {
                  if (message) setMessage(message);
                  else
                     toast.warning(
                        tx('The task was created but could not be linked to the message.')
                     );
                  toast.success(tx('Task {code} created.', { code }));
               }}
            />
         )}
      </>
   );
}

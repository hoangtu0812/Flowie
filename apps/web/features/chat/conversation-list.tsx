'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BellOff, ChevronLeft, SquarePen } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';
import { useLiveMembers } from '@/features/members/use-live-members';
import { mentionSearchKey } from '@/features/issues/mention-text';
import { useAccountTime } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import { cn } from '@/lib/utils';
import { createConversation, searchChat } from './chat-api';
import { ConversationAvatar, PersonAvatar } from './chat-avatar';
import { useChatStore } from './chat-store';
import { conversationTitle, listTime, oneLine, otherMembers, shortName } from './chat-text';
import type { ChatMessage, Conversation } from './chat-types';
import { ChatEmpty } from './chat-empty';
import { messages } from './messages.vi';

const ROW =
   'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 lg:px-3';

export function ConversationList({
   base,
   activeId,
   narrow,
   className,
   onNewChat,
}: {
   base: string;
   activeId?: string;
   narrow: boolean;
   className?: string;
   onNewChat: () => void;
}) {
   const tx = useMessages(messages);
   const [query, setQuery] = useState('');
   const [filter, setFilter] = useState<'all' | 'unread' | 'groups'>('all');
   const conversations = useChatStore((state) => state.conversations);
   const listError = useChatStore((state) => state.listError);
   const unread = useChatStore((state) => state.unread);
   const self = useChatStore((state) => state.self);
   const { loadList } = useChatStore.getState();
   const shown = conversations?.filter(
      (item) =>
         filter === 'all' ||
         (filter === 'groups' ? item.kind === 'group' : item.unread > 0 || item.id === activeId)
   );
   // The phone app shows this page in its own window and closes it on this message.
   // VI: App điện thoại hiển thị trang này trong cửa sổ của nó và đóng lại khi nhận tin này.
   const [phone, setPhone] = useState<{ postMessage: (message: string) => void }>();
   useEffect(() => setPhone(window.ReactNativeWebView), []);

   return (
      <section
         aria-label={tx('Chats')}
         className={cn(
            'relative flex min-h-0 flex-col',
            narrow ? 'w-full' : 'w-84 shrink-0 border-r',
            className
         )}
      >
         <header
            className={cn(
               'flex h-15 shrink-0 items-center gap-2',
               narrow ? 'px-2.5' : 'border-b pr-3 pl-4'
            )}
         >
            {phone && (
               <button
                  type="button"
                  aria-label={tx('Back')}
                  className="flex size-9 items-center justify-center rounded-[10px] text-muted-foreground"
                  onClick={() => phone.postMessage('chat:back')}
               >
                  <ChevronLeft className="size-5" />
               </button>
            )}
            <SidebarTrigger className="lg:hidden" />
            <h1 className={cn('flex-1 font-semibold', narrow ? 'text-xl' : 'text-lg')}>
               {tx('Chat')}
            </h1>
            {narrow ? (
               self && <PersonAvatar person={self} size={34} online />
            ) : (
               <button
                  type="button"
                  title={tx('New chat')}
                  aria-label={tx('New chat')}
                  className="flex size-9 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={onNewChat}
               >
                  <SquarePen className="size-4" />
               </button>
            )}
         </header>
         <div className="shrink-0 px-3 pt-2.5 pb-1.5">
            <Input
               type="text"
               inputMode="search"
               value={query}
               onChange={(event) => setQuery(event.target.value)}
               onKeyDown={(event) => event.key === 'Escape' && setQuery('')}
               placeholder={tx('Search people, groups, messages')}
               aria-label={tx('Search people, groups, messages')}
               className={cn('rounded-full text-[13px] md:text-[13px]', narrow && 'text-base')}
            />
            {!query.trim() && (
               <div className="mt-2 flex gap-1">
                  {(
                     [
                        ['all', tx('All')],
                        ['unread', unread ? tx('Unread {count}', { count: unread }) : tx('Unread')],
                        ['groups', tx('Groups')],
                     ] as const
                  ).map(([key, label]) => (
                     <button
                        key={key}
                        type="button"
                        aria-pressed={filter === key}
                        className={cn(
                           'h-7 rounded-full px-3 text-[12.5px] font-medium',
                           filter === key
                              ? 'bg-primary text-primary-foreground'
                              : 'text-muted-foreground hover:text-foreground'
                        )}
                        onClick={() => setFilter(key)}
                     >
                        {label}
                     </button>
                  ))}
               </div>
            )}
         </div>
         <div className={cn('min-h-0 flex-1 overflow-y-auto px-2 pb-2', narrow && 'pb-24')}>
            {query.trim() ? (
               <SearchResults query={query.trim()} base={base} onOpened={() => setQuery('')} />
            ) : shown ? (
               shown.map((conversation) => (
                  <ConversationRow
                     key={conversation.id}
                     conversation={conversation}
                     href={`${base}/${conversation.id}`}
                     active={conversation.id === activeId}
                  />
               ))
            ) : listError ? (
               <p className="px-3 py-6 text-center text-muted-foreground" role="alert">
                  {tx('Could not load chats.')}{' '}
                  <button type="button" className="underline" onClick={() => void loadList()}>
                     {tx('Try again')}
                  </button>
               </p>
            ) : (
               Array.from({ length: 5 }, (_, index) => (
                  <div key={index} className="flex items-center gap-3 px-3 py-2.5">
                     <Skeleton className="size-10 rounded-full" />
                     <div className="flex-1 space-y-2">
                        <Skeleton className="h-3 w-1/2" />
                        <Skeleton className="h-3 w-4/5" />
                     </div>
                  </div>
               ))
            )}
            {!query.trim() &&
               shown?.length === 0 &&
               (narrow && filter === 'all' ? (
                  <ChatEmpty onNewChat={onNewChat} />
               ) : (
                  <p className="py-6 text-center text-muted-foreground">
                     {tx(
                        filter === 'unread'
                           ? 'No unread chats.'
                           : filter === 'groups'
                             ? 'No groups yet.'
                             : 'No chats yet.'
                     )}
                  </p>
               ))}
         </div>
         {narrow && (
            <button
               type="button"
               aria-label={tx('New chat')}
               className="absolute right-4 bottom-[calc(1.6rem+env(safe-area-inset-bottom))] flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg"
               onClick={onNewChat}
            >
               <SquarePen className="size-5" />
            </button>
         )}
      </section>
   );
}

function ConversationRow({
   conversation,
   href,
   active,
}: {
   conversation: Conversation;
   href: string;
   active: boolean;
}) {
   const tx = useMessages(messages);
   const time = useAccountTime();
   const me = useChatStore((state) => state.me);
   const { lastMessage: last, unread, muted } = conversation;
   const text = !last
      ? tx('No messages yet')
      : last.deleted
        ? tx('Message deleted.')
        : oneLine(last.excerpt) || `📎 ${last.filename ?? ''}`;
   const preview =
      last?.authorId === me && last
         ? tx('You: {text}', { text })
         : last && conversation.kind === 'group'
           ? `${shortName(last.authorName)}: ${text}`
           : text;
   return (
      <Link
         href={href}
         aria-current={active ? 'page' : undefined}
         data-conversation={conversation.id}
         className={cn(ROW, active && 'bg-accent')}
      >
         <ConversationAvatar conversation={conversation} me={me} size={40} />
         <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
               <b className="flex-1 truncate font-semibold">
                  {conversationTitle(conversation, me)}
               </b>
               {muted && (
                  <BellOff
                     aria-label={tx('Muted')}
                     className="size-3 self-center text-muted-foreground"
                  />
               )}
               <small className="text-[11px] text-muted-foreground">
                  {listTime(conversation.lastMessageAt, { ...time, yesterday: tx('Yesterday') })}
               </small>
            </span>
            <span
               className={cn(
                  'mt-0.5 flex items-center gap-1.5 text-[12.5px]',
                  unread ? 'font-medium text-foreground' : 'text-muted-foreground'
               )}
            >
               <span className="flex-1 truncate">{preview}</span>
               {unread > 0 && (
                  <span
                     aria-label={tx('{count} unread', { count: unread })}
                     className={cn(
                        'inline-flex h-[1.15rem] min-w-[1.15rem] items-center justify-center rounded-full px-1.5 text-[10.5px] font-semibold tabular-nums',
                        muted && !conversation.mentioned
                           ? 'bg-muted text-muted-foreground'
                           : 'bg-primary text-primary-foreground'
                     )}
                  >
                     {unread > 99 ? '99+' : unread}
                  </span>
               )}
            </span>
         </span>
      </Link>
   );
}

/** Messages of a search, newest first; the server answers a moment after typing stops. VI: Tin nhắn tìm thấy, mới nhất trước; máy chủ trả lời ngay sau khi ngừng gõ. */
export function useChatSearch(query: string, conversationId?: string) {
   const workspaceId = useChatStore((state) => state.workspaceId);
   const [result, setResult] = useState<{
      query: string;
      conversations: Conversation[];
      messages: ChatMessage[];
      failed?: boolean;
   }>();
   useEffect(() => {
      if (!workspaceId || !query) return;
      let current = true;
      const timer = setTimeout(() => {
         searchChat(workspaceId, query.slice(0, 200), conversationId).then(
            (found) => current && setResult({ query, ...found }),
            () => current && setResult({ query, conversations: [], messages: [], failed: true })
         );
      }, 250);
      return () => {
         current = false;
         clearTimeout(timer);
      };
   }, [workspaceId, query, conversationId]);
   return result?.query === query ? result : undefined;
}

export function FoundMessage({
   message,
   place,
   onClick,
   href,
}: {
   message: ChatMessage;
   place?: string;
   onClick?: () => void;
   href: string;
}) {
   const tx = useMessages(messages);
   const time = useAccountTime();
   return (
      <Link href={href} onClick={onClick} className={ROW}>
         <PersonAvatar person={message.author} size={32} />
         <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
               <b className="flex-1 truncate font-semibold">
                  {message.author.name}
                  {place && <span className="font-normal text-muted-foreground"> · {place}</span>}
               </b>
               <small className="text-[11px] text-muted-foreground">
                  {listTime(message.createdAt, { ...time, yesterday: tx('Yesterday') })}
               </small>
            </span>
            <span className="line-clamp-2 text-[12.5px] text-muted-foreground">
               {oneLine(message.content) || `📎 ${message.attachments[0]?.filename ?? ''}`}
            </span>
         </span>
      </Link>
   );
}

function SearchResults({
   query,
   base,
   onOpened,
}: {
   query: string;
   base: string;
   onOpened: () => void;
}) {
   const tx = useMessages(messages);
   const router = useRouter();
   const { me, workspaceId, conversations = [] } = useChatStore.getState();
   const { members } = useLiveMembers();
   const found = useChatSearch(query);
   const key = mentionSearchKey(query);
   // People already in a direct chat show up as that chat. VI: Người đã có chat riêng thì hiện bằng chính cuộc chat đó.
   const known = new Set(
      conversations
         .filter(({ kind }) => kind === 'direct')
         .flatMap((item) => otherMembers(item, me).map(({ id }) => id))
   );
   const people = members
      .filter(
         ({ id, name, teams }) =>
            id !== me &&
            !known.has(id) &&
            !teams.some(({ role }) => role === 'BOT') &&
            mentionSearchKey(name).includes(key)
      )
      .slice(0, 8);
   const names = new Map(conversations.map((item) => [item.id, conversationTitle(item, me)]));
   const heading = 'px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground';

   if (found?.failed)
      return (
         <p role="alert" className="py-6 text-center text-muted-foreground">
            {tx('Search failed. Try again.')}
         </p>
      );
   return (
      <>
         {found && found.conversations.length > 0 && (
            <>
               <h2 className={heading}>{tx('Chats')}</h2>
               {found.conversations.map((conversation) => (
                  <ConversationRow
                     key={conversation.id}
                     conversation={conversation}
                     href={`${base}/${conversation.id}`}
                     active={false}
                  />
               ))}
            </>
         )}
         {people.length > 0 && (
            <>
               <h2 className={heading}>{tx('People')}</h2>
               {people.map((person) => (
                  <button
                     key={person.id}
                     type="button"
                     className={ROW}
                     onClick={() => {
                        if (!workspaceId) return;
                        createConversation(workspaceId, [person.id]).then(
                           ({ id }) => {
                              onOpened();
                              router.push(`${base}/${id}`);
                           },
                           (reason: Error) => toast.error(reason.message)
                        );
                     }}
                  >
                     <PersonAvatar person={person} size={40} />
                     <b className="truncate font-semibold">{person.name}</b>
                  </button>
               ))}
            </>
         )}
         {found && found.messages.length > 0 && (
            <>
               <h2 className={heading}>{tx('Messages')}</h2>
               {found.messages.map((message) => (
                  <FoundMessage
                     key={message.id}
                     message={message}
                     place={names.get(message.conversationId)}
                     href={`${base}/${message.conversationId}?message=${message.id}`}
                  />
               ))}
            </>
         )}
         {!found ? (
            <p className="py-6 text-center text-muted-foreground">{tx('Searching…')}</p>
         ) : (
            !found.conversations.length &&
            !found.messages.length &&
            !people.length && (
               <p className="py-6 text-center text-muted-foreground">{tx('Nothing found.')}</p>
            )
         )}
      </>
   );
}

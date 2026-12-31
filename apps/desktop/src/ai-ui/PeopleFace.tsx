// The round faces of people and of their conversations (DTD-2419): the first letters of a name, in a colour of its own.
// VI: Các mặt tròn của người và của cuộc trò chuyện (DTD-2419): chữ cái đầu của tên, mỗi tên một màu.
import { MessagesSquare } from 'lucide-react';
import { othersIn, type Conversation } from '../ai/people-text';
import { faceOf, initials } from './GitView';
import { usePeople } from './people';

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

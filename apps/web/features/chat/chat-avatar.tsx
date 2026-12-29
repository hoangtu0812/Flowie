import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { initials } from '@/lib/initials';
import { otherMembers } from './chat-text';
import type { Conversation, Person } from './chat-types';

export function PersonAvatar({
   person,
   size,
   online,
}: {
   person: Person;
   size: number;
   online?: boolean;
}) {
   return (
      <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
         <Avatar className="size-full">
            <AvatarImage src={person.avatarUrl ?? undefined} alt="" />
            <AvatarFallback className="font-medium" style={{ fontSize: Math.max(8, size * 0.36) }}>
               {initials(person.name)}
            </AvatarFallback>
         </Avatar>
         {online && (
            <span
               data-online
               className="absolute -right-px -bottom-px size-[28%] rounded-full border-2 border-container bg-green-500"
            />
         )}
      </span>
   );
}

/** The other person, or two members of a group. VI: Người còn lại, hoặc hai thành viên của nhóm. */
export function ConversationAvatar({
   conversation,
   me,
   size,
}: {
   conversation: Conversation;
   me?: string;
   size: number;
}) {
   const others = otherMembers(conversation, me);
   const [first, second] = others.length ? others : conversation.members;
   if (!first) return <span className="shrink-0" style={{ width: size, height: size }} />;
   if (conversation.kind === 'direct' || !second)
      return <PersonAvatar person={first} size={size} online={first.isOnline} />;
   const part = Math.round(size * 0.675);
   return (
      <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
         <span className="absolute top-0 left-0">
            <PersonAvatar person={first} size={part} />
         </span>
         <span className="absolute right-0 bottom-0 rounded-full ring-2 ring-container">
            <PersonAvatar person={second} size={part} />
         </span>
      </span>
   );
}

import { Button } from '@/components/ui/button';
import { useLiveMembers } from '@/features/members/use-live-members';
import { useMessages } from '@/features/shared/use-messages';
import { PersonAvatar } from './chat-avatar';
import { messages } from './messages.vi';

/** Nothing is open yet. VI: Chưa mở cuộc trò chuyện nào. */
export function ChatEmpty({ onNewChat }: { onNewChat: () => void }) {
   const tx = useMessages(messages);
   const { members } = useLiveMembers();
   return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
         <div className="flex h-16 -space-x-3">
            {members.slice(0, 3).map((person) => (
               <span key={person.id} className="rounded-full ring-3 ring-container">
                  <PersonAvatar person={person} size={64} />
               </span>
            ))}
         </div>
         <h2 className="text-base font-semibold">{tx('Start a conversation')}</h2>
         <p className="text-muted-foreground">{tx('Message a colleague or create a group.')}</p>
         <Button className="rounded-full" onClick={onNewChat}>
            {tx('New chat')}
         </Button>
      </div>
   );
}

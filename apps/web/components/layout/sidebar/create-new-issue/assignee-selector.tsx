'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/issues/messages.vi';

import { Button } from '@/components/ui/button';
import {
   Command,
   CommandEmpty,
   CommandGroup,
   CommandInput,
   CommandItem,
   CommandList,
   CommandSeparator,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useIssuesStore } from '@/store/issues-store';
import type { User } from '@/types/users';
import { BotBadge } from '@/components/common/bot-badge';
import { canAssignExplicitly, isAssignable, isBot } from '@/lib/team-roles';
import { CheckIcon, UserCircle } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

interface AssigneeSelectorProps {
   assignee: User | null;
   onChange: (assignee: User | null) => void;
   users: User[];
   teamIdentifier?: string;
   /**
    * Team the issue is created in; its VIEWERs and GUESTs are hidden from the default list, while
    * GUESTs can be picked explicitly under "More". VI: Team của issue mới; ẩn VIEWER và GUEST khỏi
    * danh sách mặc định, còn GUEST chọn đích danh được dưới "More".
    */
   teamId?: string | null;
}

export function AssigneeSelector({
   assignee,
   onChange,
   users: availableUsers,
   teamIdentifier = 'CORE',
   teamId,
}: AssigneeSelectorProps) {
   const tx = useMessages(messages);

   const id = useId();
   const [open, setOpen] = useState<boolean>(false);
   const [showGuests, setShowGuests] = useState(false);
   const [value, setValue] = useState<string | null>(assignee?.id || null);
   const teamUsers = availableUsers.filter((user) => user.teamIds.includes(teamIdentifier));
   const members = teamUsers.filter((user) => isAssignable(user.teamRoles, teamId));
   // Guests are offered only from "More"; VIEWERs never appear because the API refuses them.
   // VI: Khách mời chỉ hiện từ "More"; VIEWER không bao giờ hiện vì API từ chối giao việc.
   const guests = teamUsers.filter(
      (user) =>
         canAssignExplicitly(user.teamRoles, teamId) && !isAssignable(user.teamRoles, teamId)
   );

   const { filterByAssignee } = useIssuesStore();

   useEffect(() => {
      setValue(assignee?.id || null);
   }, [assignee]);

   const handleAssigneeChange = (userId: string) => {
      if (userId === 'unassigned') {
         setValue(null);
         onChange(null);
      } else {
         setValue(userId);
         const newAssignee = availableUsers.find((u) => u.id === userId);
         if (newAssignee) {
            onChange(newAssignee);
         }
      }
      setOpen(false);
   };

   return (
      <div className="min-w-0 max-w-full">
         <Popover
            open={open}
            onOpenChange={(next) => {
               setOpen(next);
               if (!next) setShowGuests(false);
            }}
         >
            <PopoverTrigger asChild>
               <Button
                  id={id}
                  className="h-8 max-w-full gap-1.5 rounded-md px-2 text-xs font-normal shadow-none [&>span]:truncate"
                  size="xs"
                  variant="outline"
                  role="combobox"
                  aria-label={tx('Assignee')}
                  aria-expanded={open}
               >
                  {value ? (
                     (() => {
                        const selectedUser = availableUsers.find((user) => user.id === value);
                        if (selectedUser) {
                           return (
                              <Avatar className="size-5">
                                 <AvatarImage
                                    src={selectedUser.avatarUrl}
                                    alt={selectedUser.name}
                                 />
                                 <AvatarFallback>{selectedUser.name.charAt(0)}</AvatarFallback>
                              </Avatar>
                           );
                        }
                        return <UserCircle className="size-5" />;
                     })()
                  ) : (
                     <UserCircle className="size-5" />
                  )}
                  <span>
                     {value
                        ? availableUsers.find((user) => user.id === value)?.name
                        : tx('Unassigned')}
                  </span>
               </Button>
            </PopoverTrigger>
            <PopoverContent
               className="border-input w-full min-w-[var(--radix-popper-anchor-width)] p-0"
               align="start"
            >
               <Command>
                  <CommandInput placeholder={tx('Assign to...')} />
                  <CommandList>
                     <CommandEmpty>{tx('No users found.')}</CommandEmpty>
                     <CommandGroup>
                        <CommandItem
                           value="unassigned"
                           onSelect={() => handleAssigneeChange('unassigned')}
                           className="flex items-center justify-between"
                        >
                           <div className="flex items-center gap-2">
                              <UserCircle className="size-5" />
                              {tx('Unassigned')}
                           </div>
                           {value === null && <CheckIcon size={16} className="ml-auto" />}
                           <span className="text-muted-foreground text-xs">
                              {filterByAssignee(null).length}
                           </span>
                        </CommandItem>
                        {members.map((user) => (
                           <CommandItem
                              key={user.id}
                              value={user.id}
                              onSelect={() => handleAssigneeChange(user.id)}
                              className="flex items-center justify-between"
                           >
                              <div className="flex items-center gap-2">
                                 <Avatar className="size-5">
                                    <AvatarImage src={user.avatarUrl} alt={user.name} />
                                    <AvatarFallback>{user.name.charAt(0)}</AvatarFallback>
                                 </Avatar>
                                 {user.name}
                                 {isBot(user.teamRoles, teamId) && <BotBadge />}
                              </div>
                              {value === user.id && <CheckIcon size={16} className="ml-auto" />}
                              <span className="text-muted-foreground text-xs">
                                 {filterByAssignee(user.id).length}
                              </span>
                           </CommandItem>
                        ))}
                        {guests.length > 0 && (
                           <>
                              <CommandSeparator />
                              <CommandItem
                                 value="more"
                                 onSelect={() => setShowGuests((shown) => !shown)}
                                 className="flex items-center gap-2 text-muted-foreground"
                              >
                                 More
                              </CommandItem>
                           </>
                        )}
                     </CommandGroup>
                     {showGuests && guests.length > 0 && (
                        <CommandGroup heading="Guests (view only)">
                           {guests.map((user) => (
                              <CommandItem
                                 key={user.id}
                                 value={user.id}
                                 onSelect={() => handleAssigneeChange(user.id)}
                                 className="flex items-center justify-between"
                              >
                                 <div className="flex items-center gap-2">
                                    <Avatar className="size-5">
                                       <AvatarImage src={user.avatarUrl} alt={user.name} />
                                       <AvatarFallback>{user.name.charAt(0)}</AvatarFallback>
                                    </Avatar>
                                    {user.name}
                                 </div>
                                 {value === user.id && <CheckIcon size={16} className="ml-auto" />}
                                 <span className="text-muted-foreground text-xs">
                                    {filterByAssignee(user.id).length}
                                 </span>
                              </CommandItem>
                           ))}
                        </CommandGroup>
                     )}
                  </CommandList>
               </Command>
            </PopoverContent>
         </Popover>
      </div>
   );
}

'use client';

import { Button } from '@/components/ui/button';
import {
   Command,
   CommandEmpty,
   CommandGroup,
   CommandInput,
   CommandItem,
   CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useIssuesStore } from '@/store/issues-store';
import { status as allStatus, Status } from '@/lib/status-presentations';
import { CheckIcon } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

interface StatusSelectorProps {
   status: Status;
   /** Shows the name next to the icon, inside the same button. VI: Hiện tên cạnh icon, trong cùng một nút. */
   showName?: boolean;
   issueId: string;
}

const presentationIdFor = (candidate: Status) =>
   allStatus.find((item) => item.name.toLowerCase() === candidate.name.toLowerCase())?.id ?? '';

export function StatusSelector({ status, issueId, showName = false }: StatusSelectorProps) {
   const id = useId();
   const [open, setOpen] = useState<boolean>(false);
   const [value, setValue] = useState<string>(presentationIdFor(status));

   const { updateIssueStatus } = useIssuesStore();

   useEffect(() => {
      setValue(presentationIdFor(status));
   }, [status]);

   const handleStatusChange = async (statusId: string) => {
      if (issueId) {
         const newStatus = allStatus.find((s) => s.id === statusId);
         if (newStatus) {
            const updated = await updateIssueStatus(issueId, newStatus);
            if (updated) {
               setValue(statusId);
               setOpen(false);
            }
         }
      }
   };

   return (
      <div className="*:not-first:mt-2">
         <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
               <Button
                  aria-label={`Status: ${status.name}`}
                  id={id}
                  className={
                     showName
                        ? 'h-7 justify-start gap-2.5 px-1.5 font-normal'
                        : 'size-7 flex items-center justify-center'
                  }
                  size={showName ? 'sm' : 'icon'}
                  variant="ghost"
                  role="combobox"
                  aria-expanded={open}
               >
                  <status.icon />
                  {showName && status.name}
               </Button>
            </PopoverTrigger>
            <PopoverContent
               className="border-input w-full min-w-[var(--radix-popper-anchor-width)] p-0"
               align="start"
            >
               <Command>
                  <CommandInput placeholder="Set status..." />
                  <CommandList>
                     <CommandEmpty>No status found.</CommandEmpty>
                     <CommandGroup>
                        {allStatus.map((item) => (
                           <CommandItem
                              key={item.id}
                              value={item.id}
                              onSelect={() => void handleStatusChange(item.id)}
                              className="flex items-center justify-between"
                           >
                              <div className="flex items-center gap-2">
                                 <item.icon />
                                 {item.name}
                              </div>
                              {value === item.id && <CheckIcon size={16} className="ml-auto" />}
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  </CommandList>
               </Command>
            </PopoverContent>
         </Popover>
      </div>
   );
}

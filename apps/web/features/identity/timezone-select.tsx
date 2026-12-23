'use client';

import { useMemo, useState } from 'react';
import { CheckIcon, ChevronDown } from 'lucide-react';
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
import { resolvedTimezone } from '@/features/shared/account-time';
import { useMessages } from '@/features/shared/use-messages';
import { preferenceMessages } from './preference-messages';
import {
   canonicalTimezone,
   matchesTimezone,
   timezoneOffset,
   timezoneOption,
   timezoneOptions,
} from './timezone-options';

const BROWSER = 'browser';

/**
 * Searchable time zone list; `null` follows the browser. A choice is reported at once.
 * VI: Danh sách múi giờ có tìm kiếm; `null` là theo trình duyệt. Chọn là báo ngay.
 */
export function TimezoneSelect({
   value,
   onChange,
   width,
}: {
   value: string | null;
   onChange: (zone: string | null) => void;
   width: number;
}) {
   const tx = useMessages(preferenceMessages);
   const [open, setOpen] = useState(false);
   const [query, setQuery] = useState('');
   const options = useMemo(() => (open ? timezoneOptions(value) : []), [open, value]);
   const current = value === null ? null : timezoneOption(canonicalTimezone(value));
   const browserOffset = timezoneOffset(resolvedTimezone(null));
   const label = current
      ? `${current.city} (${current.offset})`
      : `${tx('Browser')} (${browserOffset})`;
   const shown = options.filter((option) => matchesTimezone(option, query));
   const pick = (zone: string | null) => {
      onChange(zone);
      setOpen(false);
   };
   return (
      <Popover
         open={open}
         onOpenChange={(next) => {
            setOpen(next);
            setQuery('');
         }}
      >
         <PopoverTrigger asChild>
            <Button
               variant="outline"
               size="sm"
               role="combobox"
               aria-expanded={open}
               aria-label={`${tx('Account timezone')}: ${label}`}
               title={label}
               className="h-7 shrink-0 justify-between font-normal"
               style={{ width }}
            >
               <span className="truncate">{label}</span>
               <ChevronDown className="opacity-50" aria-hidden />
            </Button>
         </PopoverTrigger>
         <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-0" align="end">
            <Command shouldFilter={false} label={tx('Account timezone')}>
               <CommandInput
                  placeholder={tx('Search a city or GMT offset…')}
                  value={query}
                  onValueChange={setQuery}
               />
               <CommandList>
                  <CommandEmpty>{tx('No matching time zone.')}</CommandEmpty>
                  <CommandGroup>
                     {!query.trim() && (
                        <CommandItem value={BROWSER} onSelect={() => pick(null)}>
                           <span className="min-w-0 flex-1 truncate">
                              {tx('Browser time zone')}
                           </span>
                           <span className="shrink-0 text-xs text-muted-foreground">
                              {browserOffset}
                           </span>
                           {!current && <CheckIcon aria-hidden />}
                        </CommandItem>
                     )}
                     {shown.map((option) => (
                        <CommandItem
                           key={option.zone}
                           value={option.zone}
                           onSelect={() => pick(option.zone)}
                        >
                           <span className="min-w-0 flex-1">
                              <span className="block truncate">{option.city}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                 {option.zone}
                              </span>
                           </span>
                           <span className="shrink-0 text-xs text-muted-foreground">
                              {option.offset}
                           </span>
                           {current?.zone === option.zone && <CheckIcon aria-hidden />}
                        </CommandItem>
                     ))}
                  </CommandGroup>
               </CommandList>
            </Command>
         </PopoverContent>
      </Popover>
   );
}

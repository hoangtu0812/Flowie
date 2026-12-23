'use client';

import { useDayFormatter } from '@/features/shared/account-time';
import * as React from 'react';
import { format, parseISO } from 'date-fns';
import { Calendar as CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface DatePickerProps {
   date: string | undefined;
   onDateChange: (day: string | null) => void;
}

export function DatePicker({ date, onDateChange }: DatePickerProps) {
   const formatDay = useDayFormatter();
   const selectedDate = date ? parseISO(date.slice(0, 10)) : undefined;
   const [open, setOpen] = React.useState<boolean>(false);

   const handleDateSelect = (date: Date | undefined) => {
      // Send the day itself: an instant at local midnight is still the previous day in UTC.
      // VI: Gửi đúng ngày lịch: 0 giờ địa phương đổi sang UTC vẫn là ngày hôm trước.
      onDateChange(date ? format(date, 'yyyy-MM-dd') : null);
      setOpen(false);
   };

   return (
      <Popover open={open} onOpenChange={setOpen}>
         <PopoverTrigger asChild>
            <Button
               variant="ghost"
               className="h-7 px-2 justify-start text-left font-normal"
               size="sm"
            >
               <CalendarIcon className="h-4 w-4 md:mr-0.5" />
               {selectedDate ? (
                  <span className="text-xs hidden xl:inline mt-[1px]">{formatDay(date)}</span>
               ) : (
                  <span className="text-xs text-muted-foreground hidden xl:inline mt-[1px]">
                     No date
                  </span>
               )}
            </Button>
         </PopoverTrigger>
         <PopoverContent className="w-auto p-0" align="start">
            <Calendar
               mode="single"
               selected={selectedDate}
               onSelect={handleDateSelect}
               initialFocus
            />
         </PopoverContent>
      </Popover>
   );
}

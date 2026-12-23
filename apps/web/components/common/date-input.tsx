'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { format, parseISO } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAccountTime } from '@/features/shared/account-time';
import { formatDay, parseDay } from '@/features/shared/date-format';
import { useMessages } from '@/features/shared/use-messages';
import { cn } from '@/lib/utils';

const messages = {
   'Dates look like {example}.': 'Ngày viết dạng {example}.',
   'Choose a day from {min} to {max}.': 'Chọn ngày từ {min} đến {max}.',
   'any day': 'bất kỳ',
} as const;

/**
 * Date field for the whole web, in place of `<input type="date">` whose format follows the browser.
 * Shows and reads a day the way `formatDay` writes it; the value stays `YYYY-MM-DD` ('' when empty)
 * and is reported as soon as the typed day is complete, picked in the calendar, or cleared. Text
 * that is not a day goes back to the last value on blur and blocks the form until then. The
 * calendar opens from its icon or with the down arrow.
 * VI: Ô ngày dùng chung cho cả web, thay `<input type="date">` có định dạng theo trình duyệt. Hiện
 * VI: và đọc ngày theo đúng cách `formatDay` viết; giá trị vẫn là `YYYY-MM-DD` ('' khi trống), báo ra
 * VI: ngay khi gõ đủ ngày, chọn trong lịch hoặc xoá. Chữ không phải ngày thì quay về giá trị cũ khi
 * VI: rời ô, và chặn form cho tới lúc đó. Lịch mở bằng biểu tượng hoặc phím mũi tên xuống.
 */
export function DateInput({
   value,
   onChange,
   min,
   max,
   compact = false,
   className,
   ...props
}: Omit<ComponentProps<'input'>, 'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max'> & {
   value: string;
   onChange: (day: string) => void;
   min?: string;
   max?: string;
   compact?: boolean;
}) {
   const { locale } = useAccountTime();
   const tx = useMessages(messages);
   const input = useRef<HTMLInputElement>(null);
   const [draft, setDraft] = useState<string>();
   const [open, setOpen] = useState(false);
   const text = draft ?? (value ? formatDay(value, locale) : '');
   const day = parseDay(text, locale);
   const problem = !text.trim()
      ? ''
      : !day
        ? tx('Dates look like {example}.', { example: formatDay('2026-12-23', locale) })
        : (min && day < min) || (max && day > max)
          ? tx('Choose a day from {min} to {max}.', {
               min: min ? formatDay(min, locale) : tx('any day'),
               max: max ? formatDay(max, locale) : tx('any day'),
            })
          : '';
   useEffect(() => input.current?.setCustomValidity(problem), [problem]);

   return (
      <span className={cn('relative flex h-9 w-full min-w-0', compact && 'h-8', className)}>
         <Input
            {...props}
            ref={input}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder={locale.startsWith('vi') ? 'dd/mm/yyyy' : 'mm/dd/yyyy'}
            value={text}
            aria-invalid={Boolean(problem) || undefined}
            className={cn(
               'h-full pr-8 text-foreground tabular-nums',
               compact && 'px-2 pr-7 text-xs md:text-xs'
            )}
            onChange={(event) => {
               const next = event.target.value;
               setDraft(next);
               const typed = parseDay(next, locale);
               if (typed && typed !== value) onChange(typed);
               if (!next.trim() && value) onChange('');
            }}
            onBlur={(event) => {
               setDraft(undefined);
               props.onBlur?.(event);
            }}
            onKeyDown={(event) => {
               props.onKeyDown?.(event);
               if (event.key !== 'ArrowDown') return;
               event.preventDefault();
               setOpen(true);
            }}
         />
         <Popover open={open} onOpenChange={setOpen}>
            {/* The field already carries the name and the keyboard shortcut, so screen readers skip
                this one. VI: Ô nhập đã có tên và phím tắt, nên trình đọc màn hình bỏ qua nút này. */}
            <PopoverTrigger
               type="button"
               tabIndex={-1}
               aria-hidden="true"
               disabled={props.disabled}
               data-testid="open-calendar"
               className={cn(
                  'absolute inset-y-0 right-0 flex w-8 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground disabled:opacity-50',
                  compact && 'w-7'
               )}
            >
               <CalendarDays className={compact ? 'size-3.5' : 'size-4'} />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-0">
               <Calendar
                  mode="single"
                  initialFocus
                  selected={value ? parseISO(value) : undefined}
                  defaultMonth={value ? parseISO(value) : undefined}
                  disabled={[
                     ...(min ? [{ before: parseISO(min) }] : []),
                     ...(max ? [{ after: parseISO(max) }] : []),
                  ]}
                  onDayClick={(picked, modifiers) => {
                     if (modifiers.disabled) return;
                     setDraft(undefined);
                     setOpen(false);
                     onChange(format(picked, 'yyyy-MM-dd'));
                  }}
               />
            </PopoverContent>
         </Popover>
      </span>
   );
}

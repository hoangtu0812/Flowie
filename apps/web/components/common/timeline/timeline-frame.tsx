'use client';

import { useAccountTime, useDayFormatter } from '@/features/shared/account-time';
import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { Check, ChevronDown } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
   BIWEEKLY_DATES,
   addDays,
   dateAtOffset,
   dayWidthOf,
   LIST_WIDTH,
   monthCells,
   monthWidthOf,
   offsetFor,
   offsetForTime,
   totalWidthOf,
   WEEKLY_DATES,
   ZOOM_LEVELS,
   type TimelineZoom,
} from './timeline-scale';

/** The part of the canvas on screen, and a way to bring another date into it. VI: Phần khung đang thấy, và cách đưa một ngày khác vào đó. */
export type TimelineView = { left: number; width: number; scrollTo: (offset: number) => void };

/** Day width from which every day gets its own number. VI: Độ rộng ngày từ đó mỗi ngày có số riêng. */
const EVERY_DAY_WIDTH = 22;
/** Height of the month and day scale. VI: Chiều cao thang tháng và ngày. */
const SCALE_HEIGHT = 46;

/** The days on screen, with where each one starts. Drawing only these keeps 13 years of canvas cheap. */
/** VI: Các ngày đang thấy và vị trí bắt đầu. Chỉ vẽ chúng để khung dài 13 năm vẫn nhẹ. */
function daysIn(from: number, width: number, monthWidth: number) {
   const days: { iso: string; left: number; weekday: number }[] = [];
   for (let iso = dateAtOffset(from, monthWidth); days.length < 500; iso = addDays(iso, 1)) {
      const left = offsetFor(iso, monthWidth);
      if (left > from + width) break;
      days.push({ iso, left, weekday: new Date(`${iso}T00:00:00Z`).getUTCDay() });
   }
   return days;
}

/**
 * Scrollable timeline canvas shared by the project and sub-issue timelines: a toolbar with Today
 * and the zoom menu, the month scale with day numbers, a grid of days with shaded weekends and a
 * line on every 1st, and the today line. Rows come from `children(monthWidth, view)` so every row is
 * placed on the current zoom and knows what is on screen; each row keeps its own sticky label
 * column, whose width the caller gives as `listWidth` (`listHeader` names its two sides). It opens
 * scrolled to `focusIso` (default today) without animation. `className` sizes the frame (the project
 * tab fills its page, the sub-issue section uses a bounded height).
 * VI: Khung timeline cuộn được, dùng chung cho timeline project và sub-issue: thanh công cụ có
 * VI: Today và menu zoom, thang tháng có số ngày, lưới ngày tô cuối tuần và vạch ở mỗi ngày 1, và
 * VI: vạch hôm nay. Các hàng lấy từ `children(monthWidth, view)` để đặt theo mức zoom hiện tại và
 * VI: biết phần nào đang thấy; mỗi hàng tự giữ cột nhãn sticky, độ rộng do nơi gọi đưa qua
 * VI: `listWidth` (`listHeader` đặt tên hai phía). Khi mở, khung cuộn tới `focusIso` (mặc định hôm
 * VI: nay) không hiệu ứng. `className` đặt kích thước khung (tab project chiếm cả trang, khu
 * VI: sub-issue có chiều cao giới hạn).
 */
export function TimelineFrame({
   children,
   defaultZoom = 'week',
   focusIso,
   toolbarStart,
   className,
   onViewChange,
   listWidth = LIST_WIDTH,
   listHeader,
}: {
   children: (monthWidth: number, view: TimelineView) => ReactNode;
   listWidth?: number;
   /** Heading of the label column, drawn left of the month scale. VI: Tiêu đề cột nhãn, nằm bên trái thang tháng. */
   listHeader?: ReactNode;
   defaultZoom?: TimelineZoom;
   focusIso?: string;
   toolbarStart?: ReactNode;
   className?: string;
   /** Zoom and the date at the view's anchor, after a zoom change or a scroll.
    * VI: Mức zoom và ngày tại điểm neo của khung nhìn, sau khi đổi zoom hoặc cuộn. */
   onViewChange?: (view: { zoom: TimelineZoom; focusIso: string }) => void;
}) {
   const [zoom, setZoom] = useState<TimelineZoom>(defaultZoom);
   const [todayIso, setTodayIso] = useState<string | null>(null);
   const formatDay = useDayFormatter();
   const { locale } = useAccountTime();
   const months = useMemo(() => monthCells(locale), [locale]);
   const scrollRef = useRef<HTMLDivElement>(null);
   const [box, setBox] = useState({ left: 0, width: 1600 });
   const frame = useRef(0);
   const measure = useCallback(() => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
         const element = scrollRef.current;
         if (element) setBox({ left: element.scrollLeft, width: element.clientWidth });
      });
   }, []);
   useEffect(() => {
      const element = scrollRef.current;
      if (!element) return;
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      return () => observer.disconnect();
   }, [measure]);

   const monthWidth = monthWidthOf(zoom);
   const totalWidth = totalWidthOf(monthWidth);
   const scaleDates = zoom === 'year' ? BIWEEKLY_DATES : WEEKLY_DATES;
   const todayOffset = todayIso ? offsetFor(todayIso, monthWidth) : null;
   const todayLabel = todayIso ? formatDay(todayIso, true).toUpperCase() : null;

   // The anchor sits in the chart, right of the list column, which would otherwise cover it. The
   // width is read through a ref so a resize does not reposition the view.
   // VI: Điểm neo nằm trong phần biểu đồ, bên phải cột danh sách, nếu không sẽ bị cột che. Độ rộng
   // VI: đọc qua ref để việc đổi độ rộng không làm khung nhảy vị trí.
   const listRef = useRef(listWidth);
   useEffect(() => {
      listRef.current = listWidth;
   }, [listWidth]);
   const anchorOf = (element: HTMLElement) =>
      listRef.current + Math.max((element.clientWidth - listRef.current) / 4, 80);
   const reportView = (nextZoom: TimelineZoom) => {
      const element = scrollRef.current;
      if (!element || !onViewChange) return;
      onViewChange({
         zoom: nextZoom,
         focusIso: dateAtOffset(element.scrollLeft + anchorOf(element), monthWidthOf(nextZoom)),
      });
   };

   // Keep the date at the anchor in place: the canvas width changes with the zoom, so the same
   // scroll position would be another date.
   // VI: Giữ nguyên ngày tại điểm neo: độ rộng khung đổi theo zoom nên cùng vị trí cuộn sẽ là
   // VI: ngày khác.
   const changeZoom = (next: TimelineZoom) => {
      const element = scrollRef.current;
      const anchor = element ? anchorOf(element) : 0;
      const position = element ? (element.scrollLeft + anchor) / totalWidth : 0;
      flushSync(() => setZoom(next));
      if (element) element.scrollLeft = position * totalWidthOf(monthWidthOf(next)) - anchor;
      reportView(next);
   };

   const scrollToOffset = useCallback((offset: number, smooth = true) => {
      const element = scrollRef.current;
      if (!element) return;
      const anchor = anchorOf(element);
      element.scrollTo({
         left: Math.max(0, offset - anchor),
         behavior: smooth ? 'smooth' : 'auto',
      });
   }, []);

   useEffect(() => {
      const iso = new Date().toISOString().slice(0, 10);
      setTodayIso(iso);
      // Open where the work is rather than in 2020, without an animation.
      // VI: Mở ở nơi có công việc thay vì năm 2020, không hiệu ứng.
      scrollToOffset(offsetFor(focusIso ?? iso, monthWidthOf(defaultZoom)), false);
      // Only the first render positions the view; later data changes keep the user's scroll.
      // VI: Chỉ lần render đầu đặt vị trí; dữ liệu đổi sau đó giữ nguyên vị trí người dùng cuộn.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [scrollToOffset]);

   const dayWidth = dayWidthOf(monthWidth);
   const days = daysIn(box.left, box.width, monthWidth);
   const everyDay = dayWidth >= EVERY_DAY_WIDTH;
   // Month columns follow the dates, so a month line is exactly on the 1st.
   // VI: Cột tháng theo đúng ngày, nên vạch tháng nằm đúng ngày 1.
   const widthOfMonth = (key: string) => {
      const next = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 1));
      return offsetForTime(next.getTime(), monthWidth) - offsetFor(`${key}-01`, monthWidth);
   };

   return (
      <div className={cn('w-full flex flex-col overflow-hidden', className)}>
         <div className="flex items-center justify-end gap-2 px-6 h-10 border-b shrink-0">
            {toolbarStart}
            <Button
               size="xs"
               variant="ghost"
               onClick={() => todayOffset !== null && scrollToOffset(todayOffset)}
            >
               Today
            </Button>
            <DropdownMenu>
               <DropdownMenuTrigger asChild>
                  <Button size="xs" variant="outline" className="gap-1">
                     {ZOOM_LEVELS.find((level) => level.id === zoom)?.label}
                     <ChevronDown className="size-3.5" />
                  </Button>
               </DropdownMenuTrigger>
               <DropdownMenuContent align="end">
                  {ZOOM_LEVELS.map((level) => (
                     <DropdownMenuItem key={level.id} onClick={() => changeZoom(level.id)}>
                        {level.label}
                        {level.id === zoom && <Check className="ml-auto size-4" />}
                     </DropdownMenuItem>
                  ))}
               </DropdownMenuContent>
            </DropdownMenu>
         </div>

         <div
            ref={scrollRef}
            onScroll={() => {
               measure();
               reportView(zoom);
            }}
            className="w-full flex-1 min-h-0 overflow-auto"
         >
            <div style={{ width: totalWidth }} className="relative min-h-full">
               <div className="sticky top-0 z-30 border-b bg-container select-none">
                  {/* As wide as its column: a sticky box filling the canvas has nowhere to stick.
                   * VI: Rộng đúng bằng cột: hộp sticky phủ cả khung thì không có chỗ để dính. */}
                  <div className="sticky left-0 z-20 h-0 w-max">
                     <div
                        className="flex items-end justify-between border-r border-border bg-container pl-4 pr-3 pb-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground"
                        style={{ width: listWidth, height: SCALE_HEIGHT }}
                     >
                        {listHeader}
                     </div>
                  </div>
                  <div className="relative flex h-6">
                     {months.map((month) => (
                        <div
                           key={month.key}
                           style={{ width: widthOfMonth(month.key) }}
                           className="shrink-0 border-l border-border pt-1 font-mono text-[11px] font-medium uppercase tracking-wider text-foreground whitespace-nowrap"
                        >
                           <span className="sticky inline-block px-2" style={{ left: listWidth }}>
                              {month.label}
                           </span>
                        </div>
                     ))}
                  </div>
                  <div className="relative h-[22px]">
                     {(everyDay
                        ? days
                        : scaleDates.map((date) => ({
                             iso: String(date.time),
                             left: offsetForTime(date.time, monthWidth),
                             weekday: 1,
                          }))
                     ).map((day) => (
                        <span
                           key={day.iso}
                           className={cn(
                              'absolute top-0.5 font-mono text-[10px] tabular-nums whitespace-nowrap',
                              everyDay && 'text-center',
                              day.weekday === 1
                                 ? 'font-semibold text-foreground'
                                 : 'text-muted-foreground',
                              (day.weekday === 0 || day.weekday === 6) && 'opacity-50'
                           )}
                           style={{ left: day.left, width: everyDay ? dayWidth : undefined }}
                        >
                           {everyDay
                              ? Number(day.iso.slice(8, 10))
                              : new Date(Number(day.iso)).getUTCDate()}
                        </span>
                     ))}
                     {todayOffset !== null && (
                        <span
                           className="absolute top-0 z-10 rounded-sm bg-primary px-1 py-px font-mono text-[10px] font-semibold uppercase whitespace-nowrap text-primary-foreground pointer-events-none"
                           style={{
                              left: todayOffset,
                              width: everyDay ? dayWidth : undefined,
                              textAlign: 'center',
                           }}
                           title={todayLabel ?? undefined}
                        >
                           {everyDay ? Number(todayIso?.slice(8, 10)) : todayLabel}
                        </span>
                     )}
                  </div>
               </div>

               {/* Grid: weekends shaded, a line per week, a stronger one per month.
                * VI: Lưới: tô cuối tuần, vạch mỗi tuần, vạch đậm hơn mỗi tháng. */}
               <div
                  className="absolute inset-x-0 bottom-0 pointer-events-none"
                  style={{ top: SCALE_HEIGHT }}
               >
                  {days.map((day) => (
                     <span
                        key={day.iso}
                        className={cn(
                           'absolute inset-y-0 border-l',
                           day.iso.endsWith('-01')
                              ? 'border-muted-foreground/40'
                              : day.weekday === 1
                                ? 'border-border'
                                : everyDay
                                  ? 'border-border/35'
                                  : 'border-transparent',
                           (day.weekday === 0 || day.weekday === 6) && 'bg-muted/70'
                        )}
                        style={{ left: day.left, width: dayWidth }}
                     />
                  ))}
               </div>

               {todayOffset !== null && (
                  <div
                     className="absolute bottom-0 w-px bg-primary z-[4] pointer-events-none"
                     style={{ left: todayOffset, top: SCALE_HEIGHT }}
                  />
               )}

               <div className="relative z-[5] pb-8">
                  {children(monthWidth, {
                     ...box,
                     scrollTo: (offset) => scrollToOffset(offset),
                  })}
               </div>
            </div>
         </div>
      </div>
   );
}

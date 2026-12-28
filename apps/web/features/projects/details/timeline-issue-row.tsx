'use client';

import {
   TimelineIssueBar,
   type BarSchedule,
} from '@/components/common/timeline/timeline-issue-bar';
import type { TimelineView } from '@/components/common/timeline/timeline-frame';
import { barGeometry } from '@/components/common/timeline/timeline-scale';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { DayFormatter } from '@/features/shared/account-time';
import { issueSpan } from '@/lib/issue-span';
import { cn } from '@/lib/utils';
import { ChevronRight } from 'lucide-react';
import type { PointerEvent } from 'react';
import type { ProjectDetailUiIssue } from './project-detail-ui-adapter';
import { isUndated } from './timeline-schedule';

/** Under this column width the assignee and the date give their room to the title. VI: Cột hẹp hơn mức này thì người làm và ngày nhường chỗ cho tiêu đề. */
const COMPACT_LIST = 300;
const CHIP =
   'absolute top-1.5 z-10 flex h-5 items-center gap-1 rounded-sm border bg-container px-1.5 font-mono text-[10px] tabular-nums whitespace-nowrap hover:bg-accent';

export type TimelineRowProps = {
   issue: ProjectDetailUiIssue;
   depth: number;
   monthWidth: number;
   view: TimelineView;
   listWidth: number;
   /** Starts a drag of the column edge. VI: Bắt đầu kéo mép cột. */
   onResize: (event: PointerEvent) => void;
   formatDay: DayFormatter;
   /** Whole days past the due date; 0 when not overdue. VI: Số ngày quá hạn; 0 nếu chưa quá hạn. */
   overdueDays: number;
   subIssues: { done: number; total: number; expanded: boolean; toggle: () => void };
   schedule?: BarSchedule;
   /** The dot to drag onto the issue that waits for this one. VI: Chấm để kéo sang issue phải chờ issue này. */
   canLink: boolean;
   onOpen: () => void;
};

/**
 * One issue of the project Timeline: its label column (identifier, title, sub-issue count, assignee,
 * end date or days overdue) and its bar. When the bar is off screen a chip at that edge names its
 * dates and scrolls to it; an issue without any date has a "No dates" chip instead of a bar.
 * VI: Một issue trên Timeline dự án: cột nhãn (mã, tiêu đề, số sub-issue, người làm, ngày kết thúc
 * VI: hoặc số ngày quá hạn) và thanh của nó. Khi thanh nằm ngoài khung, một chip ở mép đó ghi ngày
 * VI: và bấm để cuộn tới; issue chưa có ngày nào có chip "No dates" thay cho thanh.
 */
export function TimelineIssueRow({
   issue,
   depth,
   monthWidth,
   view,
   listWidth,
   onResize,
   formatDay,
   overdueDays,
   subIssues,
   schedule,
   canLink,
   onOpen,
}: TimelineRowProps) {
   const { start, end } = issueSpan(issue);
   const { left, width } = barGeometry(start, end, monthWidth);
   const undated = isUndated(issue);
   const visibleFrom = view.left + listWidth;
   const visibleTo = view.left + view.width;
   const before = !undated && left + width < visibleFrom;
   const after = !undated && left > visibleTo;
   const startLabel = formatDay(start, true);
   const range = end && end !== start ? `${startLabel} – ${formatDay(end, true)}` : startLabel;
   const compact = listWidth < COMPACT_LIST;

   return (
      <div
         data-row-id={issue.id}
         className="group/row relative h-8 flex items-center border-b border-border/30 hover:bg-accent/50"
      >
         {undated ? (
            <button
               type="button"
               onClick={onOpen}
               aria-label={`${issue.identifier} · ${issue.title} — no dates`}
               className={cn(CHIP, 'border-dashed text-muted-foreground')}
               style={{ left: visibleFrom + 8 }}
            >
               No dates
            </button>
         ) : (
            <TimelineIssueBar
               left={left}
               width={width}
               color={issue.status.color}
               dashed={!end}
               late={overdueDays > 0}
               progress={subIssues.total ? subIssues.done / subIssues.total : undefined}
               inset={Math.max(0, visibleFrom - left)}
               title={issue.title}
               label={`${issue.identifier} · ${issue.title} — ${range}`}
               onClick={onOpen}
               schedule={schedule}
            />
         )}
         {canLink && !undated && !before && !after && (
            <span
               data-link-from={issue.id}
               title="Drag to the issue that waits for this one"
               className="absolute top-[11px] z-[15] size-2.5 cursor-crosshair touch-none rounded-full border-2 border-primary bg-container opacity-0 group-hover/row:opacity-100"
               style={{ left: left + width + 2 }}
            />
         )}
         {(before || after) && (
            <button
               type="button"
               onClick={() => view.scrollTo(left)}
               aria-label={`Scroll to ${issue.identifier}, ${range}`}
               className={cn(
                  CHIP,
                  overdueDays ? 'border-destructive text-destructive' : 'text-muted-foreground'
               )}
               style={
                  before
                     ? { left: visibleFrom + 8 }
                     : { left: visibleTo - 10, transform: 'translateX(-100%)' }
               }
            >
               {before ? `← ${range}` : `${range} →`}
            </button>
         )}
         <div
            className="sticky left-0 z-20 flex items-center gap-1.5 shrink-0 pr-3 h-8 bg-container text-xs border-r border-border group-hover/row:bg-accent"
            style={{ paddingLeft: 12 + depth * 18, width: listWidth }}
         >
            {subIssues.total > 0 ? (
               <button
                  type="button"
                  aria-label={
                     subIssues.expanded
                        ? `Hide sub-issues of ${issue.title}`
                        : `Show sub-issues of ${issue.title}`
                  }
                  aria-expanded={subIssues.expanded}
                  onClick={subIssues.toggle}
                  className="text-muted-foreground hover:text-foreground"
               >
                  <ChevronRight
                     className={cn(
                        'size-3.5 transition-transform',
                        subIssues.expanded && 'rotate-90'
                     )}
                  />
               </button>
            ) : (
               <span className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <issue.priority.icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span
               data-slot="issue-id"
               className="min-w-[52px] shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground"
            >
               {issue.identifier}
            </span>
            {/* The bar is the keyboard way in; the title only adds a larger click target.
             * VI: Bàn phím đi vào qua thanh; tiêu đề chỉ thêm vùng bấm rộng hơn. */}
            <button
               type="button"
               tabIndex={-1}
               onClick={onOpen}
               title={issue.title}
               className="truncate flex-1 text-left text-foreground"
            >
               {issue.title}
            </button>
            {subIssues.total > 0 && (
               <span className="shrink-0 rounded-sm bg-muted px-1 font-mono text-[10px] tabular-nums text-muted-foreground">
                  {subIssues.done}/{subIssues.total}
               </span>
            )}
            {!compact && (
               <>
                  {issue.assignee ? (
                     <Avatar className="size-4 shrink-0">
                        <AvatarImage src={issue.assignee.avatarUrl} alt={issue.assignee.name} />
                        <AvatarFallback className="text-[9px]">
                           {issue.assignee.name[0]}
                        </AvatarFallback>
                     </Avatar>
                  ) : (
                     <span className="size-4 shrink-0" />
                  )}
                  <span
                     className={cn(
                        'w-14 shrink-0 text-right font-mono text-[11px] tabular-nums whitespace-nowrap',
                        overdueDays ? 'font-semibold text-destructive' : 'text-muted-foreground'
                     )}
                     title={overdueDays ? `${overdueDays} days overdue` : undefined}
                  >
                     {overdueDays ? `+${overdueDays}d` : end ? formatDay(end, true) : '—'}
                  </span>
               </>
            )}
            <span
               aria-hidden="true"
               onPointerDown={onResize}
               className="absolute inset-y-0 -right-1 w-2 cursor-col-resize hover:bg-primary/40"
            />
         </div>
      </div>
   );
}

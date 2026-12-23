'use client';

import { useDayFormatter, type DayFormatter } from '@/features/shared/account-time';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
   barGeometry,
   dayWidthOf,
   offsetFor,
   ZOOM_LEVELS,
} from '@/components/common/timeline/timeline-scale';
import { parseAsArrayOf, parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { TimelineFrame } from '@/components/common/timeline/timeline-frame';
import { rescheduleIssue, useCanEditIssues } from '@/components/common/timeline/reschedule';
import {
   byManualOrder,
   sortSubIssues,
   type SubIssueSort,
} from '@/features/manual-order/sub-issue-sort';
import { cn } from '@/lib/utils';
import { issueSpan } from '@/lib/issue-span';
import { issueTree } from '@/lib/issue-tree';
import { TimelineIssueBar } from '@/components/common/timeline/timeline-issue-bar';
import { IssuePeekPanel } from '@/features/issues/issue-peek-panel';
import { compareMilestones, NO_MILESTONE } from '@/features/issues/milestone-groups';
import { groupBySubProject } from '@/features/issues/sub-project-groups';
import type { ProjectDetailUiIssue } from './project-detail-ui-adapter';
import { Check, ChevronDown, ChevronRight, FolderTree, Milestone } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

type TimelineGrouping = 'status' | 'milestone' | 'subProject';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Timeline view state kept in the URL so a copied link opens the same view: zoom, grouping,
 * expanded parents and the date in view. Defaults are left out and invalid values ignored;
 * updates replace the history entry.
 * VI: Trạng thái xem Timeline giữ trên URL để link copy mở ra cùng chế độ xem: zoom, grouping,
 * issue cha đang mở rộng và ngày đang xem. Giá trị mặc định không ghi, giá trị sai bị bỏ qua;
 * cập nhật thay thế mục history.
 */
const timelineParams = {
   zoom: parseAsStringLiteral(ZOOM_LEVELS.map((level) => level.id)),
   group: parseAsStringLiteral(['status', 'milestone', 'subProject'] as const),
   open: parseAsArrayOf(parseAsString),
   from: parseAsString,
};

const GROUPINGS: { id: TimelineGrouping; label: string }[] = [
   { id: 'status', label: 'Status' },
   { id: 'milestone', label: 'Milestone' },
   { id: 'subProject', label: 'Sub project' },
];

type TimelineGroup = {
   id: string;
   name: string;
   color: string;
   issues: ProjectDetailUiIssue[];
   /** Set on milestone groups so a done milestone shows violet. VI: Có ở nhóm milestone để mốc đã xong hiện màu tím. */
   completed?: boolean;
   /** Sub project schedule, drawn as a bar under its group header. VI: Lịch sub project, vẽ thành thanh dưới tiêu đề nhóm. */
   startDate?: string | null;
   endDate?: string | null;
};

/** Bar of a dated sub project group; an end date alone draws a one-day bar. VI: Thanh của nhóm sub project có ngày; chỉ có ngày kết thúc thì vẽ thanh một ngày. */
function GroupScheduleRow({ group, monthWidth }: { group: TimelineGroup; monthWidth: number }) {
   const formatDay = useDayFormatter();
   const end = group.endDate?.slice(0, 10) ?? null;
   const start = group.startDate?.slice(0, 10) ?? end;
   if (!start) return null;
   const { left, width } = barGeometry(start, end, monthWidth);
   const range = [start, end]
      .filter((day, index, days): day is string => Boolean(day) && days.indexOf(day) === index)
      .map((day) => formatDay(day, true))
      .join(' – ');
   return (
      <div className="relative h-6 flex items-center">
         <div
            role="img"
            aria-label={`${group.name} schedule — ${range}`}
            title={`${group.name} — ${range}`}
            className={cn('absolute h-2 rounded-full opacity-80', !end && 'opacity-40')}
            style={{ left, width, backgroundColor: group.color }}
         />
         <div className="sticky left-0 z-10 flex items-center w-56 shrink-0 pl-9 pr-4 h-6 bg-container/95 backdrop-blur-sm text-[11px] text-muted-foreground border-r border-border/40">
            {range}
         </div>
      </div>
   );
}

function rangeLabel(issue: ProjectDetailUiIssue, formatDay: DayFormatter): string {
   const { start, end } = issueSpan(issue);
   const startLabel = formatDay(start, true);
   return end && end !== start ? `${startLabel} – ${formatDay(end, true)}` : startLabel;
}

/**
 * Children of one issue in the order its tree uses everywhere: saved manual order first (the
 * project payload is ordered by last update), then the branch root's saved sort rule. Status
 * sorting follows the team workflow (`position`, then name, like the options API), keyed by the
 * stored status because the presentation status is mapped by name.
 * VI: Con của một issue theo đúng thứ tự cây của nó ở mọi nơi: trước hết là thứ tự thủ công đã lưu
 * VI: (payload project được sắp theo lần cập nhật cuối), sau đó là quy tắc sort đã lưu của issue
 * VI: gốc nhánh. Sort theo trạng thái đi theo workflow của team (`position`, rồi tên, như API
 * VI: options), dùng trạng thái đã lưu vì trạng thái hiển thị được map theo tên.
 */
function orderedChildren(
   children: ProjectDetailUiIssue[],
   sort: SubIssueSort,
   statuses: { id: string }[]
): ProjectDetailUiIssue[] {
   const rows = byManualOrder(children).map((issue) => ({
      issue,
      id: issue.id,
      identifier: issue.identifier,
      status: { id: issue.workflowStatus?.id ?? issue.status.id },
   }));
   return sortSubIssues(rows, sort, statuses).map((row) => row.issue);
}

/**
 * Project "Timeline" tab: the project's issues on the same month scale the Projects timeline uses,
 * grouped by status, milestone or sub project (top-level issues only; an issue with several sub
 * projects shows in each of their groups), with sub-issues nested under their parent in the order
 * the parent's Sub-issues section shows (read only here: the order is changed in the parent issue).
 * Members who
 * may edit drag a bar to move it or its edges to change the start or end; the save sends the
 * version this screen read and the project reloads afterwards, also after a conflict.
 * VI: Tab "Timeline" của project: issue của project trên cùng thang tháng với timeline Projects,
 * VI: nhóm theo trạng thái, milestone hoặc sub project (chỉ issue cấp trên cùng; issue có nhiều sub
 * VI: project hiện ở mỗi nhóm của nó), sub-issue lồng dưới cha theo đúng thứ tự khu Sub-issues
 * VI: của cha (ở đây chỉ xem: đổi thứ tự trong issue cha). Thành viên có quyền sửa kéo thanh để dời hoặc kéo mép
 * VI: để đổi ngày bắt đầu/kết thúc; lần lưu gửi version màn hình đã đọc và project được tải lại
 * VI: sau đó, kể cả khi xung đột.
 */
export function ProjectIssuesTimeline({
   issues,
   milestones = [],
   onIssueChanged,
}: {
   issues: ProjectDetailUiIssue[];
   /** Project milestones; dated ones show as markers on a row above the issues.
    * VI: Milestone của dự án; mốc có ngày hiện thành điểm đánh dấu trên một hàng phía trên issue. */
   milestones?: {
      id: string;
      title: string;
      targetDate: string | null;
      completedAt: string | null;
   }[];
   /** Reloads the project after a save in the peek panel or a drag so bars move at once.
    * VI: Tải lại dự án sau khi lưu trong panel hoặc kéo thả để thanh timeline đổi ngay. */
   onIssueChanged?: () => void;
}) {
   const formatDay = useDayFormatter();
   const [query, setQuery] = useQueryStates(timelineParams, {
      history: 'replace',
      throttleMs: 300,
   });
   const [peekIssueId, setPeekIssueId] = useState<string | null>(null);
   const grouping: TimelineGrouping = query.group ?? 'status';
   const setGrouping = (next: TimelineGrouping) =>
      void setQuery({ group: next === 'status' ? null : next });
   const expandedParents = useMemo(() => new Set(query.open ?? []), [query.open]);
   const toggleParent = (id: string) => {
      const next = new Set(expandedParents);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      void setQuery({ open: next.size ? [...next] : null });
   };
   const [opened] = useState(() => ({
      zoom: query.zoom ?? 'week',
      focusIso:
         query.from && ISO_DATE.test(query.from) && !Number.isNaN(Date.parse(query.from))
            ? query.from
            : undefined,
      today: new Date().toISOString().slice(0, 10),
   }));
   const canEdit = useCanEditIssues();

   const tree = useMemo(() => issueTree(issues), [issues]);
   const childrenByParent = tree.children;
   const statuses = useMemo(
      () =>
         [
            ...new Map(
               issues.flatMap((issue) =>
                  issue.workflowStatus
                     ? [[issue.workflowStatus.id, issue.workflowStatus] as const]
                     : []
               )
            ).values(),
         ].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)),
      [issues]
   );

   const groups = useMemo((): TimelineGroup[] => {
      const roots = [...tree.roots].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      if (grouping === 'subProject') return groupBySubProject(roots);
      if (grouping === 'milestone') {
         // Milestones in date order, then "No milestone"; empty groups are left out like statuses.
         // VI: Milestone theo thứ tự ngày, rồi "No milestone"; nhóm rỗng bị bỏ như nhóm trạng thái.
         const byMilestone = new Map<string, TimelineGroup>(
            [...milestones].sort(compareMilestones).map((milestone) => [
               milestone.id,
               {
                  id: milestone.id,
                  name: milestone.title,
                  color: '',
                  issues: [],
                  completed: Boolean(milestone.completedAt),
               },
            ])
         );
         const none: TimelineGroup = {
            id: NO_MILESTONE,
            name: 'No milestone',
            color: '',
            issues: [],
         };
         for (const issue of roots) {
            (byMilestone.get(issue.milestoneId ?? '') ?? none).issues.push(issue);
         }
         return [...byMilestone.values(), none].filter((group) => group.issues.length > 0);
      }
      const byStatus = new Map<string, TimelineGroup>();
      for (const issue of roots) {
         const group = byStatus.get(issue.status.id) ?? {
            id: issue.status.id,
            name: issue.status.name,
            color: issue.status.color,
            issues: [],
         };
         group.issues.push(issue);
         byStatus.set(issue.status.id, group);
      }
      return [...byStatus.values()];
   }, [tree, grouping, milestones]);

   const datedMilestones = milestones.filter((milestone) => milestone.targetDate);

   if (issues.length === 0 && datedMilestones.length === 0) {
      return (
         <div className="h-full grid place-items-center text-sm text-muted-foreground">
            No issues to place on the timeline yet.
         </div>
      );
   }

   // Renders an issue row and, when opened, its sub-issues one level deeper; each level opens
   // and closes on its own and indents by depth, so A → B → C trees show every level. `sort` is
   // the branch root's saved rule, applied to every level like the root's Sub-issues section.
   // VI: Render hàng issue và, khi mở, các sub-issue ở cấp sâu hơn; mỗi cấp mở/đóng độc lập và
   // VI: thụt lề theo độ sâu, nên cây A → B → C hiển thị đủ mọi cấp. `sort` là quy tắc đã lưu của
   // VI: issue gốc nhánh, áp dụng cho mọi cấp giống khu Sub-issues của issue gốc.
   const renderBranch = (
      item: ProjectDetailUiIssue,
      depth: number,
      sort: SubIssueSort,
      monthWidth: number
   ): ReactNode => {
      const children = orderedChildren(childrenByParent.get(item.id) ?? [], sort, statuses);
      const expanded = expandedParents.has(item.id);
      const { start, end } = issueSpan(item);
      const { left, width } = barGeometry(start, end, monthWidth);
      return (
         <div key={item.id}>
            <div className="relative h-8 flex items-center">
               <TimelineIssueBar
                  left={left}
                  width={width}
                  color={item.status.color}
                  dashed={!end}
                  title={item.title}
                  label={`${item.identifier} · ${item.title} — ${rangeLabel(item, formatDay)}`}
                  onClick={() =>
                     setPeekIssueId((current) => (current === item.id ? null : item.id))
                  }
                  schedule={
                     canEdit
                        ? {
                             start,
                             end,
                             monthWidth,
                             dayWidth: dayWidthOf(monthWidth),
                             onChange: async (nextStart, nextEnd) => {
                                const result = await rescheduleIssue(item, nextStart, nextEnd);
                                if (result !== 'failed') onIssueChanged?.();
                                return result === 'saved';
                             },
                          }
                        : undefined
                  }
               />
               <div
                  className="sticky left-0 z-10 flex items-center gap-1.5 w-56 shrink-0 pr-4 h-8 bg-container/95 backdrop-blur-sm text-[11px] border-r border-border/40"
                  style={{ paddingLeft: 16 + depth * 20 }}
               >
                  {children.length > 0 ? (
                     <button
                        type="button"
                        aria-label={
                           expanded
                              ? `Hide sub-issues of ${item.title}`
                              : `Show sub-issues of ${item.title}`
                        }
                        aria-expanded={expanded}
                        onClick={() => toggleParent(item.id)}
                        className="text-muted-foreground hover:text-foreground"
                     >
                        <ChevronRight
                           className={cn('size-3.5 transition-transform', expanded && 'rotate-90')}
                        />
                     </button>
                  ) : (
                     <span className="size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <item.priority.icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="text-muted-foreground shrink-0">{item.identifier}</span>
                  <span className="truncate flex-1 text-muted-foreground">{item.title}</span>
                  {item.assignee && (
                     <Avatar className="size-4 shrink-0">
                        <AvatarImage src={item.assignee.avatarUrl} alt={item.assignee.name} />
                        <AvatarFallback>{item.assignee.name[0]}</AvatarFallback>
                     </Avatar>
                  )}
               </div>
            </div>
            {expanded && children.map((child) => renderBranch(child, depth + 1, sort, monthWidth))}
         </div>
      );
   };

   return (
      <>
         {peekIssueId !== null && (
            <IssuePeekPanel
               issueId={peekIssueId}
               onClose={() => setPeekIssueId(null)}
               onChanged={onIssueChanged}
            />
         )}
         <TimelineFrame
            className="h-full"
            defaultZoom={opened.zoom}
            focusIso={opened.focusIso}
            onViewChange={({ zoom, focusIso }) =>
               void setQuery({
                  zoom: zoom === 'week' ? null : zoom,
                  // The default view opens on today, so only another date is written.
                  // VI: Mặc định mở ở hôm nay, nên chỉ ghi khi là ngày khác.
                  from: focusIso === opened.today ? null : focusIso,
               })
            }
            toolbarStart={
               <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                     <Button size="xs" variant="outline" className="gap-1 mr-auto">
                        Group: {GROUPINGS.find((option) => option.id === grouping)?.label}
                        <ChevronDown className="size-3.5" />
                     </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                     {GROUPINGS.map((option) => (
                        <DropdownMenuItem key={option.id} onClick={() => setGrouping(option.id)}>
                           {option.label}
                           {option.id === grouping && <Check className="ml-auto size-4" />}
                        </DropdownMenuItem>
                     ))}
                  </DropdownMenuContent>
               </DropdownMenu>
            }
         >
            {(monthWidth) => [
               datedMilestones.length > 0 && (
                  <div
                     key="milestones"
                     className="relative h-8 flex items-center border-b border-border/50"
                  >
                     {datedMilestones.map((milestone) => {
                        const day = milestone.targetDate!.slice(0, 10);
                        const label = `${milestone.title} — ${formatDay(day, true)}`;
                        return (
                           <div
                              key={milestone.id}
                              className="absolute top-1/2 -translate-y-1/2 flex items-center gap-1 text-[11px] text-muted-foreground whitespace-nowrap"
                              // Centre the 14px icon, not the whole label, on the target day.
                              // VI: Canh giữa icon 14px, không phải cả nhãn, đúng ngày mục tiêu.
                              style={{ left: offsetFor(day, monthWidth) - 7 }}
                              title={label}
                              aria-label={label}
                           >
                              <Milestone
                                 className={cn(
                                    'size-3.5 shrink-0',
                                    milestone.completedAt ? 'text-violet-500' : 'text-foreground'
                                 )}
                              />
                              <span className="max-w-32 truncate">{milestone.title}</span>
                           </div>
                        );
                     })}
                     <div className="sticky left-0 z-10 flex items-center gap-1.5 w-56 shrink-0 pl-4 pr-4 h-8 bg-container/95 backdrop-blur-sm text-xs font-medium border-r border-border/40">
                        <Milestone className="size-3.5 text-muted-foreground" />
                        Milestones
                     </div>
                  </div>
               ),
               ...groups.map((group) => (
                  <div key={group.id} role="group" aria-label={group.name}>
                     <div className="sticky left-0 flex items-center gap-2 px-4 h-8 text-xs font-medium bg-container border-y border-border/50 w-screen max-w-full">
                        {grouping === 'milestone' ? (
                           <Milestone
                              className={cn(
                                 'size-3.5 shrink-0',
                                 group.completed ? 'text-violet-500' : 'text-muted-foreground'
                              )}
                           />
                        ) : grouping === 'subProject' ? (
                           <FolderTree
                              className="size-3.5 shrink-0"
                              style={{ color: group.color }}
                           />
                        ) : (
                           <span
                              className="size-2 rounded-full shrink-0"
                              style={{ backgroundColor: group.color }}
                           />
                        )}
                        {group.name}
                        <span className="text-xs text-muted-foreground">{group.issues.length}</span>
                     </div>
                     <div className="py-1">
                        {grouping === 'subProject' && (
                           <GroupScheduleRow group={group} monthWidth={monthWidth} />
                        )}
                        {group.issues.map((issue) =>
                           renderBranch(issue, 0, issue.subIssueSort ?? 'manual', monthWidth)
                        )}
                     </div>
                  </div>
               )),
            ]}
         </TimelineFrame>
      </>
   );
}

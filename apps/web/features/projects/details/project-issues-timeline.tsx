'use client';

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
import { TimelineFrame, type TimelineView } from '@/components/common/timeline/timeline-frame';
import { rescheduleIssue, useCanEditIssues } from '@/components/common/timeline/reschedule';
import {
   byManualOrder,
   sortSubIssues,
   type SubIssueSort,
} from '@/features/manual-order/sub-issue-sort';
import { isOverdue } from '@/features/issues/due-date';
import { useDayFormatter, useDueToday } from '@/features/shared/account-time';
import { cn } from '@/lib/utils';
import { issueSpan } from '@/lib/issue-span';
import { issueTree } from '@/lib/issue-tree';
import { IssuePeekPanel } from '@/features/issues/issue-peek-panel';
import { compareMilestones, NO_MILESTONE } from '@/features/issues/milestone-groups';
import { groupBySubProject } from '@/features/issues/sub-project-groups';
import type { ProjectDetailUiIssue } from './project-detail-ui-adapter';
import { DependencyLayer } from './timeline-dependencies';
import { linkIssues, rescheduleIssues, unlinkIssues } from './timeline-dependency-api';
import { TimelineIssueRow } from './timeline-issue-row';
import { isUndated, shiftsFor, type Link } from './timeline-schedule';
import { useListWidth } from './use-list-width';
import { Check, ChevronDown, FolderTree, Milestone } from 'lucide-react';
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
function GroupScheduleRow({
   group,
   monthWidth,
   listWidth,
}: {
   group: TimelineGroup;
   monthWidth: number;
   listWidth: number;
}) {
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
         <div
            className="sticky left-0 z-20 flex items-center shrink-0 pl-9 pr-4 h-6 bg-container font-mono text-[11px] tabular-nums text-muted-foreground border-r border-border"
            style={{ width: listWidth }}
         >
            {range}
         </div>
      </div>
   );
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
 * "Blocks" relations are drawn as arrows; the same members link and unlink them here, and the
 * "Shift N dependent" button moves blocked work after its blockers. Nothing moves by itself.
 * VI: Quan hệ "chặn" được vẽ thành mũi tên; cũng các thành viên đó nối và gỡ tại đây, và nút
 * VI: "Shift N dependent" dời việc bị chặn ra sau việc chặn nó. Không gì tự dời.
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
   const today = useDueToday();
   const { width: listWidth, separator } = useListWidth();
   const [hideUndated, setHideUndated] = useState(false);
   const [shifting, setShifting] = useState(false);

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
   const categoryOf = (item: ProjectDetailUiIssue) =>
      item.workflowStatus?.category?.toLowerCase() ?? item.status.category;
   const closed = (item: ProjectDetailUiIssue) =>
      ['completed', 'canceled'].includes(categoryOf(item));
   // Same rule as the "Overdue" filter: unfinished and past its due date.
   // VI: Cùng quy tắc với bộ lọc "Overdue": chưa xong và đã qua due date.
   const overdueDays = (item: ProjectDetailUiIssue) => {
      if (!isOverdue({ dueDate: item.dueDate, status: { category: categoryOf(item) } }, today))
         return 0;
      return Math.round((Date.parse(today) - Date.parse(item.dueDate!.slice(0, 10))) / 86_400_000);
   };
   const links: Link[] = useMemo(() => {
      const known = new Set(issues.map((issue) => issue.id));
      return issues.flatMap((issue) =>
         (issue.blockedBy ?? [])
            .filter((id) => known.has(id))
            .map((id) => ({ from: id, to: issue.id }))
      );
   }, [issues]);
   const shifts = shiftsFor(issues, links, closed);
   const overdueCount = issues.filter((issue) => overdueDays(issue) > 0).length;
   const undatedCount = issues.filter(isUndated).length;
   const changeLink = async (change: (link: Link) => Promise<boolean>, link: Link) => {
      if (await change(link)) onIssueChanged?.();
   };
   // Reloads after a refusal too: a version conflict means the screen is behind.
   // VI: Tải lại cả khi bị từ chối: lệch version nghĩa là màn hình đang cũ.
   const shiftDependents = async () => {
      setShifting(true);
      await rescheduleIssues(shifts);
      onIssueChanged?.();
      setShifting(false);
   };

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
      monthWidth: number,
      view: TimelineView
   ): ReactNode => {
      const children = orderedChildren(childrenByParent.get(item.id) ?? [], sort, statuses);
      // A parent without dates stays while hiding, so its dated sub-issues can still be opened.
      // VI: Cha chưa có ngày vẫn giữ khi ẩn, để còn mở được sub-issue đã có ngày.
      if (hideUndated && isUndated(item) && !children.length) return null;
      const expanded = expandedParents.has(item.id);
      const { start, end } = issueSpan(item);
      return (
         <div key={item.id}>
            <TimelineIssueRow
               issue={item}
               depth={depth}
               monthWidth={monthWidth}
               view={view}
               listWidth={listWidth}
               onResize={separator.onPointerDown}
               formatDay={formatDay}
               overdueDays={overdueDays(item)}
               subIssues={{
                  done: children.filter(closed).length,
                  total: children.length,
                  expanded,
                  toggle: () => toggleParent(item.id),
               }}
               canLink={canEdit}
               onOpen={() => setPeekIssueId((current) => (current === item.id ? null : item.id))}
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
            {expanded &&
               children.map((child) => renderBranch(child, depth + 1, sort, monthWidth, view))}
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
            listWidth={listWidth}
            listHeader={
               <>
                  <span>Issue</span>
                  <span>{listWidth < 300 ? '' : 'End'}</span>
                  <span
                     {...separator}
                     className="pointer-events-auto absolute inset-y-0 -right-1 w-2 cursor-col-resize hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none"
                  />
               </>
            }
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
               <div className="mr-auto flex min-w-0 items-center gap-2">
                  <DropdownMenu>
                     <DropdownMenuTrigger asChild>
                        <Button size="xs" variant="outline" className="gap-1">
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
                  {undatedCount > 0 && (
                     <Button
                        size="xs"
                        variant={hideUndated ? 'secondary' : 'ghost'}
                        aria-pressed={hideUndated}
                        onClick={() => setHideUndated((value) => !value)}
                     >
                        Hide undated · {undatedCount}
                     </Button>
                  )}
                  <span className="hidden truncate font-mono text-[11px] tabular-nums text-muted-foreground md:inline">
                     {issues.length} issues · {links.length} links
                     {overdueCount > 0 && (
                        <span className="text-destructive"> · {overdueCount} overdue</span>
                     )}
                  </span>
                  {canEdit && shifts.length > 0 && (
                     <Button
                        size="xs"
                        variant="destructive"
                        disabled={shifting}
                        onClick={() => void shiftDependents()}
                     >
                        Shift {shifts.length} dependent
                     </Button>
                  )}
               </div>
            }
         >
            {(monthWidth, view) => [
               <DependencyLayer
                  key="dependencies"
                  issues={issues}
                  links={links}
                  monthWidth={monthWidth}
                  revision={[
                     grouping,
                     query.open?.join(),
                     hideUndated,
                     datedMilestones.length,
                  ].join('|')}
                  onLink={canEdit ? (link) => void changeLink(linkIssues, link) : undefined}
                  onUnlink={canEdit ? (link) => void changeLink(unlinkIssues, link) : undefined}
               />,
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
                     <div
                        className="sticky left-0 z-20 flex items-center gap-1.5 shrink-0 pl-4 pr-4 h-8 bg-container text-xs font-medium border-r border-border"
                        style={{ width: listWidth }}
                     >
                        <Milestone className="size-3.5 text-muted-foreground" />
                        Milestones
                     </div>
                  </div>
               ),
               ...groups.map((group) => (
                  <div key={group.id} role="group" aria-label={group.name}>
                     <div
                        data-slot="timeline-group"
                        className="sticky left-0 z-[9] flex items-center gap-2 px-4 h-8 text-xs font-semibold bg-muted border-y border-border w-screen max-w-full"
                     >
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
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                           {group.issues.length}
                        </span>
                        {group.issues.some((item) => overdueDays(item) > 0) && (
                           <span className="font-mono text-[11px] text-destructive">
                              {group.issues.filter((item) => overdueDays(item) > 0).length} overdue
                           </span>
                        )}
                     </div>
                     <div>
                        {grouping === 'subProject' && (
                           <GroupScheduleRow
                              group={group}
                              monthWidth={monthWidth}
                              listWidth={listWidth}
                           />
                        )}
                        {group.issues.map((issue) =>
                           renderBranch(issue, 0, issue.subIssueSort ?? 'manual', monthWidth, view)
                        )}
                     </div>
                  </div>
               )),
            ]}
         </TimelineFrame>
      </>
   );
}

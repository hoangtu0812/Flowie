'use client';

import { IssuePagination } from '@/features/issues/issue-pagination';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { compareManual } from '@/features/manual-order/order';
import { Issue, sortIssuesByPriority } from '@/types/issues';
import { priorities } from '@/lib/priority-presentations';
import { Status } from '@/lib/status-presentations';
import { useDisplaySettingsStore, type GroupingKey } from '@/store/display-settings-store';
import { useFilterStore } from '@/store/filter-store';
import { useIssuesStore } from '@/store/issues-store';
import { Box, ChevronDown, FolderTree, Milestone, User, X } from 'lucide-react';
import { FC, useMemo, useState } from 'react';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { GroupIssues, IssueGroupDescriptor } from './group-issues';
import { CustomDragLayer } from './issue-grid';
import { IssuesListHeader } from './issues-list-header';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { issueListMinWidth, useIssueColumns } from './issue-columns';
import { groupBySubProject } from './sub-project-groups';
import { useDisplayUrl } from './use-display-url';
import { keepPlace, LIST_SCROLL, ListEnd } from './list-end';
import { compareMilestones, NO_MILESTONE } from './milestone-groups';
import { groupIds, subGroupKey } from './status-groups';

interface GroupedIssuesViewProps {
   /** Issues to display (after the filter bar has been applied). */
   issues: Issue[];
   /** Same scope of issues, before the filter bar — used for "hidden by filters" counts. */
   totalIssues: Issue[];
   /** Statuses to render when grouping by status (empty groups are skipped unless enabled). */
   statuses: Status[];
   isViewTypeGrid: boolean;
   /** Prevents the empty state from rendering while the scoped issue request is pending. */
   loading?: boolean;
   error?: string;
   onRetry?: () => unknown;
}

interface GroupEntry {
   group: IssueGroupDescriptor;
   issues: Issue[];
   /** Count of issues in this group before the filter bar. */
   total: number;
   /** Second-level groups of `issues` (List view with a sub-grouping), empty ones left out. */
   subGroups?: { group: IssueGroupDescriptor; issues: Issue[]; count: number }[];
}

const sortIssues = (issues: Issue[], ordering: string): Issue[] => {
   switch (ordering) {
      case 'manual':
         return [...issues].sort(compareManual);
      case 'created':
         return [...issues].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
         );
      case 'title':
         return [...issues].sort((a, b) => a.title.localeCompare(b.title));
      case 'priority':
      default:
         return sortIssuesByPriority(issues);
   }
};

const groupByKey = (issues: Issue[], keyOf: (issue: Issue) => string): Map<string, Issue[]> => {
   const map = new Map<string, Issue[]>();
   for (const issue of issues) {
      const key = keyOf(issue);
      map.set(key, [...(map.get(key) ?? []), issue]);
   }
   return map;
};

/** Footer shown when active filters hide issues — "n issues hidden by filters". */
function HiddenByFiltersFooter({ hiddenCount }: { hiddenCount: number }) {
   const { clearFilters } = useFilterStore();

   return (
      <div className="flex items-center justify-center gap-3 py-4 text-xs text-muted-foreground">
         <span>
            <span className="font-medium text-foreground">
               {hiddenCount} {hiddenCount === 1 ? 'issue' : 'issues'}
            </span>{' '}
            hidden by filters
         </span>
         <button
            type="button"
            onClick={clearFilters}
            className="flex items-center gap-1 hover:text-foreground transition-colors"
         >
            Clear filters
            <X className="size-3" />
         </button>
      </div>
   );
}

/** Board-only list of columns fully emptied by the active filters ("0 / n"). */
function HiddenColumns({ entries }: { entries: GroupEntry[] }) {
   const [open, setOpen] = useState(true);

   return (
      <div className="shrink-0 w-[280px] pt-1">
         <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
         >
            <ChevronDown className={cn('size-3.5 transition-transform', !open && '-rotate-90')} />
            Hidden columns
         </button>
         {open && (
            <div className="flex flex-col gap-1.5 mt-1">
               {entries.map((entry) => (
                  <div
                     key={entry.group.id}
                     className="flex items-center justify-between gap-2 rounded-md border bg-container px-3 h-9"
                  >
                     <div className="flex items-center gap-2 min-w-0">
                        {entry.group.icon}
                        <span className="text-sm truncate">{entry.group.name}</span>
                     </div>
                     <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {entry.total > 0 ? `0 / ${entry.total}` : '0'}
                     </span>
                  </div>
               ))}
            </div>
         )}
      </div>
   );
}

/**
 * Issues grouped according to the Display settings (grouping, ordering,
 * completed visibility, empty groups) — list rows or board columns.
 * Shared by the All/Active/Backlog views and the cycle views.
 *
 * When the filter bar hides issues, a "hidden by filters" footer appears
 * (end of the list / bottom of the board) and, on the board, columns fully
 * emptied by the filters collapse into a "Hidden columns" section.
 */
export const GroupedIssuesView: FC<GroupedIssuesViewProps> = ({
   issues,
   totalIssues,
   statuses,
   isViewTypeGrid,
   loading = false,
   error,
   onRetry,
}) => {
   const { grouping, subGrouping, ordering, columnSorts, completedIssues, showEmptyGroups } =
      useDisplaySettingsStore();
   const columns = useIssueColumns();
   useDisplayUrl();
   const { filters } = useFilterStore();
   const hasActiveFilters = filters.length > 0;
   const { unloaded, page, pageError, loadingMore, loadMore } = useIssuesStore();
   // A group whose issues are all on a later page still has to show, with its real count.
   // VI: Nhóm có mọi issue nằm ở trang sau vẫn phải hiện, kèm tổng thật.
   const hasIssues = (entry: GroupEntry) =>
      entry.issues.length > 0 || Boolean(unloaded[entry.group.id]);

   const groups = useMemo<GroupEntry[]>(() => {
      const hideDone = (list: Issue[]) =>
         completedIssues === 'none'
            ? list.filter(
                 (issue) =>
                    issue.status.category !== 'completed' && issue.status.category !== 'canceled'
              )
            : list;

      const visibleAll = hideDone(issues);
      const scopeAll = hideDone(totalIssues);
      // Biggest group first, by its real size, so the order holds while pages come in.
      // VI: Nhóm lớn nhất đứng đầu, theo số thật, để thứ tự giữ nguyên khi tải thêm trang.
      const biggest = (a: [string, Issue[]], b: [string, Issue[]]) =>
         b[1].length + (unloaded[b[0]] ?? 0) - a[1].length - (unloaded[a[0]] ?? 0);

      const buildGroups = (
         key: GroupingKey,
         visibleIssues: Issue[],
         scopeIssues: Issue[]
      ): { group: IssueGroupDescriptor; issues: Issue[]; total: number }[] => {
         switch (key) {
            case 'assignee': {
               const keyOf = (issue: Issue) => groupIds(issue, key)[0];
               const totals = groupByKey(scopeIssues, keyOf);
               const visible = groupByKey(visibleIssues, keyOf);
               return [...totals.entries()].sort(biggest).map(([key, totalGroup]) => {
                  const assignee = totalGroup[0].assignee;
                  return {
                     group: {
                        id: key,
                        name: assignee?.name ?? 'No assignee',
                        color: '#8f9299',
                        icon: assignee ? (
                           <Avatar className="size-4">
                              <AvatarImage src={assignee.avatarUrl} alt={assignee.name} />
                              <AvatarFallback>{assignee.name[0]}</AvatarFallback>
                           </Avatar>
                        ) : (
                           <User className="size-4 text-muted-foreground" />
                        ),
                     },
                     issues: visible.get(key) ?? [],
                     total: totalGroup.length,
                  };
               });
            }
            case 'priority': {
               return priorities.map((priority) => ({
                  group: {
                     id: priority.id,
                     name: priority.name,
                     color: '#8f9299',
                     icon: <priority.icon className="size-4 text-muted-foreground" />,
                  },
                  issues: visibleIssues.filter((issue) => issue.priority.id === priority.id),
                  total: scopeIssues.filter((issue) => issue.priority.id === priority.id).length,
               }));
            }
            case 'project': {
               const keyOf = (issue: Issue) => groupIds(issue, key)[0];
               const totals = groupByKey(scopeIssues, keyOf);
               const visible = groupByKey(visibleIssues, keyOf);
               return [...totals.entries()].sort(biggest).map(([key, totalGroup]) => {
                  const project = totalGroup[0].project;
                  const Icon = project?.icon ?? Box;
                  return {
                     group: {
                        id: key,
                        name: project?.name ?? 'No project',
                        color: '#8f9299',
                        icon: <Icon className="size-4 text-muted-foreground" />,
                     },
                     issues: visible.get(key) ?? [],
                     total: totalGroup.length,
                  };
               });
            }
            case 'subProject': {
               // Totals come from the unfiltered scope so a group emptied by the filter bar still
               // shows; an issue with several sub projects is counted in each of its groups.
               // VI: Tổng lấy từ phạm vi chưa lọc để nhóm bị bộ lọc làm rỗng vẫn hiện; issue có
               // VI: nhiều sub project được đếm ở mỗi nhóm của nó.
               const visible = new Map(
                  groupBySubProject(visibleIssues).map((group) => [group.id, group.issues])
               );
               return groupBySubProject(scopeIssues).map((group) => ({
                  group: {
                     id: group.id,
                     name: group.name,
                     color: group.color,
                     icon: <FolderTree className="size-4" style={{ color: group.color }} />,
                  },
                  issues: visible.get(group.id) ?? [],
                  total: group.issues.length,
               }));
            }
            case 'milestone': {
               // One milestone per issue, so groups never overlap; "No milestone" comes last.
               // VI: Mỗi issue một milestone nên các nhóm không trùng nhau; "No milestone" ở cuối.
               const keyOf = (issue: Issue) => issue.milestone?.id ?? NO_MILESTONE;
               const totals = groupByKey(scopeIssues, keyOf);
               const visible = groupByKey(visibleIssues, keyOf);
               return [...totals.entries()]
                  .sort(([keyA, a], [keyB, b]) => {
                     if (keyA === NO_MILESTONE || keyB === NO_MILESTONE)
                        return keyA === NO_MILESTONE ? 1 : -1;
                     return compareMilestones(a[0].milestone!, b[0].milestone!);
                  })
                  .map(([key, totalGroup]) => ({
                     group: {
                        id: key,
                        name: totalGroup[0].milestone?.title ?? 'No milestone',
                        color: '#8f9299',
                        icon: <Milestone className="size-4 text-muted-foreground" />,
                     },
                     issues: visible.get(key) ?? [],
                     total: totalGroup.length,
                  }));
            }
            case 'none': {
               return [
                  {
                     group: {
                        id: 'all',
                        name: 'All issues',
                        color: '#8f9299',
                        icon: <Box className="size-4 text-muted-foreground" />,
                     },
                     issues: visibleIssues,
                     total: scopeIssues.length,
                  },
               ];
            }
            case 'status':
            default: {
               return statuses.map((statusItem) => ({
                  group: {
                     id: statusItem.id,
                     name: statusItem.name,
                     color: statusItem.color,
                     icon: <statusItem.icon />,
                     status: statusItem,
                  },
                  issues: visibleIssues.filter((issue) => issue.status.id === statusItem.id),
                  total: scopeIssues.filter((issue) => issue.status.id === statusItem.id).length,
               }));
            }
         }
      };

      const sorted = (list: Issue[]) => (columnSorts?.length ? list : sortIssues(list, ordering));
      const subKey = !isViewTypeGrid && subGrouping !== grouping ? subGrouping : 'none';

      return buildGroups(grouping, visibleAll, scopeAll).map((entry) => ({
         ...entry,
         issues: sorted(entry.issues),
         subGroups:
            subKey === 'none'
               ? undefined
               : buildGroups(subKey, entry.issues, entry.issues)
                    .filter((sub) => sub.issues.length > 0)
                    .map((sub) => ({
                       group: sub.group,
                       issues: sorted(sub.issues),
                       count:
                          sub.issues.length +
                          (unloaded[subGroupKey(entry.group.id, sub.group.id)] ?? 0),
                    })),
      }));
   }, [
      issues,
      totalIssues,
      statuses,
      grouping,
      subGrouping,
      isViewTypeGrid,
      ordering,
      columnSorts,
      completedIssues,
      unloaded,
   ]);

   const hiddenCount = Math.max(0, totalIssues.length - issues.length);
   const showFooter = hasActiveFilters && hiddenCount > 0;

   if (error) return <QueryState title="Could not load issues" message={error} onRetry={onRetry} />;

   /* ------------------------------- Board ------------------------------- */
   if (isViewTypeGrid) {
      // With filters on, columns fully emptied by them move to "Hidden columns".
      const boardGroups = hasActiveFilters
         ? groups.filter(hasIssues)
         : groups.filter((entry) => showEmptyGroups || hasIssues(entry));
      const hiddenGroups = hasActiveFilters ? groups.filter((entry) => !hasIssues(entry)) : [];

      return (
         <DndProvider backend={HTML5Backend}>
            <CustomDragLayer />
            <div className="h-full flex flex-col">
               <div className="flex-1 min-h-0 overflow-x-auto">
                  <div className="flex h-full gap-3 px-2 py-2 min-w-max">
                     {!loading &&
                        boardGroups.map((entry) => (
                           <GroupIssues
                              key={entry.group.id}
                              group={entry.group}
                              issues={entry.issues}
                              count={entry.issues.length}
                           />
                        ))}
                     {!loading && hiddenGroups.length > 0 && (
                        <HiddenColumns entries={hiddenGroups} />
                     )}
                     {loading ? (
                        <LoadingState label="Loading issues…" className="min-w-[280px]" />
                     ) : (
                        boardGroups.length === 0 &&
                        hiddenGroups.length === 0 && (
                           <div className="flex items-center justify-center w-full h-40 text-sm text-muted-foreground">
                              No issues to show.
                           </div>
                        )
                     )}
                  </div>
               </div>
               <IssuePagination />
               {!loading && showFooter && (
                  <div className="shrink-0 border-t bg-container">
                     <HiddenByFiltersFooter hiddenCount={hiddenCount} />
                  </div>
               )}
            </div>
         </DndProvider>
      );
   }

   /* -------------------------------- List ------------------------------- */
   const listGroups = groups.filter((entry) => showEmptyGroups || hasIssues(entry));

   return (
      <DndProvider backend={HTML5Backend}>
         <CustomDragLayer />
         <div className="h-full flex flex-col">
            <div ref={keepPlace} {...LIST_SCROLL} className="flex-1 min-h-0 overflow-auto">
               <div
                  className="min-h-full max-sm:min-w-0!"
                  style={{ minWidth: issueListMinWidth(columns) }}
               >
                  <IssuesListHeader />
                  {loading && <LoadingState label="Loading issues…" className="min-h-40" />}
                  {!loading && listGroups.length === 0 && !showFooter && (
                     <div className="flex items-center justify-center h-40 text-sm text-muted-foreground">
                        No issues to show.
                     </div>
                  )}
                  {!loading &&
                     listGroups.map((entry) => (
                        <GroupIssues
                           key={entry.group.id}
                           group={entry.group}
                           issues={entry.issues}
                           subGroups={entry.subGroups}
                           count={entry.issues.length}
                        />
                     ))}
                  {!loading && showFooter && <HiddenByFiltersFooter hiddenCount={hiddenCount} />}
                  {/* Status groups load their own rest. VI: Nhóm status tự tải phần còn lại của nó. */}
                  {!loading && grouping !== 'status' && page?.nextCursor && (
                     <ListEnd paused={loadingMore || Boolean(pageError)} load={loadMore} />
                  )}
               </div>
            </div>
            <IssuePagination />
         </div>
      </DndProvider>
   );
};

'use client';

import { Issue } from '@/types/issues';
import { Status } from '@/lib/status-presentations';
import { useIssuesStore } from '@/store/issues-store';
import { useViewStore } from '@/store/view-store';
import { useCreateIssueStore } from '@/store/create-issue-store';
import { cn } from '@/lib/utils';
import { ChevronDown, Plus } from 'lucide-react';
import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import { useDrop } from 'react-dnd';
import { AnimatePresence, motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { IssueDragType, IssueGrid } from './issue-grid';
import { IssueLine } from './issue-line';
import { ReorderRow, ReorderProvider } from '@/features/manual-order/reorder-row';
import { moveInList } from '@/features/manual-order/order';
import { useDisplaySettingsStore } from '@/store/display-settings-store';
import { useFilterStore } from '@/store/filter-store';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from './messages.vi';
import { LIST_SCROLL, ListEnd } from './list-end';
import { startsOpen } from './status-groups';

/**
 * Generic descriptor of an issue group. Groups are usually statuses but the
 * "Display" settings also allow grouping by assignee / priority / project.
 */
export interface IssueGroupDescriptor {
   id: string;
   name: string;
   color: string;
   icon: ReactNode;
   /** Set when grouping by status: enables board drop + "+" default status. */
   status?: Status;
}

interface GroupIssuesProps {
   group: IssueGroupDescriptor;
   /** Issues of the group, already sorted upstream. */
   issues: Issue[];
   /** Second-level groups shown under small headers in the List view; no reordering then. */
   subGroups?: { group: IssueGroupDescriptor; issues: Issue[]; count: number }[];
   /** Loaded issues of the group; those still on the server are added here. */
   count: number;
}

export function GroupIssues({ group, issues, subGroups, count: loadedCount }: GroupIssuesProps) {
   const manual = useDisplaySettingsStore(
      (state) => state.ordering === 'manual' && !state.columnSorts?.length
   );
   const subProjectGroupId = useDisplaySettingsStore((state) =>
      state.grouping === 'subProject' ? group.id : undefined
   );
   const [orderedIssues, setOrderedIssues] = useState(issues);
   useEffect(() => setOrderedIssues(issues), [issues]);
   const { workspaceId, retryIssues, loadStatus, loadMore, loadingMore, pageError } =
      useIssuesStore();
   const statusId = group.status?.id;
   const unloaded = useIssuesStore((state) => state.unloaded[group.id] ?? 0);
   const loadingStatus = useIssuesStore((state) => state.loadingStatuses.includes(group.id));
   const count = loadedCount + unloaded;
   const { filters } = useFilterStore();
   const { viewType } = useViewStore();
   const isViewTypeGrid = viewType === 'grid';
   const { openModal } = useCreateIssueStore();
   // List groups collapse from their header row; the state is per mounted group
   // (keyed by group id upstream), starts as `startsOpen` says and is not persisted.
   // VI: Nhóm ở chế độ List thu gọn từ dòng tiêu đề; state gắn với từng nhóm đang
   // hiển thị (key theo id nhóm ở component cha), mặc định theo `startsOpen` và không được lưu lại.
   const [collapsed, setCollapsed] = useState(() => !startsOpen(group.status, filters));
   // Sub-groups the person switched from their default, by id, so one that only appears after
   // loading more still gets its own default.
   // VI: Các sub-group người dùng đã đổi so với mặc định, theo id; nhờ vậy sub-group chỉ xuất hiện
   // VI: sau khi tải thêm vẫn nhận đúng mặc định của nó.
   const [toggledSubs, setToggledSubs] = useState<ReadonlySet<string>>(new Set());
   const isSubOpen = (sub: IssueGroupDescriptor) =>
      startsOpen(sub.status, filters) !== toggledSubs.has(sub.id);
   // An open group (on the Board: a column that would start open) with nothing loaded yet fetches
   // its own first page. VI: Nhóm đang mở (ở Board: cột thuộc diện mở sẵn) mà chưa tải issue nào
   // thì tự tải trang đầu của nó.
   const needsFirstPage = !collapsed && loadedCount === 0 && unloaded > 0;
   useEffect(() => {
      if (needsFirstPage && statusId) void loadStatus(statusId);
   }, [needsFirstPage, statusId, loadStatus]);
   // A group nothing was loaded of waits to be opened, or for its button on the Board. A Board column
   // of another grouping has no page of its own, so it asks for the next one of the whole list.
   // VI: Nhóm chưa tải issue nào thì chờ được mở, hoặc chờ nút của nó ở Board. Cột Board của cách
   // VI: chia nhóm khác không có trang riêng nên gọi trang tiếp theo của cả danh sách.
   const end = unloaded > 0 && loadedCount > 0 && (statusId || isViewTypeGrid) && (
      <ListEnd
         paused={Boolean(pageError) || (statusId ? loadingStatus : loadingMore)}
         load={() => (statusId ? loadStatus(statusId) : loadMore())}
      />
   );
   const toggleSub = (id: string) =>
      setToggledSubs((current) => {
         const next = new Set(current);
         if (next.has(id)) next.delete(id);
         else next.add(id);
         return next;
      });
   const groupLabel = (
      <>
         {group.icon}
         <span className="text-sm font-medium">{group.name}</span>
         <span className="text-sm text-muted-foreground">{count}</span>
      </>
   );

   return (
      <div
         className={cn(
            'bg-conainer',
            isViewTypeGrid
               ? 'overflow-hidden rounded-md h-full flex-shrink-0 w-[348px] flex flex-col'
               : ''
         )}
      >
         <div
            className={cn(
               'sticky z-10 bg-container w-full',
               // The list has a column header of its own to stay clear of.
               isViewTypeGrid ? 'top-0 rounded-t-md h-[50px]' : 'top-8 max-sm:top-0 h-10'
            )}
         >
            <div
               className={cn(
                  'w-full h-full flex items-center justify-between',
                  isViewTypeGrid ? 'px-3' : 'px-6'
               )}
               style={{
                  backgroundColor: isViewTypeGrid ? `${group.color}10` : `${group.color}08`,
               }}
            >
               {isViewTypeGrid ? (
                  <div className="flex items-center gap-2">{groupLabel}</div>
               ) : (
                  // The whole row except "+" is the toggle, so it is easy to hit; "+" stays
                  // a sibling because a button cannot contain another button.
                  // VI: Cả dòng (trừ nút "+") là nút thu gọn để dễ bấm; "+" là phần tử anh em
                  // vì button không được lồng button khác.
                  <button
                     type="button"
                     aria-expanded={!collapsed}
                     aria-label={`${group.name}, ${count} ${count === 1 ? 'issue' : 'issues'}`}
                     onClick={() => setCollapsed((value) => !value)}
                     className="flex flex-1 h-full items-center gap-2 -ml-5 text-left"
                  >
                     <ChevronDown
                        className={cn(
                           'size-3.5 text-muted-foreground transition-transform',
                           collapsed && '-rotate-90'
                        )}
                     />
                     {groupLabel}
                  </button>
               )}

               <Button
                  aria-label={`Create issue in ${group.name}`}
                  className="size-6"
                  size="icon"
                  variant="ghost"
                  onClick={(e) => {
                     e.stopPropagation();
                     openModal(group.status);
                  }}
               >
                  <Plus className="size-4" />
               </Button>
            </div>
         </div>

         {viewType === 'list' ? (
            !collapsed && subGroups ? (
               <div className="space-y-0">
                  {subGroups.map((sub) => (
                     <div key={sub.group.id}>
                        <button
                           type="button"
                           aria-expanded={isSubOpen(sub.group)}
                           aria-label={`${sub.group.name}, ${sub.count} ${sub.count === 1 ? 'issue' : 'issues'}`}
                           onClick={() => toggleSub(sub.group.id)}
                           className="flex w-full items-center gap-2 pl-6 pr-6 h-8 bg-muted/30 text-xs text-left hover:bg-muted/50"
                        >
                           <ChevronDown
                              className={cn(
                                 'size-3 text-muted-foreground transition-transform',
                                 !isSubOpen(sub.group) && '-rotate-90'
                              )}
                           />
                           {sub.group.icon}
                           <span className="font-medium">{sub.group.name}</span>
                           <span className="text-muted-foreground">{sub.count}</span>
                        </button>
                        {isSubOpen(sub.group) &&
                           sub.issues.map((issue) => (
                              <IssueLine
                                 key={issue.id}
                                 issue={issue}
                                 layoutId={true}
                                 subProjectGroupId={subProjectGroupId}
                              />
                           ))}
                     </div>
                  ))}
               </div>
            ) : (
               !collapsed && (
                  <ReorderProvider>
                     <div className="space-y-0">
                        {orderedIssues.map((issue) => (
                           <ReorderRow
                              key={issue.id}
                              item={issue}
                              items={orderedIssues}
                              name={issue.identifier}
                              entityType="issue"
                              scope={`issue:${workspaceId}:${group.id}`}
                              workspaceId={workspaceId}
                              enabled={manual}
                              optimistic={(source, target, placement) =>
                                 setOrderedIssues((current) =>
                                    moveInList(current, source, target, placement)
                                 )
                              }
                              refresh={retryIssues}
                           >
                              <IssueLine
                                 issue={issue}
                                 layoutId={true}
                                 subProjectGroupId={subProjectGroupId}
                              />
                           </ReorderRow>
                        ))}
                     </div>
                  </ReorderProvider>
               )
            )
         ) : (
            <IssueGridList issues={issues} status={group.status} end={end} />
         )}
         {!isViewTypeGrid && !collapsed && end}
         {statusId && unloaded > 0 && (isViewTypeGrid || !collapsed) && (
            <LoadRest statusId={statusId} name={group.name} count={unloaded} />
         )}
      </div>
   );
}

/** Loads the rest of one status without paging through the whole list. VI: Tải phần còn lại của một status mà không phải tải hết danh sách. */
function LoadRest({ statusId, name, count }: { statusId: string; name: string; count: number }) {
   const tx = useMessages(messages);
   const loadStatus = useIssuesStore((state) => state.loadStatus);
   const loading = useIssuesStore((state) => state.loadingStatuses.includes(statusId));
   return (
      <div className="shrink-0 px-6 py-1.5">
         <Button
            size="xs"
            variant="ghost"
            disabled={loading}
            onClick={() => void loadStatus(statusId)}
         >
            {loading
               ? tx('Loading more issues…')
               : tx('Load more in {status} ({count} left)', { status: name, count })}
         </Button>
      </div>
   );
}

const IssueGridList: FC<{ issues: Issue[]; status?: Status; end: ReactNode }> = ({
   issues,
   status,
   end,
}) => {
   const ref = useRef<HTMLDivElement>(null);
   const { updateIssueStatus } = useIssuesStore();

   // Set up drop functionality to accept only issue items.
   const [{ isOver }, drop] = useDrop(() => ({
      accept: IssueDragType,
      canDrop: () => status !== undefined,
      drop(item: Issue, monitor) {
         if (status && monitor.didDrop() && item.status.id !== status.id) {
            updateIssueStatus(item.id, status);
         }
      },
      collect: (monitor) => ({
         isOver: !!monitor.isOver() && !!monitor.canDrop(),
      }),
   }));
   drop(ref);

   return (
      <div
         ref={ref}
         {...LIST_SCROLL}
         className="flex-1 h-full overflow-y-auto p-2 space-y-2 bg-zinc-50/50 dark:bg-zinc-900/50 relative"
      >
         <AnimatePresence>
            {isOver && (
               <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.1 }}
                  className="fixed top-0 left-0 right-0 bottom-0 z-10 flex items-center justify-center pointer-events-none bg-background/90"
                  style={{
                     width: ref.current?.getBoundingClientRect().width || '100%',
                     height: ref.current?.getBoundingClientRect().height || '100%',
                     transform: `translate(${ref.current?.getBoundingClientRect().left || 0}px, ${ref.current?.getBoundingClientRect().top || 0}px)`,
                  }}
               >
                  <div className="bg-background border border-border rounded-md p-3 shadow-md max-w-[90%]">
                     <p className="text-sm font-medium text-center">Drop to update status</p>
                  </div>
               </motion.div>
            )}
         </AnimatePresence>
         {issues.map((issue) => (
            <IssueGrid key={issue.id} issue={issue} />
         ))}
         {end}
      </div>
   );
};

'use client';

import { Button } from '@/components/ui/button';
import { ManualLabel } from '@/features/manual-order/reorder-row';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
   CompletedIssuesFilter,
   GroupingKey,
   OrderingKey,
   useDisplaySettingsStore,
} from '@/store/display-settings-store';
import { useViewStore } from '@/store/view-store';
import { IssueColumnsList } from '@/features/issues/issue-columns-list';
import { resetIssueColumns } from '@/features/issues/issue-columns';
import {
   ArrowUpNarrowWide,
   ArrowUpDown,
   LayoutGrid,
   LayoutList,
   SlidersHorizontal,
} from 'lucide-react';

const GROUPINGS: { value: GroupingKey; label: string }[] = [
   { value: 'status', label: 'Status' },
   { value: 'assignee', label: 'Assignee' },
   { value: 'priority', label: 'Priority' },
   { value: 'project', label: 'Project' },
   { value: 'subProject', label: 'Sub project' },
   { value: 'milestone', label: 'Milestone' },
   { value: 'none', label: 'No grouping' },
];

const ORDERINGS: { value: OrderingKey; label: string }[] = [
   { value: 'priority', label: 'Priority' },
   { value: 'created', label: 'Created' },
   { value: 'title', label: 'Title' },
   { value: 'manual', label: 'Manual' },
];

/**
 * Linear-style "Display" popover: list/board switch, grouping, ordering,
 * completed-issue visibility and list options with the issue columns (order and
 * visibility, shared with the table header).
 * VI: Popover "Display" kiểu Linear: chuyển list/board, grouping, ordering, ẩn/hiện
 * issue đã xong và list options cùng các cột issue (thứ tự và ẩn/hiện, dùng chung
 * với header bảng).
 */
export function DisplayOptions() {
   const { viewType, setViewType } = useViewStore();
   const {
      grouping,
      subGrouping,
      ordering,
      columnSorts,
      orderCompletedByRecency,
      completedIssues,
      showSubIssues,
      showEmptyGroups,
      setGrouping,
      setSubGrouping,
      setOrdering,
      setOrderCompletedByRecency,
      setCompletedIssues,
      setShowSubIssues,
      setShowEmptyGroups,
      resetDisplaySettings,
   } = useDisplaySettingsStore();

   const isDefault =
      grouping === 'status' &&
      subGrouping === 'none' &&
      ordering === 'priority' &&
      completedIssues === 'all' &&
      !showEmptyGroups;

   return (
      <Popover>
         <PopoverTrigger asChild>
            <Button className="relative" size="xs" variant="secondary" aria-label="Display">
               <SlidersHorizontal className="size-4 sm:mr-1" />
               <span className="max-sm:hidden">Display</span>
               {(!isDefault || viewType === 'grid') && (
                  <span className="absolute right-0 top-0 w-2 h-2 bg-orange-500 rounded-full" />
               )}
            </Button>
         </PopoverTrigger>
         <PopoverContent
            className="w-80 p-0 max-h-(--radix-popover-content-available-height) overflow-y-auto"
            align="end"
         >
            {/* List / Board switch */}
            <div className="p-3">
               <div className="grid grid-cols-2 gap-1 bg-accent/50 rounded-md p-1">
                  <button
                     onClick={() => setViewType('list')}
                     className={cn(
                        'flex items-center justify-center gap-1.5 h-8 rounded text-xs font-medium transition-colors',
                        viewType === 'list' ? 'bg-background shadow-sm' : 'text-muted-foreground'
                     )}
                  >
                     <LayoutList className="size-3.5" />
                     List
                  </button>
                  <button
                     onClick={() => setViewType('grid')}
                     className={cn(
                        'flex items-center justify-center gap-1.5 h-8 rounded text-xs font-medium transition-colors',
                        viewType === 'grid' ? 'bg-background shadow-sm' : 'text-muted-foreground'
                     )}
                  >
                     <LayoutGrid className="size-3.5" />
                     Board
                  </button>
               </div>
            </div>

            {/* Grouping & ordering */}
            <div className="px-3 pb-3 flex flex-col gap-2.5">
               <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                     <ArrowUpDown className="size-3.5" />
                     Grouping
                  </span>
                  <Select value={grouping} onValueChange={(v) => setGrouping(v as GroupingKey)}>
                     <SelectTrigger className="h-7 w-36 text-xs">
                        <SelectValue />
                     </SelectTrigger>
                     <SelectContent>
                        {GROUPINGS.map((option) => (
                           <SelectItem key={option.value} value={option.value} className="text-xs">
                              {option.label}
                           </SelectItem>
                        ))}
                     </SelectContent>
                  </Select>
               </div>

               <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground pl-5">Sub-grouping</span>
                  <Select
                     value={subGrouping}
                     disabled={viewType !== 'list' || grouping === 'none'}
                     onValueChange={(v) => setSubGrouping(v as GroupingKey)}
                  >
                     <SelectTrigger className="h-7 w-36 text-xs">
                        <SelectValue placeholder="No grouping" />
                     </SelectTrigger>
                     <SelectContent>
                        {GROUPINGS.filter((option) => option.value !== grouping).map((option) => (
                           <SelectItem key={option.value} value={option.value} className="text-xs">
                              {option.label}
                           </SelectItem>
                        ))}
                     </SelectContent>
                  </Select>
               </div>

               <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                     <ArrowUpNarrowWide className="size-3.5" />
                     Ordering
                  </span>
                  {/* While a column header sorts the list, no ordering applies, so the select shows
                      that instead and any choice, the previous one included, takes effect.
                      VI: Khi tiêu đề cột đang sort danh sách thì không ordering nào áp dụng, nên ô chọn
                      VI: hiện điều đó và mọi lựa chọn, kể cả lựa chọn cũ, đều có tác dụng. */}
                  <Select
                     value={columnSorts?.length ? '' : ordering}
                     onValueChange={(v) => setOrdering(v as OrderingKey)}
                  >
                     <SelectTrigger className="h-7 w-36 text-xs">
                        <SelectValue placeholder="Column sort" />
                     </SelectTrigger>
                     <SelectContent>
                        {ORDERINGS.map((option) => (
                           <SelectItem key={option.value} value={option.value} className="text-xs">
                              {option.value === 'manual' ? <ManualLabel /> : option.label}
                           </SelectItem>
                        ))}
                     </SelectContent>
                  </Select>
               </div>

               <div className="flex items-center justify-between">
                  <Label
                     htmlFor="order-completed-recency"
                     className="text-xs text-muted-foreground font-normal"
                  >
                     Order completed by recency
                  </Label>
                  <Switch
                     id="order-completed-recency"
                     checked={orderCompletedByRecency}
                     onCheckedChange={setOrderCompletedByRecency}
                  />
               </div>
            </div>

            <div className="border-t px-3 py-3 flex flex-col gap-2.5">
               <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">Completed issues</span>
                  <Select
                     value={completedIssues}
                     onValueChange={(v) => setCompletedIssues(v as CompletedIssuesFilter)}
                  >
                     <SelectTrigger className="h-7 w-36 text-xs">
                        <SelectValue />
                     </SelectTrigger>
                     <SelectContent>
                        <SelectItem value="all" className="text-xs">
                           All
                        </SelectItem>
                        <SelectItem value="none" className="text-xs">
                           None
                        </SelectItem>
                     </SelectContent>
                  </Select>
               </div>

               <div className="flex items-center justify-between">
                  <Label
                     htmlFor="show-sub-issues"
                     className="text-xs text-muted-foreground font-normal"
                  >
                     Show sub-issues
                  </Label>
                  <Switch
                     id="show-sub-issues"
                     checked={showSubIssues}
                     onCheckedChange={setShowSubIssues}
                  />
               </div>
            </div>

            <div className="border-t px-3 py-3 flex flex-col gap-2.5">
               <span className="text-xs font-medium">List options</span>
               <div className="flex items-center justify-between">
                  <Label
                     htmlFor="show-empty-groups"
                     className="text-xs text-muted-foreground font-normal"
                  >
                     Show empty groups
                  </Label>
                  <Switch
                     id="show-empty-groups"
                     checked={showEmptyGroups}
                     onCheckedChange={setShowEmptyGroups}
                  />
               </div>

               <span className="text-xs text-muted-foreground mt-1">Display properties</span>
               <IssueColumnsList />
            </div>

            <div className="border-t px-3 py-2.5 flex items-center justify-between">
               <button
                  onClick={() => {
                     resetDisplaySettings();
                     resetIssueColumns();
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground"
               >
                  Reset
               </button>
               <button className="text-xs text-indigo-500 dark:text-indigo-400 hover:underline">
                  Set default for everyone
               </button>
            </div>
         </PopoverContent>
      </Popover>
   );
}

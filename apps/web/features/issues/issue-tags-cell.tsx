'use client';

import {
   Command,
   CommandEmpty,
   CommandGroup,
   CommandInput,
   CommandItem,
   CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useIssuesStore } from '@/store/issues-store';
import type { Issue } from '@/types/issues';
import type { LabelInterface } from '@/types/labels';
import { CheckIcon, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { toast } from 'sonner';

function stopCellEvent(event: React.SyntheticEvent) {
   event.stopPropagation();
   if (event.nativeEvent) event.nativeEvent.stopImmediatePropagation?.();
}

/**
 * Labels or Sub projects cell of an issue row that opens a searchable multi-select, like the
 * status popover. Changes show at once and roll back with a toast when the save fails; they go
 * through the same issue update as the detail page, so activity is recorded the same way. Sub
 * projects offer only the active ones of the issue's project; choosing one makes a sub-issue
 * independent, and "Inherit from parent" puts it back (DTD-961).
 * VI: Ô Labels hoặc Sub projects của dòng issue, mở danh sách chọn nhiều có tìm kiếm giống popover
 * status. Thay đổi hiện ngay và quay lại kèm thông báo khi lưu lỗi; đi qua cùng API cập nhật issue
 * như trang chi tiết nên activity được ghi như nhau. Sub project chỉ đề xuất các mục chưa lưu trữ
 * của dự án chứa issue; chọn thì sub-issue thành độc lập, còn "Inherit from parent" đưa về lại
 * (DTD-961).
 */
export function IssueTagsCell({
   issue,
   kind,
   children,
}: {
   issue: Issue;
   kind: 'labels' | 'subProjects';
   children: ReactNode;
}) {
   const [open, setOpen] = useState(false);
   const {
      labels,
      subProjectLabels,
      getIssueById,
      updateIssue,
      replaceIssueLabels,
      updateIssueSubProjects,
   } = useIssuesStore();
   const isLabels = kind === 'labels';
   const noun = isLabels ? 'labels' : 'sub projects';

   if (!isLabels && !issue.project) return <>{children}</>;

   const choices: LabelInterface[] = isLabels
      ? labels
      : subProjectLabels.filter(
           (label) => label.projectId === issue.project?.id && !label.archivedAt
        );
   const selected = (isLabels ? issue.labels : issue.subProjectLabels) ?? [];

   const toggle = async (label: LabelInterface) => {
      // Read the stored issue so a second toggle right after the first keeps it.
      // VI: Đọc issue trong store để lần bật ngay sau lần trước vẫn giữ lần trước.
      const current = getIssueById(issue.id) ?? issue;
      if (isLabels) {
         const previous = current.labels;
         const next = previous.some((item) => item.id === label.id)
            ? previous.filter((item) => item.id !== label.id)
            : [...previous, label];
         updateIssue(issue.id, { labels: next });
         // replaceIssueLabels shows its own error toast.
         if (!(await replaceIssueLabels(issue.id, next)))
            updateIssue(issue.id, { labels: previous });
         return;
      }
      const previous = {
         subProjectLabels: current.subProjectLabels ?? [],
         subProjectsInherited: current.subProjectsInherited,
      };
      const next = previous.subProjectLabels.some((item) => item.id === label.id)
         ? previous.subProjectLabels.filter((item) => item.id !== label.id)
         : [...previous.subProjectLabels, label];
      updateIssue(issue.id, { subProjectLabels: next, subProjectsInherited: false });
      try {
         await updateIssueSubProjects(
            issue.id,
            next.map((item) => item.id)
         );
      } catch (caught) {
         updateIssue(issue.id, previous);
         toast.error(caught instanceof Error ? caught.message : 'Could not update sub projects.');
      }
   };

   const inherit = async () => {
      try {
         await updateIssueSubProjects(issue.id, null);
      } catch (caught) {
         toast.error(caught instanceof Error ? caught.message : 'Could not update sub projects.');
      }
   };

   return (
      <Popover open={open} onOpenChange={setOpen}>
         <PopoverTrigger asChild>
            <button
               type="button"
               aria-label={`Edit ${noun} of ${issue.identifier}`}
               onClick={stopCellEvent}
               onMouseDown={stopCellEvent}
               className="group/tags -ml-1 flex h-7 w-full min-w-0 items-center rounded px-1 text-left transition-colors hover:bg-accent"
            >
               {selected.length ? (
                  children
               ) : (
                  <Plus className="size-3.5 text-muted-foreground opacity-0 group-hover/tags:opacity-100 group-focus-visible/tags:opacity-100" />
               )}
            </button>
         </PopoverTrigger>
         <PopoverContent className="border-input w-56 p-0" align="start" onClick={stopCellEvent}>
            <Command>
               <CommandInput placeholder={isLabels ? 'Set labels...' : 'Set sub projects...'} />
               <CommandList>
                  <CommandEmpty>
                     {choices.length
                        ? `No ${noun} found.`
                        : isLabels
                          ? 'No workspace labels yet.'
                          : 'No sub projects in this project yet.'}
                  </CommandEmpty>
                  <CommandGroup>
                     {choices.map((label) => (
                        <CommandItem
                           key={label.id}
                           value={`${label.name} ${label.id}`}
                           onSelect={() => void toggle(label)}
                        >
                           <span
                              className={`inline-block size-3 shrink-0 ${isLabels ? 'rounded-full' : 'rounded-sm'}`}
                              style={{ backgroundColor: label.color }}
                              aria-hidden="true"
                           />
                           <span className="truncate">{label.name}</span>
                           {selected.some((item) => item.id === label.id) && (
                              <CheckIcon size={16} className="ml-auto shrink-0" />
                           )}
                        </CommandItem>
                     ))}
                  </CommandGroup>
                  {!isLabels && issue.parentIssueId && !issue.subProjectsInherited && (
                     <CommandGroup>
                        <CommandItem value="inherit from parent" onSelect={() => void inherit()}>
                           Inherit from parent
                        </CommandItem>
                     </CommandGroup>
                  )}
               </CommandList>
            </Command>
         </PopoverContent>
      </Popover>
   );
}

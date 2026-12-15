'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/navigation/messages.vi';

import { CyclePlayIcon } from '@/features/cycles/cycle-line';
import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuSeparator,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { isOpenedFromProject, issueHref } from '@/lib/issue-route';
import { cn } from '@/lib/utils';
import { useIssueActionDialogStore } from '@/store/issue-action-dialog-store';
import { useIssuesStore } from '@/store/issues-store';
import {
   ArrowRightLeft,
   Bell,
   BellOff,
   CalendarClock,
   ChevronDown,
   ChevronRight,
   ChevronUp,
   Link2,
   MoreHorizontal,
   PenLine,
   Star,
   Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { projectPath } from '@/lib/project-route';
import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { DesignSurface } from '@/components/common/design-surface';
import { OpenInSandbox } from '@/features/sandbox/open-in-sandbox';

/**
 * Issue breadcrumbs show its team and project regardless of the entry route, followed by
 * parent issues and the issue title. Previous/next links preserve the entry-route marker.
 * VI: Breadcrumb task hiển thị team và dự án bất kể đường mở, tiếp theo là các task cha
 * và tiêu đề task. Link trước/sau giữ dấu nhận biết đường mở ban đầu.
 */
export default function HeaderNav() {
   const tx = useMessages(messages);

   const { orgId, issueId } = useParams<{ orgId: string; issueId: string }>();
   const { issues, teams, cycles, updateIssueFavorite, updateIssueSubscription } = useIssuesStore();
   const openIssueAction = useIssueActionDialogStore((state) => state.openForIssue);
   const index = issues.findIndex((candidate) => candidate.identifier === issueId);
   const issue = index >= 0 ? issues[index] : undefined;
   const fromProject = isOpenedFromProject(useSearchParams());
   const project = issue?.project;
   const team = teams.find((candidate) => candidate.id === issue?.teamId);
   const cycle =
      !project && issue?.cycleId
         ? cycles.find((candidate) => candidate.id === issue.cycleId)
         : undefined;

   // Parent crumbs, top-level first. The cached chain is trusted only while it still ends at the
   // current parent; after a parent change it falls back to the direct parent until a reload.
   // VI: Crumb cha, cấp cao nhất trước. Chuỗi đã cache chỉ được dùng khi vẫn kết thúc ở cha hiện
   // VI: tại; sau khi đổi cha thì chỉ hiện cha trực tiếp cho tới lần tải lại.
   const ancestors = issue?.parent
      ? issue.ancestors?.at(-1)?.id === issue.parent.id
         ? issue.ancestors
         : [issue.parent]
      : [];

   const previousIssue = index > 0 ? issues[index - 1] : undefined;
   const nextIssue = index >= 0 && index < issues.length - 1 ? issues[index + 1] : undefined;

   return (
      <div className="w-full flex justify-between items-center border-b py-1.5 px-6 h-10 gap-4">
         <div className="flex items-center gap-2 min-w-0">
            <SidebarTrigger />
            {team && (
               <Link
                  // The crumb goes back to the list the issue was opened from,
                  // not to a team landing page nobody navigated through.
                  href={`/${orgId}/team/${team.identifier}/all`}
                  className="flex items-center gap-1.5 shrink-0 hover:opacity-80"
               >
                  <div className="inline-flex size-5 bg-muted/50 items-center justify-center rounded shrink-0 text-xs">
                     {team.icon}
                  </div>
                  <span className="text-sm font-medium hidden md:inline">{team.name}</span>
               </Link>
            )}
            {project && (
               <>
                  {team && <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />}
                  <Link
                     href={projectPath(orgId, project, 'issues')}
                     className="min-w-0 max-w-48 hover:opacity-80"
                     title={project.name}
                     aria-label={project.name}
                     data-testid="issue-project-breadcrumb"
                  >
                     <DesignSurface>
                        <HStack gap={1} className="min-w-0">
                           <project.icon size={16} className="shrink-0" />
                           <Text type="label" maxLines={1} className="min-w-0 truncate">
                              {project.name}
                           </Text>
                        </HStack>
                     </DesignSurface>
                  </Link>
               </>
            )}
            {issue && !team && !project && (
               <Link
                  href={`/${orgId}/issues`}
                  className="shrink-0 text-sm text-muted-foreground hover:text-foreground"
               >
                  {tx('All issues')}
               </Link>
            )}
            {cycle && (
               <>
                  <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
                  <Link
                     href={`/${orgId}/team/${team?.identifier ?? ''}/cycles`}
                     className="hidden sm:flex items-center gap-1.5 shrink-0 text-sm text-muted-foreground hover:text-foreground"
                  >
                     <CyclePlayIcon className="size-3.5" />
                     {cycle.name}
                  </Link>
               </>
            )}
            {ancestors.map((ancestor, position) => (
               <span
                  key={ancestor.id}
                  // Narrow screens keep only the direct parent.
                  // VI: Màn hình hẹp chỉ giữ cha trực tiếp.
                  className={cn(
                     'items-center gap-2 shrink-0',
                     position === ancestors.length - 1 ? 'flex' : 'hidden sm:flex'
                  )}
               >
                  <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
                  <Link
                     href={issueHref(orgId, ancestor.identifier, fromProject)}
                     title={ancestor.title}
                     className="text-sm font-medium text-muted-foreground hover:text-foreground"
                  >
                     {ancestor.identifier}
                  </Link>
               </span>
            ))}
            <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
            {issue && (
               // Links to the task's main view, dropping `?doc` and `?tab`, so it closes a
               // document opened from Related documents.
               // VI: Link về view chính của task, bỏ `?doc` và `?tab`, nên đóng tài liệu đang
               // VI: mở từ Tài liệu liên quan.
               <Link
                  href={issueHref(orgId, issue.identifier, fromProject)}
                  className="text-sm min-w-0 truncate hover:opacity-80"
                  data-testid="issue-title-breadcrumb"
               >
                  <span className="font-medium text-muted-foreground mr-1.5">
                     {issue.identifier}
                  </span>
                  <span className="font-medium">{issue.title}</span>
               </Link>
            )}
            {issue && (
               <>
                  <button
                     type="button"
                     aria-label={
                        issue.isFavorite ? tx('Remove from favorites') : tx('Add to favorites')
                     }
                     className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                     onClick={() => void updateIssueFavorite(issue.id, !issue.isFavorite)}
                  >
                     <Star
                        className={cn(
                           'size-3.5',
                           issue.isFavorite && 'fill-current text-amber-400'
                        )}
                     />
                  </button>
                  <DropdownMenu>
                     <DropdownMenuTrigger asChild>
                        <button
                           type="button"
                           aria-label={tx('Issue actions')}
                           className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                        >
                           <MoreHorizontal className="size-3.5" />
                        </button>
                     </DropdownMenuTrigger>
                     <DropdownMenuContent align="start" className="w-56">
                        <DropdownMenuItem onClick={() => openIssueAction(issue.id, 'rename')}>
                           <PenLine className="size-4" /> {tx('Rename...')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openIssueAction(issue.id, 'due-date')}>
                           <CalendarClock className="size-4" /> {tx('Set due date...')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openIssueAction(issue.id, 'move')}>
                           <ArrowRightLeft className="size-4" /> {tx('Move to team...')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                           onClick={() =>
                              void updateIssueSubscription(issue.id, !issue.isSubscribed)
                           }
                        >
                           {issue.isSubscribed ? (
                              <>
                                 <BellOff className="size-4" /> {tx('Unsubscribe')}
                              </>
                           ) : (
                              <>
                                 <Bell className="size-4" /> {tx('Subscribe')}
                              </>
                           )}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                           onClick={() => {
                              void navigator.clipboard
                                 .writeText(window.location.href)
                                 .then(() => toast.success(tx('Issue link copied')))
                                 .catch(() => toast.error(tx('Could not copy the link.')));
                           }}
                        >
                           <Link2 className="size-4" /> {tx('Copy link')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                           variant="destructive"
                           onClick={() => openIssueAction(issue.id, 'archive')}
                        >
                           <Trash2 className="size-4" /> {tx('Delete...')}
                        </DropdownMenuItem>
                     </DropdownMenuContent>
                  </DropdownMenu>
               </>
            )}
         </div>

         <div className="flex items-center gap-1 shrink-0">
            {issue?.project && <OpenInSandbox issueId={issue.id} identifier={issue.identifier} />}
            {index >= 0 && (
               <span className="text-xs text-muted-foreground mr-1">
                  {index + 1} / {issues.length}
               </span>
            )}
            <Button
               variant="ghost"
               size="icon"
               className="size-6"
               aria-label={tx('Previous issue')}
               disabled={!previousIssue}
               asChild={!!previousIssue}
            >
               {previousIssue ? (
                  <Link
                     href={issueHref(orgId, previousIssue.identifier, fromProject)}
                     aria-label={tx('Previous issue')}
                  >
                     <ChevronUp className="size-4" />
                  </Link>
               ) : (
                  <ChevronUp className="size-4" />
               )}
            </Button>
            <Button
               variant="ghost"
               size="icon"
               className="size-6"
               aria-label={tx('Next issue')}
               disabled={!nextIssue}
               asChild={!!nextIssue}
            >
               {nextIssue ? (
                  <Link
                     href={issueHref(orgId, nextIssue.identifier, fromProject)}
                     aria-label={tx('Next issue')}
                  >
                     <ChevronDown className="size-4" />
                  </Link>
               ) : (
                  <ChevronDown className="size-4" />
               )}
            </Button>
         </div>
      </div>
   );
}

'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/navigation/messages.vi';
import { useDesktopWorkspaces } from '@/features/navigation/use-desktop-workspace';
import {
   SidebarMenuButton,
   SidebarMenuItem,
   SidebarMenuSub,
   SidebarMenuSubButton,
   SidebarMenuSubItem,
} from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { AgentMark } from '@/components/layout/sidebar/agent-mark';
import { FolderGit2, FolderPlus } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * The agent state that needs the person most, as Flowie Desktop names it, with its words and colour.
 * Unknown states show nothing rather than a guess.
 * VI: Trạng thái agent cần người dùng nhất, theo tên Flowie Desktop đặt, kèm chữ và màu. Trạng thái lạ
 * VI: thì không hiện gì thay vì đoán.
 */
const STATES: Record<string, { words: keyof typeof messages; dot: string }> = {
   blocked: { words: 'Waiting for you', dot: 'bg-orange-500' },
   turn: { words: 'Your turn', dot: 'bg-orange-500' },
   error: { words: 'Failed', dot: 'bg-red-500' },
   working: { words: 'Working', dot: 'bg-yellow-400' },
   done: { words: 'Finished', dot: 'bg-green-500' },
   idle: { words: 'Ready', dot: 'bg-muted-foreground' },
   open: { words: 'Open', dot: 'bg-muted-foreground' },
   stopped: { words: 'Stopped', dot: 'border border-muted-foreground' },
};

/**
 * The code folders on this computer and their workspaces, for the AI Workspace group of the sidebar
 * in Flowie Desktop. A workspace opens beside the sidebar; leaving for another page, or pressing
 * another sidebar link, puts the Flowie page back while the agents go on.
 * VI: Các thư mục code trên máy này và workspace của chúng, cho nhóm AI Workspace của sidebar trong
 * VI: Flowie Desktop. Workspace mở ra cạnh sidebar; sang trang khác, hoặc bấm link khác của sidebar,
 * VI: thì trang Flowie hiện lại trong khi agent vẫn chạy.
 */
export function NavDesktopWorkspaces({ openWorkspace }: { openWorkspace: () => void }) {
   const tx = useMessages(messages);
   const desktop = useDesktopWorkspaces();
   const pathname = usePathname();
   const hide = desktop?.hide;

   // Not on the first render: the page has only just come, and has hidden nothing.
   // VI: Không làm ở lần render đầu: trang vừa tới và chưa có gì để ẩn.
   const seen = useRef(pathname);
   useEffect(() => {
      if (seen.current === pathname) return;
      seen.current = pathname;
      hide?.();
   }, [pathname, hide]);

   // A link to the page already open changes no path, so the press itself puts the page back.
   // VI: Link tới chính trang đang mở không đổi đường dẫn, nên chính cú bấm đưa trang trở lại.
   useEffect(() => {
      if (!hide) return;
      const sidebar = document.querySelector('[data-sidebar="sidebar"]');
      const pressed = (event: Event) => {
         if ((event.target as Element | null)?.closest('a[href]')) hide();
      };
      sidebar?.addEventListener('click', pressed);
      return () => sidebar?.removeEventListener('click', pressed);
   }, [hide]);

   if (!desktop?.tree) return null;
   const { tree, show } = desktop;
   // An app older than bridge version 5 has no folder picker to open, so it gets its workspace view.
   // VI: App cũ hơn bridge version 5 không mở được hộp chọn thư mục, nên mở AI Workspace của nó.
   const addFolder = desktop.addFolder ?? openWorkspace;
   if (!tree.repositories.length) {
      return (
         <SidebarMenuItem>
            <SidebarMenuButton onClick={addFolder}>
               <FolderPlus />
               <span>{tx('Add a code folder')}</span>
            </SidebarMenuButton>
         </SidebarMenuItem>
      );
   }
   return tree.repositories.map((repository, index) => (
      <SidebarMenuItem key={`${repository.name}-${index}`}>
         <div
            title={repository.name}
            className="text-sidebar-foreground flex h-8 items-center gap-2 px-2 text-sm [&>svg]:size-4 [&>svg]:shrink-0"
         >
            <FolderGit2 />
            <span className="truncate">{repository.name}</span>
         </div>
         <SidebarMenuSub className="mr-0 pr-0">
            {repository.workspaces.map((workspace) => {
               const state = STATES[workspace.state];
               // A session has a name of its own; a branch folder from before sessions is named by its task.
               // VI: Phiên có tên riêng; thư mục nhánh có từ trước khi có phiên thì gọi theo task.
               const name = workspace.agent
                  ? workspace.title || workspace.task || workspace.branch
                  : workspace.task
                    ? [workspace.task, workspace.title].filter(Boolean).join(' ')
                    : workspace.branch;
               const more = (workspace.folders ?? 1) - 1;
               return (
                  <SidebarMenuSubItem key={workspace.id}>
                     <SidebarMenuSubButton
                        asChild
                        isActive={workspace.id === tree.shown}
                        title={[workspace.branch, state && tx(state.words)]
                           .filter(Boolean)
                           .join(' · ')}
                     >
                        <button type="button" onClick={() => show(workspace.id)}>
                           {workspace.agent && <AgentMark agent={workspace.agent} />}
                           <span className="truncate">{name}</span>
                           {more > 0 && (
                              <span className="text-muted-foreground ml-auto shrink-0 text-xs">
                                 +{more}
                              </span>
                           )}
                           <span
                              aria-label={state ? tx(state.words) : undefined}
                              className={cn(
                                 'size-2 shrink-0 rounded-full',
                                 more > 0 ? '' : 'ml-auto',
                                 state?.dot ?? 'border border-transparent'
                              )}
                           />
                        </button>
                     </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
               );
            })}
            {!repository.workspaces.length && (
               <SidebarMenuSubItem>
                  <span className="text-muted-foreground flex h-7 items-center px-2 text-sm">
                     {tx('No workspace yet')}
                  </span>
               </SidebarMenuSubItem>
            )}
         </SidebarMenuSub>
      </SidebarMenuItem>
   ));
}

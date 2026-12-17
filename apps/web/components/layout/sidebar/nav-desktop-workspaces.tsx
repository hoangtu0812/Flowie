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
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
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
   if (!tree.repositories.length) {
      return (
         <SidebarMenuItem>
            <SidebarMenuButton onClick={openWorkspace}>
               <FolderPlus />
               <span>{tx('Add a code folder')}</span>
            </SidebarMenuButton>
         </SidebarMenuItem>
      );
   }
   return tree.repositories.map((repository, index) => (
      <SidebarMenuItem key={`${repository.name}-${index}`}>
         <SidebarMenuButton onClick={openWorkspace} title={repository.name}>
            {repository.owner ? (
               // The owner's GitHub picture, like Orca; the folder icon while it loads or offline.
               // VI: Ảnh GitHub của owner, giống Orca; icon thư mục khi đang tải hoặc offline.
               <Avatar className="size-4 rounded-sm">
                  <AvatarImage
                     src={`https://avatars.githubusercontent.com/${repository.owner}?s=64`}
                     alt=""
                  />
                  <AvatarFallback className="bg-transparent">
                     <FolderGit2 className="size-4" />
                  </AvatarFallback>
               </Avatar>
            ) : (
               <FolderGit2 />
            )}
            <span>{repository.name}</span>
         </SidebarMenuButton>
         <SidebarMenuSub className="mr-0 pr-0">
            {repository.workspaces.map((workspace) => {
               const state = STATES[workspace.state];
               const name = workspace.task
                  ? [workspace.task, workspace.title].filter(Boolean).join(' ')
                  : workspace.branch;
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
                           <span
                              aria-label={state ? tx(state.words) : undefined}
                              className={cn(
                                 'size-2 shrink-0 rounded-full',
                                 state?.dot ?? 'border border-transparent'
                              )}
                           />
                           <span className="truncate">{name}</span>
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

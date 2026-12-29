'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/navigation/messages.vi';
import { useApprovalsStore } from '@/features/approvals/approvals-store';
import { useChatStore } from '@/features/chat/chat-store';

import {
   SidebarGroup,
   SidebarGroupAction,
   SidebarGroupLabel,
   SidebarMenu,
   SidebarMenuBadge,
   SidebarMenuButton,
   SidebarMenuItem,
   SidebarSeparator,
} from '@/components/ui/sidebar';
import { useNotificationsStore } from '@/store/notifications-store';
import {
   isSidebarItemVisible,
   resolveOrder,
   SidebarItemKey,
   useSidebarPrefsStore,
} from '@/store/sidebar-prefs-store';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
   useDesktopWorkspace,
   useDesktopWorkspaces,
} from '@/features/navigation/use-desktop-workspace';
import { NavDesktopWorkspaces } from '@/components/layout/sidebar/nav-desktop-workspaces';
import {
   Bot,
   ClipboardCheck,
   FolderKanban,
   GitPullRequestArrow,
   Inbox,
   LifeBuoy,
   Mailbox,
   MessagesSquare,
   MonitorCog,
   Plus,
} from 'lucide-react';

/**
 * Personal sidebar entries in their default order; `url` is relative to the workspace slug.
 * VI: Các mục cá nhân của sidebar theo thứ tự mặc định; `url` tính từ slug workspace.
 */
const inboxItems = [
   { name: 'Inbox', url: '/inbox', icon: Inbox },
   { name: 'Chat', url: '/chat', icon: MessagesSquare },
   { name: 'Reviews', url: '/reviews', icon: GitPullRequestArrow },
   { name: 'Approvals', url: '/approvals', icon: ClipboardCheck },
   { name: 'Service Desk', url: '/service-desk', icon: LifeBuoy },
   { name: 'External requests', url: '/intake', icon: Mailbox },
   { name: 'My issues', url: '/my-issues', icon: FolderKanban },
   { name: 'Agent', url: '/agent', icon: Bot },
];

const ITEM_KEYS: Record<string, SidebarItemKey> = {
   'Inbox': 'inbox',
   'Chat': 'chat',
   'Reviews': 'reviews',
   'Approvals': 'approvals',
   'Service Desk': 'service-desk',
   'External requests': 'intake',
   'My issues': 'my-issues',
   'Agent': 'agent',
};

export function NavInbox() {
   const tx = useMessages(messages);
   const { orgId } = useParams<{ orgId: string }>();
   const { visibility, badgeStyle, order } = useSidebarPrefsStore();
   const { getUnreadCount, documentEvent } = useNotificationsStore();
   const loadApprovals = useApprovalsStore((state) => state.load);
   const waiting = useApprovalsStore((state) => state.approvals?.waiting.length ?? 0);
   const chatUnread = useChatStore((state) => state.unread);
   const [mounted, setMounted] = useState(false);
   useEffect(() => setMounted(true), []);
   // Flowie Desktop gathers everything about AI in a group of its own; from bridge version 4 the group
   // lists the workspaces on this computer instead of one entry that opens them.
   // VI: Flowie Desktop gom mọi thứ về AI vào một nhóm riêng; từ bridge version 4, nhóm liệt kê các
   // VI: workspace trên máy này thay cho một mục mở chúng.
   const openWorkspace = useDesktopWorkspace();
   const listsWorkspaces = useDesktopWorkspaces() !== undefined;

   useEffect(() => {
      void loadApprovals();
   }, [loadApprovals, orgId, documentEvent]);

   const unread = mounted ? getUnreadCount() : 0;
   const badges: Partial<Record<SidebarItemKey, number>> = {
      inbox: unread,
      chat: mounted ? chatUnread : 0,
      approvals: mounted ? waiting : 0,
   };

   const orderedItems = mounted
      ? resolveOrder(order.personal, inboxItems.map((item) => ITEM_KEYS[item.name]).filter(Boolean))
           .map((key) => inboxItems.find((item) => ITEM_KEYS[item.name] === key))
           .filter((item): item is (typeof inboxItems)[number] => Boolean(item))
      : inboxItems;

   const items = orderedItems.filter((item) => {
      if (!mounted) return true;
      const key = ITEM_KEYS[item.name];
      if (!key) return true;
      return isSidebarItemVisible(visibility[key], badges[key] ?? 0);
   });

   const isAi = (item: (typeof inboxItems)[number]) => item.name === 'Agent';
   const showItems = (shown: typeof items) =>
      shown.map((item) => {
         const badge = badges[ITEM_KEYS[item.name]] ?? 0;
         return (
            <SidebarMenuItem key={tx(item.name)}>
               <SidebarMenuButton asChild>
                  <Link href={`/${orgId}${item.url}`}>
                     <item.icon />
                     <span>{tx(item.name)}</span>
                  </Link>
               </SidebarMenuButton>
               {badge > 0 && (
                  <SidebarMenuBadge
                     className={
                        // A person is waiting for an answer, so Chat stands out. VI: Có người đang chờ trả lời nên Chat nổi hơn.
                        item.name === 'Chat' && badgeStyle === 'count'
                           ? 'rounded-full bg-primary text-primary-foreground peer-hover/menu-button:text-primary-foreground peer-data-[active=true]/menu-button:text-primary-foreground'
                           : 'text-muted-foreground'
                     }
                  >
                     {badgeStyle === 'count' ? (
                        badge > 99 ? (
                           '99+'
                        ) : (
                           badge
                        )
                     ) : (
                        <span className="size-1.5 rounded-full bg-muted-foreground inline-block" />
                     )}
                  </SidebarMenuBadge>
               )}
            </SidebarMenuItem>
         );
      });
   return (
      <>
         <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarMenu>
               {showItems(openWorkspace ? items.filter((item) => !isAi(item)) : items)}
            </SidebarMenu>
         </SidebarGroup>
         {openWorkspace && (
            <>
               <SidebarSeparator className="my-1" />
               <SidebarGroup>
                  <SidebarGroupLabel>AI Workspace</SidebarGroupLabel>
                  {listsWorkspaces && (
                     <SidebarGroupAction
                        title={tx('New workspace')}
                        aria-label={tx('New workspace')}
                        onClick={() => openWorkspace()}
                     >
                        <Plus />
                     </SidebarGroupAction>
                  )}
                  <SidebarMenu>
                     {listsWorkspaces ? (
                        <>
                           {showItems(items.filter(isAi))}
                           <NavDesktopWorkspaces openWorkspace={() => openWorkspace()} />
                        </>
                     ) : (
                        <>
                           <SidebarMenuItem>
                              <SidebarMenuButton onClick={() => openWorkspace()}>
                                 <MonitorCog />
                                 <span>{tx('On this computer')}</span>
                              </SidebarMenuButton>
                           </SidebarMenuItem>
                           {showItems(items.filter(isAi))}
                        </>
                     )}
                  </SidebarMenu>
               </SidebarGroup>
            </>
         )}
      </>
   );
}

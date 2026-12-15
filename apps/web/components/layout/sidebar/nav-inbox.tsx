'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/navigation/messages.vi';
import { useApprovalsStore } from '@/features/approvals/approvals-store';

import {
   SidebarGroup,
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
import { sandboxEnabled } from '@/lib/sandbox';
import { useDesktopWorkspace } from '@/features/navigation/use-desktop-workspace';
import {
   Bot,
   ClipboardCheck,
   FolderKanban,
   GitPullRequestArrow,
   Inbox,
   LifeBuoy,
   MonitorCog,
   SquareTerminal,
} from 'lucide-react';

/**
 * Personal sidebar entries in their default order; `url` is relative to the workspace slug.
 * VI: Các mục cá nhân của sidebar theo thứ tự mặc định; `url` tính từ slug workspace.
 */
const inboxItems = [
   { name: 'Inbox', url: '/inbox', icon: Inbox },
   { name: 'Reviews', url: '/reviews', icon: GitPullRequestArrow },
   { name: 'Approvals', url: '/approvals', icon: ClipboardCheck },
   { name: 'Service Desk', url: '/service-desk', icon: LifeBuoy },
   { name: 'My issues', url: '/my-issues', icon: FolderKanban },
   { name: 'Agent', url: '/agent', icon: Bot },
];

const ITEM_KEYS: Record<string, SidebarItemKey> = {
   'Inbox': 'inbox',
   'Reviews': 'reviews',
   'Approvals': 'approvals',
   'Service Desk': 'service-desk',
   'My issues': 'my-issues',
   'Agent': 'agent',
};

export function NavInbox() {
   const tx = useMessages(messages);
   const { orgId } = useParams<{ orgId: string }>();
   const { visibility, badgeStyle, order } = useSidebarPrefsStore();
   const { notifications, getUnreadCount } = useNotificationsStore();
   const loadApprovals = useApprovalsStore((state) => state.load);
   const waiting = useApprovalsStore((state) => state.approvals?.waiting.length ?? 0);
   // Notifications arrive newest first, so a new document event changes this id.
   // VI: Thông báo mới nhất đứng đầu, nên có sự kiện tài liệu mới thì id này đổi.
   const latestDocumentEvent = notifications.find((item) => item.entityType === 'document')?.id;
   const [mounted, setMounted] = useState(false);
   useEffect(() => setMounted(true), []);
   // Only people listed in SANDBOX_USERS see the Sandbox entry; it is not in Customize sidebar.
   // VI: Chỉ người có trong SANDBOX_USERS thấy mục Sandbox; mục này không có trong Tùy chỉnh thanh bên.
   const [sandbox, setSandbox] = useState(false);
   useEffect(() => {
      void sandboxEnabled().then(setSandbox);
   }, []);

   // Flowie Desktop gathers everything about AI in a group of its own.
   // VI: Flowie Desktop gom mọi thứ về AI vào một nhóm riêng.
   const openWorkspace = useDesktopWorkspace();

   useEffect(() => {
      void loadApprovals();
   }, [loadApprovals, orgId, latestDocumentEvent]);

   const unread = mounted ? getUnreadCount() : 0;
   const badges: Partial<Record<SidebarItemKey, number>> = {
      inbox: unread,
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
                  <SidebarMenuBadge className="text-muted-foreground">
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
   const sandboxItem = sandbox && (
      <SidebarMenuItem>
         <SidebarMenuButton asChild>
            <Link href={`/${orgId}/sandbox`}>
               <SquareTerminal />
               <span>{tx('Sandbox')}</span>
            </Link>
         </SidebarMenuButton>
      </SidebarMenuItem>
   );

   return (
      <>
         <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarMenu>
               {showItems(openWorkspace ? items.filter((item) => !isAi(item)) : items)}
               {!openWorkspace && sandboxItem}
            </SidebarMenu>
         </SidebarGroup>
         {openWorkspace && (
            <>
               <SidebarSeparator className="my-1" />
               <SidebarGroup>
                  <SidebarGroupLabel>AI Workspace</SidebarGroupLabel>
                  <SidebarMenu>
                     <SidebarMenuItem>
                        <SidebarMenuButton onClick={() => openWorkspace()}>
                           <MonitorCog />
                           <span>{tx('On this computer')}</span>
                        </SidebarMenuButton>
                     </SidebarMenuItem>
                     {showItems(items.filter(isAi))}
                     {sandboxItem}
                  </SidebarMenu>
               </SidebarGroup>
            </>
         )}
      </>
   );
}

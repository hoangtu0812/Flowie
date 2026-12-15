import { authenticatedFetch, workspaceSlugFromLocation } from '@/lib/workspaces';
import { responseData } from '@/lib/http';
import { loadCurrentUser } from '@/features/identity/current-user';
import { withBasePath } from '@/lib/base-path';

/**
 * What Flowie Desktop says about the workspaces on this computer. It names folders only by their last
 * part and each workspace by an id the app made; `state` is the agent that needs the person most.
 * VI: Những gì Flowie Desktop cho biết về các workspace trên máy này. Thư mục chỉ có phần tên cuối, mỗi
 * VI: workspace mang một id do app tạo; `state` là agent cần người dùng nhất.
 */
export type DesktopWorkspaceTree = {
   shown?: string;
   repositories: {
      name: string;
      workspaces: {
         id: string;
         task?: string;
         title?: string;
         branch: string;
         state: string;
         // From Flowie Desktop 0.13: the agent a session started with, and how many folders it uses.
         // VI: Từ Flowie Desktop 0.13: agent mà phiên bắt đầu, và số thư mục phiên dùng.
         agent?: string;
         folders?: number;
      }[];
   }[];
};

declare global {
   interface Window {
      /**
       * Only there in Flowie Desktop; installed copies may be older than this website.
       * VI: Chỉ có trong Flowie Desktop; bản đã cài có thể cũ hơn website này.
       */
      flowieDesktop?: {
         version: number;
         setUnreadCount?: (count: number) => void;
         show?: () => void;
         openWorkspace?: (task?: string) => void;
         /**
          * Version 4: the workspaces on this computer, read only, and where to show one.
          * VI: Version 4: các workspace trên máy này, chỉ đọc, và nơi hiện một workspace.
          */
         workspaces?: {
            onChange: (listener: (tree: DesktopWorkspaceTree) => void) => () => void;
            show: (id: string) => void;
            hide: () => void;
            setBounds: (
               box: { x: number; y: number; width: number; height: number } | null
            ) => void;
            /**
             * Version 5: the app opens the system's folder picker; the page never names a folder.
             * VI: Version 5: app mở hộp chọn thư mục của hệ điều hành; trang không bao giờ chỉ ra thư mục.
             */
            addFolder?: () => void;
         };
      };
   }
}

export async function showDesktopNotification(
   workspaceId: string,
   record: { id: string; userId: string; readAt?: string | null }
) {
   if (
      !('Notification' in window) ||
      Notification.permission !== 'granted' ||
      document.visibilityState !== 'hidden' ||
      record.readAt
   )
      return;
   const slug = workspaceSlugFromLocation();
   try {
      const user = await loadCurrentUser();
      if (user.id !== record.userId) return;
      const settings = await responseData<{ desktopEnabled: boolean }>(
         await authenticatedFetch(
            `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1'}/notifications/channels?${new URLSearchParams({ workspaceId })}`
         )
      );
      if (!settings.desktopEnabled || workspaceSlugFromLocation() !== slug) return;
      const notification = new Notification('Flowie', {
         body: 'You have a new notification.',
         tag: record.id,
      });
      notification.onclick = () => {
         window.focus();
         // Focus alone cannot bring back a window that Flowie Desktop hid in the tray.
         // VI: Chỉ focus thì không mở lại được cửa sổ mà Flowie Desktop đã ẩn về khay.
         window.flowieDesktop?.show?.();
         window.location.assign(withBasePath(`/${encodeURIComponent(slug ?? '')}/inbox`));
         notification.close();
      };
   } catch {
      /* Browser delivery cannot block the durable Inbox. */
   }
}

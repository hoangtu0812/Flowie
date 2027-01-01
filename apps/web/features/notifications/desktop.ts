import { authenticatedFetch, workspaceSlugFromLocation } from '@/lib/workspaces';
import { responseData } from '@/lib/http';
import { loadCurrentUser } from '@/features/identity/current-user';
import { withBasePath } from '@/lib/base-path';
import { isEmbedded } from '@/lib/embed';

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
      /**
       * The GitHub login owning the `origin` remote; absent elsewhere and in older apps.
       * VI: Login GitHub sở hữu remote `origin`; không có nếu ở nơi khác hoặc app cũ hơn.
       */
      owner?: string;
      workspaces: {
         id: string;
         task?: string;
         title?: string;
         branch: string;
         state: string;
      }[];
   }[];
};

/**
 * An answer from Flowie Desktop about its update, in both languages; `restart` asks Restart or Later.
 * VI: Câu trả lời của Flowie Desktop về bản cập nhật, bằng hai ngôn ngữ; `restart` hỏi Khởi động lại hay Để sau.
 */
export type DesktopUpdateNotice = {
   title: { vi: string; en: string };
   detail?: { vi: string; en: string };
   restart?: boolean;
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
         };
         /**
          * Version 5: the app's answers about its own updates, shown by this page instead of a system
          * dialog while a listener is registered, and the restart into a downloaded version.
          * VI: Version 5: câu trả lời của app về bản cập nhật của chính nó, do trang này hiện thay cho hộp
          * VI: thoại hệ thống khi còn listener, và việc khởi động lại lên bản đã tải.
          */
         updates?: {
            onNotice: (listener: (notice: DesktopUpdateNotice) => void) => () => void;
            restart: () => void;
         };
      };
   }
}

/** The account's own switch for browser notifications. VI: Công tắc thông báo trình duyệt của chính tài khoản. */
export const desktopNotificationsEnabled = async (workspaceId: string) =>
   (
      await responseData<{ desktopEnabled: boolean }>(
         await authenticatedFetch(
            `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1'}/notifications/channels?${new URLSearchParams({ workspaceId })}`
         )
      )
   ).desktopEnabled;

/**
 * Browser notification for a new Inbox row. A page inside another app is there for its chat, so it tells about messages only.
 * VI: Thông báo trình duyệt cho một dòng Inbox mới. Trang nằm trong app khác chỉ để chat, nên chỉ báo tin nhắn.
 */
export async function showDesktopNotification(
   workspaceId: string,
   record: { id: string; userId: string; readAt?: string | null }
) {
   if (
      isEmbedded() ||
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
      if (!(await desktopNotificationsEnabled(workspaceId)) || workspaceSlugFromLocation() !== slug)
         return;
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

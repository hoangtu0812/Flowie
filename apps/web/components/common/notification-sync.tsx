'use client';

import { loadCurrentWorkspace } from '@/lib/workspaces';
import { useNotificationsStore } from '@/store/notifications-store';
import { useParams } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Keeps notifications live for the whole workspace. It is separate from the sidebar because the
 * sidebar is not there in Settings or in a narrow window, and notifications must still arrive.
 * VI: Giữ thông báo luôn chạy trong cả workspace. Tách khỏi sidebar vì sidebar không có mặt ở Settings
 * VI: hoặc khi cửa sổ hẹp, mà thông báo vẫn phải đến.
 */
export function NotificationSync() {
   const { orgId } = useParams<{ orgId: string }>();
   const { loadNotifications, connectRealtime } = useNotificationsStore.getState();
   const unread = useNotificationsStore((state) => state.getUnreadCount());

   useEffect(() => {
      let disposed = false;
      let unsubscribe: () => void = () => undefined;
      void loadCurrentWorkspace()
         .then((workspace) => {
            if (disposed) return;
            void loadNotifications();
            unsubscribe = connectRealtime(workspace.id);
         })
         // The login page can render the workspace briefly while the session is
         // changing. The Inbox will retry after authentication succeeds.
         // VI: Trang đăng nhập có thể hiện workspace trong chốc lát khi phiên đang
         // VI: đổi. Inbox sẽ thử lại sau khi đăng nhập thành công.
         .catch(() => undefined);
      return () => {
         disposed = true;
         unsubscribe();
      };
   }, [connectRealtime, loadNotifications, orgId]);

   useEffect(() => {
      window.flowieDesktop?.setUnreadCount?.(unread);
   }, [unread]);
   // Signing out leaves the workspace, so the app icon must not keep the old number.
   // VI: Đăng xuất là rời workspace, nên biểu tượng app không được giữ số cũ.
   useEffect(() => () => window.flowieDesktop?.setUnreadCount?.(0), []);

   return null;
}

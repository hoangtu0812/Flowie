'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';

/**
 * Shows Flowie Desktop's answers about its own update as toasts in this page, instead of a system dialog.
 * "Ready, restart?" stays until answered; Restart goes back to the app, which still asks about unsaved
 * changes before it quits. Outside Flowie Desktop, or in an app older than bridge version 5, it does nothing.
 * VI: Hiện câu trả lời của Flowie Desktop về bản cập nhật bằng toast trong trang này, thay cho hộp thoại hệ thống.
 * VI: "Đã sẵn sàng, khởi động lại?" ở lại tới khi được trả lời; Khởi động lại chuyển về app, app vẫn hỏi về thay đổi
 * VI: chưa lưu trước khi thoát. Ngoài Flowie Desktop, hoặc app cũ hơn bridge version 5, thì không làm gì.
 */
export function DesktopUpdates() {
   useEffect(() => {
      const updates = window.flowieDesktop?.updates;
      if (!updates) return;
      return updates.onNotice(({ title, detail, restart }) => {
         const vi = useUiPreferencesStore.getState().locale === 'vi';
         const say = (text: { vi: string; en: string }) => (vi ? text.vi : text.en);
         const description = detail && say(detail);
         if (!restart) return void toast(say(title), { description });
         toast(say(title), {
            id: 'desktop-update',
            description,
            duration: Infinity,
            action: { label: vi ? 'Khởi động lại' : 'Restart', onClick: () => updates.restart() },
            cancel: { label: vi ? 'Để sau' : 'Later', onClick: () => undefined },
         });
      });
   }, []);
   return null;
}

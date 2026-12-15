import { useSyncExternalStore } from 'react';

const never = () => () => {};

/**
 * Opens the AI Workspace on this computer, or nothing outside a Flowie Desktop that has one. The
 * website can only ask: the app shows what it would do and a person decides there.
 * VI: Mở AI Workspace trên máy này, hoặc không có gì nếu không chạy trong Flowie Desktop đủ mới. Web chỉ
 * VI: gửi yêu cầu: app hiện việc sẽ làm và người dùng quyết định tại đó.
 */
export function useDesktopWorkspace() {
   return useSyncExternalStore(
      never,
      () => window.flowieDesktop?.openWorkspace,
      () => undefined
   );
}

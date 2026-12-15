import { useSyncExternalStore } from 'react';
import type { DesktopWorkspaceTree } from '@/features/notifications/desktop';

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

let tree: DesktopWorkspaceTree | undefined;
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;

function subscribe(listener: () => void) {
   listeners.add(listener);
   stop ??= window.flowieDesktop?.workspaces?.onChange((next) => {
      tree = next;
      for (const each of listeners) each();
   });
   return () => {
      listeners.delete(listener);
      if (listeners.size) return;
      stop?.();
      stop = undefined;
   };
}

/**
 * The workspaces on this computer and the bridge that shows them, or nothing outside a Flowie Desktop
 * with bridge version 4. The tree is undefined until the app first answers.
 * VI: Các workspace trên máy này và bridge để hiện chúng, hoặc không có gì nếu không chạy trong Flowie
 * VI: Desktop có bridge version 4. Cây là undefined cho tới khi app trả lời lần đầu.
 */
export function useDesktopWorkspaces() {
   const bridge = useSyncExternalStore(
      never,
      () => window.flowieDesktop?.workspaces,
      () => undefined
   );
   const current = useSyncExternalStore(
      bridge ? subscribe : never,
      () => tree,
      () => undefined
   );
   return bridge && { tree: current, ...bridge };
}

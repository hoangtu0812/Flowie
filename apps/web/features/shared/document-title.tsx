'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { documentTitle, pageTitle } from '@/lib/page-title';
import { workspaceKey } from '@/lib/workspace-route';
import { loadCurrentWorkspace } from '@/lib/workspaces';
import { useIssuesStore } from '@/store/issues-store';
import { useChatStore } from '@/features/chat/chat-store';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/shared/page-titles.vi';

type PageEntity = { path: string; name: string };

// The object name the current page registered, tied to the path that registered it.
// VI: Tên đối tượng trang hiện tại đã đăng ký, gắn với path đã đăng ký nó.
let current: PageEntity | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
   listeners.add(listener);
   return () => listeners.delete(listener);
};

/**
 * Names the object the page shows (issue, project, document…) in the tab title. Call it with the
 * name once the page's own data has loaded; the name only applies while the same path is open,
 * so a late answer of a previous page never renames the next one.
 * VI: Đặt tên đối tượng trang đang hiển thị (issue, dự án, tài liệu…) vào title tab. Gọi với tên khi
 * VI: dữ liệu của chính trang đã tải; tên chỉ có hiệu lực khi đúng path đó còn mở, nên câu trả lời
 * VI: muộn của trang trước không bao giờ đổi tên trang sau.
 */
export function usePageEntity(name: string | undefined) {
   const pathname = usePathname();
   useEffect(() => {
      if (!name) return;
      const entity = { path: pathname, name };
      current = entity;
      notify();
      return () => {
         if (current === entity) {
            current = undefined;
            notify();
         }
      };
   }, [pathname, name]);
}

const PUBLIC_SEGMENTS = new Set(['auth', 'admin', 'invitations', 'servicedesk', 'intake']);
const workspaceNames = new Map<string, Promise<string | undefined>>();

/**
 * Keeps the browser tab title in step with the page (`lib/page-title`). The workspace name is
 * cached per workspace key and refreshed after workspace edits. Team names come from loaded
 * teams, so only pages showing one object need `usePageEntity`. This `<title>` is the only one:
 * route metadata must not set a title, or Next puts its own back after this one (DTD-1898).
 * VI: Giữ title tab trình duyệt khớp với trang (`lib/page-title`). Tên workspace được cache theo
 * VI: khoá và cập nhật lại sau khi sửa. Tên team lấy từ danh sách đã tải, nên chỉ trang hiển thị
 * VI: một đối tượng mới cần `usePageEntity`. Chỉ có một `<title>` này: metadata của route không
 * VI: được đặt title, nếu không Next sẽ ghi đè lại title của nó (DTD-1898).
 */
export function DocumentTitle() {
   const pathname = usePathname() ?? '/';
   const tx = useMessages(messages);
   const entity = useSyncExternalStore(
      subscribe,
      () => current,
      () => undefined
   );
   const teams = useIssuesStore((state) => state.teams);
   const unread = useChatStore((state) => state.unread);
   const [workspace, setWorkspace] = useState<{ key: string; name?: string }>();
   const [workspaceVersion, setWorkspaceVersion] = useState(0);
   const key = workspaceKey(pathname);
   const inWorkspace = Boolean(key && !PUBLIC_SEGMENTS.has(key));

   useEffect(() => {
      const updated = () => {
         // Workspace names are cached by every visited id/alias; invalidate them together after edits.
         // VI: Tên workspace được cache theo từng id/alias đã mở; xóa cùng lúc sau chỉnh sửa.
         workspaceNames.clear();
         setWorkspaceVersion((version) => version + 1);
      };
      window.addEventListener('flowie:workspace-updated', updated);
      return () => window.removeEventListener('flowie:workspace-updated', updated);
   }, []);

   useEffect(() => {
      if (!key || !inWorkspace) return;
      let active = true;
      let pending = workspaceNames.get(key);
      if (!pending) {
         pending = loadCurrentWorkspace(key)
            .then((summary) => summary.name)
            .catch(() => {
               workspaceNames.delete(key);
               return undefined;
            });
         workspaceNames.set(key, pending);
      }
      void pending.then((name) => active && setWorkspace({ key, name }));
      return () => {
         active = false;
      };
   }, [key, inWorkspace, workspaceVersion]);

   const segments = pathname.split('/').filter(Boolean);
   const teamKey =
      segments[1] === 'team'
         ? segments[2]
         : segments[1] === 'settings' && segments[2] === 'teams'
           ? segments[3]
           : undefined;
   const team = teamKey
      ? teams.find((item) => item.identifier === teamKey || item.id === teamKey)?.name
      : undefined;
   const title = documentTitle(
      pageTitle(
         pathname,
         {
            workspace: workspace?.key === key ? workspace?.name : undefined,
            entity: entity?.path === pathname ? entity.name : team,
         },
         tx
      )
   );

   // Flowie Desktop and the phone app read the count of an embedded Chat from its title.
   // VI: Flowie Desktop và app điện thoại đọc số chưa đọc của Chat nhúng từ title này.
   return <title>{segments[1] === 'chat' && unread ? `(${unread}) ${title}` : title}</title>;
}

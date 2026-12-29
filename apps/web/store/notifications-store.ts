import { User } from '@/types/users';
import { authenticatedFetch, loadCurrentWorkspace } from '@/lib/workspaces';
import { useIssuesStore } from '@/store/issues-store';
import { toast } from 'sonner';
import { ApiRequestError, responseData } from '@/lib/http';
import { showDesktopNotification } from '@/features/notifications/desktop';
import { openNotificationStream } from '@/lib/notification-stream';
import { useChatStore } from '@/features/chat/chat-store';
import { loadCurrentUser } from '@/features/identity/current-user';
import {
   notificationType,
   readableTime,
   contentFor,
   fallbackUser,
   entityFallback,
   type InboxItem,
   type NativeNotification,
} from '@/features/inbox/notification-data';
export type { InboxItem, NotificationType } from '@/features/inbox/notification-data';
import type { NotificationType } from '@/features/inbox/notification-data';
let notificationLoadEpoch = 0;
/** How many notifications the Inbox asks for at a time. VI: Mỗi đợt Inbox xin bao nhiêu thông báo. */
const PAGE = 100;
import { create } from 'zustand';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

interface InboxView {
   showRead: boolean;
   unreadFirst: boolean;
   newestFirst: boolean;
}

interface NotificationsState {
   notifications: InboxItem[];
   selectedNotification: InboxItem | undefined;
   includeSnoozed: boolean;
   setIncludeSnoozed: (enabled: boolean) => void;
   /** The server filters and orders, because the browser holds one page only. */
   view: InboxView;
   setView: (view: Partial<InboxView>) => void;
   /** How far down the list has been asked for; a reload asks for all of it again. */
   limit: number;
   hasMore: boolean;
   loadMore: () => Promise<void>;
   /** Unread in the whole inbox, not only in the loaded pages. */
   unread: number;
   /** Changes when a document event arrives. VI: Đổi khi có sự kiện tài liệu tới. */
   documentEvent?: string;
   snooze: (id: string, minutes: number | null) => Promise<void>;
   loading: boolean;
   error?: string;
   scope?: string;
   loadNotifications: () => Promise<void>;
   connectRealtime: (workspaceId: string) => () => void;
   setSelectedNotification: (notification: InboxItem | undefined) => void;
   markAsRead: (id: string) => Promise<void>;
   markAllAsRead: () => Promise<void>;
   markAsUnread: (id: string) => void;
   deleteAll: () => Promise<void>;
   deleteRead: () => Promise<void>;
   deleteCompletedIssues: () => Promise<void>;
   getUnreadNotifications: () => InboxItem[];
   getReadNotifications: () => InboxItem[];
   getNotificationsByType: (type: NotificationType) => InboxItem[];
   getNotificationsByUser: (userId: string) => InboxItem[];
   getNotificationById: (id: string) => InboxItem | undefined;
   getUnreadCount: () => number;
}

export const useNotificationsStore = create<NotificationsState>((set, get) => {
   const request = async (path: string, init?: RequestInit) => {
      const [workspace, user] = await Promise.all([loadCurrentWorkspace(), loadCurrentUser()]);
      const scope = `${user.id}/${workspace.id}`;
      if (get().scope !== scope) throw new Error('Reload notifications before changing them.');
      const separator = path.includes('?') ? '&' : '?';
      const response = await authenticatedFetch(
         `${api}/notifications${path}${separator}workspaceId=${encodeURIComponent(workspace.id)}`,
         init
      );
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not update notifications.');
      }
      if (get().scope !== scope) throw new Error('Notification scope changed. Reload this view.');
      return response;
   };

   const updateItems = (apply: (item: InboxItem) => InboxItem | null) => {
      set((state) => {
         const notifications = state.notifications
            .map(apply)
            .filter((item): item is InboxItem => item !== null);
         const selected = state.selectedNotification
            ? (apply(state.selectedNotification) ?? undefined)
            : undefined;
         return { notifications, selectedNotification: selected };
      });
   };

   return {
      notifications: [],
      selectedNotification: undefined,
      includeSnoozed: false,
      setIncludeSnoozed: (includeSnoozed) => {
         set({ includeSnoozed, limit: PAGE });
         void get().loadNotifications();
      },
      view: { showRead: true, unreadFirst: false, newestFirst: true },
      setView: (view) => {
         set({ view: { ...get().view, ...view }, limit: PAGE });
         void get().loadNotifications();
      },
      limit: PAGE,
      hasMore: false,
      unread: 0,
      loadMore: async () => {
         if (get().loading || !get().hasMore) return;
         set({ limit: get().limit + PAGE });
         await get().loadNotifications();
      },
      snooze: async (id, minutes) => {
         await request(`/${id}/snooze`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ minutes }),
         });
         await get().loadNotifications();
      },
      loading: false,
      loadNotifications: async () => {
         const epoch = ++notificationLoadEpoch;
         set({ loading: true, error: undefined });
         try {
            const [workspace, profileResponse] = await Promise.all([
               loadCurrentWorkspace(),
               authenticatedFetch(`${api}/users/me`),
            ]);
            const profile = await responseData<User>(profileResponse);
            if (epoch !== notificationLoadEpoch) return;
            const scope = `${profile.id}/${workspace.id}`;
            if (get().scope !== scope)
               set({
                  notifications: [],
                  selectedNotification: undefined,
                  scope,
                  limit: PAGE,
                  hasMore: false,
                  unread: 0,
               });
            const { view, limit, includeSnoozed } = get();
            const response = await authenticatedFetch(
               `${api}/notifications?${new URLSearchParams({
                  workspaceId: workspace.id,
                  includeSnoozed: String(includeSnoozed),
                  limit: String(limit),
                  order: view.newestFirst ? 'newest' : 'oldest',
                  unreadFirst: String(view.unreadFirst),
                  unreadOnly: String(!view.showRead),
               })}`
            );
            const meta = response.ok
               ? (
                    (await response.clone().json()) as {
                       meta?: { unread: number; hasMore: boolean };
                    }
                 ).meta
               : undefined;
            const native = await responseData<NativeNotification[]>(response);
            if (epoch !== notificationLoadEpoch || get().scope !== scope) return;
            const issuesById = new Map(
               useIssuesStore.getState().issues.map((issue) => [issue.id, issue])
            );
            const notifications = native.map((notification) => {
               const issue =
                  useIssuesStore.getState().accountId === profile.id &&
                  useIssuesStore.getState().workspaceId === workspace.id &&
                  notification.entityType === 'issue'
                     ? issuesById.get(notification.entityId)
                     : undefined;
               const actor = notification.data?.actor as Partial<User> | undefined;
               // Work an MCP agent did with a person's token names the agent next to them.
               // VI: Việc agent MCP làm bằng token của một người sẽ ghi tên agent cạnh người đó.
               const agent = notification.data?.agent as { name?: string } | undefined;
               return {
                  ...(issue ?? entityFallback(notification)),
                  id: notification.id,
                  content: contentFor(notification),
                  type: notificationType(notification.type),
                  user: {
                     ...fallbackUser(),
                     ...actor,
                     // Notifications stored before the API kept an MCP actor's picture have
                     // no avatarUrl; the user's avatar endpoint still serves it, and a 404
                     // there falls back to initials.
                     // VI: Thông báo lưu trước khi API giữ ảnh của actor MCP không có
                     // avatarUrl; endpoint avatar của user vẫn trả ảnh, còn 404 thì về
                     // chữ viết tắt.
                     ...(actor?.id && !actor.avatarUrl
                        ? { avatarUrl: `/users/${encodeURIComponent(actor.id)}/avatar` }
                        : {}),
                     ...(agent?.name && actor?.name
                        ? { name: `${actor.name} · ${agent.name}` }
                        : {}),
                  } as User,
                  timestamp: readableTime(notification.createdAt),
                  notificationCreatedAt: notification.createdAt,
                  snoozedUntil: notification.snoozedUntil,
                  entityType: notification.entityType,
                  entityId: notification.entityId,
                  entityPath:
                     typeof notification.data?.entityPath === 'string'
                        ? notification.data.entityPath
                        : undefined,
                  read: Boolean(notification.readAt),
               };
            });
            const selected = get().selectedNotification;
            set({
               notifications,
               // The open one can be past the loaded pages; it stays open then.
               // VI: Mục đang mở có thể nằm ngoài các trang đã tải; khi đó vẫn để mở.
               selectedNotification:
                  notifications.find((item) => item.id === selected?.id) ??
                  (meta?.hasMore ? selected : undefined),
               hasMore: Boolean(meta?.hasMore),
               unread: meta?.unread ?? notifications.filter((item) => !item.read).length,
               loading: false,
            });
         } catch (error) {
            if (epoch !== notificationLoadEpoch) return;
            const lostAccess =
               error instanceof ApiRequestError && [401, 403].includes(error.status);
            set({
               ...(lostAccess
                  ? {
                       notifications: [],
                       selectedNotification: undefined,
                       scope: undefined,
                       hasMore: false,
                       unread: 0,
                    }
                  : {}),
               loading: false,
               error: error instanceof Error ? error.message : 'Could not load notifications.',
            });
         }
      },
      connectRealtime: (workspaceId) => {
         if (typeof window === 'undefined') return () => undefined;
         const chat = useChatStore.getState();
         void chat.connect(workspaceId).catch(() => undefined);
         return openNotificationStream(workspaceId, {
            onChat: chat.onEvent,
            onConnection: (open) => {
               chat.setOnline(open);
               // The first read may have failed while the server was away. VI: Lần đọc đầu có thể đã lỗi khi máy chủ chưa sẵn sàng.
               if (open && useChatStore.getState().workspaceId !== workspaceId)
                  void chat.connect(workspaceId).catch(() => undefined);
            },
            onReconnect: () => {
               chat.reconnected();
               set({ documentEvent: `reconnect-${Date.now()}` });
               void get().loadNotifications();
            },
            onNotification: (notification) => {
               if (notification?.entityType === 'document') set({ documentEvent: notification.id });
               void get().loadNotifications();
               // Chat tells about a mention itself, a few seconds earlier and with a link to it.
               // VI: Chat tự báo khi được nhắc, sớm hơn vài giây và có link tới tin.
               if (notification && notification.entityType !== 'chat')
                  void showDesktopNotification(workspaceId, notification);
            },
         });
      },
      setSelectedNotification: (notification) => set({ selectedNotification: notification }),
      markAsRead: async (id) => {
         try {
            await request(`/${id}/read`, { method: 'POST' });
            const { notifications, selectedNotification } = get();
            const item =
               notifications.find((entry) => entry.id === id) ??
               (selectedNotification?.id === id ? selectedNotification : undefined);
            if (item && !item.read) set({ unread: Math.max(0, get().unread - 1) });
            updateItems((notification) =>
               notification.id === id ? { ...notification, read: true } : notification
            );
         } catch (error) {
            toast.error(
               error instanceof Error ? error.message : 'Could not mark notification as read.'
            );
         }
      },
      markAllAsRead: async () => {
         try {
            await request('/read-all', { method: 'POST' });
            updateItems((notification) => ({ ...notification, read: true }));
            set({ unread: 0 });
         } catch (error) {
            toast.error(
               error instanceof Error ? error.message : 'Could not mark notifications as read.'
            );
         }
      },
      markAsUnread: (id) =>
         updateItems((notification) =>
            notification.id === id ? { ...notification, read: false } : notification
         ),
      deleteAll: async () => {
         try {
            await request('', { method: 'DELETE' });
            set({ notifications: [], selectedNotification: undefined, hasMore: false, unread: 0 });
         } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not delete notifications.');
         }
      },
      deleteRead: async () => {
         try {
            await request('/read', { method: 'DELETE' });
            updateItems((notification) => (notification.read ? null : notification));
            await get().loadNotifications();
         } catch (error) {
            toast.error(
               error instanceof Error ? error.message : 'Could not delete read notifications.'
            );
         }
      },
      deleteCompletedIssues: async () => {
         try {
            await request('/completed-issues', { method: 'DELETE' });
            // Only the server knows which of the notifications past this page are finished.
            // VI: Chỉ server biết thông báo nào ngoài trang này đã xong.
            set({ selectedNotification: undefined });
            await get().loadNotifications();
         } catch (error) {
            toast.error(
               error instanceof Error ? error.message : 'Could not delete completed notifications.'
            );
         }
      },
      getUnreadNotifications: () =>
         get().notifications.filter((notification) => !notification.read),
      getReadNotifications: () => get().notifications.filter((notification) => notification.read),
      getNotificationsByType: (type) =>
         get().notifications.filter((notification) => notification.type === type),
      getNotificationsByUser: (userId) =>
         get().notifications.filter((notification) => notification.user.id === userId),
      getNotificationById: (id) =>
         get().notifications.find((notification) => notification.id === id),
      getUnreadCount: () => get().unread,
   };
});

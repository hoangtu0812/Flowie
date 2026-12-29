import { authenticatedFetch } from './workspaces';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export type StreamNotification = {
   id: string;
   userId: string;
   readAt?: string | null;
   entityType?: string;
   entityId?: string;
};

/**
 * Something changed in a chat; it names what changed and the app reads it through the API.
 * VI: Có thay đổi trong chat; sự kiện chỉ nêu cái gì đổi, app đọc nội dung qua API.
 */
export type ChatEvent = {
   type: string;
   conversationId: string;
   messageId?: string;
   seq?: number;
   authorId?: string;
   userId?: string;
   muted?: boolean;
   mentioned?: boolean;
};

/**
 * Keeps one socket to the notification stream of a workspace, reconnecting with growing delays.
 * `onReconnect` fires after a dropped connection returns, because anything sent during the gap is
 * lost and the REST data must be read again. Returns a function that closes the socket for good.
 * VI: Giữ một socket tới luồng thông báo của workspace, tự kết nối lại với thời gian chờ tăng dần.
 * VI: `onReconnect` chạy khi kết nối bị rớt đã trở lại, vì tin gửi trong lúc rớt bị mất và phải đọc
 * VI: lại dữ liệu REST. Trả về hàm đóng hẳn socket.
 */
export function openNotificationStream(
   workspaceId: string,
   handlers: {
      onNotification: (notification?: StreamNotification) => void;
      onReconnect: () => void;
      /** A document's comments changed (DTD-1070). VI: Comment của một tài liệu đã thay đổi. */
      onDocumentComments?: (documentId: string) => void;
      onChat?: (event: ChatEvent) => void;
      /** The socket opened or closed. VI: Socket vừa mở hoặc vừa đóng. */
      onConnection?: (open: boolean) => void;
   }
) {
   let closed = false;
   let socket: WebSocket | undefined;
   let reconnectTimer: number | undefined;
   let heartbeatTimer: number | undefined;
   let attempt = 0;
   let connected = false;

   const connect = () => {
      const stream = new URL(`${api}/notifications/stream`);
      stream.protocol = stream.protocol === 'https:' ? 'wss:' : 'ws:';
      stream.searchParams.set('workspaceId', workspaceId);
      socket = new WebSocket(stream);
      socket.onopen = () => {
         attempt = 0;
         handlers.onConnection?.(true);
         if (connected) handlers.onReconnect();
         connected = true;
         heartbeatTimer = window.setInterval(() => {
            if (socket?.readyState === WebSocket.OPEN) socket.send('ping');
         }, 25_000);
      };
      socket.onmessage = (event) => {
         if (event.data === 'pong') return;
         try {
            const payload = JSON.parse(event.data) as {
               type?: string;
               notification?: StreamNotification;
               documentId?: string;
            };
            if (payload.type === 'notification.created')
               handlers.onNotification(payload.notification);
            else if (payload.type === 'document.comment.changed' && payload.documentId)
               handlers.onDocumentComments?.(payload.documentId);
            else if (payload.type?.startsWith('chat.')) handlers.onChat?.(payload as ChatEvent);
         } catch {
            // Ignore malformed data; the durable REST list remains the source of truth.
            // VI: Bỏ qua dữ liệu lỗi; danh sách REST vẫn là nguồn dữ liệu chính.
         }
      };
      socket.onclose = () => {
         if (heartbeatTimer) window.clearInterval(heartbeatTimer);
         if (!closed) {
            handlers.onConnection?.(false);
            const delay = Math.min(30_000, 1_000 * 2 ** attempt++);
            // The server closes the socket when the access cookie ends, about every 15 minutes, and
            // refuses a new one until an API call has renewed the cookie.
            // VI: Máy chủ đóng socket khi cookie truy cập hết hạn, khoảng 15 phút một lần, và từ chối
            // VI: socket mới cho tới khi một lời gọi API đã làm mới cookie.
            reconnectTimer = window.setTimeout(() => {
               void authenticatedFetch(`${api}/users/me`)
                  .catch(() => undefined)
                  .then(() => {
                     if (!closed) connect();
                  });
            }, delay);
         }
      };
   };
   connect();
   return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      socket?.close();
   };
}

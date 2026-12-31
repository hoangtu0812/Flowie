import { workspaceSlugFromLocation } from '@/lib/workspaces';
import { desktopNotificationsEnabled } from '@/features/notifications/desktop';
import { withBasePath } from '@/lib/base-path';
import { isEmbedded } from '@/lib/embed';
import { messageText } from '@/features/shared/messages';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';
import type { ChatEvent } from '@/lib/notification-stream';
import { getConversation } from './chat-api';
import { conversationTitle } from './chat-text';
import { messages } from './messages.vi';

/** Whether the person is looking at Flowie right now. VI: Người dùng có đang nhìn vào Flowie hay không. */
export const isWatching = () => document.visibilityState === 'visible' && document.hasFocus();

/**
 * Browser notification for a direct message or a mention, while Flowie is not in front. It names the
 * chat and the person and never the text, like every Flowie notification outside the app. Ordinary
 * group messages only raise the unread count. Several open tabs share one notification by its tag.
 * VI: Thông báo trình duyệt cho tin nhắn riêng hoặc khi được nhắc, lúc Flowie không ở phía trước. Chỉ nêu
 * VI: cuộc trò chuyện và người gửi, không kèm nội dung, như mọi thông báo của Flowie ra ngoài app. Tin
 * VI: thường trong nhóm chỉ tăng số chưa đọc. Nhiều tab cùng mở dùng chung một thông báo nhờ tag.
 */
export async function showChatNotification(workspaceId: string, event: ChatEvent, me?: string) {
   if ((event.muted && !event.mentioned) || isWatching()) return;
   if (!('Notification' in window) || Notification.permission !== 'granted') return;
   const slug = workspaceSlugFromLocation();
   try {
      const conversation = await getConversation(event.conversationId);
      if (conversation.kind === 'group' && !event.mentioned) return;
      // Flowie Desktop grants the permission by its own switch. VI: Desktop cấp quyền theo công tắc của nó.
      if (!isEmbedded() && !(await desktopNotificationsEnabled(workspaceId))) return;
      if (workspaceSlugFromLocation() !== slug) return;
      const { locale } = useUiPreferencesStore.getState();
      const author = conversation.members.find(({ id }) => id === event.authorId)?.name ?? '';
      const notification = new Notification(conversationTitle(conversation, me), {
         body:
            conversation.kind === 'direct'
               ? messageText(locale, messages, 'Sent you a message')
               : messageText(locale, messages, '{name} mentioned you', { name: author }),
         tag: event.messageId,
      });
      notification.onclick = () => {
         window.focus();
         window.flowieDesktop?.show?.();
         window.location.assign(
            withBasePath(
               `/${encodeURIComponent(slug ?? '')}/chat/${event.conversationId}?message=${event.messageId}`
            )
         );
         notification.close();
      };
   } catch {
      // The unread count still shows the message. VI: Số chưa đọc vẫn cho thấy có tin.
   }
}

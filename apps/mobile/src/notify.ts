// Notifications on the phone, after Orca's mobile notifications: a new request for the person (a
// permission card or a bot's question) and, if chosen, a finished or failed turn, shown while the app
// is not in front. Tapping one opens that chat. They come from the live link, so they arrive while the
// system keeps the app running; there is no push service between the computer and the phone.
// VI: Thông báo trên điện thoại, theo thông báo mobile của Orca: yêu cầu mới cần người dùng (thẻ xin quyền hay câu
// VI: hỏi của bot) và, nếu chọn, lượt đã xong hay bị lỗi, hiện khi app không ở phía trước. Bấm vào thì mở đúng chat
// VI: đó. Chúng đến từ kết nối trực tiếp, nên đến khi hệ điều hành còn giữ app chạy; không có dịch vụ push nào giữa
// VI: máy tính và điện thoại.
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import { needKey, type NeedItem } from './protocol';
import { getState, navigate, watchNews } from './store';
import { openPlace } from './screens';
import { AGENT_NAMES } from './ui';

const keyOf = needKey;

async function show(
   title: string,
   body: string,
   data: { hostId: string; worktreeId?: string; chatId?: string; ptyId?: string; title?: string }
) {
   if (AppState.currentState === 'active') return;
   await Notifications.scheduleNotificationAsync({ content: { title, body, data }, trigger: null }).catch(() => {});
}

export async function startNotifications() {
   Notifications.setNotificationHandler({
      handleNotification: async () => ({
         shouldShowBanner: true,
         shouldShowList: true,
         shouldPlaySound: true,
         shouldSetBadge: false,
      }),
   });
   await Notifications.requestPermissionsAsync().catch(() => undefined);
   Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as {
         hostId?: string;
         worktreeId?: string;
         chatId?: string;
         ptyId?: string;
         title?: string;
      };
      // A terminal agent's request opens its terminal. VI: Yêu cầu của agent trong terminal mở đúng terminal đó.
      if (data.hostId && data.ptyId) navigate({ name: 'terminal', hostId: data.hostId, ptyId: data.ptyId, title: data.title ?? 'Terminal' });
      else if (data.hostId && data.worktreeId) openPlace(data.hostId, data.worktreeId, data.chatId);
   });
   watchNews(
      (hostId, before, after) => {
         if (!before || !getState().settings.notify.needs) return;
         const known = new Set(before.needs.map(keyOf));
         for (const need of after.needs) {
            if (known.has(keyOf(need))) continue;
            if (need.kind === 'approval') {
               void show(`${AGENT_NAMES[need.agent] ?? need.agent} cần bạn · ${need.worktree}`, need.detail || `Dùng ${need.tool}?`, {
                  hostId,
                  worktreeId: need.worktreeId,
                  chatId: need.chatId,
               });
            } else if (need.kind === 'terminal') {
               void show(`${AGENT_NAMES[need.agent] ?? need.agent} cần bạn · ${need.worktree}`, need.detail || 'Agent trong terminal đang chờ duyệt.', {
                  hostId,
                  ptyId: need.ptyId,
                  title: need.worktree,
               });
            } else {
               const bot = after.bots.find(({ id }) => id === need.botId);
               void show(`${need.bot} hỏi bạn`, need.ask, {
                  hostId,
                  worktreeId: bot ? `bot::${bot.folder}` : '',
                  chatId: need.chatId,
               });
            }
         }
      },
      (hostId, result) => {
         const { notify } = getState().settings;
         if (result.failed ? !notify.failed : !notify.done) return;
         void show(
            `${AGENT_NAMES[result.agent] ?? result.agent} ${result.failed ? 'bị lỗi' : 'đã xong'} · ${result.worktree}`,
            result.text || (result.failed ? 'Lượt vừa rồi bị lỗi.' : 'Đã xong.'),
            { hostId, worktreeId: result.worktreeId, chatId: result.chatId }
         );
      }
   );
}

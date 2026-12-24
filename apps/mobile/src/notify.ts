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
import { toTell } from './places';
import { needKey } from './protocol';
import { getState, navigate, openPlace, watchNews } from './store';
import { AGENT_NAMES } from './ui';

async function show(
   title: string,
   body: string,
   data: { hostId: string; worktreeId?: string; chatId?: string; ptyId?: string; title?: string }
) {
   if (AppState.currentState === 'active') return;
   await Notifications.scheduleNotificationAsync({ content: { title, body, data }, trigger: null }).catch(() => {});
}

// Requests that came while their computer was in use, by computer. VI: Yêu cầu đến khi máy tính đang được dùng, theo từng máy.
const held = new Map<string, ReadonlySet<string>>();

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
         const { needs, quiet } = getState().settings.notify;
         if (!before || !needs) return;
         const now = toTell(before.needs, after.needs, held.get(hostId) ?? new Set<string>(), quiet && !!after.inUse, needKey);
         held.set(hostId, now.held);
         for (const need of now.tell) {
            if (need.kind === 'approval') {
               void show(`${AGENT_NAMES[need.agent] ?? need.agent} needs you · ${need.worktree}`, need.detail || `Use ${need.tool}?`, {
                  hostId,
                  worktreeId: need.worktreeId,
                  chatId: need.chatId,
               });
            } else if (need.kind === 'terminal') {
               void show(`${AGENT_NAMES[need.agent] ?? need.agent} needs you · ${need.worktree}`, need.detail || 'Terminal agent needs approval.', {
                  hostId,
                  ptyId: need.ptyId,
                  title: need.worktree,
               });
            } else {
               const bot = after.bots.find(({ id }) => id === need.botId);
               void show(`${need.bot} has a question`, need.ask, {
                  hostId,
                  worktreeId: bot ? `bot::${bot.folder}` : '',
                  chatId: need.chatId,
               });
            }
         }
      },
      (hostId, result) => {
         const { settings, homes } = getState();
         const { notify } = settings;
         // Nothing waits after a finished turn, so it is not told later. VI: Lượt đã xong không chờ gì, nên không báo sau.
         if (notify.quiet && homes[hostId]?.inUse) return;
         if (result.failed ? !notify.failed : !notify.done) return;
         void show(
            `${AGENT_NAMES[result.agent] ?? result.agent} ${result.failed ? 'failed' : 'finished'} · ${result.worktree}`,
            result.text || (result.failed ? 'Last turn failed.' : 'Done.'),
            { hostId, worktreeId: result.worktreeId, chatId: result.chatId }
         );
      }
   );
}

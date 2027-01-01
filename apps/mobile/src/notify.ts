// Notifications on the phone: a new request for the person
// (a permission card) and, if chosen, a finished or failed turn, shown while the app
// is not in front. Tapping one opens that chat. They come from the live link, so they arrive while the
// system keeps the app running; there is no push service between the computer and the phone.
// VI: Thông báo trên điện thoại: yêu cầu mới cần người dùng (thẻ xin
// VI: quyền) và, nếu chọn, lượt đã xong hay bị lỗi, hiện khi app không ở phía trước. Bấm vào thì mở đúng chat
// VI: đó. Chúng đến từ kết nối trực tiếp, nên đến khi hệ điều hành còn giữ app chạy; không có dịch vụ push nào giữa
// VI: máy tính và điện thoại.
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { buzz } from './haptics';
import { askTitle, canAnswerFromNotification, hasOwnTitle, isCommand, toTell, whereAt, whereOf, whereWords } from './places';
import { say } from './flows';
import { CLOSED, needKey } from './protocol';
import { cardOf } from './room';
import { call, getState, navigate, openPlace, openRoom, refresh, show as showTab, toast, watchNews } from './store';
import { AGENT_NAMES } from './ui';
import { t, w } from './words';

type Place = { hostId: string; worktreeId?: string; chatId?: string; ptyId?: string; title?: string; approvalId?: string; runId?: string; desk?: string; card?: string; job?: string };

async function show(title: string, body: string, data: Place) {
   if (AppState.currentState === 'active') return;
   const categoryIdentifier = data.approvalId ? PERMISSION : undefined;
   await Notifications.scheduleNotificationAsync({ content: { title, body, data, categoryIdentifier }, trigger: null }).catch(() => {});
}

// Allow and Deny on a permission's notification, in the app's language. Allow opens the app, so the phone must be unlocked
// first and a computer that was let go is reached again; Deny is sent without opening it, as it can do no harm.
// VI: Allow và Deny trên thông báo xin quyền, theo ngôn ngữ của app. Allow mở app, nên điện thoại phải được mở khoá trước và
// VI: máy tính đã ngắt được kết nối lại; Deny được gửi mà không mở app, vì từ chối thì không gây hại.
const PERMISSION = 'permission';
export const nameActions = () =>
   void Notifications.setNotificationCategoryAsync(PERMISSION, [
      { identifier: 'allow', buttonTitle: t('Allow'), options: { opensAppToForeground: true, isAuthenticationRequired: true } },
      { identifier: 'deny', buttonTitle: t('Deny'), options: { opensAppToForeground: false } },
   ]).catch(() => {});

const open = (data: Place) => {
   // A terminal agent's request opens its terminal. VI: Yêu cầu của agent trong terminal mở đúng terminal đó.
   if (data.desk) openRoom(data.hostId, data.desk, data.card, data.job);
   else if (data.ptyId) showTab({ name: 'terminal', hostId: data.hostId, ptyId: data.ptyId, title: data.title ?? '' });
   else if (data.worktreeId && data.runId) navigate({ name: 'flow', hostId: data.hostId, worktreeId: data.worktreeId, runId: data.runId });
   else if (data.worktreeId) openPlace(data.hostId, data.worktreeId, data.chatId);
};

// Whether the computer can be asked now, or within ten seconds as the app comes back.
// VI: Máy tính có hỏi được ngay không, hoặc trong mười giây khi app quay lại.
async function reached(hostId: string) {
   for (let tries = 0; tries < 20; tries += 1) {
      if (getState().loaded && getState().status[hostId] === 'online') return true;
      await new Promise((done) => setTimeout(done, 500));
   }
   return false;
}

async function answer(data: Place, decision: 'allow' | 'deny') {
   const online = await reached(data.hostId);
   // The lock may have been turned on since this was shown: then only the app answers.
   // VI: Khoá app có thể đã bật sau khi thông báo hiện: khi đó chỉ trả lời trong app.
   if (getState().settings.lock.on) return open(data);
   const said = (words: string, more = '') => {
      if (AppState.currentState === 'active') toast(more ? `${words} ${more}` : words);
      else void show(words, more, { ...data, approvalId: undefined });
   };
   try {
      if (!online) throw new Error(t('Not connected.'));
      await call(data.hostId, 'chat.answer', data.chatId, data.approvalId, { decision });
      refresh(data.hostId, 0);
      if (decision === 'allow') said(t('Allowed'));
   } catch (cause) {
      if ((cause as Error).message === CLOSED) return said(t('This request was already answered or has ended.'));
      said(t('Your answer was not sent.'), t('Open the chat to answer it.'));
      if (decision === 'allow') open(data);
   }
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
   // A tap that starts the app can come before anything listens, so the last one is read too, and each is followed once.
   // VI: Lần chạm làm mở app có thể đến trước khi có gì lắng nghe, nên đọc cả lần chạm gần nhất, và mỗi lần chỉ xử lý một lần.
   const followed = new Set<string>();
   const follow = (response: Notifications.NotificationResponse) => {
      const { identifier, content } = response.notification.request;
      const data = content.data as Partial<Place>;
      if (!data.hostId || followed.has(identifier)) return;
      followed.add(identifier);
      const { actionIdentifier: action } = response;
      if (data.approvalId && (action === 'allow' || action === 'deny')) {
         // Android leaves a notification up after one of its buttons is used. VI: Android vẫn giữ thông báo sau khi bấm nút của nó.
         void Notifications.dismissNotificationAsync(identifier).catch(() => {});
         void answer(data as Place, action);
      } else open(data as Place);
   };
   Notifications.addNotificationResponseReceivedListener(follow);
   const started = Notifications.getLastNotificationResponse();
   if (started) follow(started);
   Notifications.clearLastNotificationResponse();
   // iOS asks only once, so it asks when the first news of a paired computer is here and the person knows what the app is for.
   // VI: iOS chỉ hỏi một lần, nên hỏi khi đã có tin đầu tiên từ một máy đã ghép, lúc người dùng biết app dùng để làm gì.
   const ask = () => Notifications.requestPermissionsAsync().catch(() => undefined);
   const later = Platform.OS === 'ios';
   if (!later) await ask();
   watchNews(
      (hostId, before, after) => {
         if (later && !before) void ask();
         // While the app is open the phone says it with a tap of its motor. VI: Khi app đang mở, điện thoại báo bằng một cú rung nhẹ.
         if (before && after.needs.some((need) => !before.needs.some((one) => needKey(one) === needKey(need)))) buzz();
         const { needs, quiet } = getState().settings.notify;
         if (!before || !needs) return;
         const now = toTell(before.needs, after.needs, held.get(hostId) ?? new Set<string>(), quiet && !!after.inUse, needKey);
         held.set(hostId, now.held);
         for (const need of now.tell) {
            // A job of a PM is answered on its card in the room. VI: Việc của PM thì trả lời trên thẻ của nó trong phòng.
            const card = cardOf(after, need);
            const room = card;
            const where = whereWords(whereOf(after, need), need.kind === 'flow' ? '' : need.worktree);
            if (need.kind === 'flow') {
               void show(t(card ? w('The PM needs you · {0}') : w('A flow needs you · {0}'), need.task), say(need.detail), { hostId, worktreeId: need.worktreeId, runId: need.runId, ...room });
            } else if (need.kind === 'approval') {
               void show(t('{0} needs you · {1}', AGENT_NAMES[need.agent] ?? need.agent, where), need.detail && (isCommand(need.tool) || !hasOwnTitle(need.tool)) ? need.detail : askTitle(need.tool, need.detail), {
                  hostId,
                  worktreeId: need.worktreeId,
                  chatId: need.chatId,
                  ...room,
                  approvalId: canAnswerFromNotification(need, getState().settings.lock.on) ? need.approvalId : undefined,
               });
            } else {
               void show(t('{0} needs you · {1}', AGENT_NAMES[need.agent] ?? need.agent, where), need.detail || t('Terminal agent needs approval'), {
                  hostId,
                  ptyId: need.ptyId,
                  title: need.worktree,
               });
            }
         }
      },
      (hostId, result) => {
         const { settings, homes } = getState();
         const { notify } = settings;
         // Nothing waits after a finished turn, so it is not told later. VI: Lượt đã xong không chờ gì, nên không báo sau.
         if (notify.quiet && homes[hostId]?.inUse) return;
         if (result.told || (result.failed ? !notify.failed : !notify.done)) return;
         void show(
            t(result.failed ? w('{0} failed · {1}') : result.room ? w('{0} wrote to you · {1}') : w('{0} finished · {1}'), result.room ? 'PM' : AGENT_NAMES[result.agent] ?? result.agent, whereWords(whereAt(homes[hostId], result.worktreeId), result.worktree)),
            result.text || (result.failed ? t('Last turn failed.') : t('Done')),
            { hostId, worktreeId: result.worktreeId, chatId: result.chatId, desk: result.room }
         );
      }
   );
}

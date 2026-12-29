// Shows the notice live.ts decides on, through Android's service for it (modules/flowie-live); an iPhone has nothing like it. The service starts only
// while the app is on the screen, as Android allows no other time, so work that begins after the app was left is not followed.
// VI: Hiện thông báo mà live.ts quyết định, qua dịch vụ của Android dành cho nó (modules/flowie-live); iPhone không có gì tương đương. Dịch vụ chỉ bắt
// VI: đầu khi app đang trên màn hình, vì Android không cho lúc khác, nên việc bắt đầu sau khi rời app thì không được theo dõi.
import { requireOptionalNativeModule } from 'expo';
import { AppState } from 'react-native';
import { LOST_MS, noticeOf, type Past } from './live';
import { getState, hostName, pulse, setSettings, subscribe, type State } from './store';
import { t } from './words';

type Told = 'onTick' | 'onOff' | 'onAway';
const native = requireOptionalNativeModule<{
   show: (open: string, text: string, see: string, off: string, channel: string, start: boolean) => void;
   hide: () => void;
   addListener: (event: Told, heard: () => void) => void;
}>('FlowieLive');

export function startLive() {
   if (!native) return;
   let past: Past = { lostAt: {} };
   // Put away with a swipe: not shown again until the app is opened. VI: Đã bị vuốt bỏ: không hiện lại tới khi mở app.
   let away = false;
   let shown = false;
   let seen: State | undefined;
   const look = () => {
      const now = getState();
      seen = now;
      const front = AppState.currentState === 'active';
      const made = noticeOf(now.hosts.map((host) => ({ id: host.id, name: hostName(host), status: now.status[host.id], home: now.homes[host.id], started: now.started[host.id] })), past, Date.now());
      past = made.past;
      if (made.notice && now.settings.notify.live && !away) native.show(made.notice.open, made.notice.text, made.notice.asks ? t('See what needs you') : '', t('Turn off'), t('Progress while agents work'), front);
      else if (shown) native.hide();
      shown = !!made.notice && now.settings.notify.live && !away;
   };
   subscribe(() => {
      const now = getState();
      if (!seen || (['hosts', 'status', 'homes', 'started', 'settings'] as const).some((key) => now[key] !== seen![key])) look();
   });
   AppState.addEventListener('change', (now) => {
      if (now === 'active') away = false;
      look();
   });
   native.addListener('onTick', () => {
      // The app's own timers look after the connections while it is on the screen. VI: Khi app trên màn hình thì hẹn giờ của chính nó lo các kết nối.
      // A computer that stays away is no longer tried after LOST_MS; opening the app does it again. VI: Máy tính vắng mặt quá LOST_MS thì thôi không thử nữa; mở app thì thử lại.
      if (AppState.currentState !== 'active') pulse((hostId) => Date.now() - (past.lostAt[hostId] ?? Infinity) >= LOST_MS);
      look();
   });
   native.addListener('onOff', () => void setSettings({ notify: { ...getState().settings.notify, live: false } }));
   native.addListener('onAway', () => {
      away = true;
      look();
   });
   look();
}

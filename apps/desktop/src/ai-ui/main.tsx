// The pane's preload: it draws AI Workspace into ai.html, whose CSP lets nothing load or run there. The
// styles come built and inlined (scripts/build-ui.mjs).
// VI: Preload của pane: vẽ AI Workspace vào ai.html, nơi CSP không cho nạp hay chạy gì. Style được build
// VI: sẵn và nhúng vào (scripts/build-ui.mjs).
import css from 'ai-ui.css';
import bots from './bots.svg';
import { listenToPeople } from './people';
import { listenToAutomations, openPlace, refreshAutomations } from './automation-store';
import { createRoot } from 'react-dom/client';
import { api } from './api';
import { listenToMovement } from './beat';
import { App } from './App';
import { listenToFlows, refreshFlows } from './flows';
import { forgetOpened } from './pm-room';
import { KeepRest } from './KeepRest';
import { listenToBrowser, readAccess } from './browser';
import { followFinished } from './finished';
import { followPlaces } from './moves';
import { listenToTiles } from './tile-actions';
import { tellUpgrade } from './upgrade';
import { listenForQuit } from './edits';
import { addFonts } from './fonts';
import {
   closeWorkerTab,
   listenToChats,
   load,
   openStartedTerminal,
   openWorkerTab,
   refresh,
   renameTab,
   resync,
   sessionsGone,
   showFailure,
   showProblem,
   useApp,
} from './store';
import type { UpdateNotice } from '../ai/types';
import { SPRING } from './motion';
import { heard } from './sound';
import { listenToWorkers, refreshWorkers } from './workers';
import { listenToTheme, loadTheme, setPageDark } from './theme';

// The app provides account language and the system color scheme; a custom theme can override the latter.
// VI: App cung cấp ngôn ngữ tài khoản và chế độ màu hệ thống; chủ đề tùy chỉnh có thể ghi đè chế độ màu.
api.app.on('app:theme', (theme) => {
   const lang = theme?.lang === 'en' ? 'en' : 'vi';
   document.documentElement.lang = lang;
   useApp.setState({ lang });
   setPageDark(theme?.scheme === 'dark');
});
// styles.css then moves less. VI: Khi đó styles.css cho chuyển động thưa hơn.
api.app.on('app:software-drawn', (yes) => document.documentElement.toggleAttribute('data-software-drawn', !!yes));
api.app.on('app:reader', (reader) => useApp.setState({ reader: !!reader }));
addEventListener('error', ({ error }) => error && api.app.crash(error));
addEventListener('unhandledrejection', ({ reason }) => api.app.crash(reason));
listenToTheme();
listenToMovement();
api.app.on('app:update', (update) => useApp.setState({ update }));
api.app.on('app:shown', (shown) => useApp.setState({ shown: shown === true }));
// Restart or Later is asked in a dialog; any other answer is shown as the pane's notices are.
// VI: Khởi động lại hay Để sau được hỏi bằng hộp thoại; câu trả lời khác hiện như các thông báo khác của pane.
api.app.on('app:update-notice', (notice: UpdateNotice) => {
   if (notice.restart) return useApp.setState({ askRestart: notice });
   const { title, detail } = notice;
   const line = (lang: 'vi' | 'en') => (detail ? `${title[lang]}\n${detail[lang]}` : title[lang]);
   showFailure({ vi: line('vi'), en: line('en') });
});
// Shown while the system asks, and gone with the question. VI: Hiện khi hệ thống đang hỏi, và mất cùng câu hỏi.
let keychain: { vi: string; en: string } | undefined;
api.app.on('app:keychain', (notice?: { vi: string; en: string }) => {
   if (notice) showFailure(notice);
   else if (keychain && useApp.getState().problem === keychain) useApp.setState({ problem: undefined });
   keychain = notice;
});
listenToChats();
listenToAutomations();
listenToWorkers();
listenToBrowser();
listenToPeople();
listenForQuit();
let pendingPlace: unknown;
api.app.on('app:open-place', (place) => {
   if (useApp.getState().loaded) openPlace(place);
   else pendingPlace = place;
});
api.app.on('ai:notify:sound', ({ kind, place }) => heard(kind, place));
api.app.on('ai:sessions-gone', sessionsGone);
api.app.on('ai:resync', (relinked) => {
   if (relinked === true) forgetOpened();
   resync(relinked === true);
   readAccess();
   refreshAutomations();
   refreshWorkers();
   void refreshFlows();
   void loadTheme();
});
// Worktrees and workers the `flowie` CLI made or ended. VI: Worktree và worker mà CLI `flowie` tạo hay kết thúc.
api.app.on('app:worktrees-changed', () => void refresh());
// A branch can have been switched in another program meanwhile. VI: Trong lúc đó nhánh có thể đã được chuyển ở chương trình khác.
addEventListener('focus', () => useApp.getState().loaded && void refresh());
api.app.on('app:worktrees-cleaning', (cleanStep) => useApp.setState({ cleanStep }));
api.app.on('ai:orch:open', (open) => {
   refreshAutomations();
   refreshWorkers();
   void (open.ptyId ? openStartedTerminal(open) : openWorkerTab(open)).catch(showProblem);
});
api.app.on('ai:orch:close', ({ chatId, tabId }) => {
   refreshAutomations();
   refreshWorkers();
   closeWorkerTab(chatId, tabId);
});
// From a phone. VI: Từ điện thoại.
api.app.on('ai:tab:rename', ({ tabId, name }) => {
   const tab = Object.values(useApp.getState().tabsByWorktree).flat().find(({ id }) => id === tabId);
   if (tab) renameTab(tab, name);
});

addEventListener('DOMContentLoaded', () => {
   addFonts();
   const style = document.createElement('style');
   style.textContent = css;
   document.head.append(style);
   document.documentElement.classList.toggle('dark', useApp.getState().dark);
   document.documentElement.style.setProperty('--spring', SPRING);
   // The one sheet of the team's bots (TeamBot.tsx). VI: Tờ hình duy nhất của các bot trong đội (TeamBot.tsx).
   document.documentElement.style.setProperty('--team-bots', `url(${JSON.stringify(bots)})`);
   createRoot(document.getElementById('root')!, { onCaughtError: api.app.crash, onUncaughtError: api.app.crash }).render(
      <KeepRest whole>
         <App />
      </KeepRest>
   );
   listenToTiles();
   followFinished();
   followPlaces();
   listenToFlows();
   void load().then(() => {
      tellUpgrade();
      // Runs from while the window was closed need its tabs. VI: Các lần chạy lúc cửa sổ đóng cần các tab của nó.
      refreshAutomations();
      if (pendingPlace) openPlace(pendingPlace);
      pendingPlace = undefined;
   });
   void loadTheme();
});

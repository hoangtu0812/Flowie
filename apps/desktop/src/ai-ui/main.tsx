// The pane's preload: it draws AI Workspace into ai.html, whose CSP lets nothing load or run there. The
// styles come built and inlined (scripts/build-ui.mjs).
// VI: Preload của pane: vẽ AI Workspace vào ai.html, nơi CSP không cho nạp hay chạy gì. Style được build
// VI: sẵn và nhúng vào (scripts/build-ui.mjs).
import css from 'ai-ui.css';
import { listenToBots, openPlace, refreshBots } from './bot-store';
import { createRoot } from 'react-dom/client';
import { api } from './api';
import { App, openWorktree } from './App';
import {
   closeWorkerTab,
   listenToChats,
   load,
   openWorkerTab,
   refresh,
   showFailure,
   showProblem,
   useApp,
} from './store';
import type { UpdateNotice } from '../ai/types';
import { listenToTheme, loadTheme, setPageDark } from './theme';

// Only light or dark and the language are taken from the Flowie page; a custom theme, when one is applied,
// decides light or dark instead (theme.ts).
// VI: Chỉ lấy sáng/tối và ngôn ngữ từ trang Flowie; khi có theme tự tạo được áp dụng thì theme quyết định sáng hay
// VI: tối (theme.ts).
api.app.on('app:theme', (theme) => {
   const lang = theme?.lang === 'en' ? 'en' : 'vi';
   document.documentElement.lang = lang;
   useApp.setState({ lang });
   setPageDark(theme?.scheme === 'dark');
});
listenToTheme();
api.app.on('app:update', (update) => useApp.setState({ update }));
api.app.on('app:shown', (shown) => useApp.setState({ shown: shown !== false }));
// Restart or Later is asked in a dialog; any other answer is shown as the pane's notices are.
// VI: Khởi động lại hay Để sau được hỏi bằng hộp thoại; câu trả lời khác hiện như các thông báo khác của pane.
api.app.on('app:update-notice', (notice: UpdateNotice) => {
   if (notice.restart) return useApp.setState({ askRestart: notice });
   const { title, detail } = notice;
   const line = (lang: 'vi' | 'en') => (detail ? `${title[lang]}\n${detail[lang]}` : title[lang]);
   showFailure({ vi: line('vi'), en: line('en') });
});
listenToChats();
listenToBots();
api.app.on('app:create-worktree', () => useApp.setState({ create: { open: true } }));
api.app.on('app:show-worktree', (id) => typeof id === 'string' && openWorktree(id));
api.app.on('app:open-place', (place) => openPlace(place));
// Worktrees and workers the `flowie` CLI made or ended. VI: Worktree và worker mà CLI `flowie` tạo hay kết thúc.
api.app.on('app:worktrees-changed', () => void refresh());
api.app.on('ai:orch:open', (open) => {
   refreshBots();
   void openWorkerTab(open).catch(showProblem);
});
api.app.on('ai:orch:close', ({ chatId }) => {
   refreshBots();
   if (typeof chatId === 'string') closeWorkerTab(chatId);
});

addEventListener('DOMContentLoaded', () => {
   const style = document.createElement('style');
   style.textContent = css;
   document.head.append(style);
   document.documentElement.classList.toggle('dark', useApp.getState().dark);
   createRoot(document.getElementById('root')!).render(<App />);
   void load();
   void loadTheme();
});

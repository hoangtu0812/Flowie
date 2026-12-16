// The pane's preload: it draws AI Workspace into ai.html, whose CSP lets nothing load or run there. The
// styles come built and inlined (scripts/build-ui.mjs).
// VI: Preload của pane: vẽ AI Workspace vào ai.html, nơi CSP không cho nạp hay chạy gì. Style được build
// VI: sẵn và nhúng vào (scripts/build-ui.mjs).
import css from 'ai-ui.css';
import { createRoot } from 'react-dom/client';
import { api } from './api';
import { App, openWorktree } from './App';
import { listenToChats, load, useApp } from './store';

// Only light or dark and the language are taken from the Flowie page.
// VI: Chỉ lấy sáng/tối và ngôn ngữ từ trang Flowie.
api.app.on('app:theme', (theme) => {
   const dark = theme?.scheme === 'dark';
   const lang = theme?.lang === 'en' ? 'en' : 'vi';
   document.documentElement.classList.toggle('dark', dark);
   document.documentElement.lang = lang;
   useApp.setState({ dark, lang });
});
listenToChats();
api.app.on('app:create-worktree', () => useApp.setState({ create: { open: true } }));
api.app.on('app:show-worktree', (id) => typeof id === 'string' && openWorktree(id));

addEventListener('DOMContentLoaded', () => {
   const style = document.createElement('style');
   style.textContent = css;
   document.head.append(style);
   document.documentElement.classList.toggle('dark', useApp.getState().dark);
   createRoot(document.getElementById('root')!).render(<App />);
   void load();
});

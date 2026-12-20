import { join } from 'node:path';
import { WebContentsView, session, type BaseWindow } from 'electron';
import { isSignInPage } from './addresses';

type Request = (path: string, options?: RequestInit) => Promise<Response>;

export function sessionRequest(flowie: URL): Request {
   const api = flowie.href.replace(/\/$/, '') + '/api/v1';
   return (path, options) =>
      session.defaultSession.fetch(api + path, {
         ...options,
         credentials: 'include',
         cache: 'no-store',
         redirect: 'error',
         signal: AbortSignal.timeout(12_000),
      });
}

export function desktopSession(
   flowie: URL,
   window: BaseWindow,
   signedIn: () => void,
   openLink: (url: string) => void
) {
   const base = flowie.href.replace(/\/$/, '');
   const login = base + '/auth/login';
   const pathname = flowie.pathname.replace(/\/$/, '');
   const request = sessionRequest(flowie);
   let view: WebContentsView | undefined;
   let checking = false;
   let authenticated = false;
   const resize = () => {
      const [width, height] = window.getContentSize();
      view?.setBounds({ x: 0, y: 36, width, height: Math.max(0, height - 36) });
   };

   function signInView() {
      if (view) return view.webContents;
      view = new WebContentsView();
      const page = view.webContents;
      window.contentView.addChildView(view);
      resize();
      window.on('resize', resize);
      window.on('focus', focusSignIn);
      window.once('closed', closeSignIn);

      // Only the existing Flowie authentication pages and OAuth exchange run in this view. Stop the
      // successful return before it loads a web workspace, and validate the cookies with the API.
      // VI: Chỉ các trang xác thực Flowie và bước trao đổi OAuth chạy trong view này. Chặn bước quay
      // VI: về sau khi đăng nhập trước khi tải workspace web, rồi xác minh cookie bằng API.
      const navigate = (event: Electron.Event<{ url: string; isMainFrame: boolean }>) => {
         if (!event.isMainFrame) return;
         const { url } = event;
         if (url === login && page.getURL().startsWith('file:')) {
            event.preventDefault();
            void check();
            return;
         }
         const target = new URL(url);
         const authPath = target.pathname.slice(pathname.length);
         const onServer = target.origin === flowie.origin;
         const underBase = onServer && target.pathname.startsWith(pathname + '/');
         if (
            isSignInPage(url) ||
            (underBase && (
               /^\/auth\/(login|mfa|register|forgot-password|reset-password)\/?$/.test(authPath) ||
               /^\/api\/v1\/auth\/microsoft\/(start|callback)\/?$/.test(authPath)
            ))
         ) return;
         event.preventDefault();
         if (underBase || (onServer && target.pathname === pathname)) {
            void check(url);
         } else openLink(url);
      };
      page.on('will-navigate', navigate);
      page.on('will-redirect', navigate);
      page.setWindowOpenHandler(({ url }) => {
         openLink(url);
         return { action: 'deny' };
      });
      page.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
         if (isMainFrame && code !== -3 && /^https?:/.test(url)) offline(description);
      });
      return page;
   }

   function focusSignIn() {
      view?.webContents.focus();
   }

   function closeSignIn() {
      if (!view) return;
      window.removeListener('resize', resize);
      window.removeListener('focus', focusSignIn);
      window.removeListener('closed', closeSignIn);
      if (!window.isDestroyed()) window.contentView.removeChildView(view);
      view.webContents.close();
      view = undefined;
   }

   function offline(error: string) {
      if (window.isDestroyed()) return;
      void signInView().loadFile(join(__dirname, '../offline.html'), {
         query: { url: login, error },
      }).catch(console.error);
      focusSignIn();
   }

   async function check(destination?: string) {
      if (checking || authenticated) return;
      checking = true;
      try {
         let user = await request('/users/me');
         if (user.status === 401) {
            const refresh = await request('/auth/refresh', { method: 'POST' });
            if (refresh.ok) user = await request('/users/me');
            else if (refresh.status !== 401) throw new Error(`HTTP ${refresh.status}`);
         }
         if (window.isDestroyed()) return;
         if (user.status === 401) {
            if (destination) openLink(destination);
            const page = signInView();
            if (page.getURL() !== login) void page.loadURL(login).catch(() => {});
            focusSignIn();
         } else if (user.ok) {
            const account = await user.json();
            if (typeof account?.data?.id !== 'string') throw new Error('Invalid session response');
            if (window.isDestroyed()) return;
            authenticated = true;
            closeSignIn();
            signedIn();
         } else throw new Error(`HTTP ${user.status}`);
      } catch (error) {
         const message = error instanceof Error ? error.message : String(error);
         offline(message.replace(/^net::/, ''));
      } finally {
         checking = false;
      }
   }

   return check;
}

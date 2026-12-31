// The window in which a person signs in to Chat between people (DTD-2419). It shows Flowie's own page or Microsoft's, so the app never sees
// a password, and its title names the host it is on. It has no preload, no Node and no right to anything; it closes as soon as the server has
// given the session, before any page of Flowie could use it.
// VI: Cửa sổ để người dùng đăng nhập vào Chat giữa người với người (DTD-2419). Nó hiện trang của chính Flowie hoặc của Microsoft, nên app không
// VI: bao giờ thấy mật khẩu, và tiêu đề nêu host đang mở. Nó không có preload, không có Node và không có quyền gì; nó đóng ngay khi máy chủ đã cấp
// VI: phiên, trước khi trang nào của Flowie kịp dùng phiên đó.
import { BrowserWindow, shell, type BaseWindow, type Session } from 'electron';
import { opensOutside } from './addresses';
import { sameServer, startsMicrosoft, steer, whereIs } from './people-pages';

// `in`: the session is there; `closed`: the person gave up; `lost`: the page did not load; `host`: it led to a host that is not opened.
// VI: `in`: đã có phiên; `closed`: người dùng bỏ cuộc; `lost`: trang không tải được; `host`: nó dẫn tới một host không được mở.
export type SignedIn = 'in' | 'closed' | 'lost' | { host: string };
let window: BrowserWindow | undefined;
let microsoft = false;

export function signIn({ server, pages, parent, lang }: { server: string; pages: Session; parent: BaseWindow; lang: 'vi' | 'en' }): Promise<SignedIn> {
   const { width, height } = parent.getContentBounds();
   const own = (window = new BrowserWindow({
      parent,
      width: Math.min(520, width),
      height: Math.min(720, height),
      autoHideMenuBar: true,
      minimizable: false,
      fullscreenable: false,
      webPreferences: { session: pages, sandbox: true, nodeIntegration: false, contextIsolation: true },
   }));
   microsoft = false;
   const { webContents } = own;
   const login = `${server}/auth/login`;
   const load = () => void webContents.loadURL(login).catch(() => {});
   const name = (url: string) => own.setTitle(`${new URL(url).host} · ${lang === 'vi' ? 'Đăng nhập Flowie' : 'Sign in to Flowie'}`);
   name(server);
   own.on('page-title-updated', (event) => event.preventDefault());
   return new Promise<SignedIn>((settle) => {
      const end = (how: SignedIn) => {
         pages.cookies.off('changed', given);
         settle(how);
         if (window === own) window = undefined;
         if (!own.isDestroyed()) own.destroy();
      };
      const given = (_event: unknown, { name, domain }: Electron.Cookie, _cause: string, removed: boolean) =>
         name === 'flowie_refresh' && !removed && domain?.replace(/^\./, '') === new URL(server).hostname && end('in');
      pages.cookies.on('changed', given);
      own.on('closed', () => end('closed'));
      const browse = (url: string) => void (opensOutside(url) && shell.openExternal(url).catch(() => {}));
      webContents.setWindowOpenHandler(({ url }) => (browse(url), { action: 'deny' }));
      const step = (event: { url: string; preventDefault: () => void }, redirect: boolean) => {
         const { url } = event;
         if (!redirect && startsMicrosoft(server, url)) microsoft = true;
         const way = steer(server, url, { redirect, microsoft });
         if (way === 'go') return;
         event.preventDefault();
         if (way === 'browser') browse(url);
         else if (way === 'stop') end({ host: new URL(url).host });
         // With the session given, `given` closes the window; without one the person is asked again. VI: Đã có phiên thì `given` đóng cửa sổ; chưa có thì hỏi lại người dùng.
         else void pages.cookies.get({ url: server, name: 'flowie_refresh' }).then(([has]) => has || own.isDestroyed() || load());
      };
      webContents.on('will-navigate', (event) => step(event, false));
      webContents.on('will-redirect', (event) => event.isMainFrame && step(event, true));
      webContents.on('did-navigate', (_event, url) => {
         // An address of the API is a step on the way there or back. VI: Địa chỉ của API là một bước trên đường đi hoặc về.
         if (whereIs(server, url) === 'sign-in') microsoft = false;
         name(url);
      });
      webContents.on('will-prevent-unload', (event) => event.preventDefault());
      // -3 is a load another one took over, or one stopped above. VI: -3 là lần tải bị lần khác thay thế, hoặc bị dừng ở trên.
      webContents.on('did-fail-load', (_event, code, _why, _url, isMainFrame) => isMainFrame && code !== -3 && end('lost'));
      webContents.on('render-process-gone', () => end('lost'));
      load();
   });
}

export const signingIn = () => !!window;
export const showSignIn = () => window?.focus();
export const cancelSignIn = () => window?.close();

// What the window may load; Microsoft's pages bring their parts from hosts of their own. VI: Những gì cửa sổ được tải; trang của Microsoft lấy các phần của nó từ host riêng.
export const signInLoads = (server: string, url: string, kind: string) =>
   !!window && (kind === 'mainFrame' || kind === 'subFrame' ? !['outside', microsoft ? '' : 'microsoft'].includes(whereIs(server, url)) : sameServer(server, url) || (microsoft && /^https:/.test(url)));

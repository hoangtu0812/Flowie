// Chat between people (DTD-2335): Flowie web's chat page as a guest page of its own (guests.ts). Nothing here connects before the person
// signs in, and nothing does after they sign out: without a server every request of the partition is cancelled. The page tells its own
// messages, by the web's rules; this side only decides whether it may, so there is no second connection to compete for the session's
// single-use refresh cookie. No address, name or message is ever written to a log.
// VI: Chat giữa người với người (DTD-2335): trang chat của Flowie web, là một trang khách riêng (guests.ts). Không có gì kết nối trước khi
// VI: người dùng đăng nhập, và không còn gì sau khi họ đăng xuất: không có máy chủ thì mọi yêu cầu của partition đều bị huỷ. Trang tự báo tin
// VI: của nó theo quy tắc của web; phía này chỉ quyết định nó có được báo không, nên không có kết nối thứ hai tranh cookie refresh dùng một lần
// VI: của phiên. Không bao giờ ghi địa chỉ, tên hay tin nhắn vào log.
import { session, shell, type WebContents } from 'electron';
import { opensOutside } from './addresses';
import { flowieAddress } from './ai/flowie';
import { Problem } from './ai/git';
import { NOTICES, quiet } from './ai/notices';
import type { Store } from './ai/store';
import type { PeopleState } from './ai/types';
import { guestOf, PEOPLE_PARTITION } from './guests';
import { sameServer, startsMicrosoft, steer, unreadIn, whereIs, workspaceIn } from './people-pages';

const RETRY_MS = Number(process.env.FLOWIE_PEOPLE_RETRY_MS) || 30_000;
const PATIENCE = 15_000;

type Host = { store: Store; tell: (channel: string, value?: unknown) => void; show: () => void };
let host: Host;
// The address in use; undefined means signed out. VI: Địa chỉ đang dùng; undefined nghĩa là đã đăng xuất.
let server: string | undefined;
let guest: WebContents | undefined;
let state: PeopleState = { stage: 'off', address: '', unread: 0 };
let microsoft = false;
// On the way from the server's front page to the person's workspace. VI: Đang đi từ trang đầu của máy chủ tới workspace của người dùng.
let landing = false;
// The saved workspace the server last refused. VI: Workspace đã lưu mà máy chủ vừa từ chối.
let refused: string | undefined;
let retry: NodeJS.Timeout | undefined;
let leaving: Promise<void> = Promise.resolve();

// Checked again, since agents can write the settings file. VI: Kiểm tra lại, vì agent ghi được file cài đặt.
function saved() {
   const people = host.store.get().settings.people;
   try {
      return people && { ...people, address: flowieAddress(people.address) };
   } catch {
      return undefined;
   }
}
const save = (change: Partial<NonNullable<ReturnType<typeof saved>>>) =>
   host.store.update(({ settings }) => void (settings.people = { address: '', ...settings.people, ...change }));

function set(change: Partial<PeopleState>) {
   state = { ...state, ...change };
   host.tell('ai:people:state', state);
}
export const peopleState = () => state;

function mayNotify() {
   const settings = { ...NOTICES, ...host.store.get().settings.notifications };
   return settings.people && !quiet(settings);
}

let pages: Electron.Session | undefined;
function peopleSession() {
   if (pages) return pages;
   const made = (pages = session.fromPartition(PEOPLE_PARTITION));
   const may = (permission: string, origin: string) =>
      !!server && sameServer(server, origin) && (permission === 'clipboard-sanitized-write' || (permission === 'notifications' && mayNotify()));
   made.setPermissionCheckHandler((_contents, permission, origin) => may(permission, origin));
   made.setPermissionRequestHandler((_contents, permission, respond, { requestingUrl }) => respond(may(permission, requestingUrl)));
   made.webRequest.onBeforeRequest(({ url, resourceType }, answer) => answer({ cancel: !mayLoad(url, resourceType) }));
   // The web keeps a chat open with a session that has ended, so its end is seen here. VI: Web vẫn để chat mở khi phiên đã hết, nên việc hết phiên được nhận ra ở đây.
   made.webRequest.onCompleted(({ url, statusCode }) => {
      if (state.stage !== 'open') return;
      if (statusCode === 401 && url === `${server}/api/v1/auth/refresh`) void leave(true);
      // The web asks this of a workspace the person is not in: taken out of the saved one, they go where the server leads.
      // VI: Web hỏi câu này về workspace mà người dùng không ở trong: bị bớt khỏi workspace đã lưu thì họ tới nơi máy chủ dẫn tới.
      const workspace = saved()?.workspace;
      if (statusCode === 404 && workspace && url === `${server}/api/v1/workspaces/resolve?${new URLSearchParams({ key: workspace })}`) {
         refused = workspace;
         save({ workspace: undefined });
         home();
      }
   });
   // A session cookie works once: the old one must not be what a quick quit leaves on the disk. VI: Cookie phiên chỉ dùng một lần: thoát nhanh không được để lại cookie cũ trên đĩa.
   made.cookies.on('changed', (_event, { name }) => name === 'flowie_refresh' && void made.cookies.flushStore().catch(() => {}));
   return made;
}

function mayLoad(url: string, kind: string) {
   if (/^(?:about|blob|data|devtools):/.test(url)) return true;
   if (!server) return false;
   if (kind === 'mainFrame' || kind === 'subFrame') return !['outside', microsoft ? '' : 'microsoft'].includes(whereIs(server, url));
   // Microsoft's pages bring their parts from hosts of their own. VI: Trang của Microsoft lấy các phần của nó từ host riêng.
   return sameServer(server, url) || (microsoft && /^https:/.test(url));
}

export function startPeople(given: Host) {
   host = given;
   const before = saved();
   server = before?.signedIn ? before.address : undefined;
   state = { stage: server ? 'opening' : 'off', address: before?.address ?? '', unread: 0 };
   peopleSession();
}

function home() {
   clearTimeout(retry);
   const place = saved();
   // The pane may be loading again, its page gone. VI: Pane có thể đang tải lại, trang của nó không còn.
   if (!server || !guest || guest.isDestroyed() || !place) return;
   landing = !place.workspace;
   microsoft = false;
   set({ stage: 'opening', host: undefined });
   // A failure is told by did-fail-load. VI: Lỗi được báo qua did-fail-load.
   void guest.loadURL(place.workspace ? `${server}/${encodeURIComponent(place.workspace)}/chat?embed=1` : `${server}/`).catch(() => {});
}
export const reopenPeople = home;

function failed() {
   set({ stage: 'failed', unread: 0 });
   clearTimeout(retry);
   retry = setTimeout(home, RETRY_MS);
}

function arrived(url: string, code = 200) {
   if (!server) return;
   if (code >= 500) return failed();
   const where = whereIs(server, url);
   // An address of the API is a step on the way there or back. VI: Địa chỉ của API là một bước trên đường đi hoặc về.
   if (where !== 'microsoft' && where !== 'api') microsoft = false;
   if (where === 'chat' || where === 'page') {
      const workspace = workspaceIn(server, url);
      if (workspace) save({ workspace, signedIn: true });
      // Led back to the one just refused, it stays on the server's page instead of going round. VI: Bị dẫn về chính nơi vừa từ chối thì ở lại trang của máy chủ, không chạy vòng.
      if (landing && workspace && workspace !== refused) return home();
   } else if (where === 'sign-in') save({ signedIn: false });
   set({ stage: where === 'chat' ? 'open' : 'page', host: where === 'microsoft' ? new URL(url).host : undefined, ...(where !== 'chat' && { unread: 0 }) });
}

// The page the pane made for Chat. VI: Trang mà pane tạo cho Chat.
export function keepPeople(pane: WebContents, key: string) {
   const mine = guestOf(pane, key, PEOPLE_PARTITION);
   guest = mine;
   const now = () => guest === mine && !!server;
   mine.setWindowOpenHandler(({ url }) => {
      openInBrowser(url);
      return { action: 'deny' };
   });
   const step = (event: { url: string; preventDefault: () => void }, redirect: boolean) => {
      if (!now()) return event.preventDefault();
      const { url } = event;
      if (!redirect && startsMicrosoft(server!, url)) microsoft = true;
      const way = steer(server!, mine.getURL(), url, { redirect, microsoft });
      // A whole new load of a message's own address is a pressed notification. VI: Tải mới cả trang tới địa chỉ của một tin là thông báo vừa được bấm.
      if (way === 'go' && !redirect && whereIs(server!, url) === 'chat' && new URL(url).searchParams.has('message')) {
         host.show();
         host.tell('ai:people:show');
      }
      if (way === 'go') return;
      event.preventDefault();
      if (way === 'browser') openInBrowser(url);
      else set({ stage: 'stopped', host: new URL(url).host });
   };
   mine.on('will-navigate', (event) => step(event, false));
   mine.on('will-redirect', (event) => event.isMainFrame && step(event, true));
   mine.on('did-navigate', (_event, url, code) => now() && arrived(url, code));
   mine.on('did-navigate-in-page', (_event, url, isMainFrame) => now() && isMainFrame && arrived(url));
   mine.on('page-title-updated', (_event, title) => now() && state.stage === 'open' && set({ unread: unreadIn(title) }));
   // -3 is a load another one took over, or one stopped above. VI: -3 là lần tải bị lần khác thay thế, hoặc bị dừng ở trên.
   mine.on('did-fail-load', (_event, code, _why, _url, isMainFrame) => now() && isMainFrame && code !== -3 && failed());
   mine.on('render-process-gone', (_event, { reason }) => now() && reason !== 'clean-exit' && failed());
   mine.on('will-prevent-unload', (event) => event.preventDefault());
   home();
}

const openInBrowser = (url: string) => void (opensOutside(url) && shell.openExternal(url).catch(() => {}));

// Asks the server who it is before anything is kept, so a wrong address is told where it was typed.
// VI: Hỏi máy chủ là ai trước khi lưu gì, để địa chỉ sai được báo ngay chỗ vừa gõ.
export async function connectPeople(typed: string) {
   const address = flowieAddress(typed);
   if (server || saved()?.address !== address) void leave();
   await leaving;
   server = address;
   try {
      const answer = await peopleSession().fetch(`${address}/api/v1/auth/providers`, { signal: AbortSignal.timeout(PATIENCE) }).catch(() => {
         throw new Problem('Không kết nối được máy chủ này.', 'This server cannot be reached.');
      });
      const { data } = ((await answer.json().catch(() => ({}))) ?? {}) as { data?: { password?: { enabled?: unknown } } };
      if (typeof data?.password?.enabled !== 'boolean') throw new Problem('Địa chỉ này không phải máy chủ Flowie.', 'This address is not a Flowie server.');
   } catch (cause) {
      server = undefined;
      throw cause;
   }
   save({ address });
   set({ stage: 'opening', address, ended: undefined });
}

// Forgets the session and everything the page kept. VI: Quên phiên và mọi thứ trang đã lưu.
function leave(ended?: boolean) {
   clearTimeout(retry);
   const old = guest;
   server = undefined;
   guest = undefined;
   refused = undefined;
   microsoft = false;
   save({ signedIn: false, workspace: undefined });
   set({ stage: 'off', unread: 0, host: undefined, ended });
   const made = peopleSession();
   // The pane takes the page away first, or it could still write what is being cleared. VI: Pane gỡ trang trước, nếu không trang còn ghi lại được thứ đang bị xoá.
   const gone = new Promise<void>((done) => {
      if (!old || old.isDestroyed()) return done();
      old.once('destroyed', done);
      setTimeout(done, 2000);
   });
   return (leaving = gone
      .then(() => Promise.all([made.clearStorageData(), made.clearCache(), made.closeAllConnections()]))
      .then(() => made.cookies.flushStore())
      .catch(() => {}));
}

export async function signOutPeople() {
   // The computer forgets the session even when the server does not answer. VI: Máy vẫn quên phiên kể cả khi máy chủ không trả lời.
   if (server) await peopleSession().fetch(`${server}/api/v1/auth/logout`, { method: 'POST', credentials: 'include', signal: AbortSignal.timeout(5000) }).catch(() => {});
   await leave();
}

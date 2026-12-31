// Pages shown inside the pane that are not the app's own (DTD-2015, DTD-2016): a PDF in Chromium's viewer, the web page of
// a browser tab, and Flowie web's chat (DTD-2335). Each is a guest
// page with a session of its own, no preload and no Node, so it reaches neither the app nor its files; the pane only makes an
// empty one, and the main process decides what it opens.
// VI: Các trang hiện trong pane mà không phải của app (DTD-2015, DTD-2016): PDF trong trình xem của Chromium, trang web
// VI: của tab trình duyệt, và chat của Flowie web (DTD-2335). Mỗi trang là
// VI: một trang khách có session riêng, không preload và không Node, nên không chạm được app hay file của app; pane chỉ tạo
// VI: trang trống, còn tiến trình chính quyết định nó mở gì.
import { pathToFileURL } from 'node:url';
import { session, webContents, type Session, type WebContents } from 'electron';
import { Problem } from './ai/git';

export const PDF_PARTITION = 'flowie-pdf';
// Kept, so a sign-in on a dev server lasts. VI: Được giữ, để lần đăng nhập ở dev server còn hiệu lực.
export const BROWSER_PARTITION = 'persist:flowie-browser';
// Chat between people (people.ts), which sets the rules of its own session. VI: Chat giữa người với người (people.ts), nơi đặt quy tắc cho session của nó.
export const PEOPLE_PARTITION = 'persist:flowie-people';
const PARTITIONS = [PDF_PARTITION, BROWSER_PARTITION, PEOPLE_PARTITION];
// The empty page carries the key the pane knows it by. VI: Trang trống mang khoá mà pane dùng để gọi nó.
const EMPTY = /^about:blank#[\da-f-]{36}$/;

const ready = new WeakSet<Session>();
function pdfSession() {
   const pages = session.fromPartition(PDF_PARTITION);
   if (ready.has(pages)) return pages;
   ready.add(pages);
   pages.setPermissionCheckHandler(() => false);
   pages.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
   // Only the file and the viewer itself; a document cannot call home. VI: Chỉ file và chính trình xem; tài liệu không gọi ra ngoài được.
   pages.webRequest.onBeforeRequest(({ url }, answer) => answer({ cancel: !/^(?:file|chrome|chrome-extension|chrome-untrusted|devtools|about|blob|data):/.test(url) }));
   return pages;
}

// Web pages only: no files, no camera or other device, no downloads. VI: Chỉ trang web: không file, không camera hay thiết bị khác, không tải về.
function browserSession(noDownload: () => void) {
   const pages = session.fromPartition(BROWSER_PARTITION);
   if (ready.has(pages)) return pages;
   ready.add(pages);
   pages.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write');
   pages.setPermissionRequestHandler((_contents, permission, respond) => respond(permission === 'clipboard-sanitized-write'));
   pages.webRequest.onBeforeRequest(({ url }, answer) => answer({ cancel: !/^(?:https?|wss?|about|blob|data|devtools):/.test(url) }));
   pages.on('will-download', (event) => {
      event.preventDefault();
      noDownload();
   });
   return pages;
}

export function allowGuests(pane: WebContents, openLink: (url: string) => void) {
   pdfSession();
   const web = browserSession(() => pane.isDestroyed() || pane.send('ai:browser:no-download'));
   pane.on('will-attach-webview', (event, preferences, { partition, src }) => {
      if (!PARTITIONS.includes(partition ?? '') || !EMPTY.test(src ?? '')) return event.preventDefault();
      delete preferences.preload;
      Object.assign(preferences, { nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true, webSecurity: true, plugins: partition === PDF_PARTITION });
      // Lets a link for a new window reach people.ts, which opens it in the browser and never makes one. VI: Để liên kết mở cửa sổ mới tới được people.ts, nơi mở nó bằng trình duyệt và không bao giờ tạo cửa sổ.
      if (partition === PEOPLE_PARTITION) Object.assign(preferences, { disablePopups: false });
   });
   pane.on('did-attach-webview', (_event, guest) => {
      if (guest.session === web) {
         // A new window opens in the same tab. VI: Cửa sổ mới mở ngay trong tab đó.
         guest.setWindowOpenHandler(({ url }) => {
            if (/^https?:/.test(url)) void guest.loadURL(url).catch(() => {});
            return { action: 'deny' };
         });
         // Reload and back leave a page that asks to stay, as nothing here could show its question.
         // VI: Tải lại và lùi vẫn rời trang đòi ở lại, vì ở đây không hiện được câu hỏi của nó.
         guest.on('will-prevent-unload', (event) => event.preventDefault());
         return;
      }
      if (guest.session !== pdfSession()) return;
      guest.setWindowOpenHandler(({ url }) => {
         openLink(url);
         return { action: 'deny' };
      });
      guest.on('will-navigate', (event, url) => {
         event.preventDefault();
         openLink(url);
      });
   });
}

// The guest the pane made, by its key: one of this pane's, and of the kind asked for. Kept under the key once found, since
// its address changes with what it opens.
// VI: Trang khách do pane tạo, theo khoá: đúng của pane này và đúng loại. Tìm thấy rồi thì giữ theo khoá, vì địa chỉ của nó
// VI: đổi theo thứ nó mở.
const guests = new Map<string, WebContents>();
export function guestOf(pane: WebContents, key: string, partition: string) {
   const found = guests.get(key) ?? webContents.getAllWebContents().find((one) => EMPTY.test(one.getURL()) && one.getURL().endsWith(`#${key}`));
   if (!found || found.isDestroyed() || found.hostWebContents !== pane || found.session !== session.fromPartition(partition)) {
      throw new Problem('Trang này không còn nữa.', 'This page is gone.');
   }
   if (!guests.has(key)) {
      guests.set(key, found);
      found.once('destroyed', () => guests.delete(key));
   }
   return found;
}

export async function showPdf(pane: WebContents, key: string, file: string) {
   await guestOf(pane, key, PDF_PARTITION).loadURL(`${pathToFileURL(file).href}#navpanes=0`);
}

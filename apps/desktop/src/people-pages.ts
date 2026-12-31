// Where the page of Chat between people may go (DTD-2335). The page is Flowie web's own, shown inside the app, so it stays under
// the address the person entered: another program may live at the same host beside `/flowie`.
// VI: Trang Chat giữa người với người được đi tới đâu (DTD-2335). Trang là của chính Flowie web, hiện bên trong app, nên nó ở lại dưới
// VI: địa chỉ người dùng đã nhập: cùng host đó có thể có chương trình khác nằm cạnh `/flowie`.

// Hosts Microsoft signs people in on. The list never grows from where a page leads: a company's own sign-in page is refused by name.
// VI: Các host mà Microsoft dùng để đăng nhập. Danh sách không bao giờ dài thêm theo nơi trang dẫn tới: trang đăng nhập riêng của công ty
// VI: bị từ chối và nêu tên.
const MICROSOFT = new Set([
   'login.microsoftonline.com',
   'login.microsoft.com',
   'login.windows.net',
   'login.live.com',
   'device.login.microsoftonline.com',
   'autologon.microsoftazuread-sso.com',
]);
// First parts of an address that are no workspace. VI: Các đoạn đầu của địa chỉ không phải là workspace.
const NO_WORKSPACE = new Set(['admin', 'api', 'auth', 'intake', 'invitations', 'pair-machine', 'preview', 'servicedesk']);

export type Where = 'chat' | 'sign-in' | 'page' | 'api' | 'microsoft' | 'outside';

// The parts of `url` below the server's address, or nothing when it is not below it. An encoded slash is refused, since the server may
// read it as a way out that is not seen here.
// VI: Các đoạn của `url` nằm dưới địa chỉ máy chủ, hoặc không có gì khi nó không nằm dưới. Dấu gạch chéo mã hoá bị từ chối, vì máy chủ có
// VI: thể hiểu nó thành đường ra ngoài mà ở đây không thấy.
function partsOf(server: string, url: string) {
   if (!URL.canParse(url)) return;
   const { origin, pathname, username } = new URL(url);
   const base = new URL(server);
   const root = base.pathname.replace(/\/$/, '');
   if (origin !== base.origin || username || /%2f|%5c/i.test(pathname) || (pathname !== root && !pathname.startsWith(`${root}/`))) return;
   return pathname.slice(root.length).split('/').filter(Boolean);
}

export function whereIs(server: string, url: string): Where {
   const parts = partsOf(server, url);
   if (parts) return parts[0] === 'api' ? 'api' : parts[0] === 'auth' ? 'sign-in' : parts[1] === 'chat' && workspaceIn(server, url) ? 'chat' : 'page';
   return URL.canParse(url) && new URL(url).protocol === 'https:' && MICROSOFT.has(new URL(url).host) ? 'microsoft' : 'outside';
}

// The server's own rule for a workspace's address; anything else, broken encoding included, is no workspace.
// VI: Đúng quy tắc của máy chủ cho địa chỉ workspace; mọi thứ khác, kể cả mã hoá hỏng, không phải workspace.
export function workspaceIn(server: string, url: string) {
   const first = partsOf(server, url)?.[0];
   return first && /^[a-z\d-]+$/.test(first) && !NO_WORKSPACE.has(first) ? first : undefined;
}

export const startsMicrosoft = (server: string, url: string) => partsOf(server, url)?.join('/') === 'api/v1/auth/microsoft/start';

// What becomes of a step of the page itself. `redirect`: the server sent it there, not the person; `microsoft`: a Microsoft sign-in is
// under way. Only a link the person pressed opens in the browser; anything else that leads out stops, and is named.
// VI: Một bước đi của chính trang thì ra sao. `redirect`: máy chủ đưa tới, không phải người dùng; `microsoft`: đang đăng nhập Microsoft. Chỉ
// VI: liên kết người dùng bấm mới mở bằng trình duyệt; mọi thứ khác dẫn ra ngoài thì dừng lại và được nêu tên.
export function steer(server: string, from: string, to: string, { redirect, microsoft }: { redirect: boolean; microsoft: boolean }): 'go' | 'browser' | 'stop' {
   const where = whereIs(server, to);
   if (where === 'microsoft' && microsoft) return 'go';
   if (where === 'microsoft' || where === 'outside') return redirect || microsoft ? 'stop' : 'browser';
   // The embedded page has no way back from another page of Flowie. VI: Trang nhúng không có đường quay lại từ trang khác của Flowie.
   return where === 'page' && !redirect && whereIs(server, from) === 'chat' ? 'browser' : 'go';
}

// The same server for anything a page loads, sockets included. VI: Cùng máy chủ cho mọi thứ trang tải, kể cả socket.
export const sameServer = (server: string, url: string) => URL.canParse(url) && new URL(url.replace(/^ws/, 'http')).origin === new URL(server).origin;

// The web puts the number of unread messages in front of the title. VI: Web đặt số tin chưa đọc ở đầu tiêu đề.
export const unreadIn = (title: string) => Number(/^\((\d+)\) /.exec(title)?.[1] ?? 0);

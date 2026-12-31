// Where the sign-in window of Chat between people may go (DTD-2335, DTD-2419). It shows the pages of Flowie web and of Microsoft, and stays
// under the address the person entered: another program may live at the same host beside `/flowie`.
// VI: Cửa sổ đăng nhập của Chat giữa người với người được đi tới đâu (DTD-2335, DTD-2419). Nó hiện trang của Flowie web và của Microsoft, và ở
// VI: lại dưới địa chỉ người dùng đã nhập: cùng host đó có thể có chương trình khác nằm cạnh `/flowie`.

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

export type Where = 'sign-in' | 'page' | 'api' | 'microsoft' | 'outside';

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
   if (parts) return parts[0] === 'api' ? 'api' : parts[0] === 'auth' ? 'sign-in' : 'page';
   return URL.canParse(url) && new URL(url).protocol === 'https:' && MICROSOFT.has(new URL(url).host) ? 'microsoft' : 'outside';
}

export const startsMicrosoft = (server: string, url: string) => partsOf(server, url)?.join('/') === 'api/v1/auth/microsoft/start';

// What becomes of a step of the window. `redirect`: the server sent it there, not the person; `microsoft`: a Microsoft sign-in is under way.
// `home`: a page of Flowie itself, where a sign-in ends and which is never opened here. Only a link the person pressed opens in the browser;
// anything else that leads out stops, and is named.
// VI: Một bước đi của cửa sổ thì ra sao. `redirect`: máy chủ đưa tới, không phải người dùng; `microsoft`: đang đăng nhập Microsoft. `home`: một
// VI: trang của chính Flowie, nơi việc đăng nhập kết thúc và không bao giờ mở ở đây. Chỉ liên kết người dùng bấm mới mở bằng trình duyệt; mọi thứ
// VI: khác dẫn ra ngoài thì dừng lại và được nêu tên.
export function steer(server: string, to: string, { redirect, microsoft }: { redirect: boolean; microsoft: boolean }): 'go' | 'home' | 'browser' | 'stop' {
   const where = whereIs(server, to);
   if (where === 'page') return 'home';
   if (where === 'sign-in' || where === 'api' || (where === 'microsoft' && microsoft)) return 'go';
   return redirect || microsoft ? 'stop' : 'browser';
}

// The same server for anything that is asked of it, sockets included. VI: Cùng máy chủ cho mọi thứ được hỏi tới nó, kể cả socket.
export const sameServer = (server: string, url: string) => URL.canParse(url) && new URL(url.replace(/^ws/, 'http')).origin === new URL(server).origin;

// Pages Microsoft shows while signing in, including the one that enrols a second factor. Anything
// else from Microsoft (help, password reset) opens in the system browser.
// VI: Các trang Microsoft hiện ra trong lúc đăng nhập, gồm cả trang đăng ký xác thực hai lớp. Trang
// VI: khác của Microsoft (trợ giúp, đặt lại mật khẩu) mở bằng trình duyệt hệ thống.
const SIGN_IN_HOSTS = new Set([
   'login.microsoftonline.com',
   'login.microsoft.com',
   'mysignins.microsoft.com',
   'account.activedirectory.windowsazure.com',
]);

export function hasFlowieOrigin(url: string, flowie: URL) {
   return URL.canParse(url) && new URL(url).origin === flowie.origin;
}

/**
 * The server hosts other sites beside Flowie, so sharing its origin is not enough: the address must
 * be under Flowie's path. A blob has no path of its own; its origin is the page that created it.
 * VI: Server còn chạy các trang khác cạnh Flowie, nên cùng origin là chưa đủ: địa chỉ phải nằm dưới
 * VI: đường dẫn của Flowie. Blob không có đường dẫn riêng; origin của nó là trang đã tạo ra nó.
 */
export function isFlowiePage(url: string, flowie: URL) {
   if (!hasFlowieOrigin(url, flowie)) return false;
   const { protocol, pathname } = new URL(url);
   const root = flowie.pathname.replace(/\/$/, '');
   return protocol === 'blob:' || pathname === root || pathname.startsWith(`${root}/`);
}

export function isSignedOutPage(url: string, flowie: URL) {
   const root = flowie.pathname.replace(/\/$/, '');
   return isFlowiePage(url, flowie) && new URL(url).pathname.startsWith(`${root}/auth/`);
}

export function isSignInPage(url: string) {
   if (!URL.canParse(url)) return false;
   const { protocol, host } = new URL(url);
   return protocol === 'https:' && SIGN_IN_HOSTS.has(host);
}

// Other schemes can start programs on the computer, so they are never handed to the system.
// VI: Các scheme khác có thể khởi chạy chương trình trên máy nên không bao giờ giao cho hệ thống.
export function opensOutside(url: string) {
   return URL.canParse(url) && ['https:', 'http:', 'mailto:'].includes(new URL(url).protocol);
}

/**
 * The page a `flowie://workspace/issue/DTD-1` link asks for, or nothing when it is not a Flowie page.
 * Anyone can write such a link, so it must start with a plain path segment, which rules out other
 * hosts, and must still be under Flowie's path once `..` is resolved. An encoded slash is refused
 * because the server may decode it into a `..` that was not visible here.
 * VI: Trang mà link `flowie://workspace/issue/DTD-1` muốn mở, hoặc không có gì nếu không phải trang
 * VI: Flowie. Ai cũng viết được link này, nên nó phải bắt đầu bằng một đoạn đường dẫn thường (loại bỏ
 * VI: host khác) và vẫn nằm dưới đường dẫn Flowie sau khi xử lý `..`. Dấu gạch chéo mã hoá bị từ chối vì
 * VI: server có thể giải mã thành `..` mà ở đây không thấy.
 */
export function linkedPage(link: string, flowie: URL) {
   const path = /^flowie:\/\/(?!api[/?#])([\w-]+(?:[/?#].*)?)$/i.exec(link)?.[1];
   if (!path) return;
   const url = new URL(`${flowie.href.replace(/\/$/, '')}/${path}`);
   if (isFlowiePage(url.href, flowie) && !/%2f|%5c/i.test(url.pathname)) return url.href;
}

/**
 * The task page a link points at, `/{workspace}/issue/{task}` under Flowie's path, with the task's code
 * when the link names the task by code rather than by id. Anything else, including a task page reached
 * through `..` or an encoded slash, gives nothing, so the caller opens it the usual way.
 * VI: Trang task mà link trỏ tới, `/{workspace}/issue/{task}` dưới đường dẫn Flowie, kèm mã task khi link
 * VI: gọi task bằng mã thay vì id. Mọi thứ khác, kể cả trang task tới qua `..` hay dấu gạch chéo mã hoá,
 * VI: đều trả về không có gì, để nơi gọi mở link theo cách thường.
 */
export function taskPage(link: string, flowie: URL) {
   if (!isFlowiePage(link, flowie) || /%2f|%5c/i.test(link)) return;
   const url = new URL(link);
   if (url.protocol === 'blob:') return;
   const root = flowie.pathname.replace(/\/$/, '');
   const task = /^\/[\w-]{1,100}\/issue\/([\w-]{1,100})\/?$/.exec(url.pathname.slice(root.length));
   if (!task) return;
   const code = /^[A-Z][A-Z0-9]{0,11}-\d{1,9}$/i.test(task[1]) ? task[1].toUpperCase() : undefined;
   return { url: url.href, code };
}

// Top-level Flowie pages that are not a workspace (apps/web/app). VI: Trang cấp đầu của Flowie không phải workspace (apps/web/app).
const NOT_WORKSPACES = new Set(['admin', 'auth', 'invitations', 'pair-machine', 'preview', 'servicedesk']);

/**
 * The workspace a Flowie page belongs to, `phong-a` in `/flowie/phong-a/inbox`, so the gear menu can open
 * that workspace's pages; nothing for a page outside Flowie or outside any workspace (sign-in, admin).
 * VI: Workspace mà trang Flowie thuộc về, `phong-a` trong `/flowie/phong-a/inbox`, để menu bánh răng mở được các
 * VI: trang của workspace đó; không có gì với trang ngoài Flowie hoặc không thuộc workspace nào (đăng nhập, admin).
 */
export function workspaceSlug(url: string, flowie: URL) {
   if (!isFlowiePage(url, flowie)) return;
   const root = flowie.pathname.replace(/\/$/, '');
   const slug = /^\/([\w-]{1,100})(?:[/?#]|$)/.exec(new URL(url).pathname.slice(root.length))?.[1];
   return slug && !NOT_WORKSPACES.has(slug) ? slug : undefined;
}

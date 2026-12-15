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

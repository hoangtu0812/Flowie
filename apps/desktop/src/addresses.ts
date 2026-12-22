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

// Sites the work itself links to, and the pages Settings names for installing an agent. VI: Các trang mà công việc hay dẫn tới, và trang cài agent mà Settings nêu.
const KNOWN_HOSTS = new Set([
   'github.com',
   'gist.github.com',
   'dev.azure.com',
   'docs.anthropic.com',
   'developers.openai.com',
   'antigravity.google',
   'opencode.ai',
]);

/**
 * What a link written by an agent, a bot, a file or a terminal program may do. Such text can carry instructions from
 * outside, and an address can carry data out, so only a known host opens at once; any other is asked about first.
 * `keep` says whether the person may let the host open from then on: never over plain HTTP, which others can change.
 * VI: Link do agent, bot, file hay chương trình trong terminal viết ra được làm gì. Chữ đó có thể mang lệnh từ bên ngoài, và
 * VI: một địa chỉ có thể mang dữ liệu ra, nên chỉ host đã biết mới mở ngay; host khác phải hỏi trước. `keep` cho biết người
 * VI: dùng có được cho host đó mở luôn về sau không: không bao giờ với HTTP thường, thứ người khác sửa được.
 */
export function linkRule(url: URL, flowie: URL, remembered: string[]): 'open' | 'refuse' | { keep: boolean } {
   if (url.origin === flowie.origin) return 'open';
   if (url.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? 'open' : { keep: false };
   if (url.protocol !== 'https:') return 'refuse';
   return KNOWN_HOSTS.has(url.host) || remembered.includes(url.host) ? 'open' : { keep: true };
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
   const path = /^flowie:\/\/(?!api(?:[/?#]|$))([\w-]+(?:[/?#].*)?)$/i.exec(link)?.[1];
   if (!path) return;
   const base = flowie.href.replace(/\/$/, '');
   const url = new URL(`${base}/${path}`);
   const root = flowie.pathname.replace(/\/$/, '');
   const page = url.pathname.slice(root.length);
   if (url.origin !== flowie.origin || !url.pathname.startsWith(root + '/')) return;
   if (/^\/api(?:\/|$)|%2f|%5c/i.test(page)) return;
   return url.href;
}

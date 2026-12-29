/**
 * Runs before the first paint of a workspace page. `?embed=1` marks the document as shown inside
 * Flowie Desktop or the phone app, and the mark stays for the life of the tab because later links
 * and reloads carry no query. `globals.css` hides the sidebar of a marked document.
 * VI: Chạy trước lần vẽ đầu tiên của trang workspace. `?embed=1` đánh dấu trang đang nằm trong Flowie
 * VI: Desktop hoặc app điện thoại, và dấu này giữ suốt đời của tab vì các link và lần tải lại sau không
 * VI: mang query. `globals.css` ẩn thanh bên của trang đã đánh dấu.
 */
export const EMBED_SCRIPT = `try{if(new URLSearchParams(location.search).get('embed')==='1')sessionStorage.setItem('flowie:embed','1');if(sessionStorage.getItem('flowie:embed'))document.documentElement.dataset.embed='1'}catch(e){if(/[?&]embed=1(&|$)/.test(location.search))document.documentElement.dataset.embed='1'}`;

/** Only in the browser, after the script above ran. VI: Chỉ gọi trong trình duyệt, sau đoạn script trên. */
export const isEmbedded = () => document.documentElement.dataset.embed === '1';

/** An embedded chat has no way back from another page, so its links open outside. VI: Chat nhúng không có đường quay lại từ trang khác, nên link mở ra ngoài. */
export const outsideLink = () => (isEmbedded() ? { target: '_blank', rel: 'noreferrer' } : {});

declare global {
   interface Window {
      /** Set by the phone app's web view. VI: Do web view của app điện thoại đặt. */
      ReactNativeWebView?: { postMessage: (message: string) => void };
   }
}

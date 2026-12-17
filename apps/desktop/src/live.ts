import type { WebContents, WebContentsView } from 'electron';

// The page of a view while it can still be used, otherwise undefined. After a view's page is closed,
// Electron gives `view.webContents` as undefined (or as an object that reports isDestroyed()), yet the
// listeners of the title bar, the window and the workspace still fire for a moment while the app quits:
// reading a property of the missing page threw an uncaught error, and Electron answers that with a
// modal error box that stops the app from quitting (DTD-1747).
// VI: Trang của một view khi còn dùng được, nếu không thì undefined. Sau khi trang của view bị đóng, Electron
// VI: trả `view.webContents` là undefined (hoặc một đối tượng báo isDestroyed()), nhưng listener của thanh tiêu đề,
// VI: cửa sổ và workspace vẫn còn chạy thêm một lúc khi app đang thoát: đọc thuộc tính của trang không còn nữa
// VI: ném lỗi không bắt, và Electron đáp lại bằng hộp lỗi modal khiến app không thoát được (DTD-1747).
export function liveContents(view: Pick<WebContentsView, 'webContents'> | undefined) {
   const contents = view?.webContents as WebContents | undefined;
   return contents && !contents.isDestroyed() ? contents : undefined;
}

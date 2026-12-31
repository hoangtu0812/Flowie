import type { Page } from '@playwright/test';

/**
 * Collects the exceptions a page throws, for a test to expect none.
 *
 * A request that a page starts while it is already being left is never sent, and WebKit reports it as a page error
 * ending in "due to access control checks.", the very words it uses for a real CORS failure. Only the moment tells
 * them apart: those lines are left out between the start of a navigation and the new page taking over, and kept at
 * any other time.
 *
 * VI: Thu các exception mà trang ném ra, để bài thử khẳng định là không có.
 * VI: Yêu cầu mà trang bắt đầu gọi khi đang bị rời đi thì không bao giờ được gửi, và WebKit báo nó thành page error kết
 * VI: thúc bằng "due to access control checks.", đúng câu nó dùng cho lỗi CORS thật. Chỉ thời điểm mới phân biệt được:
 * VI: các dòng đó được bỏ qua từ lúc bắt đầu chuyển trang tới lúc trang mới thay vào, còn lúc khác thì giữ lại.
 */
export function pageErrors(page: Page): string[] {
   const errors: string[] = [];
   let leavingFor: string | undefined;
   page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame())
         leavingFor = request.url();
   });
   // The router may still change the address of the page being left, which is no new page.
   // VI: Router vẫn có thể đổi địa chỉ của trang đang bị rời đi, và đó không phải trang mới.
   page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && frame.url().split('#')[0] === leavingFor)
         leavingFor = undefined;
   });
   page.on('pageerror', (error) => {
      if (!leavingFor || !/due to access control checks\.$/.test(error.message))
         errors.push(error.message);
   });
   return errors;
}

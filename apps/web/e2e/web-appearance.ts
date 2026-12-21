import type { Page } from '@playwright/test';

/**
 * Opens the web in its own appearance, as an account that chose "Use web appearance" would, for tests that check
 * the plain look: since DTD-1821 an account with no choice gets the Christmas theme, which is dark and keeps a
 * lane at the bottom for its gifts.
 *
 * VI: Mở web với giao diện riêng của nó, như tài khoản đã chọn "Use web appearance", cho các test kiểm tra giao diện
 * thường: từ DTD-1821 tài khoản chưa chọn dùng theme Giáng sinh, vốn tối và chừa một dải ở đáy cho hộp quà.
 */
export async function pinWebAppearance(page: Page) {
   await page.addInitScript(() => {
      const getItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (this: Storage, name: string) {
         const value = getItem.call(this, name);
         return value === null && name.startsWith('flowie:shared-theme:')
            ? '{"themeId":""}'
            : value;
      };
   });
}

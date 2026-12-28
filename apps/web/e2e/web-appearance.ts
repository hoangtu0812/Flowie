import type { Page } from '@playwright/test';

/**
 * Opens the web in its own appearance, as an account that chose "Use web appearance" would, for tests that check
 * the plain look: an account with no choice gets the seasonal default (the Tet
 * theme through 20 February 2027, DTD-2200), which keeps lanes for its decorations.
 *
 * VI: Mở web với giao diện riêng của nó, như tài khoản đã chọn "Use web appearance", cho các test kiểm tra giao diện
 * thường: tài khoản chưa chọn dùng theme theo mùa (Tết đến hết 20/02/2027, DTD-2200), vốn chừa dải cho đồ trang trí.
 */
export async function pinWebAppearance(page: Page) {
   await page.addInitScript(() => {
      const getItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (this: Storage, name: string) {
         const value = getItem.call(this, name);
         return value === null && name.startsWith('flowie:shared-theme:')
            ? '{"themeId":"","season":"tet-2027"}'
            : value;
      };
   });
}

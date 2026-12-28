import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   userId: string;
   email: string;
   password: string;
};

const signIn = async (page: Page) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
};
// The fixture account is shared, so Vietnamese is answered to this page only.
// VI: Tài khoản fixture dùng chung, nên chỉ trả tiếng Việt cho riêng trang này.
const inVietnamese = (page: Page) =>
   page.route('**/users/me/ui-preferences', async (route) => {
      if (route.request().method() !== 'GET') return route.fulfill({ json: { data: {} } });
      const body = await (await route.fetch()).json();
      body.data.values.locale = 'vi';
      await route.fulfill({ json: body });
   });

// A request may still be in flight when a test ends; left alone it fails the whole run.
// VI: Có thể còn yêu cầu đang chạy khi test kết thúc; để nguyên thì nó làm hỏng cả lượt chạy.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('an unknown address uses the account language and theme and leads home', async ({ page }) => {
   await signIn(page);
   await page.evaluate(
      (id) =>
         localStorage.setItem(
            `flowie:shared-theme:${id}`,
            JSON.stringify({ themeId: 'flowie-winter', season: 'tet-2027' })
         ),
      fixture.userId
   );
   await inVietnamese(page);
   await page.goto(`/${fixture.slug}/khong/co/trang/nay`);
   await expect(page.getByRole('heading', { name: 'Không tìm thấy trang' })).toBeVisible();
   await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'flowie-winter');
   await page.screenshot({ path: 'test-results/not-found-vi.png', animations: 'disabled' });
   await page.getByRole('link', { name: 'Về trang chủ' }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
});

test('a page that breaks while rendering says so in the account language and theme', async ({
   page,
}) => {
   await signIn(page);
   await page.evaluate(
      (id) =>
         localStorage.setItem(
            `flowie:shared-theme:${id}`,
            JSON.stringify({ themeId: 'flowie-winter', season: 'tet-2027' })
         ),
      fixture.userId
   );
   await inVietnamese(page);
   await page.route('**/reports/dashboard?**', (route) =>
      route.fulfill({ json: { data: { summary: null } } })
   );
   await page.goto(`/${fixture.slug}/dashboard`);
   await expect(page.getByRole('heading', { name: 'Không mở được trang này' })).toBeVisible();
   await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'flowie-winter');
   await page.screenshot({ path: 'test-results/error-vi.png', animations: 'disabled' });
   await page.unroute('**/reports/dashboard?**');
   await page.getByRole('button', { name: 'Thử lại' }).click();
   await expect(page.getByRole('heading', { name: 'Không mở được trang này' })).toHaveCount(0);
});

test('a missing issue leads back to the list, a failed request can be retried', async ({
   page,
}) => {
   await signIn(page);
   await inVietnamese(page);
   await page.goto(`/${fixture.slug}/issue/GEN-999999`);
   await expect(page.getByRole('heading', { name: 'Công việc không khả dụng' })).toBeVisible();
   await expect(page.getByText('GEN-999999 không tồn tại')).toBeVisible();
   await expect(page.getByRole('button', { name: 'Thử lại' })).toHaveCount(0);
   await page.screenshot({ path: 'test-results/issue-missing-vi.png', animations: 'disabled' });
   await page.getByRole('link', { name: 'Về danh sách công việc' }).click();
   await expect(page).not.toHaveURL(/GEN-999999/);

   await page.route('**/issues/lookup/**', (route) =>
      route.fulfill({ status: 500, json: { message: 'Lookup is down.' } })
   );
   await page.goto(`/${fixture.slug}/issue/GEN-1`);
   await expect(page.getByText('Lookup is down.')).toBeVisible();
   await page.unroute('**/issues/lookup/**');
   await page.getByRole('button', { name: /Retry|Thử lại/ }).click();
   await expect(page.getByRole('heading', { name: 'Công việc không khả dụng' })).toHaveCount(0);
   await expect(page).toHaveTitle(/^GEN-1 \| Công việc: /);
});

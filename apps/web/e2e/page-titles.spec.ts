import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   email: string;
   password: string;
   projectId: string;
   issues: { identifier: string; title: string }[];
};

// A request may still be in flight when a test ends; left alone it fails the whole run.
// VI: Có thể còn yêu cầu đang chạy khi test kết thúc; để nguyên thì nó làm hỏng cả lượt chạy.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

// Each screen names its tab, objects by their own name, and Back restores the previous title
// instead of keeping the last one.
// VI: Mỗi màn hình đặt title riêng cho tab, đối tượng theo tên của chính nó, và Back trả lại title
// VI: của trang trước thay vì giữ title cuối cùng.
test('browser tab titles follow the screen and its object', async ({ page }) => {
   await page.goto('/auth/login');
   await expect(page).toHaveTitle('Log in | Flowie');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const issue = fixture.issues[0];
   await page.goto(`/${fixture.slug}/issue/${issue.identifier}?from=project`);
   await expect(page).toHaveTitle(`${issue.identifier} | Issue: ${issue.title} | Flowie`);

   await page.goto(`/${fixture.slug}/project/${fixture.projectId}/overview`);
   // Until the project loads the title reads "Project - Overview", which would match too; wait
   // for the project's own name so the title captured below is the final one.
   // VI: Trước khi dự án tải xong, title là "Project - Overview" và cũng khớp mẫu chung; chờ tên
   // VI: của chính dự án để title lưu bên dưới là title cuối cùng.
   await expect(page).toHaveTitle(/^(?!Project - ).+ - Overview \| Flowie$/);
   const projectTitle = await page.title();
   expect(projectTitle).not.toContain(issue.title);

   await page.goto(`/${fixture.slug}/settings/audit`);
   await expect(page).toHaveTitle(/^Audit log - Workspace settings - .+ \| Flowie$/);

   await page.goBack();
   await expect(page).toHaveTitle(projectTitle);

   // Opened directly, a page keeps its own title once everything has loaded (DTD-1898).
   // VI: Mở thẳng, trang vẫn giữ đúng title của mình sau khi tải xong (DTD-1898).
   for (const [path, title] of [
      ['settings/profile', /^Profile - Account settings \| Flowie$/],
      ['team/GEN/cycles', /^.+ - Cycles \| Flowie$/],
      [`project/${fixture.projectId}/ui-map`, /^(?!Project - ).+ - UI Map \| Flowie$/],
   ] as const) {
      const html = await (await page.request.get(`/${fixture.slug}/${path}`)).text();
      expect(html.match(/<title>(.*?)<\/title>/)?.[1]).not.toBe('Flowie');
      await page.goto(`/${fixture.slug}/${path}`);
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveTitle(title);
      expect(await page.locator('head > title').count()).toBe(1);
   }

   await page.route('**/users/me/ui-preferences', async (route) => {
      if (route.request().method() !== 'GET') return route.fulfill({ json: { data: {} } });
      const body = await (await route.fetch()).json();
      body.data.values.locale = 'vi';
      await route.fulfill({ json: body });
   });
   await page.goto(`/${fixture.slug}/team/GEN/cycles`);
   await expect(page).toHaveTitle(/ - Chu kỳ \| Flowie$/);
});

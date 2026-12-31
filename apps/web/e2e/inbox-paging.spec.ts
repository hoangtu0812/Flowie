import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   email: string;
   password: string;
};

// The list was the whole inbox at once: 10,000 rows on the server that reported it slow.
// VI: Trước đây danh sách là cả hộp thư một lần: 10.000 dòng trên server báo chậm.
test('Inbox loads a page at a time and counts the whole inbox', async ({ page }) => {
   const asked: URLSearchParams[] = [];
   await page.route('**/api/v1/notifications?*', (route) => {
      const query = new URL(route.request().url()).searchParams;
      asked.push(query);
      const limit = Number(query.get('limit'));
      return route.fulfill({
         json: {
            data: Array.from({ length: Math.min(limit, 250) }, (_, index) => ({
               id: `n${index}`,
               type: 'issue.mentioned',
               entityType: 'issue',
               entityId: `i${index}`,
               data: { title: `Paged ${index}` },
               readAt: null,
               createdAt: new Date(Date.UTC(2026, 0, 1) - index * 60_000).toISOString(),
            })),
            meta: { unread: 4321, hasMore: limit < 250 },
         },
      });
   });
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.goto(`/${fixture.slug}/inbox`);

   const rows = page.getByRole('button', { name: /^Open notification: / });
   await expect(rows).toHaveCount(100);
   await expect(page.locator('[data-sidebar="menu-badge"]').first()).toHaveText('99+');
   await rows.last().scrollIntoViewIfNeeded();
   await expect(rows).toHaveCount(200);
   await rows.last().scrollIntoViewIfNeeded();
   await expect(rows).toHaveCount(250);

   await page.getByRole('button', { name: 'Notification display options', exact: true }).click();
   await page.getByRole('menuitemcheckbox', { name: 'Oldest', exact: true }).click();
   await expect.poll(() => asked.at(-1)?.get('order')).toBe('oldest');
   expect(asked.at(-1)?.get('limit')).toBe('100');
});

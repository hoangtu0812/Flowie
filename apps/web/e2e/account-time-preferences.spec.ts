import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   userId: string;
   workspace_id: string;
   email: string;
   password: string;
};
const api = 'http://localhost:4000/api/v1',
   endpoint = `${api}/users/me/ui-preferences`;
test('timezone and week start persist and optional self-assignment respects clearing the field', async ({
   page,
   context,
   browserName,
}) => {
   test.setTimeout(90000);
   const errors: string[] = [];
   page.on('pageerror', (value) => errors.push(value.message));
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   const original = (await (await context.request.get(endpoint)).json()).data;
   const actor = (await (await context.request.get(`${api}/users/me`)).json()).data;
   const created: string[] = [];
   try {
      await page.waitForLoadState('networkidle');
      await page.goto(`/${fixture.slug}/settings/preferences`);
      await expect(page.getByRole('combobox', { name: 'Language', exact: true })).toBeVisible();
      const zone = page.getByRole('combobox', { name: /^Account timezone: / });
      await zone.click();
      const search = page.getByPlaceholder('Search a city or GMT offset…');
      await search.fill('nowhere');
      await expect(page.getByText('No matching time zone.')).toBeVisible();
      await search.fill('Hồ Chí Minh');
      await expect(page.getByRole('option')).toHaveText(/Ho Chi Minh.*GMT\+7/);
      await page.screenshot({
         path: `test-results/timezone-list-${browserName}.png`,
         animations: 'disabled',
      });
      await search.fill('los angeles');
      await page.keyboard.press('Enter');
      await expect(search).toHaveCount(0);
      await expect(zone).toContainText('Los Angeles');
      await page.getByRole('combobox', { name: 'Week starts on', exact: true }).click();
      await page.getByRole('option', { name: 'Saturday', exact: true }).click();
      await page
         .getByRole('checkbox', {
            name: 'Automatically assign new tasks and bugs to me',
            exact: true,
         })
         .check();
      await expect
         .poll(
            async () =>
               (await (await context.request.get(endpoint)).json()).data.values.autoAssignSelf
         )
         .toBe(true);
      await expect(page.getByText('Account preferences saved.', { exact: true })).toBeVisible();
      await page.reload();
      await expect(zone).toContainText('Los Angeles');
      await expect(page.getByText('America/Los_Angeles', { exact: true })).toBeVisible();
      await expect(
         page.getByRole('combobox', { name: 'Week starts on', exact: true })
      ).toContainText('Saturday');
      const reportRequest = page.waitForRequest(
         (request) =>
            request.method() === 'POST' &&
            request.url().includes('/reports/dashboard?') &&
            request.postDataJSON().timezone === 'America/Los_Angeles'
      );
      await page.waitForLoadState('networkidle');
      await page.goto(`/${fixture.slug}/dashboard`);
      const report = (await reportRequest).postDataJSON();
      expect(report.weekStart).toBe(5);
      await page.waitForLoadState('networkidle');
      await page.goto(`/${fixture.slug}/team/GEN/all`);
      for (const clear of [true, false]) {
         await page
            .getByRole('button', { name: /^Create issue in / })
            .first()
            .click();
         const dialog = page.getByRole('dialog');
         const assignee = dialog.getByRole('combobox', { name: 'Assignee', exact: true });
         await expect(assignee).toContainText(actor.name);
         if (clear) {
            await assignee.click();
            await page.getByRole('option', { name: /^Unassigned/ }).click();
         }
         await dialog
            .getByLabel('Issue title', { exact: true })
            .fill(`Account preferences ${clear ? 'cleared' : 'self'} ${Date.now()}`);
         const response = page.waitForResponse(
            (value) => value.request().method() === 'POST' && value.url() === `${api}/issues`
         );
         await dialog.getByRole('button', { name: 'Create issue', exact: true }).click();
         const result = await response;
         expect(result.ok()).toBeTruthy();
         const issue = (await result.json()).data;
         created.push(issue.id);
         expect(issue.assignee?.id ?? issue.assigneeId ?? null).toBe(clear ? null : fixture.userId);
         await expect(dialog).toHaveCount(0);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForLoadState('networkidle');
      await page.goto(`/${fixture.slug}/settings/preferences`);
      await expect(zone).toContainText('Los Angeles');
      await expect(page.getByText('America/Los_Angeles', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
         390
      );
      await page.screenshot({
         path: `test-results/account-time-preferences-${browserName}.png`,
         animations: 'disabled',
      });
      // The first entry goes back to the browser's zone. VI: Mục đầu tiên quay về múi giờ trình duyệt.
      await zone.click();
      await page.getByRole('option', { name: /^Browser time zone/ }).click();
      await expect
         .poll(
            async () => (await (await context.request.get(endpoint)).json()).data.values.timezone
         )
         .toBeNull();
      expect(errors).toEqual([]);
   } finally {
      const current = (await (await context.request.get(endpoint)).json()).data;
      await context.request.put(endpoint, {
         data: {
            accountId: fixture.userId,
            expectedVersion: current.version,
            values: original.values,
         },
      });
      for (const id of created)
         await context.request.delete(`${api}/issues/${id}?workspaceId=${fixture.workspace_id}`);
   }
});

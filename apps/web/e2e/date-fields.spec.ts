import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';
const preferences = `${api}/users/me/ui-preferences`;

// West of UTC, where a day stored as midnight UTC used to show and save one day early.
// VI: Phía tây UTC, nơi ngày lưu lúc 0 giờ UTC từng hiện và lưu lùi một ngày.
test.use({ timezoneId: 'America/Los_Angeles' });

test('one date format per language, in the field, the list and the panel', async ({
   page,
   context,
}, testInfo) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.waitForLoadState('networkidle');

   const original = (await (await context.request.get(preferences)).json()).data;
   const setLocale = async (values: Record<string, unknown>) => {
      const { version } = (await (await context.request.get(preferences)).json()).data;
      const saved = await context.request.put(preferences, {
         data: { accountId: fixture.userId, expectedVersion: version, values },
      });
      expect(saved.ok(), await saved.text()).toBeTruthy();
   };
   const created = await context.request.post(`${api}/issues`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         title: `Date format ${Date.now()}`,
         startDate: '2030-12-03',
         targetDate: '2030-12-09',
      },
   });
   expect(created.ok(), await created.text()).toBeTruthy();
   const issue = (await created.json()).data;
   const dueDate = async () =>
      (
         await (
            await context.request.get(
               `${api}/issues/${issue.id}?workspaceId=${fixture.workspace_id}`
            )
         ).json()
      ).data.dueDate?.slice(0, 10);
   const row = page
      .getByRole('button', { name: /^(Due date|Ngày đến hạn|Hạn hoàn thành|Hạn)/ })
      .first();
   const field = page.locator('[data-slot="popover-content"]').getByRole('textbox');
   try {
      for (const [locale, text, shown, calendar] of [
         ['vi', '15/12/2030', '15/12/2030', '16/12/2030'],
         ['en', '12/18/2030', 'Dec 18, 2030', 'Dec 19, 2030'],
      ] as const) {
         await setLocale({ ...original.values, locale });
         await page.goto(`/${fixture.slug}/issue/${issue.identifier}`);
         await row.click();
         await field.fill(text);
         await field.blur();
         await expect(field).toHaveValue(shown);
         const iso = locale === 'vi' ? '2030-12-15' : '2030-12-18';
         await expect.poll(dueDate).toBe(iso);

         // A day that does not exist is refused and the saved one comes back.
         // VI: Ngày không tồn tại bị từ chối và ngày đã lưu hiện lại.
         await field.fill(locale === 'vi' ? '31/02/2030' : '02/31/2030');
         await expect(field).toHaveAttribute('aria-invalid', 'true');
         await field.blur();
         await expect(field).toHaveValue(shown);

         await field.press('ArrowDown');
         await page
            .getByRole('gridcell', { name: String(Number(iso.slice(8)) + 1), exact: true })
            .and(page.locator(':not(.day-outside)'))
            .click();
         await expect(field).toHaveValue(calendar);
         await expect.poll(dueDate).toBe(iso.replace(/\d+$/, (day) => String(Number(day) + 1)));
         // Escape goes to the calendar while it is still closing. VI: Khi lịch chưa đóng hẳn, Escape vào lịch.
         await expect(page.locator('[data-slot="popover-content"]')).toHaveCount(1);
         await page.keyboard.press('Escape');
         await expect(row).toContainText(calendar);
         await expect(page.locator('[data-slot="popover-content"]')).toHaveCount(0);
         await page.screenshot({ path: testInfo.outputPath(`detail-${locale}.png`) });
      }
   } finally {
      await setLocale(original.values);
      await context.request.delete(`${api}/issues/${issue.id}?workspaceId=${fixture.workspace_id}`);
   }
});

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';
const preferences = `${api}/users/me/ui-preferences`;

// A request may still be in flight when a test ends; left alone it fails the whole run.
// VI: Có thể còn yêu cầu đang chạy khi test kết thúc; để nguyên thì nó làm hỏng cả lượt chạy.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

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

test('no form asks for YYYY-MM-DD, and a reminder keeps the account time zone', async ({
   page,
   context,
}, testInfo) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   // The fixture account is shared, so its settings are answered to this page only. The account is
   // in Vietnam while the browser is in Los Angeles.
   // VI: Tài khoản fixture dùng chung nên thiết lập chỉ trả cho riêng trang này. Tài khoản ở Việt
   // VI: Nam còn trình duyệt ở Los Angeles.
   await page.route('**/users/me/ui-preferences', async (route) => {
      if (route.request().method() !== 'GET') return route.fulfill({ json: { data: {} } });
      const body = await (await route.fetch()).json();
      Object.assign(body.data.values, { locale: 'vi', timezone: 'Asia/Ho_Chi_Minh' });
      await route.fulfill({ json: body });
   });
   const day = /^\d{2}\/\d{2}\/\d{4}$/;
   const shot = (name: string) =>
      page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled' });

   await page.goto(`/${fixture.slug}/settings/audit`);
   await expect(page.getByLabel('From date (UTC)', { exact: true })).toHaveValue(day);
   await shot('audit');

   await page.goto(`/${fixture.slug}/reports`);
   await expect(page.getByLabel('Ngày bắt đầu báo cáo', { exact: true })).toHaveValue(day);
   await shot('reports');

   await page.goto(`/${fixture.slug}/settings/recurring`);
   await page.getByRole('button', { name: 'Lịch định kỳ mới', exact: true }).click();
   await expect(page.getByLabel('Ngày bắt đầu lịch', { exact: true })).toHaveValue(day);
   await shot('schedule');

   await page.goto(`/${fixture.slug}/project/${fixture.projectId}/timeline`);
   await expect(page.getByText('Tháng 1/2026', { exact: true })).toHaveCount(1);
   await shot('timeline');

   const created = await context.request.post(`${api}/issues`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         title: `Reminder ${Date.now()}`,
      },
   });
   expect(created.ok(), await created.text()).toBeTruthy();
   const issue = (await created.json()).data;
   // The server takes reminders up to a year ahead. 06:30 in Vietnam is 23:30 UTC the day before.
   // VI: Máy chủ nhận nhắc việc trong vòng một năm. 06:30 ở Việt Nam là 23:30 UTC hôm trước.
   const utcDay = (days: number) =>
      new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
   const remindOn = utcDay(3).split('-').reverse().join('/');
   try {
      const open = async () => {
         await page.goto(`/${fixture.slug}/team/GEN/all`);
         await page.getByRole('link', { name: issue.title }).first().click({ button: 'right' });
         await page.getByRole('menuitem', { name: /Remind me/ }).click();
         await expect(page.getByRole('dialog')).toBeVisible();
      };
      const time = page.getByLabel('Reminder time', { exact: true });
      await open();
      await page.getByLabel('Reminder date', { exact: true }).fill(remindOn);
      await time.fill('6:30');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await time.fill('06:30');
      await shot('reminder');
      const saved = page.waitForRequest((request) => request.url().includes('/reminder?'));
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      expect((await saved).postData()).toContain(`${utcDay(2)}T23:30:00.000Z`);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await open();
      await expect(page.getByLabel('Reminder date', { exact: true })).toHaveValue(remindOn);
      await expect(time).toHaveValue('06:30');
   } finally {
      await context.request.delete(`${api}/issues/${issue.id}?workspaceId=${fixture.workspace_id}`);
   }
});

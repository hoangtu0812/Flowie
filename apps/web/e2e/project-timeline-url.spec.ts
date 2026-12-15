import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   workspace_id: string;
   email: string;
   password: string;
   projectId: string;
   team_id: string;
};
const api = 'http://localhost:4000/api/v1';

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);

// A Timeline URL opens the same zoom, grouping, expanded parents and date, and follows changes.
// VI: URL Timeline mở ra cùng zoom, grouping, issue cha đang mở rộng và ngày, và cập nhật theo
// VI: thay đổi.
test('project timeline opens its view from the URL and writes changes back', async ({
   page,
   context,
}) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const create = async (data: Record<string, unknown>) => {
      const response = await context.request.post(`${api}/issues`, {
         data: {
            workspaceId: fixture.workspace_id,
            teamId: fixture.team_id,
            projectId: fixture.projectId,
            ...data,
         },
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).data as { id: string; identifier: string };
   };
   const stamp = Date.now();
   const parent = await create({
      title: `URL parent ${stamp}`,
      startDate: '2027-03-01',
      targetDate: '2027-03-10',
   });
   const child = await create({
      title: `URL child ${stamp}`,
      parentIssueId: parent.id,
      startDate: '2027-03-02',
      targetDate: '2027-03-05',
   });
   try {
      const base = `/${fixture.slug}/project/${fixture.projectId}/timeline`;
      await page.goto(`${base}?zoom=month&group=milestone&from=2027-03-03&open=${parent.id}`);
      await expect(page.getByRole('button', { name: 'Month', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Group: Milestone' })).toBeVisible();
      const childBar = page.getByRole('button', { name: new RegExp(`^${child.identifier} · `) });
      await expect(childBar).toBeInViewport();
      // Opening on the linked date keeps it in the URL.
      // VI: Mở đúng ngày trong link thì URL vẫn giữ ngày đó.
      await expect.poll(() => param(page, 'from')).toBe('2027-03-03');

      await page.getByRole('button', { name: 'Month', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Quarter' }).click();
      await expect.poll(() => param(page, 'zoom')).toBe('quarter');
      // Changing the zoom keeps the date in view.
      // VI: Đổi zoom vẫn giữ ngày đang xem.
      await expect(childBar).toBeInViewport();
      expect(param(page, 'from')).toBe('2027-03-03');
      await page.getByRole('button', { name: 'Group: Milestone' }).click();
      await page.getByRole('menuitem', { name: 'Status' }).click();
      await expect.poll(() => param(page, 'group')).toBeNull();

      await page.reload();
      await expect(page.getByRole('button', { name: 'Quarter', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Group: Status' })).toBeVisible();
      await expect(childBar).toBeVisible();

      // Invalid values are ignored and the default view opens.
      // VI: Giá trị sai bị bỏ qua và chế độ xem mặc định được mở.
      await page.goto(`${base}?zoom=bogus&group=nope&from=not-a-date`);
      await expect(page.getByRole('button', { name: 'Week', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Group: Status' })).toBeVisible();
   } finally {
      for (const issue of [child, parent])
         await context.request.delete(
            `${api}/issues/${issue.id}?workspaceId=${fixture.workspace_id}`
         );
   }
});

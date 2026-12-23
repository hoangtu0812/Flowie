import { expect, test } from '@playwright/test';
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

// A long label ends with "…" and keeps its full name in the tooltip, never a scrollbar (DTD-1897).
// VI: Nhãn dài kết thúc bằng "…" và giữ tên đầy đủ trong tooltip, không có thanh cuộn (DTD-1897).
test('a long label is cut short in the list and on the issue page', async ({ page, context }) => {
   await page.setViewportSize({ width: 1920, height: 1000 });
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const workspaceId = fixture.workspace_id;
   const query = `?workspaceId=${workspaceId}`;
   const post = async (url: string, data: object) => {
      const response = await context.request.post(url, { data: { workspaceId, ...data } });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).data as { id: string; identifier: string };
   };
   const stamp = Date.now();
   const name = `Cần phối hợp với phòng Công nghệ thông tin ${stamp}`;
   const label = await post(`${api}/labels`, { name, color: '#2563eb' });
   const issue = await post(`${api}/issues`, {
      teamId: fixture.team_id,
      projectId: fixture.projectId,
      title: `Long label ${stamp}`,
      labelIds: [label.id],
   });
   try {
      for (const path of [`project/${fixture.projectId}/issues`, `issue/${issue.identifier}`]) {
         await page.goto(`/${fixture.slug}/${path}`);
         const badge = page
            .locator(`[data-slot="badge"][title="${name}"]`)
            .filter({ visible: true });
         await expect(badge.first()).toBeVisible();
         await expect(badge.first()).toHaveCSS('overflow', 'hidden');
         await expect(badge.first().getByText(name)).toHaveCSS('text-overflow', 'ellipsis');
         await badge.first().screenshot({
            path: `test-results/label-badge-${path.split('/')[0]}.png`,
         });
      }
      await page.goto(`/${fixture.slug}/project/${fixture.projectId}/issues`);
      const text = page
         .locator(`[data-slot="badge"][title="${name}"]`)
         .filter({ visible: true })
         .first()
         .getByText(name);
      await expect
         .poll(() => text.evaluate((node) => node.scrollWidth > node.clientWidth))
         .toBe(true);
   } finally {
      await context.request.delete(`${api}/issues/${issue.id}${query}`);
      await context.request.delete(`${api}/labels/${label.id}${query}`);
   }
});

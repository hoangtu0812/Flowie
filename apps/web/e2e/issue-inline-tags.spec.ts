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

// Labels and sub projects are set from the issue row's popover, without opening the issue.
// VI: Gán label và sub project từ popover trên dòng issue, không cần mở issue.
test('issue row popovers add and remove labels and sub projects', async ({ page, context }) => {
   await page.setViewportSize({ width: 1920, height: 1000 });
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const workspaceId = fixture.workspace_id;
   const query = `?workspaceId=${workspaceId}`;
   const projectApi = `${api}/projects/${fixture.projectId}`;
   const post = async (url: string, data: object) => {
      const response = await context.request.post(url, { data: { workspaceId, ...data } });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).data as { id: string; identifier: string };
   };
   const stored = async (id: string) =>
      (await (await context.request.get(`${api}/issues/${id}${query}`)).json()).data as {
         labelLinks: { label: { id: string } }[];
         subProjectLabels: { id: string }[];
      };

   const stamp = Date.now();
   const label = await post(`${api}/labels`, { name: `Inline ${stamp}`, color: '#2563eb' });
   const subProject = await post(`${projectApi}/sub-project-labels`, {
      name: `Area ${stamp}`,
      color: '#16a34a',
   });
   const issue = await post(`${api}/issues`, {
      teamId: fixture.team_id,
      projectId: fixture.projectId,
      title: `Inline tags ${stamp}`,
   });
   try {
      await page.goto(`/${fixture.slug}/project/${fixture.projectId}/issues`);

      // An empty Labels cell still opens the popover; pick by search and Enter.
      // VI: Ô Labels trống vẫn mở được popover; tìm rồi Enter để chọn.
      await page.getByRole('button', { name: `Edit labels of ${issue.identifier}` }).click();
      await page.getByPlaceholder('Set labels...').fill(`Inline ${stamp}`);
      await page.keyboard.press('Enter');
      await expect
         .poll(async () => (await stored(issue.id)).labelLinks.map((link) => link.label.id))
         .toEqual([label.id]);
      await page.keyboard.press('Escape');
      await expect(page.getByPlaceholder('Set labels...')).toHaveCount(0);

      await page.getByRole('button', { name: `Edit sub projects of ${issue.identifier}` }).click();
      await page.getByRole('option', { name: `Area ${stamp}` }).click();
      await expect
         .poll(async () => (await stored(issue.id)).subProjectLabels.map((item) => item.id))
         .toEqual([subProject.id]);
      // Unchecking removes it again.
      // VI: Bỏ chọn thì gỡ lại.
      await page.getByRole('option', { name: `Area ${stamp}` }).click();
      await expect.poll(async () => (await stored(issue.id)).subProjectLabels).toEqual([]);
      await page.keyboard.press('Escape');
   } finally {
      await context.request.delete(`${api}/issues/${issue.id}${query}`);
      await context.request.delete(`${projectApi}/sub-project-labels/${subProject.id}${query}`);
      await context.request.delete(`${api}/labels/${label.id}${query}`);
   }
});

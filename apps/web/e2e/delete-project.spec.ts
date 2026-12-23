import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';
let workspace: { id: string; name: string; slug: string } | undefined;

test.beforeEach(async ({ page }) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
});

test.afterEach(async ({ context }) => {
   if (!workspace) return;
   const response = await context.request.delete(`${api}/workspaces/${workspace.id}`, {
      data: { confirmationName: workspace.name },
   });
   expect(response.ok()).toBeTruthy();
   workspace = undefined;
});

// The seeded workspace has two members, so it is a group one. VI: Workspace mẫu có hai thành viên nên là workspace nhóm.
test('a group workspace offers no Delete project, and the API refuses it', async ({
   page,
   context,
}) => {
   await page.goto(`/${fixture.slug}/project/${fixture.projectId}/overview`);
   await page.getByRole('button', { name: 'Project actions' }).click();
   await expect(page.getByRole('menuitem', { name: 'Project settings' })).toBeEnabled();
   await expect(page.getByRole('menuitem', { name: 'Delete project' })).toHaveCount(0);

   const workspaces = (await (await context.request.get(`${api}/workspaces/me`)).json()).data;
   const id = workspaces.find(
      (item: { workspace: { slug: string } }) => item.workspace.slug === fixture.slug
   ).workspace.id;
   const response = await context.request.delete(
      `${api}/projects/${fixture.projectId}/permanently?workspaceId=${id}`
   );
   expect(response.status()).toBe(403);
});

test('the owner of a personal workspace deletes a project once it is empty', async ({
   page,
   context,
}) => {
   const made = await context.request.post(`${api}/workspaces`, {
      data: { name: `Personal ${Date.now()}` },
   });
   expect(made.ok()).toBeTruthy();
   workspace = (await made.json()).data.workspaces[0];
   const { id: workspaceId, slug } = workspace!;
   const project = (
      await (
         await context.request.post(`${api}/projects`, {
            data: { workspaceId, name: 'Tried once', identifier: 'TRY' },
         })
      ).json()
   ).data;
   const teams = (
      await (await context.request.get(`${api}/teams?workspaceId=${workspaceId}`)).json()
   ).data;
   const created = await context.request.post(`${api}/issues`, {
      data: { workspaceId, teamId: teams[0].id, projectId: project.id, title: 'Still here' },
   });
   expect(created.ok()).toBeTruthy();
   const issue = (await created.json()).data;

   await page.goto(`/${slug}/project/${project.id}/overview`);
   const inSidebar = page
      .locator('[data-sidebar="sidebar"]')
      .getByRole('link', { name: 'Tried once' });
   await expect(inSidebar.first()).toBeVisible();
   await page.getByRole('button', { name: 'Project actions' }).click();
   await page.getByRole('menuitem', { name: 'Delete project' }).click();
   const dialog = page.getByRole('alertdialog', { name: 'Delete project "Tried once"?' });
   await dialog.getByRole('button', { name: 'Delete project' }).click();
   await expect(dialog.getByRole('alert')).toContainText('still has 1 issue');

   const moved = await context.request.patch(
      `${api}/issues/${issue.id}?workspaceId=${workspaceId}`,
      { data: { projectId: null } }
   );
   expect(moved.ok()).toBeTruthy();
   await dialog.getByRole('button', { name: 'Delete project' }).click();
   await expect(page).toHaveURL(new RegExp(`/${slug}/projects$`));
   await expect(page.getByText('Project deleted.')).toBeVisible();
   await expect(page.getByRole('link', { name: 'Tried once' })).toHaveCount(0);
});

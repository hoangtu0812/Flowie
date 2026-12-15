import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   workspace_id: string;
   email: string;
   password: string;
   projectId: string;
};
const api = 'http://localhost:4000/api/v1';

// DTD-1081: a Draft linked to the project but filed outside its tree can be deleted from the
// "Linked to this project" list and from the document page, after a confirmation.
// VI: DTD-1081: bản nháp liên kết với dự án nhưng nằm ngoài cây của dự án xóa được từ danh
// VI: sách "Linked to this project" và từ trang tài liệu, sau khi xác nhận.
test('Docs deletes Drafts linked to the project from the list and from the document page', async ({
   page,
   context,
}) => {
   test.setTimeout(90000);
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   const workspaceId = fixture.workspace_id;
   const query = `workspaceId=${workspaceId}`;
   const post = async (path: string, data: object) => {
      const response = await context.request.post(`${api}${path}`, {
         data: { workspaceId, ...data },
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).data;
   };
   const tree = await post('/documents/project-tree/scaffold', { projectId: fixture.projectId });
   const suffix = Date.now();
   const teamFolder = await post('/documents/folders', {
      teamId: tree.teamId,
      name: `Outside ${suffix}`,
   });
   const issue = await post('/issues', {
      teamId: tree.teamId,
      projectId: fixture.projectId,
      title: `Linked delete ${suffix}`,
   });
   const linkedDraft = async (title: string) => {
      const document = await post('/documents', {
         teamId: tree.teamId,
         folderId: teamFolder.id,
         title,
         content: '# Made by mistake',
         docType: 'FDS',
      });
      await post(`/documents/${document.id}/issue-links`, { issueId: issue.id });
      return document;
   };
   const fromList = await linkedDraft(`From list ${suffix}`);
   const fromPage = await linkedDraft(`From page ${suffix}`);
   const dialog = page.getByRole('dialog');
   try {
      await page.goto(`/${fixture.slug}/docs?project=${fixture.projectId}`);
      const row = page.locator(`[data-tree-id="${fromList.id}"]`);
      await expect(row).toBeVisible();
      await row
         .getByRole('button', {
            name: new RegExp(`^(Actions for|Thao tác với) ${fromList.title}$`),
         })
         .click();
      // Linked documents are not moved from another project's list.
      // VI: Tài liệu liên kết không di chuyển từ danh sách của dự án khác.
      await expect(page.getByRole('menuitem', { name: /^(Move…|Di chuyển…)$/ })).toHaveCount(0);
      await page.getByRole('menuitem', { name: /^(Delete…|Xóa…)$/ }).click();
      await dialog.getByRole('button', { name: /^(Delete|Xóa)$/ }).click();
      await expect(dialog).toHaveCount(0);
      await expect(row).toHaveCount(0);

      await page.goto(`/${fixture.slug}/documents/${fromPage.id}`);
      await page.getByRole('button', { name: /^(Delete…|Xóa…)$/ }).click();
      const confirm = page.getByRole('alertdialog');
      await expect(confirm).toContainText(fromPage.title);
      await confirm.getByRole('button', { name: /^(Delete|Xóa)$/ }).click();
      await expect(confirm).toHaveCount(0);
      const archived = await context.request.get(`${api}/documents/${fromPage.id}?${query}`);
      expect(archived.status()).toBe(404);
   } finally {
      for (const document of [fromList, fromPage])
         await context.request.delete(`${api}/documents/${document.id}?${query}`);
      await context.request.delete(`${api}/documents/folders/${teamFolder.id}?${query}`);
      await context.request.delete(`${api}/issues/${issue.id}?${query}`);
   }
});

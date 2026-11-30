import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';

// The UI Map tab draws a repository's screens with arrows from `data-goto`, and its player follows
// a click on a `data-goto` element inside the sandboxed screen to the next screen (DTD-1107).
// VI: Tab UI Map vẽ các màn hình của repository kèm mũi tên từ `data-goto`, và trình chạy đi theo
// VI: cú bấm vào phần tử `data-goto` trong màn hình sandbox sang màn hình kế tiếp (DTD-1107).
test('UI Map shows screens, arrows and follows data-goto in the player', async ({
   page,
   context,
}) => {
   test.setTimeout(90000);
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const query = `workspaceId=${fixture.workspace_id}`;
   const suffix = Date.now().toString(36);
   const repository = await context.request.post(`${api}/agent-runs/repositories?${query}`, {
      data: {
         projectId: fixture.projectId,
         name: `UI map ${suffix}`,
         repositoryUrl: `https://example.test/ui-map-${suffix}.git`,
         baseBranch: 'main',
      },
   });
   expect(repository.ok(), await repository.text()).toBeTruthy();
   const repositoryId = (await repository.json()).data.id;
   try {
      const screens = await context.request.post(`${api}/ui-map/screens?${query}`, {
         data: {
            repositoryId,
            screens: [
               {
                  key: '/list',
                  name: 'Synthetic list',
                  html: '<!doctype html><h1>List page</h1><button data-goto="/detail">Open detail</button>',
               },
               { key: '/detail', name: 'Synthetic detail', html: '<!doctype html><h1>Detail page</h1>' },
            ],
         },
      });
      expect(screens.ok(), await screens.text()).toBeTruthy();

      await page.goto(`/${fixture.slug}/project/${fixture.projectId}/ui-map`);
      await page.getByRole('tab', { name: `UI map ${suffix}` }).click();
      await expect(page.getByText('Synthetic list')).toBeVisible();
      await expect(page.getByText('Synthetic detail')).toBeVisible();
      await expect(page.locator('svg path[marker-end]')).toHaveCount(1);

      await page.getByRole('button', { name: /Synthetic list/ }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: /Synthetic list/ })).toBeVisible();
      const frame = dialog.frameLocator('iframe');
      await frame.getByRole('button', { name: 'Open detail' }).click();
      await expect(dialog.getByRole('heading', { name: /Synthetic detail/ })).toBeVisible();
      await expect(dialog.frameLocator('iframe').getByRole('heading', { name: 'Detail page' })).toBeVisible();
   } finally {
      await context.request.delete(`${api}/agent-runs/repositories/${repositoryId}?${query}`);
   }
});

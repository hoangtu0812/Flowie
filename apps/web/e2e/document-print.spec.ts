import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';
const created: string[] = [];
test.afterEach(async ({ context }) => {
   for (const id of created.splice(0))
      await context.request.delete(`${api}/documents/${id}?workspaceId=${fixture.workspace_id}`);
});

test('a printed document has all of its text, in black, and nothing else', async ({
   page,
   context,
}) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));

   const response = await context.request.post(`${api}/documents`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         title: 'Synthetic print',
         content: [
            '# Print guide',
            ...Array.from({ length: 80 }, (_, index) => `Paragraph ${index + 1}.`),
            '```mermaid\ngraph TD; A-->B\n```',
            '| Part | State |\n| --- | --- |\n| Pump | Last cell |',
         ].join('\n\n'),
         docType: 'GUIDE',
      },
   });
   expect(response.ok(), await response.text()).toBeTruthy();
   const document = (await response.json()).data;
   created.push(document.id);
   await page.goto(`/${fixture.slug}/documents/${document.id}`);

   const sidebar = page.getByRole('link', { name: 'Inbox' }).first();
   const diagram = page.getByRole('img', { name: 'Mermaid diagram' });
   const settings = page.getByRole('button', { name: 'Mermaid Settings' });
   await expect(diagram).toBeVisible();
   await expect(settings).toBeVisible();
   await expect(sidebar).toBeVisible();
   await page.evaluate(() => window.document.documentElement.classList.add('dark'));

   await page.emulateMedia({ media: 'print' });
   await expect(sidebar).toBeHidden();
   await expect(settings).toBeHidden();
   await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeHidden();
   await expect(diagram).toBeVisible();
   const cell = page.getByRole('cell', { name: 'Last cell' });
   await expect(cell).toHaveCSS('color', 'rgb(0, 0, 0)');

   // The page itself is as long as the text: nothing is left inside a scrolling frame.
   // VI: Trang dài đúng bằng nội dung: không còn phần nào nằm trong khung cuộn.
   const { bottom, height } = await cell.evaluate((element) => ({
      bottom: element.getBoundingClientRect().bottom + window.scrollY,
      height: window.document.documentElement.scrollHeight,
   }));
   expect(bottom).toBeGreaterThan(2000);
   expect(height).toBeGreaterThanOrEqual(Math.floor(bottom));
});

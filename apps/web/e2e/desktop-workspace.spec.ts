import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   email: string;
   password: string;
};

async function signIn(page: Page) {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
}

test('Flowie Desktop gathers AI in one group', async ({ page }) => {
   await page.addInitScript(() => {
      const calls: unknown[][] = [];
      const openWorkspace = (...task: unknown[]) => calls.push(task);
      Object.assign(window, { calls, flowieDesktop: { version: 3, openWorkspace } });
   });
   const calls = () => page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);
   await signIn(page);

   const group = page
      .locator('[data-sidebar="group"]')
      .filter({ has: page.getByText('AI Workspace', { exact: true }) });
   await expect(group.getByRole('link')).toHaveText(['Agent']);
   await expect(page.getByRole('link', { name: 'Agent', exact: true })).toHaveCount(1);
   await group.getByRole('button', { name: 'On this computer' }).click();
   expect(await calls()).toEqual([[]]);
});

// An installed copy can be older than the website, and then it has no workspace to open.
// VI: Bản đã cài có thể cũ hơn website, khi đó nó không có workspace để mở.
test('a browser and an older Flowie Desktop keep the sidebar as it was', async ({ page }) => {
   await page.addInitScript(() => Object.assign(window, { flowieDesktop: { version: 2 } }));
   await signIn(page);
   await expect(page.getByRole('link', { name: 'Agent', exact: true })).toBeVisible();
   await expect(page.getByText('AI Workspace')).toHaveCount(0);
});

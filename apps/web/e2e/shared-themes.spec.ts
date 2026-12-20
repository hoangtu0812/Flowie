import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   email: string;
   password: string;
};

test('a shared theme applies to the workspace and remembers the effects setting', async ({
   page,
}) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.goto(`/${fixture.slug}/settings/preferences`);

   await page.getByRole('button', { name: 'Flowie theme: Use web appearance' }).click();
   await page.getByRole('menuitem', { name: /Winter/ }).click();
   const root = page.locator('html');
   const snow = page.locator('canvas[data-effects="snow"]');
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-winter');
   await expect(root).toHaveCSS('--primary', '#29619a');
   await expect(snow).toHaveAttribute('data-effects-state', 'running');

   await page.emulateMedia({ reducedMotion: 'reduce' });
   await expect(snow).toHaveCount(0);
   await page.emulateMedia({ reducedMotion: 'no-preference' });
   await expect(snow).toHaveAttribute('data-effects-state', 'running');

   await page.getByRole('switch', { name: 'Theme effects' }).click();
   await page.reload();
   await expect(page.getByRole('button', { name: 'Flowie theme: Winter' })).toBeVisible();
   await expect(page.getByRole('switch', { name: 'Theme effects' })).not.toBeChecked();
   await expect(snow).toHaveCount(0);
   await page.getByRole('button', { name: 'Flowie theme: Winter' }).click();
   await page.getByRole('menuitem', { name: /Use web appearance/ }).click();
   await expect(root).not.toHaveAttribute('data-app-theme', 'flowie-winter');
});

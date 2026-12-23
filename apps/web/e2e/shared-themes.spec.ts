import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   userId: string;
   email: string;
   password: string;
};

// Christmas is the default only through 6 January 2027 (DTD-1902).
// VI: Giáng sinh chỉ là mặc định đến hết ngày 06/01/2027 (DTD-1902).
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date(2026, 11, 24, 9)));

test('after 6 January 2027 only accounts that chose Christmas keep it', async ({ page }) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.goto(`/${fixture.slug}/settings/preferences`);
   const root = page.locator('html');
   const theme = (name: string) => page.getByRole('button', { name: `Flowie theme: ${name}` });
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-christmas');
   // Turning a decoration off is not choosing the theme. VI: Tắt trang trí không phải là chọn theme.
   await page.getByRole('switch', { name: 'Gift boxes' }).click();

   await page.clock.setFixedTime(new Date(2027, 0, 6, 23, 59));
   await page.reload();
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-christmas');

   await page.clock.setFixedTime(new Date(2027, 0, 7, 0, 0));
   await page.reload();
   await expect(theme('Use web appearance')).toBeVisible();
   await expect(root).not.toHaveAttribute('data-app-theme', 'flowie-christmas');

   await theme('Use web appearance').click();
   await page.getByRole('menuitem', { name: /Christmas/ }).click();
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-christmas');
   await page.reload();
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-christmas');
});

test('a shared theme applies to the workspace and remembers the effects setting', async ({
   page,
}) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.goto(`/${fixture.slug}/settings/preferences`);

   // An account that never picked a theme starts on Christmas (DTD-1821).
   await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'flowie-christmas');
   await page.getByRole('button', { name: 'Flowie theme: Christmas' }).click();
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
   // Choosing the web appearance is a choice too: it survives a reload instead of falling back to Christmas.
   await page.reload();
   await expect(
      page.getByRole('button', { name: 'Flowie theme: Use web appearance' })
   ).toBeVisible();
   await expect(root).not.toHaveAttribute('data-app-theme', 'flowie-christmas');
});

test('the Christmas theme decorates the workspace and the release announcement', async ({
   page,
   context,
}) => {
   test.setTimeout(90_000);
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.goto(`/${fixture.slug}/settings/preferences`);

   const endpoint = 'http://localhost:4000/api/v1/users/me/ui-preferences';
   const read = async () => (await (await context.request.get(endpoint)).json()).data;
   const original = await read();
   const record = async (values: typeof original.values) => {
      await expect
         .poll(async () => {
            const current = await read();
            const result = await context.request.put(endpoint, {
               data: { accountId: fixture.userId, expectedVersion: current.version, values },
            });
            return result.status();
         })
         .toBe(200);
   };
   const shots = process.env.FLOWIE_THEME_SHOTS;
   const announcement = page.getByRole('dialog', { name: "What's new in Flowie" });
   const close = announcement.getByRole('button', { name: 'Close', exact: true });
   const waitForDismissal = async () => {
      await expect(announcement).toHaveCount(0);
      await expect.poll(async () => (await read()).values.lastSeenReleaseVersion).not.toBe('0.0.1');
   };

   try {
      await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'flowie-christmas');
      await expect(page.locator('canvas[data-effects="snow"]')).toHaveAttribute(
         'data-effects-state',
         'running'
      );
      await expect(page.locator('[data-seasonal-lights]')).toBeVisible();
      await expect(page.locator('[data-seasonal-gifts] svg')).toHaveCount(5);
      await page.getByRole('switch', { name: 'Gift boxes' }).click();
      await expect(page.locator('[data-seasonal-gifts]')).toHaveCount(0);
      await page.getByRole('switch', { name: 'Gift boxes' }).click();

      if (shots) {
         await page.waitForFunction(() => {
            const sleigh = document.querySelector('[data-seasonal-sleigh]');
            return (
               sleigh &&
               Number(getComputedStyle(sleigh).opacity) === 1 &&
               sleigh.getBoundingClientRect().left > innerWidth / 2
            );
         });
         await page.screenshot({ path: join(shots, 'DTD-1808-web-christmas.png') });
      }

      const values = { ...original.values, locale: 'en', lastSeenReleaseVersion: '0.0.1' };
      await record(values);
      await page.reload();
      await expect(announcement).toBeVisible();
      const hat = announcement.locator('[data-santa-hat]');
      await expect(hat).toBeVisible();
      await expect(hat).toHaveCSS('pointer-events', 'none');
      const [hatBox, closeBox] = await Promise.all([hat.boundingBox(), close.boundingBox()]);
      expect(hatBox!.x + hatBox!.width).toBeLessThan(closeBox!.x);
      if (shots) {
         await page.screenshot({ path: join(shots, 'DTD-1821-web-release-popup.png') });
      }
      await close.click();
      await waitForDismissal();

      // The announcement stays Christmas for an account on another theme with hats switched off.
      await page.getByRole('switch', { name: 'Santa hats' }).click();
      await page.getByRole('button', { name: 'Flowie theme: Christmas' }).click();
      await page.getByRole('menuitem', { name: /Winter/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'flowie-winter');
      await record(values);
      await page.reload();
      await expect(announcement).toBeVisible();
      await expect(hat).toBeVisible();
      await announcement.getByRole('button', { name: 'Got it', exact: true }).click();
      await waitForDismissal();
   } finally {
      if (await announcement.isVisible()) {
         await close.click();
         await waitForDismissal();
      }
      await record(original.values);
   }
});

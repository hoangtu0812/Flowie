import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8')) as {
   slug: string;
   userId: string;
   email: string;
   password: string;
};

// Tet is the default through 20 February 2027 (DTD-2200).
// VI: Tết là mặc định đến hết ngày 20/02/2027 (DTD-2200).
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date(2026, 11, 29, 9)));

test('Tet replaces an earlier choice once, keeps a later one and ends after 20 February 2027', async ({
   page,
}) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.goto(`/${fixture.slug}/settings/preferences`);
   const root = page.locator('html');
   const theme = (name: string) => page.getByRole('button', { name: `Flowie theme: ${name}` });
   // A choice made before Tet. VI: Lựa chọn từ trước Tết.
   await page.evaluate(
      (id) => localStorage.setItem(`flowie:shared-theme:${id}`, '{"themeId":"flowie-winter"}'),
      fixture.userId
   );
   await page.reload();
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-tet-xuan');
   await expect(page.locator('[data-tet-lantern]').first()).toBeVisible();

   // Turning a decoration off is not choosing a theme. VI: Tắt trang trí không phải là chọn theme.
   await page.getByRole('switch', { name: 'Lanterns and lucky envelopes' }).click();
   await expect(page.locator('[data-tet-lantern]')).toHaveCount(0);

   // Not picking again brings the earlier choice back after Tet. VI: Không chọn lại thì hết Tết về theme cũ.
   await page.clock.setFixedTime(new Date(2027, 1, 20, 23, 59));
   await page.reload();
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-tet-xuan');
   await page.clock.setFixedTime(new Date(2027, 1, 21, 0, 0));
   await page.reload();
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-winter');

   await page.clock.setFixedTime(new Date(2026, 11, 29, 9));
   await page.reload();
   await theme('Tết · Xuân').click();
   await page.getByRole('menuitem', { name: /Christmas/ }).click();
   await page.reload();
   await expect(root).toHaveAttribute('data-app-theme', 'flowie-christmas');

   // A phone gets the short band without the tray. VI: Điện thoại chỉ có dải thấp, không có mâm bánh.
   await theme('Christmas').click();
   await page.getByRole('menuitem', { name: /Giao thừa/ }).click();
   await expect(page.locator('.tet-tray')).toBeVisible();
   await page.setViewportSize({ width: 390, height: 844 });
   await expect(page.locator('.tet-tray')).toBeHidden();
});

// The web-only technical theme is chosen like any other, survives a reload and changes the typeface (DTD-2217).
// VI: Theme kỹ thuật chỉ có ở web được chọn như mọi theme, giữ sau khi tải lại và đổi font chữ (DTD-2217).
test('the technical theme is kept after a reload and changes the typeface', async ({ page }) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.goto(`/${fixture.slug}/settings/preferences`);
   await page.getByRole('button', { name: 'Flowie theme: Tết · Xuân' }).click();
   await page.getByRole('menuitem', { name: /Kỹ thuật · Tối/ }).click();
   await page.reload();
   await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'flowie-tech-dark');
   await expect(page.locator('body')).toHaveCSS('font-family', /Plex.?Sans/);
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

   // An account that never picked a theme starts on Tet (DTD-2200).
   await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'flowie-tet-xuan');
   await page.getByRole('button', { name: 'Flowie theme: Tết · Xuân' }).click();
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
   // Choosing the web appearance is a choice too: it survives a reload instead of falling back to Tet.
   await page.reload();
   await expect(
      page.getByRole('button', { name: 'Flowie theme: Use web appearance' })
   ).toBeVisible();
   await expect(root).not.toHaveAttribute('data-app-theme', 'flowie-tet-xuan');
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
      await page.getByRole('button', { name: 'Flowie theme: Tết · Xuân' }).click();
      await page.getByRole('menuitem', { name: /Christmas/ }).click();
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
      // The announcement wears Tet through the season, whatever the account picked (DTD-2200).
      // VI: Trong mùa Tết thông báo mặc theme Tết, bất kể tài khoản chọn gì (DTD-2200).
      await expect(announcement).toBeVisible();
      await expect(announcement.locator('[data-tet-lantern]')).toHaveCount(2);
      await expect(announcement.locator('[data-santa-hat]')).toHaveCount(0);
      if (shots) {
         await page.screenshot({ path: join(shots, 'DTD-2200-web-release-popup.png') });
      }
      await close.click();
      await waitForDismissal();

      // After the season it is Christmas again, hats switched off or not (DTD-1821).
      // VI: Hết mùa thì lại là Giáng sinh, dù đã tắt mũ hay chưa (DTD-1821).
      await page.clock.setFixedTime(new Date(2027, 1, 21, 9));
      await page.getByRole('switch', { name: 'Santa hats' }).click();
      await record(values);
      await page.reload();
      await expect(announcement).toBeVisible();
      const hat = announcement.locator('[data-santa-hat]');
      await expect(hat).toBeVisible();
      await expect(hat).toHaveCSS('pointer-events', 'none');
      const [hatBox, closeBox] = await Promise.all([hat.boundingBox(), close.boundingBox()]);
      expect(hatBox!.x + hatBox!.width).toBeLessThan(closeBox!.x);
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

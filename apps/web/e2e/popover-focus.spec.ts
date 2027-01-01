import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));

test('a list that closes leaves the focus where the person already went, else gives it back', async ({
   page,
}) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   await page.goto(`/${fixture.slug}/team/${fixture.team_id}/all`);
   await page.getByRole('button', { name: 'Create issue', exact: true }).first().click();
   const dialog = page.getByRole('dialog', { name: 'Create issue', exact: true });
   const title = dialog.getByLabel('Issue title', { exact: true });
   const assignee = dialog.getByRole('combobox', { name: 'Assignee', exact: true });
   const list = page.locator('[data-slot="popover-content"]');

   await assignee.click();
   // Goes to the title in the instant the list leaves the page, just before Radix moves the focus.
   // VI: Sang ô tiêu đề đúng lúc danh sách rời trang, ngay trước khi Radix chuyển con trỏ.
   await list.evaluate((content) => {
      const observer = new MutationObserver(() => {
         if (content.isConnected) return;
         observer.disconnect();
         document.querySelector<HTMLElement>('[aria-label="Issue title"]')!.focus();
      });
      observer.observe(document.body, { childList: true, subtree: true });
   });
   await page.getByRole('option', { name: /^Unassigned/ }).click();
   await expect(list).toHaveCount(0);
   // The focus moves in a timer after the list is gone. VI: Con trỏ chuyển trong một timer sau khi danh sách mất.
   await page.waitForTimeout(200);
   await page.keyboard.type('Typed at once');
   await expect(title).toHaveValue('Typed at once');
   await expect(assignee).toContainText('Unassigned');

   await assignee.click();
   await page.keyboard.press('Escape');
   await expect(list).toHaveCount(0);
   await expect(assignee).toBeFocused();
});

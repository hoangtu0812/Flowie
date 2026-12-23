import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync('.e2e-fixture.json', 'utf8'));
const api = 'http://localhost:4000/api/v1';

// Secrets inside a line, a table cell and between paragraphs: created and edited like code, opened
// and locked together from one button above the description (DTD-1843).
// VI: Bí mật trong dòng, trong ô bảng và giữa các đoạn: tạo và sửa như code, mở và khóa cùng lúc
// VI: bằng một nút phía trên mô tả (DTD-1843).
test('description secrets are written inline and as blocks, then unlocked and locked together', async ({
   page,
   context,
}, testInfo) => {
   await page.goto('/auth/login');
   await page.getByLabel('Email', { exact: true }).fill(fixture.email);
   await page.getByLabel('Password', { exact: true }).fill(fixture.password);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`/${fixture.slug}/`));
   // Another browser project may have left this account's window open.
   // VI: Project trình duyệt khác có thể đã để phiên của tài khoản này còn mở.
   await context.request.delete(`${api}/account-security/secret-unlock`);
   const response = await context.request.post(`${api}/issues`, {
      data: {
         workspaceId: fixture.workspace_id,
         teamId: fixture.team_id,
         title: 'Synthetic secrets',
         description: 'Login with\n\n| Name | Value |\n| --- | --- |\n| Password | cell |\n\nEnd',
      },
   });
   expect(response.ok()).toBeTruthy();
   const issue = (await response.json()).data;
   const stored = async () =>
      (
         await (
            await context.request.get(
               `${api}/issues/lookup/${issue.identifier}?workspaceId=${fixture.workspace_id}`
            )
         ).json()
      ).data.description as string;
   try {
      await page.goto(`/${fixture.slug}/issue/${issue.identifier}`);
      const edit = page.getByRole('button', { name: 'Edit description', exact: true });
      const group = page.getByRole('group', { name: 'Issue description', exact: true });
      const field = group.getByRole('textbox', { name: 'Issue description', exact: true });
      const secrets = group.getByRole('textbox', { name: 'Secret content', exact: true });
      const unlock = page.getByRole('button', { name: 'Unlock all', exact: true });
      const lock = page.getByRole('button', { name: 'Lock again', exact: true });
      const save = group.getByRole('button', { name: 'Save', exact: true });
      await expect(edit).toBeVisible();
      await expect(unlock).toHaveCount(0);

      // Written while locked: the author still sees what is being typed.
      // VI: Viết khi đang khóa: người soạn vẫn thấy chữ mình đang gõ.
      await edit.click();
      await field.locator('p', { hasText: 'Login with' }).click();
      await page.keyboard.insertText(' ');
      await group.getByRole('button', { name: 'Insert secret text', exact: true }).click();
      await expect(secrets).toBeFocused();
      await page.keyboard.type('inline-pass');
      await page.keyboard.press('Enter');
      await page.keyboard.type(' now');
      await field.locator('td p', { hasText: 'cell' }).dblclick({ position: { x: 8, y: 8 } });
      await group.getByRole('button', { name: 'Insert secret block', exact: true }).click();
      await expect(field.locator('td input')).toHaveValue('cell');
      await field.locator('td input').fill('a | b  c');
      await field.locator('p', { hasText: 'End' }).click();
      await group.getByRole('button', { name: 'Insert secret block', exact: true }).click();
      await page.keyboard.type('line one');
      await page.keyboard.press('Enter');
      await page.keyboard.type('line two');
      await page.screenshot({ path: testInfo.outputPath('secrets-edit.png') });
      await save.click();
      await expect(group).toHaveCount(0);

      const masks = page.getByTestId('secret-locked');
      const texts = page.getByTestId('secret-text');
      await expect(masks).toHaveCount(3);
      await expect(page.locator('td').getByTestId('secret-locked')).toHaveCount(1);
      const locked = await stored();
      expect(locked).toContain('flowie-secret id=');
      expect(locked).toContain(' now');
      expect(locked).not.toMatch(/inline-pass|a %7C|line one/);
      await page.screenshot({ path: testInfo.outputPath('secrets-locked.png') });

      // One verification opens every secret. An earlier run may have verified this account within
      // 30 minutes, so the first reopen is answered as expired.
      // VI: Một lần xác minh mở mọi bí mật. Lần chạy trước có thể đã xác minh tài khoản này trong
      // VI: 30 phút, nên lần mở lại đầu tiên được trả lời là đã hết hạn.
      await page.route(
         '**/secret-unlock/reopen',
         (route) =>
            route.fulfill({
               json: { data: { unlocked: false, unlockedUntil: null } },
               headers: {
                  'access-control-allow-origin': new URL(page.url()).origin,
                  'access-control-allow-credentials': 'true',
               },
            }),
         { times: 1 }
      );
      await unlock.click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('input[type="password"]').fill(fixture.password);
      await dialog.locator('input[type="password"]').press('Enter');
      await expect(texts).toHaveText(['inline-pass', 'a | b  c', 'line one\nline two']);
      await page.screenshot({ path: testInfo.outputPath('secrets-unlocked.png') });

      // Locking hides the page and the API at once; reopening within 30 minutes asks nothing.
      // VI: Khóa lại ẩn ngay cả trang lẫn API; mở lại trong 30 phút không hỏi gì.
      await lock.click();
      await expect(masks).toHaveCount(3);
      await expect(unlock).toBeVisible();
      // The page hides them first, then tells the server. VI: Trang ẩn trước rồi mới báo máy chủ.
      await expect.poll(stored).not.toMatch(/inline-pass|a %7C|line one/);
      await unlock.click();
      await expect(texts).toHaveCount(3);
      await expect(dialog).toHaveCount(0);

      // Editing while unlocked changes one secret and Backspace removes an empty one.
      // VI: Sửa khi đã mở khóa đổi một bí mật, và Backspace xóa bí mật rỗng.
      await edit.click();
      await expect(lock).toBeDisabled();
      await expect(secrets).toHaveCount(3);
      await secrets.nth(0).fill('changed-pass');
      await secrets.nth(2).fill('');
      await secrets.nth(2).press('Backspace');
      await expect(secrets).toHaveCount(2);
      await save.click();
      await expect(texts).toHaveText(['changed-pass', 'a | b  c']);
   } finally {
      await context.request.delete(`${api}/account-security/secret-unlock`);
      await context.request.delete(`${api}/issues/${issue.id}?workspaceId=${fixture.workspace_id}`);
   }
});
